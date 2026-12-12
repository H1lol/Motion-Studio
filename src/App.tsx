import React, { useEffect, useRef, useState } from 'react';
import type { MediaAsset, MotionProject, StudioSettings } from './engine/types';
import {
  createEmptyProject,
  createNewLayer,
  DEFAULT_SETTINGS,
  repairProjectMediaLinks,
} from './engine/projectStore';
import { StarterHome } from './components/StarterHome';
import { createTemplateProject } from './engine/projectTemplates';
import { createStarterProjects } from './engine/projectFixtures';
import { probeMediaDuration } from './engine/mediaProbe';
import { NewProjectModal } from './components/NewProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { EditorShell } from './components/EditorShell';

const PROJECTS_KEY = 'motionstudio_projects_v1';
const SETTINGS_KEY = 'motionstudio_settings_v1';
const LAST_PROJECT_KEY = 'motionstudio_last_project_v1';
// Bumped when the shipped sample projects change, so each install gets them
// once. After that, a deleted sample stays deleted.
const SAMPLES_KEY = 'motionstudio_samples_v2';

/** Adds the two sample compositions the first time this build opens. */
function withSampleProjects(list: MotionProject[]): MotionProject[] {
  try {
    if (localStorage.getItem(SAMPLES_KEY) === '1') return list;
    localStorage.setItem(SAMPLES_KEY, '1');
  } catch {
    return list;
  }
  const have = new Set(list.map((p) => p.id));
  const samples = createStarterProjects().filter((p) => !have.has(p.id));
  return [...samples, ...list];
}

function loadStoredProjects(): MotionProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MotionProject[];
      if (Array.isArray(parsed)) {
        const stored = parsed
          .filter(
            (p): p is MotionProject =>
              !!p &&
              typeof p === 'object' &&
              typeof (p as MotionProject).id === 'string' &&
              typeof (p as MotionProject).name === 'string' &&
              Array.isArray((p as MotionProject).layers),
          )
          .map(repairProjectMediaLinks);
        return withSampleProjects(stored);
      }
    }
  } catch {
    // Ignore unreadable storage and start with the samples
  }
  return withSampleProjects([]);
}

function loadStoredSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StudioSettings>) };
    }
  } catch {
    // Fallback
  }
  return DEFAULT_SETTINGS;
}

export function App() {
  const [projects, setProjects] = useState<MotionProject[]>(loadStoredProjects);
  const [settings, setSettings] = useState<StudioSettings>(loadStoredSettings);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    const list = loadStoredProjects();
    const params = new URLSearchParams(window.location.search);
    // Explicit links win, then the last project this browser had open.
    const requested = params.get('project');
    if (requested && list.some((p) => p.id === requested)) return requested;
    if (params.get('autostart') === '1') return list[0]?.id ?? null;
    try {
      const last = localStorage.getItem(LAST_PROJECT_KEY);
      if (last && list.some((p) => p.id === last)) return last;
    } catch {
      // Ignore unreadable storage
    }
    return null;
  });

  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'Saved' | 'Unsaved'>('Saved');
  const [undoStack, setUndoStack] = useState<MotionProject[]>([]);
  const [redoStack, setRedoStack] = useState<MotionProject[]>([]);

  // Apply theme & accent tokens to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    // On light surfaces a pastel accent fails contrast for 11px text, so the
    // chosen accent is deepened for that theme only (swatches keep the true hue).
    root.style.setProperty(
      '--ms-accent',
      settings.theme === 'light'
        ? `color-mix(in srgb, ${settings.accentColor} 62%, #241a4d)`
        : settings.accentColor,
    );
    if (settings.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings.theme, settings.accentColor]);

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  // Remember the open project so a reload resumes where the user left off.
  useEffect(() => {
    try {
      if (activeProjectId) localStorage.setItem(LAST_PROJECT_KEY, activeProjectId);
      else localStorage.removeItem(LAST_PROJECT_KEY);
    } catch {
      // Ignore quota errors
    }
  }, [activeProjectId]);

  // Persist projects when autosave enabled. The write is debounced: projects
  // carry base64 media, so stringifying on every keystroke froze the phone UI.
  const firstSaveRef = useRef(true);
  useEffect(() => {
    if (!settings.autosaveEnabled) return;
    if (firstSaveRef.current) {
      firstSaveRef.current = false;
      return;
    }
    setSaveStatus('Unsaved');
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
        setSaveStatus('Saved');
      } catch {
        // Ignore quota errors
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [projects, settings.autosaveEnabled]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const openProject = (id: string) => {
    setUndoStack([]);
    setRedoStack([]);
    setSaveStatus('Saved');
    setActiveProjectId(id);
  };

  const handleChangeProject = (next: MotionProject, recordHistory = true) => {
    if (recordHistory && activeProject) {
      setUndoStack((s) => [...s.slice(-24), activeProject]);
      setRedoStack([]);
    }
    setProjects((list) => list.map((p) => (p.id === next.id ? next : p)));
    if (!settings.autosaveEnabled) {
      setSaveStatus('Unsaved');
    }
  };

  const handleUndo = () => {
    if (!activeProject || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, activeProject]);
    setProjects((list) => list.map((p) => (p.id === prev.id ? prev : p)));
  };

  const handleRedo = () => {
    if (!activeProject || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, activeProject]);
    setProjects((list) => list.map((p) => (p.id === next.id ? next : p)));
  };

  const handleSaveManual = () => {
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
      setSaveStatus('Saved');
    } catch {
      // Ignore
    }
  };

  const handleCreateProject = (opts: Parameters<typeof createEmptyProject>[0]) => {
    const created = createEmptyProject(opts);
    setProjects((list) => [created, ...list]);
    setNewProjectOpen(false);
    openProject(created.id);
  };

  const handleCreateTemplate = (templateId: string) => {
    const created = createTemplateProject(templateId);
    if (!created) return;
    setProjects((list) => [created, ...list]);
    openProject(created.id);
  };

  const handleImportProjectFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as MotionProject;
        if (parsed && parsed.name && Array.isArray(parsed.layers)) {
          const imported: MotionProject = {
            ...repairProjectMediaLinks(parsed),
            id: `proj_imp_${Date.now().toString(36)}`,
            updatedAt: 'Imported',
          };
          setProjects((list) => [imported, ...list]);
          openProject(imported.id);
        }
      } catch {
        // Ignore invalid JSON files
      }
    };
    reader.readAsText(file);
  };

  const handleImportMediaDirect = async (files: FileList) => {
    const firstFile = files[0];
    if (!firstFile) return;
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(firstFile);
    });
    if (!dataUrl) return;
    const kind: MediaAsset['kind'] = firstFile.type.startsWith('video/')
      ? 'video'
      : firstFile.type.startsWith('audio/')
        ? 'audio'
        : 'image';
    const duration =
      kind === 'image' ? null : await probeMediaDuration(dataUrl, kind);
    const asset: MediaAsset = {
      id: `med_${Date.now().toString(36)}`,
      name: firstFile.name,
      kind,
      dataUrl,
      sizeBytes: firstFile.size,
      addedAt: 'Just now',
      duration: duration ?? undefined,
    };
    const proj = createEmptyProject({
      name: firstFile.name.replace(/\.[^/.]+$/, '') || 'Media Composition',
      width: 1920,
      height: 1080,
      fps: 30,
      // Match the composition length to the imported clip when we know it.
      duration: Math.max(1, Math.min(600, Math.ceil(duration ?? 8))),
    });
    const layer = createNewLayer(
      kind === 'audio' ? 'audio' : kind === 'video' ? 'video' : 'image',
      proj.duration,
      1,
      asset,
    );
    proj.media = [asset];
    proj.layers = [layer];
    setProjects((list) => [proj, ...list]);
    openProject(proj.id);
  };

  return (
    <>
      {activeProject ? (
        <EditorShell
          project={activeProject}
          settings={settings}
          onChangeProject={handleChangeProject}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          saveStatus={saveStatus}
          onSave={handleSaveManual}
          onBackHome={() => setActiveProjectId(null)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <StarterHome
          projects={projects}
          onOpenProject={openProject}
          onNewProject={() => setNewProjectOpen(true)}
          onCreateTemplate={handleCreateTemplate}
          onImportProjectFile={handleImportProjectFile}
          onImportMediaDirect={handleImportMediaDirect}
          onRenameProject={(id, name) =>
            setProjects((list) =>
              list.map((p) => (p.id === id ? { ...p, name, updatedAt: 'Just now' } : p)),
            )
          }
          onDuplicateProject={(id) => {
            const src = projects.find((p) => p.id === id);
            if (!src) return;
            const copy: MotionProject = {
              ...structuredClone(src),
              id: `proj_dup_${Date.now().toString(36)}`,
              name: `${src.name} Copy`,
              updatedAt: 'Just now',
            };
            setProjects((list) => [copy, ...list]);
          }}
          onDeleteProject={(id) =>
            setProjects((list) => list.filter((p) => p.id !== id))
          }
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdate={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

export default App;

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
import { probeMediaDuration } from './engine/mediaProbe';
import { NewProjectModal } from './components/NewProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { EditorShell } from './components/EditorShell';
import { createUniqueId } from './engine/uniqueId';

const PROJECTS_KEY = 'motionstudio_projects_v1';
const SETTINGS_KEY = 'motionstudio_settings_v1';
const LAST_PROJECT_KEY = 'motionstudio_last_project_v1';

function loadStoredProjects(): MotionProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MotionProject[];
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (p): p is MotionProject =>
              !!p &&
              typeof p === 'object' &&
              typeof (p as MotionProject).id === 'string' &&
              typeof (p as MotionProject).name === 'string' &&
              Array.isArray((p as MotionProject).layers),
          )
          .map(repairProjectMediaLinks);
      }
    }
  } catch {
    // Ignore unreadable storage
  }
  return [];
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
    const list = projects;
    const params = new URLSearchParams(window.location.search);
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
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<MotionProject[]>([]);
  const [redoStack, setRedoStack] = useState<MotionProject[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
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

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      if (activeProjectId) localStorage.setItem(LAST_PROJECT_KEY, activeProjectId);
      else localStorage.removeItem(LAST_PROJECT_KEY);
    } catch {
      // Ignore quota errors
    }
  }, [activeProjectId]);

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
        setStorageWarning(null);
      } catch {
        // Do not pretend the edit was saved when the browser storage is full.
        setStorageWarning(
          'Storage is full. Your last edits are not saved. Export the project, or remove large media and save again.',
        );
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
      setStorageWarning(null);
    } catch {
      setStorageWarning(
        'Storage is full. Your edits are not saved. Export the project, or remove large media and save again.',
      );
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
            id: createUniqueId('proj_import'),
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
      id: createUniqueId('med'),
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
              id: createUniqueId('proj_duplicate'),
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

      {storageWarning && (
        <div
          role="alert"
          className="fixed left-2 right-2 z-[100] flex items-start gap-2 rounded-[8px] border px-3 py-2 text-[12px]"
          style={{
            top: 'calc(58px + env(safe-area-inset-top))',
            backgroundColor: 'var(--ms-panel)',
            borderColor: '#f59e0b',
            color: 'var(--ms-text)',
            boxShadow: 'var(--ms-shadow-elevated)',
          }}
        >
          <span className="flex-1 leading-snug">{storageWarning}</span>
          <button
            type="button"
            aria-label="Dismiss storage warning"
            onClick={() => setStorageWarning(null)}
            className="shrink-0 cursor-pointer px-1"
            style={{ color: 'var(--ms-text-muted)' }}
          >
            ✕
          </button>
        </div>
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

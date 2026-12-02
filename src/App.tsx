import React, { useEffect, useState } from 'react';
import type { MediaAsset, MotionProject, StudioSettings } from './engine/types';
import {
  createEmptyProject,
  createNewLayer,
  createStarterProjects,
  DEFAULT_SETTINGS,
} from './engine/projectStore';
import { StarterHome } from './components/StarterHome';
import { NewProjectModal } from './components/NewProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { EditorShell } from './components/EditorShell';

const PROJECTS_KEY = 'motionstudio_projects_v1';
const SETTINGS_KEY = 'motionstudio_settings_v1';

function loadStoredProjects(): MotionProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MotionProject[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback to deterministic starter projects
  }
  return createStarterProjects();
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
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const list = loadStoredProjects();
      return list[0]?.id ?? null;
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
    root.style.setProperty('--ms-accent', settings.accentColor);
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

  // Persist projects when autosave enabled
  useEffect(() => {
    if (!settings.autosaveEnabled) return;
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
      setSaveStatus('Saved');
    } catch {
      // Ignore quota errors
    }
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

  const handleImportProjectFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as MotionProject;
        if (parsed && parsed.name && Array.isArray(parsed.layers)) {
          const imported: MotionProject = {
            ...parsed,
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

  const handleImportMediaDirect = (files: FileList) => {
    const firstFile = files[0];
    if (!firstFile) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const kind: MediaAsset['kind'] = firstFile.type.startsWith('video/')
        ? 'video'
        : firstFile.type.startsWith('audio/')
          ? 'audio'
          : 'image';
      const asset: MediaAsset = {
        id: `med_${Date.now().toString(36)}`,
        name: firstFile.name,
        kind,
        dataUrl,
        sizeBytes: firstFile.size,
        addedAt: 'Just now',
      };
      const proj = createEmptyProject({
        name: firstFile.name.replace(/\.[^/.]+$/, '') || 'Media Composition',
        width: 1920,
        height: 1080,
        fps: 30,
        duration: 8,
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
    reader.readAsDataURL(firstFile);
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
          onCreateFromTemplate={handleCreateProject}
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

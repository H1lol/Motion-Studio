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
import { createMediaImportProject, inferMediaKind } from './engine/mediaImport';
import { validateImportedProject } from './engine/projectImport';
import { persistProjects } from './engine/storagePersistence';
import { NewProjectModal } from './components/NewProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { EditorShell } from './components/EditorShell';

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
  const [saveStatus, setSaveStatus] = useState<'Saved' | 'Unsaved' | 'Error'>('Saved');
  const [appFeedback, setImportFeedback] = useState<string | null>(null);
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
    const isInitialProjectLoad = firstSaveRef.current;
    if (isInitialProjectLoad) firstSaveRef.current = false;
    if (!settings.autosaveEnabled || isInitialProjectLoad) return;

    setSaveStatus('Unsaved');
    const timer = window.setTimeout(() => {
      const result = persistProjects(PROJECTS_KEY, projects, () => window.localStorage);
      if (result.ok) {
        setSaveStatus('Saved');
        setAppFeedback(null);
      } else {
        setSaveStatus('Error');
        setAppFeedback(result.message);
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
    const result = persistProjects(PROJECTS_KEY, projects, () => window.localStorage);
    if (result.ok) {
      setSaveStatus('Saved');
      setAppFeedback(null);
    } else {
      setSaveStatus('Error');
      setAppFeedback(result.message);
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
    reader.onerror = () => {
      setImportFeedback(`Could not open “${file.name}”: the file could not be read.`);
    };
    reader.onabort = () => {
      setImportFeedback(`Import of “${file.name}” was cancelled.`);
    };
    reader.onload = () => {
      let parsed: unknown;
      try {
        const source = typeof reader.result === 'string' ? reader.result : '';
        if (!source.trim()) {
          setImportFeedback(`Could not open “${file.name}”: the file is empty.`);
          return;
        }
        parsed = JSON.parse(source) as unknown;
      } catch {
        setImportFeedback(`Could not open “${file.name}”: this is not valid project JSON.`);
        return;
      }

      const validation = validateImportedProject(parsed);
      if (!validation.ok) {
        setImportFeedback(`Could not open “${file.name}”: ${validation.message}`);
        return;
      }

      const imported: MotionProject = {
        ...repairProjectMediaLinks(validation.project),
        id: `proj_imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        updatedAt: 'Imported',
      };
      setProjects((list) => [imported, ...list]);
      openProject(imported.id);
      setImportFeedback(`Opened project “${imported.name}”.`);
    };
    try {
      reader.readAsText(file);
    } catch {
      setImportFeedback(`Could not open “${file.name}”: the file could not be read.`);
    }
  };

  const handleImportMediaDirect = async (files: FileList) => {
    const selectedFiles = Array.from(files);
    if (selectedFiles.length === 0) return;

    setImportFeedback(null);
    const importedAssets: MediaAsset[] = [];
    let unsupportedCount = 0;
    let unreadableCount = 0;

    // Read sequentially to avoid decoding several large media files at once.
    for (const [index, file] of selectedFiles.entries()) {
      const kind = inferMediaKind(file.type, file.name);
      if (!kind) {
        unsupportedCount += 1;
        continue;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          if (typeof result === 'string' && result.length > 0) resolve(result);
          else reject(new Error('The selected file returned no media data.'));
        };
        reader.onerror = () => reject(reader.error ?? new Error('The selected file could not be read.'));
        reader.onabort = () => reject(new Error('The selected file read was cancelled.'));
        reader.readAsDataURL(file);
      }).catch(() => {
        unreadableCount += 1;
        return '';
      });

      if (!dataUrl) continue;
      const duration = kind === 'image' ? null : await probeMediaDuration(dataUrl, kind);
      importedAssets.push({
        id: `med_${Date.now().toString(36)}_${index.toString(36)}`,
        name: file.name,
        kind,
        dataUrl,
        sizeBytes: file.size,
        addedAt: 'Just now',
        duration: duration ?? undefined,
      });
    }

    const project = createMediaImportProject(importedAssets);
    if (!project) {
      setImportFeedback(
        `No media was imported. ${unsupportedCount + unreadableCount} file(s) were unsupported or unreadable.`,
      );
      return;
    }

    setProjects((list) => [project, ...list]);
    openProject(project.id);
    const skipped = unsupportedCount + unreadableCount;
    setImportFeedback(
      `Imported ${importedAssets.length} media file(s) into “${project.name}”.${skipped > 0 ? ` Skipped ${skipped} unsupported or unreadable file(s).` : ''}`,
    );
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

      {appFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="fixed z-[80] bottom-4 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-md flex items-start gap-3 rounded-xl border px-4 py-3 shadow-xl"
          style={{
            backgroundColor: 'var(--ms-panel)',
            borderColor: 'var(--ms-border-strong)',
            color: 'var(--ms-text)',
            paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
          }}
        >
          <span className="min-w-0 flex-1 text-[12px] leading-relaxed">{appFeedback}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setImportFeedback(null)}
            className="shrink-0 min-w-11 min-h-11 rounded-lg border"
            style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

export default App;

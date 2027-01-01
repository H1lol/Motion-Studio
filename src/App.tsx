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
import { createIndexedDbProjectBackend, loadProjectCollection, saveProjectCollection, PROJECT_AUTOSAVE_INTERVAL_MS } from './engine/projectPersistence';
import { createUniqueId } from './engine/uniqueId';
import { NewProjectModal } from './components/NewProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { EditorShell } from './components/EditorShell';

const PROJECTS_KEY = 'motionstudio_projects_v1';
const PROJECTS_BACKEND_KEY = 'motionstudio_projects_backend_v1';
const SETTINGS_KEY = 'motionstudio_settings_v1';
const LAST_PROJECT_KEY = 'motionstudio_last_project_v1';
const projectBackend = createIndexedDbProjectBackend();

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

function writeLegacyProjects(projects: MotionProject[]) {
  const result = persistProjects(PROJECTS_KEY, projects, () => window.localStorage);
  if (!result.ok) return result;
  try {
    localStorage.setItem(PROJECTS_BACKEND_KEY, 'legacy');
    return result;
  } catch {
    return {
      ok: false as const,
      reason: 'unavailable' as const,
      message: 'Save failed: the fallback storage marker could not be written. Keep this session open and export a project backup before retrying.',
    };
  }
}

function clearLegacyProjects() {
  // IndexedDB has already committed the newer collection before this runs.
  // Mark it authoritative first; if localStorage is full, remove the old large
  // payload to free quota and then retry the small marker write.
  try {
    localStorage.setItem(PROJECTS_BACKEND_KEY, 'indexeddb');
    localStorage.removeItem(PROJECTS_KEY);
    return;
  } catch (firstError) {
    try {
      localStorage.removeItem(PROJECTS_KEY);
      localStorage.setItem(PROJECTS_BACKEND_KEY, 'indexeddb');
    } catch {
      throw firstError;
    }
  }
}

function getLegacyProjectPreference(): 'legacy' | 'indexeddb' | 'none' {
  try {
    const value = localStorage.getItem(PROJECTS_BACKEND_KEY);
    return value === 'legacy' || value === 'indexeddb' ? value : 'none';
  } catch {
    return 'none';
  }
}

function resolveProjectIdForCollection(list: MotionProject[], current: string | null): string | null {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('project');
  if (requested && list.some((project) => project.id === requested)) return requested;
  if (params.get('autostart') === '1') return list[0]?.id ?? null;
  if (current && list.some((project) => project.id === current)) return current;
  try {
    const last = localStorage.getItem(LAST_PROJECT_KEY);
    if (last && list.some((project) => project.id === last)) return last;
  } catch {
    // Ignore unavailable last-project preference.
  }
  return null;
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
  const [projectStoreReady, setProjectStoreReady] = useState(false);
  const [projectStoreError, setProjectStoreError] = useState<string | null>(null);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const lastPersistedProjectsRef = useRef<MotionProject[]>(projects);
  const saveSequenceRef = useRef(0);
  const [settings, setSettings] = useState<StudioSettings>(loadStoredSettings);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => resolveProjectIdForCollection(projects, null));

  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'Saved' | 'Unsaved' | 'Error'>('Saved');
  const [appFeedback, setAppFeedback] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<MotionProject[]>([]);
  const [redoStack, setRedoStack] = useState<MotionProject[]>([]);

  // Hydrate project documents from IndexedDB before making editing controls
  // available. Existing localStorage projects are migrated without deleting
  // their copy until the IndexedDB transaction commits.
  useEffect(() => {
    let cancelled = false;
    void loadProjectCollection(projectBackend, {
      read: loadStoredProjects,
      write: writeLegacyProjects,
      clear: clearLegacyProjects,
      preference: getLegacyProjectPreference,
    }).then((stored) => {
      if (cancelled) return;
      const repaired = stored
        .filter(
          (project): project is MotionProject =>
            !!project &&
            typeof project.id === 'string' &&
            typeof project.name === 'string' &&
            Array.isArray(project.layers),
        )
        .map(repairProjectMediaLinks);
      lastPersistedProjectsRef.current = repaired;
      setProjects(repaired);
      setActiveProjectId((current) => resolveProjectIdForCollection(repaired, current));
    }).catch((error) => {
      setProjectStoreError(error instanceof Error ? error.message : 'Saved project storage could not be opened.');
    }).finally(() => {
      if (!cancelled) setProjectStoreReady(true);
    });
    return () => { cancelled = true; };
  }, []);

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

  const persistProjectSnapshot = (snapshot: MotionProject[]) => {
    const sequence = ++saveSequenceRef.current;
    return saveProjectCollection(projectBackend, snapshot, {
      read: loadStoredProjects,
      write: writeLegacyProjects,
      clear: clearLegacyProjects,
      preference: getLegacyProjectPreference,
    }).then((result) => {
      if (result.ok) lastPersistedProjectsRef.current = snapshot;
      if (sequence !== saveSequenceRef.current) return;
      if (result.ok) {
        setSaveStatus(projectsRef.current === snapshot ? 'Saved' : 'Unsaved');
        setAppFeedback(null);
      } else {
        setSaveStatus('Error');
        setAppFeedback(result.message);
      }
    });
  };

  // Mark every edit unsaved immediately; the periodic writer persists the
  // latest immutable collection every ten minutes, not on every UI keystroke.
  useEffect(() => {
    if (!projectStoreReady) return;
    if (projects !== lastPersistedProjectsRef.current) setSaveStatus('Unsaved');
  }, [projects, projectStoreReady]);

  useEffect(() => {
    if (!projectStoreReady || !settings.autosaveEnabled) return;
    const timer = window.setInterval(() => {
      const latest = projectsRef.current;
      if (latest === lastPersistedProjectsRef.current) return;
      void persistProjectSnapshot(latest);
    }, PROJECT_AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [projectStoreReady, settings.autosaveEnabled]);

  // Android may pause the timer when the app is backgrounded; make one
  // best-effort recovery write as soon as the document becomes hidden.
  useEffect(() => {
    if (!projectStoreReady) return;
    const saveWhenHidden = () => {
      if (!document.hidden || !settings.autosaveEnabled) return;
      const latest = projectsRef.current;
      if (latest !== lastPersistedProjectsRef.current) void persistProjectSnapshot(latest);
    };
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => document.removeEventListener('visibilitychange', saveWhenHidden);
  }, [projectStoreReady, settings.autosaveEnabled]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const openProject = (id: string) => {
    setUndoStack([]);
    setRedoStack([]);
    setSaveStatus(
      projectsRef.current === lastPersistedProjectsRef.current ? 'Saved' : 'Unsaved',
    );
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
    void persistProjectSnapshot(projectsRef.current);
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
      setAppFeedback(`Could not open “${file.name}”: the file could not be read.`);
    };
    reader.onabort = () => {
      setAppFeedback(`Import of “${file.name}” was cancelled.`);
    };
    reader.onload = () => {
      let parsed: unknown;
      try {
        const source = typeof reader.result === 'string' ? reader.result : '';
        if (!source.trim()) {
          setAppFeedback(`Could not open “${file.name}”: the file is empty.`);
          return;
        }
        parsed = JSON.parse(source) as unknown;
      } catch {
        setAppFeedback(`Could not open “${file.name}”: this is not valid project JSON.`);
        return;
      }

      const validation = validateImportedProject(parsed);
      if (!validation.ok) {
        setAppFeedback(`Could not open “${file.name}”: ${validation.message}`);
        return;
      }

      const imported: MotionProject = {
        ...repairProjectMediaLinks(validation.project),
        id: createUniqueId('proj_imp'),
        updatedAt: 'Imported',
      };
      setProjects((list) => [imported, ...list]);
      openProject(imported.id);
      setAppFeedback(`Opened project “${imported.name}”.`);
    };
    try {
      reader.readAsText(file);
    } catch {
      setAppFeedback(`Could not open “${file.name}”: the file could not be read.`);
    }
  };

  const handleImportMediaDirect = async (files: FileList) => {
    const selectedFiles = Array.from(files);
    if (selectedFiles.length === 0) return;

    setAppFeedback(null);
    const importedAssets: MediaAsset[] = [];
    let unsupportedCount = 0;
    let unreadableCount = 0;

    // Read sequentially to avoid decoding several large media files at once.
    for (const file of selectedFiles) {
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
        id: createUniqueId('med'),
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
      setAppFeedback(
        `No media was imported. ${unsupportedCount + unreadableCount} file(s) were unsupported or unreadable.`,
      );
      return;
    }

    setProjects((list) => [project, ...list]);
    openProject(project.id);
    const skipped = unsupportedCount + unreadableCount;
    setAppFeedback(
      `Imported ${importedAssets.length} media file(s) into “${project.name}”.${skipped > 0 ? ` Skipped ${skipped} unsupported or unreadable file(s).` : ''}`,
    );
  };

  if (projectStoreError) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }} role="alert">
        <section className="w-full max-w-md rounded-2xl border p-5 flex flex-col gap-4" style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}>
          <h1 className="text-lg font-semibold">Saved projects are temporarily unavailable</h1>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--ms-text-muted)' }}>{projectStoreError}</p>
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-xl px-4 font-semibold" style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}>Retry project storage</button>
        </section>
      </main>
    );
  }

  if (!projectStoreReady) {
    return (
      <main
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }}
        aria-busy="true"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-3">
          <img src="/branding/ic_motion_studio_logo.png" alt="" className="h-12 w-12" />
          <span className="text-sm font-semibold">Loading Motion Studio projects…</span>
        </div>
      </main>
    );
  }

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
              id: createUniqueId('proj_dup'),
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
            onClick={() => setAppFeedback(null)}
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

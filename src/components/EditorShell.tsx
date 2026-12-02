import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Command,
  Download,
  History,
  ImagePlus,
  Layers,
  MousePointer,
  Redo2,
  Save,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Type,
  Undo2,
} from 'lucide-react';
import type {
  AppliedEffect,
  CaptionCue,
  InterpolationType,
  KeyframeProperty,
  Layer3DProps,
  LayerTransform,
  LayerType,
  MediaAsset,
  MotionProject,
  ProjectSnapshot,
  RenderJob,
  StudioLayer,
  StudioSettings,
  WorkspaceId,
} from '../engine/types';
import { createNewLayer, upsertLayerKeyframe } from '../engine/projectStore';
import { evaluateLayerTransform } from '../engine/interpolator';
import {
  exportViaNativeEngine,
  renderFrameViaNativeEngine,
  type NativeHistogram,
  type NativeRenderResponse,
} from '../engine/nativeClient';
import { studioAudioEngine } from '../engine/audioEngine';
import { CompositionViewer } from './CompositionViewer';
import { TimelinePanel } from './TimelinePanel';
import { InspectorPanel } from './InspectorPanel';
import { NodesWorkspace } from './NodesWorkspace';
import { Stage3DWorkspace } from './Stage3DWorkspace';
import { ColorWorkspace } from './ColorWorkspace';
import { AudioWorkspace } from './AudioWorkspace';
import { ScriptWorkspace } from './ScriptWorkspace';
import { ExportWorkspace } from './ExportWorkspace';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { SnapshotsModal } from './SnapshotsModal';

interface EditorShellProps {
  project: MotionProject;
  settings: StudioSettings;
  onChangeProject: (next: MotionProject, recordHistory?: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: 'Saved' | 'Unsaved';
  onSave: () => void;
  onBackHome: () => void;
  onOpenSettings: () => void;
}

const WORKSPACES: WorkspaceId[] = [
  'Edit',
  'Animation',
  'Compositing',
  'Nodes',
  '3D',
  'Color',
  'Audio',
  'Script',
  'Export',
];

const SNAPSHOTS_KEY = 'motionstudio_snapshots_v1';

function loadSnapshots(projectId: string): ProjectSnapshot[] {
  try {
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, ProjectSnapshot[]>;
    return Array.isArray(map[projectId]) ? map[projectId] : [];
  } catch {
    return [];
  }
}

function saveSnapshots(projectId: string, list: ProjectSnapshot[]) {
  try {
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, ProjectSnapshot[]>) : {};
    map[projectId] = list.slice(0, 15);
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export const EditorShell: React.FC<EditorShellProps> = ({
  project,
  settings,
  onChangeProject,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  saveStatus,
  onSave,
  onBackHome,
  onOpenSettings,
}) => {
  const [workspace, setWorkspace] = useState<WorkspaceId>('Edit');
  const [currentTime, setCurrentTime] = useState(1.2);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loop, setLoop] = useState(true);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    project.layers[0]?.id ?? null,
  );
  const [snapEnabled, setSnapEnabled] = useState(settings.defaultSnap);
  const [showGrid, setShowGrid] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(settings.showSafeAreas);
  const [showGraphEditor, setShowGraphEditor] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'inspector' | 'effects' | 'media'>('inspector');
  const [mobilePane, setMobilePane] = useState<'viewer' | 'inspector'>('viewer');
  const [activeTool, setActiveTool] = useState<'select' | 'text' | 'shape'>('select');
  const [renderQueue, setRenderQueue] = useState<RenderJob[]>([]);
  const [nativeHistogram, setNativeHistogram] = useState<NativeHistogram | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>(() => loadSnapshots(project.id));

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const msprojJsonRef = useRef<string>('');
  const canceledJobsRef = useRef<Set<string>>(new Set());
  const exportTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    setSnapshots(loadSnapshots(project.id));
  }, [project.id]);

  const switchWorkspace = (ws: WorkspaceId) => {
    setWorkspace(ws);
    if (ws === 'Animation') {
      setShowGraphEditor(true);
    } else if (ws === 'Edit') {
      setShowGraphEditor(false);
    }
    if (ws === 'Compositing') {
      setInspectorTab('effects');
    }
  };

  // Sync audio playback with transport
  useEffect(() => {
    studioAudioEngine.syncPlayback(project, currentTime, isPlaying);
  }, [isPlaying, project.id, project.masterGainDb]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000) * playbackRate;
      last = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next < 0) return loop ? project.duration : 0;
        if (next >= project.duration) {
          if (loop) return 0;
          setIsPlaying(false);
          return project.duration;
        }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, loop, playbackRate, project.duration]);

  // Clean up any in-flight export creep timers and audio on unmount
  useEffect(() => {
    const timers = exportTimersRef.current;
    return () => {
      studioAudioEngine.stopAll();
      for (const id of timers.values()) {
        window.clearInterval(id);
      }
      timers.clear();
    };
  }, []);

  const clearExportTimer = (jobId: string) => {
    const existing = exportTimersRef.current.get(jobId);
    if (existing !== undefined) {
      window.clearInterval(existing);
      exportTimersRef.current.delete(jobId);
    }
  };

  const startNativeExport = async (job: RenderJob) => {
    canceledJobsRef.current.delete(job.id);
    clearExportTimer(job.id);

    const creepTimer = window.setInterval(() => {
      setRenderQueue((prev) =>
        prev.map((j) =>
          j.id === job.id && j.status === 'rendering'
            ? { ...j, progress: Math.min(88, j.progress + 7) }
            : j,
        ),
      );
    }, 320);
    exportTimersRef.current.set(job.id, creepTimer);

    try {
      const res = await exportViaNativeEngine(project, job);
      clearExportTimer(job.id);
      if (canceledJobsRef.current.has(job.id)) return;

      if (res.ok && res.downloadUrl) {
        setRenderQueue((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 100,
                  downloadUrl: res.downloadUrl,
                  sizeBytes: res.sizeBytes,
                  errorMessage: undefined,
                }
              : j,
          ),
        );
      } else {
        setRenderQueue((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  status: 'failed',
                  progress: 0,
                  errorMessage: res.error || 'Native FFmpeg export failed',
                }
              : j,
          ),
        );
      }
    } catch (err) {
      clearExportTimer(job.id);
      if (canceledJobsRef.current.has(job.id)) return;
      setRenderQueue((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                status: 'failed',
                progress: 0,
                errorMessage: err instanceof Error ? err.message : 'Export request failed',
              }
            : j,
        ),
      );
    }
  };

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? null;

  const updateLayer = (id: string, patch: Partial<StudioLayer>, recordHistory = true) => {
    onChangeProject(
      {
        ...project,
        updatedAt: 'Just now',
        layers: project.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      },
      recordHistory,
    );
  };

  const handleUpdateDuration = (nextDuration: number, extendBoundaryLayers = false) => {
    const clamped = Math.min(600, Math.max(1, Math.round(nextDuration * 10) / 10));
    const prevDur = project.duration;
    onChangeProject(
      {
        ...project,
        updatedAt: 'Just now',
        duration: clamped,
        layers: extendBoundaryLayers && clamped > prevDur
          ? project.layers.map((l) => {
              const end = l.startTime + l.duration;
              if (end >= prevDur - 0.15) {
                return {
                  ...l,
                  duration: Math.max(0.2, Math.round((clamped - l.startTime) * 100) / 100),
                };
              }
              return l;
            })
          : project.layers,
      },
      true,
    );
    setCurrentTime((t) => Math.min(clamped, Math.max(0, t)));
  };

  const handleUpdateLayerAndDuration = (
    layerId: string,
    patch: Partial<StudioLayer>,
    nextDuration: number,
    recordHistory = true,
  ) => {
    const clampedDuration = Math.min(600, Math.max(1, Math.round(nextDuration * 10) / 10));
    onChangeProject(
      {
        ...project,
        updatedAt: 'Just now',
        duration: Math.max(project.duration, clampedDuration),
        layers: project.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
      },
      recordHistory,
    );
  };

  const handleUpdateLayerTransform = (id: string, patch: Partial<LayerTransform>) => {
    onChangeProject(
      {
        ...project,
        updatedAt: 'Just now',
        layers: project.layers.map((l) => {
          if (l.id !== id) return l;
          let nextLayer: StudioLayer = {
            ...l,
            transform: { ...l.transform, ...patch },
          };
          const kfProps: KeyframeProperty[] = ['x', 'y', 'z', 'scale', 'rotation', 'opacity'];
          for (const prop of kfProps) {
            const nextVal = patch[prop];
            if (typeof nextVal === 'number' && (nextLayer.keyframes[prop]?.length ?? 0) > 0) {
              nextLayer = upsertLayerKeyframe(nextLayer, prop, currentTime, nextVal);
            }
          }
          return nextLayer;
        }),
      },
      false,
    );
  };

  const handleReorderLayer = (id: string, dir: 'up' | 'down') => {
    const idx = project.layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= project.layers.length) return;
    const nextLayers = [...project.layers];
    const [item] = nextLayers.splice(idx, 1);
    nextLayers.splice(targetIdx, 0, item);
    onChangeProject(
      {
        ...project,
        updatedAt: 'Just now',
        layers: nextLayers,
      },
      true,
    );
  };

  const updateTransform = (
    id: string,
    prop: keyof LayerTransform,
    value: number,
  ) => {
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: project.layers.map((l) => {
        if (l.id !== id) return l;
        const nextLayer: StudioLayer = {
          ...l,
          transform: { ...l.transform, [prop]: value },
        };
        if (
          (prop === 'x' || prop === 'y' || prop === 'z' || prop === 'scale' || prop === 'rotation' || prop === 'opacity') &&
          (l.keyframes[prop]?.length ?? 0) > 0
        ) {
          return upsertLayerKeyframe(nextLayer, prop, currentTime, value);
        }
        return nextLayer;
      }),
    });
  };

  const toggleKeyframeAtPlayhead = (layerId: string, prop: KeyframeProperty) => {
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: project.layers.map((l) => {
        if (l.id !== layerId) return l;
        const existing = l.keyframes[prop] ?? [];
        const atPlayhead = existing.find((k) => Math.abs(k.time - currentTime) < 0.06);
        if (atPlayhead) {
          return {
            ...l,
            keyframes: {
              ...l.keyframes,
              [prop]: existing.filter((k) => k.id !== atPlayhead.id),
            },
          };
        }
        const evaluated = evaluateLayerTransform(l, currentTime, project);
        return upsertLayerKeyframe(l, prop, currentTime, evaluated[prop]);
      }),
    });
  };

  const updateKeyframeInterpolation = (
    layerId: string,
    prop: KeyframeProperty,
    kfId: string,
    mode: InterpolationType,
  ) => {
    onChangeProject({
      ...project,
      layers: project.layers.map((l) => {
        if (l.id !== layerId) return l;
        return {
          ...l,
          keyframes: {
            ...l.keyframes,
            [prop]: (l.keyframes[prop] ?? []).map((k) =>
              k.id === kfId ? { ...k, interpolation: mode } : k,
            ),
          },
        };
      }),
    });
  };

  const addLayer = (type: LayerType) => {
    const newLyr = createNewLayer(type, project.duration, project.layers.length + 1);
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: [newLyr, ...project.layers],
    });
    setSelectedLayerId(newLyr.id);
    setActiveTool('select');
  };

  const duplicateLayer = (id: string) => {
    const src = project.layers.find((l) => l.id === id);
    if (!src) return;
    const copy: StudioLayer = {
      ...structuredClone(src),
      id: `lyr_copy_${Date.now().toString(36)}`,
      name: `${src.name} Copy`,
      transform: { ...src.transform, x: src.transform.x + 28, y: src.transform.y + 28 },
    };
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: [copy, ...project.layers],
    });
    setSelectedLayerId(copy.id);
  };

  const deleteLayer = (id: string) => {
    const nextLayers = project.layers.filter((l) => l.id !== id);
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: nextLayers,
    });
    setSelectedLayerId(nextLayers[0]?.id ?? null);
  };

  const splitSelectedAtPlayhead = () => {
    if (!selectedLayer) return;
    if (
      currentTime <= selectedLayer.startTime + 0.1 ||
      currentTime >= selectedLayer.startTime + selectedLayer.duration - 0.1
    ) {
      return;
    }
    const leftDur = Math.round((currentTime - selectedLayer.startTime) * 100) / 100;
    const rightDur = Math.round((selectedLayer.duration - leftDur) * 100) / 100;
    const rightHalf: StudioLayer = {
      ...structuredClone(selectedLayer),
      id: `lyr_split_${Date.now().toString(36)}`,
      name: `${selectedLayer.name} (2)`,
      startTime: currentTime,
      duration: rightDur,
    };
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: project.layers.flatMap((l) =>
        l.id === selectedLayer.id ? [{ ...l, duration: leftDur }, rightHalf] : [l],
      ),
    });
  };

  const addMarkerAtPlayhead = () => {
    onChangeProject({
      ...project,
      markers: [
        ...project.markers,
        {
          id: `mk_${Date.now().toString(36)}`,
          time: currentTime,
          label: `Marker ${project.markers.length + 1}`,
          color: '#a78bfa',
        },
      ],
    });
  };

  // Global Keyboard shortcuts (Command Palette, Playback, J/K/L, Split, Marker, Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaybackRate(1);
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'k') {
        setIsPlaying(false);
        setPlaybackRate(1);
      } else if (e.key.toLowerCase() === 'l') {
        setPlaybackRate(2);
        setIsPlaying(true);
      } else if (e.key.toLowerCase() === 'j') {
        setPlaybackRate(-1);
        setIsPlaying(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        splitSelectedAtPlayhead();
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
        addMarkerAtPlayhead();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onUndo, onRedo, selectedLayer, currentTime, project]);

  const handleImportMedia = (files: FileList) => {
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const kind: MediaAsset['kind'] = file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'image';
        const asset: MediaAsset = {
          id: `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          name: file.name,
          kind,
          dataUrl,
          sizeBytes: file.size,
          addedAt: 'Just now',
        };
        const layerType: LayerType = kind === 'audio' ? 'audio' : kind === 'video' ? 'video' : 'image';
        const layer = createNewLayer(layerType, project.duration, project.layers.length + 1, asset);
        onChangeProject({
          ...project,
          updatedAt: 'Just now',
          media: [asset, ...project.media],
          layers: [layer, ...project.layers],
        });
        setSelectedLayerId(layer.id);
        setInspectorTab('media');
      };
      reader.readAsDataURL(file);
    });
  };

  const handleNativeFrameData = (data: NativeRenderResponse) => {
    if (data.histogram) {
      setNativeHistogram(data.histogram);
    }
    if (data.msprojJson) {
      msprojJsonRef.current = data.msprojJson;
    }
  };

  const exportFramePng = async () => {
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    try {
      const res = await renderFrameViaNativeEngine(
        project,
        currentTime,
        Math.min(1280, Math.max(64, project.width)),
        Math.min(1280, Math.max(64, project.height)),
        undefined,
        !canvasRef.current,
      );
      if (res.ok && res.framePngDataUrl) {
        if (res.msprojJson) msprojJsonRef.current = res.msprojJson;
        if (res.histogram) setNativeHistogram(res.histogram);
        const a = document.createElement('a');
        a.href = res.framePngDataUrl;
        a.download = `${slug}_frame.png`;
        a.click();
        return;
      }
    } catch {
      // Fallback to active canvas if native render unavailable
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}_frame.png`;
    a.click();
  };

  const downloadProjectJson = async () => {
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    let content = msprojJsonRef.current;
    if (!content) {
      try {
        const res = await renderFrameViaNativeEngine(project, currentTime, 640, 360);
        if (res.ok && res.msprojJson) {
          content = res.msprojJson;
          msprojJsonRef.current = content;
        }
      } catch {
        // Fallback to project JSON
      }
    }
    const blob = new Blob([content || JSON.stringify(project, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.msproj`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleJobAction = (id: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => {
    if (action === 'cancel') {
      canceledJobsRef.current.add(id);
      clearExportTimer(id);
    }
    const targetJob = renderQueue.find((j) => j.id === id);
    setRenderQueue((prev) =>
      prev.map((j) => {
        if (j.id !== id) return j;
        if (action === 'pause') return { ...j, status: 'paused' };
        if (action === 'resume') return { ...j, status: 'rendering' };
        if (action === 'cancel') return { ...j, status: 'canceled' };
        return { ...j, status: 'rendering', progress: 10, errorMessage: undefined, downloadUrl: undefined };
      }),
    );
    if (action === 'retry' && targetJob) {
      void startNativeExport({
        ...targetJob,
        status: 'rendering',
        progress: 10,
        errorMessage: undefined,
        downloadUrl: undefined,
      });
    }
  };

  const createSnapshot = (label: string) => {
    const snap: ProjectSnapshot = {
      id: `snap_${Date.now().toString(36)}`,
      label,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      projectJson: JSON.stringify(project),
    };
    const next = [snap, ...snapshots];
    setSnapshots(next);
    saveSnapshots(project.id, next);
  };

  const paletteCommands: PaletteCommand[] = [
    ...WORKSPACES.map((ws) => ({
      id: `ws_${ws}`,
      label: `Switch to ${ws} Workspace`,
      category: 'Workspace',
      run: () => switchWorkspace(ws),
    })),
    {
      id: 'add_text',
      label: 'Add Text Layer',
      category: 'Layer',
      run: () => addLayer('text'),
    },
    {
      id: 'add_shape',
      label: 'Add Shape Layer',
      category: 'Layer',
      run: () => addLayer('shape'),
    },
    {
      id: 'add_3d',
      label: 'Add 3D Stage Mesh',
      category: 'Layer',
      run: () => addLayer('3d'),
    },
    {
      id: 'toggle_play',
      label: isPlaying ? 'Pause Playback' : 'Play Composition',
      category: 'Transport',
      shortcut: 'Space',
      run: () => setIsPlaying((p) => !p),
    },
    {
      id: 'split_clip',
      label: 'Split Selected Layer at Playhead',
      category: 'Timeline',
      shortcut: 'S',
      run: splitSelectedAtPlayhead,
    },
    {
      id: 'add_marker',
      label: 'Add Marker at Playhead',
      category: 'Timeline',
      shortcut: 'M',
      run: addMarkerAtPlayhead,
    },
    {
      id: 'toggle_safe',
      label: showSafeAreas ? 'Hide Safe Areas' : 'Show Safe Areas',
      category: 'Viewer',
      run: () => setShowSafeAreas((v) => !v),
    },
    {
      id: 'toggle_grid',
      label: showGrid ? 'Hide Viewer Grid' : 'Show Viewer Grid',
      category: 'Viewer',
      run: () => setShowGrid((v) => !v),
    },
    {
      id: 'open_snapshots',
      label: 'Open Version Snapshots & Recovery',
      category: 'Project',
      run: () => setSnapshotsOpen(true),
    },
    {
      id: 'open_settings',
      label: 'Open Studio Settings',
      category: 'Studio',
      run: onOpenSettings,
    },
  ];

  return (
    <div
      className="h-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--ms-bg)', color: 'var(--ms-text)' }}
    >
      {/* Top Toolbar */}
      <header
        className="h-12 px-3 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to projects"
            className="p-1.5 rounded-md border cursor-pointer hover:opacity-90 shrink-0"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <img
            src="/branding/ic_motion_studio_logo.png"
            alt="MotionStudio"
            className="w-6 h-6 rounded shrink-0 hidden sm:block"
          />

          <span className="font-display text-sm font-semibold truncate max-w-[120px] sm:max-w-[180px]">
            {project.name}
          </span>

          <span
            className="text-[11px] font-mono hidden md:inline whitespace-nowrap"
            style={{ color: saveStatus === 'Saved' ? 'var(--ms-text-dim)' : '#f59e0b' }}
          >
            {saveStatus}
          </span>
        </div>

        {/* Workspace Switcher */}
        <nav
          aria-label="Workspaces"
          className="hidden xl:flex items-center gap-0.5 p-1 rounded-lg border"
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          {WORKSPACES.map((ws) => (
            <button
              key={ws}
              type="button"
              onClick={() => switchWorkspace(ws)}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
              style={{
                backgroundColor: workspace === ws ? 'var(--ms-surface)' : 'transparent',
                color: workspace === ws ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              {ws}
            </button>
          ))}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Command Palette (Ctrl+K)"
            className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-xs cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)', color: 'var(--ms-text-muted)' }}
          >
            <Command className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px]">Ctrl+K</span>
          </button>
          <button
            type="button"
            onClick={() => setSnapshotsOpen(true)}
            aria-label="Version Snapshots"
            className="p-1.5 rounded-md border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            className="p-1.5 rounded-md border cursor-pointer disabled:opacity-35"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            className="p-1.5 rounded-md border cursor-pointer disabled:opacity-35"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onSave}
            aria-label="Save project"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            className="p-1.5 rounded-md border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => switchWorkspace('Export')}
            aria-label="Export composition"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </header>

      {/* Scrollable Compact Workspace Bar (Mobile / Tablet / Narrow Desktop) */}
      <div
        className="xl:hidden flex items-center justify-between gap-2 px-3 py-1.5 border-b shrink-0"
        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          {WORKSPACES.map((ws) => (
            <button
              key={`mob_${ws}`}
              type="button"
              onClick={() => switchWorkspace(ws)}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: workspace === ws ? 'var(--ms-surface)' : 'transparent',
                color: workspace === ws ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              {ws}
            </button>
          ))}
        </div>
        {workspace !== 'Export' && workspace !== 'Script' && workspace !== 'Nodes' && (
          <div
            className="flex lg:hidden items-center p-0.5 rounded border shrink-0"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <button
              type="button"
              onClick={() => setMobilePane('viewer')}
              className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: mobilePane === 'viewer' ? 'var(--ms-surface)' : 'transparent',
                color: mobilePane === 'viewer' ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Viewer
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('inspector')}
              className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: mobilePane === 'inspector' ? 'var(--ms-surface)' : 'transparent',
                color: mobilePane === 'inspector' ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Panel
            </button>
          </div>
        )}
      </div>

      {/* Main Editor Area */}
      {workspace === 'Export' ? (
        <ExportWorkspace
          project={project}
          renderQueue={renderQueue}
          onQueueRender={(job) => {
            const queued: RenderJob = { ...job, status: 'rendering', progress: 12 };
            setRenderQueue((q) => [queued, ...q]);
            void startNativeExport(queued);
          }}
          onJobAction={handleJobAction}
          onExportFramePng={exportFramePng}
          onDownloadProjectJson={downloadProjectJson}
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Left Vertical Tool Rail (Desktop) */}
            <div
              className="hidden md:flex flex-col items-center gap-1.5 py-2.5 w-12 border-r shrink-0"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
            >
              <button
                type="button"
                onClick={() => setActiveTool('select')}
                aria-label="Selection tool"
                className="p-2 rounded-lg cursor-pointer"
                style={{
                  backgroundColor: activeTool === 'select' ? 'var(--ms-surface)' : 'transparent',
                  color: activeTool === 'select' ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                <MousePointer className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => addLayer('text')}
                aria-label="Add Text Layer"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Type className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => addLayer('shape')}
                aria-label="Add Shape Layer"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Square className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => addLayer('3d')}
                aria-label="Add 3D Layer"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Box className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('effects')}
                aria-label="Effects Browser"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{
                  color: inspectorTab === 'effects' ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                <Sparkles className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                aria-label="Import Media"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <ImagePlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('inspector')}
                aria-label="Layer Properties"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{
                  color: inspectorTab === 'inspector' ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                <Sliders className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowGraphEditor((v) => !v)}
                aria-label="Toggle Graph Editor"
                className="p-2 rounded-lg cursor-pointer hover:bg-white/5"
                style={{
                  color: showGraphEditor ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                <Layers className="w-4 h-4" />
              </button>
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*,audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleImportMedia(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
            </div>

            {/* Center Viewport: Script, Nodes, 3D Stage, or Composition Viewer */}
            <div className={`${mobilePane === 'viewer' || workspace === 'Script' || workspace === 'Nodes' ? 'flex' : 'hidden lg:flex'} flex-1 min-h-0 min-w-0 flex-col`}>
              {workspace === 'Script' ? (
                <ScriptWorkspace
                  project={project}
                  onApplyProject={(next) => onChangeProject(next, true)}
                />
              ) : workspace === 'Nodes' ? (
                <NodesWorkspace
                  project={project}
                  onUpdateNodes={(nodes, edges) =>
                    onChangeProject({ ...project, updatedAt: 'Just now', nodes, edges })
                  }
                />
              ) : workspace === '3D' ? (
                <Stage3DWorkspace
                  project={project}
                  currentTime={currentTime}
                  selectedLayerId={selectedLayerId}
                  onSelectLayer={(id) => setSelectedLayerId(id)}
                  onUpdateLayer3D={(id, patch, is3D, threeDPatch?: Partial<Layer3DProps>) =>
                    onChangeProject({
                      ...project,
                      updatedAt: 'Just now',
                      layers: project.layers.map((l) =>
                        l.id === id
                          ? {
                              ...l,
                              is3D: is3D ?? l.is3D,
                              transform: { ...l.transform, ...patch },
                              threeD: threeDPatch
                                ? {
                                    geometryKind: l.threeD?.geometryKind ?? 'plane',
                                    roughness: l.threeD?.roughness ?? 0.42,
                                    metalness: l.threeD?.metalness ?? 0.25,
                                    wireframe: l.threeD?.wireframe ?? false,
                                    ...threeDPatch,
                                  }
                                : l.threeD,
                            }
                          : l,
                      ),
                    })
                  }
                  onUpdateCameraFov={(cameraFov) =>
                    onChangeProject({ ...project, cameraFov }, false)
                  }
                />
              ) : (
                <CompositionViewer
                  project={project}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  loop={loop}
                  selectedLayerId={selectedLayerId}
                  showGrid={showGrid}
                  showSafeAreas={showSafeAreas}
                  canvasRef={canvasRef}
                  onSelectLayer={(id) => setSelectedLayerId(id)}
                  onUpdateLayerPosition={(id, x, y) => handleUpdateLayerTransform(id, { x, y })}
                  onUpdateLayerTransform={handleUpdateLayerTransform}
                  onUpdateLayer={(id, patch) => updateLayer(id, patch)}
                  onToggleKeyframe={toggleKeyframeAtPlayhead}
                  onDuplicateLayer={duplicateLayer}
                  onDeleteLayer={deleteLayer}
                  onReorderLayer={handleReorderLayer}
                  onOpenEffectsTab={() => setInspectorTab('effects')}
                  onTogglePlay={() => {
                    setPlaybackRate(1);
                    setIsPlaying((p) => !p);
                  }}
                  onStepFrame={(dir) => {
                    setIsPlaying(false);
                    const step = 1 / Math.max(1, project.fps);
                    setCurrentTime((t) =>
                      Math.min(project.duration, Math.max(0, t + dir * step)),
                    );
                  }}
                  onToggleLoop={() => setLoop((l) => !l)}
                  onToggleGrid={() => setShowGrid((g) => !g)}
                  onToggleSafeAreas={() => setShowSafeAreas((s) => !s)}
                  onAddQuickLayer={(type) => addLayer(type)}
                  onImportMedia={handleImportMedia}
                  onNativeFrameData={handleNativeFrameData}
                />
              )}
            </div>

            {/* Right Inspector / Effects / Media Dock */}
            {workspace !== 'Script' && workspace !== 'Nodes' && (
              <div className={`${mobilePane === 'inspector' ? 'flex flex-1 min-h-0' : 'hidden lg:flex'} lg:flex-none`}>
                <InspectorPanel
                  project={project}
                  settings={settings}
                  currentTime={currentTime}
                  selectedLayer={selectedLayer}
                  activeTab={inspectorTab}
                  onTabChange={setInspectorTab}
                  onUpdateLayer={(id, patch) => updateLayer(id, patch)}
                  onUpdateTransform={updateTransform}
                  onUpdateLayerTransform={handleUpdateLayerTransform}
                  onToggleKeyframe={toggleKeyframeAtPlayhead}
                  onDuplicateLayer={duplicateLayer}
                  onDeleteLayer={deleteLayer}
                  onReorderLayer={handleReorderLayer}
                  onAddEffect={(layerId, fx: AppliedEffect) => {
                    onChangeProject({
                      ...project,
                      updatedAt: 'Just now',
                      layers: project.layers.map((l) =>
                        l.id === layerId ? { ...l, effects: [...l.effects, fx] } : l,
                      ),
                    });
                  }}
                  onUpdateEffectParam={(layerId, effectId, key, value) => {
                    onChangeProject({
                      ...project,
                      layers: project.layers.map((l) =>
                        l.id === layerId
                          ? {
                              ...l,
                              effects: l.effects.map((fx) =>
                                fx.id === effectId
                                  ? { ...fx, params: { ...fx.params, [key]: value } }
                                  : fx,
                              ),
                            }
                          : l,
                      ),
                    });
                  }}
                  onToggleEffect={(layerId, effectId) => {
                    onChangeProject({
                      ...project,
                      layers: project.layers.map((l) =>
                        l.id === layerId
                          ? {
                              ...l,
                              effects: l.effects.map((fx) =>
                                fx.id === effectId ? { ...fx, enabled: !fx.enabled } : fx,
                              ),
                            }
                          : l,
                      ),
                    });
                  }}
                  onRemoveEffect={(layerId, effectId) => {
                    onChangeProject({
                      ...project,
                      layers: project.layers.map((l) =>
                        l.id === layerId
                          ? { ...l, effects: l.effects.filter((fx) => fx.id !== effectId) }
                          : l,
                      ),
                    });
                  }}
                  onImportMedia={handleImportMedia}
                  onAddMediaToTimeline={(asset) => {
                    const layerType: LayerType =
                      asset.kind === 'audio' ? 'audio' : asset.kind === 'video' ? 'video' : 'image';
                    const layer = createNewLayer(
                      layerType,
                      project.duration,
                      project.layers.length + 1,
                      asset,
                    );
                    onChangeProject({
                      ...project,
                      layers: [layer, ...project.layers],
                    });
                    setSelectedLayerId(layer.id);
                  }}
                />
              </div>
            )}
          </div>

          {/* Bottom Dock: Color, Audio, or Timeline */}
          {workspace === 'Color' ? (
            <ColorWorkspace
              project={project}
              currentTime={currentTime}
              nativeHistogram={nativeHistogram}
              onUpdateGrade={(colorGrade) =>
                onChangeProject({ ...project, updatedAt: 'Just now', colorGrade })
              }
            />
          ) : workspace === 'Audio' ? (
            <AudioWorkspace
              project={project}
              currentTime={currentTime}
              isPlaying={isPlaying}
              onUpdateMasterGain={(masterGainDb) =>
                onChangeProject({ ...project, masterGainDb })
              }
              onUpdateLayer={(id, patch) => updateLayer(id, patch)}
            />
          ) : (
            <TimelinePanel
              project={project}
              currentTime={currentTime}
              selectedLayerId={selectedLayerId}
              snapEnabled={snapEnabled}
              showGraphEditor={showGraphEditor}
              onToggleGraphEditor={setShowGraphEditor}
              onSeek={(t) => {
                setIsPlaying(false);
                setCurrentTime(t);
              }}
              onSelectLayer={(id) => setSelectedLayerId(id)}
              onToggleSnap={() => setSnapEnabled((s) => !s)}
              onAddLayer={addLayer}
              onSplitAtPlayhead={splitSelectedAtPlayhead}
              onAddMarker={addMarkerAtPlayhead}
              onUpdateLayer={updateLayer}
              onUpdateDuration={handleUpdateDuration}
              onUpdateLayerAndDuration={handleUpdateLayerAndDuration}
              onToggleKeyframeAtPlayhead={toggleKeyframeAtPlayhead}
              onUpdateKeyframeInterpolation={updateKeyframeInterpolation}
              onUpdateCaptions={(captions: CaptionCue[]) =>
                onChangeProject({ ...project, updatedAt: 'Just now', captions })
              }
            />
          )}
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <SnapshotsModal
        open={snapshotsOpen}
        snapshots={snapshots}
        onCreateSnapshot={createSnapshot}
        onRestoreSnapshot={(snap) => {
          try {
            const restored = JSON.parse(snap.projectJson) as MotionProject;
            onChangeProject(restored, true);
          } catch {
            // Ignore malformed snapshot
          }
        }}
        onDeleteSnapshot={(id) => {
          const next = snapshots.filter((s) => s.id !== id);
          setSnapshots(next);
          saveSnapshots(project.id, next);
        }}
        onClose={() => setSnapshotsOpen(false)}
      />
    </div>
  );
};

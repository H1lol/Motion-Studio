import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Box,
  Code2,
  Command,
  Download,
  History,
  ImagePlus,
  GitBranch,
  Keyboard,
  Layers,
  MoreHorizontal,
  MousePointer,
  Palette,
  Redo2,
  Save,
  Settings,
  Settings2,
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
import { createUniqueId } from '../engine/uniqueId';
import { saveModelAsset } from '../engine/modelAssetStore';
import { getPlaybackBounds, rippleDeleteLayer as rippleDeleteLayers } from '../engine/timelineOps';
import { probeMediaDuration } from '../engine/mediaProbe';
import { evaluateLayerTransform } from '../engine/interpolator';
import {
  exportViaNativeEngine,
  renderFrameViaNativeEngine,
  type NativeHistogram,
  type NativeRenderResponse,
} from '../engine/nativeClient';
import { studioAudioEngine } from '../engine/audioEngine';
import {
  buildWebmFileName,
  estimateAudioBitrate,
  estimateVideoBitrate,
  IDLE_WEBM_EXPORT,
  patchWebmDuration,
  pickWebmMimeType,
  projectHasExportAudio,
  type WebmExportState,
} from '../engine/webmExport';
import { CompositionViewer } from './CompositionViewer';
import { TimelinePanel, type TimelineObjectKind } from './TimelinePanel';
import { InspectorPanel } from './InspectorPanel';
// Heavy workspaces load on demand so a phone does not download three.js,
// the node graph and the exporter before the first frame is shown.
const NodesWorkspace = React.lazy(() =>
  import('./NodesWorkspace').then((m) => ({ default: m.NodesWorkspace })),
);
const Stage3DWorkspace = React.lazy(() =>
  import('./Stage3DWorkspace').then((m) => ({ default: m.Stage3DWorkspace })),
);
const ColorWorkspace = React.lazy(() =>
  import('./ColorWorkspace').then((m) => ({ default: m.ColorWorkspace })),
);
const AudioWorkspace = React.lazy(() =>
  import('./AudioWorkspace').then((m) => ({ default: m.AudioWorkspace })),
);
const ScriptWorkspace = React.lazy(() =>
  import('./ScriptWorkspace').then((m) => ({ default: m.ScriptWorkspace })),
);
const ExportWorkspace = React.lazy(() =>
  import('./ExportWorkspace').then((m) => ({ default: m.ExportWorkspace })),
);

const WorkspaceLoading: React.FC = () => (
  <div
    className="flex flex-1 min-h-[160px] items-center justify-center text-[11px]"
    style={{ color: 'var(--ms-text-dim)' }}
    role="status"
  >
    Loading workspace…
  </div>
);
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { SnapshotsModal } from './SnapshotsModal';
import { ShortcutsModal } from './ShortcutsModal';
import { CompositionSettingsModal } from './CompositionSettingsModal';

interface EditorShellProps {
  project: MotionProject;
  settings: StudioSettings;
  onChangeProject: (next: MotionProject, recordHistory?: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: 'Saved' | 'Unsaved' | 'Error';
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
];

// The Export panel is not a workspace tab. It opens from the Export button in
// the header and closes back to the workspace the user came from.

const WORKSPACE_ICONS: Record<WorkspaceId, React.ReactNode> = {
  Edit: <MousePointer className="w-3.5 h-3.5" />,
  Animation: <Activity className="w-3.5 h-3.5" />,
  Compositing: <Layers className="w-3.5 h-3.5" />,
  Nodes: <GitBranch className="w-3.5 h-3.5" />,
  '3D': <Box className="w-3.5 h-3.5" />,
  Color: <Palette className="w-3.5 h-3.5" />,
  Audio: <Activity className="w-3.5 h-3.5" />,
  Script: <Code2 className="w-3.5 h-3.5" />,
  Export: <Download className="w-3.5 h-3.5" />,
};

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
  const lastWorkspaceRef = useRef<WorkspaceId>('Edit');
  const workspaceBarRef = useRef<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // Keep the active mobile tab fully visible in the scrolling workspace bar.
  useEffect(() => {
    const scroller = workspaceBarRef.current;
    if (!scroller) return;
    const active = scroller.querySelector<HTMLButtonElement>('button[aria-current="true"]');
    if (!active) return;
    const target =
      active.offsetLeft - (scroller.clientWidth - active.offsetWidth) / 2;
    scroller.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }, [workspace]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    // The top bar has a backdrop blur, so a fixed overlay would only cover the
    // bar itself. Listen on the window instead to close on any outside tap.
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (moreMenuRef.current?.contains(target) || moreBtnRef.current?.contains(target))) {
        return;
      }
      setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [moreOpen]);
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
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [compositionSettingsOpen, setCompositionSettingsOpen] = useState(false);
  const [showGraphEditor, setShowGraphEditor] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'inspector' | 'effects' | 'media'>('inspector');
  const [mobilePane, setMobilePane] = useState<'viewer' | 'inspector'>('viewer');
  const [activeTool, setActiveTool] = useState<'select' | 'text' | 'shape'>('select');
  const [renderQueue, setRenderQueue] = useState<RenderJob[]>([]);
  const [nativeHistogram, setNativeHistogram] = useState<NativeHistogram | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>(() => loadSnapshots(project.id));
  const [webmExport, setWebmExport] = useState<WebmExportState>(IDLE_WEBM_EXPORT);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const msprojJsonRef = useRef<string>('');
  const canceledJobsRef = useRef<Set<string>>(new Set());
  const layerClipboardRef = useRef<StudioLayer | null>(null);
  const exportTimersRef = useRef<Map<string, number>>(new Map());
  const webmAbortRef = useRef(false);
  // While a WebM recording runs, the mix must play even though the transport is
  // not "playing" in the usual sense.
  const webmRecordingAudioRef = useRef(false);

  useEffect(() => {
    setSnapshots(loadSnapshots(project.id));
  }, [project.id]);

  const switchWorkspace = (ws: WorkspaceId) => {
    if (ws !== 'Export') lastWorkspaceRef.current = ws;
    setWorkspace(ws);
    if (ws === 'Color' || ws === 'Audio' || ws === 'Script' || ws === 'Nodes') {
      // Color and Audio keep their controls in the bottom dock, and Script and
      // Nodes use the full stage. On a phone the stage must stay visible.
      setMobilePane('viewer');
    }
    if (ws === 'Animation') {
      setShowGraphEditor(true);
    } else if (ws === 'Edit') {
      setShowGraphEditor(false);
    }
    if (ws === 'Compositing') {
      setInspectorTab('effects');
    }
  };

  // Esc closes the Export panel and returns to the editor workspace.
  useEffect(() => {
    if (workspace !== 'Export') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') switchWorkspace(lastWorkspaceRef.current);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [workspace]);

  // Sync audio playback with transport. This runs every frame so clips start
  // and stop on their own boundaries and seeks re-align the media.
  useEffect(() => {
    studioAudioEngine.syncPlayback(
      project,
      currentTime,
      isPlaying || webmRecordingAudioRef.current,
    );
  }, [isPlaying, currentTime, project]);

  // Playback animation loop, limited to the work area and the project's
  // frame rate. Accumulate real elapsed time between updates so 24/30 fps
  // projects do not trigger redundant 60 Hz React renders on mobile.
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();
    let accumulated = 0;
    const targetFps = Math.min(60, Math.max(1, Number.isFinite(project.fps) ? project.fps : 30));
    const frameDuration = 1 / targetFps;
    const { start: rangeStart, end: rangeEnd } = getPlaybackBounds(project);

    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)) * playbackRate;
      last = now;
      accumulated += dt;

      if (accumulated >= frameDuration) {
        // Advance by whole project frames and retain the fractional remainder.
        const frameAdvance = Math.floor(accumulated / frameDuration) * frameDuration;
        accumulated -= frameAdvance;
        setCurrentTime((prev) => {
          if (prev < rangeStart - 0.001 || prev >= rangeEnd - 0.001) {
            return rangeStart;
          }
          const next = prev + frameAdvance;
          if (next >= rangeEnd) {
            if (loop) return rangeStart;
            setIsPlaying(false);
            return rangeEnd;
          }
          if (next < rangeStart) {
            if (loop) return rangeEnd - 0.001;
            setIsPlaying(false);
            return rangeStart;
          }
          return next;
        });
      }

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, loop, playbackRate, project.duration, project.fps, project.inPoint, project.outPoint]);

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

  const reorderLayer = (id: string, targetIndex: number) => {
    const from = project.layers.findIndex((l) => l.id === id);
    if (from < 0) return;
    const next = [...project.layers];
    const [moved] = next.splice(from, 1);
    const insertAt = Math.max(0, Math.min(next.length, targetIndex));
    if (insertAt === from) return;
    next.splice(insertAt, 0, moved);
    onChangeProject({ ...project, updatedAt: 'Just now', layers: next }, true);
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
    // New layers start at the playhead, like an edit inserted into the sequence.
    const start = Math.min(
      Math.max(0, Math.round(currentTime * 1000) / 1000),
      Math.max(0, project.duration - 0.1),
    );
    newLyr.startTime = start;
    newLyr.duration = Math.max(0.1, Math.round((project.duration - start) * 1000) / 1000);
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: [newLyr, ...project.layers],
    });
    setSelectedLayerId(newLyr.id);
    setActiveTool('select');
  };

  const addObject = (kind: TimelineObjectKind) => {
    const mapping: Record<TimelineObjectKind, LayerType> = {
      media: 'image',
      text: 'text',
      solid: 'shape',
      adjustment: 'adjustment',
      null: 'null',
      shape: 'shape',
      vector: 'shape',
      camera: 'camera',
    };
    const layer = createNewLayer(mapping[kind], project.duration, project.layers.length + 1);
    const start = Math.min(
      Math.max(0, Math.round(currentTime * 1000) / 1000),
      Math.max(0, project.duration - 0.1),
    );
    layer.startTime = start;
    layer.duration = Math.max(0.1, Math.round((project.duration - start) * 1000) / 1000);
    if (kind === 'solid') {
      layer.name = `Solid ${project.layers.length + 1}`;
      layer.shapeKind = 'rect';
      layer.width = project.width;
      layer.height = project.height;
      layer.cornerRadius = 0;
      layer.strokeWidth = 0;
      layer.fillColor = '#e5e7eb';
    } else if (kind === 'vector') {
      layer.name = `Vector ${project.layers.length + 1}`;
      layer.shapeKind = 'polygon';
      layer.width = 360;
      layer.height = 360;
      layer.fillColor = '#22d3ee';
      layer.strokeColor = '#a5f3fc';
      layer.strokeWidth = 4;
    } else if (kind === 'media') {
      layer.name = `Media ${project.layers.length + 1}`;
    }
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: [layer, ...project.layers],
    });
    setSelectedLayerId(layer.id);
    setActiveTool('select');
  };

  const copySelectedLayer = () => {
    if (!selectedLayer) return;
    layerClipboardRef.current = structuredClone(selectedLayer);
  };

  const pasteLayerAtPlayhead = () => {
    const src = layerClipboardRef.current;
    if (!src) return;
    const start = Math.min(
      Math.max(0, Math.round(currentTime * 1000) / 1000),
      Math.max(0, project.duration - 0.1),
    );
    const copy: StudioLayer = {
      ...structuredClone(src),
      id: `lyr_paste_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${src.name} Copy`,
      startTime: start,
      duration: Math.min(
        src.duration,
        Math.max(0.1, Math.round((project.duration - start) * 1000) / 1000),
      ),
    };
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: [copy, ...project.layers],
    });
    setSelectedLayerId(copy.id);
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

  // Delete and close the gap: later clips slide left by the removed duration.
  const rippleDeleteLayer = (id: string) => {
    const nextLayers = rippleDeleteLayers(project.layers, id);
    if (!nextLayers) return;
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: nextLayers,
    });
    setSelectedLayerId(nextLayers[0]?.id ?? null);
  };

  const splitLayerAtPlayhead = (layerId?: string) => {
    const target = layerId ? project.layers.find((l) => l.id === layerId) : selectedLayer;
    if (!target) return;
    if (
      currentTime <= target.startTime + 0.1 ||
      currentTime >= target.startTime + target.duration - 0.1
    ) {
      return;
    }
    const leftDur = Math.round((currentTime - target.startTime) * 100) / 100;
    const rightDur = Math.round((target.duration - leftDur) * 100) / 100;
    const rightHalf: StudioLayer = {
      ...structuredClone(target),
      id: `lyr_split_${Date.now().toString(36)}`,
      name: `${target.name} (2)`,
      startTime: currentTime,
      duration: rightDur,
    };
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      layers: project.layers.flatMap((l) =>
        l.id === target.id ? [{ ...l, duration: leftDur }, rightHalf] : [l],
      ),
    });
  };

  const splitSelectedAtPlayhead = () => splitLayerAtPlayhead();

  const setInPoint = () => {
    const time = Math.round(currentTime * 100) / 100;
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      inPoint: time,
      outPoint:
        project.outPoint !== undefined && project.outPoint <= time
          ? Math.min(project.duration, Math.round((time + 0.1) * 100) / 100)
          : project.outPoint,
    });
  };

  const setOutPoint = () => {
    const time = Math.round(currentTime * 100) / 100;
    onChangeProject({
      ...project,
      updatedAt: 'Just now',
      outPoint: time,
      inPoint:
        project.inPoint !== undefined && project.inPoint >= time
          ? Math.max(0, Math.round((time - 0.1) * 100) / 100)
          : project.inPoint,
    });
  };

  const clearPlayRange = () => {
    onChangeProject({ ...project, updatedAt: 'Just now', inPoint: undefined, outPoint: undefined });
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
      if (shortcutsOpen || paletteOpen) return;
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
      } else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) {
        setSnapEnabled((v) => !v);
      } else if (e.key.toLowerCase() === 'i' && !e.metaKey && !e.ctrlKey) {
        setInPoint();
      } else if (e.key.toLowerCase() === 'o' && !e.metaKey && !e.ctrlKey) {
        setOutPoint();
      } else if (e.key.toLowerCase() === 'x' && !e.metaKey && !e.ctrlKey) {
        clearPlayRange();
      } else if (e.key === 'Delete' && selectedLayer) {
        e.preventDefault();
        deleteLayer(selectedLayer.id);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSave();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (selectedLayerId) duplicateLayer(selectedLayerId);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelectedLayer();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteLayerAtPlayhead();
      } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selectedLayer) {
        e.preventDefault();
        const step = ((e.shiftKey ? 10 : 1) / Math.max(1, project.fps));
        const nextStart = Math.min(
          Math.max(0, project.duration - 0.1),
          Math.max(0, selectedLayer.startTime + (e.key === 'ArrowLeft' ? -step : step)),
        );
        updateLayer(selectedLayer.id, { startTime: Math.round(nextStart * 1000) / 1000 });
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime(project.duration);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const frameStep = (e.shiftKey ? 10 : 1) / Math.max(1, project.fps);
        setIsPlaying(false);
        setCurrentTime((t) => {
          const next = t + (e.key === 'ArrowLeft' ? -frameStep : frameStep);
          return Math.min(project.duration, Math.max(0, Math.round(next * 1000) / 1000));
        });
      } else if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = WORKSPACES[Number(e.key) - 1];
        if (target) switchWorkspace(target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onUndo, onRedo, selectedLayer, currentTime, project]);

  const handleImportMedia = async (files: FileList) => {
    // Import one file at a time and carry the updated project forward, so
    // multi-file drops do not overwrite each other.
    let working = project;
    for (const file of Array.from(files)) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;
      const kind: MediaAsset['kind'] = file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'image';
      const duration = kind === 'image' ? null : await probeMediaDuration(dataUrl, kind);
      const asset: MediaAsset = {
        id: `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        name: file.name,
        kind,
        dataUrl,
        sizeBytes: file.size,
        addedAt: 'Just now',
        duration: duration ?? undefined,
      };
      const layerType: LayerType = kind === 'audio' ? 'audio' : kind === 'video' ? 'video' : 'image';
      // Do not cut a long clip short: grow the composition to fit the media.
      if (duration && duration > working.duration) {
        working = { ...working, duration: Math.min(600, Math.ceil(duration)) };
      }
      const layer = createNewLayer(layerType, working.duration, working.layers.length + 1, asset);
      working = {
        ...working,
        updatedAt: 'Just now',
        media: [asset, ...working.media],
        layers: [layer, ...working.layers],
      };
      onChangeProject(working);
      setSelectedLayerId(layer.id);
    }
    setInspectorTab('media');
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

  const exportWebM = async () => {
    if (webmExport.status === 'recording') {
      webmAbortRef.current = true;
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setWebmExport({
        status: 'failed',
        progress: 0,
        message: 'This browser cannot record video.',
      });
      return;
    }

    // The viewer canvas only exists in the editing layouts. When the user
    // stands in the Export workspace, mount the editor for the recording and
    // return to Export afterwards.
    const prevWorkspace = workspace;
    let switched = false;
    if (!canvasRef.current) {
      if (workspace !== 'Edit') {
        setWorkspace('Edit');
        switched = true;
      }
      for (let i = 0; i < 60 && !canvasRef.current; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      if (switched) setWorkspace(prevWorkspace);
      setWebmExport({
        status: 'failed',
        progress: 0,
        message: 'The viewer is not ready. Try again.',
      });
      return;
    }
    // A click is a user gesture: unlock audio now, before the async work, so
    // the recording is allowed to carry sound.
    const withAudio = projectHasExportAudio(project);
    if (withAudio) studioAudioEngine.prime();

    const mimeType = pickWebmMimeType(
      (mime) => MediaRecorder.isTypeSupported(mime),
      withAudio,
    );
    if (!mimeType) {
      setWebmExport({
        status: 'failed',
        progress: 0,
        message: 'This browser has no WebM recorder.',
      });
      return;
    }

    webmAbortRef.current = false;
    setIsPlaying(false);
    const prevSelected = selectedLayerId;
    const prevSafe = showSafeAreas;
    const prevGrid = showGrid;
    setSelectedLayerId(null);
    setShowSafeAreas(false);
    setShowGrid(false);

    const { start, end } = getPlaybackBounds(project);
    const duration = Math.max(0.2, end - start);
    const fps = Math.min(60, Math.max(12, Math.round(project.fps || 30)));
    setCurrentTime(start);

    const chunks: BlobPart[] = [];
    let stream: MediaStream | null = null;
    webmRecordingAudioRef.current = withAudio;
    try {
      const videoStream = canvas.captureStream(fps);
      const audioStream = withAudio ? studioAudioEngine.startExportCapture() : null;
      stream = new MediaStream([
        ...videoStream.getTracks(),
        ...(audioStream?.getAudioTracks() ?? []),
      ]);
      // Prime the mix on the first frame before the recorder starts, so the
      // sound starts with the picture.
      if (withAudio) studioAudioEngine.syncPlayback(project, start, true);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: estimateVideoBitrate(canvas.width, canvas.height, fps),
        ...(withAudio ? { audioBitsPerSecond: estimateAudioBitrate() } : {}),
      });
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.start(120);
      setWebmExport({ status: 'recording', progress: 0 });

      const wallStart = performance.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (webmAbortRef.current) {
            resolve();
            return;
          }
          const elapsed = (performance.now() - wallStart) / 1000;
          setCurrentTime(Math.min(end, start + elapsed));
          setWebmExport({
            status: 'recording',
            progress: Math.min(100, Math.round((elapsed / duration) * 100)),
          });
          if (elapsed >= duration) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      // Stop the mix before the last settle, so the tail carries no blip.
      webmRecordingAudioRef.current = false;
      studioAudioEngine.stopAll();
      setCurrentTime(start);
      await new Promise((resolve) => setTimeout(resolve, 150));
      recorder.stop();
      await stopped;

      if (webmAbortRef.current || chunks.length === 0) {
        setWebmExport({ status: 'canceled', progress: 0, message: 'Recording canceled.' });
      } else {
        // The recorder writes no clip length. Add it so players can show the
        // total time instead of nothing.
        const recordedMs = Math.round(performance.now() - wallStart);
        const rawBytes = new Uint8Array(
          await new Blob(chunks, { type: 'video/webm' }).arrayBuffer(),
        );
        const withDuration = patchWebmDuration(rawBytes, recordedMs);
        const blob = new Blob([withDuration as unknown as BlobPart], { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = buildWebmFileName(project.name);
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        const megabytes = blob.size / (1024 * 1024);
        const sizeLabel =
          megabytes >= 0.1 ? `${megabytes.toFixed(1)} MB` : `${Math.max(1, Math.round(blob.size / 1024))} KB`;
        setWebmExport({
          status: 'done',
          progress: 100,
          message: withAudio
            ? `Saved ${sizeLabel} WebM at viewer size with the mixed project audio.`
            : `Saved ${sizeLabel} WebM at viewer size. This project has no audible clips, so the file is silent.`,
        });
      }
    } catch {
      setWebmExport({ status: 'failed', progress: 0, message: 'Recording failed in this browser.' });
    } finally {
      studioAudioEngine.stopExportCapture();
      webmRecordingAudioRef.current = false;
      studioAudioEngine.stopAll();
      stream?.getTracks().forEach((track) => track.stop());
      setSelectedLayerId(prevSelected);
      setShowSafeAreas(prevSafe);
      setShowGrid(prevGrid);
      if (switched) setWorkspace(prevWorkspace);
    }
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
      id: 'open_export',
      label: 'Open Export Panel',
      category: 'Workspace',
      run: () => switchWorkspace('Export'),
    },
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
      id: 'set_in',
      label: 'Set Work Area In Point',
      category: 'Timeline',
      shortcut: 'I',
      run: setInPoint,
    },
    {
      id: 'set_out',
      label: 'Set Work Area Out Point',
      category: 'Timeline',
      shortcut: 'O',
      run: setOutPoint,
    },
    {
      id: 'clear_range',
      label: 'Clear Work Area',
      category: 'Timeline',
      shortcut: 'X',
      run: clearPlayRange,
    },
    {
      id: 'toggle_snap',
      label: snapEnabled ? 'Disable Snapping' : 'Enable Snapping',
      category: 'Timeline',
      shortcut: 'N',
      run: () => setSnapEnabled((v) => !v),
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
      id: 'copy_layer',
      label: 'Copy Selected Layer',
      category: 'Layer',
      shortcut: 'Ctrl+C',
      run: copySelectedLayer,
    },
    {
      id: 'paste_layer',
      label: 'Paste Layer at Playhead',
      category: 'Layer',
      shortcut: 'Ctrl+V',
      run: pasteLayerAtPlayhead,
    },
    {
      id: 'duplicate_layer',
      label: 'Duplicate Selected Layer',
      category: 'Layer',
      shortcut: 'Ctrl+D',
      run: () => {
        if (selectedLayerId) duplicateLayer(selectedLayerId);
      },
    },
    {
      id: 'delete_layer',
      label: 'Delete Selected Layer',
      category: 'Layer',
      shortcut: 'Del',
      run: () => {
        if (selectedLayer) deleteLayer(selectedLayer.id);
      },
    },
    {
      id: 'jump_start',
      label: 'Jump to Start',
      category: 'Transport',
      shortcut: 'Home',
      run: () => {
        setIsPlaying(false);
        setCurrentTime(0);
      },
    },
    {
      id: 'jump_end',
      label: 'Jump to End',
      category: 'Transport',
      shortcut: 'End',
      run: () => {
        setIsPlaying(false);
        setCurrentTime(project.duration);
      },
    },
    {
      id: 'composition_settings',
      label: 'Open Composition Settings',
      category: 'Project',
      run: () => setCompositionSettingsOpen(true),
    },
    {
      id: 'open_shortcuts',
      label: 'Show Keyboard Shortcuts',
      category: 'Help',
      shortcut: '?',
      run: () => setShortcutsOpen(true),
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
      className="ms-editor-shell ms-studio-v3 h-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--ms-bg)',
        color: 'var(--ms-text)',
        // Fills a 19.5:9 phone screen without the URL-bar jump and keeps the
        // editor clear of the notch and the gesture bar.
        height: '100dvh',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top Toolbar */}
      <header
        className="ms-topbar min-h-9 px-2 border-b flex items-center justify-between gap-1.5 shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to projects"
            className="p-1.5 rounded-[2px] border cursor-pointer hover:opacity-90 shrink-0"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <img
            src="/branding/ic_motion_studio_logo.png"
            alt="MotionStudio"
            className="w-6 h-6 rounded-[2px] shrink-0 hidden sm:block"
          />

          <span className="font-display text-[12px] font-semibold truncate max-w-[120px] sm:max-w-[180px]">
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
          className="ms-workspace-nav hidden xl:flex items-stretch gap-0 h-full"
        >
          {WORKSPACES.map((ws) => (
            <button
              key={ws}
              type="button"
              onClick={() => switchWorkspace(ws)}
              className={`ms-tab ${workspace === ws ? 'is-active' : ''}`}
              style={{ fontSize: 11 }}
            >
              <span className="ms-workspace-icon">{WORKSPACE_ICONS[ws]}</span>
              <span>{ws}</span>
            </button>
          ))}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Command Palette (Ctrl+K)"
            className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 rounded-[2px] border text-[11px] cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)', color: 'var(--ms-text-muted)' }}
          >
            <Command className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px]">Ctrl+K</span>
          </button>
          <button
            type="button"
            onClick={() => setSnapshotsOpen(true)}
            aria-label="Version Snapshots"
            className="hidden sm:inline-flex p-1.5 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            className="p-1.5 rounded-[2px] border cursor-pointer disabled:opacity-35"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            className="p-1.5 rounded-[2px] border cursor-pointer disabled:opacity-35"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onSave}
            aria-label="Save project"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer hover:bg-white/5"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => setCompositionSettingsOpen(true)}
            aria-label="Composition settings"
            title="Composition settings"
            className="hidden sm:inline-flex p-1.5 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts ( ? )"
            className="hidden sm:inline-flex p-1.5 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Keyboard className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            className="hidden sm:inline-flex p-1.5 rounded-[2px] border cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <Settings className="w-4 h-4" />
          </button>
          <div className="relative sm:hidden">
            <button
              ref={moreBtnRef}
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More actions"
              aria-expanded={moreOpen}
              className="p-1.5 rounded-[2px] border cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {moreOpen && (
              <>
                <div
                  ref={moreMenuRef}
                  role="menu"
                  aria-label="Editor actions"
                  className="absolute right-0 top-full mt-1 z-50 w-52 rounded-[10px] border p-1.5 shadow-xl"
                  style={{
                    backgroundColor: 'var(--ms-panel)',
                    borderColor: 'var(--ms-border)',
                    boxShadow: 'var(--ms-shadow-elevated)',
                  }}
                >
                  {[
                    { label: 'Save now', run: onSave },
                    { label: 'Composition settings', run: () => setCompositionSettingsOpen(true) },
                    { label: 'Version snapshots', run: () => setSnapshotsOpen(true) },
                    { label: 'Command palette', run: () => setPaletteOpen(true) },
                    { label: 'Keyboard shortcuts', run: () => setShortcutsOpen(true) },
                    { label: 'Studio settings', run: onOpenSettings },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        item.run();
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-[6px] text-[12px] cursor-pointer hover:bg-white/5"
                      style={{ color: 'var(--ms-text)' }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              switchWorkspace(workspace === 'Export' ? lastWorkspaceRef.current : 'Export')
            }
            aria-label={workspace === 'Export' ? 'Close export panel' : 'Export composition'}
            aria-pressed={workspace === 'Export'}
            title={workspace === 'Export' ? 'Close export panel (Esc)' : 'Open export panel'}
            className="ms-btn ms-btn--accent"
          >
            {workspace === 'Export' ? (
              <ArrowLeft className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {workspace === 'Export' ? 'Close' : 'Export'}
            </span>
          </button>
        </div>
      </header>

      {/* Scrollable Compact Workspace Bar (Mobile / Tablet / Narrow Desktop) */}
      <div
        className="ms-workspace-bar xl:hidden flex items-center justify-between gap-2 px-3 py-1.5 border-b shrink-0"
        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
      >
        <div ref={workspaceBarRef} className="flex items-center gap-1 overflow-x-auto">
          {WORKSPACES.map((ws) => (
            <button
              key={`mob_${ws}`}
              type="button"
              aria-current={workspace === ws ? 'true' : undefined}
              onClick={() => switchWorkspace(ws)}
              className={`ms-mobile-workspace-tab px-2.5 py-1 rounded-[2px] text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0 ${workspace === ws ? 'is-active' : ''}`}
              title={ws}
            >
              {WORKSPACE_ICONS[ws]}
              <span>{ws}</span>
            </button>
          ))}
        </div>
        {workspace !== 'Export' &&
          workspace !== 'Script' &&
          workspace !== 'Nodes' &&
          workspace !== 'Color' &&
          workspace !== 'Audio' && (
            <div className="ms-pane-toggle">
              <button
                type="button"
                onClick={() => setMobilePane('viewer')}
                aria-pressed={mobilePane === 'viewer'}
                className={`ms-pane-toggle-btn ${mobilePane === 'viewer' ? 'is-active' : ''}`}
              >
                Viewer
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('inspector')}
                aria-pressed={mobilePane === 'inspector'}
                className={`ms-pane-toggle-btn ${mobilePane === 'inspector' ? 'is-active' : ''}`}
              >
                Panel
              </button>
            </div>
          )}
      </div>

      {/* Main Editor Area */}
      {workspace === 'Export' ? (
        <React.Suspense fallback={<WorkspaceLoading />}>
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
          onExportWebM={exportWebM}
          webmExport={webmExport}
          onDownloadProjectJson={downloadProjectJson}
        />
        </React.Suspense>
      ) : (
        <div className="ms-editor-main flex-1 min-h-0 flex flex-col" data-workspace={workspace}>
          <div className="ms-editor-stage flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Left Vertical Tool Rail (Desktop) */}
            <div
              className="hidden lg:flex flex-col items-center gap-1.5 py-2.5 w-12 border-r shrink-0"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
            >
              <button
                type="button"
                onClick={() => setActiveTool('select')}
                aria-label="Selection tool"
                className="p-2 rounded-[3px] cursor-pointer"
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
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Type className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => addLayer('shape')}
                aria-label="Add Shape Layer"
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Square className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => addLayer('3d')}
                aria-label="Add 3D Layer"
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <Box className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('effects')}
                aria-label="Effects Browser"
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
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
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                <ImagePlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('inspector')}
                aria-label="Layer Properties"
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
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
                className="p-2 rounded-[3px] cursor-pointer hover:bg-white/5"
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
            <div className={`ms-editor-viewport ${mobilePane === 'viewer' || workspace === 'Script' || workspace === 'Nodes' ? 'flex' : 'hidden lg:flex'} flex-1 min-h-0 min-w-0 flex-col`}>
              <React.Suspense fallback={<WorkspaceLoading />}>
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
                  onImportModel={async (file) => {
                    const assetId = createUniqueId('model');
                    const stored = await saveModelAsset(file, assetId);
                    const importedLayer = {
                      ...createNewLayer('3d', project.duration, project.layers.length + 1),
                      is3D: true,
                      name: stored.name.replace(/\.[^/.]+$/, '') || 'Imported Model',
                      threeD: {
                        geometryKind: 'imported-mesh' as const,
                        modelAssetId: stored.id,
                        modelFileName: stored.name,
                        modelFormat: stored.format,
                        roughness: 0.42,
                        metalness: 0.25,
                        wireframe: false,
                      },
                    };
                    onChangeProject({
                      ...project,
                      updatedAt: 'Just now',
                      layers: [importedLayer, ...project.layers],
                    });
                    setSelectedLayerId(importedLayer.id);
                  }}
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
              </React.Suspense>
            </div>

            {/* Right Inspector / Effects / Media Dock */}
            {workspace !== 'Script' && workspace !== 'Nodes' && (
              <div className={`ms-inspector-dock ${mobilePane === 'inspector' ? 'flex flex-1 min-h-0' : 'hidden lg:flex'} lg:flex-none`}>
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

          {workspace === 'Edit' && (
            <nav className="ms-mobile-action-shelf" aria-label="Quick editing tools">
              <button type="button" onClick={() => setActiveTool('select')} aria-pressed={activeTool === 'select'} className={activeTool === 'select' ? 'is-active' : ''}>
                <MousePointer /><span>Select</span>
              </button>
              <button type="button" onClick={() => { setInspectorTab('media'); setMobilePane('inspector'); }}>
                <ImagePlus /><span>Media</span>
              </button>
              <button type="button" onClick={() => switchWorkspace('Audio')}>
                <Activity /><span>Audio</span>
              </button>
              <button type="button" onClick={() => { addLayer('text'); setMobilePane('viewer'); }}>
                <Type /><span>Text</span>
              </button>
              <button type="button" onClick={() => { addLayer('shape'); setMobilePane('viewer'); }}>
                <Square /><span>Shape</span>
              </button>
              <button type="button" onClick={() => { setInspectorTab('effects'); setMobilePane('inspector'); }}>
                <Sparkles /><span>Effects</span>
              </button>
              <button type="button" onClick={() => { setInspectorTab('inspector'); setMobilePane('inspector'); }}>
                <Sliders /><span>Adjust</span>
              </button>
              <button type="button" onClick={() => setShowGraphEditor((value) => !value)} aria-pressed={showGraphEditor}>
                <Layers /><span>Graph</span>
              </button>
            </nav>
          )}

          {/* Bottom Dock: Color, Audio, or Timeline */}
          {workspace === 'Color' ? (
            <React.Suspense fallback={<WorkspaceLoading />}>
            <ColorWorkspace
              project={project}
              currentTime={currentTime}
              nativeHistogram={nativeHistogram}
              onUpdateGrade={(colorGrade) =>
                onChangeProject({ ...project, updatedAt: 'Just now', colorGrade })
              }
            />
            </React.Suspense>
          ) : workspace === 'Audio' ? (
            <React.Suspense fallback={<WorkspaceLoading />}>
            <AudioWorkspace
              project={project}
              currentTime={currentTime}
              isPlaying={isPlaying}
              onUpdateMasterGain={(masterGainDb) =>
                onChangeProject({ ...project, masterGainDb })
              }
                            onUpdateLayer={(id, patch) => updateLayer(id, patch)}

            />
            </React.Suspense>
          ) : (
            <TimelinePanel
              project={project}
              currentTime={currentTime}
              selectedLayerId={selectedLayerId}
              snapEnabled={snapEnabled}
              showGraphEditor={showGraphEditor}
              isPlaying={isPlaying}
              onToggleGraphEditor={setShowGraphEditor}
              onSeek={(t) => {
                setIsPlaying(false);
                setCurrentTime(t);
              }}
              onSelectLayer={(id) => setSelectedLayerId(id)}
              onToggleSnap={() => setSnapEnabled((s) => !s)}
              onAddLayer={addLayer}
              onAddObject={addObject}
              onSplitAtPlayhead={splitSelectedAtPlayhead}
              onAddMarker={addMarkerAtPlayhead}
              onSetInPoint={setInPoint}
              onSetOutPoint={setOutPoint}
              onClearPlayRange={clearPlayRange}
              onUpdateLayer={updateLayer}
              onUpdateDuration={handleUpdateDuration}
              onUpdateLayerAndDuration={handleUpdateLayerAndDuration}
              onReorderLayer={reorderLayer}
              onDuplicateLayer={duplicateLayer}
              onDeleteLayer={deleteLayer}
              onRippleDeleteLayer={rippleDeleteLayer}
              onSplitLayerAtPlayhead={splitLayerAtPlayhead}
              onUpdateMarkers={(markers) =>
                onChangeProject({ ...project, updatedAt: 'Just now', markers })
              }
              onToggleKeyframeAtPlayhead={toggleKeyframeAtPlayhead}
              onUpdateKeyframeInterpolation={updateKeyframeInterpolation}
              onUpdateCaptions={(captions: CaptionCue[]) =>
                onChangeProject({ ...project, updatedAt: 'Just now', captions })
              }
            />
          )}
        </div>
      )}

      {webmExport.status === 'recording' && (
        <div
          className="fixed bottom-4 right-4 z-[60] flex items-center gap-3 px-3.5 py-2 rounded-[3px] border shadow-xl text-[11px]"
          style={{
            backgroundColor: 'var(--ms-panel)',
            borderColor: '#f43f5e',
            color: 'var(--ms-text)',
          }}
          role="status"
        >
          <span
            className="inline-block w-2 h-2 rounded-full"
            style={{ backgroundColor: '#f43f5e' }}
          />
          <span>Recording preview · {webmExport.progress}%</span>
          <button
            type="button"
            onClick={() => {
              webmAbortRef.current = true;
            }}
            className="px-2 py-0.5 rounded-[2px] border cursor-pointer text-[11px]"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            Stop
          </button>
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <CompositionSettingsModal
        open={compositionSettingsOpen}
        project={project}
        onClose={() => setCompositionSettingsOpen(false)}
        onSave={(patch) =>
          onChangeProject({ ...project, ...patch, updatedAt: 'Just now' }, true)
        }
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

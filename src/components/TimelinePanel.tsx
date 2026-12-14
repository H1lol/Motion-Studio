import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Box,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ChevronRight,
  Copy,
  Crosshair,
  Diamond,
  Download,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Lock,
  Magnet,
  Maximize2,
  MoveRight,
  Music,
  PenTool,
  Pencil,
  Plus,
  Repeat,
  Scissors,
  Shapes,
  Sliders,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CaptionCue,
  InterpolationType,
  KeyframeProperty,
  LayerType,
  MotionProject,
  StudioLayer,
  TimelineMarker,
} from '../engine/types';
import { formatTimecode, snapTime } from '../engine/interpolator';
import { exportCaptionsToSrt, parseSubtitles } from '../engine/interchange';
import { loadWaveformPeaks } from '../engine/waveform';
import { getPlaybackBounds, trimClipEndAtTime, trimClipStartAtTime } from '../engine/timelineOps';
import { resolvePointerEndAction, type PointerEndAction } from '../engine/pointerLifecycle';
import { createUniqueId } from '../engine/uniqueId';

interface TimelinePanelProps {
  project: MotionProject;
  currentTime: number;
  selectedLayerId: string | null;
  snapEnabled: boolean;
  showGraphEditor: boolean;
  isPlaying?: boolean;
  onToggleGraphEditor: (show: boolean) => void;
  onSeek: (time: number) => void;
  onSelectLayer: (id: string | null) => void;
  onToggleSnap: () => void;
  onAddLayer: (type: LayerType) => void;
  onSplitAtPlayhead: () => void;
  onAddMarker: () => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>, recordHistory?: boolean) => void;
  onUpdateDuration?: (nextDuration: number, extendBoundaryLayers?: boolean) => void;
  onRestoreLayerAndDuration?: (
    layerId: string,
    patch: Partial<StudioLayer>,
    projectDuration: number,
  ) => void;
  onUpdateLayerAndDuration?: (
    layerId: string,
    patch: Partial<StudioLayer>,
    nextDuration: number,
    recordHistory?: boolean,
  ) => void;
  onToggleKeyframeAtPlayhead: (layerId: string, prop: KeyframeProperty) => void;
  onUpdateKeyframeInterpolation: (
    layerId: string,
    prop: KeyframeProperty,
    kfId: string,
    mode: InterpolationType,
  ) => void;
  onUpdateCaptions?: (captions: CaptionCue[]) => void;
  onAddObject?: (kind: TimelineObjectKind) => void;
  onReorderLayer?: (layerId: string, targetIndex: number) => void;
  onDuplicateLayer?: (layerId: string) => void;
  onDeleteLayer?: (layerId: string) => void;
  onSplitLayerAtPlayhead?: (layerId: string) => void;
  onRippleDeleteLayer?: (layerId: string) => void;
  onUpdateMarkers?: (markers: TimelineMarker[]) => void;
  onSetInPoint?: () => void;
  onSetOutPoint?: () => void;
  onClearPlayRange?: () => void;
}

export type TimelineObjectKind =
  | 'media'
  | 'text'
  | 'solid'
  | 'adjustment'
  | 'null'
  | 'shape'
  | 'vector'
  | 'camera';

const LAYER_ICONS: Record<LayerType, React.ReactNode> = {
  text: <Type className="w-3.5 h-3.5" />,
  shape: <Shapes className="w-3.5 h-3.5" />,
  image: <ImageIcon className="w-3.5 h-3.5" />,
  video: <Film className="w-3.5 h-3.5" />,
  audio: <Music className="w-3.5 h-3.5" />,
  adjustment: <SlidersHorizontal className="w-3.5 h-3.5" />,
  '3d': <Box className="w-3.5 h-3.5" />,
  camera: <Camera className="w-3.5 h-3.5" />,
  light: <Sliders className="w-3.5 h-3.5" />,
  null: <Crosshair className="w-3.5 h-3.5" />,
};

const OBJECT_BUTTONS: { kind: TimelineObjectKind; label: string; icon: React.ReactNode }[] = [
  { kind: 'media', label: 'Media', icon: <ImageIcon className="w-4 h-4" /> },
  { kind: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
  { kind: 'solid', label: 'Solid', icon: <Square className="w-4 h-4" /> },
  { kind: 'adjustment', label: 'Adjustment', icon: <SlidersHorizontal className="w-4 h-4" /> },
  { kind: 'null', label: 'Null', icon: <Crosshair className="w-4 h-4" /> },
  { kind: 'shape', label: 'Shape', icon: <Shapes className="w-4 h-4" /> },
  { kind: 'vector', label: 'Vector', icon: <PenTool className="w-4 h-4" /> },
  { kind: 'camera', label: 'Camera', icon: <Camera className="w-4 h-4" /> },
];

const KEYFRAME_PROPS: KeyframeProperty[] = ['x', 'y', 'scale', 'rotation', 'opacity'];

/** Legacy candy-bright tags from older saved projects, remapped to the muted NLE palette. */
const LEGACY_TAG_COLORS: Record<string, string> = {
  '#a78bfa': '#6f6cc4',
  '#38bdf8': '#2f7d90',
  '#f472b6': '#9c5a78',
  '#fb923c': '#a2653a',
  '#b588ff': '#5c58a0',
  '#10b981': '#2f7d5a',
  '#ff9f1a': '#8a6a2f',
  '#fde047': '#8a7a37',
  '#f24b4b': '#8a3f45',
  '#818cf8': '#5566a8',
  '#c084fc': '#6f6cc4',
  '#6366f1': '#4f5f9e',
  '#8b5cf6': '#5c58a0',
  '#22d3ee': '#2f7d90',
  '#f59e0b': '#8a6a2f',
};

const clipColor = (tag: string | undefined): string => {
  if (!tag) return 'var(--ms-text-dim)';
  return LEGACY_TAG_COLORS[tag.toLowerCase()] ?? tag;
};

const PROP_COLORS: Record<string, string> = {
  x: '#ff7a7a',
  y: '#6ee7a8',
  scale: '#67b8ff',
  rotation: '#f472b6',
  opacity: '#ffc400',
};

const ClipWaveform: React.FC<{ cacheKey: string; dataUrl: string }> = ({ cacheKey, dataUrl }) => {
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    let alive = true;
    void loadWaveformPeaks(cacheKey, dataUrl).then((next) => {
      if (alive) setPeaks(next);
    });
    return () => {
      alive = false;
    };
  }, [cacheKey, dataUrl]);

  if (peaks.length === 0) return null;
  const step = 100 / peaks.length;
  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {peaks.map((peak, i) => (
        <rect
          key={i}
          x={i * step}
          y={50 - Math.max(0.04, peak) * 44}
          width={Math.max(step * 0.6, 0.3)}
          height={Math.max(0.08, peak) * 88}
          fill="#ffffff"
          opacity={0.34}
        />
      ))}
    </svg>
  );
};

const MAX_DURATION = 600;
const LABEL_WIDTH = 232;
const ROW_HEIGHT = 38;
const EXPANDED_ROW_HEIGHT = 28;
const RULER_HEIGHT = 32;
const SNAP_PX = 8;
const TICK_STEPS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function chooseTickStep(pxPerSecond: number, minSpacingPx: number): number {
  for (const step of TICK_STEPS) {
    if (step * pxPerSecond >= minSpacingPx) return step;
  }
  return TICK_STEPS[TICK_STEPS.length - 1];
}

function formatRulerLabel(seconds: number, step: number): string {
  const safe = Math.max(0, seconds);
  if (step < 1) {
    return `${safe.toFixed(step < 0.25 ? 2 : 1)}s`;
  }
  const total = Math.round(safe);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins > 0) return `${mins}:${String(secs).padStart(2, '0')}`;
  return `${secs}s`;
}

interface SnapHit {
  time: number;
  dist: number;
}

interface ClipDragState {
  layerId: string;
  mode: 'move' | 'trimStart' | 'trimEnd';
  startClientX: number;
  startClientY: number;
  origStart: number;
  origDuration: number;
  origProjectDuration: number;
  moved: boolean;
  sourceIndex: number;
  dropIndex: number | null;
  snapTargets: number[];
  rowMidpoints: Array<{ index: number; y: number }>;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  currentTime,
  selectedLayerId,
  snapEnabled,
  showGraphEditor,
  isPlaying = false,
  onToggleGraphEditor,
  onSeek,
  onSelectLayer,
  onToggleSnap,
  onAddLayer,
  onSplitAtPlayhead,
  onAddMarker,
  onUpdateLayer,
  onUpdateDuration,
  onRestoreLayerAndDuration,
  onUpdateLayerAndDuration,
  onToggleKeyframeAtPlayhead,
  onUpdateKeyframeInterpolation,
  onUpdateCaptions,
  onAddObject,
  onReorderLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onSplitLayerAtPlayhead,
  onRippleDeleteLayer,
  onUpdateMarkers,
  onSetInPoint,
  onSetOutPoint,
  onClearPlayRange,
}) => {
  const [zoom, setZoom] = useState(1);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  // Phones: fold the timeline down to its action bar so the viewer gets the
  // whole screen while scrubbing or watching playback.
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [graphProp, setGraphProp] = useState<KeyframeProperty>('y');
  const [selectedKfId, setSelectedKfId] = useState<string | null>(null);
  const [captionsTabOpen, setCaptionsTabOpen] = useState(false);

  const [viewportWidth, setViewportWidth] = useState(0);
  // Time span used for the horizontal scale. Frozen while dragging so clips track the
  // cursor 1:1 instead of the whole timeline rescaling under the pointer.
  const [viewDuration, setViewDuration] = useState(project.duration);
  const [snapGuide, setSnapGuide] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  // Right-click menu on a clip. Fixed coordinates, clamped to the viewport.
  const [clipMenu, setClipMenu] = useState<{ layerId: string; x: number; y: number } | null>(null);
  // Right-click menu and inline rename for ruler markers.
  const [markerMenu, setMarkerMenu] = useState<{ markerId: string; x: number; y: number } | null>(null);
  const [renamingMarkerId, setRenamingMarkerId] = useState<string | null>(null);
  const [markerDraft, setMarkerDraft] = useState('');
  const markerCancelRef = useRef(false);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRowsRef = useRef<HTMLDivElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);
  const clipDragRef = useRef<ClipDragState | null>(null);
  const gainDragRef = useRef<{
    layerId: string;
    startY: number;
    origGainDb: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const scrubRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const scrubStartTimeRef = useRef<number | null>(null);
  const scrubSnapTargetsRef = useRef<number[]>([]);
  const pointerMoveFrameRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;
  const selectedClip = selectedLayerId
    ? project.layers.find((layer) => layer.id === selectedLayerId) ?? null
    : null;
  const selectedClipCanSplit = !!selectedClip &&
    currentTime > selectedClip.startTime + 0.1 &&
    currentTime < selectedClip.startTime + selectedClip.duration - 0.1;
  const labelWidth = viewportWidth > 0 && viewportWidth <= 360
    ? 112
    : viewportWidth > 0 && viewportWidth <= 430
      ? 132
      : viewportWidth > 0 && viewportWidth <= 640
        ? 152
        : LABEL_WIDTH;

  const pxPerSecond =
    (Math.max(160, (viewportWidth || 720) - labelWidth) * zoom) / Math.max(0.1, viewDuration);
  const trackWidth = Math.max(160, project.duration * pxPerSecond);

  const callbacksRef = useRef({ onUpdateLayer, onUpdateLayerAndDuration, onRestoreLayerAndDuration, onSeek, onSelectLayer, onReorderLayer, onUpdateDuration });
  callbacksRef.current = { onUpdateLayer, onUpdateLayerAndDuration, onRestoreLayerAndDuration, onSeek, onSelectLayer, onReorderLayer, onUpdateDuration };

  const liveRef = useRef({
    pxPerSecond,
    zoom,
    duration: project.duration,
    snapEnabled,
    playhead: currentTime,
    fps: project.fps,
    layers: project.layers,
    markers: project.markers,
    labelWidth,
  });
  liveRef.current = {
    pxPerSecond,
    zoom,
    duration: project.duration,
    snapEnabled,
    playhead: currentTime,
    fps: project.fps,
    layers: project.layers,
    markers: project.markers,
    labelWidth,
  };

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const update = () => setViewportWidth(scroller.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const collectSnapTargets = (excludeLayerId?: string, includePlayhead = false): number[] => {
    const live = liveRef.current;
    const targets: number[] = [0, live.duration, ...live.markers.map((m) => m.time)];
    if (includePlayhead) targets.push(live.playhead);
    live.layers.forEach((l) => {
      if (l.id === excludeLayerId) return;
      targets.push(l.startTime, round2(l.startTime + l.duration));
    });
    return targets.filter(Number.isFinite).sort((a, b) => a - b);
  };

  // Targets are sorted once at gesture start. Binary search avoids scanning
  // every clip edge on every pointermove in large timelines.
  const findSnap = (px: number, targets: number[]): SnapHit | null => {
    if (targets.length === 0) return null;
    const pps = Math.max(0.01, liveRef.current.pxPerSecond);
    const targetTime = px / pps;
    let low = 0;
    let high = targets.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (targets[mid] < targetTime) low = mid + 1;
      else high = mid;
    }

    let best: SnapHit | null = null;
    const from = Math.max(0, low - 1);
    const to = Math.min(targets.length - 1, low + 1);
    for (let i = from; i <= to; i++) {
      const target = targets[i];
      const dist = Math.abs(target * pps - px);
      if (dist <= SNAP_PX && (!best || dist < best.dist)) {
        best = { time: target, dist };
      }
    }
    return best;
  };

  // DOM layout is measured once at drag start. The row positions stay fixed
  // until pointer-up, so the drop target can also be found by binary search.
  const captureRowMidpoints = (): Array<{ index: number; y: number }> => {
    const rows = trackRowsRef.current?.querySelectorAll<HTMLElement>('[data-track-index]');
    if (!rows || rows.length === 0) return [];
    return Array.from(rows).map((row) => {
      const rect = row.getBoundingClientRect();
      return { index: Number(row.dataset.trackIndex), y: rect.top + rect.height / 2 };
    });
  };

  const resolveDropIndex = (
    clientY: number,
    rows: Array<{ index: number; y: number }>,
  ): number => {
    if (rows.length === 0) return 0;
    let low = 0;
    let high = rows.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (clientY < rows[mid].y) high = mid;
      else low = mid + 1;
    }
    return rows[Math.min(low, rows.length - 1)].index;
  };

  const applyClipDrag = (e: Pick<PointerEvent, 'clientX' | 'clientY'>) => {
    const drag = clipDragRef.current;
    if (!drag) return;
    const live = liveRef.current;
    const pps = Math.max(0.01, live.pxPerSecond);
    const dx = e.clientX - drag.startClientX;
    if (!drag.moved && Math.hypot(dx, e.clientY - drag.startClientY) < 3) return;
    drag.moved = true;
    const targets = drag.snapTargets;
    const origEnd = drag.origStart + drag.origDuration;

    if (drag.mode === 'move') {
      let start = drag.origStart + dx / pps;
      let guide: number | null = null;
      if (live.snapEnabled) {
        const startSnap = findSnap(start * pps, targets);
        const endSnap = findSnap((start + drag.origDuration) * pps, targets);
        if (startSnap && (!endSnap || startSnap.dist <= endSnap.dist)) {
          start = startSnap.time;
          guide = startSnap.time;
        } else if (endSnap) {
          start = endSnap.time - drag.origDuration;
          guide = endSnap.time;
        }
      }
      start = round2(clamp(start, 0, MAX_DURATION - drag.origDuration));
      const end = round2(start + drag.origDuration);
      const neededDuration = Math.min(MAX_DURATION, Math.max(live.duration, Math.ceil(end * 10) / 10));
      if (neededDuration > live.duration && callbacksRef.current.onUpdateLayerAndDuration) {
        callbacksRef.current.onUpdateLayerAndDuration(drag.layerId, { startTime: start }, neededDuration, false);
      } else {
        callbacksRef.current.onUpdateLayer(drag.layerId, { startTime: start }, false);
      }
      setSnapGuide(guide);
      if (onReorderLayer) {
        const target = resolveDropIndex(e.clientY, drag.rowMidpoints);
        drag.dropIndex = target;
        setDropIndex(target !== drag.sourceIndex ? target : null);
      }
      return;
    }

    if (drag.mode === 'trimStart') {
      let start = drag.origStart + dx / pps;
      let guide: number | null = null;
      if (live.snapEnabled) {
        const hit = findSnap(start * pps, targets);
        if (hit) {
          start = hit.time;
          guide = hit.time;
        }
      }
      start = round2(clamp(start, 0, origEnd - 0.1));
      callbacksRef.current.onUpdateLayer(
        drag.layerId,
        { startTime: start, duration: round2(origEnd - start) },
        false,
      );
      setSnapGuide(guide);
      return;
    }

    let end = origEnd + dx / pps;
    let guide: number | null = null;
    if (live.snapEnabled) {
      const hit = findSnap(end * pps, targets);
      if (hit) {
        end = hit.time;
        guide = hit.time;
      }
    }
    end = round2(clamp(end, drag.origStart + 0.1, MAX_DURATION));
    const duration = round2(end - drag.origStart);
    if (end > live.duration && callbacksRef.current.onUpdateLayerAndDuration) {
      callbacksRef.current.onUpdateLayerAndDuration(
        drag.layerId,
        { duration },
        Math.min(MAX_DURATION, Math.ceil(end * 10) / 10),
        false,
      );
    } else {
      callbacksRef.current.onUpdateLayer(drag.layerId, { duration }, false);
    }
    setSnapGuide(guide);
  };

  const scrubToClientX = (clientX: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const live = liveRef.current;
    const rect = scroller.getBoundingClientRect();
    const viewportX = clientX - rect.left;
    if (viewportX < live.labelWidth) return;
    const contentX = viewportX + scroller.scrollLeft - live.labelWidth;
    let time = contentX / Math.max(0.01, live.pxPerSecond);
    let guide: number | null = null;
    if (live.snapEnabled) {
      const targets = scrubSnapTargetsRef.current.length
        ? scrubSnapTargetsRef.current
        : collectSnapTargets();
      const hit = findSnap(contentX, targets);
      if (hit) {
        time = hit.time;
        guide = hit.time;
      }
    }
    time = snapTime(time, live.fps, [], true);
    setSnapGuide(guide);
    callbacksRef.current.onSeek(clamp(time, 0, live.duration));
  };

  const applyGainDrag = (e: Pick<PointerEvent, 'clientY'>) => {
    const drag = gainDragRef.current;
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) < 2) return;
    drag.moved = true;
    // The handle follows the pointer: the clip's height spans the full -24..+12 dB range.
    const nextGain = Math.round(clamp(drag.origGainDb - (dy / Math.max(12, drag.height)) * 36, -24, 12) * 10) / 10;
    callbacksRef.current.onUpdateLayer(drag.layerId, { audioGainDb: nextGain }, false);
  };

  const finishPointerInteraction = (action: PointerEndAction) => {
    const drag = clipDragRef.current;
    const gainDrag = gainDragRef.current;
    const wasScrubbing = scrubRef.current;

    if (action === 'rollback') {
      if (drag?.moved) {
        const patch = { startTime: drag.origStart, duration: drag.origDuration };
        if (callbacksRef.current.onRestoreLayerAndDuration) {
          callbacksRef.current.onRestoreLayerAndDuration(
            drag.layerId,
            patch,
            drag.origProjectDuration,
          );
        } else {
          callbacksRef.current.onUpdateLayer(drag.layerId, patch, false);
        }
      }
      if (gainDrag?.moved) {
        callbacksRef.current.onUpdateLayer(
          gainDrag.layerId,
          { audioGainDb: gainDrag.origGainDb },
          false,
        );
      }
      if (wasScrubbing && scrubStartTimeRef.current !== null) {
        callbacksRef.current.onSeek(scrubStartTimeRef.current);
      }
    }

    clipDragRef.current = null;
    gainDragRef.current = null;
    scrubRef.current = false;
    activePointerIdRef.current = null;
    scrubStartTimeRef.current = null;
    scrubSnapTargetsRef.current = [];
    setSnapGuide(null);
    setDropIndex(null);

    if (
      action === 'commit' &&
      drag &&
      drag.moved &&
      drag.mode === 'move' &&
      callbacksRef.current.onReorderLayer &&
      drag.dropIndex !== null &&
      drag.dropIndex !== drag.sourceIndex
    ) {
      callbacksRef.current.onReorderLayer(drag.layerId, drag.dropIndex);
    }
  };

  useEffect(() => {
    const flushPendingMove = () => {
      const position = pendingPointerRef.current;
      pendingPointerRef.current = null;
      if (!position) return;
      if (gainDragRef.current) {
        applyGainDrag(position);
      } else if (clipDragRef.current) {
        applyClipDrag(position);
      } else if (scrubRef.current) {
        scrubToClientX(position.clientX);
      }
    };
    const cancelQueuedMove = () => {
      if (pointerMoveFrameRef.current !== null) {
        cancelAnimationFrame(pointerMoveFrameRef.current);
        pointerMoveFrameRef.current = null;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (!gainDragRef.current && !clipDragRef.current && !scrubRef.current) return;
      if (gainDragRef.current || clipDragRef.current) e.preventDefault();
      pendingPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      if (pointerMoveFrameRef.current !== null) return;
      pointerMoveFrameRef.current = requestAnimationFrame(() => {
        pointerMoveFrameRef.current = null;
        flushPendingMove();
      });
    };
    const onUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (gainDragRef.current || clipDragRef.current || scrubRef.current) {
        // Pointer-up can be the final position event; include it before commit.
        pendingPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      }
      cancelQueuedMove();
      flushPendingMove();
      finishPointerInteraction(resolvePointerEndAction('pointerup'));
    };
    const onCancel = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      cancelQueuedMove();
      pendingPointerRef.current = null;
      finishPointerInteraction(resolvePointerEndAction('pointercancel'));
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      cancelQueuedMove();
      pendingPointerRef.current = null;
      // A workspace can unmount while the finger is still down (for example,
      // navigation, Android lifecycle interruption, or a panel switch). Treat
      // that as cancellation so partial clip/gain/scrub edits are restored.
      if (activePointerIdRef.current !== null) {
        finishPointerInteraction(resolvePointerEndAction('unmount'));
      }
      activePointerIdRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // The handlers read everything from refs, so they only need to mount once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl/Cmd + wheel zoom around the cursor, like CapCut/Alight pinch-zoom.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const live = liveRef.current;
      const rect = scroller.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      if (localX < live.labelWidth) return;
      const contentX = localX + scroller.scrollLeft - live.labelWidth;
      const anchorTime = contentX / Math.max(0.01, live.pxPerSecond);
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      const nextZoom = clamp(Math.round(live.zoom * factor * 100) / 100, 1, 6);
      if (nextZoom === live.zoom) return;
      setZoom(nextZoom);
      const nextPxPerSecond = live.pxPerSecond * (nextZoom / Math.max(0.01, live.zoom));
      requestAnimationFrame(() => {
        scroller.scrollLeft = Math.max(0, anchorTime * nextPxPerSecond - (localX - labelWidth));
      });
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [labelWidth]);

  useEffect(() => {
    if (!clipDragRef.current) setViewDuration(project.duration);
  }, [project.id, project.duration]);

  // Keep the playhead in view while the composition plays.
  useEffect(() => {
    if (!isPlaying) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const x = labelWidth + currentTime * pxPerSecond;
    const viewLeft = scroller.scrollLeft + labelWidth;
    const viewRight = scroller.scrollLeft + scroller.clientWidth;
    if (x < viewLeft + 24) {
      scroller.scrollLeft = Math.max(0, x - labelWidth - 24);
    } else if (x > viewRight - 32) {
      scroller.scrollLeft = Math.max(0, x - scroller.clientWidth + 48);
    }
  }, [currentTime, isPlaying, pxPerSecond, labelWidth]);

  const startClipDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: StudioLayer,
    mode: ClipDragState['mode'],
    index: number,
  ) => {
    if (e.button !== 0 || activePointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectLayer(layer.id);
    if (layer.locked) return;
    activePointerIdRef.current = e.pointerId;
    clipDragRef.current = {
      layerId: layer.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: layer.startTime,
      origDuration: layer.duration,
      origProjectDuration: project.duration,
      moved: false,
      sourceIndex: index,
      dropIndex: null,
      snapTargets: liveRef.current.snapEnabled ? collectSnapTargets(layer.id, true) : [],
      rowMidpoints: onReorderLayer ? captureRowMidpoints() : [],
    };
  };

  const startScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || activePointerIdRef.current !== null) return;
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    scrubStartTimeRef.current = liveRef.current.playhead;
    scrubRef.current = true;
    scrubSnapTargetsRef.current = liveRef.current.snapEnabled ? collectSnapTargets() : [];
    scrubToClientX(e.clientX);
  };

  const startGainDrag = (e: React.PointerEvent<HTMLElement>, layer: StudioLayer) => {
    if (e.button !== 0 || layer.locked || activePointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectLayer(layer.id);
    // The band the handle slides in: its height spans the full -24..+12 dB range,
    // so the handle stays under the pointer while dragging.
    const bandEl = (e.currentTarget as HTMLElement).parentElement;
    activePointerIdRef.current = e.pointerId;
    gainDragRef.current = {
      layerId: layer.id,
      startY: e.clientY,
      origGainDb: layer.audioGainDb ?? 0,
      height: bandEl?.clientHeight ?? 11,
      moved: false,
    };
  };

  // Fit the whole composition into the timeline viewport.
  const fitToWindow = () => {
    setZoom(1);
    setViewDuration(project.duration);
    const scroller = scrollerRef.current;
    if (scroller) requestAnimationFrame(() => { scroller.scrollLeft = 0; });
  };

  // Close the marker menu on any outside pointer, scroll or Escape.
  useEffect(() => {
    if (!markerMenu) return;
    const close = () => setMarkerMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('wheel', close, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('wheel', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [markerMenu]);

  const commitMarkerRename = () => {
    const id = renamingMarkerId;
    setRenamingMarkerId(null);
    if (!id) return;
    if (markerCancelRef.current) {
      markerCancelRef.current = false;
      return;
    }
    const value = markerDraft.trim();
    if (!value) return;
    onUpdateMarkers?.(project.markers.map((m) => (m.id === id ? { ...m, label: value } : m)));
  };

  const moveMarkerToPlayhead = (id: string) => {
    const time = round2(clamp(currentTime, 0, project.duration));
    onUpdateMarkers?.(project.markers.map((m) => (m.id === id ? { ...m, time } : m)));
  };

  const deleteMarker = (id: string) => {
    onUpdateMarkers?.(project.markers.filter((m) => m.id !== id));
  };

  // Close the clip menu on any outside pointer, scroll or Escape.
  useEffect(() => {
    if (!clipMenu) return;
    const close = () => setClipMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('wheel', close, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('wheel', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [clipMenu]);

  const reverseKeyframes = (layerId: string, prop: KeyframeProperty) => {
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const kfs = [...(layer.keyframes[prop] ?? [])].sort((a, b) => a.time - b.time);
    if (kfs.length < 2) return;
    const reversedValues = [...kfs].map((k) => k.value).reverse();
    const updated = kfs.map((k, idx) => ({ ...k, value: reversedValues[idx] }));
    onUpdateLayer(layerId, {
      keyframes: { ...layer.keyframes, [prop]: updated },
    });
  };

  const handleAddObject = (kind: TimelineObjectKind) => {
    if (onAddObject) {
      onAddObject(kind);
      return;
    }
    const fallback: Record<TimelineObjectKind, LayerType> = {
      media: 'image',
      text: 'text',
      solid: 'shape',
      adjustment: 'adjustment',
      null: 'null',
      shape: 'shape',
      vector: 'shape',
      camera: 'camera',
    };
    onAddLayer(fallback[kind]);
  };

  const menuLayer = clipMenu ? project.layers.find((l) => l.id === clipMenu.layerId) ?? null : null;
  const canSplitMenu =
    !!menuLayer &&
    currentTime > menuLayer.startTime + 0.1 &&
    currentTime < menuLayer.startTime + menuLayer.duration - 0.1;

  const clipMenuItem = (
    label: string,
    icon: React.ReactNode,
    action: () => void,
    opts?: { disabled?: boolean; danger?: boolean },
  ) => (
    <button
      type="button"
      role="menuitem"
      disabled={opts?.disabled}
      onClick={() => {
        if (opts?.disabled) return;
        setClipMenu(null);
        setMarkerMenu(null);
        action();
      }}
      className="w-full px-2.5 py-[5px] text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer disabled:opacity-40 disabled:cursor-default whitespace-nowrap"
      style={opts?.danger ? { color: '#fb7185' } : undefined}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  const activeGraphKfs = selectedLayer?.keyframes[graphProp] ?? [];
  const activeKf =
    activeGraphKfs.find((k) => k.id === selectedKfId) ?? activeGraphKfs[0] ?? null;
  const captions = project.captions ?? [];

  const majorStep = chooseTickStep(pxPerSecond, 64);
  const minorStep = majorStep / 5;
  const majorTicks: number[] = [];
  for (let t = 0; t <= project.duration + 1e-6; t += majorStep) {
    majorTicks.push(Math.round(t * 1000) / 1000);
  }
  const minorTicks: number[] = [];
  for (let t = 0; t <= project.duration + 1e-6; t += minorStep) {
    minorTicks.push(Math.round(t * 1000) / 1000);
  }

  return (
    <section
      aria-label="Timeline"
      className={`ms-timeline-panel flex flex-col border-t shrink-0 ${
        timelineCollapsed ? 'h-8 ms-timeline-collapsed' : 'h-[236px] md:h-[300px]'
      }`}
      style={{
        backgroundColor: 'var(--ms-panel)',
        borderColor: 'var(--ms-border)',
      }}
    >
      {/* Timeline Action Bar */}
      <div
        role="toolbar"
        aria-label="Timeline tools and navigation"
        className="ms-timeline-toolbar flex items-center justify-between gap-2 px-2 h-8 border-b shrink-0 overflow-x-auto"
        style={{
          backgroundColor: 'var(--ms-panel-alt)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="flex items-center p-0.5 rounded-[2px] border"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <button
              type="button"
              aria-pressed={!showGraphEditor && !captionsTabOpen}
              onClick={() => {
                setCaptionsTabOpen(false);
                onToggleGraphEditor(false);
              }}
              className="px-2.5 py-1 rounded-[2px] text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: !showGraphEditor && !captionsTabOpen ? 'var(--ms-surface)' : 'transparent',
                color: !showGraphEditor && !captionsTabOpen ? 'var(--ms-text)' : 'var(--ms-text-muted)',
              }}
            >
              Timeline
            </button>
            <button
              type="button"
              aria-pressed={showGraphEditor && !captionsTabOpen}
              onClick={() => {
                setCaptionsTabOpen(false);
                onToggleGraphEditor(true);
              }}
              className="px-2.5 py-1 rounded-[2px] text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: showGraphEditor && !captionsTabOpen ? 'var(--ms-surface)' : 'transparent',
                color: showGraphEditor && !captionsTabOpen ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Graph Editor
            </button>
            <button
              type="button"
              aria-pressed={captionsTabOpen}
              onClick={() => setCaptionsTabOpen(true)}
              className="px-2.5 py-1 rounded-[2px] text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: captionsTabOpen ? 'var(--ms-surface)' : 'transparent',
                color: captionsTabOpen ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Captions ({captions.length})
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setAddMenuOpen(!addMenuOpen)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] text-[11px] font-medium border cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'var(--ms-surface)',
                borderColor: 'var(--ms-border-strong)',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Layer</span>
            </button>
            {addMenuOpen && (
              <div
                className="absolute left-0 mt-1 w-40 rounded-[3px] border shadow-xl py-1 z-30"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border-strong)',
                }}
              >
                {(
                  [
                    ['text', 'Text Layer'],
                    ['shape', 'Shape Layer'],
                    ['image', 'Media Layer'],
                    ['3d', '3D Stage Mesh'],
                    ['adjustment', 'Adjustment Layer'],
                    ['null', 'Null Object'],
                    ['camera', 'Camera'],
                    ['audio', 'Audio Track'],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      onAddLayer(type);
                      setAddMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[11px] flex items-center gap-2 hover:bg-white/5 cursor-pointer"
                  >
                    {LAYER_ICONS[type]}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onSplitAtPlayhead}
            disabled={!selectedLayerId}
            aria-label="Split selected layer at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] border cursor-pointer disabled:opacity-40 whitespace-nowrap"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>

          <button
            type="button"
            onClick={onAddMarker}
            aria-label="Add marker at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] border cursor-pointer whitespace-nowrap"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Marker</span>
          </button>

          {(onSetInPoint || onSetOutPoint) && (
            <div
              className="flex items-center gap-1 border-l pl-2"
              style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
            >
              <span className="hidden lg:inline text-[10px] font-mono whitespace-nowrap">
                {project.inPoint !== undefined || project.outPoint !== undefined
                  ? `${getPlaybackBounds(project).start.toFixed(2)}–${getPlaybackBounds(project).end.toFixed(2)}s`
                  : 'In/Out'}
              </span>
              <button
                type="button"
                onClick={onSetInPoint}
                aria-label="Set in point at playhead"
                title="Set in point (I)"
                className="px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                In
              </button>
              <button
                type="button"
                onClick={onSetOutPoint}
                aria-label="Set out point at playhead"
                title="Set out point (O)"
                className="px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                Out
              </button>
              <button
                type="button"
                onClick={onClearPlayRange}
                disabled={project.inPoint === undefined && project.outPoint === undefined}
                aria-label="Clear play range"
                title="Clear work area (X)"
                className="px-1.5 py-0.5 rounded-[2px] border text-[10px] cursor-pointer disabled:opacity-40"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

          {selectedClip && (
            <div className="ms-timeline-clip-actions hidden sm:flex items-center gap-1.5 shrink-0" aria-label={`Actions for ${selectedClip.name}`}>
              <span className="ms-timeline-clip-label truncate" title={selectedClip.name}>
                {LAYER_ICONS[selectedClip.type]}
                <span>{selectedClip.name}</span>
              </span>
              <button type="button" onClick={() => onSplitLayerAtPlayhead ? onSplitLayerAtPlayhead(selectedClip.id) : onSplitAtPlayhead()} disabled={!selectedClipCanSplit} aria-label={`Split ${selectedClip.name} at playhead`} title="Split at playhead">
                <Scissors className="w-3.5 h-3.5" />
                <span>Split</span>
              </button>
              <button type="button" onClick={() => { const patch = trimClipStartAtTime(selectedClip.startTime, selectedClip.duration, currentTime); if (patch) onUpdateLayer(selectedClip.id, patch); }} disabled={!trimClipStartAtTime(selectedClip.startTime, selectedClip.duration, currentTime)} aria-label={`Trim start of ${selectedClip.name} to playhead`} title="Trim start to playhead">
                <ChevronRight className="w-3.5 h-3.5" />
                <span>Trim In</span>
              </button>
              <button type="button" onClick={() => { const patch = trimClipEndAtTime(selectedClip.startTime, selectedClip.duration, currentTime); if (patch !== null) onUpdateLayer(selectedClip.id, { duration: patch }); }} disabled={trimClipEndAtTime(selectedClip.startTime, selectedClip.duration, currentTime) === null} aria-label={`Trim end of ${selectedClip.name} to playhead`} title="Trim end to playhead">
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Trim Out</span>
              </button>
              <button type="button" onClick={() => onDuplicateLayer?.(selectedClip.id)} disabled={!onDuplicateLayer} aria-label={`Duplicate ${selectedClip.name}`} title="Duplicate clip">
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => onDeleteLayer?.(selectedClip.id)} disabled={!onDeleteLayer} aria-label={`Delete ${selectedClip.name}`} title="Delete selected clip" className="is-destructive">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              {onRippleDeleteLayer && (
                <button type="button" onClick={() => onRippleDeleteLayer(selectedClip.id)} aria-label={`Ripple delete ${selectedClip.name}`} title="Ripple delete selected clip" className="is-destructive">
                  <MoveRight className="w-3.5 h-3.5" />
                  <span>Ripple</span>
                </button>
              )}
            </div>
          )}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] border-l pl-2" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}>
            <label htmlFor="timeline-duration-input" className="hidden md:inline">
              Duration
            </label>
            <input
              id="timeline-duration-input"
              aria-label="Timeline duration seconds"
              type="number"
              min={1}
              max={600}
              step={1}
              value={project.duration}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val >= 1) {
                  onUpdateDuration?.(Math.min(600, Math.max(1, val)), false);
                }
              }}
              className="w-14 px-1.5 py-0.5 rounded-[2px] border text-[11px] font-mono tabular-nums text-center"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)', color: 'var(--ms-text)' }}
            />
            <span className="font-mono text-[11px]">s</span>
            <button
              type="button"
              onClick={() => onUpdateDuration?.(Math.min(600, project.duration + 5), true)}
              aria-label="Extend timeline by 5 seconds"
              className="px-2 py-0.5 rounded-[2px] border text-[11px] font-mono cursor-pointer hover:opacity-90 whitespace-nowrap"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)', color: 'var(--ms-accent)' }}
            >
              +5s
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            aria-label="Toggle snapping"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] border cursor-pointer whitespace-nowrap"
            style={{
              borderColor: snapEnabled ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: snapEnabled ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel)',
            }}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
            <button
              type="button"
              onClick={fitToWindow}
              aria-label="Fit timeline to window"
              title="Fit the whole composition in the timeline"
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-[2px] border text-[11px] cursor-pointer hover:opacity-90 whitespace-nowrap"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)', color: 'var(--ms-text-muted)' }}
            >
              <Maximize2 className="w-3 h-3" />
              <span>Fit</span>
            </button>
            <span>Zoom</span>
            <input
              type="range"
              aria-label="Timeline zoom"
              min={1}
              max={6}
              step={0.25}
              value={zoom}
              onChange={(e) => {
                const nextZoom = Number(e.target.value);
                const scroller = scrollerRef.current;
                if (!scroller) {
                  setZoom(nextZoom);
                  return;
                }
                const playheadViewportX = labelWidth + currentTime * pxPerSecond - scroller.scrollLeft;
                setZoom(nextZoom);
                const nextPxPerSecond =
                  (Math.max(160, (viewportWidth || 720) - labelWidth) * nextZoom) / Math.max(0.1, viewDuration);
                requestAnimationFrame(() => {
                  scroller.scrollLeft = Math.max(0, labelWidth + currentTime * nextPxPerSecond - playheadViewportX);
                });
              }}
              className="w-20 accent-violet-500 cursor-pointer"
            />
            <span className="font-mono text-[10px] tabular-nums w-8">{zoom.toFixed(2)}x</span>
          </div>

          <button
            type="button"
            onClick={() => setTimelineCollapsed((v) => !v)}
            aria-label={timelineCollapsed ? 'Expand timeline' : 'Collapse timeline'}
            aria-pressed={timelineCollapsed}
            className="sm:hidden inline-flex items-center justify-center w-8 h-6 rounded-[2px] border cursor-pointer shrink-0"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            {timelineCollapsed ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Body: Captions, Graph Editor, or Multi-Layer Timeline */}
      {captionsTabOpen ? (
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium" style={{ color: 'var(--ms-text-muted)' }}>
              Subtitles & Timed Captions (overlay rendered live in Composition Viewer)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const cue: CaptionCue = {
                    id: createUniqueId('cap'),
                    startTime: Math.round(currentTime * 100) / 100,
                    endTime: Math.min(project.duration, Math.round((currentTime + 2) * 100) / 100),
                    text: 'New Subtitle Cue',
                  };
                  onUpdateCaptions?.([...captions, cue]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer"
                style={{ borderColor: 'var(--ms-accent)', color: 'var(--ms-accent)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <Plus className="w-3 h-3" />
                <span>Add Cue at Playhead</span>
              </button>
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <Upload className="w-3 h-3" />
                <span>Import SRT/VTT</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const srt = exportCaptionsToSrt(captions);
                  const blob = new Blob([srt], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.srt`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <Download className="w-3 h-3" />
                <span>Export SRT</span>
              </button>
              <input
                ref={subInputRef}
                type="file"
                accept=".srt,.vtt,.txt"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = () => {
                      const imported = parseSubtitles(String(reader.result || ''));
                      if (imported.length > 0) onUpdateCaptions?.([...captions, ...imported]);
                    };
                    reader.readAsText(file);
                  }
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {captions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
              No caption cues yet. Click &quot;Add Cue at Playhead&quot; or import an .srt/.vtt file.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {captions.map((cue) => (
                <div
                  key={cue.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-[2px] border text-[11px]"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                >
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={project.duration}
                    value={cue.startTime}
                    onChange={(e) =>
                      onUpdateCaptions?.(
                        captions.map((c) => (c.id === cue.id ? { ...c, startTime: Number(e.target.value) } : c)),
                      )
                    }
                    className="w-16 px-1.5 py-1 rounded-[2px] border font-mono text-[11px]"
                    style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                  />
                  <span style={{ color: 'var(--ms-text-dim)' }}>-&gt;</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={project.duration}
                    value={cue.endTime}
                    onChange={(e) =>
                      onUpdateCaptions?.(
                        captions.map((c) => (c.id === cue.id ? { ...c, endTime: Number(e.target.value) } : c)),
                      )
                    }
                    className="w-16 px-1.5 py-1 rounded-[2px] border font-mono text-[11px]"
                    style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                  />
                  <input
                    type="text"
                    value={cue.text}
                    onChange={(e) =>
                      onUpdateCaptions?.(
                        captions.map((c) => (c.id === cue.id ? { ...c, text: e.target.value } : c)),
                      )
                    }
                    className="flex-1 min-w-[160px] px-2 py-1 rounded-[2px] border text-[11px]"
                    style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                  />
                  <button
                    type="button"
                    onClick={() => onUpdateCaptions?.(captions.filter((c) => c.id !== cue.id))}
                    aria-label="Delete caption cue"
                    className="p-1 rounded-[2px] text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : showGraphEditor ? (
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          <div
            className="sm:w-52 border-b sm:border-b-0 sm:border-r p-3 flex flex-col gap-2 shrink-0"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <div className="text-[11px] font-semibold truncate">
              {selectedLayer ? selectedLayer.name : 'No Layer Selected'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Curve Property
            </div>
            <div className="flex sm:flex-col gap-1 overflow-x-auto">
              {(['x', 'y', 'scale', 'rotation', 'opacity'] as KeyframeProperty[]).map((prop) => {
                const count = selectedLayer?.keyframes[prop]?.length ?? 0;
                const active = graphProp === prop;
                return (
                  <button
                    key={prop}
                    type="button"
                    onClick={() => {
                      setGraphProp(prop);
                      setSelectedKfId(null);
                    }}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-[2px] text-[11px] cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: active ? 'var(--ms-surface)' : 'transparent',
                      color: active ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                    }}
                  >
                    <span className="capitalize">{prop}</span>
                    <span className="font-mono text-[10px] tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 min-h-0 p-3 flex flex-col gap-2 overflow-hidden">
            {selectedLayer && activeGraphKfs.length >= 2 ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span style={{ color: 'var(--ms-text-muted)' }}>
                    Curve · {graphProp.toUpperCase()} ({activeGraphKfs.length} keys)
                  </span>
                  <div className="flex items-center gap-1">
                    {(['linear', 'easeIn', 'easeOut', 'bezier', 'hold'] as InterpolationType[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          if (activeKf) {
                            onUpdateKeyframeInterpolation(selectedLayer.id, graphProp, activeKf.id, mode);
                          }
                        }}
                        className="px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                        style={{
                          borderColor: activeKf?.interpolation === mode ? 'var(--ms-accent)' : 'var(--ms-border)',
                          color: activeKf?.interpolation === mode ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => reverseKeyframes(selectedLayer.id, graphProp)}
                      aria-label="Reverse keyframes"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer ml-1"
                      style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
                    >
                      <Repeat className="w-3 h-3" />
                      <span>Reverse</span>
                    </button>
                  </div>
                </div>
                <svg
                  viewBox="0 0 600 140"
                  className="w-full flex-1 rounded-[2px] border"
                  style={{ backgroundColor: 'var(--ms-bg)', borderColor: 'var(--ms-border)' }}
                >
                  <line x1="0" y1="35" x2="600" y2="35" stroke="rgba(255,255,255,0.06)" />
                  <line x1="0" y1="70" x2="600" y2="70" stroke="rgba(255,255,255,0.08)" />
                  <line x1="0" y1="105" x2="600" y2="105" stroke="rgba(255,255,255,0.06)" />
                  {(() => {
                    const kfs = [...activeGraphKfs].sort((a, b) => a.time - b.time);
                    const minV = Math.min(...kfs.map((k) => k.value));
                    const maxV = Math.max(...kfs.map((k) => k.value));
                    const spanV = Math.max(1, maxV - minV);
                    const pts = kfs.map((k) => ({
                      x: 20 + (k.time / Math.max(0.1, project.duration)) * 560,
                      y: 120 - ((k.value - minV) / spanV) * 100,
                      k,
                    }));
                    const d = pts
                      .map((p, idx) => {
                        if (idx === 0) return `M ${p.x} ${p.y}`;
                        const prev = pts[idx - 1];
                        const cx = (prev.x + p.x) / 2;
                        return `C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
                      })
                      .join(' ');
                    const playX = 20 + (currentTime / Math.max(0.1, project.duration)) * 560;
                    return (
                      <>
                        <path d={d} fill="none" stroke="#a78bfa" strokeWidth="2.5" />
                        <line x1={playX} y1="0" x2={playX} y2="140" stroke="#f43f5e" strokeWidth="1.2" />
                        {pts.map((p) => {
                          const isSel = p.k.id === activeKf?.id;
                          return (
                            <g
                              key={p.k.id}
                              onClick={() => {
                                setSelectedKfId(p.k.id);
                                onSeek(p.k.time);
                              }}
                              className="cursor-pointer"
                            >
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r={isSel ? 6 : 4.5}
                                fill={isSel ? '#f59e0b' : '#ffffff'}
                                stroke="#a78bfa"
                                strokeWidth="2"
                              />
                              <text x={p.x + 8} y={p.y - 6} fill="#9898aa" fontSize="10" fontFamily="JetBrains Mono">
                                {p.k.value}
                              </text>
                            </g>
                          );
                        })}
                      </>
                    );
                  })()}
                </svg>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center">
                <p className="text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                  Add at least 2 keyframes on <span className="font-semibold uppercase">{graphProp}</span> to inspect its animation curve.
                </p>
                {selectedLayer && (
                  <button
                    type="button"
                    onClick={() => onToggleKeyframeAtPlayhead(selectedLayer.id, graphProp)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
                  >
                    <Diamond className="w-3.5 h-3.5" />
                    <span>Add {graphProp} Keyframe at {formatTimecode(currentTime, project.fps)}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div
            ref={scrollerRef}
            className="ms-track-scroller flex-1 min-h-0 overflow-auto"
            style={{
              backgroundColor: 'var(--ms-viewer-bg)',
              scrollbarWidth: 'thin',
              scrollbarColor: '#2a2a33 #08080b',
              scrollbarGutter: 'stable',
            }}
          >
            <div className="relative" style={{ width: labelWidth + trackWidth, minWidth: '100%' }}>
              {/* Ruler row (sticky top) */}
              <div className="flex sticky top-0 z-40" style={{ height: RULER_HEIGHT }}>
                <div
                  className="sticky left-0 z-50 shrink-0 flex items-center justify-between px-3 border-r border-b text-[10px] font-semibold uppercase tracking-wider"
                  style={{
                    width: labelWidth,
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                    color: 'var(--ms-text-muted)',
                  }}
                >
                  <span className="truncate">Layers · {project.layers.length}</span>
                  <span className="font-mono tracking-normal hidden sm:inline">V L M</span>
                </div>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Playhead timeline ruler. Drag to move the playhead."
                  aria-valuemin={0}
                  aria-valuemax={project.duration}
                  aria-valuenow={currentTime}
                  aria-valuetext={formatTimecode(currentTime, project.fps)}
                  title="Drag the ruler to scrub. Scroll the tracks to navigate."
                  className="ms-timeline-ruler relative shrink-0 border-b select-none cursor-ew-resize touch-none"
                  style={{
                    width: trackWidth,
                    borderColor: 'var(--ms-border)',
                    backgroundColor: 'var(--ms-panel-alt)',
                  }}
                  onPointerDown={startScrub}
                  onKeyDown={(event) => {
                    const frame = 1 / Math.max(1, project.fps);
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                      event.preventDefault();
                      onSeek(clamp(currentTime + (event.key === 'ArrowRight' ? frame : -frame), 0, project.duration));
                    } else if (event.key === 'Home') {
                      event.preventDefault();
                      onSeek(0);
                    } else if (event.key === 'End') {
                      event.preventDefault();
                      onSeek(project.duration);
                    }
                  }}
                >
                  {minorTicks.map((t) => (
                    <span
                      key={`minor_${t}`}
                      className="absolute bottom-0 w-px pointer-events-none"
                      style={{
                        left: t * pxPerSecond,
                        height: majorTicks.includes(t) ? 9 : 4,
                        backgroundColor: majorTicks.includes(t) ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.14)',
                      }}
                    />
                  ))}
                  {majorTicks.map((t) => (
                    <span
                      key={`major_${t}`}
                      className="absolute top-1 pointer-events-none text-[10px] font-medium font-mono tabular-nums whitespace-nowrap pl-1"
                      style={{
                        left: Math.min(t * pxPerSecond, Math.max(0, trackWidth - 32)),
                        color: 'var(--ms-text-muted)',
                      }}
                    >
                      {formatRulerLabel(t, majorStep)}
                    </span>
                  ))}

                  {(project.inPoint !== undefined || project.outPoint !== undefined) &&
                    (() => {
                      const bounds = getPlaybackBounds(project);
                      return (
                        <div
                          className="absolute top-0 h-[3px] z-20 pointer-events-none"
                          style={{
                            left: bounds.start * pxPerSecond,
                            width: Math.max(2, (bounds.end - bounds.start) * pxPerSecond),
                            backgroundColor: 'var(--ms-accent)',
                          }}
                        />
                      );
                    })()}

                  {project.markers.map((mk) => (
                    <button
                      key={mk.id}
                      type="button"
                      title={`${mk.label} · ${mk.time.toFixed(2)}s`}
                      aria-label={`Marker ${mk.label}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => onSeek(mk.time)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMarkerMenu({
                          markerId: mk.id,
                          x: Math.min(e.clientX, window.innerWidth - 190),
                          y: Math.min(e.clientY, window.innerHeight - 130),
                        });
                      }}
                      className="absolute top-1.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 cursor-pointer hover:scale-125 transition-transform"
                      style={{ left: mk.time * pxPerSecond, backgroundColor: mk.color }}
                    />
                  ))}

                  {renamingMarkerId &&
                    (() => {
                      const mk = project.markers.find((m) => m.id === renamingMarkerId);
                      if (!mk) return null;
                      return (
                        <input
                          autoFocus
                          aria-label="Marker name"
                          value={markerDraft}
                          onChange={(e) => setMarkerDraft(e.target.value)}
                          onBlur={commitMarkerRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitMarkerRename();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              markerCancelRef.current = true;
                              setRenamingMarkerId(null);
                            }
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className="absolute top-0.5 z-40 -translate-x-1/2 w-28 h-5 px-1 rounded-[2px] border text-[10px] outline-none"
                          style={{
                            left: mk.time * pxPerSecond,
                            backgroundColor: 'var(--ms-panel)',
                            borderColor: 'var(--ms-accent)',
                            color: 'var(--ms-text)',
                          }}
                        />
                      );
                    })()}

                  {/* Playhead timecode bubble (draggable via the ruler) */}
                  <div
                    className="absolute top-0.5 z-30 -translate-x-1/2 pointer-events-none"
                    style={{ left: currentTime * pxPerSecond }}
                  >
                    <div
                      className="px-1.5 py-[1px] rounded-full text-[9px] font-bold font-mono tabular-nums shadow-lg whitespace-nowrap"
                      style={{ backgroundColor: '#ffc400', color: '#16130a' }}
                    >
                      {formatTimecode(currentTime, project.fps)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Vertical grid lines behind the rows */}
              <div
                className="absolute pointer-events-none z-0"
                style={{
                  left: labelWidth,
                  width: trackWidth,
                  top: RULER_HEIGHT,
                  bottom: 0,
                  backgroundImage: `repeating-linear-gradient(to right, rgba(255,255,255,0.055) 0px, rgba(255,255,255,0.055) 1px, transparent 1px, transparent ${majorStep * pxPerSecond}px)`,
                }}
              />

              {/* Work area shading outside the in/out points */}
              {(project.inPoint !== undefined || project.outPoint !== undefined) &&
                (() => {
                  const bounds = getPlaybackBounds(project);
                  const leftPx = Math.max(0, bounds.start * pxPerSecond);
                  const rightPx = Math.min(trackWidth, bounds.end * pxPerSecond);
                  return (
                    <div
                      className="absolute pointer-events-none z-20"
                      style={{
                        left: labelWidth,
                        width: trackWidth,
                        top: RULER_HEIGHT,
                        bottom: 0,
                      }}
                      aria-hidden="true"
                    >
                      {leftPx > 0 && (
                        <div
                          className="absolute top-0 bottom-0 left-0"
                          style={{ width: leftPx, backgroundColor: 'rgba(0,0,0,0.42)' }}
                        />
                      )}
                      {rightPx < trackWidth && (
                        <div
                          className="absolute top-0 bottom-0"
                          style={{ left: rightPx, right: 0, backgroundColor: 'rgba(0,0,0,0.42)' }}
                        />
                      )}
                    </div>
                  );
                })()}

              {/* Rows */}
              <div ref={trackRowsRef} className="relative z-10">
                {project.layers.length === 0 && (
                  <div className="flex" style={{ height: ROW_HEIGHT }}>
                    <div
                      className="sticky left-0 z-30 shrink-0 border-r border-b px-3 flex items-center text-[11px]"
                      style={{ width: labelWidth, borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)', color: 'var(--ms-text-dim)' }}
                    >
                      No layers
                    </div>
                    <div
                      className="border-b"
                      style={{ width: trackWidth, borderColor: 'var(--ms-border)' }}
                      onPointerDown={startScrub}
                    />
                  </div>
                )}

                {project.layers.map((layer, index) => {
                  const isSelected = layer.id === selectedLayerId;
                  const clipLeft = layer.startTime * pxPerSecond;
                  const clipWidth = Math.max(8, layer.duration * pxPerSecond);
                  const compact = clipWidth < 110;
                  const allKfs = Object.values(layer.keyframes).flatMap((arr) => arr ?? []);
                  const isDropTarget = dropIndex === index && index !== clipDragRef.current?.sourceIndex;

                  return (
                    <React.Fragment key={layer.id}>
                      <div className="ms-timeline-track-row flex" data-track-index={index} data-testid={`timeline-track-${layer.id}`} style={{ height: ROW_HEIGHT }}>
                        <div
                          className="group sticky left-0 z-30 shrink-0 flex items-center gap-1 px-1.5 border-r border-b"
                          style={{
                            width: labelWidth,
                            borderColor: 'var(--ms-border)',
                            backgroundColor: isSelected ? 'var(--ms-surface)' : 'var(--ms-panel)',
                            boxShadow: isDropTarget ? 'inset 0 2px 0 var(--ms-accent)' : undefined,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                            aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                            className="p-1 rounded-[2px] hover:bg-white/10 cursor-pointer shrink-0"
                            style={{ color: layer.visible ? 'var(--ms-text)' : 'var(--ms-text-dim)' }}
                          >
                            {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectLayer(layer.id)}
                            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
                            title={layer.name}
                          >
                            <span
                              className="w-[3px] h-4 rounded-sm shrink-0"
                              style={{ backgroundColor: clipColor(layer.colorTag) }}
                            />
                            <span
                              className="shrink-0 opacity-70"
                              style={{ color: isSelected ? '#ffffff' : 'var(--ms-text-muted)' }}
                            >
                              {LAYER_ICONS[layer.type]}
                            </span>
                            <span
                              className="truncate text-[11px] font-medium"
                              style={{ color: isSelected ? '#ffffff' : 'var(--ms-text)' }}
                            >
                              {layer.name}
                            </span>
                          </button>
                          {layer.type === 'audio' && (
                            <button
                              type="button"
                              onClick={() => onUpdateLayer(layer.id, { muted: !layer.muted })}
                              aria-label={`${layer.muted ? 'Unmute' : 'Mute'} ${layer.name}`}
                              className="p-1 rounded-[2px] hover:bg-white/10 cursor-pointer hidden md:inline-flex shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                              style={{ color: layer.muted ? '#f43f5e' : 'var(--ms-text-dim)', opacity: layer.muted ? 1 : undefined }}
                            >
                              {layer.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onUpdateLayer(layer.id, { locked: !layer.locked })}
                            aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                            className="p-1 rounded-[2px] hover:bg-white/10 cursor-pointer hidden md:inline-flex shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            style={{ color: layer.locked ? 'var(--ms-accent)' : 'var(--ms-text-dim)', opacity: layer.locked ? 1 : undefined }}
                          >
                            {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateLayer(layer.id, { expanded: !layer.expanded })}
                            aria-label={`Toggle keyframes for ${layer.name}`}
                            className="p-1 rounded-[2px] hover:bg-white/10 cursor-pointer shrink-0"
                            style={{ color: 'var(--ms-text-dim)' }}
                          >
                            {layer.expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                        </div>

                        <div
                          className="relative shrink-0 border-b"
                          style={{
                            width: trackWidth,
                            borderColor: 'var(--ms-border)',
                            backgroundColor: isSelected ? 'rgba(255,255,255,0.022)' : 'transparent',
                            boxShadow: isDropTarget ? 'inset 0 2px 0 var(--ms-accent)' : undefined,
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            data-testid={`timeline-clip-${layer.id}`}
                            aria-label={`Select or drag clip ${layer.name}. Use the ruler above to move the playhead.`}
                            onPointerDown={(e) => startClipDrag(e, layer, 'move', index)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') onSelectLayer(layer.id);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onSelectLayer(layer.id);
                              setClipMenu({
                                layerId: layer.id,
                                x: Math.min(e.clientX, Math.max(8, window.innerWidth - 188)),
                                y: Math.min(e.clientY, Math.max(8, window.innerHeight - 260)),
                              });
                            }}
                            className={`group absolute top-[2px] bottom-[2px] rounded-[3px] overflow-hidden flex items-center gap-1.5 pl-2 pr-2 border select-none touch-none ${
                              layer.locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                            }`}
                            style={{
                              left: clipLeft,
                              width: clipWidth,
                              backgroundColor: clipColor(layer.colorTag),
                              borderColor: isSelected ? 'var(--ms-text)' : 'rgba(0,0,0,0.55)',
                              boxShadow: isSelected
                                ? '0 0 0 1px var(--ms-text)'
                                : 'inset 0 1px 0 rgba(255,255,255,0.07)',
                              opacity: layer.visible ? 1 : 0.45,
                              zIndex: isSelected ? 12 : 10,
                            }}
                          >
                            <div
                              className="absolute left-0 top-0 bottom-0 w-[2px] pointer-events-none"
                              style={{ backgroundColor: 'rgba(255,255,255,0.55)' }}
                            />
                            {(layer.type === 'audio' || layer.type === 'video') &&
                              (() => {
                                const asset = layer.mediaId
                                  ? project.media.find((m) => m.id === layer.mediaId)
                                  : null;
                                if (!asset?.dataUrl) return null;
                                return <ClipWaveform cacheKey={asset.id} dataUrl={asset.dataUrl} />;
                              })()}
                            {layer.type === 'audio' &&
                              ((layer.audioFadeIn ?? 0) > 0 || (layer.audioFadeOut ?? 0) > 0) && (
                                <svg
                                  className="absolute inset-0 w-full h-full pointer-events-none"
                                  viewBox="0 0 100 100"
                                  preserveAspectRatio="none"
                                  aria-hidden="true"
                                >
                                  {(layer.audioFadeIn ?? 0) > 0 && (
                                    <polyline
                                      points={`0,100 ${Math.min(100, ((layer.audioFadeIn ?? 0) / Math.max(0.01, layer.duration)) * 100)},0`}
                                      fill="none"
                                      stroke="rgba(255,255,255,0.7)"
                                      strokeWidth="1"
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  )}
                                  {(layer.audioFadeOut ?? 0) > 0 && (
                                    <polyline
                                      points={`${Math.max(0, 100 - ((layer.audioFadeOut ?? 0) / Math.max(0.01, layer.duration)) * 100)},0 100,100`}
                                      fill="none"
                                      stroke="rgba(255,255,255,0.7)"
                                      strokeWidth="1"
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  )}
                                </svg>
                              )}
                            {!compact && (
                              <span className="relative shrink-0 opacity-90" style={{ color: '#ffffff' }}>
                                {LAYER_ICONS[layer.type]}
                              </span>
                            )}
                            <span
                              className="relative truncate text-[11px] font-medium"
                              style={{ color: 'rgba(255,255,255,0.94)' }}
                            >
                              {layer.name}
                            </span>
                            {!compact && (
                              <span
                                className="relative ml-auto font-mono text-[10px] tabular-nums shrink-0"
                                style={{ color: 'rgba(255,255,255,0.78)' }}
                              >
                                {layer.type === 'audio'
                                  ? `${layer.duration.toFixed(1)}s · ${(layer.audioGainDb ?? 0).toFixed(1)}dB`
                                  : `${layer.duration.toFixed(1)}s`}
                              </span>
                            )}

                            {/* Keyframes living inside the clip, like CapCut/Alight */}
                            {allKfs.map((kf) => {
                              if (kf.time < layer.startTime || kf.time > layer.startTime + layer.duration) return null;
                              const offset = ((kf.time - layer.startTime) / Math.max(0.01, layer.duration)) * 100;
                              return (
                                <span
                                  key={kf.id}
                                  className="absolute bottom-[3px] w-[5px] h-[5px] rotate-45 pointer-events-none"
                                  style={{
                                    left: `calc(${clamp(offset, 0, 100)}% - 2.5px)`,
                                    backgroundColor: '#ffd21e',
                                    boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
                                  }}
                                />
                              );
                            })}

                            {/* Audio gain line, like a Premiere volume rubber band */}
                            {layer.type === 'audio' && (() => {
                              const gainDb = layer.audioGainDb ?? 0;
                              const pct = clamp((gainDb + 24) / 36, 0.06, 0.94);
                              return (
                                <div className="absolute left-0 right-0 top-[5px] bottom-[5px] pointer-events-none">
                                  <div
                                    className="absolute left-0 right-0 h-px"
                                    style={{ bottom: `${pct * 100}%`, backgroundColor: 'rgba(255,255,255,0.55)' }}
                                  />
                                  <div
                                    role="slider"
                                    tabIndex={0}
                                    aria-label={`Audio gain for ${layer.name}`}
                                    aria-valuemin={-24}
                                    aria-valuemax={12}
                                    aria-valuenow={Math.round(gainDb * 10) / 10}
                                    title={`Gain ${gainDb.toFixed(1)} dB — drag up or down`}
                                    onPointerDown={(e) => startGainDrag(e, layer)}
                                    onKeyDown={(e) => {
                                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const step = e.shiftKey ? 0.1 : 1;
                                      const next = clamp(
                                        Math.round((gainDb + (e.key === 'ArrowUp' ? step : -step)) * 10) / 10,
                                        -24,
                                        12,
                                      );
                                      onUpdateLayer(layer.id, { audioGainDb: next });
                                    }}
                                    className="absolute w-[9px] h-[9px] -translate-x-1/2 translate-y-1/2 rounded-full border cursor-ns-resize pointer-events-auto focus-visible:outline focus-visible:outline-1 focus-visible:outline-white"
                                    style={{
                                      left: 16,
                                      bottom: `${pct * 100}%`,
                                      backgroundColor: '#ffffff',
                                      borderColor: 'rgba(0,0,0,0.6)',
                                      zIndex: 14,
                                    }}
                                  />
                                </div>
                              );
                            })()}

                            {/* Trim handles, CapCut-style white grips */}
                            <div
                              onPointerDown={(e) => startClipDrag(e, layer, 'trimStart', index)}
                              title="Trim start"
                              aria-label={`Trim start of ${layer.name}`}
                              data-testid={`timeline-trim-start-${layer.id}`}
                              className={`ms-clip-trim-handle ms-clip-trim-start absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center ${
                                isSelected ? '' : 'opacity-0 group-hover:opacity-100'
                              }`}
                              style={{ backgroundColor: 'rgba(0,0,0,0.22)', opacity: isSelected ? 1 : undefined }}
                            >
                              <span className="w-[2px] h-3.5 rounded-full bg-white/90" />
                            </div>
                            <div
                              onPointerDown={(e) => startClipDrag(e, layer, 'trimEnd', index)}
                              title="Trim end"
                              aria-label={`Trim end of ${layer.name}`}
                              data-testid={`timeline-trim-end-${layer.id}`}
                              className={`ms-clip-trim-handle ms-clip-trim-end absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center ${
                                isSelected ? '' : 'opacity-0 group-hover:opacity-100'
                              }`}
                              style={{ backgroundColor: 'rgba(0,0,0,0.22)', opacity: isSelected ? 1 : undefined }}
                            >
                              <span className="w-[2px] h-3.5 rounded-full bg-white/90" />
                            </div>
                          </div>
                        </div>
                      </div>

                      {layer.expanded && (
                        <div
                          className="flex"
                          data-track-index={index}
                          style={{ height: EXPANDED_ROW_HEIGHT }}
                        >
                          <div
                            className="sticky left-0 z-30 shrink-0 flex items-center gap-1 px-2 border-r border-b overflow-hidden"
                            style={{
                              width: labelWidth,
                              borderColor: 'var(--ms-border)',
                              backgroundColor: 'var(--ms-panel-alt)',
                            }}
                          >
                            {KEYFRAME_PROPS.map((p) => (
                              <button
                                key={p}
                                type="button"
                                onClick={() => onToggleKeyframeAtPlayhead(layer.id, p)}
                                aria-label={`Keyframe ${p} for ${layer.name}`}
                                title={`Toggle ${p} keyframe at playhead`}
                                className="px-1 py-0.5 rounded-[2px] border text-[9px] uppercase cursor-pointer shrink-0"
                                style={{
                                  borderColor: 'var(--ms-border-strong)',
                                  color: (layer.keyframes[p]?.length ?? 0) > 0 ? PROP_COLORS[p] : 'var(--ms-text-dim)',
                                }}
                              >
                                {p === 'scale' ? 'scl' : p === 'opacity' ? 'opa' : p === 'rotation' ? 'rot' : p}
                              </button>
                            ))}
                          </div>
                          <div
                            className="relative shrink-0 border-b"
                            style={{ width: trackWidth, borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                          >
                            {KEYFRAME_PROPS.map((p) =>
                              (layer.keyframes[p] ?? []).map((kf) => (
                                <button
                                  key={`${p}_${kf.id}`}
                                  type="button"
                                  onClick={() => onSeek(kf.time)}
                                  aria-label={`Jump to ${p} keyframe at ${kf.time}s`}
                                  title={`${p} · ${kf.value} @ ${kf.time.toFixed(2)}s`}
                                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45 border cursor-pointer z-10"
                                  style={{
                                    left: kf.time * pxPerSecond,
                                    backgroundColor: PROP_COLORS[p],
                                    borderColor: '#16130a',
                                  }}
                                />
                              )),
                            )}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* Empty area below tracks: click/drag to scrub, like every NLE */}
                <div className="ms-timeline-empty-space flex" style={{ height: viewportWidth > 0 && viewportWidth <= 640 ? 28 : 120 }}>
                  <div
                    className="sticky left-0 z-30 shrink-0 border-r"
                    style={{ width: labelWidth, borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                  />
                  <div
                    className="cursor-ew-resize"
                    style={{ width: trackWidth }}
                  />
                </div>
              </div>

              {/* Playhead needle + snap guide overlay */}
              <div
                className="absolute top-0 bottom-0 pointer-events-none z-30"
                style={{ left: labelWidth, width: trackWidth }}
              >
                <div
                  className="absolute top-0 bottom-0 w-px"
                  style={{
                    left: currentTime * pxPerSecond,
                    backgroundColor: '#ffc400',
                    boxShadow: '0 0 8px rgba(255,196,0,0.55)',
                  }}
                >
                  <span
                    className="absolute -top-0 left-1/2 -translate-x-1/2 w-0 h-0"
                    style={{
                      borderLeft: '4px solid transparent',
                      borderRight: '4px solid transparent',
                      borderTop: '5px solid #ffc400',
                    }}
                  />
                </div>
                {snapGuide !== null && (
                  <div
                    className="absolute top-0 bottom-0 w-px"
                    style={{ left: snapGuide * pxPerSecond, backgroundColor: '#22d3ee', boxShadow: '0 0 6px rgba(34,211,238,0.8)' }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Object toolbar (Alight-style quick add) */}
          <div
            className="ms-object-toolbar h-[50px] shrink-0 border-t flex items-center gap-0 overflow-x-auto px-1.5"
            style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
          >
            {OBJECT_BUTTONS.map((obj) => (
              <button
                key={obj.kind}
                type="button"
                onClick={() => handleAddObject(obj.kind)}
                aria-label={`Add ${obj.label}`}
                className="flex flex-col items-center justify-center gap-0.5 min-w-[44px] sm:min-w-[50px] h-[42px] rounded-[2px] border border-transparent cursor-pointer hover:bg-white/5 hover:border-[#2a2a33]"
                style={{ color: 'var(--ms-text-muted)' }}
              >
                {obj.icon}
                <span className="text-[10px] font-medium whitespace-nowrap">{obj.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {clipMenu && menuLayer && (
        <div
          role="menu"
          aria-label={`Clip actions for ${menuLayer.name}`}
          className="fixed z-50 w-44 rounded-[3px] border shadow-2xl py-1"
          style={{
            left: clipMenu.x,
            top: clipMenu.y,
            backgroundColor: 'var(--ms-panel-alt)',
            borderColor: 'var(--ms-border-strong)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {clipMenuItem('Duplicate', <Copy className="w-3.5 h-3.5" />, () => onDuplicateLayer?.(menuLayer.id), {
            disabled: !onDuplicateLayer,
          })}
          {clipMenuItem(
            'Split at Playhead',
            <Scissors className="w-3.5 h-3.5" />,
            () => onSplitLayerAtPlayhead?.(menuLayer.id),
            { disabled: !onSplitLayerAtPlayhead || !canSplitMenu },
          )}
          {clipMenuItem(
            'Set Start to Playhead',
            <ChevronRight className="w-3.5 h-3.5" />,
            () =>
              onUpdateLayer(menuLayer.id, {
                startTime: clamp(
                  Math.round(currentTime * 100) / 100,
                  0,
                  Math.max(0, MAX_DURATION - menuLayer.duration),
                ),
              }),
            { disabled: currentTime >= MAX_DURATION - menuLayer.duration },
          )}
          {clipMenuItem(
            'Set End to Playhead',
            <ChevronDown className="w-3.5 h-3.5" />,
            () =>
              onUpdateLayer(menuLayer.id, {
                duration: clamp(
                  Math.round((currentTime - menuLayer.startTime) * 100) / 100,
                  0.1,
                  Math.max(0.1, MAX_DURATION - menuLayer.startTime),
                ),
              }),
            { disabled: currentTime <= menuLayer.startTime + 0.1 },
          )}
          <div className="my-1 border-t" style={{ borderColor: 'var(--ms-border)' }} />
          {clipMenuItem(
            menuLayer.type === 'audio' ? (menuLayer.muted ? 'Unmute' : 'Mute') : menuLayer.visible ? 'Hide' : 'Show',
            menuLayer.type === 'audio' ? (
              menuLayer.muted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />
            ) : menuLayer.visible ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            ),
            () =>
              onUpdateLayer(
                menuLayer.id,
                menuLayer.type === 'audio' ? { muted: !menuLayer.muted } : { visible: !menuLayer.visible },
              ),
          )}
          {clipMenuItem(
            menuLayer.locked ? 'Unlock' : 'Lock',
            menuLayer.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
            () => onUpdateLayer(menuLayer.id, { locked: !menuLayer.locked }),
          )}
          <div className="my-1 border-t" style={{ borderColor: 'var(--ms-border)' }} />
          {clipMenuItem('Ripple Delete', <Trash2 className="w-3.5 h-3.5" />, () => onRippleDeleteLayer?.(menuLayer.id), {
            disabled: !onRippleDeleteLayer,
          })}
          {clipMenuItem('Delete Layer', <Trash2 className="w-3.5 h-3.5" />, () => onDeleteLayer?.(menuLayer.id), {
            disabled: !onDeleteLayer,
            danger: true,
          })}
        </div>
      )}
      {markerMenu &&
        (() => {
          const mk = project.markers.find((m) => m.id === markerMenu.markerId);
          if (!mk) return null;
          return (
            <div
              role="menu"
              aria-label={`Marker actions for ${mk.label}`}
              className="fixed z-50 w-44 rounded-[3px] border shadow-2xl py-1"
              style={{
                left: markerMenu.x,
                top: markerMenu.y,
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: 'var(--ms-border-strong)',
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
            >
              {clipMenuItem(
                'Rename Marker',
                <Pencil className="w-3.5 h-3.5" />,
                () => {
                  setMarkerDraft(mk.label);
                  setRenamingMarkerId(mk.id);
                },
                { disabled: !onUpdateMarkers },
              )}
              {clipMenuItem(
                'Move to Playhead',
                <MoveRight className="w-3.5 h-3.5" />,
                () => moveMarkerToPlayhead(mk.id),
                { disabled: !onUpdateMarkers },
              )}
              <div className="my-1 border-t" style={{ borderColor: 'var(--ms-border)' }} />
              {clipMenuItem('Delete Marker', <Trash2 className="w-3.5 h-3.5" />, () => deleteMarker(mk.id), {
                disabled: !onUpdateMarkers,
                danger: true,
              })}
            </div>
          );
        })()}
    </section>
  );
};

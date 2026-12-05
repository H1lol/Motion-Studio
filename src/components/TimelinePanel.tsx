import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Box,
  Diamond,
  Download,
  Eye,
  EyeOff,
  Film,
  Image,
  Lock,
  Magnet,
  Music,
  Plus,
  Repeat,
  Scissors,
  Sliders,
  Square,
  Trash2,
  Type,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CaptionCue,
  InterpolationType,
  KeyframeProperty,
  LayerType,
  MotionProject,
  StudioLayer,
} from '../engine/types';
import { formatTimecode, snapTime } from '../engine/interpolator';
import { exportCaptionsToSrt, parseSubtitles } from '../engine/interchange';

interface TimelinePanelProps {
  project: MotionProject;
  currentTime: number;
  selectedLayerId: string | null;
  snapEnabled: boolean;
  showGraphEditor: boolean;
  onToggleGraphEditor: (show: boolean) => void;
  onSeek: (time: number) => void;
  onSelectLayer: (id: string | null) => void;
  onToggleSnap: () => void;
  onAddLayer: (type: LayerType) => void;
  onSplitAtPlayhead: () => void;
  onAddMarker: () => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>, recordHistory?: boolean) => void;
  onUpdateDuration?: (nextDuration: number, extendBoundaryLayers?: boolean) => void;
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
}

const LAYER_ICONS: Record<LayerType, React.ReactNode> = {
  text: <Type className="w-4 h-4" />,
  shape: <Square className="w-4 h-4" />,
  image: <Image className="w-4 h-4" />,
  video: <Film className="w-4 h-4" />,
  audio: <Music className="w-4 h-4" />,
  adjustment: <Sliders className="w-4 h-4" />,
  '3d': <Box className="w-4 h-4" />,
  camera: <Film className="w-4 h-4" />,
  light: <Sliders className="w-4 h-4" />,
};

/* ------------------------------------------------------------------------- *
 * Timeline geometry and colours ported from LibreCuts (MIT licensed,
 * https://github.com/tharunbirla/LibreCuts):
 *   customviews/TimeRulerView.kt, customviews/TrackTrimView.kt,
 *   customviews/CustomVideoSeeker.kt
 * ------------------------------------------------------------------------- */

const SURFACE = '#111114'; // colorSurface
const OUTLINE = '#3F3F4A'; // outline — minor ticks
const RULER_INK = '#8A8A93'; // inactiveTool — major ticks and labels
const ACCENT = '#FF2A6D'; // colorPrimary — playhead and selection
const KEYFRAME_GOLD = '#FFD700';
const WAVE = 'rgba(255,255,255,0.25)'; // #40FFFFFF
const TRACK_RADIUS = 12;
const TRACK_ALPHA = 200 / 255; // TrackTrimView trackPaint.alpha

const RULER_H = 28; // TimeRulerView height
const TRACK_H = 52; // sequenceTrackContainer height
const TRACK_GAP = 4;
const HANDLE_W = 10; // 24 device px trim handle

const RULER_STEPS_MS = [
  100, 200, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000, 300000,
];

/** Major tick spacing: LibreCuts targets ~80dp between labels. */
const majorStepMs = (msPerPixel: number) => {
  const target = 80 * msPerPixel;
  for (const step of RULER_STEPS_MS) {
    if (target <= step) return step;
  }
  return 600000;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/** mm:ss, or mm:ss.t once ticks are closer together than a second. */
const rulerLabel = (ms: number, stepMs: number) => {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (stepMs < 1000) return `${pad2(minutes)}:${pad2(seconds)}.${Math.floor((ms % 1000) / 100)}`;
  return `${pad2(minutes)}:${pad2(seconds)}`;
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

type DragMode = 'none' | 'left' | 'right' | 'center';

interface DragState {
  mode: DragMode;
  layerId: string;
  pointerStartX: number;
  startTime: number;
  duration: number;
  projectDuration: number;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  currentTime,
  selectedLayerId,
  snapEnabled,
  showGraphEditor,
  onToggleGraphEditor,
  onSeek,
  onSelectLayer,
  onToggleSnap,
  onAddLayer,
  onSplitAtPlayhead,
  onAddMarker,
  onUpdateLayer,
  onUpdateDuration,
  onUpdateLayerAndDuration,
  onToggleKeyframeAtPlayhead,
  onUpdateKeyframeInterpolation,
  onUpdateCaptions,
}) => {
  const [zoom, setZoom] = useState(1);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [graphProp, setGraphProp] = useState<KeyframeProperty>('y');
  const [selectedKfId, setSelectedKfId] = useState<string | null>(null);
  const [captionsTabOpen, setCaptionsTabOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(960);
  const [dragging, setDragging] = useState<DragMode>('none');

  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const subInputRef = useRef<HTMLInputElement>(null);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;

  // The timeline always fills the viewport and grows with the zoom control.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => setViewportWidth(el.clientWidth || 960);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const contentWidth = Math.max(320, viewportWidth * zoom);
  const duration = Math.max(0.1, project.duration);
  const pxPerSec = contentWidth / duration;
  const captions = project.captions ?? [];

  const ticks = useMemo(() => {
    const msPerPixel = 1000 / pxPerSec;
    const step = majorStepMs(msPerPixel);
    const minor = step / 5;
    const totalMs = duration * 1000;
    const out: { x: number; major: boolean; label?: string }[] = [];
    for (let ms = 0; ms <= totalMs + 0.5; ms += minor) {
      out.push({
        x: (ms / 1000) * pxPerSec,
        major: Math.abs(ms % step) < 0.5,
        label: Math.abs(ms % step) < 0.5 ? rulerLabel(ms, step) : undefined,
      });
    }
    return out;
  }, [duration, pxPerSec]);

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const el = contentRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const seconds = (clientX - rect.left) / pxPerSec;
      const raw = clamp(seconds, 0, duration);
      return clamp(
        snapTime(raw, project.fps, project.markers.map((m) => m.time), snapEnabled),
        0,
        duration,
      );
    },
    [duration, pxPerSec, project.fps, project.markers, snapEnabled],
  );

  const scrub = useCallback(
    (clientX: number) => onSeek(timeFromClientX(clientX)),
    [onSeek, timeFromClientX],
  );

  const onRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub(e.clientX);
  };

  const onRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e.clientX);
  };

  // Trim / move: mirrors TrackTrimView's LEFT, RIGHT and CENTER drag targets.
  const beginDrag = (e: React.PointerEvent, layer: StudioLayer, mode: DragMode) => {
    if (layer.locked) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      layerId: layer.id,
      pointerStartX: e.clientX,
      startTime: layer.startTime,
      duration: layer.duration,
      projectDuration: duration,
    };
    setDragging(mode);
    onSelectLayer(layer.id);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dt = (e.clientX - drag.pointerStartX) / pxPerSec;
    const round = (v: number) => Math.round(v * 100) / 100;

    if (drag.mode === 'left') {
      const nextStart = clamp(drag.startTime + dt, 0, drag.startTime + drag.duration - 0.1);
      onUpdateLayer(
        drag.layerId,
        {
          startTime: round(nextStart),
          duration: round(drag.duration - (nextStart - drag.startTime)),
        },
        false,
      );
    } else if (drag.mode === 'right') {
      const nextDuration = clamp(drag.duration + dt, 0.1, 600 - drag.startTime);
      const neededDuration = Math.min(
        600,
        Math.max(drag.projectDuration, Math.ceil((drag.startTime + nextDuration) * 10) / 10),
      );
      if (neededDuration > drag.projectDuration && onUpdateLayerAndDuration) {
        onUpdateLayerAndDuration(drag.layerId, { duration: round(nextDuration) }, neededDuration, false);
      } else {
        onUpdateLayer(drag.layerId, { duration: round(nextDuration) }, false);
      }
    } else if (drag.mode === 'center') {
      const nextStart = clamp(drag.startTime + dt, 0, 600 - drag.duration);
      const neededDuration = Math.min(
        600,
        Math.max(drag.projectDuration, Math.ceil((nextStart + drag.duration) * 10) / 10),
      );
      if (neededDuration > drag.projectDuration && onUpdateLayerAndDuration) {
        onUpdateLayerAndDuration(drag.layerId, { startTime: round(nextStart) }, neededDuration, false);
      } else {
        onUpdateLayer(drag.layerId, { startTime: round(nextStart) }, false);
      }
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragRef.current = null;
      setDragging('none');
    }
  };

  const reverseKeyframes = (layerId: string, prop: KeyframeProperty) => {
    const layer = project.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const kfs = [...(layer.keyframes[prop] ?? [])].sort((a, b) => a.time - b.time);
    if (kfs.length < 2) return;
    const reversedValues = kfs.map((k) => k.value).reverse();
    const updated = kfs.map((k, idx) => ({ ...k, value: reversedValues[idx] }));
    onUpdateLayer(layerId, {
      keyframes: { ...layer.keyframes, [prop]: updated },
    });
  };

  const activeGraphKfs = selectedLayer?.keyframes[graphProp] ?? [];
  const activeKf = activeGraphKfs.find((k) => k.id === selectedKfId) ?? activeGraphKfs[0] ?? null;
  const playheadX = clamp(currentTime, 0, duration) * pxPerSec;

  return (
    <section
      aria-label="Timeline"
      className="flex flex-col border-t h-64 md:h-72 shrink-0"
      style={{ backgroundColor: '#000000', borderColor: 'var(--ms-border)' }}
    >
      {/* Timeline Action Bar */}
      <div
        className="flex items-center justify-between gap-2 px-3 h-10 border-b shrink-0 overflow-x-auto"
        style={{
          backgroundColor: 'var(--ms-panel-alt)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="flex items-center p-0.5 rounded-md border"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <button
              type="button"
              onClick={() => {
                setCaptionsTabOpen(false);
                onToggleGraphEditor(false);
              }}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: !showGraphEditor && !captionsTabOpen ? 'var(--ms-surface)' : 'transparent',
                color: !showGraphEditor && !captionsTabOpen ? 'var(--ms-text)' : 'var(--ms-text-muted)',
              }}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => {
                setCaptionsTabOpen(false);
                onToggleGraphEditor(true);
              }}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: showGraphEditor && !captionsTabOpen ? 'var(--ms-surface)' : 'transparent',
                color: showGraphEditor && !captionsTabOpen ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Graph Editor
            </button>
            <button
              type="button"
              onClick={() => setCaptionsTabOpen(true)}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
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
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer whitespace-nowrap"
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
                className="absolute left-0 mt-1 w-40 rounded-lg border shadow-xl py-1 z-30"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border-strong)',
                }}
              >
                {(
                  [
                    ['text', 'Text Layer'],
                    ['shape', 'Shape Layer'],
                    ['3d', '3D Plastic Layer'],
                    ['adjustment', 'Adjustment Layer'],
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
                    className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-white/5 cursor-pointer"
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
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border cursor-pointer disabled:opacity-40 whitespace-nowrap"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>

          <button
            type="button"
            onClick={onAddMarker}
            aria-label="Add marker at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border cursor-pointer whitespace-nowrap"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Marker</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center gap-1.5 text-xs border-l pl-2"
            style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
          >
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
              className="w-14 px-1.5 py-0.5 rounded border text-xs font-mono tabular-nums text-center"
              style={{
                backgroundColor: 'var(--ms-panel)',
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            />
            <span className="font-mono text-[11px]">s</span>
            <button
              type="button"
              onClick={() => onUpdateDuration?.(Math.min(600, project.duration + 5), true)}
              aria-label="Extend timeline by 5 seconds"
              className="px-2 py-0.5 rounded border text-[11px] font-mono cursor-pointer hover:opacity-90 whitespace-nowrap"
              style={{
                borderColor: 'var(--ms-border)',
                backgroundColor: 'var(--ms-panel)',
                color: 'var(--ms-accent)',
              }}
            >
              +5s
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            aria-label="Toggle snapping"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border cursor-pointer whitespace-nowrap"
            style={{
              borderColor: snapEnabled ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: snapEnabled ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel)',
            }}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          <div className="hidden sm:flex items-center gap-1.5 text-xs" style={{ color: 'var(--ms-text-muted)' }}>
            <span>Zoom</span>
            <input
              type="range"
              aria-label="Timeline zoom"
              min={1}
              max={3}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-20 accent-violet-500 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Body: Captions, Graph Editor, or the multi-track timeline */}
      {captionsTabOpen ? (
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--ms-text-muted)' }}>
              Subtitles &amp; Timed Captions (overlay rendered live in Composition Viewer)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const cue: CaptionCue = {
                    id: `cap_${Date.now().toString(36)}`,
                    startTime: Math.round(currentTime * 100) / 100,
                    endTime: Math.min(project.duration, Math.round((currentTime + 2) * 100) / 100),
                    text: 'New Subtitle Cue',
                  };
                  onUpdateCaptions?.([...captions, cue]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium cursor-pointer"
                style={{
                  borderColor: 'var(--ms-accent)',
                  color: 'var(--ms-accent)',
                  backgroundColor: 'var(--ms-panel-alt)',
                }}
              >
                <Plus className="w-3 h-3" />
                <span>Add Cue at Playhead</span>
              </button>
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer"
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
            <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--ms-text-dim)' }}>
              No caption cues yet. Click &quot;Add Cue at Playhead&quot; or import an .srt/.vtt file.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {captions.map((cue) => (
                <div
                  key={cue.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded border text-xs"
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
                    className="w-16 px-1.5 py-1 rounded border font-mono text-[11px]"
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
                    className="w-16 px-1.5 py-1 rounded border font-mono text-[11px]"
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
                    className="flex-1 min-w-[160px] px-2 py-1 rounded border text-xs"
                    style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                  />
                  <button
                    type="button"
                    onClick={() => onUpdateCaptions?.(captions.filter((c) => c.id !== cue.id))}
                    aria-label="Delete caption cue"
                    className="p-1 rounded text-rose-400 cursor-pointer"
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
            <div className="text-xs font-semibold truncate">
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
                    className="flex items-center justify-between px-2.5 py-1.5 rounded text-xs cursor-pointer whitespace-nowrap"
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
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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
                        className="px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer ml-1"
                      style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
                    >
                      <Repeat className="w-3 h-3" />
                      <span>Reverse</span>
                    </button>
                  </div>
                </div>
                <svg
                  viewBox="0 0 600 140"
                  className="w-full flex-1 rounded border"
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
                        <line x1={playX} y1="0" x2={playX} y2="140" stroke={ACCENT} strokeWidth="1.2" />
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
                <p className="text-xs" style={{ color: 'var(--ms-text-muted)' }}>
                  Add at least 2 keyframes on <span className="font-semibold uppercase">{graphProp}</span> to inspect its animation curve.
                </p>
                {selectedLayer && (
                  <button
                    type="button"
                    onClick={() => onToggleKeyframeAtPlayhead(selectedLayer.id, graphProp)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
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
          <div ref={viewportRef} className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden">
            <div
              ref={contentRef}
              className="relative h-full flex flex-col"
              style={{ width: contentWidth, backgroundColor: '#000000' }}
            >
              {/* Time ruler */}
              <div
                onPointerDown={onRulerPointerDown}
                onPointerMove={onRulerPointerMove}
                className="relative shrink-0 select-none cursor-ew-resize touch-none"
                style={{ height: RULER_H, backgroundColor: SURFACE }}
                aria-label="Timeline ruler"
              >
                {ticks.map((tick, idx) => (
                  <div
                    key={idx}
                    className="absolute bottom-0 pointer-events-none"
                    style={{
                      left: tick.x,
                      height: tick.major ? RULER_H * 0.5 : RULER_H * 0.25,
                      width: tick.major ? 1.5 : 1,
                      backgroundColor: tick.major ? RULER_INK : OUTLINE,
                    }}
                  />
                ))}
                {ticks.map((tick, idx) =>
                  tick.label ? (
                    <span
                      key={`label-${idx}`}
                      className="absolute pointer-events-none font-mono"
                      style={{
                        left: tick.x,
                        top: 2,
                        transform: 'translateX(-50%)',
                        fontSize: 9,
                        lineHeight: '12px',
                        color: RULER_INK,
                      }}
                    >
                      {tick.label}
                    </span>
                  ) : null,
                )}
                {project.markers.map((mk) => (
                  <span
                    key={mk.id}
                    title={`${mk.label} · ${formatTimecode(mk.time, project.fps)}`}
                    className="absolute pointer-events-none"
                    style={{
                      left: mk.time * pxPerSec,
                      bottom: 1,
                      width: 7,
                      height: 7,
                      marginLeft: -3.5,
                      backgroundColor: mk.color,
                      transform: 'rotate(45deg)',
                    }}
                  />
                ))}
              </div>

              {/* Track stack */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {project.layers.length === 0 ? (
                  <div
                    className="h-16 m-2 rounded-xl flex items-center justify-center text-[13px] font-medium"
                    style={{ backgroundColor: SURFACE, color: RULER_INK }}
                  >
                    Import media to start a sequence
                  </div>
                ) : (
                  project.layers.map((layer) => {
                    const isSelected = layer.id === selectedLayerId;
                    const left = layer.startTime * pxPerSec;
                    const width = Math.max(24, layer.duration * pxPerSec);
                    const allKfs = Object.values(layer.keyframes).flatMap((arr) => arr ?? []);
                    const isAudio = layer.type === 'audio';
                    // Narrow clips only have room for state dots, wide clips get toggles.
                    const showStateDots = width < 150;
                    const stateButtons = [
                      {
                        key: 'visible',
                        on: layer.visible,
                        icon: layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />,
                        label: `${layer.visible ? 'Hide' : 'Show'} ${layer.name}`,
                        run: () => onUpdateLayer(layer.id, { visible: !layer.visible }),
                      },
                      {
                        key: 'locked',
                        on: layer.locked,
                        icon: layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />,
                        label: `${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`,
                        run: () => onUpdateLayer(layer.id, { locked: !layer.locked }),
                      },
                      {
                        key: 'muted',
                        on: layer.muted,
                        icon: layer.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />,
                        label: `${layer.muted ? 'Unmute' : 'Mute'} ${layer.name}`,
                        run: () => onUpdateLayer(layer.id, { muted: !layer.muted }),
                      },
                    ];

                    return (
                      <div
                        key={layer.id}
                        style={{ height: TRACK_H, marginBottom: TRACK_GAP }}
                        className="relative"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          aria-label={`Select clip ${layer.name}`}
                          onPointerDown={(e) => {
                            onSelectLayer(layer.id);
                            beginDrag(e, layer, 'center');
                          }}
                          onPointerMove={onDragMove}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') onSelectLayer(layer.id);
                          }}
                          className="absolute top-0 flex items-center touch-none select-none"
                          style={{
                            left,
                            width,
                            height: TRACK_H,
                            borderRadius: TRACK_RADIUS,
                            overflow: 'hidden',
                            cursor: dragging === 'center' ? 'grabbing' : 'grab',
                            outline: isSelected ? `3px solid ${ACCENT}` : '1px solid rgba(255,255,255,0.2)',
                            outlineOffset: isSelected ? -3 : -1,
                            backgroundColor: isSelected ? 'rgba(255,42,109,0.1)' : 'transparent',
                          }}
                        >
                          {/* Track fill */}
                          <span
                            className="absolute inset-0"
                            style={{ backgroundColor: layer.colorTag, opacity: TRACK_ALPHA }}
                          />

                          {/* Audio wave */}
                          {isAudio && (
                            <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none">
                              {Array.from({ length: Math.max(0, Math.floor(width / 4) - 2) }, (_, i) => {
                                const x = HANDLE_W + 4 + i * 4;
                                const amp = (TRACK_H * 0.35) * (0.3 + 0.7 * Math.abs(Math.sin((x + 1) * 0.05)));
                                return (
                                  <line
                                    key={i}
                                    x1={x}
                                    y1={TRACK_H / 2 - amp}
                                    x2={x}
                                    y2={TRACK_H / 2 + amp}
                                    stroke={WAVE}
                                    strokeWidth={1.5}
                                    strokeLinecap="round"
                                  />
                                );
                              })}
                            </svg>
                          )}

                          {/* Icon + label */}
                          <span
                            className="relative flex items-center gap-2 min-w-0"
                            style={{
                              marginLeft: HANDLE_W + 8,
                              marginRight: HANDLE_W + 20,
                              maxWidth: `calc(100% - ${HANDLE_W * 2 + 28}px)`,
                              color: '#FFFFFF',
                              opacity: layer.visible ? 1 : 0.45,
                            }}
                          >
                            <span className="shrink-0 flex items-center">{LAYER_ICONS[layer.type]}</span>
                            <span className="text-[13px] font-semibold truncate drop-shadow-sm">{layer.name}</span>
                          </span>

                          {/* Keyframe diamonds (TrackTrimView: gold, near the bottom) */}
                          {allKfs.map((kf) => (
                            <button
                              key={kf.id}
                              type="button"
                              onClick={() => onSeek(kf.time)}
                              aria-label={`Jump to keyframe at ${kf.time}s`}
                              className="absolute bottom-1.5 w-1.5 h-1.5 cursor-pointer"
                              style={{
                                left: HANDLE_W + (kf.time / duration) * Math.max(0, width - HANDLE_W * 2),
                                marginLeft: -3,
                                backgroundColor: KEYFRAME_GOLD,
                                transform: 'rotate(45deg)',
                              }}
                            />
                          ))}

                          {/* Per-layer state: toggles when there is room, dots when the clip is narrow */}
                          {showStateDots ? (
                            <span className="absolute right-2.5 top-1.5 flex items-center gap-1">
                              {stateButtons.map((btn) => (
                                <span
                                  key={btn.key}
                                  title={btn.label}
                                  className="block w-1.5 h-1.5 rounded-full"
                                  style={{
                                    backgroundColor: btn.on ? '#FFFFFF' : 'rgba(255,255,255,0.28)',
                                  }}
                                />
                              ))}
                            </span>
                          ) : (
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                              {stateButtons.map((btn) => (
                                <button
                                  key={btn.key}
                                  type="button"
                                  aria-label={btn.label}
                                  aria-pressed={btn.on}
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={btn.run}
                                  className="p-1 rounded hover:bg-black/30 cursor-pointer"
                                  style={{ color: btn.on ? '#FFFFFF' : 'rgba(255,255,255,0.6)' }}
                                >
                                  {btn.icon}
                                </button>
                              ))}
                            </span>
                          )}

                          {/* Trim handles */}
                          <span
                            onPointerDown={(e) => beginDrag(e, layer, 'left')}
                            onPointerMove={onDragMove}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            className="absolute left-0 top-0 h-full touch-none"
                            style={{ width: HANDLE_W, backgroundColor: '#FFFFFF', cursor: 'ew-resize' }}
                            aria-label={`Trim start of ${layer.name}`}
                          >
                            <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 flex flex-col justify-center gap-1">
                              <span className="w-0.5 h-3 rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }} />
                              <span className="w-0.5 h-3 rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }} />
                            </span>
                          </span>
                          <span
                            onPointerDown={(e) => beginDrag(e, layer, 'right')}
                            onPointerMove={onDragMove}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            className="absolute right-0 top-0 h-full touch-none"
                            style={{ width: HANDLE_W, backgroundColor: '#FFFFFF', cursor: 'ew-resize' }}
                            aria-label={`Trim end of ${layer.name}`}
                          >
                            <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 flex flex-col justify-center gap-1">
                              <span className="w-0.5 h-3 rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }} />
                              <span className="w-0.5 h-3 rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }} />
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Playhead */}
              <div
                className="absolute top-0 bottom-0 pointer-events-none z-20"
                style={{ left: playheadX, width: 1.5, backgroundColor: ACCENT }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 14,
                    height: RULER_H,
                    borderRadius: 4,
                    backgroundColor: ACCENT,
                    boxShadow: '0 0 0 3px rgba(255,255,255,0.08)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

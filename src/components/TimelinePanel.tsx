import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Box,
  ChevronDown,
  ChevronRight,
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
import { generateTimelineTicks } from '../engine/canvasInteraction';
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
  text: <Type className="w-3.5 h-3.5" />,
  shape: <Square className="w-3.5 h-3.5" />,
  image: <Image className="w-3.5 h-3.5" />,
  video: <Film className="w-3.5 h-3.5" />,
  audio: <Music className="w-3.5 h-3.5" />,
  adjustment: <Sliders className="w-3.5 h-3.5" />,
  '3d': <Box className="w-3.5 h-3.5" />,
  camera: <Film className="w-3.5 h-3.5" />,
  light: <Sliders className="w-3.5 h-3.5" />,
};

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

  const trackAreaRef = useRef<HTMLDivElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);
  const rulerDragRef = useRef(false);
  const clipDragRef = useRef<{
    layerId: string;
    mode: 'move' | 'trimStart' | 'trimEnd';
    startClientX: number;
    origStart: number;
    origDuration: number;
  } | null>(null);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;

  const scrubFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const rawTime = pct * project.duration;
    const snapped = snapTime(
      rawTime,
      project.fps,
      project.markers.map((m) => m.time),
      snapEnabled,
    );
    onSeek(Math.min(project.duration, Math.max(0, snapped)));
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = clipDragRef.current;
    const el = trackAreaRef.current;
    if (!d || !el) return;
    const rect = el.getBoundingClientRect();
    const dt = ((e.clientX - d.startClientX) / Math.max(1, rect.width)) * project.duration;

    if (d.mode === 'move') {
      const nextStart = Math.round(Math.max(0, Math.min(600 - d.origDuration, d.origStart + dt)) * 100) / 100;
      const neededDuration = Math.min(600, Math.max(project.duration, Math.ceil((nextStart + d.origDuration) * 10) / 10));
      if (neededDuration > project.duration && onUpdateLayerAndDuration) {
        onUpdateLayerAndDuration(d.layerId, { startTime: nextStart }, neededDuration, false);
      } else {
        onUpdateLayer(d.layerId, { startTime: nextStart }, false);
      }
    } else if (d.mode === 'trimStart') {
      const maxStart = d.origStart + d.origDuration - 0.2;
      const nextStart = Math.round(Math.max(0, Math.min(maxStart, d.origStart + dt)) * 100) / 100;
      const nextDur = Math.round((d.origStart + d.origDuration - nextStart) * 100) / 100;
      onUpdateLayer(d.layerId, { startTime: nextStart, duration: nextDur }, false);
    } else {
      const nextDur = Math.round(Math.max(0.2, Math.min(600 - d.origStart, d.origDuration + dt)) * 100) / 100;
      const neededDuration = Math.min(600, Math.max(project.duration, Math.ceil((d.origStart + nextDur) * 10) / 10));
      if (neededDuration > project.duration && onUpdateLayerAndDuration) {
        onUpdateLayerAndDuration(d.layerId, { duration: nextDur }, neededDuration, false);
      } else {
        onUpdateLayer(d.layerId, { duration: nextDur }, false);
      }
    }
  };

  const playheadPct = Math.min(100, Math.max(0, (currentTime / Math.max(0.1, project.duration)) * 100));
  const ticks = generateTimelineTicks(project.duration);
  const captions = project.captions ?? [];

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

  const activeGraphKfs = selectedLayer?.keyframes[graphProp] ?? [];
  const activeKf =
    activeGraphKfs.find((k) => k.id === selectedKfId) ?? activeGraphKfs[0] ?? null;

  return (
    <section
      aria-label="Timeline"
      className="flex flex-col border-t h-64 md:h-72 shrink-0"
      style={{
        backgroundColor: 'var(--ms-panel)',
        borderColor: 'var(--ms-border)',
      }}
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
                    ['3d', '3D Stage Mesh'],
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
          <div className="flex items-center gap-1.5 text-xs border-l pl-2" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}>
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
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)', color: 'var(--ms-text)' }}
            />
            <span className="font-mono text-[11px]">s</span>
            <button
              type="button"
              onClick={() => onUpdateDuration?.(Math.min(600, project.duration + 5), true)}
              aria-label="Extend timeline by 5 seconds"
              className="px-2 py-0.5 rounded border text-[11px] font-mono cursor-pointer hover:opacity-90 whitespace-nowrap"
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

      {/* Body: Captions, Graph Editor, or Multi-Layer Timeline */}
      {captionsTabOpen ? (
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--ms-text-muted)' }}>
              Subtitles & Timed Captions (overlay rendered live in Composition Viewer)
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
                style={{ borderColor: 'var(--ms-accent)', color: 'var(--ms-accent)', backgroundColor: 'var(--ms-panel-alt)' }}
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
        <div
          className="flex-1 min-h-0 flex overflow-y-auto"
          onPointerMove={handleClipPointerMove}
          onPointerUp={() => {
            clipDragRef.current = null;
          }}
        >
          {/* Left Layer Headers */}
          <div
            className="w-36 sm:w-56 md:w-64 border-r shrink-0 flex flex-col"
            style={{ borderColor: 'var(--ms-border)' }}
          >
            <div
              className="h-7 px-2.5 sm:px-3 border-b flex items-center justify-between text-[11px] font-medium shrink-0"
              style={{
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text-muted)',
                backgroundColor: 'var(--ms-panel-alt)',
              }}
            >
              <span>Layers ({project.layers.length})</span>
              <span className="hidden sm:inline">V · L · M</span>
            </div>

            {project.layers.length === 0 ? (
              <div className="p-4 text-xs" style={{ color: 'var(--ms-text-dim)' }}>
                No layers in timeline.
              </div>
            ) : (
              project.layers.map((layer) => {
                const isSelected = layer.id === selectedLayerId;
                const kfCount = Object.values(layer.keyframes).reduce(
                  (sum, arr) => sum + (arr?.length ?? 0),
                  0,
                );
                return (
                  <div
                    key={layer.id}
                    className="border-b flex flex-col"
                    style={{
                      borderColor: 'var(--ms-border)',
                      backgroundColor: isSelected ? 'var(--ms-surface)' : 'transparent',
                    }}
                  >
                    <div className="h-10 px-1.5 sm:px-2 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectLayer(layer.id)}
                        className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className="w-1 h-5 rounded-sm shrink-0"
                          style={{ backgroundColor: layer.colorTag }}
                        />
                        <span className="hidden sm:inline shrink-0" style={{ color: 'var(--ms-text-muted)' }}>
                          {LAYER_ICONS[layer.type]}
                        </span>
                        <span className="text-[11px] sm:text-xs font-medium truncate">{layer.name}</span>
                        {kfCount > 0 && (
                          <span className="text-[10px] font-mono tabular-nums hidden sm:inline" style={{ color: 'var(--ms-accent)' }}>
                            ◆{kfCount}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                          aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                          className="p-1 rounded hover:bg-white/5 cursor-pointer"
                          style={{ color: layer.visible ? 'var(--ms-text-muted)' : 'var(--ms-text-dim)' }}
                        >
                          {layer.visible ? <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> : <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateLayer(layer.id, { locked: !layer.locked })}
                          aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                          className="p-1 rounded hover:bg-white/5 cursor-pointer hidden sm:inline-flex"
                          style={{ color: layer.locked ? 'var(--ms-accent)' : 'var(--ms-text-dim)' }}
                        >
                          {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateLayer(layer.id, { muted: !layer.muted })}
                          aria-label={`${layer.muted ? 'Unmute' : 'Mute'} ${layer.name}`}
                          className="p-1 rounded hover:bg-white/5 cursor-pointer hidden sm:inline-flex"
                          style={{ color: layer.muted ? '#f43f5e' : 'var(--ms-text-dim)' }}
                        >
                          {layer.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateLayer(layer.id, { expanded: !layer.expanded })}
                          aria-label={`Toggle keyframes for ${layer.name}`}
                          className="p-1 rounded hover:bg-white/5 cursor-pointer"
                          style={{ color: 'var(--ms-text-dim)' }}
                        >
                          {layer.expanded ? (
                            <ChevronDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          ) : (
                            <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {layer.expanded && (
                      <div
                        className="px-2 sm:px-3 py-1 text-[10px] flex flex-wrap items-center justify-between gap-1 border-t"
                        style={{
                          borderColor: 'var(--ms-border)',
                          backgroundColor: 'var(--ms-panel-alt)',
                          color: 'var(--ms-text-muted)',
                        }}
                      >
                        <span className="hidden sm:inline">Keyframes</span>
                        <div className="flex items-center gap-1">
                          {(['x', 'y', 'scale', 'opacity'] as KeyframeProperty[]).map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => onToggleKeyframeAtPlayhead(layer.id, p)}
                              aria-label={`Keyframe ${p} for ${layer.name}`}
                              className="px-1.5 py-0.5 rounded border text-[10px] uppercase cursor-pointer"
                              style={{
                                borderColor: 'var(--ms-border)',
                                color: (layer.keyframes[p]?.length ?? 0) > 0 ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                              }}
                            >
                              {p === 'scale' ? 'scl' : p === 'opacity' ? 'opa' : p}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Track Ruler & Clips */}
          <div className="flex-1 min-w-0 overflow-x-auto">
            <div
              ref={trackAreaRef}
              className="relative min-h-full"
              style={{ width: `${Math.round(zoom * 100)}%`, minWidth: '100%' }}
            >
              {/* Scrubbable Time Ruler */}
              <div
                onPointerDown={(e) => {
                  rulerDragRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scrubFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (rulerDragRef.current) {
                    scrubFromClientX(e.clientX);
                  }
                }}
                onPointerUp={(e) => {
                  rulerDragRef.current = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                className="h-7 border-b relative select-none cursor-ew-resize"
                style={{
                  borderColor: 'var(--ms-border)',
                  backgroundColor: 'var(--ms-panel-alt)',
                }}
              >
                {ticks.map((sec) => {
                  const leftPct = (sec / Math.max(0.1, project.duration)) * 100;
                  if (leftPct > 100.1) return null;
                  const isLast = leftPct > 96;
                  return (
                    <div
                      key={sec}
                      className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                      style={{
                        left: `${Math.min(100, leftPct)}%`,
                        transform: isLast ? 'translateX(-100%)' : undefined,
                      }}
                    >
                      <span className="text-[10px] font-mono tabular-nums pl-1 pr-1" style={{ color: 'var(--ms-text-dim)' }}>
                        {sec}s
                      </span>
                      <span className="w-px h-2 bg-white/20" />
                    </div>
                  );
                })}

                {project.markers.map((mk) => {
                  const leftPct = (mk.time / Math.max(0.1, project.duration)) * 100;
                  return (
                    <div
                      key={mk.id}
                      title={mk.label}
                      className="absolute top-0.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 pointer-events-none"
                      style={{ left: `${leftPct}%`, backgroundColor: mk.color }}
                    />
                  );
                })}
              </div>

              {/* Layer Clip Bars (draggable move & right edge trim) */}
              {project.layers.map((layer) => {
                const startPct = (layer.startTime / Math.max(0.1, project.duration)) * 100;
                const widthPct = Math.max(
                  4,
                  (layer.duration / Math.max(0.1, project.duration)) * 100,
                );
                const isSelected = layer.id === selectedLayerId;
                const allKfs = Object.values(layer.keyframes).flatMap((arr) => arr ?? []);

                return (
                  <div
                    key={layer.id}
                    className="border-b relative"
                    style={{ borderColor: 'var(--ms-border)' }}
                  >
                    <div className="h-10 relative flex items-center">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectLayer(layer.id)}
                        onPointerDown={(e) => {
                          onSelectLayer(layer.id);
                          clipDragRef.current = {
                            layerId: layer.id,
                            mode: 'move',
                            startClientX: e.clientX,
                            origStart: layer.startTime,
                            origDuration: layer.duration,
                          };
                        }}
                        aria-label={`Select clip ${layer.name}`}
                        className="absolute h-7 rounded-md border px-2.5 flex items-center justify-between overflow-hidden cursor-grab active:cursor-grabbing select-none"
                        style={{
                          left: `${startPct}%`,
                          width: `${Math.min(100 - startPct, widthPct)}%`,
                          backgroundColor: isSelected
                            ? 'rgba(167, 139, 250, 0.24)'
                            : 'var(--ms-surface)',
                          borderColor: isSelected ? 'var(--ms-accent)' : layer.colorTag,
                        }}
                      >
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelectLayer(layer.id);
                            clipDragRef.current = {
                              layerId: layer.id,
                              mode: 'trimStart',
                              startClientX: e.clientX,
                              origStart: layer.startTime,
                              origDuration: layer.duration,
                            };
                          }}
                          title="Drag to trim start time"
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/25"
                        />
                        <span className="text-[11px] font-medium truncate">
                          {layer.name}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums ml-2 mr-1.5 shrink-0" style={{ color: 'var(--ms-text-muted)' }}>
                          {layer.duration.toFixed(1)}s
                        </span>
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelectLayer(layer.id);
                            clipDragRef.current = {
                              layerId: layer.id,
                              mode: 'trimEnd',
                              startClientX: e.clientX,
                              origStart: layer.startTime,
                              origDuration: layer.duration,
                            };
                          }}
                          title="Drag right past end to extend clip & timeline"
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/25"
                        />
                      </div>

                      {allKfs.map((kf) => {
                        const kfPct = (kf.time / Math.max(0.1, project.duration)) * 100;
                        return (
                          <button
                            key={kf.id}
                            type="button"
                            onClick={() => onSeek(kf.time)}
                            aria-label={`Jump to keyframe at ${kf.time}s`}
                            className="absolute w-2.5 h-2.5 rotate-45 -translate-x-1/2 border cursor-pointer z-10"
                            style={{
                              left: `${kfPct}%`,
                              backgroundColor: '#f59e0b',
                              borderColor: '#121214',
                            }}
                          />
                        );
                      })}
                    </div>

                    {layer.expanded && (
                      <div
                        className="h-7 border-t relative"
                        style={{
                          borderColor: 'var(--ms-border)',
                          backgroundColor: 'var(--ms-panel-alt)',
                        }}
                      >
                        {allKfs.map((kf) => {
                          const kfPct = (kf.time / Math.max(0.1, project.duration)) * 100;
                          return (
                            <span
                              key={`sub_${kf.id}`}
                              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45"
                              style={{ left: `${kfPct}%`, backgroundColor: 'var(--ms-accent)' }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Playhead Needle */}
              <div
                className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none z-20"
                style={{ left: `${playheadPct}%` }}
              >
                <div className="w-2.5 h-3 bg-rose-500 -translate-x-1/2 rounded-b-sm" />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

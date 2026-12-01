import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Box,
  ChevronDown,
  ChevronRight,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Image,
  Lock,
  Magnet,
  Music,
  Plus,
  Scissors,
  Sliders,
  Square,
  Type,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  InterpolationType,
  KeyframeProperty,
  LayerType,
  MotionProject,
  StudioLayer,
} from '../engine/types';
import { formatTimecode, snapTime } from '../engine/interpolator';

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
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onToggleKeyframeAtPlayhead: (layerId: string, prop: KeyframeProperty) => void;
  onUpdateKeyframeInterpolation: (
    layerId: string,
    prop: KeyframeProperty,
    kfId: string,
    mode: InterpolationType,
  ) => void;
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
  onToggleKeyframeAtPlayhead,
  onUpdateKeyframeInterpolation,
}) => {
  const [zoom, setZoom] = useState(1);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [graphProp, setGraphProp] = useState<KeyframeProperty>('y');
  const trackAreaRef = useRef<HTMLDivElement>(null);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;

  const scrubFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const rawTime = pct * project.duration;
    const snapped = snapTime(
      rawTime,
      project.fps,
      project.markers.map((m) => m.time),
      snapEnabled,
    );
    onSeek(Math.min(project.duration, Math.max(0, snapped)));
  };

  const playheadPct = Math.min(100, Math.max(0, (currentTime / Math.max(0.1, project.duration)) * 100));

  const ticks = Array.from({ length: Math.min(20, Math.ceil(project.duration) + 1) }, (_, i) => i);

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
              onClick={() => onToggleGraphEditor(false)}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: !showGraphEditor ? 'var(--ms-surface)' : 'transparent',
                color: !showGraphEditor ? 'var(--ms-text)' : 'var(--ms-text-muted)',
              }}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => onToggleGraphEditor(true)}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: showGraphEditor ? 'var(--ms-surface)' : 'transparent',
                color: showGraphEditor ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              }}
            >
              Graph Editor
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
                    ['3d', '3D Plane Layer'],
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

      {/* Body: Either Multi-Layer Timeline or Keyframe Graph Editor */}
      {showGraphEditor ? (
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
                    onClick={() => setGraphProp(prop)}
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
            {selectedLayer && (selectedLayer.keyframes[graphProp]?.length ?? 0) >= 2 ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--ms-text-muted)' }}>
                    Value Curve · {graphProp.toUpperCase()} ({selectedLayer.keyframes[graphProp]?.length} keyframes)
                  </span>
                  <div className="flex items-center gap-1">
                    {(['linear', 'easeIn', 'easeOut', 'bezier', 'hold'] as InterpolationType[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          const kfs = selectedLayer.keyframes[graphProp] ?? [];
                          if (kfs[0]) {
                            onUpdateKeyframeInterpolation(selectedLayer.id, graphProp, kfs[0].id, mode);
                          }
                        }}
                        className="px-2 py-0.5 rounded border text-[11px] cursor-pointer"
                        style={{
                          borderColor:
                            selectedLayer.keyframes[graphProp]?.[0]?.interpolation === mode
                              ? 'var(--ms-accent)'
                              : 'var(--ms-border)',
                          color:
                            selectedLayer.keyframes[graphProp]?.[0]?.interpolation === mode
                              ? 'var(--ms-accent)'
                              : 'var(--ms-text-muted)',
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
                <svg
                  viewBox="0 0 600 140"
                  className="w-full flex-1 rounded border"
                  style={{ backgroundColor: 'var(--ms-bg)', borderColor: 'var(--ms-border)' }}
                >
                  {/* Grid lines */}
                  <line x1="0" y1="35" x2="600" y2="35" stroke="rgba(255,255,255,0.06)" />
                  <line x1="0" y1="70" x2="600" y2="70" stroke="rgba(255,255,255,0.08)" />
                  <line x1="0" y1="105" x2="600" y2="105" stroke="rgba(255,255,255,0.06)" />
                  {(() => {
                    const kfs = [...(selectedLayer.keyframes[graphProp] ?? [])].sort((a, b) => a.time - b.time);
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
                        {pts.map((p) => (
                          <g key={p.k.id}>
                            <circle cx={p.x} cy={p.y} r="5" fill="#ffffff" stroke="#a78bfa" strokeWidth="2" />
                            <text x={p.x + 8} y={p.y - 6} fill="#9898aa" fontSize="10" fontFamily="JetBrains Mono">
                              {p.k.value}
                            </text>
                          </g>
                        ))}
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
        <div className="flex-1 min-h-0 flex overflow-y-auto">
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
              <span className="hidden sm:inline">V · L · S · M</span>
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
                onPointerDown={(e) => scrubFromClientX(e.clientX)}
                className="h-7 border-b relative select-none cursor-ew-resize"
                style={{
                  borderColor: 'var(--ms-border)',
                  backgroundColor: 'var(--ms-panel-alt)',
                }}
              >
                {ticks.map((sec) => {
                  const leftPct = (sec / Math.max(0.1, project.duration)) * 100;
                  if (leftPct > 100) return null;
                  return (
                    <div
                      key={sec}
                      className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                      style={{ left: `${leftPct}%` }}
                    >
                      <span className="text-[10px] font-mono tabular-nums pl-1" style={{ color: 'var(--ms-text-dim)' }}>
                        {sec}s
                      </span>
                      <span className="w-px h-2 bg-white/20" />
                    </div>
                  );
                })}

                {/* Markers */}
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

              {/* Layer Clip Bars */}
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
                      <button
                        type="button"
                        onClick={() => onSelectLayer(layer.id)}
                        aria-label={`Select clip ${layer.name}`}
                        className="absolute h-7 rounded-md border px-2 flex items-center justify-between overflow-hidden cursor-pointer transition-colors"
                        style={{
                          left: `${startPct}%`,
                          width: `${Math.min(100 - startPct, widthPct)}%`,
                          backgroundColor: isSelected
                            ? 'rgba(167, 139, 250, 0.24)'
                            : 'var(--ms-surface)',
                          borderColor: isSelected ? 'var(--ms-accent)' : layer.colorTag,
                        }}
                      >
                        <span className="text-[11px] font-medium truncate">
                          {layer.name}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums ml-2 shrink-0" style={{ color: 'var(--ms-text-muted)' }}>
                          {layer.duration.toFixed(1)}s
                        </span>
                      </button>

                      {/* Keyframe diamonds overlaid on track */}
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Film,
  Image as ImageIcon,
  Music,
  Copy,
  Crosshair,
  Diamond,
  Eye,
  EyeOff,
  FunctionSquare,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppliedEffect,
  KeyframeProperty,
  LayerTransform,
  MediaAsset,
  MotionProject,
  StudioLayer,
  StudioSettings,
} from '../engine/types';
import { EFFECTS_CATALOG, instantiateEffect } from '../engine/effectsCatalog';
import { evaluateLayerTransform } from '../engine/interpolator';
import { evaluateExpression } from '../engine/expressions';
import { filterMediaAssets, formatMediaFileSize, type MediaKindFilter } from '../engine/mediaLibrary';

interface InspectorPanelProps {
  project: MotionProject;
  settings: StudioSettings;
  currentTime: number;
  selectedLayer: StudioLayer | null;
  activeTab: 'inspector' | 'effects' | 'media';
  onTabChange: (tab: 'inspector' | 'effects' | 'media') => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onUpdateTransform: (id: string, prop: keyof LayerTransform, value: number) => void;
  onUpdateLayerTransform?: (id: string, patch: Partial<LayerTransform>) => void;
  onToggleKeyframe: (id: string, prop: KeyframeProperty) => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onReorderLayer?: (id: string, dir: 'up' | 'down') => void;
  onAddEffect: (layerId: string, effect: AppliedEffect) => void;
  onUpdateEffectParam: (layerId: string, effectId: string, key: string, value: number) => void;
  onToggleEffect: (layerId: string, effectId: string) => void;
  onRemoveEffect: (layerId: string, effectId: string) => void;
  onImportMedia: (files: FileList) => void;
  onAddMediaToTimeline: (assets: MediaAsset[]) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  settings,
  currentTime,
  selectedLayer,
  activeTab,
  onTabChange,
  onUpdateLayer,
  onUpdateTransform,
  onUpdateLayerTransform,
  onToggleKeyframe,
  onDuplicateLayer,
  onDeleteLayer,
  onReorderLayer,
  onAddEffect,
  onUpdateEffectParam,
  onToggleEffect,
  onRemoveEffect,
  onImportMedia,
  onAddMediaToTimeline,
}) => {
  const [fxQuery, setFxQuery] = useState('');
  const [fxCategory, setFxCategory] = useState<string>('All');
  const [openExprProp, setOpenExprProp] = useState<KeyframeProperty | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const [mediaQuery, setMediaQuery] = useState('');
  const [mediaKind, setMediaKind] = useState<MediaKindFilter>('all');
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);

  useEffect(() => {
    setMediaQuery('');
    setMediaKind('all');
    setSelectedMediaIds([]);
  }, [project.id]);

  const filteredMedia = useMemo(
    () => filterMediaAssets(project.media, mediaQuery, mediaKind),
    [project.media, mediaQuery, mediaKind],
  );
  const selectedMedia = project.media.filter((asset) => selectedMediaIds.includes(asset.id));
  const allVisibleMediaSelected =
    filteredMedia.length > 0 && filteredMedia.every((asset) => selectedMediaIds.includes(asset.id));

  const toggleMediaSelection = (id: string) => {
    setSelectedMediaIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  const toggleVisibleMediaSelection = () => {
    const visibleIds = new Set(filteredMedia.map((asset) => asset.id));
    setSelectedMediaIds((current) =>
      allVisibleMediaSelected
        ? current.filter((id) => !visibleIds.has(id))
        : [...new Set([...current, ...visibleIds])],
    );
  };

  const addSelectedMedia = () => {
    if (selectedMedia.length === 0) return;
    onAddMediaToTimeline(selectedMedia);
    setSelectedMediaIds([]);
  };

  const evaluated = selectedLayer
    ? evaluateLayerTransform(selectedLayer, currentTime, project)
    : null;

  const filteredCatalog = EFFECTS_CATALOG.filter((fx) => {
    const matchesSearch =
      !fxQuery.trim() ||
      fx.name.toLowerCase().includes(fxQuery.toLowerCase()) ||
      fx.category.toLowerCase().includes(fxQuery.toLowerCase());
    const matchesCat = fxCategory === 'All' || fx.category === fxCategory;
    return matchesSearch && matchesCat;
  });

  const renderKeyframeButton = (prop: KeyframeProperty) => {
    if (!selectedLayer) return null;
    const hasKfAtTime = (selectedLayer.keyframes[prop] ?? []).some(
      (k) => Math.abs(k.time - currentTime) < 0.06,
    );
    const hasAnyKf = (selectedLayer.keyframes[prop]?.length ?? 0) > 0;
    return (
      <button
        type="button"
        onClick={() => onToggleKeyframe(selectedLayer.id, prop)}
        aria-label={`Toggle keyframe for ${prop}`}
        className="ms-icon-btn p-1 rounded-[2px] hover:bg-white/5 cursor-pointer shrink-0"
        style={{
          color: hasKfAtTime
            ? '#f59e0b'
            : hasAnyKf
              ? 'var(--ms-accent)'
              : 'var(--ms-text-dim)',
        }}
      >
        <Diamond className="w-3.5 h-3.5" />
      </button>
    );
  };

  return (
    <aside
      aria-label="Inspector and Effects Dock"
      className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l flex flex-col min-h-0 shrink-0"
      style={{
        backgroundColor: 'var(--ms-panel)',
        borderColor: 'var(--ms-border)',
      }}
    >
      {/* Dock Tabs */}
      <div
        className="flex items-stretch border-b px-1 h-8 gap-0 shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel-alt)',
          borderColor: 'var(--ms-border)',
        }}
      >
        {(
          [
            ['inspector', 'Inspector'],
            ['effects', 'Effects'],
            ['media', 'Media'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            className={`ms-tab flex-1 ${activeTab === id ? 'is-active' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="ms-inspector-content flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-3">
        {activeTab === 'inspector' && (
          <>
            {!selectedLayer || !evaluated ? (
              <div className="py-12 text-center text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                Select a layer in the Composition or Timeline to edit transform, parenting, expressions, blending, and masks.
              </div>
            ) : (
              <>
                {/* Layer Header */}
                <div className="ms-layer-header flex items-center justify-between gap-1.5 pb-3 border-b" style={{ borderColor: 'var(--ms-border)' }}>
                  <input
                    aria-label="Layer name"
                    value={selectedLayer.name}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { name: e.target.value })}
                    className="min-w-0 flex-1 px-1.5 py-1 rounded-[2px] border text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  />
                  {onReorderLayer && (
                    <>
                      <button
                        type="button"
                        onClick={() => onReorderLayer(selectedLayer.id, 'up')}
                        aria-label="Move layer forward"
                        className="ms-icon-btn p-1 rounded-[2px] border cursor-pointer hover:bg-white/5"
                        style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onReorderLayer(selectedLayer.id, 'down')}
                        aria-label="Move layer backward"
                        className="ms-icon-btn p-1 rounded-[2px] border cursor-pointer hover:bg-white/5"
                        style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onDuplicateLayer(selectedLayer.id)}
                    aria-label="Duplicate layer"
                    className="ms-icon-btn p-2 rounded-[2px] border cursor-pointer"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteLayer(selectedLayer.id)}
                    aria-label="Delete layer"
                    className="ms-icon-btn p-2 rounded-[2px] border text-rose-400 cursor-pointer"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Transform + Expressions Section */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                      Transform & Expressions
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (onUpdateLayerTransform) {
                            onUpdateLayerTransform(selectedLayer.id, { x: 0, y: 0 });
                          } else {
                            onUpdateTransform(selectedLayer.id, 'x', 0);
                            onUpdateTransform(selectedLayer.id, 'y', 0);
                          }
                        }}
                        aria-label="Center position"
                        className="ms-mini-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border text-[10px] cursor-pointer hover:bg-white/5"
                        style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                      >
                        <Crosshair className="w-2.5 h-2.5" />
                        <span>Center</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onUpdateLayerTransform) {
                            onUpdateLayerTransform(selectedLayer.id, {
                              x: 0,
                              y: 0,
                              scale: 100,
                              rotation: 0,
                              opacity: 100,
                            });
                          } else {
                            onUpdateLayer(selectedLayer.id, {
                              transform: {
                                ...selectedLayer.transform,
                                x: 0,
                                y: 0,
                                scale: 100,
                                rotation: 0,
                                opacity: 100,
                              },
                            });
                          }
                        }}
                        aria-label="Reset transform"
                        className="ms-mini-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border text-[10px] cursor-pointer hover:bg-white/5"
                        style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>

                  {(
                    [
                      ['x', 'Position X', -960, 960, 1, 'px'],
                      ['y', 'Position Y', -540, 540, 1, 'px'],
                      ['scale', 'Scale', 10, 300, 1, '%'],
                      ['rotation', 'Rotation', -180, 180, 1, '°'],
                      ['opacity', 'Opacity', 0, 100, 1, '%'],
                    ] as const
                  ).map(([prop, label, min, max, step, unit]) => {
                    const val = Math.round(evaluated[prop] * 10) / 10;
                    const exprStr = selectedLayer.expressions?.[prop] ?? '';
                    const exprActive = exprStr.trim().length > 0;
                    const exprCheck = exprActive
                      ? evaluateExpression(exprStr, {
                          time: currentTime,
                          value: val,
                          duration: project.duration,
                          fps: project.fps,
                          frame: Math.round(currentTime * project.fps),
                          index: 0,
                        })
                      : null;

                    return (
                      <div key={prop} className="flex flex-col">
                        <div className="ms-transform-row flex items-center gap-1 h-6">
                          {renderKeyframeButton(prop)}
                          <button
                            type="button"
                            onClick={() => setOpenExprProp(openExprProp === prop ? null : prop)}
                            aria-label={`Edit expression for ${prop}`}
                            className="ms-icon-btn p-1 rounded-[2px] hover:bg-white/5 cursor-pointer"
                            style={{ color: exprActive ? '#38bdf8' : 'var(--ms-text-dim)' }}
                          >
                            <FunctionSquare className="w-3 h-3" />
                          </button>
                          <span className="w-[68px] shrink-0 text-[11px] truncate">{label}</span>
                          <input
                            type="range"
                            aria-label={label}
                            min={min}
                            max={max}
                            step={step}
                            value={Math.min(max, Math.max(min, val))}
                            onChange={(e) => onUpdateTransform(selectedLayer.id, prop, Number(e.target.value))}
                            className="flex-1 min-w-0 accent-violet-500 cursor-pointer"
                          />
                          <span
                            className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums"
                            style={{ color: 'var(--ms-text)' }}
                          >
                            {val}{unit}
                          </span>
                        </div>
                        {(openExprProp === prop || exprActive) && (
                          <div className="flex flex-col gap-0.5 mt-0.5">
                            <input
                              type="text"
                              placeholder="Expression e.g. sin(time * 3) * 40"
                              aria-label={`${label} expression`}
                              value={exprStr}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  expressions: {
                                    ...(selectedLayer.expressions ?? {}),
                                    [prop]: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2 py-1 rounded-[2px] border font-mono text-[11px] outline-none"
                              style={{
                                backgroundColor: 'var(--ms-bg)',
                                borderColor: exprCheck && !exprCheck.ok ? '#f43f5e' : 'var(--ms-border)',
                              }}
                            />
                            {exprCheck && !exprCheck.ok && (
                              <span className="text-[10px] text-rose-400">{exprCheck.error}</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Text Content Properties */}
                {selectedLayer.type === 'text' && (
                  <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                    <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                      Typography
                    </div>
                    <input
                      aria-label="Text content"
                      value={selectedLayer.text ?? ''}
                      onChange={(e) => onUpdateLayer(selectedLayer.id, { text: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-[2px] border text-[12px]"
                      style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Font Size
                        </label>
                        <input
                          type="number"
                          aria-label="Font size"
                          min={12}
                          max={240}
                          value={selectedLayer.fontSize ?? 64}
                          onChange={(e) => onUpdateLayer(selectedLayer.id, { fontSize: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded-[2px] border text-[11px] font-mono"
                          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                        />
                      </div>
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Fill Color
                        </label>
                        <input
                          type="color"
                          aria-label="Text fill color"
                          value={selectedLayer.fillColor ?? '#ffffff'}
                          onChange={(e) => onUpdateLayer(selectedLayer.id, { fillColor: e.target.value })}
                          className="w-full h-7 rounded-[2px] border cursor-pointer bg-transparent"
                          style={{ borderColor: 'var(--ms-border)' }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Shape Geometry + Trim Paths */}
                {(selectedLayer.type === 'shape' || selectedLayer.type === '3d') && (
                  <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                    <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                      Geometry & Trim Paths
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Shape
                        </label>
                        <select
                          aria-label="Shape kind"
                          value={selectedLayer.shapeKind ?? 'rounded'}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, {
                              shapeKind: e.target.value as StudioLayer['shapeKind'],
                            })
                          }
                          className="w-full px-2 py-1 rounded-[2px] border text-[11px]"
                          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                        >
                          <option value="rounded">Rounded Rect</option>
                          <option value="rect">Rectangle</option>
                          <option value="circle">Ellipse</option>
                          <option value="ring">Ring</option>
                          <option value="polygon">Hex Polygon</option>
                        </select>
                      </div>
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Fill Color
                        </label>
                        <input
                          type="color"
                          aria-label="Shape fill color"
                          value={
                            selectedLayer.fillColor && selectedLayer.fillColor !== 'transparent'
                              ? selectedLayer.fillColor
                              : '#6d28d9'
                          }
                          onChange={(e) => onUpdateLayer(selectedLayer.id, { fillColor: e.target.value })}
                          className="w-full h-7 rounded-[2px] border cursor-pointer bg-transparent"
                          style={{ borderColor: 'var(--ms-border)' }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span style={{ color: 'var(--ms-text-muted)' }}>
                          Trim Start {selectedLayer.trimStartPct ?? 0}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={95}
                          value={selectedLayer.trimStartPct ?? 0}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { trimStartPct: Number(e.target.value) })
                          }
                          className="accent-violet-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span style={{ color: 'var(--ms-text-muted)' }}>
                          Trim End {selectedLayer.trimEndPct ?? 100}%
                        </span>
                        <input
                          type="range"
                          min={5}
                          max={100}
                          value={selectedLayer.trimEndPct ?? 100}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { trimEndPct: Number(e.target.value) })
                          }
                          className="accent-violet-500"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* Border & Shadow (Alight Motion style) */}
                {selectedLayer.type !== 'audio' && (
                  <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                    <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                      Border & Shadow
                    </div>
                    <div className="grid grid-cols-2 gap-2 items-center">
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span style={{ color: 'var(--ms-text-muted)' }}>
                          Stroke Width ({selectedLayer.strokeWidth ?? 0}px)
                        </span>
                        <input
                          type="range"
                          aria-label="Border stroke width"
                          min={0}
                          max={24}
                          step={1}
                          value={selectedLayer.strokeWidth ?? 0}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { strokeWidth: Number(e.target.value) })
                          }
                          className="accent-violet-500 cursor-pointer"
                        />
                      </label>
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Stroke Color
                        </label>
                        <input
                          type="color"
                          aria-label="Border stroke color"
                          value={selectedLayer.strokeColor ?? '#a78bfa'}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { strokeColor: e.target.value })
                          }
                          className="w-full h-7 rounded-[2px] border cursor-pointer bg-transparent"
                          style={{ borderColor: 'var(--ms-border)' }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 items-center">
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span style={{ color: 'var(--ms-text-muted)' }}>
                          Shadow Blur ({selectedLayer.shadowBlur ?? 0}px)
                        </span>
                        <input
                          type="range"
                          aria-label="Shadow blur"
                          min={0}
                          max={48}
                          step={1}
                          value={selectedLayer.shadowBlur ?? 0}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { shadowBlur: Number(e.target.value) })
                          }
                          className="accent-violet-500 cursor-pointer"
                        />
                      </label>
                      <div>
                        <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                          Shadow Color
                        </label>
                        <input
                          type="color"
                          aria-label="Shadow color"
                          value={
                            selectedLayer.shadowColor?.startsWith('#')
                              ? selectedLayer.shadowColor
                              : '#000000'
                          }
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { shadowColor: e.target.value })
                          }
                          className="w-full h-7 rounded-[2px] border cursor-pointer bg-transparent"
                          style={{ borderColor: 'var(--ms-border)' }}
                        />
                      </div>
                    </div>
                    <label className="flex flex-col gap-1 text-[11px]">
                      <span style={{ color: 'var(--ms-text-muted)' }}>
                        Shadow Y Offset ({selectedLayer.shadowOffsetY ?? 8}px)
                      </span>
                      <input
                        type="range"
                        aria-label="Shadow Y offset"
                        min={-32}
                        max={32}
                        step={1}
                        value={selectedLayer.shadowOffsetY ?? 8}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, { shadowOffsetY: Number(e.target.value) })
                        }
                        className="accent-violet-500 cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                {/* Parenting, Speed, Blending & Transitions */}
                <div className="flex flex-col gap-2.5 pt-3 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                  <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                    Hierarchy, Timing & Transitions
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                        Parent Layer
                      </label>
                      <select
                        aria-label="Parent layer"
                        value={selectedLayer.parentId ?? ''}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, {
                            parentId: e.target.value || null,
                          })
                        }
                        className="w-full px-2 py-1 rounded-[2px] border text-[11px]"
                        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                      >
                        <option value="">None</option>
                        {project.layers
                          .filter((l) => l.id !== selectedLayer.id)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                        Speed ({(selectedLayer.speed ?? 1).toFixed(2)}x)
                      </label>
                      <input
                        type="number"
                        aria-label="Layer speed"
                        min={0.25}
                        max={4}
                        step={0.25}
                        value={selectedLayer.speed ?? 1}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, {
                            speed: Math.max(0.1, Number(e.target.value)),
                          })
                        }
                        className="w-full px-2 py-1 rounded-[2px] border text-[11px] font-mono"
                        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                      />
                    </div>
                    <div>
                      <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                        Blend Mode
                      </label>
                      <select
                        aria-label="Blend mode"
                        value={selectedLayer.blendMode}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, {
                            blendMode: e.target.value as StudioLayer['blendMode'],
                          })
                        }
                        className="w-full px-2 py-1 rounded-[2px] border text-[11px]"
                        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                      >
                        <option value="normal">Normal</option>
                        <option value="screen">Screen</option>
                        <option value="multiply">Multiply</option>
                        <option value="overlay">Overlay</option>
                        <option value="add">Add</option>
                      </select>
                    </div>
                    <div>
                      <label className="ms-label block mb-0.5" style={{ color: 'var(--ms-text-muted)' }}>
                        Transition In
                      </label>
                      <select
                        aria-label="Transition in"
                        value={selectedLayer.transitionIn ?? 'none'}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, {
                            transitionIn: e.target.value as StudioLayer['transitionIn'],
                          })
                        }
                        className="w-full px-2 py-1 rounded-[2px] border text-[11px]"
                        style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                      >
                        <option value="none">None</option>
                        <option value="fade">Fade In</option>
                        <option value="wipe">Linear Wipe</option>
                        <option value="slide">Slide In</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Masks & Roto */}
                <div className="flex flex-col gap-2 pt-3 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                  <div className="flex items-center justify-between">
                    <span className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                      Masks & Roto ({selectedLayer.masks.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateLayer(selectedLayer.id, {
                          masks: [
                            ...selectedLayer.masks,
                            {
                              id: `msk_${Date.now()}`,
                              name: `Mask ${selectedLayer.masks.length + 1}`,
                              shape: 'ellipse',
                              feather: 0,
                              inverted: false,
                              enabled: true,
                              widthPct: 80,
                              heightPct: 80,
                            },
                          ],
                        })
                      }
                      className="ms-mini-btn inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer"
                      style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Mask</span>
                    </button>
                  </div>
                  {selectedLayer.masks.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-[3px] border flex flex-col gap-2 text-[11px]"
                      style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {m.name} {m.shape === 'bezier' ? `(${m.points?.length ?? 0} pts)` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateLayer(selectedLayer.id, {
                              masks: selectedLayer.masks.filter((x) => x.id !== m.id),
                            })
                          }
                          className="text-rose-400 text-[11px] cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={m.shape}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, {
                              masks: selectedLayer.masks.map((x) =>
                                x.id === m.id
                                  ? { ...x, shape: e.target.value as 'rect' | 'ellipse' | 'bezier' }
                                  : x,
                              ),
                            })
                          }
                          className="px-2 py-1 rounded-[2px] border text-[11px]"
                          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                        >
                          <option value="ellipse">Ellipse</option>
                          <option value="rect">Rectangle</option>
                          <option value="bezier">Bezier Spline</option>
                        </select>
                        <input
                          type="range"
                          min={20}
                          max={120}
                          value={m.widthPct}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, {
                              masks: selectedLayer.masks.map((x) =>
                                x.id === m.id ? { ...x, widthPct: Number(e.target.value) } : x,
                              ),
                            })
                          }
                          className="accent-violet-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {activeTab === 'effects' && (
          <>
            <div className="flex flex-col gap-2.5">
              <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                {selectedLayer ? `Active Effects · ${selectedLayer.name}` : 'Select a layer to add effects'}
              </div>

              {selectedLayer && selectedLayer.effects.length === 0 && (
                <p className="text-[11px] py-2" style={{ color: 'var(--ms-text-dim)' }}>
                  No effects applied to this layer yet.
                </p>
              )}

              {selectedLayer?.effects.map((fx) => {
                const def = EFFECTS_CATALOG.find((d) => d.id === fx.definitionId);
                return (
                  <div
                    key={fx.id}
                    className="p-3 rounded-[3px] border flex flex-col gap-2.5"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold">{fx.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleEffect(selectedLayer.id, fx.id)}
                          aria-label={`Toggle ${fx.name}`}
                          className="ms-icon-btn p-1 rounded-[2px] cursor-pointer"
                        >
                          {fx.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveEffect(selectedLayer.id, fx.id)}
                          aria-label={`Remove ${fx.name}`}
                          className="ms-icon-btn p-1 rounded-[2px] text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {def?.params.map((p) => (
                      <div key={p.key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--ms-text-muted)' }}>{p.label}</span>
                          <span className="font-mono tabular-nums">
                            {fx.params[p.key] ?? p.defaultValue}
                            {p.unit ?? ''}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={p.min}
                          max={p.max}
                          step={p.step}
                          value={fx.params[p.key] ?? p.defaultValue}
                          onChange={(e) =>
                            onUpdateEffectParam(selectedLayer.id, fx.id, p.key, Number(e.target.value))
                          }
                          className="accent-violet-500 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-2.5 pt-3 border-t" style={{ borderColor: 'var(--ms-border)' }}>
              <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
                Effects Catalog ({EFFECTS_CATALOG.length})
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--ms-text-dim)' }} />
                <input
                  type="text"
                  placeholder="Search effects..."
                  aria-label="Search effects"
                  value={fxQuery}
                  onChange={(e) => setFxQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-[2px] border text-[11px]"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border)',
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {['All', 'Blur', 'Color', 'Stylize', 'Glow', 'Distortion', 'Keying'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFxCategory(cat)}
                    aria-pressed={fxCategory === cat}
                    className={`ms-chip px-2 py-1 rounded-[2px] text-[11px] cursor-pointer ${fxCategory === cat ? 'is-active' : ''}`}
                    style={{
                      backgroundColor: fxCategory === cat ? 'var(--ms-surface)' : 'transparent',
                      color: fxCategory === cat ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                    }}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                {filteredCatalog.map((fx) => {
                  const available = fx.builtin || settings.installedPackIds.includes(fx.id);
                  return (
                    <div
                      key={fx.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-[3px] border"
                      style={{
                        backgroundColor: 'var(--ms-panel-alt)',
                        borderColor: 'var(--ms-border)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium truncate">{fx.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ms-text-dim)' }}>
                          {fx.category} · {fx.builtin ? 'Built-in' : fx.packName}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!selectedLayer}
                        onClick={() => {
                          if (!selectedLayer) return;
                          onAddEffect(selectedLayer.id, instantiateEffect(fx));
                        }}
                        className="ms-mini-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer disabled:opacity-40 shrink-0"
                        style={{
                          borderColor: available ? 'var(--ms-accent)' : 'var(--ms-border)',
                          color: available ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                        }}
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Apply</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === 'media' && (
          <div className="ms-media-library flex flex-col gap-3 min-h-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>Project Media</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--ms-text-dim)' }}>
                  {project.media.length} assets · {filteredMedia.length} shown
                </div>
              </div>
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="ms-mini-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] text-[11px] font-semibold cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import media</span>
              </button>
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*,audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onImportMedia(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
            </div>

            {project.media.length > 0 && (
              <>
                <div className="relative">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none"
                    style={{ color: 'var(--ms-text-dim)' }}
                  />
                  <input
                    type="search"
                    aria-label="Search project media"
                    placeholder="Search files by name…"
                    value={mediaQuery}
                    onChange={(e) => setMediaQuery(e.target.value)}
                    className="w-full min-h-10 pl-9 pr-3 rounded-[10px] border text-[12px] outline-none"
                    style={{
                      backgroundColor: 'var(--ms-bg)',
                      borderColor: 'var(--ms-border)',
                      color: 'var(--ms-text)',
                    }}
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter media type">
                  {([
                    ['all', 'All'],
                    ['image', 'Images'],
                    ['video', 'Video'],
                    ['audio', 'Audio'],
                  ] as const).map(([value, label]) => {
                    const active = mediaKind === value;
                    const count = value === 'all'
                      ? project.media.length
                      : project.media.filter((asset) => asset.kind === value).length;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setMediaKind(value)}
                        aria-pressed={active}
                        className="ms-chip shrink-0 min-h-8 px-3 rounded-[9px] border text-[11px] font-semibold"
                        style={{
                          borderColor: active ? 'var(--ms-accent)' : 'var(--ms-border)',
                          backgroundColor: active ? 'color-mix(in srgb, var(--ms-accent) 14%, var(--ms-panel))' : 'var(--ms-panel-alt)',
                          color: active ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                        }}
                      >
                        {label} <span className="ml-1 opacity-70">{count}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={toggleVisibleMediaSelection}
                    disabled={filteredMedia.length === 0}
                    className="ml-auto shrink-0 text-[10px] font-semibold disabled:opacity-40"
                    style={{ color: 'var(--ms-text-muted)' }}
                  >
                    {allVisibleMediaSelected ? 'Clear visible' : 'Select visible'}
                  </button>
                </div>
              </>
            )}

            {project.media.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center gap-3 rounded-[14px] border px-5 py-10 text-center"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <div className="w-12 h-12 rounded-[13px] flex items-center justify-center" style={{ backgroundColor: 'var(--ms-surface)' }}>
                  <ImageIcon className="w-6 h-6" style={{ color: 'var(--ms-text-muted)' }} />
                </div>
                <div>
                  <p className="text-[13px] font-semibold">Your media bin is empty</p>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ms-text-muted)' }}>
                    Import images, video and audio. Select several assets to add them to the timeline together.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="ms-btn ms-btn--accent min-h-10 px-4"
                >
                  <Upload className="w-4 h-4" /> Import files
                </button>
              </div>
            ) : filteredMedia.length === 0 ? (
              <div className="rounded-[12px] border px-4 py-8 text-center" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}>
                <Search className="w-5 h-5 mx-auto mb-2" />
                <p className="text-[12px] font-semibold">No matching media</p>
                <p className="text-[11px] mt-1">Try another name or file type.</p>
                <button
                  type="button"
                  onClick={() => { setMediaQuery(''); setMediaKind('all'); }}
                  className="mt-3 text-[11px] font-semibold"
                  style={{ color: 'var(--ms-accent)' }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                {filteredMedia.map((asset) => {
                  const selected = selectedMediaIds.includes(asset.id);
                  const Icon = asset.kind === 'image' ? ImageIcon : asset.kind === 'video' ? Film : Music;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`${selected ? 'Deselect' : 'Select'} ${asset.kind} ${asset.name}`}
                      onClick={() => toggleMediaSelection(asset.id)}
                      className="group min-w-0 overflow-hidden rounded-[12px] border text-left transition-colors"
                      style={{
                        borderColor: selected ? 'var(--ms-accent)' : 'var(--ms-border)',
                        backgroundColor: selected ? 'color-mix(in srgb, var(--ms-accent) 9%, var(--ms-panel-alt))' : 'var(--ms-panel-alt)',
                        boxShadow: selected ? 'inset 0 0 0 1px var(--ms-accent)' : 'none',
                      }}
                    >
                      <div className="relative aspect-[16/10] flex items-center justify-center overflow-hidden" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
                        {asset.kind === 'image' && asset.dataUrl ? (
                          <img
                            src={asset.dataUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Icon className="w-8 h-8" style={{ color: 'var(--ms-text-dim)' }} />
                        )}
                        <span className="absolute left-2 bottom-2 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide" style={{ backgroundColor: 'rgba(0,0,0,.68)', color: '#fff' }}>
                          {asset.kind}
                        </span>
                        {selected && (
                          <span className="absolute right-2 top-2 w-6 h-6 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}>
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="p-2 min-w-0">
                        <div className="text-[11px] font-semibold truncate" title={asset.name}>{asset.name}</div>
                        <div className="text-[10px] mt-1 truncate" style={{ color: 'var(--ms-text-dim)' }}>
                          {formatMediaFileSize(asset.sizeBytes)}
                          {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                          {asset.duration ? ` · ${asset.duration.toFixed(1)}s` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedMedia.length > 0 && (
              <div
                className="sticky bottom-0 flex items-center justify-between gap-3 rounded-[12px] border p-2.5"
                style={{
                  backgroundColor: 'var(--ms-panel)',
                  borderColor: 'var(--ms-accent)',
                  boxShadow: 'var(--ms-shadow-elevated)',
                }}
                role="status"
                aria-live="polite"
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold">{selectedMedia.length} selected</div>
                  <div className="text-[10px] truncate" style={{ color: 'var(--ms-text-muted)' }}>Add these assets as new timeline layers</div>
                </div>
                <button
                  type="button"
                  onClick={addSelectedMedia}
                  className="ms-btn ms-btn--accent min-h-10 px-3 shrink-0"
                >
                  <Plus className="w-4 h-4" /> Add to timeline
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};

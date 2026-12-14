import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Crosshair,
  Diamond,
  Grid,
  ImagePlus,
  Layers,
  Move,
  Palette,
  Pause,
  PenTool,
  Play,
  Repeat,
  RotateCw,
  Sparkles,
  Square,
  Trash2,
  Type,
} from 'lucide-react';
import type {
  KeyframeProperty,
  LayerTransform,
  MotionProject,
  StudioLayer,
  ViewerChannel,
} from '../engine/types';
import {
  buildColorGradeFilter,
  clamp,
  evaluateNodeGraphEffects,
  formatTimecode,
  isLayerActiveAtTime,
  resolveLayerTransformWithHierarchy,
} from '../engine/interpolator';
import {
  clientPointToComposition,
  computeRotationAngleDeg,
  computeScaledTransform,
  getLayerBaseBounds,
  getSelectionHandleRadiusComp,
  getCanvasOverlayScale,
  fitCompositionToViewport,
  getCompositionRenderSize,
  shouldSamplePixelProbe,
  getLayersAtPoint,
  hitTestLayerAtPoint,
  hitTestSelectionHandles,
  type TransformHandleKind,
} from '../engine/canvasInteraction';
import { renderFrameViaNativeEngine, type NativeRenderResponse } from '../engine/nativeClient';
import { resolvePointerEndAction, type PointerEndEvent } from '../engine/pointerLifecycle';
import { isCurrentRenderResult } from '../engine/renderLifecycle';
import { createUniqueId } from '../engine/uniqueId';
import {
  applyEffectChain,
  getEffectPaddingPx,
  hasRenderableEffect,
} from '../engine/effectPipeline';

interface CompositionViewerProps {
  project: MotionProject;
  currentTime: number;
  isPlaying: boolean;
  loop: boolean;
  selectedLayerId: string | null;
  showGrid: boolean;
  showSafeAreas: boolean;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayerPosition: (id: string, x: number, y: number) => void;
  onUpdateLayerTransform?: (id: string, patch: Partial<LayerTransform>) => void;
  onUpdateLayer?: (id: string, patch: Partial<StudioLayer>, recordHistory?: boolean) => void;
  onToggleKeyframe?: (id: string, prop: KeyframeProperty) => void;
  onDuplicateLayer?: (id: string) => void;
  onDeleteLayer?: (id: string) => void;
  onReorderLayer?: (id: string, dir: 'up' | 'down') => void;
  onOpenEffectsTab?: () => void;
  onTogglePlay: () => void;
  onStepFrame: (dir: -1 | 1) => void;
  onToggleLoop: () => void;
  onToggleGrid: () => void;
  onToggleSafeAreas: () => void;
  onAddQuickLayer: (type: 'text' | 'shape') => void;
  onImportMedia: (files: FileList) => void;
  onNativeFrameData?: (data: NativeRenderResponse) => void;
}

export const CompositionViewer: React.FC<CompositionViewerProps> = ({
  project,
  currentTime,
  isPlaying,
  loop,
  selectedLayerId,
  showGrid,
  showSafeAreas,
  canvasRef,
  onSelectLayer,
  onUpdateLayerPosition,
  onUpdateLayerTransform,
  onUpdateLayer,
  onToggleKeyframe,
  onDuplicateLayer,
  onDeleteLayer,
  onReorderLayer,
  onOpenEffectsTab,
  onTogglePlay,
  onStepFrame,
  onToggleLoop,
  onToggleGrid,
  onToggleSafeAreas,
  onAddQuickLayer,
  onImportMedia,
  onNativeFrameData,
}) => {
  const [zoomMode, setZoomMode] = useState<'fit' | 0.5 | 1>('fit');
  const [viewerContentSize, setViewerContentSize] = useState({ width: 0, height: 0 });
  const viewerStageRef = useRef<HTMLDivElement | null>(null);
  const [checkerVisible, setCheckerVisible] = useState(true);
  const [channel, setChannel] = useState<ViewerChannel>('rgba');
  const [abWipeEnabled, setAbWipeEnabled] = useState(false);
  const [abWipePct, setAbWipePct] = useState(50);
  const [viewerGain, setViewerGain] = useState(0);
  const [rotoEdit, setRotoEdit] = useState(false);
  const [quickPanel, setQuickPanel] = useState<'none' | 'move' | 'style' | 'border'>('none');
  const [inlineTextEditId, setInlineTextEditId] = useState<string | null>(null);
  const [dragHudText, setDragHudText] = useState<string | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('crosshair');
  const [pixelProbe, setPixelProbe] = useState<{
    x: number;
    y: number;
    r: number;
    g: number;
    b: number;
    a: number;
  } | null>(null);

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const viewerOverflowRef = useRef<HTMLDetailsElement | null>(null);
  const viewerOverflowTriggerRef = useRef<HTMLElement | null>(null);
  const imageCacheRef = useRef<Map<string, { src: string; image: HTMLImageElement }>>(new Map());
  const imageLoadRef = useRef<Map<string, { src: string; image: HTMLImageElement }>>(new Map());
  const imageAssetSourcesRef = useRef<Map<string, string>>(new Map());
  const nativeFrameRef = useRef<{ version: number; img: HTMLImageElement } | null>(null);
  const renderVersionRef = useRef(0);
  const overlayStateRef = useRef({
    project,
    currentTime,
    selectedLayerId,
    showGrid,
    showSafeAreas,
    checkerVisible,
    channel,
    abWipeEnabled,
    abWipePct,
    viewerGain,
    rotoEdit,
    dragHudText,
  });
  overlayStateRef.current = {
    project,
    currentTime,
    selectedLayerId,
    showGrid,
    showSafeAreas,
    checkerVisible,
    channel,
    abWipeEnabled,
    abWipePct,
    viewerGain,
    rotoEdit,
    dragHudText,
  };
  const nativePumpRef = useRef<{
    inflight: boolean;
    dirty: boolean;
    mounted: boolean;
    latest: {
      project: MotionProject;
      currentTime: number;
      width: number;
      height: number;
      version: number;
    } | null;
    onData?: (data: NativeRenderResponse) => void;
  }>({
    inflight: false,
    dirty: false,
    mounted: true,
    latest: null,
    onData: onNativeFrameData,
  });
  nativePumpRef.current.onData = onNativeFrameData;

  const dragRef = useRef<{
    projectId: string;
    layerId: string;
    mode: TransformHandleKind;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origScale: number;
    origRotation: number;
    origTransform: LayerTransform;
    origKeyframes: StudioLayer['keyframes'];
    centerCompX: number;
    centerCompY: number;
    startDist: number;
  } | null>(null);

  const drawCanvasRef = useRef<() => void>(() => {});
  const latestProjectIdRef = useRef(project.id);
  latestProjectIdRef.current = project.id;
  const latestLayerUpdateRef = useRef(onUpdateLayer);
  latestLayerUpdateRef.current = onUpdateLayer;

  useEffect(() => {
    return () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag || latestProjectIdRef.current !== drag.projectId) return;
      // Workspace teardown is equivalent to pointer cancellation: restore
      // the captured transform/keyframe snapshot without creating history.
      latestLayerUpdateRef.current?.(
        drag.layerId,
        { transform: drag.origTransform, keyframes: drag.origKeyframes },
        false,
      );
    };
  }, []);

  useEffect(() => {
    const stage = viewerStageRef.current;
    if (!stage) return;

    const measureContentBox = () => {
      const styles = window.getComputedStyle(stage);
      const horizontalPadding = Number.parseFloat(styles.paddingLeft) + Number.parseFloat(styles.paddingRight);
      const verticalPadding = Number.parseFloat(styles.paddingTop) + Number.parseFloat(styles.paddingBottom);
      const width = Math.max(0, stage.clientWidth - horizontalPadding);
      const height = Math.max(0, stage.clientHeight - verticalPadding);
      setViewerContentSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };

    measureContentBox();
    const observer = new ResizeObserver(measureContentBox);
    observer.observe(stage);
    window.addEventListener('resize', measureContentBox);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureContentBox);
    };
  }, []);

  // Keep decoded image memory bounded to the current project's image assets.
  // Cancel obsolete loads and ignore late completions after a media item is removed
  // or replaced while its previous data URL is still decoding.
  useEffect(() => {
    const activeSources = new Map(
      project.media.filter((asset) => asset.kind === 'image').map((asset) => [asset.id, asset.dataUrl]),
    );
    imageAssetSourcesRef.current = activeSources;

    for (const [id, entry] of imageCacheRef.current) {
      if (activeSources.get(id) !== entry.src) imageCacheRef.current.delete(id);
    }
    for (const [id, entry] of imageLoadRef.current) {
      if (activeSources.get(id) === entry.src) continue;
      entry.image.onload = null;
      entry.image.onerror = null;
      entry.image.src = '';
      imageLoadRef.current.delete(id);
    }

    for (const asset of project.media) {
      if (asset.kind !== 'image') continue;
      const cached = imageCacheRef.current.get(asset.id);
      if (cached?.src === asset.dataUrl) continue;
      const pending = imageLoadRef.current.get(asset.id);
      if (pending?.src === asset.dataUrl) continue;

      const img = new Image();
      const entry = { src: asset.dataUrl, image: img };
      imageLoadRef.current.set(asset.id, entry);
      img.onload = () => {
        if (
          imageLoadRef.current.get(asset.id)?.image !== img ||
          imageAssetSourcesRef.current.get(asset.id) !== asset.dataUrl
        ) return;
        imageLoadRef.current.delete(asset.id);
        imageCacheRef.current.set(asset.id, entry);
        drawCanvasRef.current();
      };
      img.onerror = () => {
        if (imageLoadRef.current.get(asset.id)?.image === img) {
          imageLoadRef.current.delete(asset.id);
        }
      };
      img.src = asset.dataUrl;
    }
  }, [project.media]);

  useEffect(() => () => {
    for (const { image } of imageLoadRef.current.values()) {
      image.onload = null;
      image.onerror = null;
      image.src = '';
    }
    imageLoadRef.current.clear();
    imageCacheRef.current.clear();
    imageAssetSourcesRef.current.clear();
  }, []);

  const aspect = project.width / project.height;
  const renderSize = getCompositionRenderSize(project.width, project.height, aspect >= 1 ? 720 : 480);
  const canvasW = renderSize.width;
  const canvasH = renderSize.height;
  const fittedCanvasSize = fitCompositionToViewport(
    project.width,
    project.height,
    viewerContentSize.width,
    viewerContentSize.height,
  );
  const displayCanvasSize = zoomMode === 'fit'
    ? fittedCanvasSize
    : { width: canvasW, height: canvasH };

  const fxScratchRef = useRef<HTMLCanvasElement | null>(null);

  const renderCompScene = (
    ctx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    curProject: MotionProject,
    curTime: number,
    applyGradeAndFx: boolean,
  ) => {
    const scaleX = cw / curProject.width;
    const scaleY = ch / curProject.height;
    const anySolo = curProject.layers.some((l) => l.solo && l.type !== 'audio');
    const gradeFilter = applyGradeAndFx ? buildColorGradeFilter(curProject.colorGrade) : 'none';
    const nodeSummary = applyGradeAndFx
      ? evaluateNodeGraphEffects(curProject.nodes, curProject.edges)
      : null;

    const composeFilters: string[] = [];
    if (gradeFilter !== 'none') composeFilters.push(gradeFilter);
    if (nodeSummary) {
      if (Math.abs(nodeSummary.contrastMul - 1) > 0.01) {
        composeFilters.push(`contrast(${nodeSummary.contrastMul.toFixed(3)})`);
      }
      if (Math.abs(nodeSummary.saturateMul - 1) > 0.01) {
        composeFilters.push(`saturate(${nodeSummary.saturateMul.toFixed(3)})`);
      }
      if (Math.abs(nodeSummary.brightnessMul - 1) > 0.01) {
        composeFilters.push(`brightness(${nodeSummary.brightnessMul.toFixed(3)})`);
      }
      if (nodeSummary.inlineBlurPx > 0.2) {
        composeFilters.push(`blur(${(nodeSummary.inlineBlurPx * scaleX).toFixed(1)}px)`);
      }
    }
    const composeFilter = composeFilters.join(' ');
    const nodeRot = nodeSummary?.rotationDeg ?? 0;
    const nodeScale = nodeSummary?.scaleMul ?? 1;

    let fxCanvas = fxScratchRef.current;
    if (!fxCanvas) {
      fxCanvas = document.createElement('canvas');
      fxScratchRef.current = fxCanvas;
    }
    if (fxCanvas.width !== cw || fxCanvas.height !== ch) {
      fxCanvas.width = cw;
      fxCanvas.height = ch;
    }
    const fxScratch = fxCanvas.getContext('2d', { willReadFrequently: true });

    const visualLayers = [...curProject.layers]
      .reverse()
      .filter((l) => l.type !== 'audio' && l.type !== 'camera' && l.type !== 'light' && l.type !== 'null');

    for (const layer of visualLayers) {
      if (anySolo && !layer.solo) continue;
      if (!isLayerActiveAtTime(layer, curTime)) continue;

      const t = resolveLayerTransformWithHierarchy(
        layer,
        curTime,
        curProject.layers,
        curProject,
      );

      // Compute transition-in envelope
      const transDur = layer.transitionDuration ?? 0.5;
      const elapsed = curTime - layer.startTime;
      const transProgress =
        layer.transitionIn && layer.transitionIn !== 'none' && transDur > 0.01
          ? clamp(elapsed / transDur, 0, 1)
          : 1;

      const effectiveOpacity =
        layer.transitionIn === 'fade' ? t.opacity * transProgress : t.opacity;
      if (effectiveOpacity <= 0.1) continue;

      let blend: GlobalCompositeOperation = 'source-over';
      if (layer.blendMode === 'screen') blend = 'screen';
      else if (layer.blendMode === 'multiply') blend = 'multiply';
      else if (layer.blendMode === 'overlay') blend = 'overlay';
      else if (layer.blendMode === 'add') blend = 'lighter';

      // Effects with a pixel implementation render into a scratch buffer so
      // keying, distortion and stylize passes only touch this layer.
      const fxList = applyGradeAndFx
        ? layer.effects.filter((fx) => fx.enabled && hasRenderableEffect(fx.definitionId))
        : [];
      const isolated = fxList.length > 0 && fxScratch !== null;
      const target: CanvasRenderingContext2D = isolated && fxScratch ? fxScratch : ctx;

      if (isolated && fxScratch) {
        fxScratch.setTransform(1, 0, 0, 1, 0, 0);
        fxScratch.clearRect(0, 0, cw, ch);
        fxScratch.globalAlpha = 1;
        fxScratch.globalCompositeOperation = 'source-over';
        fxScratch.filter = 'none';
      } else {
        ctx.globalAlpha = effectiveOpacity / 100;
        ctx.globalCompositeOperation = blend;
        if ('filter' in ctx) ctx.filter = composeFilter || 'none';
      }

      target.save();

      const shadowPx = (layer.shadowBlur ?? 0) * scaleX;
      const nodeGlowPx = (nodeSummary?.glowPx ?? 0) * scaleX * 1.1;
      if (shadowPx > 0 && applyGradeAndFx) {
        target.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.85)';
        target.shadowBlur = shadowPx;
        target.shadowOffsetY = (layer.shadowOffsetY ?? 4) * scaleY;
      } else if (nodeGlowPx > 0) {
        target.shadowColor =
          layer.fillColor && layer.fillColor !== 'transparent' ? layer.fillColor : '#a78bfa';
        target.shadowBlur = Math.min(28, nodeGlowPx);
      }

      const slideOffsetX =
        layer.transitionIn === 'slide' ? (1 - transProgress) * -cw * 0.35 : 0;

      if (layer.transitionIn === 'wipe' && transProgress < 1) {
        target.beginPath();
        target.rect(0, 0, cw * transProgress, ch);
        target.clip();
      }

      const cx = cw / 2 + t.x * scaleX + slideOffsetX;
      const cy = ch / 2 + t.y * scaleY;
      target.translate(cx, cy);
      target.rotate(((t.rotation + nodeRot) * Math.PI) / 180);
      const s = (t.scale / 100) * nodeScale;
      const perspX = layer.is3D ? Math.cos((t.rotationY * Math.PI) / 180) : 1;
      const perspY = layer.is3D ? Math.cos((t.rotationX * Math.PI) / 180) : 1;
      target.scale(s * perspX, s * perspY);

      const activeMask = layer.masks.find((m) => m.enabled);
      if (activeMask) {
        target.beginPath();
        if (activeMask.shape === 'bezier' && activeMask.points && activeMask.points.length >= 3) {
          activeMask.points.forEach((pt, idx) => {
            const mx = pt.x * ((layer.width ?? 420) * scaleX * 0.5);
            const my = pt.y * ((layer.height ?? 240) * scaleY * 0.5);
            if (idx === 0) target.moveTo(mx, my);
            else target.lineTo(mx, my);
          });
          target.closePath();
        } else {
          const mw = (layer.width ?? 420) * scaleX * (activeMask.widthPct / 100);
          const mh = (layer.height ?? 240) * scaleY * (activeMask.heightPct / 100);
          if (activeMask.shape === 'ellipse') {
            target.ellipse(0, 0, Math.max(4, mw / 2), Math.max(4, mh / 2), 0, 0, Math.PI * 2);
          } else {
            target.rect(-mw / 2, -mh / 2, mw, mh);
          }
        }
        target.clip();
      }

      const drawLayerPrimitive = () => {
        if (layer.type === 'text') {
          const fontSize = Math.max(10, (layer.fontSize ?? 64) * scaleX);
          target.font = `${layer.fontWeight ?? 700} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
          target.textAlign = 'center';
          target.textBaseline = 'middle';
          if ((layer.strokeWidth ?? 0) > 0 && layer.strokeColor) {
            target.lineWidth = (layer.strokeWidth ?? 0) * scaleX * 2;
            target.strokeStyle = layer.strokeColor;
            target.lineJoin = 'round';
            target.strokeText(layer.text || 'Text Layer', 0, 0);
          }
          target.fillStyle = layer.fillColor || '#ffffff';
          target.fillText(layer.text || 'Text Layer', 0, 0);
        } else if (layer.type === 'shape' || layer.type === '3d') {
          const w = (layer.width ?? 320) * scaleX;
          const h = (layer.height ?? 180) * scaleY;
          const r = Math.min(w / 2, h / 2, (layer.cornerRadius ?? 20) * scaleX);
          const trimStart = clamp(layer.trimStartPct ?? 0, 0, 100) / 100;
          const trimEnd = clamp(layer.trimEndPct ?? 100, 0, 100) / 100;

          target.beginPath();
          if (layer.shapeKind === 'circle' || layer.shapeKind === 'ring') {
            const startAng = trimStart * Math.PI * 2 - Math.PI / 2;
            const endAng = trimEnd * Math.PI * 2 - Math.PI / 2;
            if (endAng > startAng) {
              target.ellipse(0, 0, w / 2, h / 2, 0, startAng, endAng);
            }
          } else if (layer.shapeKind === 'polygon') {
            const sides = 6;
            for (let i = 0; i < sides; i++) {
              const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
              const px = Math.cos(a) * (w / 2);
              const py = Math.sin(a) * (h / 2);
              if (i === 0) target.moveTo(px, py);
              else target.lineTo(px, py);
            }
            target.closePath();
          } else if (layer.shapeKind === 'rounded') {
            target.roundRect(-w / 2, -h / 2, w, h, r);
          } else {
            target.rect(-w / 2, -h / 2, w, h);
          }

          if (layer.fillColor && layer.fillColor !== 'transparent') {
            target.fillStyle = layer.fillColor;
            target.fill();
          }
          if (layer.strokeWidth && layer.strokeWidth > 0 && layer.strokeColor) {
            target.lineWidth = layer.strokeWidth * scaleX;
            target.strokeStyle = layer.strokeColor;
            if (trimEnd - trimStart < 0.99 && layer.shapeKind !== 'circle' && layer.shapeKind !== 'ring') {
              const perim = 2 * (w + h);
              target.setLineDash([perim * Math.max(0.01, trimEnd - trimStart), perim]);
              target.lineDashOffset = -perim * trimStart;
            }
            target.stroke();
            target.setLineDash([]);
          }
        } else if (layer.type === 'image' && layer.mediaId) {
          const img = imageCacheRef.current.get(layer.mediaId)?.image;
          const w = (layer.width ?? 480) * scaleX;
          const h = (layer.height ?? 270) * scaleY;
          if (img && img.complete) {
            target.drawImage(img, -w / 2, -h / 2, w, h);
          } else {
            target.fillStyle = '#27273a';
            target.fillRect(-w / 2, -h / 2, w, h);
          }
        } else if (layer.type === 'adjustment') {
          target.fillStyle = 'rgba(167, 139, 250, 0.08)';
          target.fillRect(-cw / 2, -ch / 2, cw, ch);
        }
      };

      drawLayerPrimitive();
      target.restore();

      if (isolated && fxScratch) {
        const base = getLayerBaseBounds(layer);
        const pad = getEffectPaddingPx(fxList, scaleX) + 6;
        const reach = Math.ceil(
          Math.hypot(
            (base.width * scaleX * Math.abs(s * perspX)) / 2,
            (base.height * scaleY * Math.abs(s * perspY)) / 2,
          ) + pad,
        );
        const rx = Math.max(0, Math.floor(cx - reach));
        const ry = Math.max(0, Math.floor(cy - reach));
        const rw = Math.min(cw, Math.ceil(cx + reach)) - rx;
        const rh = Math.min(ch, Math.ceil(cy + reach)) - ry;
        if (rw > 0 && rh > 0) {
          try {
            const region = fxScratch.getImageData(rx, ry, rw, rh);
            const layerSeed =
              layer.id.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100000, 7) + 1;
            applyEffectChain(region.data, rw, rh, fxList, {
              pixelScale: scaleX,
              time: curTime,
              seed: layerSeed,
            });
            fxScratch.putImageData(region, rx, ry);
          } catch {
            // Tainted canvas or out-of-memory: keep the unprocessed layer.
          }
        }

        ctx.save();
        ctx.globalAlpha = effectiveOpacity / 100;
        ctx.globalCompositeOperation = blend;
        if ('filter' in ctx) ctx.filter = composeFilter || 'none';
        ctx.drawImage(fxCanvas, 0, 0);
        ctx.restore();
      }
    }
  };

  drawCanvasRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const {
      project: curProject,
      currentTime: curTime,
      selectedLayerId: curSelectedId,
      showGrid: curShowGrid,
      showSafeAreas: curShowSafeAreas,
      checkerVisible: curChecker,
      channel: curChannel,
      abWipeEnabled: curAbWipe,
      abWipePct: curWipePct,
      viewerGain: curGain,
      rotoEdit: curRotoEdit,
      dragHudText: curDragHud,
    } = overlayStateRef.current;

    const cw = canvas.width;
    const ch = canvas.height;
    const scaleX = cw / curProject.width;
    const scaleY = ch / curProject.height;

    ctx.clearRect(0, 0, cw, ch);

    const hasCustomEffectsOrHierarchy = curProject.layers.some(
      (l) =>
        Boolean(l.parentId) ||
        Boolean(l.expressions && Object.keys(l.expressions).length > 0) ||
        (l.transitionIn && l.transitionIn !== 'none') ||
        (l.trimEndPct !== undefined && l.trimEndPct < 100) ||
        (l.shadowBlur ?? 0) > 0 ||
        (l.type === 'text' && (l.strokeWidth ?? 0) > 0) ||
        l.masks.some((m) => m.shape === 'bezier') ||
        l.effects.some((fx) => fx.enabled && hasRenderableEffect(fx.definitionId)),
    );

    const nativeFrame = nativeFrameRef.current;
    const useExactNative =
      !curAbWipe &&
      !hasCustomEffectsOrHierarchy &&
      nativeFrame !== null &&
      nativeFrame.version === renderVersionRef.current;

    if (curAbWipe) {
      const splitX = (curWipePct / 100) * cw;
      // Left: raw ungraded reference
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, ch);
      ctx.clip();
      ctx.fillStyle = curProject.backgroundColor || '#0c0c12';
      ctx.fillRect(0, 0, cw, ch);
      renderCompScene(ctx, cw, ch, curProject, curTime, false);
      ctx.restore();

      // Right: graded + FX + node graph
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, cw - splitX, ch);
      ctx.clip();
      ctx.fillStyle = curProject.backgroundColor || '#0c0c12';
      ctx.fillRect(0, 0, cw, ch);
      renderCompScene(ctx, cw, ch, curProject, curTime, true);
      ctx.restore();
    } else if (useExactNative && nativeFrame) {
      if (!curChecker) {
        ctx.fillStyle = curProject.backgroundColor || '#0c0c12';
        ctx.fillRect(0, 0, cw, ch);
      }
      ctx.drawImage(nativeFrame.img, 0, 0, cw, ch);
    } else {
      ctx.save();
      ctx.fillStyle = curProject.backgroundColor || '#0c0c12';
      ctx.globalAlpha = curChecker ? 0.92 : 1;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();
      renderCompScene(ctx, cw, ch, curProject, curTime, true);
    }

    // Apply Viewer Channel Isolation / Viewer Exposure Gain
    if (curChannel !== 'rgba' || Math.abs(curGain) > 0.01) {
      try {
        const imgData = ctx.getImageData(0, 0, cw, ch);
        const d = imgData.data;
        const gainMul = Math.pow(2, curGain);
        for (let i = 0; i < d.length; i += 4) {
          const r = clamp(Math.round(d[i] * gainMul), 0, 255);
          const g = clamp(Math.round(d[i + 1] * gainMul), 0, 255);
          const b = clamp(Math.round(d[i + 2] * gainMul), 0, 255);
          const a = d[i + 3];
          if (curChannel === 'r') {
            d[i] = r; d[i + 1] = r; d[i + 2] = r;
          } else if (curChannel === 'g') {
            d[i] = g; d[i + 1] = g; d[i + 2] = g;
          } else if (curChannel === 'b') {
            d[i] = b; d[i + 1] = b; d[i + 2] = b;
          } else if (curChannel === 'a') {
            d[i] = a; d[i + 1] = a; d[i + 2] = a;
          } else if (curChannel === 'luma') {
            const y = clamp(Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b), 0, 255);
            d[i] = y; d[i + 1] = y; d[i + 2] = y;
          } else {
            d[i] = r; d[i + 1] = g; d[i + 2] = b;
          }
        }
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Ignore tainted canvas errors if any external asset loaded without CORS
      }
    }

    // Draw Active Caption Cue
    const activeCue = (curProject.captions ?? []).find(
      (c) => curTime >= c.startTime && curTime <= c.endTime,
    );
    if (activeCue) {
      ctx.save();
      const padX = 18;
      const fontSize = Math.max(13, Math.round(ch * 0.042));
      ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
      const textW = ctx.measureText(activeCue.text).width;
      const boxW = Math.min(cw - 32, textW + padX * 2);
      const boxH = fontSize + 14;
      const bx = (cw - boxW) / 2;
      const by = ch - boxH - 18;
      ctx.fillStyle = 'rgba(10, 10, 16, 0.82)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(activeCue.text, cw / 2, by + boxH / 2);
      ctx.restore();
    }

    // Alight Motion Style Interactive Gizmo: Corner Scale Handles, Top Rotation Knob & Center Crosshair
    if (curSelectedId) {
      const selectedLayer = curProject.layers.find((l) => l.id === curSelectedId);
      if (
        selectedLayer &&
        selectedLayer.type !== 'audio' &&
        selectedLayer.type !== 'camera' &&
        selectedLayer.type !== 'light' &&
        isLayerActiveAtTime(selectedLayer, curTime)
      ) {
        const t = resolveLayerTransformWithHierarchy(
          selectedLayer,
          curTime,
          curProject.layers,
          curProject,
        );
        const s = t.scale / 100;
        const perspX = selectedLayer.is3D ? Math.abs(Math.cos((t.rotationY * Math.PI) / 180)) : 1;
        const perspY = selectedLayer.is3D ? Math.abs(Math.cos((t.rotationX * Math.PI) / 180)) : 1;
        const base = getLayerBaseBounds(selectedLayer);
        const shW = (base.width * scaleX * s * perspX) / 2;
        const shH = (base.height * scaleY * s * perspY) / 2;

        // Center alignment guides when dragging near X=0 or Y=0
        if (curDragHud) {
          ctx.save();
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          if (Math.abs(t.x) <= 6) {
            ctx.beginPath();
            ctx.moveTo(cw / 2, 0);
            ctx.lineTo(cw / 2, ch);
            ctx.stroke();
          }
          if (Math.abs(t.y) <= 6) {
            ctx.beginPath();
            ctx.moveTo(0, ch / 2);
            ctx.lineTo(cw, ch / 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.save();
        ctx.translate(cw / 2 + t.x * scaleX, ch / 2 + t.y * scaleY);
        ctx.rotate((t.rotation * Math.PI) / 180);

        // Bounding Box
        ctx.strokeStyle = curRotoEdit ? '#f59e0b' : '#a78bfa';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(-shW, -shH, shW * 2, shH * 2);
        ctx.setLineDash([]);

        // Keep the selection gizmo at a stable CSS-pixel size as the
        // composition canvas is fitted or manually zoomed.
        const overlayScale = getCanvasOverlayScale(cw, canvas.getBoundingClientRect().width);
        const handleRadius = 5.5 * overlayScale;
        const cornerHalfSize = 4.5 * overlayScale;
        const stemLength = 22 * overlayScale;

        // Top Rotation Lollipop Stem + Circular Handle
        const stemTopY = -shH - stemLength;
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 1.5 * overlayScale;
        ctx.beginPath();
        ctx.moveTo(0, -shH);
        ctx.lineTo(0, stemTopY);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, stemTopY, handleRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#0f0f16';
        ctx.fill();
        ctx.lineWidth = 2 * overlayScale;
        ctx.strokeStyle = '#a78bfa';
        ctx.stroke();

        // 4 Corner Scale Handles
        const pts = [
          [-shW, -shH],
          [shW, -shH],
          [-shW, shH],
          [shW, shH],
        ];
        for (const [px, py] of pts) {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#7c3aed';
          ctx.lineWidth = 1.5 * overlayScale;
          ctx.fillRect(px - cornerHalfSize, py - cornerHalfSize, cornerHalfSize * 2, cornerHalfSize * 2);
          ctx.strokeRect(px - cornerHalfSize, py - cornerHalfSize, cornerHalfSize * 2, cornerHalfSize * 2);
        }

        // Center Anchor Point Crosshair
        ctx.beginPath();
        ctx.arc(0, 0, 5 * overlayScale, 0, Math.PI * 2);
        ctx.fillStyle = '#a78bfa';
        ctx.fill();
        ctx.strokeStyle = '#0f0f16';
        ctx.lineWidth = 1.2 * overlayScale;
        ctx.stroke();

        const bezierMask = selectedLayer.masks.find((m) => m.shape === 'bezier' && m.enabled);
        if (bezierMask?.points && bezierMask.points.length > 0) {
          ctx.scale(s, s);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          bezierMask.points.forEach((pt, idx) => {
            const mx = pt.x * ((selectedLayer.width ?? 420) * scaleX * 0.5);
            const my = pt.y * ((selectedLayer.height ?? 240) * scaleY * 0.5);
            if (idx === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          });
          if (bezierMask.points.length >= 3) ctx.closePath();
          ctx.stroke();
          bezierMask.points.forEach((pt) => {
            const mx = pt.x * ((selectedLayer.width ?? 420) * scaleX * 0.5);
            const my = pt.y * ((selectedLayer.height ?? 240) * scaleY * 0.5);
            ctx.fillStyle = '#f59e0b';
            ctx.fillRect(mx - 3, my - 3, 6, 6);
          });
        }
        ctx.restore();
      }
    }

    if (curDragHud) {
      ctx.save();
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(curDragHud).width + 18;
      ctx.fillStyle = 'rgba(15, 15, 22, 0.9)';
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1;
      ctx.fillRect(10, 10, tw, 22);
      ctx.strokeRect(10, 10, tw, 22);
      ctx.fillStyle = '#f5f4ff';
      ctx.textBaseline = 'middle';
      ctx.fillText(curDragHud, 19, 21);
      ctx.restore();
    }

    if (curAbWipe) {
      const splitX = (curWipePct / 100) * cw;
      ctx.save();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, ch);
      ctx.stroke();
      ctx.fillStyle = 'rgba(15, 15, 22, 0.85)';
      ctx.fillRect(8, 8, 46, 20);
      ctx.fillRect(cw - 62, 8, 54, 20);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText('RAW', 18, 21);
      ctx.fillText('GRADE', cw - 52, 21);
      ctx.restore();
    }

    if (curShowGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      const step = 48;
      for (let gx = step; gx < cw; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ch);
        ctx.stroke();
      }
      for (let gy = step; gy < ch; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cw, gy);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (curShowSafeAreas) {
      ctx.save();
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.4)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(cw * 0.05, ch * 0.05, cw * 0.9, ch * 0.9);
      ctx.strokeRect(cw * 0.1, ch * 0.1, cw * 0.8, ch * 0.8);
      ctx.restore();
    }
  };

  useEffect(() => {
    nativePumpRef.current.mounted = true;
    return () => {
      nativePumpRef.current.mounted = false;
    };
  }, []);

  useEffect(() => {
    renderVersionRef.current += 1;
    const targetVersion = renderVersionRef.current;
    nativePumpRef.current.latest = {
      project,
      currentTime,
      width: canvasW,
      height: canvasH,
      version: targetVersion,
    };

    const pump = () => {
      const state = nativePumpRef.current;
      if (state.inflight || !state.latest || !state.mounted) return;
      const req = state.latest;
      state.inflight = true;
      state.dirty = false;

      renderFrameViaNativeEngine(req.project, req.currentTime, req.width, req.height)
        .then((res) => {
          const requestIsCurrent = () => isCurrentRenderResult({
            mounted: nativePumpRef.current.mounted,
            requestVersion: req.version,
            currentVersion: renderVersionRef.current,
            requestProjectId: req.project.id,
            currentProjectId: latestProjectIdRef.current,
          });
          if (!requestIsCurrent()) return;
          if (res.ok && res.framePngDataUrl) {
            nativePumpRef.current.onData?.(res);
            const img = new Image();
            img.onload = () => {
              if (!requestIsCurrent()) {
                img.onload = null;
                img.onerror = null;
                img.src = '';
                return;
              }
              nativeFrameRef.current = { version: req.version, img };
              drawCanvasRef.current();
            };
            img.onerror = () => {
              img.onload = null;
              img.onerror = null;
              if (nativeFrameRef.current?.img === img) nativeFrameRef.current = null;
            };
            img.src = res.framePngDataUrl;
          }
        })
        .catch(() => {
          // Retain immediate 2D canvas fallback on transient request errors
        })
        .finally(() => {
          const st = nativePumpRef.current;
          st.inflight = false;
          if (st.dirty && st.mounted) {
            pump();
          }
        });
    };

    if (nativePumpRef.current.inflight) {
      nativePumpRef.current.dirty = true;
    } else {
      pump();
    }
  }, [project, currentTime, canvasW, canvasH]);

  useEffect(() => {
    drawCanvasRef.current();
  }, [
    project,
    currentTime,
    selectedLayerId,
    showGrid,
    showSafeAreas,
    checkerVisible,
    canvasW,
    canvasH,
    channel,
    abWipeEnabled,
    abWipePct,
    viewerGain,
    rotoEdit,
    dragHudText,
  ]);

  const toCompCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { px: 0, py: 0 };
    const rect = canvas.getBoundingClientRect();
    return clientPointToComposition(clientX, clientY, rect, project.width, project.height);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { px, py } = toCompCoords(e.clientX, e.clientY);

    if (rotoEdit && selectedLayerId && onUpdateLayer) {
      const layer = project.layers.find((l) => l.id === selectedLayerId);
      if (layer) {
        const t = resolveLayerTransformWithHierarchy(layer, currentTime, project.layers, project);
        const halfW = (layer.width ?? 420) * 0.5 * (t.scale / 100);
        const halfH = (layer.height ?? 240) * 0.5 * (t.scale / 100);
        const nx = clamp((px - t.x) / Math.max(1, halfW), -1.5, 1.5);
        const ny = clamp((py - t.y) / Math.max(1, halfH), -1.5, 1.5);
        const existingBezier = layer.masks.find((m) => m.shape === 'bezier');
        const nextMasks = existingBezier
          ? layer.masks.map((m) =>
              m.id === existingBezier.id
                ? { ...m, enabled: true, points: [...(m.points ?? []), { x: nx, y: ny }] }
                : m,
            )
          : [
              ...layer.masks,
              {
                id: createUniqueId('msk_roto'),
                name: 'Roto Spline',
                shape: 'bezier' as const,
                feather: 0,
                inverted: false,
                enabled: true,
                widthPct: 100,
                heightPct: 100,
                points: [{ x: nx, y: ny }],
              },
            ];
        onUpdateLayer(layer.id, { masks: nextMasks });
        return;
      }
    }

    // 1. Check active selection gizmo handles first (Rotate knob / Corner Scale / Move)
    const selectedLayer = project.layers.find((l) => l.id === selectedLayerId);
    const handleRadiusComp = getSelectionHandleRadiusComp(project.width, canvas.getBoundingClientRect().width);
    if (selectedLayer && !e.altKey) {
      const handleHit = hitTestSelectionHandles(
        selectedLayer,
        currentTime,
        px,
        py,
        project.layers,
        project,
        handleRadiusComp,
      );
      if (handleHit && (handleHit !== 'move' || getLayersAtPoint(project.layers, currentTime, px, py, project)[0]?.id === selectedLayer.id)) {
        const resolved = resolveLayerTransformWithHierarchy(selectedLayer, currentTime, project.layers, project);
        dragRef.current = {
          projectId: project.id,
          layerId: selectedLayer.id,
          mode: handleHit,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: selectedLayer.transform.x,
          origY: selectedLayer.transform.y,
          origScale: selectedLayer.transform.scale,
          origRotation: selectedLayer.transform.rotation,
          origTransform: selectedLayer.transform,
          origKeyframes: selectedLayer.keyframes,
          centerCompX: resolved.x,
          centerCompY: resolved.y,
          startDist: Math.hypot(px - resolved.x, py - resolved.y),
        };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }

    // 2. Otherwise pick layer under pointer (Alt+Click cycles overlapping stacked layers!)
    const hit = hitTestLayerAtPoint(project.layers, currentTime, px, py, project, {
      selectedLayerId,
      cycleOverlapping: e.altKey,
    });

    if (hit) {
      onSelectLayer(hit.id);
      const resolved = resolveLayerTransformWithHierarchy(hit, currentTime, project.layers, project);
      dragRef.current = {
        projectId: project.id,
        layerId: hit.id,
        mode: 'move',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: hit.transform.x,
        origY: hit.transform.y,
        origScale: hit.transform.scale,
        origRotation: hit.transform.rotation,
        origTransform: hit.transform,
        origKeyframes: hit.keyframes,
        centerCompX: resolved.x,
        centerCompY: resolved.y,
        startDist: Math.hypot(px - resolved.x, py - resolved.y),
      };
      canvas.setPointerCapture(e.pointerId);
    } else {
      onSelectLayer(null);
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { px, py } = toCompCoords(e.clientX, e.clientY);
    const hit = hitTestLayerAtPoint(project.layers, currentTime, px, py, project);
    if (hit) {
      onSelectLayer(hit.id);
      if (hit.type === 'text') {
        setInlineTextEditId(hit.id);
      } else {
        setQuickPanel('style');
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    // The pixel readout is only rendered at 2xl. Skip per-pointer canvas readbacks
    // on phones/tablets and touch input so ordinary gestures stay inexpensive.
    if (
      shouldSamplePixelProbe(window.innerWidth, e.pointerType) &&
      rect.width > 0 &&
      rect.height > 0 &&
      canvas.width > 0 &&
      canvas.height > 0
    ) {
      const cx = Math.min(canvas.width - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width)));
      const cy = Math.min(canvas.height - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height)));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        try {
          const pxData = ctx.getImageData(cx, cy, 1, 1).data;
          setPixelProbe({
            x: Math.round((cx / canvas.width) * project.width),
            y: Math.round((cy / canvas.height) * project.height),
            r: pxData[0],
            g: pxData[1],
            b: pxData[2],
            a: pxData[3],
          });
        } catch {
          // Ignore CORS
        }
      }
    }

    const { px, py } = toCompCoords(e.clientX, e.clientY);
    const drag = dragRef.current;
    if (!drag) {
      const sel = project.layers.find((l) => l.id === selectedLayerId);
      if (sel && !rotoEdit) {
        const handleRadiusComp = getSelectionHandleRadiusComp(project.width, rect.width);
        const h = hitTestSelectionHandles(sel, currentTime, px, py, project.layers, project, handleRadiusComp);
        if (h === 'rotate') setHoverCursor('grab');
        else if (h === 'scale-nw' || h === 'scale-se') setHoverCursor('nwse-resize');
        else if (h === 'scale-ne' || h === 'scale-sw') setHoverCursor('nesw-resize');
        else if (h === 'move') setHoverCursor('move');
        else setHoverCursor('crosshair');
      } else {
        setHoverCursor('crosshair');
      }
      return;
    }

    if (drag.mode === 'move') {
      const dx = ((e.clientX - drag.startClientX) / rect.width) * project.width;
      const dy = ((e.clientY - drag.startClientY) / rect.height) * project.height;
      let nextX = Math.round(drag.origX + dx);
      let nextY = Math.round(drag.origY + dy);
      if (Math.abs(nextX) <= 6) nextX = 0;
      if (Math.abs(nextY) <= 6) nextY = 0;
      setDragHudText(`Pos ${nextX}, ${nextY}`);
      if (onUpdateLayerTransform) {
        onUpdateLayerTransform(drag.layerId, { x: nextX, y: nextY });
      } else {
        onUpdateLayerPosition(drag.layerId, nextX, nextY);
      }
    } else if (drag.mode === 'rotate') {
      const angle = computeRotationAngleDeg(
        drag.centerCompX,
        drag.centerCompY,
        px,
        py,
        e.shiftKey,
      );
      setDragHudText(`Rot ${angle > 0 ? `+${angle}` : angle}°`);
      onUpdateLayerTransform?.(drag.layerId, { rotation: angle });
    } else {
      const curDist = Math.hypot(px - drag.centerCompX, py - drag.centerCompY);
      const nextScale = computeScaledTransform(drag.origScale, drag.startDist, curDist);
      setDragHudText(`Scale ${nextScale}%`);
      onUpdateLayerTransform?.(drag.layerId, { scale: nextScale });
    }
  };

  const finishCanvasGesture = (
    e: React.PointerEvent<HTMLCanvasElement>,
    endEvent: PointerEndEvent,
  ) => {
    const drag = dragRef.current;
    // Clear first so a resulting lostpointercapture event cannot roll back twice.
    dragRef.current = null;
    if (drag && resolvePointerEndAction(endEvent) === 'rollback') {
      if (onUpdateLayer) {
        onUpdateLayer(
          drag.layerId,
          { transform: drag.origTransform, keyframes: drag.origKeyframes },
          false,
        );
      } else if (onUpdateLayerTransform) {
        const patch: Partial<LayerTransform> =
          drag.mode === 'move'
            ? { x: drag.origX, y: drag.origY }
            : drag.mode === 'rotate'
              ? { rotation: drag.origRotation }
              : { scale: drag.origScale };
        onUpdateLayerTransform(drag.layerId, patch);
      } else if (drag.mode === 'move') {
        onUpdateLayerPosition(drag.layerId, drag.origX, drag.origY);
      }
    }
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    setDragHudText(null);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) =>
    finishCanvasGesture(e, 'pointerup');
  const handleCanvasPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) =>
    finishCanvasGesture(e, 'pointercancel');
  const handleCanvasLostPointerCapture = (e: React.PointerEvent<HTMLCanvasElement>) =>
    finishCanvasGesture(e, 'lostpointercapture');

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? null;
  const inlineTextLayer = inlineTextEditId
    ? project.layers.find((l) => l.id === inlineTextEditId) ?? null
    : null;

  return (
    <div className="ms-composition-viewer flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      {/* Viewer Header */}
      <div
        role="toolbar"
        aria-label="Composition viewer controls"
        className="ms-viewer-toolbar flex items-center justify-between gap-2 px-2 h-8 border-b shrink-0 text-[11px] overflow-x-auto"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="ms-viewer-heading flex items-center gap-2 shrink-0 whitespace-nowrap">
          <span className="ms-viewer-name font-semibold">Viewer</span>
          <span className="ms-viewer-dimensions font-mono tabular-nums" aria-label={`Composition size ${project.width} by ${project.height} pixels`}>
            {project.width}×{project.height}
          </span>
          {pixelProbe && (
            <span className="ms-viewer-pixel-readout hidden 2xl:inline font-mono text-[10px] tabular-nums" style={{ color: 'var(--ms-text-dim)' }}>
              RGB {pixelProbe.r} {pixelProbe.g} {pixelProbe.b} · {pixelProbe.x},{pixelProbe.y}
            </span>
          )}
        </div>

        <div className="ms-viewer-controls flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Viewer color channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as ViewerChannel)}
            className="ms-viewer-select ms-viewer-channel-select px-2 py-1 rounded-[2px] border text-[11px] font-mono uppercase"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: channel !== 'rgba' ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: channel !== 'rgba' ? 'var(--ms-accent)' : 'var(--ms-text)',
            }}
          >
            <option value="rgba">RGBA</option>
            <option value="r">Red</option>
            <option value="g">Green</option>
            <option value="b">Blue</option>
            <option value="a">Alpha Ch</option>
            <option value="luma">Luma</option>
          </select>

          <button
            type="button"
            onClick={() => setAbWipeEnabled((v) => !v)}
            aria-pressed={abWipeEnabled}
            aria-label="Toggle A/B Split Wipe"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
            style={{
              borderColor: abWipeEnabled ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: abWipeEnabled ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            <Columns2 className="w-3 h-3" />
            <span>A/B</span>
          </button>

          {abWipeEnabled && (
            <input
              type="range"
              aria-label="A/B wipe position"
              min={10}
              max={90}
              value={abWipePct}
              onChange={(e) => setAbWipePct(Number(e.target.value))}
              className="hidden sm:block w-16 accent-violet-500 cursor-pointer"
            />
          )}

          <button
            type="button"
            onClick={() => setRotoEdit((v) => !v)}
            aria-pressed={rotoEdit}
            aria-label="Toggle Roto Bezier Pen"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
            style={{
              borderColor: rotoEdit ? '#f59e0b' : 'var(--ms-border)',
              color: rotoEdit ? '#f59e0b' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            <PenTool className="w-3 h-3" />
            <span>Roto</span>
          </button>

          <label className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
            <span>Exp</span>
            <input
              type="range"
              aria-label="Viewer gain stops"
              min={-2}
              max={2}
              step={0.25}
              value={viewerGain}
              onChange={(e) => setViewerGain(Number(e.target.value))}
              className="w-14 accent-violet-500 cursor-pointer"
            />
          </label>

          <button
            type="button"
            onClick={() => setCheckerVisible(!checkerVisible)}
            aria-pressed={checkerVisible}
            aria-label="Toggle transparency checkerboard"
            className="hidden sm:inline-flex px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
            style={{
              borderColor: checkerVisible ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: checkerVisible ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            Alpha
          </button>
          <button
            type="button"
            onClick={onToggleGrid}
            aria-label="Toggle Viewer Grid"
            aria-pressed={showGrid}
            className="hidden sm:inline-flex p-1.5 rounded-[2px] border cursor-pointer"
            style={{
              borderColor: showGrid ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: showGrid ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleSafeAreas}
            aria-pressed={showSafeAreas}
            aria-label="Toggle safe area guides"
            className="hidden sm:inline-flex px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
            style={{
              borderColor: showSafeAreas ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: showSafeAreas ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
              backgroundColor: 'var(--ms-panel-alt)',
            }}
          >
            Safe
          </button>
          <select
            aria-label="Viewer zoom"
            value={zoomMode}
            onChange={(e) => {
              const v = e.target.value;
              setZoomMode(v === 'fit' ? 'fit' : (Number(v) as 0.5 | 1));
            }}
            className="ms-viewer-select ms-viewer-zoom-select px-2 py-1 rounded-[2px] border text-[11px] font-mono"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: 'var(--ms-border)',
              color: 'var(--ms-text)',
            }}
          >
            <option value="fit">Fit</option>
            <option value="0.5">50%</option>
            <option value="1">100%</option>
          </select>
          <details
            ref={viewerOverflowRef}
            className="ms-viewer-overflow relative sm:hidden shrink-0"
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !event.currentTarget.open) return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              viewerOverflowTriggerRef.current?.focus();
            }}
          >
            <summary
              ref={viewerOverflowTriggerRef}
              aria-label="More viewer tools"
              className="ms-viewer-overflow-trigger flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] border px-2 cursor-pointer list-none"
              style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)', color: 'var(--ms-text)' }}
            >
              Tools
            </summary>
            <div
              className="ms-viewer-overflow-popover absolute right-0 top-full mt-1 z-50 w-56 max-h-[60dvh] overflow-y-auto rounded-[4px] border p-2 flex flex-col gap-2 shadow-xl"
              style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--ms-text-dim)' }}>A/B comparison</span>
                <button type="button" onClick={() => setAbWipeEnabled((v) => !v)} aria-pressed={abWipeEnabled} aria-label="Toggle A/B Split Wipe" className="min-h-[40px] px-3 rounded-[2px] border text-[11px]" style={{ borderColor: abWipeEnabled ? 'var(--ms-accent)' : 'var(--ms-border)', color: abWipeEnabled ? 'var(--ms-accent)' : 'var(--ms-text-muted)' }}>
                  A/B {abWipeEnabled ? 'On' : 'Off'}
                </button>
              </div>
              {abWipeEnabled && (
                <label className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                  <span>Wipe</span>
                  <input type="range" aria-label="A/B wipe position" min={10} max={90} value={abWipePct} onChange={(e) => setAbWipePct(Number(e.target.value))} className="flex-1 accent-violet-500" />
                </label>
              )}
              <button type="button" onClick={() => setRotoEdit((v) => !v)} aria-pressed={rotoEdit} aria-label="Toggle Roto Bezier Pen" className="min-h-[40px] px-3 rounded-[2px] border text-left text-[11px]" style={{ borderColor: rotoEdit ? '#f59e0b' : 'var(--ms-border)', color: rotoEdit ? '#f59e0b' : 'var(--ms-text-muted)' }}>
                Roto / Bezier Pen {rotoEdit ? 'On' : 'Off'}
              </button>
              <label className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
                <span>Exposure</span>
                <input type="range" aria-label="Viewer gain stops" min={-2} max={2} step={0.25} value={viewerGain} onChange={(e) => setViewerGain(Number(e.target.value))} className="flex-1 accent-violet-500" />
              </label>
              <button type="button" onClick={() => setCheckerVisible((v) => !v)} aria-pressed={checkerVisible} aria-label="Toggle transparency checkerboard" className="min-h-[40px] px-3 rounded-[2px] border text-left text-[11px]" style={{ borderColor: checkerVisible ? 'var(--ms-accent)' : 'var(--ms-border)', color: checkerVisible ? 'var(--ms-accent)' : 'var(--ms-text-muted)' }}>
                Transparency checkerboard {checkerVisible ? 'On' : 'Off'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={onToggleGrid} aria-pressed={showGrid} aria-label="Toggle Viewer Grid" className="min-h-[40px] rounded-[2px] border text-[11px]" style={{ borderColor: showGrid ? 'var(--ms-accent)' : 'var(--ms-border)', color: showGrid ? 'var(--ms-accent)' : 'var(--ms-text-muted)' }}>
                  Grid {showGrid ? 'On' : 'Off'}
                </button>
                <button type="button" onClick={onToggleSafeAreas} aria-pressed={showSafeAreas} aria-label="Toggle safe area guides" className="min-h-[40px] rounded-[2px] border text-[11px]" style={{ borderColor: showSafeAreas ? 'var(--ms-accent)' : 'var(--ms-border)', color: showSafeAreas ? 'var(--ms-accent)' : 'var(--ms-text-muted)' }}>
                  Safe {showSafeAreas ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>

      {/* Canvas Viewport Stage */}
      <div ref={viewerStageRef} className="ms-viewer-canvas-stage relative flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto">
        <div
          className={`ms-composition-frame relative rounded-[2px] border shadow-xl overflow-hidden flex items-center justify-center ${
            checkerVisible ? 'ms-checkerboard' : ''
          }`}
          style={{
            borderColor: 'var(--ms-border-strong)',
            transform: zoomMode === 'fit' ? undefined : `scale(${zoomMode})`,
          }}
        >
          <canvas
            ref={canvasRef}
            data-testid="composition-canvas"
            width={canvasW}
            height={canvasH}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerCancel}
            onLostPointerCapture={handleCanvasLostPointerCapture}
            onDoubleClick={handleCanvasDoubleClick}
            onPointerLeave={() => setPixelProbe(null)}
            style={{
              cursor: hoverCursor,
              width: displayCanvasSize.width > 0 ? `${displayCanvasSize.width}px` : undefined,
              height: displayCanvasSize.height > 0 ? `${displayCanvasSize.height}px` : undefined,
            }}
            className="block max-w-full max-h-full w-auto h-auto"
          />

          {inlineTextLayer && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] border shadow-xl" style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-accent)' }}>
              <Type className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ms-accent)' }} />
              <input
                autoFocus
                aria-label="Inline text editor"
                value={inlineTextLayer.text ?? ''}
                onChange={(e) => onUpdateLayer?.(inlineTextLayer.id, { text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    setInlineTextEditId(null);
                  }
                }}
                className="w-48 px-2 py-0.5 rounded-[2px] border text-[11px] outline-none"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
              <button
                type="button"
                onClick={() => setInlineTextEditId(null)}
                className="px-2 py-0.5 rounded-[2px] text-[11px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
              >
                Done
              </button>
            </div>
          )}

          {project.layers.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/45 p-4 text-center">
              <p className="text-[12px] font-medium text-white">Empty Composition</p>
              <p className="text-[11px] text-slate-300 max-w-xs">
                Add a layer or import media to begin compositing.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onAddQuickLayer('text')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Add Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddQuickLayer('shape')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-medium border bg-black/50 text-white cursor-pointer"
                  style={{ borderColor: 'var(--ms-border-strong)' }}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Add Shape</span>
                </button>
                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] text-[11px] font-medium border bg-black/50 text-white cursor-pointer"
                  style={{ borderColor: 'var(--ms-border-strong)' }}
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Import Media</span>
                </button>
              </div>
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
          )}
        </div>
      </div>

      {/* Alight Motion Style Quick Layer Selection & Editing Strip */}
      {selectedLayer && (
        <div
          role="region"
          aria-label={`Selected layer tools for ${selectedLayer.name}`}
          data-testid="selected-layer-context-sheet"
          className={`ms-layer-quickbar ${quickPanel !== 'none' ? 'is-expanded' : ''} border-t px-3 py-1.5 flex flex-col gap-1.5 shrink-0`}
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          <div className="ms-layer-quickbar-main flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="ms-layer-select flex items-center gap-1.5 min-w-0">
              <Layers className="w-4 h-4 shrink-0" style={{ color: 'var(--ms-accent)' }} />
              <span className="ms-layer-sheet-kicker">LAYER</span>
              <select
                aria-label="Quick select layer"
                value={selectedLayer.id}
                onChange={(e) => onSelectLayer(e.target.value || null)}
                className="ms-layer-current-select px-2 py-0.5 rounded-[2px] border text-[11px] font-medium max-w-[160px] truncate"
                style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
              >
                {project.layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {onReorderLayer && (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onReorderLayer(selectedLayer.id, 'up')}
                    aria-label="Move layer forward"
                    className="p-1 rounded-[2px] border cursor-pointer hover:bg-white/5"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReorderLayer(selectedLayer.id, 'down')}
                    aria-label="Move layer backward"
                    className="p-1 rounded-[2px] border cursor-pointer hover:bg-white/5"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="ms-layer-actions flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setQuickPanel(quickPanel === 'move' ? 'none' : 'move')}
                aria-pressed={quickPanel === 'move'}
                aria-controls="ms-layer-panel-move"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                style={{
                  borderColor: quickPanel === 'move' ? 'var(--ms-accent)' : 'var(--ms-border)',
                  color: quickPanel === 'move' ? 'var(--ms-accent)' : 'var(--ms-text)',
                  backgroundColor: 'var(--ms-panel)',
                }}
              >
                <Move className="w-3 h-3" />
                <span>Move & Transform</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickPanel(quickPanel === 'style' ? 'none' : 'style')}
                aria-pressed={quickPanel === 'style'}
                aria-controls="ms-layer-panel-style"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                style={{
                  borderColor: quickPanel === 'style' ? 'var(--ms-accent)' : 'var(--ms-border)',
                  color: quickPanel === 'style' ? 'var(--ms-accent)' : 'var(--ms-text)',
                  backgroundColor: 'var(--ms-panel)',
                }}
              >
                <Palette className="w-3 h-3" />
                <span>{selectedLayer.type === 'text' ? 'Edit Text & Fill' : 'Color & Fill'}</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickPanel(quickPanel === 'border' ? 'none' : 'border')}
                aria-pressed={quickPanel === 'border'}
                aria-controls="ms-layer-panel-border"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                style={{
                  borderColor: quickPanel === 'border' ? 'var(--ms-accent)' : 'var(--ms-border)',
                  color: quickPanel === 'border' ? 'var(--ms-accent)' : 'var(--ms-text)',
                  backgroundColor: 'var(--ms-panel)',
                }}
              >
                <Square className="w-3 h-3" />
                <span>Border & Shadow</span>
              </button>
              {onToggleKeyframe && (
                <button
                  type="button"
                  onClick={() => onToggleKeyframe(selectedLayer.id, 'scale')}
                  aria-label="Add scale keyframe at playhead"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)', color: '#f59e0b' }}
                >
                  <Diamond className="w-3 h-3" />
                  <span>Key</span>
                </button>
              )}
              {onOpenEffectsTab && (
                <button
                  type="button"
                  onClick={onOpenEffectsTab}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>FX ({selectedLayer.effects.length})</span>
                </button>
              )}
              {onDuplicateLayer && (
                <button
                  type="button"
                  onClick={() => onDuplicateLayer(selectedLayer.id)}
                  aria-label="Quick duplicate layer"
                  className="p-1 rounded-[2px] border cursor-pointer"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
              {onDeleteLayer && (
                <button
                  type="button"
                  onClick={() => onDeleteLayer(selectedLayer.id)}
                  aria-label="Quick delete layer"
                  className="p-1 rounded-[2px] border text-rose-400 cursor-pointer"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {quickPanel === 'move' && onUpdateLayerTransform && (
            <div id="ms-layer-panel-move" role="region" aria-label="Move and transform controls" className="ms-layer-detail-panel flex flex-wrap items-center gap-2 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              <button
                type="button"
                onClick={() => onUpdateLayerTransform(selectedLayer.id, { x: 0, y: 0 })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                <Crosshair className="w-3 h-3" />
                <span>Center</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateLayerTransform(selectedLayer.id, {
                    rotation: Math.round((selectedLayer.transform.rotation + 45) * 10) / 10,
                  })
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                <RotateCw className="w-3 h-3" />
                <span>+45°</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateLayerTransform(selectedLayer.id, {
                    x: 0,
                    y: 0,
                    scale: 100,
                    rotation: 0,
                    opacity: 100,
                  })
                }
                className="px-2 py-0.5 rounded-[2px] border cursor-pointer"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
              >
                Reset Transform
              </button>
              <span className="font-mono ml-auto" style={{ color: 'var(--ms-text-muted)' }}>
                Drag corners to scale · Top knob to rotate · Alt+Click for layers underneath
              </span>
            </div>
          )}

          {quickPanel === 'style' && onUpdateLayer && (
            <div id="ms-layer-panel-style" role="region" aria-label="Color and fill controls" className="ms-layer-detail-panel flex flex-wrap items-center gap-2 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              {selectedLayer.type === 'text' && (
                <>
                  <input
                    aria-label="Quick edit text"
                    value={selectedLayer.text ?? ''}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { text: e.target.value })}
                    className="px-2 py-0.5 rounded-[2px] border text-[11px] w-44"
                    style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                  />
                  <label className="flex items-center gap-1">
                    <span style={{ color: 'var(--ms-text-muted)' }}>Size</span>
                    <input
                      type="number"
                      min={12}
                      max={240}
                      value={selectedLayer.fontSize ?? 64}
                      onChange={(e) => onUpdateLayer(selectedLayer.id, { fontSize: Number(e.target.value) })}
                      className="w-14 px-1.5 py-0.5 rounded-[2px] border font-mono"
                      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                    />
                  </label>
                </>
              )}
              {(selectedLayer.type === 'shape' || selectedLayer.type === '3d') && (
                <select
                  aria-label="Quick shape kind"
                  value={selectedLayer.shapeKind ?? 'rounded'}
                  onChange={(e) =>
                    onUpdateLayer(selectedLayer.id, { shapeKind: e.target.value as StudioLayer['shapeKind'] })
                  }
                  className="px-2 py-0.5 rounded-[2px] border text-[11px]"
                  style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
                >
                  <option value="rounded">Rounded Rect</option>
                  <option value="rect">Rectangle</option>
                  <option value="circle">Ellipse</option>
                  <option value="ring">Ring</option>
                  <option value="polygon">Polygon</option>
                </select>
              )}
              <label className="flex items-center gap-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Fill</span>
                <input
                  type="color"
                  aria-label="Quick fill color"
                  value={
                    selectedLayer.fillColor && selectedLayer.fillColor !== 'transparent'
                      ? selectedLayer.fillColor
                      : '#a78bfa'
                  }
                  onChange={(e) => onUpdateLayer(selectedLayer.id, { fillColor: e.target.value })}
                  className="w-7 h-5 rounded-[2px] border cursor-pointer bg-transparent"
                  style={{ borderColor: 'var(--ms-border)' }}
                />
              </label>
              <label className="flex items-center gap-1.5 ml-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Opacity {Math.round(selectedLayer.transform.opacity)}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={selectedLayer.transform.opacity}
                  onChange={(e) => onUpdateLayerTransform?.(selectedLayer.id, { opacity: Number(e.target.value) })}
                  className="w-20 accent-violet-500"
                />
              </label>
            </div>
          )}

          {quickPanel === 'border' && onUpdateLayer && (
            <div id="ms-layer-panel-border" role="region" aria-label="Border and shadow controls" className="ms-layer-detail-panel flex flex-wrap items-center gap-3 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              <label className="flex items-center gap-1.5">
                <span style={{ color: 'var(--ms-text-muted)' }}>Stroke {selectedLayer.strokeWidth ?? 0}px</span>
                <input
                  type="range"
                  aria-label="Quick stroke width"
                  min={0}
                  max={24}
                  value={selectedLayer.strokeWidth ?? 0}
                  onChange={(e) => onUpdateLayer(selectedLayer.id, { strokeWidth: Number(e.target.value) })}
                  className="w-20 accent-violet-500"
                />
              </label>
              <label className="flex items-center gap-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Border Color</span>
                <input
                  type="color"
                  aria-label="Quick stroke color"
                  value={selectedLayer.strokeColor ?? '#a78bfa'}
                  onChange={(e) => onUpdateLayer(selectedLayer.id, { strokeColor: e.target.value })}
                  className="w-7 h-5 rounded-[2px] border cursor-pointer bg-transparent"
                  style={{ borderColor: 'var(--ms-border)' }}
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span style={{ color: 'var(--ms-text-muted)' }}>Shadow {selectedLayer.shadowBlur ?? 0}px</span>
                <input
                  type="range"
                  aria-label="Quick shadow blur"
                  min={0}
                  max={40}
                  value={selectedLayer.shadowBlur ?? 0}
                  onChange={(e) =>
                    onUpdateLayer(selectedLayer.id, {
                      shadowBlur: Number(e.target.value),
                      shadowColor: selectedLayer.shadowColor ?? '#000000',
                    })
                  }
                  className="w-20 accent-violet-500"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* Transport Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 h-12 border-t shrink-0"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <span style={{ color: 'var(--ms-accent)' }} data-testid="playhead-timecode">
            {formatTimecode(currentTime, project.fps)}
          </span>
          <span style={{ color: 'var(--ms-text-dim)' }}>/</span>
          <span style={{ color: 'var(--ms-text-muted)' }}>
            {formatTimecode(project.duration, project.fps)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            aria-label="Previous frame"
            className="p-2 rounded-[2px] border cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: 'var(--ms-border)',
            }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play composition'}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[2px] text-[11px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--ms-accent)',
              color: 'var(--ms-accent-fg)',
            }}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            aria-label="Next frame"
            className="p-2 rounded-[2px] border cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: 'var(--ms-border)',
            }}
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            aria-label="Toggle loop playback"
            aria-pressed={loop}
            className="p-2 rounded-[2px] border cursor-pointer"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: loop ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: loop ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
            }}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
          {rotoEdit ? (
            <span style={{ color: '#f59e0b' }}>Roto Mode: Click canvas to add points</span>
          ) : (
            <>
              <span>{project.fps} fps</span>
              <span>·</span>
              <span>{project.colorSpace}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

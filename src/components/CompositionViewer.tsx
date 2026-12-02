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
  computeRotationAngleDeg,
  computeScaledTransform,
  getLayerBaseBounds,
  getLayersAtPoint,
  hitTestLayerAtPoint,
  hitTestSelectionHandles,
  type TransformHandleKind,
} from '../engine/canvasInteraction';
import { renderFrameViaNativeEngine, type NativeRenderResponse } from '../engine/nativeClient';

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
  onUpdateLayer?: (id: string, patch: Partial<StudioLayer>) => void;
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
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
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
    layerId: string;
    mode: TransformHandleKind;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origScale: number;
    origRotation: number;
    centerCompX: number;
    centerCompY: number;
    startDist: number;
  } | null>(null);

  const drawCanvasRef = useRef<() => void>(() => {});

  // Preload image media assets into HTMLImageElement cache
  useEffect(() => {
    for (const asset of project.media) {
      if (asset.kind === 'image' && !imageCacheRef.current.has(asset.id)) {
        const img = new Image();
        img.src = asset.dataUrl;
        img.onload = () => {
          imageCacheRef.current.set(asset.id, img);
          drawCanvasRef.current();
        };
      }
    }
  }, [project.media]);

  const aspect = project.width / project.height;
  const canvasW = aspect >= 1 ? 720 : Math.round(480 * aspect);
  const canvasH = aspect >= 1 ? Math.round(720 / aspect) : 480;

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

    const visualLayers = [...curProject.layers]
      .reverse()
      .filter((l) => l.type !== 'audio' && l.type !== 'camera' && l.type !== 'light');

    let vignetteStrength = 0;
    let chromaAmount = 0;
    let vhsAmount = 0;
    let halftoneCell = 0;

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

      ctx.save();
      ctx.globalAlpha = effectiveOpacity / 100;

      if (layer.blendMode === 'screen') ctx.globalCompositeOperation = 'screen';
      else if (layer.blendMode === 'multiply') ctx.globalCompositeOperation = 'multiply';
      else if (layer.blendMode === 'overlay') ctx.globalCompositeOperation = 'overlay';
      else if (layer.blendMode === 'add') ctx.globalCompositeOperation = 'lighter';

      const filterParts: string[] = [];
      if (gradeFilter !== 'none') filterParts.push(gradeFilter);
      if (nodeSummary) {
        if (Math.abs(nodeSummary.contrastMul - 1) > 0.01) {
          filterParts.push(`contrast(${nodeSummary.contrastMul.toFixed(3)})`);
        }
        if (Math.abs(nodeSummary.saturateMul - 1) > 0.01) {
          filterParts.push(`saturate(${nodeSummary.saturateMul.toFixed(3)})`);
        }
        if (Math.abs(nodeSummary.brightnessMul - 1) > 0.01) {
          filterParts.push(`brightness(${nodeSummary.brightnessMul.toFixed(3)})`);
        }
        if (nodeSummary.inlineBlurPx > 0.2) {
          filterParts.push(`blur(${(nodeSummary.inlineBlurPx * scaleX).toFixed(1)}px)`);
        }
      }

      let flipX = 1;
      let glowPx = (nodeSummary?.glowPx ?? 0) * scaleX * 1.1;
      let kaleidoSegments = 0;
      if (applyGradeAndFx) {
        for (const fx of layer.effects) {
          if (!fx.enabled) continue;
          if (fx.definitionId === 'org.motionstudio.gaussian_blur') {
            filterParts.push(`blur(${(fx.params.radius ?? 6) * scaleX}px)`);
          } else if (fx.definitionId === 'org.motionstudio.grayscale') {
            filterParts.push(`grayscale(${fx.params.amount ?? 100}%)`);
          } else if (fx.definitionId === 'org.motionstudio.sepia') {
            filterParts.push(`sepia(${fx.params.amount ?? 75}%)`);
          } else if (fx.definitionId === 'org.motionstudio.invert') {
            filterParts.push(`invert(${fx.params.amount ?? 100}%)`);
          } else if (fx.definitionId === 'org.motionstudio.brightness_contrast') {
            filterParts.push(
              `brightness(${fx.params.brightness ?? 100}%) contrast(${fx.params.contrast ?? 100}%)`,
            );
          } else if (fx.definitionId === 'org.motionstudio.glow') {
            glowPx += (fx.params.intensity ?? 10) * scaleX * 1.4;
          } else if (fx.definitionId === 'org.motionstudio.mirror') {
            if ((fx.params.horizontal ?? 1) >= 1) flipX = -1;
          } else if (fx.definitionId === 'org.motionstudio.vignette') {
            vignetteStrength = Math.max(vignetteStrength, (fx.params.strength ?? 45) / 100);
          } else if (fx.definitionId === 'community.pack.film_look') {
            filterParts.push(
              `sepia(${(fx.params.warmth ?? 35) * 0.4}%) contrast(${fx.params.contrast ?? 118}%)`,
            );
          } else if (fx.definitionId === 'chromatic_aberration') {
            chromaAmount = Math.max(chromaAmount, fx.params.amount ?? 0.8);
          } else if (fx.definitionId === 'vhs') {
            vhsAmount = Math.max(vhsAmount, fx.params.amount ?? 0.65);
          } else if (fx.definitionId === 'halftone') {
            halftoneCell = Math.max(halftoneCell, fx.params.cell ?? 6);
          } else if (fx.definitionId === 'kaleidoscope') {
            kaleidoSegments = Math.max(kaleidoSegments, Math.round(fx.params.segments ?? 6));
          } else if (fx.definitionId === 'org.motionstudio.chromakey') {
            filterParts.push(`hue-rotate(8deg) saturate(1.1)`);
          }
        }
      }

      if ('filter' in ctx && filterParts.length > 0) {
        ctx.filter = filterParts.join(' ');
      }

      if ((layer.shadowBlur ?? 0) > 0 && applyGradeAndFx) {
        ctx.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = (layer.shadowBlur ?? 0) * scaleX;
        ctx.shadowOffsetY = (layer.shadowOffsetY ?? 4) * scaleY;
      } else if (glowPx > 0) {
        ctx.shadowColor =
          layer.fillColor && layer.fillColor !== 'transparent' ? layer.fillColor : '#a78bfa';
        ctx.shadowBlur = Math.min(28, glowPx);
      }

      const slideOffsetX =
        layer.transitionIn === 'slide' ? (1 - transProgress) * -cw * 0.35 : 0;

      if (layer.transitionIn === 'wipe' && transProgress < 1) {
        ctx.beginPath();
        ctx.rect(0, 0, cw * transProgress, ch);
        ctx.clip();
      }

      const cx = cw / 2 + t.x * scaleX + slideOffsetX;
      const cy = ch / 2 + t.y * scaleY;
      ctx.translate(cx, cy);
      const nodeRot = nodeSummary?.rotationDeg ?? 0;
      const nodeScale = nodeSummary?.scaleMul ?? 1;
      ctx.rotate(((t.rotation + nodeRot) * Math.PI) / 180);
      const s = (t.scale / 100) * nodeScale;
      const perspX = layer.is3D ? Math.cos((t.rotationY * Math.PI) / 180) : 1;
      const perspY = layer.is3D ? Math.cos((t.rotationX * Math.PI) / 180) : 1;
      ctx.scale(s * flipX * perspX, s * perspY);

      const activeMask = layer.masks.find((m) => m.enabled);
      if (activeMask) {
        ctx.beginPath();
        if (activeMask.shape === 'bezier' && activeMask.points && activeMask.points.length >= 3) {
          activeMask.points.forEach((pt, idx) => {
            const mx = pt.x * ((layer.width ?? 420) * scaleX * 0.5);
            const my = pt.y * ((layer.height ?? 240) * scaleY * 0.5);
            if (idx === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          });
          ctx.closePath();
        } else {
          const mw = (layer.width ?? 420) * scaleX * (activeMask.widthPct / 100);
          const mh = (layer.height ?? 240) * scaleY * (activeMask.heightPct / 100);
          if (activeMask.shape === 'ellipse') {
            ctx.ellipse(0, 0, Math.max(4, mw / 2), Math.max(4, mh / 2), 0, 0, Math.PI * 2);
          } else {
            ctx.rect(-mw / 2, -mh / 2, mw, mh);
          }
        }
        ctx.clip();
      }

      const drawLayerPrimitive = () => {
        if (layer.type === 'text') {
          const fontSize = Math.max(10, (layer.fontSize ?? 64) * scaleX);
          ctx.font = `${layer.fontWeight ?? 700} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if ((layer.strokeWidth ?? 0) > 0 && layer.strokeColor) {
            ctx.lineWidth = (layer.strokeWidth ?? 0) * scaleX * 2;
            ctx.strokeStyle = layer.strokeColor;
            ctx.lineJoin = 'round';
            ctx.strokeText(layer.text || 'Text Layer', 0, 0);
          }
          ctx.fillStyle = layer.fillColor || '#ffffff';
          ctx.fillText(layer.text || 'Text Layer', 0, 0);
        } else if (layer.type === 'shape' || layer.type === '3d') {
          const w = (layer.width ?? 320) * scaleX;
          const h = (layer.height ?? 180) * scaleY;
          const r = Math.min(w / 2, h / 2, (layer.cornerRadius ?? 20) * scaleX);
          const trimStart = clamp(layer.trimStartPct ?? 0, 0, 100) / 100;
          const trimEnd = clamp(layer.trimEndPct ?? 100, 0, 100) / 100;

          ctx.beginPath();
          if (layer.shapeKind === 'circle' || layer.shapeKind === 'ring') {
            const startAng = trimStart * Math.PI * 2 - Math.PI / 2;
            const endAng = trimEnd * Math.PI * 2 - Math.PI / 2;
            if (endAng > startAng) {
              ctx.ellipse(0, 0, w / 2, h / 2, 0, startAng, endAng);
            }
          } else if (layer.shapeKind === 'polygon') {
            const sides = 6;
            for (let i = 0; i < sides; i++) {
              const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
              const px = Math.cos(a) * (w / 2);
              const py = Math.sin(a) * (h / 2);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          } else if (layer.shapeKind === 'rounded') {
            ctx.roundRect(-w / 2, -h / 2, w, h, r);
          } else {
            ctx.rect(-w / 2, -h / 2, w, h);
          }

          if (layer.fillColor && layer.fillColor !== 'transparent') {
            ctx.fillStyle = layer.fillColor;
            ctx.fill();
          }
          if (layer.strokeWidth && layer.strokeWidth > 0 && layer.strokeColor) {
            ctx.lineWidth = layer.strokeWidth * scaleX;
            ctx.strokeStyle = layer.strokeColor;
            if (trimEnd - trimStart < 0.99 && layer.shapeKind !== 'circle' && layer.shapeKind !== 'ring') {
              const perim = 2 * (w + h);
              ctx.setLineDash([perim * Math.max(0.01, trimEnd - trimStart), perim]);
              ctx.lineDashOffset = -perim * trimStart;
            }
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else if (layer.type === 'image' && layer.mediaId) {
          const img = imageCacheRef.current.get(layer.mediaId);
          const w = (layer.width ?? 480) * scaleX;
          const h = (layer.height ?? 270) * scaleY;
          if (img && img.complete) {
            ctx.drawImage(img, -w / 2, -h / 2, w, h);
          } else {
            ctx.fillStyle = '#27273a';
            ctx.fillRect(-w / 2, -h / 2, w, h);
          }
        } else if (layer.type === 'adjustment') {
          ctx.fillStyle = 'rgba(167, 139, 250, 0.08)';
          ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
        }
      };

      if (kaleidoSegments >= 3) {
        for (let seg = 0; seg < kaleidoSegments; seg++) {
          ctx.save();
          ctx.rotate((seg / kaleidoSegments) * Math.PI * 2);
          ctx.scale(seg % 2 === 0 ? 0.65 : -0.65, 0.65);
          drawLayerPrimitive();
          ctx.restore();
        }
      } else {
        drawLayerPrimitive();
      }

      ctx.restore();
    }

    if (applyGradeAndFx) {
      if (chromaAmount > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.32, chromaAmount * 0.16);
        ctx.fillStyle = 'rgba(255, 60, 120, 0.28)';
        ctx.fillRect(chromaAmount * 3, 0, cw, ch);
        ctx.fillStyle = 'rgba(40, 210, 255, 0.25)';
        ctx.fillRect(-chromaAmount * 3, 0, cw, ch);
        ctx.restore();
      }

      if (vhsAmount > 0.05) {
        ctx.save();
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.14, vhsAmount * 0.09)})`;
        for (let sy = 0; sy < ch; sy += 4) {
          ctx.fillRect(0, sy, cw, 1);
        }
        const barY = ((curTime * 90) % ch);
        ctx.fillStyle = `rgba(180,220,255,${Math.min(0.22, vhsAmount * 0.18)})`;
        ctx.fillRect(0, barY, cw, 5);
        ctx.restore();
      }

      if (halftoneCell > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        const step = Math.max(4, halftoneCell * 1.4);
        for (let hx = 0; hx < cw; hx += step) {
          for (let hy = 0; hy < ch; hy += step) {
            ctx.beginPath();
            ctx.arc(hx, hy, 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      if (vignetteStrength > 0) {
        const grad = ctx.createRadialGradient(cw / 2, ch / 2, cw * 0.2, cw / 2, ch / 2, cw * 0.65);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vignetteStrength)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cw, ch);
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
        l.effects.some((fx) =>
          ['chromatic_aberration', 'vhs', 'halftone', 'kaleidoscope'].includes(fx.definitionId),
        ),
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

        // Top Rotation Lollipop Stem + Circular Handle
        const stemTopY = -shH - 22;
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -shH);
        ctx.lineTo(0, stemTopY);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, stemTopY, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0f0f16';
        ctx.fill();
        ctx.lineWidth = 2;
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
          ctx.lineWidth = 1.5;
          ctx.fillRect(px - 4.5, py - 4.5, 9, 9);
          ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
        }

        // Center Anchor Point Crosshair
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#a78bfa';
        ctx.fill();
        ctx.strokeStyle = '#0f0f16';
        ctx.lineWidth = 1.2;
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
          if (!nativePumpRef.current.mounted) return;
          if (res.ok && res.framePngDataUrl) {
            nativePumpRef.current.onData?.(res);
            const img = new Image();
            img.src = res.framePngDataUrl;
            img.onload = () => {
              if (!nativePumpRef.current.mounted) return;
              nativeFrameRef.current = { version: req.version, img };
              drawCanvasRef.current();
            };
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
    return {
      px: ((clientX - rect.left) / rect.width) * project.width - project.width / 2,
      py: ((clientY - rect.top) / rect.height) * project.height - project.height / 2,
    };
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
                id: `msk_roto_${Date.now()}`,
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
    const handleRadiusComp = Math.max(30, (project.width / Math.max(300, canvas.getBoundingClientRect().width)) * 18);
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
          layerId: selectedLayer.id,
          mode: handleHit,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: selectedLayer.transform.x,
          origY: selectedLayer.transform.y,
          origScale: selectedLayer.transform.scale,
          origRotation: selectedLayer.transform.rotation,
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
        layerId: hit.id,
        mode: 'move',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: hit.transform.x,
        origY: hit.transform.y,
        origScale: hit.transform.scale,
        origRotation: hit.transform.rotation,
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

    const { px, py } = toCompCoords(e.clientX, e.clientY);
    const drag = dragRef.current;
    if (!drag) {
      const sel = project.layers.find((l) => l.id === selectedLayerId);
      if (sel && !rotoEdit) {
        const handleRadiusComp = Math.max(30, (project.width / Math.max(300, rect.width)) * 18);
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

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && canvasRef.current && canvasRef.current.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragHudText(null);
  };

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? null;
  const inlineTextLayer = inlineTextEditId
    ? project.layers.find((l) => l.id === inlineTextEditId) ?? null
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      {/* Viewer Header */}
      <div
        className="flex items-center justify-between gap-2 px-3 h-10 border-b shrink-0 text-xs overflow-x-auto"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          <span className="font-semibold">Composition</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
            {project.width}×{project.height}
          </span>
          {pixelProbe && (
            <span className="hidden 2xl:inline font-mono text-[10px] tabular-nums" style={{ color: 'var(--ms-text-dim)' }}>
              · {pixelProbe.x},{pixelProbe.y} rgb({pixelProbe.r},{pixelProbe.g},{pixelProbe.b})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Viewer color channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as ViewerChannel)}
            className="px-2 py-1 rounded border text-[11px] font-mono uppercase"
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
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap"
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
              className="w-16 accent-violet-500 cursor-pointer"
            />
          )}

          <button
            type="button"
            onClick={() => setRotoEdit((v) => !v)}
            aria-pressed={rotoEdit}
            aria-label="Toggle Roto Bezier Pen"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap"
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
            className="px-2 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap"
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
            className="p-1.5 rounded border cursor-pointer"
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
            className="px-2 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap"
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
            className="px-2 py-1 rounded border text-[11px] font-mono"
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
        </div>
      </div>

      {/* Canvas Viewport Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto">
        <div
          className={`relative rounded border shadow-xl overflow-hidden flex items-center justify-center ${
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
            onDoubleClick={handleCanvasDoubleClick}
            onPointerLeave={() => setPixelProbe(null)}
            style={{ cursor: hoverCursor }}
            className="block max-w-full max-h-[38vh] lg:max-h-[44vh] w-auto h-auto"
          />

          {inlineTextLayer && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border shadow-xl" style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-accent)' }}>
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
                className="w-48 px-2 py-0.5 rounded border text-xs outline-none"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              />
              <button
                type="button"
                onClick={() => setInlineTextEditId(null)}
                className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
              >
                Done
              </button>
            </div>
          )}

          {project.layers.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/45 p-4 text-center">
              <p className="text-sm font-medium text-white">Empty Composition</p>
              <p className="text-xs text-slate-300 max-w-xs">
                Add a layer or import media to begin compositing.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onAddQuickLayer('text')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Add Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddQuickLayer('shape')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border bg-black/50 text-white cursor-pointer"
                  style={{ borderColor: 'var(--ms-border-strong)' }}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Add Shape</span>
                </button>
                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border bg-black/50 text-white cursor-pointer"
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
          aria-label="Selected layer quick actions"
          className="border-t px-3 py-1.5 flex flex-col gap-1.5 shrink-0"
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ms-accent)' }} />
              <select
                aria-label="Quick select layer"
                value={selectedLayer.id}
                onChange={(e) => onSelectLayer(e.target.value || null)}
                className="px-2 py-0.5 rounded border text-xs font-medium max-w-[160px] truncate"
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
                    className="p-1 rounded border cursor-pointer hover:bg-white/5"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReorderLayer(selectedLayer.id, 'down')}
                    aria-label="Move layer backward"
                    className="p-1 rounded border cursor-pointer hover:bg-white/5"
                    style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setQuickPanel(quickPanel === 'move' ? 'none' : 'move')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer"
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
                  className="p-1 rounded border cursor-pointer"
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
                  className="p-1 rounded border text-rose-400 cursor-pointer"
                  style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel)' }}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {quickPanel === 'move' && onUpdateLayerTransform && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              <button
                type="button"
                onClick={() => onUpdateLayerTransform(selectedLayer.id, { x: 0, y: 0 })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer"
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
                className="px-2 py-0.5 rounded border cursor-pointer"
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
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              {selectedLayer.type === 'text' && (
                <>
                  <input
                    aria-label="Quick edit text"
                    value={selectedLayer.text ?? ''}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { text: e.target.value })}
                    className="px-2 py-0.5 rounded border text-xs w-44"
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
                      className="w-14 px-1.5 py-0.5 rounded border font-mono"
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
                  className="px-2 py-0.5 rounded border text-xs"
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
                  className="w-7 h-5 rounded border cursor-pointer bg-transparent"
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
            <div className="flex flex-wrap items-center gap-3 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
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
                  className="w-7 h-5 rounded border cursor-pointer bg-transparent"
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
        <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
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
            className="p-2 rounded-md border cursor-pointer hover:opacity-90"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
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
            className="p-2 rounded-md border cursor-pointer hover:opacity-90"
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
            className="p-2 rounded-md border cursor-pointer"
            style={{
              backgroundColor: 'var(--ms-panel-alt)',
              borderColor: loop ? 'var(--ms-accent)' : 'var(--ms-border)',
              color: loop ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
            }}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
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

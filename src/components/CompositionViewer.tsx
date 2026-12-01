import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Grid,
  ImagePlus,
  Pause,
  Play,
  Repeat,
  Square,
  Type,
} from 'lucide-react';
import type { MediaAsset, MotionProject, StudioLayer } from '../engine/types';
import {
  buildColorGradeFilter,
  evaluateLayerTransform,
  formatTimecode,
  isLayerActiveAtTime,
} from '../engine/interpolator';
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
  });
  overlayStateRef.current = {
    project,
    currentTime,
    selectedLayerId,
    showGrid,
    showSafeAreas,
    checkerVisible,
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
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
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

  drawCanvasRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const {
      project: curProject,
      currentTime: curTime,
      selectedLayerId: curSelectedId,
      showGrid: curShowGrid,
      showSafeAreas: curShowSafeAreas,
      checkerVisible: curChecker,
    } = overlayStateRef.current;

    const cw = canvas.width;
    const ch = canvas.height;
    const scaleX = cw / curProject.width;
    const scaleY = ch / curProject.height;

    ctx.clearRect(0, 0, cw, ch);

    const nativeFrame = nativeFrameRef.current;
    const hasExactNative =
      nativeFrame !== null && nativeFrame.version === renderVersionRef.current;

    if (hasExactNative && nativeFrame) {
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

      const anySolo = curProject.layers.some((l) => l.solo && l.type !== 'audio');
      const gradeFilter = buildColorGradeFilter(curProject.colorGrade);

      const visualLayers = [...curProject.layers]
        .reverse()
        .filter((l) => l.type !== 'audio' && l.type !== 'camera' && l.type !== 'light');

      let vignetteStrength = 0;

      for (const layer of visualLayers) {
        if (anySolo && !layer.solo) continue;
        if (!isLayerActiveAtTime(layer, curTime)) continue;

        const t = evaluateLayerTransform(layer, curTime);
        if (t.opacity <= 0.1) continue;

        ctx.save();
        ctx.globalAlpha = t.opacity / 100;

        if (layer.blendMode === 'screen') ctx.globalCompositeOperation = 'screen';
        else if (layer.blendMode === 'multiply') ctx.globalCompositeOperation = 'multiply';
        else if (layer.blendMode === 'overlay') ctx.globalCompositeOperation = 'overlay';
        else if (layer.blendMode === 'add') ctx.globalCompositeOperation = 'lighter';

        const filterParts: string[] = [gradeFilter];
        let flipX = 1;
        let glowPx = 0;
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
            glowPx = (fx.params.intensity ?? 10) * scaleX * 1.4;
          } else if (fx.definitionId === 'org.motionstudio.mirror') {
            if ((fx.params.horizontal ?? 1) >= 1) flipX = -1;
          } else if (fx.definitionId === 'org.motionstudio.vignette') {
            vignetteStrength = Math.max(vignetteStrength, (fx.params.strength ?? 45) / 100);
          } else if (fx.definitionId === 'community.pack.film_look') {
            filterParts.push(
              `sepia(${(fx.params.warmth ?? 35) * 0.4}%) contrast(${fx.params.contrast ?? 118}%)`,
            );
          }
        }

        if ('filter' in ctx) {
          ctx.filter = filterParts.join(' ');
        }

        if (glowPx > 0) {
          ctx.shadowColor = layer.fillColor || '#a78bfa';
          ctx.shadowBlur = glowPx;
        }

        const cx = cw / 2 + t.x * scaleX;
        const cy = ch / 2 + t.y * scaleY;
        ctx.translate(cx, cy);
        ctx.rotate((t.rotation * Math.PI) / 180);
        const s = t.scale / 100;
        const perspX = layer.is3D ? Math.cos((t.rotationY * Math.PI) / 180) : 1;
        const perspY = layer.is3D ? Math.cos((t.rotationX * Math.PI) / 180) : 1;
        ctx.scale(s * flipX * perspX, s * perspY);

        const activeMask = layer.masks.find((m) => m.enabled);
        if (activeMask) {
          const mw = (layer.width ?? 420) * scaleX * (activeMask.widthPct / 100);
          const mh = (layer.height ?? 240) * scaleY * (activeMask.heightPct / 100);
          ctx.beginPath();
          if (activeMask.shape === 'ellipse') {
            ctx.ellipse(0, 0, Math.max(4, mw / 2), Math.max(4, mh / 2), 0, 0, Math.PI * 2);
          } else {
            ctx.rect(-mw / 2, -mh / 2, mw, mh);
          }
          ctx.clip();
        }

        if (layer.type === 'text') {
          const fontSize = Math.max(10, (layer.fontSize ?? 64) * scaleX);
          ctx.font = `${layer.fontWeight ?? 700} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = layer.fillColor || '#ffffff';
          ctx.fillText(layer.text || 'Text Layer', 0, 0);
        } else if (layer.type === 'shape' || layer.type === '3d') {
          const w = (layer.width ?? 320) * scaleX;
          const h = (layer.height ?? 180) * scaleY;
          const r = Math.min(w / 2, h / 2, (layer.cornerRadius ?? 20) * scaleX);

          ctx.beginPath();
          if (layer.shapeKind === 'circle' || layer.shapeKind === 'ring') {
            ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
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
            ctx.stroke();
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

    // Selection bounding box & handles always drawn crisp over C++ or preview frame
    if (curSelectedId) {
      const selectedLayer = curProject.layers.find((l) => l.id === curSelectedId);
      if (
        selectedLayer &&
        selectedLayer.type !== 'audio' &&
        selectedLayer.type !== 'camera' &&
        selectedLayer.type !== 'light' &&
        isLayerActiveAtTime(selectedLayer, curTime)
      ) {
        const t = evaluateLayerTransform(selectedLayer, curTime);
        const s = t.scale / 100;
        const perspX = selectedLayer.is3D ? Math.cos((t.rotationY * Math.PI) / 180) : 1;
        const perspY = selectedLayer.is3D ? Math.cos((t.rotationX * Math.PI) / 180) : 1;
        const bw = (selectedLayer.type === 'text' ? 480 : selectedLayer.width ?? 320) * scaleX;
        const bh = (selectedLayer.type === 'text' ? 120 : selectedLayer.height ?? 180) * scaleY;

        ctx.save();
        ctx.translate(cw / 2 + t.x * scaleX, ch / 2 + t.y * scaleY);
        ctx.rotate((t.rotation * Math.PI) / 180);
        ctx.scale(s * perspX, s * perspY);
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff';
        const pts = [
          [-bw / 2, -bh / 2],
          [bw / 2, -bh / 2],
          [-bw / 2, bh / 2],
          [bw / 2, bh / 2],
        ];
        for (const [px, py] of pts) {
          ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
        }
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#a78bfa';
        ctx.fill();
        ctx.restore();
      }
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

  // Track mount status for async native render callbacks
  useEffect(() => {
    nativePumpRef.current.mounted = true;
    return () => {
      nativePumpRef.current.mounted = false;
    };
  }, []);

  // Trigger native C++17 frame render whenever composition content/time/dimensions change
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

  // Draw active composition frame + interactive overlays
  useEffect(() => {
    drawCanvasRef.current();
  }, [project, currentTime, selectedLayerId, showGrid, showSafeAreas, checkerVisible, canvasW, canvasH]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * project.width - project.width / 2;
    const py = ((e.clientY - rect.top) / rect.height) * project.height - project.height / 2;

    // Hit-test topmost active layer
    const hit = project.layers.find((l) => {
      if (!isLayerActiveAtTime(l, currentTime) || l.locked || l.type === 'audio') return false;
      const t = evaluateLayerTransform(l, currentTime);
      const halfW = (l.type === 'text' ? 280 : (l.width ?? 320) / 2) * (t.scale / 100);
      const halfH = (l.type === 'text' ? 70 : (l.height ?? 180) / 2) * (t.scale / 100);
      return Math.abs(px - t.x) <= halfW && Math.abs(py - t.y) <= halfH;
    });

    if (hit) {
      onSelectLayer(hit.id);
      const t = evaluateLayerTransform(hit, currentTime);
      dragRef.current = {
        layerId: hit.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: t.x,
        origY: t.y,
      };
      canvas.setPointerCapture(e.pointerId);
    } else {
      onSelectLayer(null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dx = ((e.clientX - drag.startClientX) / rect.width) * project.width;
    const dy = ((e.clientY - drag.startClientY) / rect.height) * project.height;
    onUpdateLayerPosition(drag.layerId, Math.round(drag.origX + dx), Math.round(drag.origY + dy));
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && canvasRef.current) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      {/* Viewer Header */}
      <div
        className="flex items-center justify-between gap-3 px-3 h-10 border-b shrink-0 text-xs"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border)',
        }}
      >
        <div className="flex items-center gap-2">
          <span className="font-semibold">Composition</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--ms-text-muted)' }}>
            {project.width}×{project.height}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
            className="block max-w-full max-h-[42vh] lg:max-h-[48vh] w-auto h-auto cursor-crosshair"
          />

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

      {/* Transport Bar (clean dark bar, zero decorative blue belt) */}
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
          <span>{project.fps} fps</span>
          <span>·</span>
          <span>{project.colorSpace}</span>
        </div>
      </div>
    </div>
  );
};

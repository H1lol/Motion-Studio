import type { LayerTransform, MotionProject, StudioLayer } from './types';
import {
  clamp,
  isLayerActiveAtTime,
  resolveLayerTransformWithHierarchy,
} from './interpolator';

/**
 * Pixel inspection is a specialist desktop affordance, not part of phone touch
 * interaction. Keep the expensive canvas readback disabled where its readout is
 * hidden and for touch pointers on any viewport.
 */
export function shouldSamplePixelProbe(
  viewportWidth: number,
  pointerType: string,
  minViewportWidth = 1536,
): boolean {
  return Number.isFinite(viewportWidth) &&
    Number.isFinite(minViewportWidth) &&
    minViewportWidth > 0 &&
    viewportWidth >= minViewportWidth &&
    (pointerType === 'mouse' || pointerType === 'pen');
}

export interface ClientRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Convert a desired screen-space handle radius into composition coordinates.
 * The returned radius scales inversely with viewer zoom so touch targets stay
 * visually consistent while the composition is zoomed in or out.
 */
export function getSelectionHandleRadiusComp(
  compositionWidth: number,
  viewportWidth: number,
  targetScreenRadius = 18,
): number {
  if (
    !Number.isFinite(compositionWidth) ||
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(targetScreenRadius) ||
    compositionWidth <= 0 ||
    viewportWidth <= 0 ||
    targetScreenRadius <= 0
  ) {
    return 38;
  }
  return (compositionWidth / viewportWidth) * targetScreenRadius;
}

/**
 * Choose a bounded integer backing-store size for a composition.
 *
 * The longer edge is capped to keep the preview canvas inexpensive while
 * deriving both dimensions from the same scale. This avoids separate
 * width/height heuristics drifting away from the source composition ratio.
 */
export function getCompositionRenderSize(
  compositionWidth: number,
  compositionHeight: number,
  maxLongEdge = 720,
): { width: number; height: number } {
  if (
    ![compositionWidth, compositionHeight, maxLongEdge].every(Number.isFinite) ||
    compositionWidth <= 0 ||
    compositionHeight <= 0 ||
    maxLongEdge <= 0
  ) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(1, maxLongEdge / Math.max(compositionWidth, compositionHeight));
  return {
    width: Math.max(1, Math.round(compositionWidth * scale)),
    height: Math.max(1, Math.round(compositionHeight * scale)),
  };
}

/**
 * Convert a desired CSS-pixel overlay size into intrinsic canvas units.
 * This keeps selection gizmos legible at responsive fit sizes and manual zoom.
 */
export function getCanvasOverlayScale(canvasWidth: number, clientWidth: number): number {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(clientWidth) ||
    canvasWidth <= 0 ||
    clientWidth <= 0
  ) {
    return 1;
  }
  return canvasWidth / clientWidth;
}

/**
 * Fit a composition inside the viewer's measured content box without
 * distorting its aspect ratio. Zero-sized layouts return a safe zero size.
 */
export function fitCompositionToViewport(
  compositionWidth: number,
  compositionHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { width: number; height: number } {
  if (
    ![compositionWidth, compositionHeight, viewportWidth, viewportHeight].every(Number.isFinite) ||
    compositionWidth <= 0 ||
    compositionHeight <= 0 ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(viewportWidth / compositionWidth, viewportHeight / compositionHeight);
  return {
    width: Math.floor(compositionWidth * scale),
    height: Math.floor(compositionHeight * scale),
  };
}

/** Map a browser client point into centered composition coordinates. */
export function clientPointToComposition(
  clientX: number,
  clientY: number,
  rect: ClientRectLike,
  compositionWidth: number,
  compositionHeight: number,
): { px: number; py: number } {
  if (
    ![clientX, clientY, rect.left, rect.top, rect.width, rect.height, compositionWidth, compositionHeight].every(Number.isFinite) ||
    rect.width <= 0 || rect.height <= 0 || compositionWidth <= 0 || compositionHeight <= 0
  ) {
    return { px: 0, py: 0 };
  }
  return {
    px: ((clientX - rect.left) / rect.width) * compositionWidth - compositionWidth / 2,
    py: ((clientY - rect.top) / rect.height) * compositionHeight - compositionHeight / 2,
  };
}

export type TransformHandleKind =
  | 'move'
  | 'rotate'
  | 'scale-nw'
  | 'scale-ne'
  | 'scale-sw'
  | 'scale-se';

export interface LayerBounds {
  width: number;
  height: number;
}

export function getLayerBaseBounds(layer: StudioLayer): LayerBounds {
  if (layer.type === 'text') {
    const textLen = Math.max(4, (layer.text ?? 'Text Layer').length);
    const fontSize = layer.fontSize ?? 64;
    const estW = clamp(textLen * fontSize * 0.62, 180, 1400);
    const estH = clamp(fontSize * 1.45, 72, 420);
    return { width: estW, height: estH };
  }
  return {
    width: Math.max(40, layer.width ?? 320),
    height: Math.max(40, layer.height ?? 180),
  };
}

/**
 * Converts a point in composition coordinates (centered at 0,0) into
 * the layer's local unscaled, unrotated coordinate space.
 */
export function worldPointToLayerLocal(
  px: number,
  py: number,
  t: LayerTransform,
  is3D = false,
): { x: number; y: number } {
  const dx = px - t.x;
  const dy = py - t.y;
  const rad = (-t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;

  const s = Math.max(0.05, t.scale / 100);
  const perspX = is3D ? Math.max(0.15, Math.abs(Math.cos((t.rotationY * Math.PI) / 180))) : 1;
  const perspY = is3D ? Math.max(0.15, Math.abs(Math.cos((t.rotationX * Math.PI) / 180))) : 1;

  return {
    x: rx / (s * perspX),
    y: ry / (s * perspY),
  };
}

/**
 * Finds all active selectable layers containing composition coordinate (px, py)
 * in top-to-bottom stacking order.
 */
export function getLayersAtPoint(
  layers: StudioLayer[],
  time: number,
  px: number,
  py: number,
  project?: MotionProject,
): StudioLayer[] {
  const matches: StudioLayer[] = [];
  for (const layer of layers) {
    if (
      !isLayerActiveAtTime(layer, time) ||
      layer.locked ||
      layer.type === 'audio' ||
      layer.type === 'camera' ||
      layer.type === 'light' ||
      layer.type === 'null'
    ) {
      continue;
    }
    const t = resolveLayerTransformWithHierarchy(layer, time, layers, project);
    const local = worldPointToLayerLocal(px, py, t, layer.is3D);
    const { width, height } = getLayerBaseBounds(layer);
    const pad = 16; // comfortable selection tolerance in comp pixels
    if (
      Math.abs(local.x) <= width / 2 + pad &&
      Math.abs(local.y) <= height / 2 + pad
    ) {
      matches.push(layer);
    }
  }
  return matches;
}

/**
 * Alight Motion style tap selection: picks the topmost layer under point, or
 * when cycling on overlapping stacked layers (cycle=true), advances to the next
 * layer underneath the currently selected one.
 */
export function hitTestLayerAtPoint(
  layers: StudioLayer[],
  time: number,
  px: number,
  py: number,
  project?: MotionProject,
  options?: { selectedLayerId?: string | null; cycleOverlapping?: boolean },
): StudioLayer | null {
  const matches = getLayersAtPoint(layers, time, px, py, project);
  if (matches.length === 0) return null;

  if (options?.cycleOverlapping && options.selectedLayerId && matches.length > 1) {
    const curIdx = matches.findIndex((m) => m.id === options.selectedLayerId);
    if (curIdx >= 0) {
      return matches[(curIdx + 1) % matches.length];
    }
  }
  return matches[0];
}

/**
 * Checks whether composition coordinate (px, py) hits one of the selected layer's
 * interactive gizmo handles (rotate lollipop, 4 corners, or move region).
 */
export function hitTestSelectionHandles(
  layer: StudioLayer,
  time: number,
  px: number,
  py: number,
  layers: StudioLayer[],
  project?: MotionProject,
  handleCompRadius = 38,
): TransformHandleKind | null {
  if (!isLayerActiveAtTime(layer, time) || layer.locked || layer.type === 'audio') {
    return null;
  }
  const t = resolveLayerTransformWithHierarchy(layer, time, layers, project);
  const { width, height } = getLayerBaseBounds(layer);
  const s = Math.max(0.05, t.scale / 100);
  const halfW = width / 2;
  const halfH = height / 2;

  // Test in rotated (but unscaled) space so handle screen sizes remain constant!
  const dx = px - t.x;
  const dy = py - t.y;
  const rad = (-t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;

  const perspX = layer.is3D ? Math.cos((t.rotationY * Math.PI) / 180) : 1;
  const perspY = layer.is3D ? Math.cos((t.rotationX * Math.PI) / 180) : 1;
  const shW = halfW * s * perspX;
  const shH = halfH * s * perspY;

  const stemDist = Math.max(38, handleCompRadius * 1.45);
  const rotX = 0;
  const rotY = -shH - stemDist;
  if (Math.hypot(rx - rotX, ry - rotY) <= handleCompRadius) {
    return 'rotate';
  }

  const corners: [TransformHandleKind, number, number][] = [
    ['scale-nw', -shW, -shH],
    ['scale-ne', shW, -shH],
    ['scale-sw', -shW, shH],
    ['scale-se', shW, shH],
  ];
  for (const [kind, cx, cy] of corners) {
    if (Math.hypot(rx - cx, ry - cy) <= handleCompRadius) {
      return kind;
    }
  }

  if (Math.abs(rx) <= shW + 16 && Math.abs(ry) <= shH + 16) {
    return 'move';
  }
  return null;
}

export function computeScaledTransform(
  origScale: number,
  startDist: number,
  currentDist: number,
): number {
  if (startDist < 8) return origScale;
  const ratio = currentDist / startDist;
  return clamp(Math.round(origScale * ratio * 10) / 10, 10, 500);
}

export function computeRotationAngleDeg(
  centerX: number,
  centerY: number,
  pointerX: number,
  pointerY: number,
  snap15Deg = false,
): number {
  const rad = Math.atan2(pointerY - centerY, pointerX - centerX);
  // Handle is at top (-90 deg), so +90 aligns top handle -> 0 degrees
  let deg = (rad * 180) / Math.PI + 90;
  while (deg > 180) deg -= 360;
  while (deg < -180) deg += 360;
  if (snap15Deg) {
    deg = Math.round(deg / 15) * 15;
  }
  return Math.round(deg * 10) / 10;
}

export function computeTimelineTickStep(duration: number): number {
  if (duration <= 14) return 1;
  if (duration <= 32) return 2;
  if (duration <= 80) return 5;
  if (duration <= 180) return 10;
  return 30;
}

export function generateTimelineTicks(duration: number): number[] {
  const safeDur = Math.max(1, duration);
  const step = computeTimelineTickStep(safeDur);
  const ticks: number[] = [];
  for (let s = 0; s <= safeDur + 1e-6; s += step) {
    ticks.push(Math.round(s * 100) / 100);
  }
  const roundedDur = Math.round(safeDur * 10) / 10;
  if (ticks[ticks.length - 1] < roundedDur) {
    ticks.push(roundedDur);
  }
  return ticks;
}

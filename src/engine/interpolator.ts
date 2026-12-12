import type {
  ColorGradeSettings,
  GraphEdge,
  GraphNode,
  InterpolationType,
  Keyframe,
  KeyframeProperty,
  LayerTransform,
  MotionProject,
  StudioLayer,
} from './types';
import { evaluateExpression } from './expressions';

export interface LookLutDef {
  id: string;
  name: string;
  contrastMul: number;
  saturateMul: number;
  hueShiftDeg: number;
  sepiaAdd: number;
  brightnessMul: number;
}

export const LOOK_LUTS: LookLutDef[] = [
  { id: 'none', name: 'None (Linear)', contrastMul: 1, saturateMul: 1, hueShiftDeg: 0, sepiaAdd: 0, brightnessMul: 1 },
  { id: 'teal_orange', name: 'Teal & Orange', contrastMul: 1.12, saturateMul: 1.18, hueShiftDeg: -6, sepiaAdd: 0.08, brightnessMul: 1.02 },
  { id: 'warm_film', name: 'Warm Film 2383', contrastMul: 1.08, saturateMul: 1.06, hueShiftDeg: 4, sepiaAdd: 0.18, brightnessMul: 1.03 },
  { id: 'cool_noir', name: 'Cool Noir', contrastMul: 1.24, saturateMul: 0.68, hueShiftDeg: 12, sepiaAdd: 0, brightnessMul: 0.94 },
  { id: 'bleach_bypass', name: 'Bleach Bypass', contrastMul: 1.32, saturateMul: 0.48, hueShiftDeg: 0, sepiaAdd: 0.04, brightnessMul: 0.96 },
  { id: 'fade_matte', name: 'Fade Matte', contrastMul: 0.88, saturateMul: 0.84, hueShiftDeg: 2, sepiaAdd: 0.1, brightnessMul: 1.06 },
  { id: 'vivid_punch', name: 'Vivid Punch', contrastMul: 1.16, saturateMul: 1.38, hueShiftDeg: -2, sepiaAdd: 0, brightnessMul: 1.04 },
];

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function applyEasing(t: number, mode: InterpolationType): number {
  const u = clamp(t, 0, 1);
  switch (mode) {
    case 'hold':
      return 0;
    case 'linear':
      return u;
    case 'easeIn':
      return u * u * u;
    case 'easeOut': {
      const inv = 1 - u;
      return 1 - inv * inv * inv;
    }
    case 'bezier':
      // Smooth cubic ease-in-out
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    default:
      return u;
  }
}

export function evaluateKeyframeTrack(
  keyframes: Keyframe[] | undefined,
  time: number,
  fallbackValue: number,
): number {
  if (!keyframes || keyframes.length === 0) {
    return fallbackValue;
  }

  const sorted = [...keyframes].sort((a, b) => a.time - b.time);

  if (time <= sorted[0].time) {
    return sorted[0].value;
  }
  const last = sorted[sorted.length - 1];
  if (time >= last.time) {
    return last.value;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time;
      if (span <= 1e-6) return b.value;
      if (a.interpolation === 'hold') return a.value;
      const ratio = (time - a.time) / span;
      const eased = applyEasing(ratio, a.interpolation);
      return a.value + (b.value - a.value) * eased;
    }
  }

  return fallbackValue;
}

export function evaluateLayerTransform(
  layer: StudioLayer,
  time: number,
  project?: Pick<MotionProject, 'duration' | 'fps'>,
  layerIndex = 0,
): LayerTransform {
  const speed = layer.speed ?? 1;
  const localTime = layer.startTime + (time - layer.startTime) * speed;
  const base = layer.transform;
  const duration = project?.duration ?? Math.max(1, layer.duration);
  const fps = project?.fps ?? 30;
  const frame = Math.round(localTime * fps);

  const evalProp = (prop: KeyframeProperty, fallback: number): number => {
    const kfVal = evaluateKeyframeTrack(layer.keyframes[prop], localTime, fallback);
    const expr = layer.expressions?.[prop];
    if (expr && expr.trim()) {
      const res = evaluateExpression(expr, {
        time: localTime,
        value: kfVal,
        duration,
        fps,
        frame,
        index: layerIndex,
      });
      if (res.ok) return res.value;
    }
    return kfVal;
  };

  return {
    ...base,
    x: evalProp('x', base.x),
    y: evalProp('y', base.y),
    z: evalProp('z', base.z),
    scale: evalProp('scale', base.scale),
    rotation: evalProp('rotation', base.rotation),
    opacity: clamp(evalProp('opacity', base.opacity), 0, 100),
  };
}

export function resolveLayerTransformWithHierarchy(
  layer: StudioLayer,
  time: number,
  allLayers: StudioLayer[],
  project?: Pick<MotionProject, 'duration' | 'fps'>,
): LayerTransform {
  const idx = allLayers.findIndex((l) => l.id === layer.id);
  const own = evaluateLayerTransform(layer, time, project, Math.max(0, idx));
  if (!layer.parentId) return own;

  const visited = new Set<string>([layer.id]);
  let accX = own.x;
  let accY = own.y;
  let accZ = own.z;
  let accScale = own.scale / 100;
  let accRot = own.rotation;
  let accRotX = own.rotationX;
  let accRotY = own.rotationY;
  let accOpacity = own.opacity / 100;

  let curParentId: string | null | undefined = layer.parentId;
  while (curParentId && !visited.has(curParentId)) {
    visited.add(curParentId);
    const parentIdx = allLayers.findIndex((l) => l.id === curParentId);
    if (parentIdx < 0) break;
    const parentLayer = allLayers[parentIdx];
    const pt = evaluateLayerTransform(parentLayer, time, project, parentIdx);
    const pScale = pt.scale / 100;
    const rad = (pt.rotation * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);

    const sx = accX * pScale;
    const sy = accY * pScale;
    accX = pt.x + sx * cosR - sy * sinR;
    accY = pt.y + sx * sinR + sy * cosR;
    accZ = pt.z + accZ;
    accScale *= pScale;
    accRot += pt.rotation;
    accRotX += pt.rotationX;
    accRotY += pt.rotationY;
    accOpacity *= pt.opacity / 100;

    curParentId = parentLayer.parentId;
  }

  return {
    ...own,
    x: accX,
    y: accY,
    z: accZ,
    scale: accScale * 100,
    rotation: accRot,
    rotationX: accRotX,
    rotationY: accRotY,
    opacity: clamp(accOpacity * 100, 0, 100),
  };
}

export function formatTimecode(seconds: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps));
  const clamped = Math.max(0, seconds);
  const totalFrames = Math.floor(clamped * safeFps + 1e-5);
  const frames = totalFrames % safeFps;
  const totalSeconds = Math.floor(totalFrames / safeFps);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function snapTime(
  time: number,
  fps: number,
  markers: number[],
  snapEnabled: boolean,
  thresholdSeconds = 0.08,
): number {
  if (!snapEnabled) return Math.max(0, time);
  for (const m of markers) {
    if (Math.abs(time - m) <= thresholdSeconds) {
      return Math.max(0, m);
    }
  }
  const safeFps = Math.max(1, fps);
  const frameStep = 1 / safeFps;
  return Math.max(0, Math.round(time / frameStep) * frameStep);
}

export function isLayerActiveAtTime(layer: StudioLayer, time: number): boolean {
  if (!layer.visible) return false;
  return time >= layer.startTime && time <= layer.startTime + layer.duration;
}

export function buildColorGradeFilter(grade: ColorGradeSettings): string {
  const lut = LOOK_LUTS.find((l) => l.id === grade.lutId) ?? LOOK_LUTS[0];
  const lutWeight = clamp((grade.lutIntensity ?? 100) / 100, 0, 1);

  const liftAvg = (grade.lift[0] + grade.lift[1] + grade.lift[2]) / 3;
  const gammaAvg = (grade.gamma[0] + grade.gamma[1] + grade.gamma[2]) / 3;
  const gainAvg = (grade.gain[0] + grade.gain[1] + grade.gain[2]) / 3;

  const baseBrightness = clamp(
    (1 + grade.exposure * 0.25 + (grade.highlights - grade.shadows) * 0.002 + liftAvg * 0.4) *
      gainAvg *
      gammaAvg,
    0.2,
    2.5,
  );
  const baseContrast = clamp(grade.contrast / 100, 0.2, 2.5);
  const baseSaturate = clamp(grade.saturation / 100, 0, 3);
  const baseHue = clamp(grade.tint * 0.5 + (grade.gain[2] - grade.gain[0]) * 18, -60, 60);
  const baseSepia = grade.temperature > 0 ? clamp(grade.temperature / 150, 0, 0.35) : 0;

  const brightness = clamp(baseBrightness * (1 + (lut.brightnessMul - 1) * lutWeight), 0.2, 2.8);
  const contrast = clamp(baseContrast * (1 + (lut.contrastMul - 1) * lutWeight), 0.2, 2.8);
  const saturate = clamp(baseSaturate * (1 + (lut.saturateMul - 1) * lutWeight), 0, 3.2);
  const hueRotate = clamp(baseHue + lut.hueShiftDeg * lutWeight, -90, 90);
  const sepia = clamp(baseSepia + lut.sepiaAdd * lutWeight, 0, 0.65);

  return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)}) hue-rotate(${hueRotate.toFixed(1)}deg) sepia(${sepia.toFixed(3)})`;
}

export function computeSyntheticScopeData(
  layers: StudioLayer[],
  time: number,
  grade: ColorGradeSettings,
): { luma: number[]; red: number[]; green: number[]; blue: number[] } {
  const bins = 24;
  const luma = new Array<number>(bins).fill(4);
  const red = new Array<number>(bins).fill(3);
  const green = new Array<number>(bins).fill(3);
  const blue = new Array<number>(bins).fill(3);

  const active = layers.filter((l) => isLayerActiveAtTime(l, time));
  const exposureShift = Math.round(grade.exposure * 4);
  const contrastFactor = grade.contrast / 100;

  active.forEach((layer, idx) => {
    const t = evaluateLayerTransform(layer, time);
    const weight = (t.opacity / 100) * 18;
    const baseBin = Math.min(bins - 1, Math.max(0, Math.floor(((idx * 5 + 7) % bins) + exposureShift)));
    for (let b = 0; b < bins; b++) {
      const dist = Math.abs(b - baseBin);
      const spread = Math.max(1.5, 4 / Math.max(0.4, contrastFactor));
      const val = weight * Math.exp(-(dist * dist) / (2 * spread * spread));
      luma[b] += val;
      red[b] += val * (1 + grade.temperature * 0.006) * (grade.gain[0] || 1);
      green[b] += val * (1 - Math.abs(grade.tint) * 0.003) * (grade.gain[1] || 1);
      blue[b] += val * (1 - grade.temperature * 0.006) * (grade.gain[2] || 1);
    }
  });

  const normalize = (arr: number[]) => {
    const peak = Math.max(1, ...arr);
    return arr.map((v) => Math.round((v / peak) * 100));
  };

  return {
    luma: normalize(luma),
    red: normalize(red),
    green: normalize(green),
    blue: normalize(blue),
  };
}

// ---------------------------------------------------------------------------
// Node Graph Helpers (Cycle guard, Auto-Layout, Active Chain Evaluation)
// ---------------------------------------------------------------------------

export function wouldCreateEdgeCycle(
  _nodes: GraphNode[],
  edges: GraphEdge[],
  fromNodeId: string,
  toNodeId: string,
): boolean {
  if (fromNodeId === toNodeId) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.fromNodeId) ?? [];
    list.push(e.toNodeId);
    adj.set(e.fromNodeId, list);
  }
  const visited = new Set<string>();
  const stack = [toNodeId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === fromNodeId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const nxt of adj.get(cur) ?? []) {
      if (!visited.has(nxt)) stack.push(nxt);
    }
  }
  return false;
}

export function autoLayoutNodes(nodes: GraphNode[], edges: GraphEdge[]): GraphNode[] {
  const depth = new Map<string, number>();
  for (const n of nodes) {
    depth.set(n.id, n.category === 'Input' ? 0 : 1);
  }
  for (let iter = 0; iter < nodes.length; iter++) {
    for (const e of edges) {
      const dFrom = depth.get(e.fromNodeId) ?? 0;
      const dTo = depth.get(e.toNodeId) ?? 0;
      if (dFrom + 1 > dTo) {
        depth.set(e.toNodeId, dFrom + 1);
      }
    }
  }
  const maxDepth = Math.max(1, ...Array.from(depth.values()));
  for (const n of nodes) {
    if (n.category === 'Output') {
      depth.set(n.id, maxDepth);
    }
  }

  const columns = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const col = depth.get(n.id) ?? 0;
    const arr = columns.get(col) ?? [];
    arr.push(n);
    columns.set(col, arr);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  for (const [col, colNodes] of columns.entries()) {
    colNodes.forEach((n, rowIdx) => {
      posMap.set(n.id, {
        x: 60 + col * 220,
        y: 70 + rowIdx * 110,
      });
    });
  }

  return nodes.map((n) => {
    const p = posMap.get(n.id);
    return p ? { ...n, x: p.x, y: p.y } : n;
  });
}

export interface NodeGraphEffectSummary {
  connectedToOutput: boolean;
  contrastMul: number;
  saturateMul: number;
  brightnessMul: number;
  blurPx: number;
  inlineBlurPx: number;
  glowPx: number;
  rotationDeg: number;
  scaleMul: number;
}

export function evaluateNodeGraphEffects(
  nodes: GraphNode[],
  edges: GraphEdge[],
): NodeGraphEffectSummary {
  const summary: NodeGraphEffectSummary = {
    connectedToOutput: false,
    contrastMul: 1,
    saturateMul: 1,
    brightnessMul: 1,
    blurPx: 0,
    inlineBlurPx: 0,
    glowPx: 0,
    rotationDeg: 0,
    scaleMul: 1,
  };
  const inputNode = nodes.find((n) => n.category === 'Input');
  const outputNode = nodes.find((n) => n.category === 'Output');
  if (!inputNode || !outputNode) return summary;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  const revAdj = new Map<string, string[]>();
  const outEdgesMap = new Map<string, GraphEdge[]>();
  for (const e of edges) {
    const f = adj.get(e.fromNodeId) ?? [];
    f.push(e.toNodeId);
    adj.set(e.fromNodeId, f);
    const r = revAdj.get(e.toNodeId) ?? [];
    r.push(e.fromNodeId);
    revAdj.set(e.toNodeId, r);
    const oe = outEdgesMap.get(e.fromNodeId) ?? [];
    oe.push(e);
    outEdgesMap.set(e.fromNodeId, oe);
  }

  const reachFromInput = new Set<string>();
  const stackF = [inputNode.id];
  while (stackF.length > 0) {
    const cur = stackF.pop()!;
    if (reachFromInput.has(cur)) continue;
    reachFromInput.add(cur);
    for (const nxt of adj.get(cur) ?? []) stackF.push(nxt);
  }

  if (!reachFromInput.has(outputNode.id)) return summary;
  summary.connectedToOutput = true;

  const canReachOutput = new Set<string>();
  const stackR = [outputNode.id];
  while (stackR.length > 0) {
    const cur = stackR.pop()!;
    if (canReachOutput.has(cur)) continue;
    canReachOutput.add(cur);
    for (const prev of revAdj.get(cur) ?? []) stackR.push(prev);
  }

  for (const id of reachFromInput) {
    if (!canReachOutput.has(id)) continue;
    const node = nodeMap.get(id);
    if (!node || node.bypassed) continue;

    if (node.category === 'Color') {
      const c = Number(node.params.contrast ?? 100);
      const s = Number(node.params.saturation ?? 100);
      const g = Number(node.params.gain ?? 1);
      const exp = Number(node.params.exposure ?? 0);
      if (Number.isFinite(c) && c !== 100) summary.contrastMul *= c / 100;
      if (Number.isFinite(s) && s !== 100) summary.saturateMul *= s / 100;
      if (Number.isFinite(g) && g !== 1) summary.brightnessMul *= g;
      if (Number.isFinite(exp) && exp !== 0) summary.brightnessMul *= Math.pow(2, exp);
    } else if (node.category === 'Blur') {
      const r = Number(node.params.radius ?? 0);
      if (Number.isFinite(r) && r > 0) {
        summary.blurPx += r;
        const outgoing = outEdgesMap.get(id) ?? [];
        const feedsMergeFg = outgoing.some((e) => {
          const target = nodeMap.get(e.toNodeId);
          return target?.category === 'Merge' && e.toPort === 'fg';
        });
        if (feedsMergeFg) {
          summary.glowPx += r;
        } else {
          summary.inlineBlurPx += r;
        }
      }
    } else if (node.category === 'Glow') {
      const r = Number(node.params.radius ?? 0);
      const amt = Number(node.params.amount ?? 0.5);
      if (Number.isFinite(r) && r > 0) {
        summary.glowPx += r * (Number.isFinite(amt) ? amt : 0.5);
        summary.blurPx += r * 0.35;
      }
    } else if (node.category === 'Transform') {
      const rot = Number(node.params.rotation ?? 0);
      const sc = Number(node.params.scale ?? 100);
      if (Number.isFinite(rot)) summary.rotationDeg += rot;
      if (Number.isFinite(sc) && sc > 0) summary.scaleMul *= sc / 100;
    }
  }

  return summary;
}

import type {
  ColorGradeSettings,
  InterpolationType,
  Keyframe,
  KeyframeProperty,
  LayerTransform,
  StudioLayer,
} from './types';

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
): LayerTransform {
  const base = layer.transform;
  const evalProp = (prop: KeyframeProperty, fallback: number): number =>
    evaluateKeyframeTrack(layer.keyframes[prop], time, fallback);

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
  const brightness = clamp(1 + grade.exposure * 0.25 + (grade.highlights - grade.shadows) * 0.002, 0.2, 2.5);
  const contrast = clamp(grade.contrast / 100, 0.2, 2.5);
  const saturate = clamp(grade.saturation / 100, 0, 3);
  const hueRotate = clamp(grade.tint * 0.5, -45, 45);
  const sepia = grade.temperature > 0 ? clamp(grade.temperature / 150, 0, 0.35) : 0;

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
      red[b] += val * (1 + grade.temperature * 0.006);
      green[b] += val * (1 - Math.abs(grade.tint) * 0.003);
      blue[b] += val * (1 - grade.temperature * 0.006);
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

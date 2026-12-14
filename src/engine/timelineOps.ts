import type { MotionProject, StudioLayer } from './types';

/** Playback loops inside the work area when one is set. */
export function getPlaybackBounds(project: MotionProject): { start: number; end: number } {
  const duration = Math.max(0.1, project.duration);
  const rawIn = project.inPoint ?? 0;
  const rawOut = project.outPoint ?? duration;
  const start = Math.min(Math.max(0, rawIn), duration - 0.1);
  const end = Math.min(duration, Math.max(start + 0.1, rawOut));
  return { start, end };
}

/** Snap a time to the nearest frame boundary for the given fps. */
export function quantizeTimeToFrame(time: number, fps: number): number {
  const safeFps = Math.max(1, fps);
  const frame = Math.round(Math.max(0, time) * safeFps);
  return frame / safeFps;
}

/**
 * Split a layer at `time` into left and right halves. Returns null when the
 * cut is outside the layer or would leave a sub-frame stub.
 */
export function splitLayerAtTime(
  layer: StudioLayer,
  time: number,
  fps = 30,
): { left: StudioLayer; right: StudioLayer } | null {
  const cut = quantizeTimeToFrame(time, fps);
  const start = layer.startTime;
  const end = layer.startTime + layer.duration;
  const minDur = 1 / Math.max(1, fps);
  if (cut <= start + minDur || cut >= end - minDur) return null;

  const left: StudioLayer = {
    ...layer,
    duration: Math.round((cut - start) * 1000) / 1000,
  };
  const right: StudioLayer = {
    ...layer,
    id: `${layer.id}_split_${Date.now().toString(36)}`,
    name: `${layer.name} (R)`,
    startTime: cut,
    duration: Math.round((end - cut) * 1000) / 1000,
  };
  return { left, right };
}

/**
 * Remove a layer and close the gap it leaves: every layer that starts at or
 * after the removed clip's end slides left by the removed duration. Layers
 * that overlap the removed clip keep their timing.
 */
export function rippleDeleteLayer(layers: StudioLayer[], layerId: string): StudioLayer[] | null {
  const target = layers.find((l) => l.id === layerId);
  if (!target) return null;
  const targetEnd = Math.round((target.startTime + target.duration) * 100) / 100;
  const gap = target.duration;
  return layers
    .filter((l) => l.id !== layerId)
    .map((l) =>
      l.startTime >= targetEnd - 0.001
        ? { ...l, startTime: Math.max(0, Math.round((l.startTime - gap) * 100) / 100) }
        : l,
    );
}

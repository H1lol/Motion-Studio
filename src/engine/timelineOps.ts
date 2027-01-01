import type { MotionProject, StudioLayer } from './types';
import { createUniqueId } from './uniqueId';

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

function roundMs(t: number): number {
  return Math.round(t * 1000) / 1000;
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
    duration: roundMs(cut - start),
  };
  const right: StudioLayer = {
    ...layer,
    id: createUniqueId('lyr_split'),
    name: `${layer.name} (R)`,
    startTime: cut,
    duration: roundMs(end - cut),
  };
  return { left, right };
}

/**
 * Trim a layer's head and/or tail. Positive headTrim shortens from the start;
 * positive tailTrim shortens from the end. Returns null if the result would be
 * shorter than one frame.
 */
export function trimLayerEdges(
  layer: StudioLayer,
  headTrim: number,
  tailTrim: number,
  fps = 30,
): StudioLayer | null {
  const minDur = 1 / Math.max(1, fps);
  const head = Math.max(0, headTrim);
  const tail = Math.max(0, tailTrim);
  const nextDuration = layer.duration - head - tail;
  if (nextDuration < minDur) return null;
  return {
    ...layer,
    startTime: roundMs(layer.startTime + head),
    duration: roundMs(nextDuration),
  };
}

/**
 * Roll an edit between two adjacent layers that share a cut. Positive delta
 * moves the shared boundary later (left grows, right shrinks). Returns null
 * when the layers are not adjacent or the roll would collapse either side.
 */
export function rollEdit(
  left: StudioLayer,
  right: StudioLayer,
  deltaSec: number,
  fps = 30,
): { left: StudioLayer; right: StudioLayer } | null {
  const minDur = 1 / Math.max(1, fps);
  const leftEnd = left.startTime + left.duration;
  if (Math.abs(leftEnd - right.startTime) > 0.02) return null;
  const nextLeftDur = left.duration + deltaSec;
  const nextRightStart = right.startTime + deltaSec;
  const nextRightDur = right.duration - deltaSec;
  if (nextLeftDur < minDur || nextRightDur < minDur) return null;
  return {
    left: { ...left, duration: roundMs(nextLeftDur) },
    right: {
      ...right,
      startTime: roundMs(nextRightStart),
      duration: roundMs(nextRightDur),
    },
  };
}

/**
 * Slip a clip in place: change which portion of the source is shown without
 * moving the timeline footprint. Implemented as trimStartPct / trimEndPct
 * offsets when media is present; otherwise a no-op that returns the layer.
 */
export function slipLayer(
  layer: StudioLayer,
  deltaPct: number,
): StudioLayer {
  const start = layer.trimStartPct ?? 0;
  const end = layer.trimEndPct ?? 100;
  const window = Math.max(1, end - start);
  let nextStart = start + deltaPct;
  let nextEnd = end + deltaPct;
  if (nextStart < 0) {
    nextEnd -= nextStart;
    nextStart = 0;
  }
  if (nextEnd > 100) {
    nextStart -= nextEnd - 100;
    nextEnd = 100;
  }
  if (nextStart < 0) nextStart = 0;
  if (nextEnd - nextStart < 1) {
    return layer;
  }
  return {
    ...layer,
    trimStartPct: Math.round(nextStart * 100) / 100,
    trimEndPct: Math.round(nextEnd * 100) / 100,
  };
}

/**
 * Close gaps between sequential non-overlapping layers sorted by start time.
 * Overlapping clips are left alone. Returns a new array.
 */
export function closeTimelineGaps(layers: StudioLayer[]): StudioLayer[] {
  const sorted = [...layers].sort((a, b) => a.startTime - b.startTime);
  let cursor = 0;
  return sorted.map((layer) => {
    if (layer.startTime > cursor + 0.001) {
      const shifted = { ...layer, startTime: roundMs(cursor) };
      cursor = shifted.startTime + shifted.duration;
      return shifted;
    }
    cursor = Math.max(cursor, layer.startTime + layer.duration);
    return layer;
  });
}

/**
 * Find the nearest layer edge (start or end) to `time` within threshold.
 */
export function findNearestEditPoint(
  layers: StudioLayer[],
  time: number,
  thresholdSec = 0.12,
): { layerId: string; edge: 'start' | 'end'; time: number } | null {
  let best: { layerId: string; edge: 'start' | 'end'; time: number; dist: number } | null =
    null;
  for (const layer of layers) {
    for (const edge of ['start', 'end'] as const) {
      const t = edge === 'start' ? layer.startTime : layer.startTime + layer.duration;
      const dist = Math.abs(t - time);
      if (dist <= thresholdSec && (!best || dist < best.dist)) {
        best = { layerId: layer.id, edge, time: t, dist };
      }
    }
  }
  return best ? { layerId: best.layerId, edge: best.edge, time: best.time } : null;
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

import type { MotionProject, StudioLayer } from './types';

const TIMELINE_MAX_DURATION = 600;
const MIN_CLIP_DURATION = 0.1;

function safeTime(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

/** Trim the leading edge while preserving the original clip end. */
export function trimClipStartAtTime(
  startTime: number,
  duration: number,
  playheadTime: number,
): { startTime: number; duration: number } | null {
  if (!safeTime(startTime) || !Number.isFinite(duration) || duration < MIN_CLIP_DURATION || !safeTime(playheadTime)) {
    return null;
  }
  const endTime = Math.min(TIMELINE_MAX_DURATION, startTime + duration);
  const nextStart = Math.round(playheadTime * 100) / 100;
  if (
    endTime - startTime < MIN_CLIP_DURATION ||
    nextStart <= startTime + 0.009 ||
    nextStart > endTime - MIN_CLIP_DURATION + 0.001
  ) {
    return null;
  }
  return {
    startTime: nextStart,
    duration: Math.round((endTime - nextStart) * 100) / 100,
  };
}

/** Trim the trailing edge; null means the playhead would not shorten the clip. */
export function trimClipEndAtTime(
  startTime: number,
  duration: number,
  playheadTime: number,
): number | null {
  if (!safeTime(startTime) || !Number.isFinite(duration) || duration < MIN_CLIP_DURATION || !safeTime(playheadTime)) {
    return null;
  }
  const currentEnd = Math.min(TIMELINE_MAX_DURATION, startTime + duration);
  const nextEnd = Math.round(playheadTime * 100) / 100;
  if (
    currentEnd - startTime < MIN_CLIP_DURATION ||
    nextEnd < startTime + MIN_CLIP_DURATION - 0.001 ||
    nextEnd >= currentEnd - 0.009
  ) {
    return null;
  }
  return Math.round((nextEnd - startTime) * 100) / 100;
}

/** Playback loops inside the work area when one is set. */
export function getPlaybackBounds(project: MotionProject): { start: number; end: number } {
  const duration = Math.max(0.1, project.duration);
  const rawIn = project.inPoint ?? 0;
  const rawOut = project.outPoint ?? duration;
  const start = Math.min(Math.max(0, rawIn), duration - 0.1);
  const end = Math.min(duration, Math.max(start + 0.1, rawOut));
  return { start, end };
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

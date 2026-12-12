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

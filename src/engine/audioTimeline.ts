import type { AudioEqSettings, MotionProject } from './types';

export interface ActiveAudioTrack {
  layerId: string;
  mediaId: string;
  dataUrl: string;
  /** Seconds into the media file that match the current playhead. */
  offset: number;
  gainDb: number;
  pan: number;
  /** Linear fade envelope at this instant, 0..1. */
  fade: number;
  /** 3-band EQ gains in dB. */
  eq: AudioEqSettings;
}

/**
 * Audio tracks that should be sounding at a given time. A track plays only
 * while the playhead is inside its clip, so audio never starts early or runs
 * past the clip end.
 */
export function getActiveAudioTracks(project: MotionProject, time: number): ActiveAudioTrack[] {
  const result: ActiveAudioTrack[] = [];
  // Solo isolates: when any audio-capable layer is soloed, other layers go quiet.
  const soloActive = project.layers.some(
    (l) => (l.type === 'audio' || l.type === 'video') && l.solo && l.visible && !l.muted,
  );
  for (const layer of project.layers) {
    if (layer.type !== 'audio' && layer.type !== 'video') continue;
    if (!layer.visible || layer.muted) continue;
    if (soloActive && !layer.solo) continue;
    const clipEnd = layer.startTime + layer.duration;
    if (time < layer.startTime - 0.001 || time >= clipEnd - 0.001) continue;
    if (!layer.mediaId) continue;
    const asset = project.media.find((m) => m.id === layer.mediaId);
    if (!asset?.dataUrl) continue;
    const speed = layer.speed && layer.speed > 0 ? layer.speed : 1;
    const localTime = time - layer.startTime;
    const remaining = clipEnd - time;
    const fadeIn = Math.max(0, layer.audioFadeIn ?? 0);
    const fadeOut = Math.max(0, layer.audioFadeOut ?? 0);
    const fade = Math.max(
      0,
      Math.min(
        1,
        fadeIn > 0 ? Math.min(1, localTime / fadeIn) : 1,
        fadeOut > 0 ? Math.min(1, remaining / fadeOut) : 1,
      ),
    );
    result.push({
      layerId: layer.id,
      mediaId: layer.mediaId,
      dataUrl: asset.dataUrl,
      offset: Math.max(0, localTime * speed),
      gainDb: layer.audioGainDb ?? 0,
      pan: layer.audioPan ?? 0,
      fade,
      eq: layer.audioEq ?? { lowDb: 0, midDb: 0, highDb: 0 },
    });
  }
  return result;
}

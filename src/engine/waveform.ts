const peakCache = new Map<string, Promise<number[]>>();
let decodeContext: AudioContext | null = null;

/** Fold audio channels into `bins` peak values in the 0..1 range. */
export function computePeaks(channels: Float32Array[], bins: number): number[] {
  const length = channels[0]?.length ?? 0;
  if (length === 0 || bins <= 0) return [];
  const peaks = new Array<number>(bins).fill(0);
  const perBin = length / bins;
  for (let bin = 0; bin < bins; bin++) {
    const start = Math.floor(bin * perBin);
    const end = Math.min(length, Math.floor((bin + 1) * perBin));
    let max = 0;
    for (let i = start; i < end; i++) {
      let mixed = 0;
      for (const channel of channels) mixed += channel[i] ?? 0;
      const amplitude = Math.abs(mixed / channels.length);
      if (amplitude > max) max = amplitude;
    }
    peaks[bin] = Math.min(1, max);
  }
  return peaks;
}

/**
 * Decode a data URL once per media asset and return its peak envelope.
 * Results (including failures) are cached, so a clip can be redrawn freely.
 */
export function loadWaveformPeaks(
  cacheKey: string,
  dataUrl: string,
  bins = 96,
): Promise<number[]> {
  const key = `${cacheKey}:${bins}`;
  const cached = peakCache.get(key);
  if (cached) return cached;

  const job = (async () => {
    if (typeof window === 'undefined' || !dataUrl) return [];
    // Very large sources are not worth decoding on the UI thread.
    if (dataUrl.length > 24_000_000) return [];
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return [];
      if (!decodeContext) decodeContext = new Ctor();
      const buffer = await (await fetch(dataUrl)).arrayBuffer();
      const decoded = await decodeContext.decodeAudioData(buffer);
      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        channels.push(decoded.getChannelData(c));
      }
      return computePeaks(channels, bins);
    } catch {
      return [];
    }
  })();

  peakCache.set(key, job);
  return job;
}

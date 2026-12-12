const peakCache = new Map<string, Promise<number[]>>();
// Keep waveform previews bounded on long editing sessions and low-memory phones.
const MAX_CACHED_WAVEFORMS = 48;
const MAX_WAVEFORM_BINS = 8192;
let decodeContext: AudioContext | null = null;
const MAX_CONCURRENT_WAVEFORM_DECODES = 2;
let activeWaveformDecodes = 0;
const waitingWaveformDecodes: Array<() => void> = [];

async function withWaveformDecodeSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeWaveformDecodes >= MAX_CONCURRENT_WAVEFORM_DECODES) {
    await new Promise<void>((resolve) => waitingWaveformDecodes.push(resolve));
  }
  activeWaveformDecodes += 1;
  try {
    return await task();
  } finally {
    activeWaveformDecodes -= 1;
    waitingWaveformDecodes.shift()?.();
  }
}

/** Fold audio channels into `bins` peak values in the 0..1 range. */
export function computePeaks(channels: Float32Array[], bins: number): number[] {
  const length = channels[0]?.length ?? 0;
  const binCount = Math.min(MAX_WAVEFORM_BINS, Math.floor(bins));
  if (length === 0 || !Number.isFinite(bins) || binCount <= 0) return [];
  const peaks = new Array<number>(binCount).fill(0);
  const perBin = length / binCount;
  for (let bin = 0; bin < binCount; bin++) {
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
  if (cached) {
    // Refresh recency so frequently visible clips stay warm in the bounded cache.
    peakCache.delete(key);
    peakCache.set(key, cached);
    return cached;
  }

  const job = withWaveformDecodeSlot(async () => {
    if (typeof window === 'undefined' || !dataUrl) return [];
    // Very large sources are not worth decoding on the UI thread.
    if (dataUrl.length > 24_000_000) return [];
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return [];
      if (!decodeContext) decodeContext = new Ctor();
      const response = await fetch(dataUrl);
      if (!response.ok) return [];
      const buffer = await response.arrayBuffer();
      const decoded = await decodeContext.decodeAudioData(buffer);
      const channels: Float32Array[] = [];
      // Standard production audio tops out at 7.1; ignore pathological channel
      // counts rather than multiplying waveform work for malformed media.
      const channelCount = Math.min(decoded.numberOfChannels, 8);
      for (let c = 0; c < channelCount; c++) {
        channels.push(decoded.getChannelData(c));
      }
      return computePeaks(channels, bins);
    } catch {
      return [];
    }
  });

  peakCache.set(key, job);
  while (peakCache.size > MAX_CACHED_WAVEFORMS) {
    const oldestKey = peakCache.keys().next().value;
    if (oldestKey === undefined) break;
    peakCache.delete(oldestKey);
  }
  return job;
}

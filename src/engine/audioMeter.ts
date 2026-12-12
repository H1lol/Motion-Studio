/**
 * Meter helpers for the audio mixer.
 *
 * The browser analyser gives 8-bit time-domain bytes, where 128 is silence.
 * These helpers turn that data into a 0..1 peak or RMS level, and map the
 * level onto a -60..0 dBFS meter scale.
 */

/** Peak level, 0..1, from 8-bit time-domain data. */
export function peakLevelFromTimeData(data: Uint8Array): number {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i] - 128) / 128;
    if (v > peak) peak = v;
  }
  return Math.min(1, peak);
}

/** RMS level, 0..1, from 8-bit time-domain data. */
export function rmsLevelFromTimeData(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / data.length));
}

/** Linear amplitude to decibels. Silence is -Infinity. */
export function linearToDb(level: number): number {
  if (level <= 0) return -Infinity;
  return 20 * Math.log10(level);
}

/**
 * Map a 0..1 level onto a 0..100 meter width with a -60 dBFS floor.
 * The scale is logarithmic, so quiet audio still moves the meter.
 */
export function meterPercentFromLevel(level: number): number {
  if (!Number.isFinite(level) || level <= 0) return 0;
  const db = linearToDb(level);
  const floor = -60;
  const clamped = Math.max(floor, Math.min(0, db));
  return ((clamped - floor) / -floor) * 100;
}

/** Decaying peak hold, in the 0..1 domain. */
export function updatePeakHold(previous: number, level: number, decay = 0.02): number {
  return Math.max(0, Math.min(1, Math.max(level, previous - decay)));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { computePeaks } from './waveform';

test('computePeaks returns one peak per bin in the 0..1 range', () => {
  const samples = new Float32Array([0, 0.5, -1, 0, 0.25, 0.75, -0.5, 0]);
  const peaks = computePeaks([samples], 4);
  assert.equal(peaks.length, 4);
  assert.deepEqual(peaks, [0.5, 1, 0.75, 0.5]);
  for (const p of peaks) assert.ok(p >= 0 && p <= 1);
});

test('computePeaks mixes multiple channels and handles empty input', () => {
  const left = new Float32Array([1, -1, 0, 0]);
  const right = new Float32Array([0, 0, -1, 1]);
  const peaks = computePeaks([left, right], 2);
  assert.equal(peaks.length, 2);
  assert.ok(Math.abs(peaks[0] - 0.5) < 1e-6);
  assert.ok(Math.abs(peaks[1] - 0.5) < 1e-6);
  assert.deepEqual(computePeaks([], 4), []);
  assert.deepEqual(computePeaks([left], 0), []);
});

test('computePeaks safely handles invalid and excessive bin counts', () => {
  const samples = new Float32Array([0.25, 0.5, -0.75]);
  assert.deepEqual(computePeaks([samples], Number.NaN), []);
  assert.deepEqual(computePeaks([samples], Number.POSITIVE_INFINITY), []);
  assert.deepEqual(computePeaks([samples], 0), []);
  assert.equal(computePeaks([samples], 1.9).length, 1);
  assert.equal(computePeaks([samples], 9000).length, 8192);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linearToDb,
  meterPercentFromLevel,
  peakLevelFromTimeData,
  rmsLevelFromTimeData,
  updatePeakHold,
} from './audioMeter';

test('silence gives a flat meter', () => {
  const silent = new Uint8Array([128, 128, 128, 128]);
  assert.equal(peakLevelFromTimeData(silent), 0);
  assert.equal(rmsLevelFromTimeData(silent), 0);
  assert.equal(meterPercentFromLevel(0), 0);
});

test('peak finds the loudest sample and stays in range', () => {
  assert.equal(peakLevelFromTimeData(new Uint8Array([128, 192, 64, 128])), 0.5);
  assert.equal(peakLevelFromTimeData(new Uint8Array([0, 255])), 1);
});

test('rms averages the signal and is below the peak', () => {
  const data = new Uint8Array([128, 192, 128, 64]);
  const peak = peakLevelFromTimeData(data);
  const rms = rmsLevelFromTimeData(data);
  assert.ok(rms > 0);
  assert.ok(rms < peak);
});

test('meter scale maps dBFS onto 0..100', () => {
  assert.equal(meterPercentFromLevel(1), 100); // 0 dBFS
  assert.equal(meterPercentFromLevel(0.001), 0); // -60 dBFS floor
  const mid = meterPercentFromLevel(0.01); // -40 dBFS
  assert.ok(mid > 30 && mid < 40);
  assert.equal(linearToDb(0), -Infinity);
});

test('peak hold keeps the max and decays slowly', () => {
  assert.equal(updatePeakHold(0.2, 0.8), 0.8);
  assert.equal(updatePeakHold(0.8, 0.2), 0.78);
  assert.equal(updatePeakHold(0.01, 0), 0);
});

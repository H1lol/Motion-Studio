import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEasing,
  buildColorGradeFilter,
  evaluateKeyframeTrack,
  evaluateLayerTransform,
  formatTimecode,
  isLayerActiveAtTime,
  snapTime,
} from './interpolator';
import { createNewLayer } from './projectStore';

test('evaluateKeyframeTrack interpolates linearly and holds edges', () => {
  const track = [
    { id: 'k1', time: 1, value: 0, interpolation: 'linear' as const },
    { id: 'k2', time: 3, value: 100, interpolation: 'linear' as const },
  ];

  assert.equal(evaluateKeyframeTrack(track, 0, 50), 0);
  assert.equal(evaluateKeyframeTrack(track, 2, 50), 50);
  assert.equal(evaluateKeyframeTrack(track, 4, 50), 100);
});

test('evaluateKeyframeTrack respects hold interpolation', () => {
  const track = [
    { id: 'k1', time: 0, value: 10, interpolation: 'hold' as const },
    { id: 'k2', time: 2, value: 90, interpolation: 'linear' as const },
  ];

  assert.equal(evaluateKeyframeTrack(track, 1.5, 0), 10);
  assert.equal(evaluateKeyframeTrack(track, 2.0, 0), 90);
});

test('applyEasing clamps bounds and curves cleanly', () => {
  assert.equal(applyEasing(-0.2, 'linear'), 0);
  assert.equal(applyEasing(1.4, 'easeOut'), 1);
  assert.ok(applyEasing(0.5, 'easeIn') < 0.5);
  assert.ok(applyEasing(0.5, 'easeOut') > 0.5);
  assert.equal(applyEasing(0.5, 'bezier'), 0.5);
});

test('formatTimecode formats HH:MM:SS:FF at given fps', () => {
  assert.equal(formatTimecode(0, 30), '00:00:00:00');
  assert.equal(formatTimecode(1.5, 30), '00:00:01:15');
  assert.equal(formatTimecode(65, 24), '00:01:05:00');
});

test('snapTime snaps to nearby marker first, then frame boundary', () => {
  assert.equal(snapTime(1.48, 30, [1.5, 4.0], true), 1.5);
  const frameSnapped = snapTime(1.01, 30, [], true);
  assert.ok(Math.abs(frameSnapped - 1.0) < 1e-6);
  assert.equal(snapTime(1.48, 30, [1.5], false), 1.48);
});

test('evaluateLayerTransform clamps opacity and reads keyframed properties', () => {
  const layer = createNewLayer('shape', 5, 1);
  layer.keyframes.opacity = [
    { id: 'o1', time: 0, value: 0, interpolation: 'linear' },
    { id: 'o2', time: 2, value: 100, interpolation: 'linear' },
  ];
  const evaluated = evaluateLayerTransform(layer, 1);
  assert.equal(evaluated.opacity, 50);
  assert.equal(isLayerActiveAtTime(layer, 2.5), true);
  layer.visible = false;
  assert.equal(isLayerActiveAtTime(layer, 2.5), false);
});

test('buildColorGradeFilter returns valid CSS filter string', () => {
  const css = buildColorGradeFilter({
    exposure: 0.4,
    contrast: 120,
    saturation: 90,
    temperature: 15,
    tint: -10,
    highlights: 10,
    shadows: -10,
    lift: [0, 0, 0],
    gamma: [1, 1, 1],
    gain: [1, 1, 1],
  });
  assert.match(css, /brightness\(/);
  assert.match(css, /contrast\(1\.200\)/);
  assert.match(css, /saturate\(0\.900\)/);
});

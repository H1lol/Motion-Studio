import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEasing,
  autoLayoutNodes,
  buildColorGradeFilter,
  evaluateKeyframeTrack,
  evaluateLayerTransform,
  evaluateNodeGraphEffects,
  formatTimecode,
  isLayerActiveAtTime,
  resolveLayerTransformWithHierarchy,
  snapTime,
  wouldCreateEdgeCycle,
} from './interpolator';
import { createNewLayer } from './projectStore';
import { createStarterProjects } from './projectFixtures';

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

test('evaluateLayerTransform clamps opacity and evaluates expressions', () => {
  const layer = createNewLayer('shape', 5, 1);
  layer.keyframes.opacity = [
    { id: 'o1', time: 0, value: 0, interpolation: 'linear' },
    { id: 'o2', time: 2, value: 100, interpolation: 'linear' },
  ];
  layer.expressions = { x: 'time * 50' };
  const evaluated = evaluateLayerTransform(layer, 1);
  assert.equal(evaluated.opacity, 50);
  assert.equal(evaluated.x, 50);
  assert.equal(isLayerActiveAtTime(layer, 2.5), true);
  layer.visible = false;
  assert.equal(isLayerActiveAtTime(layer, 2.5), false);
});

test('resolveLayerTransformWithHierarchy applies parent translation and guards cycles', () => {
  const parent = createNewLayer('shape', 5, 1);
  parent.id = 'p1';
  parent.transform.x = 100;
  parent.transform.rotation = 90;

  const child = createNewLayer('shape', 5, 2);
  child.id = 'c1';
  child.parentId = 'p1';
  child.transform.x = 50;
  child.transform.y = 0;

  const resolved = resolveLayerTransformWithHierarchy(child, 0, [parent, child]);
  assert.ok(Math.abs(resolved.x - 100) < 1e-4);
  assert.ok(Math.abs(resolved.y - 50) < 1e-4);
  assert.equal(resolved.rotation, 90);

  // Cycle guard: should terminate without infinite recursion
  parent.parentId = 'c1';
  const safe = resolveLayerTransformWithHierarchy(child, 0, [parent, child]);
  assert.ok(Number.isFinite(safe.x));
});

test('buildColorGradeFilter incorporates LUT preset and exposure/contrast', () => {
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
    lutId: 'teal_orange',
    lutIntensity: 100,
  });
  assert.match(css, /brightness\(/);
  assert.match(css, /contrast\(/);
  assert.match(css, /hue-rotate\(/);
});

test('node graph cycle detection, auto layout, and effect aggregation work accurately', () => {
  const proj = createStarterProjects()[0];
  assert.equal(wouldCreateEdgeCycle(proj.nodes, proj.edges, 'node_out', 'node_in'), true);
  assert.equal(wouldCreateEdgeCycle(proj.nodes, proj.edges, 'node_in', 'node_merge'), false);

  const summary = evaluateNodeGraphEffects(proj.nodes, proj.edges);
  assert.equal(summary.connectedToOutput, true);
  assert.ok(summary.contrastMul > 1);
  assert.ok(summary.blurPx > 0);

  const laidOut = autoLayoutNodes(proj.nodes, proj.edges);
  const inputNode = laidOut.find((n) => n.category === 'Input')!;
  const outputNode = laidOut.find((n) => n.category === 'Output')!;
  assert.ok(outputNode.x > inputNode.x);
});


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

test('applyEasing covers hold linear ease and bezier', () => {
  assert.equal(applyEasing(0.5, 'hold'), 0);
  assert.equal(applyEasing(0.5, 'linear'), 0.5);
  assert.ok(applyEasing(0.5, 'easeIn') < 0.5);
  assert.ok(applyEasing(0.5, 'easeOut') > 0.5);
  assert.ok(Math.abs(applyEasing(0.5, 'bezier') - 0.5) < 1e-6);
});

test('evaluateKeyframeTrack interpolates and holds', () => {
  const track = [
    { id: 'a', time: 0, value: 0, interpolation: 'linear' as const },
    { id: 'b', time: 2, value: 100, interpolation: 'hold' as const },
    { id: 'c', time: 4, value: 50, interpolation: 'linear' as const },
  ];
  assert.equal(evaluateKeyframeTrack(track, -1, 7), 0);
  assert.equal(evaluateKeyframeTrack(track, 1, 7), 50);
  assert.equal(evaluateKeyframeTrack(track, 3, 7), 100);
  assert.equal(evaluateKeyframeTrack(undefined, 1, 42), 42);
});

test('evaluateLayerTransform applies speed expressions and opacity clamp', () => {
  let layer = createNewLayer('text', 10, 1);
  layer.startTime = 0;
  layer.speed = 2;
  layer.expressions = { opacity: 'value + time * 10' };
  layer.transform = { ...layer.transform, opacity: 80 };
  const t = evaluateLayerTransform(layer, 1, { duration: 10, fps: 30 });
  assert.ok(t.opacity <= 100);
  assert.ok(t.opacity >= 80);
});

test('hierarchy multiplies parent scale and opacity', () => {
  const parent = createNewLayer('null', 10, 1);
  parent.id = 'parent';
  parent.transform = { ...parent.transform, x: 10, scale: 200, opacity: 50 };
  const child = createNewLayer('shape', 10, 2);
  child.id = 'child';
  child.parentId = 'parent';
  child.transform = { ...child.transform, x: 5, scale: 50, opacity: 80 };
  const resolved = resolveLayerTransformWithHierarchy(child, 0, [parent, child]);
  assert.ok(Math.abs(resolved.scale - 100) < 1e-6);
  assert.ok(Math.abs(resolved.opacity - 40) < 1e-6);
});

test('formatTimecode and snapTime behave at fps boundaries', () => {
  assert.equal(formatTimecode(0, 30), '00:00:00:00');
  assert.equal(formatTimecode(1, 30), '00:00:01:00');
  assert.ok(Math.abs(snapTime(1.02, 30, [], true) - (1 + 1 / 30)) < 1e-9);
  assert.equal(snapTime(1.016, 30, [1.0], true, 0.05), 1.0);
});

test('isLayerActiveAtTime respects visibility window', () => {
  const layer = createNewLayer('text', 10, 1);
  layer.startTime = 2;
  layer.duration = 3;
  assert.equal(isLayerActiveAtTime(layer, 1.5), false);
  assert.equal(isLayerActiveAtTime(layer, 3), true);
  layer.visible = false;
  assert.equal(isLayerActiveAtTime(layer, 3), false);
});

test('buildColorGradeFilter includes brightness contrast and hue', () => {
  const css = buildColorGradeFilter({
    exposure: 0.2,
    contrast: 120,
    saturation: 110,
    temperature: 20,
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

test('Keying softness and Stylize amount contribute to graph summary', () => {
  const nodes = [
    {
      id: 'in',
      title: 'In',
      category: 'Input' as const,
      x: 0,
      y: 0,
      bypassed: false,
      inputs: [] as string[],
      outputs: ['rgba'],
      params: {},
    },
    {
      id: 'key',
      title: 'Key',
      category: 'Keying' as const,
      x: 100,
      y: 0,
      bypassed: false,
      inputs: ['rgba'],
      outputs: ['rgba'],
      params: { softness: 0.25 },
    },
    {
      id: 'sty',
      title: 'Style',
      category: 'Stylize' as const,
      x: 200,
      y: 0,
      bypassed: false,
      inputs: ['rgba'],
      outputs: ['rgba'],
      params: { amount: 0.8 },
    },
    {
      id: 'out',
      title: 'Out',
      category: 'Output' as const,
      x: 300,
      y: 0,
      bypassed: false,
      inputs: ['rgba'],
      outputs: [] as string[],
      params: {},
    },
  ];
  const edges = [
    { id: 'e1', fromNodeId: 'in', fromPort: 'rgba', toNodeId: 'key', toPort: 'rgba' },
    { id: 'e2', fromNodeId: 'key', fromPort: 'rgba', toNodeId: 'sty', toPort: 'rgba' },
    { id: 'e3', fromNodeId: 'sty', fromPort: 'rgba', toNodeId: 'out', toPort: 'rgba' },
  ];
  const summary = evaluateNodeGraphEffects(nodes, edges);
  assert.equal(summary.connectedToOutput, true);
  assert.ok(summary.inlineBlurPx > 0);
  assert.ok(summary.contrastMul > 1);
});

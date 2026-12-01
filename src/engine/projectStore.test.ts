import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyProject,
  createNewLayer,
  createStarterProjects,
  upsertLayerKeyframe,
} from './projectStore';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';

test('starter projects ship with valid layers, nodes, and markers', () => {
  const starters = createStarterProjects();
  assert.ok(starters.length >= 2);
  const first = starters[0];
  assert.equal(first.width, 1920);
  assert.equal(first.height, 1080);
  assert.ok(first.layers.length >= 4);
  assert.ok(first.nodes.length >= 4);
  assert.ok(first.edges.length >= 4);
});

test('createEmptyProject trims fallback name and creates base node graph', () => {
  const proj = createEmptyProject({
    name: '   ',
    width: 1080,
    height: 1920,
    fps: 60,
    duration: 10,
  });
  assert.equal(proj.name, 'Untitled Composition');
  assert.equal(proj.fps, 60);
  assert.equal(proj.layers.length, 0);
  assert.equal(proj.nodes.length, 2);
});

test('upsertLayerKeyframe adds, updates nearby keyframes, and keeps sorted order', () => {
  let layer = createNewLayer('text', 8, 1);
  layer = upsertLayerKeyframe(layer, 'x', 2.0, 120, 'linear');
  layer = upsertLayerKeyframe(layer, 'x', 0.5, -50, 'easeOut');
  assert.equal(layer.keyframes.x?.length, 2);
  assert.equal(layer.keyframes.x?.[0].time, 0.5);
  assert.equal(layer.keyframes.x?.[1].time, 2.0);

  // Nearby update replaces existing keyframe within 0.04s
  layer = upsertLayerKeyframe(layer, 'x', 2.01, 240, 'bezier');
  assert.equal(layer.keyframes.x?.length, 2);
  assert.equal(layer.keyframes.x?.[1].value, 240);
  assert.equal(layer.keyframes.x?.[1].interpolation, 'bezier');
});

test('instantiateEffect initializes default parameters from catalog', () => {
  const blur = EFFECTS_CATALOG.find((e) => e.id === 'org.motionstudio.gaussian_blur');
  assert.ok(blur);
  const instance = instantiateEffect(blur);
  assert.equal(instance.enabled, true);
  assert.equal(instance.params.radius, 6);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyProject,
  createNewLayer,
  repairProjectMediaLinks,
  upsertLayerKeyframe,
} from './projectStore';
import { createStarterProjects } from './projectFixtures';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';

test('sample project fixtures ship with valid layers, nodes, and markers', () => {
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

test('repairProjectMediaLinks reconnects audio and video layers to their media', () => {
  const project = createEmptyProject({
    name: 'Legacy',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 8,
  });
  const asset = {
    id: 'med_voice',
    name: 'voice.wav',
    kind: 'audio' as const,
    dataUrl: 'data:audio/wav;base64,AAAA',
    sizeBytes: 4,
    addedAt: 'Just now',
  };
  const layer = createNewLayer('audio', 8, 1);
  layer.name = 'voice.wav';
  project.media = [asset];
  project.layers = [layer];

  const repaired = repairProjectMediaLinks(project);
  assert.equal(repaired.layers[0].mediaId, 'med_voice');
  // Already-linked projects come back untouched.
  assert.equal(repairProjectMediaLinks(repaired), repaired);

  const other = { ...asset, id: 'med_other', name: 'other.wav' };
  const ambiguous = repairProjectMediaLinks({ ...project, media: [asset, other] });
  assert.equal(ambiguous.layers[0].mediaId, 'med_voice');

  const unmatched = createNewLayer('audio', 8, 1);
  unmatched.name = 'missing.wav';
  const noMatch = repairProjectMediaLinks({
    ...project,
    media: [asset, other],
    layers: [unmatched],
  });
  assert.equal(noMatch.layers[0].mediaId, undefined);
});

test('instantiateEffect initializes default parameters from catalog', () => {
  const blur = EFFECTS_CATALOG.find((e) => e.id === 'org.motionstudio.gaussian_blur');
  assert.ok(blur);
  const instance = instantiateEffect(blur);
  assert.equal(instance.enabled, true);
  assert.equal(instance.params.radius, 6);
});

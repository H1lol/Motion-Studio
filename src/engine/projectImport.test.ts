import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createNewLayer } from './projectStore';
import { validateImportedProject } from './projectImport';

function validProject() {
  const project = createEmptyProject({
    name: 'Imported comp',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 8,
  });
  project.layers = [createNewLayer('text', 8, 1)];
  return project;
}

test('validateImportedProject accepts a valid project and preserves its layers', () => {
  const source = validProject();
  const result = validateImportedProject(source);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.project.name, 'Imported comp');
  assert.equal(result.project.layers.length, 1);
  assert.equal(result.project.layers[0].type, 'text');
  assert.equal(result.project.width, 1920);
});

test('validateImportedProject supplies safe defaults for older project files', () => {
  const source = validProject() as unknown as Record<string, unknown>;
  delete source.media;
  delete source.markers;
  delete source.nodes;
  delete source.edges;
  delete source.colorGrade;
  delete source.masterGainDb;

  const result = validateImportedProject(source);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.project.media, []);
  assert.deepEqual(result.project.markers, []);
  assert.ok(result.project.nodes.length >= 2);
  assert.ok(result.project.edges.length >= 1);
  assert.equal(typeof result.project.colorGrade.exposure, 'number');
});

test('validateImportedProject rejects malformed JSON values and incomplete project shells', () => {
  assert.equal(validateImportedProject(null).ok, false);
  assert.equal(validateImportedProject('not a project').ok, false);
  assert.equal(validateImportedProject({ name: 'Missing layers' }).ok, false);
  assert.equal(validateImportedProject({ ...validProject(), width: Number.NaN }).ok, false);
  assert.equal(validateImportedProject({ ...validProject(), fps: 0 }).ok, false);
});

test('validateImportedProject rejects malformed layers, transforms, and media records', () => {
  const source = validProject();
  assert.equal(validateImportedProject({ ...source, layers: [{ id: 'broken' }] }).ok, false);

  const badTransform = {
    ...source.layers[0],
    transform: { ...source.layers[0].transform, x: Number.POSITIVE_INFINITY },
  };
  assert.equal(validateImportedProject({ ...source, layers: [badTransform] }).ok, false);
  assert.equal(validateImportedProject({ ...source, media: [{ id: 'media' }] }).ok, false);
});

test('validateImportedProject validates effect parameters, mask properties, and roto points', () => {
  const source = validProject();
  const layer = source.layers[0];
  const validEffect = {
    id: 'fx_blur_1',
    definitionId: 'blur',
    name: 'Blur',
    enabled: true,
    params: { radius: 12 },
  };
  const validMask = {
    id: 'mask_roto_1',
    name: 'Roto',
    shape: 'bezier',
    feather: 2,
    inverted: false,
    enabled: true,
    widthPct: 100,
    heightPct: 100,
    points: [{ x: -0.5, y: 0.25 }],
  };
  const validLayer = { ...layer, effects: [validEffect], masks: [validMask] };
  assert.equal(validateImportedProject({ ...source, layers: [validLayer] }).ok, true);

  const invalidEffect = { ...validEffect, params: { radius: 'heavy' } };
  assert.equal(
    validateImportedProject({ ...source, layers: [{ ...layer, effects: [invalidEffect] }] }).ok,
    false,
  );

  const invalidMaskShape = { ...validMask, shape: 'polygon' };
  assert.equal(
    validateImportedProject({ ...source, layers: [{ ...layer, masks: [invalidMaskShape] }] }).ok,
    false,
  );

  const invalidRotoPoint = { ...validMask, points: [{ x: Number.NaN, y: 0 }] };
  assert.equal(
    validateImportedProject({ ...source, layers: [{ ...layer, masks: [invalidRotoPoint] }] }).ok,
    false,
  );
});

test('validateImportedProject rejects unsupported frame rates, oversized arrays, and malformed node links', () => {
  const source = validProject();
  assert.equal(validateImportedProject({ ...source, fps: 300 }).ok, false);
  assert.equal(validateImportedProject({ ...source, layers: new Array(1001).fill(source.layers[0]) }).ok, false);
  assert.equal(validateImportedProject({ ...source, edges: [{ id: 'bad', fromNodeId: 'n' }] }).ok, false);
});

test('validateImportedProject rejects duplicate object IDs across document collections', () => {
  const source = validProject();
  const duplicateLayer = { ...source.layers[0], id: source.nodes[0].id };
  assert.equal(validateImportedProject({ ...source, layers: [duplicateLayer] }).ok, false);

  const duplicateNode = { ...source.nodes[1], id: source.nodes[0].id };
  assert.equal(validateImportedProject({ ...source, nodes: [source.nodes[0], duplicateNode] }).ok, false);

  const duplicateMarker = { id: source.layers[0].id, time: 1, label: 'Marker', color: '#fff' };
  assert.equal(validateImportedProject({ ...source, markers: [duplicateMarker] }).ok, false);
});

test('validateImportedProject rejects dangling graph, media, parent, and caption references', () => {
  const source = validProject();
  assert.equal(
    validateImportedProject({
      ...source,
      edges: [{ id: 'edge_missing', fromNodeId: 'missing', fromPort: 'out', toNodeId: source.nodes[0].id, toPort: 'in' }],
    }).ok,
    false,
  );
  assert.equal(
    validateImportedProject({
      ...source,
      media: [{ id: 'media_1', name: 'image.png', kind: 'image', dataUrl: 'data:image/png;base64,AA==', sizeBytes: 1, addedAt: 'now' }],
      layers: [{ ...source.layers[0], mediaId: 'media_missing' }],
    }).ok,
    false,
  );
  assert.equal(
    validateImportedProject({ ...source, layers: [{ ...source.layers[0], parentId: 'missing_parent' }] }).ok,
    false,
  );
  assert.equal(
    validateImportedProject({ ...source, captions: [{ id: 'cue_1', startTime: 2, endTime: 1, text: 'invalid' }] }).ok,
    false,
  );
});


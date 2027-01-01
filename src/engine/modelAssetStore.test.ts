import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getModelAssetFormat,
  MAX_MODEL_IMPORT_BYTES,
  validateModelAssetFile,
} from './modelAssetStore';

test('detects supported model formats case-insensitively', () => {
  assert.equal(getModelAssetFormat('scene.GLB'), 'glb');
  assert.equal(getModelAssetFormat('scene.gltf'), 'gltf');
  assert.equal(getModelAssetFormat('character.obj'), 'obj');
  assert.equal(getModelAssetFormat('terrain.stl'), 'stl');
  assert.equal(getModelAssetFormat('rig.fbx'), 'fbx');
});

test('requires Blender projects to be exported as GLB before import', () => {
  const result = validateModelAssetFile({ name: 'scene.blend', size: 100 });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /export glTF 2\.0/i);
});

test('rejects unknown, empty and oversized files', () => {
  assert.equal(validateModelAssetFile({ name: 'archive.zip', size: 10 }).ok, false);
  assert.equal(validateModelAssetFile({ name: 'model.glb', size: 0 }).ok, false);
  const oversized = validateModelAssetFile({ name: 'model.glb', size: MAX_MODEL_IMPORT_BYTES + 1 });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.match(oversized.message, /1026 MB/);
});

test('accepts a model at the configured 1026 MB boundary', () => {
  const result = validateModelAssetFile({ name: 'model.glb', size: MAX_MODEL_IMPORT_BYTES });
  assert.deepEqual(result, { ok: true, format: 'glb' });
});

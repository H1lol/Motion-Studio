import test from 'node:test';
import assert from 'node:assert/strict';
import { createUniqueId } from './uniqueId';

test('createUniqueId creates distinct prefixed IDs during rapid additions', () => {
  const ids = Array.from({ length: 2500 }, () => createUniqueId('node'));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.startsWith('node_')));
});

test('createUniqueId fallback remains unique when crypto UUID support is unavailable', () => {
  const ids = Array.from({ length: 1500 }, () => createUniqueId('edge', null));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.startsWith('edge_')));
});

test('createUniqueId falls back when the platform UUID provider throws', () => {
  const id = createUniqueId('project', () => {
    throw new Error('UUID source unavailable');
  });
  assert.match(id, /^project_[a-z0-9]+_[a-z0-9]+_[a-z0-9]+$/);
});

test('createUniqueId sanitizes prefixes and normalizes UUID output', () => {
  const id = createUniqueId('Node Graph / Layer', () => '123e4567-e89b-12d3-a456-426614174000');
  assert.equal(id, 'node_graph_layer_123e4567e89b12d3a456426614174000');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileSelectedId } from './selectionState';

const layers = [{ id: 'layer-a' }, { id: 'layer-b' }, { id: 'layer-c' }];

test('reconcileSelectedId preserves selection while its object still exists', () => {
  assert.equal(reconcileSelectedId('layer-b', layers), 'layer-b');
});

test('reconcileSelectedId falls back after undo removes the selected object', () => {
  const afterUndo = [{ id: 'layer-a' }, { id: 'layer-c' }];
  assert.equal(reconcileSelectedId('layer-b', afterUndo), 'layer-a');
});

test('reconcileSelectedId chooses the first available item when no selection exists', () => {
  assert.equal(reconcileSelectedId(null, layers), 'layer-a');
});

test('reconcileSelectedId returns null for an empty collection', () => {
  assert.equal(reconcileSelectedId('stale-id', []), null);
});

test('reconcileSelectedId does not keep IDs that only belong to another document', () => {
  const nextDocument = [{ id: 'node-input' }, { id: 'node-output' }];
  assert.equal(reconcileSelectedId('layer-b', nextDocument), 'node-input');
});

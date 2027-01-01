import test from 'node:test';
import assert from 'node:assert/strict';
import { persistProjects } from './storagePersistence';

test('persistProjects writes a JSON project list and reports success', () => {
  const values = new Map<string, string>();
  const result = persistProjects('motion_projects', [{ id: 'p1', name: 'Edit' }], () => ({
    setItem: (key, value) => values.set(key, value),
  }));

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(JSON.parse(values.get('motion_projects') ?? 'null'), [{ id: 'p1', name: 'Edit' }]);
});

test('persistProjects reports a storage quota error instead of claiming success', () => {
  const quotaError = Object.assign(new Error('storage quota exceeded'), { name: 'QuotaExceededError' });
  const result = persistProjects('motion_projects', [{ id: 'p1' }], () => ({
    setItem: () => { throw quotaError; },
  }));

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'quota');
    assert.match(result.message, /storage is full/i);
  }
});

test('persistProjects reports blocked storage access', () => {
  const securityError = Object.assign(new Error('storage is blocked'), { name: 'SecurityError' });
  const result = persistProjects('motion_projects', [], () => { throw securityError; });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'unavailable');
    assert.match(result.message, /storage is unavailable/i);
  }
});

test('persistProjects reports cyclic serialization failures', () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  const result = persistProjects('motion_projects', [cyclic], () => ({
    setItem: () => { throw new Error('setItem should not run'); },
  }));

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'serialization');
    assert.match(result.message, /could not be serialized/i);
  }
});

test('persistProjects never asks for storage when serialization fails', () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  let storageRequested = false;
  const result = persistProjects('motion_projects', [cyclic], () => {
    storageRequested = true;
    return { setItem: () => {} };
  });

  assert.equal(result.ok, false);
  assert.equal(storageRequested, false);
});

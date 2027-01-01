import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECT_AUTOSAVE_INTERVAL_MS,
  loadProjectCollection,
  saveProjectCollection,
  type LegacyProjectCollection,
  type ProjectCollectionBackend,
} from './projectPersistence';

function memoryBackend<T>(initial: T[] | null = null): ProjectCollectionBackend<T> {
  let values = initial;
  return {
    async read() { return values; },
    async write(next) { values = next; },
  };
}

function legacyStorage<T>(initial: T[] = [], failWrite = false, source: 'legacy' | 'indexeddb' | 'none' = 'none') {
  let values = initial;
  let cleared = false;
  const legacy: LegacyProjectCollection<T> = {
    read: () => values,
    write: (next) => {
      if (failWrite) return {
        ok: false,
        reason: 'quota',
        message: 'Legacy storage quota exceeded.',
      };
      values = next;
      return { ok: true };
    },
    clear: () => { values = []; cleared = true; },
    preference: () => source,
  };
  return { legacy, get values() { return values; }, get cleared() { return cleared; } };
}

test('autosave interval keeps recent edits recoverable within five seconds', () => {
  assert.equal(PROJECT_AUTOSAVE_INTERVAL_MS, 5 * 1000);
});

test('fails closed when a legacy marker remains but its payload is empty and IndexedDB is unavailable', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { throw new Error('IndexedDB unavailable'); },
    async write() { throw new Error('IndexedDB unavailable'); },
  };
  const legacy = legacyStorage<{ id: string }>([], false, 'legacy');
  await assert.rejects(
    () => loadProjectCollection(db, legacy.legacy),
    /saved project database is temporarily unavailable/i,
  );
});

test('loads IndexedDB data as authoritative and clears the migrated localStorage copy', async () => {
  const db = memoryBackend([{ id: 'db-project' }]);
  const legacy = legacyStorage([{ id: 'old-project' }]);
  const loaded = await loadProjectCollection(db, legacy.legacy);
  assert.deepEqual(loaded, [{ id: 'db-project' }]);
  assert.equal(legacy.cleared, true);
  assert.deepEqual(legacy.values, []);
});

test('migrates the legacy collection into IndexedDB when the database is empty', async () => {
  const db = memoryBackend<{ id: string }>(null);
  const legacy = legacyStorage([{ id: 'legacy-project' }]);
  const loaded = await loadProjectCollection(db, legacy.legacy);
  assert.deepEqual(loaded, [{ id: 'legacy-project' }]);
  assert.deepEqual(await db.read(), [{ id: 'legacy-project' }]);
  assert.equal(legacy.cleared, true);
});

test('keeps the legacy copy when IndexedDB is blocked or unavailable', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { throw new Error('blocked'); },
    async write() { throw new Error('blocked'); },
  };
  const legacy = legacyStorage([{ id: 'fallback-project' }]);
  assert.deepEqual(await loadProjectCollection(db, legacy.legacy), [{ id: 'fallback-project' }]);
  assert.equal(legacy.cleared, false);
});

test('reports legacy quota failure when IndexedDB and localStorage both fail', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { return null; },
    async write() { throw new Error('quota'); },
  };
  const legacy = legacyStorage<{ id: string }>([], true);
  const result = await saveProjectCollection(db, [{ id: 'large-project' }], legacy.legacy);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'quota');
});

test('serializes project saves in call order and saves the latest collection last', async () => {
  const saved: string[][] = [];
  const backend: ProjectCollectionBackend<{ id: string }> = {
    async read() { return null; },
    async write(projects) {
      await new Promise((resolve) => setTimeout(resolve, projects[0]?.id === 'first' ? 20 : 0));
      saved.push(projects.map((p) => p.id));
    },
  };
  const legacy = legacyStorage<{ id: string }>();
  await Promise.all([
    saveProjectCollection(backend, [{ id: 'first' }], legacy.legacy),
    saveProjectCollection(backend, [{ id: 'second' }], legacy.legacy),
  ]);
  assert.deepEqual(saved, [['first'], ['second']]);
});


test('a newer marked fallback is restored before an older IndexedDB snapshot', async () => {
  const db = memoryBackend([{ id: 'older-database-copy' }]);
  const legacy = legacyStorage([{ id: 'newer-fallback-copy' }], false, 'legacy');
  const loaded = await loadProjectCollection(db, legacy.legacy);
  assert.deepEqual(loaded, [{ id: 'newer-fallback-copy' }]);
  assert.deepEqual(await db.read(), [{ id: 'newer-fallback-copy' }]);
  assert.equal(legacy.cleared, true);
});

test('does not present an empty collection when known primary storage is unavailable', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { throw new Error('database closed'); },
    async write() { throw new Error('database closed'); },
    canFallbackToLegacy: () => false,
  };
  const legacy = legacyStorage<{ id: string }>([], false, 'indexeddb');
  await assert.rejects(loadProjectCollection(db, legacy.legacy), /saved project database is temporarily unavailable/i);
});

test('does not write a stale localStorage shadow after IndexedDB becomes authoritative', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { return [{ id: 'last-saved' }]; },
    async write() { throw new Error('quota'); },
    canFallbackToLegacy: () => false,
  };
  const legacy = legacyStorage<{ id: string }>([{ id: 'stale-copy' }], false, 'indexeddb');
  const result = await saveProjectCollection(db, [{ id: 'unsaved-new' }], legacy.legacy);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'unavailable');
  assert.deepEqual(legacy.values, [{ id: 'stale-copy' }]);
});


test('does not open a stale fallback copy when the marked primary IndexedDB cannot be read', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { throw new Error('database temporarily unavailable'); },
    async write() { throw new Error('database temporarily unavailable'); },
  };
  const legacy = legacyStorage([{ id: 'stale-local-copy' }], false, 'indexeddb');
  await assert.rejects(
    loadProjectCollection(db, legacy.legacy),
    /saved project database is temporarily unavailable/i,
  );
  assert.deepEqual(legacy.values, [{ id: 'stale-local-copy' }]);
  assert.equal(legacy.cleared, false);
});

test('does not replace a missing marked primary database with a stale fallback collection', async () => {
  const db: ProjectCollectionBackend<{ id: string }> = {
    async read() { return null; },
    async write() { throw new Error('database missing'); },
  };
  const legacy = legacyStorage([{ id: 'stale-local-copy' }], false, 'indexeddb');
  await assert.rejects(
    loadProjectCollection(db, legacy.legacy),
    /saved project database is temporarily unavailable/i,
  );
  assert.equal(legacy.cleared, false);
});


test('uses authoritative IndexedDB data even when clearing a stale fallback fails', async () => {
  const backend: ProjectCollectionBackend<{ id: string }> = {
    async read() { return [{ id: 'new-database-project' }]; },
    async write() {},
  };
  const legacy: LegacyProjectCollection<{ id: string }> = {
    read: () => [{ id: 'stale-local-project' }],
    write: () => ({ ok: true }),
    clear: () => { throw new Error('localStorage cleanup blocked'); },
    preference: () => 'none',
  };
  assert.deepEqual(
    await loadProjectCollection(backend, legacy),
    [{ id: 'new-database-project' }],
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getStaleMediaCacheIds } from './mediaCache';

test('media cache retains only entries whose IDs and sources are still active', () => {
  const cache = new Map([
    ['kept', { src: 'data:image/png;base64,AAA' }],
    ['removed', { src: 'data:image/png;base64,BBB' }],
    ['replaced', { src: 'data:image/png;base64,OLD' }],
  ]);
  const active = new Map([
    ['kept', 'data:image/png;base64,AAA'],
    ['replaced', 'data:image/png;base64,NEW'],
    ['new', 'data:image/png;base64,CCC'],
  ]);
  assert.deepEqual(getStaleMediaCacheIds(cache, active), ['removed', 'replaced']);
});

test('media cache pruning is safe for an empty project and empty cache', () => {
  assert.deepEqual(getStaleMediaCacheIds(new Map(), new Map()), []);
  assert.deepEqual(
    getStaleMediaCacheIds(new Map([['old', { src: 'old' }]]), new Map()),
    ['old'],
  );
});

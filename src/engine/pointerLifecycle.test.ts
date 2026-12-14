import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePointerEndAction } from './pointerLifecycle';

test('only pointerup commits a gesture', () => {
  assert.equal(resolvePointerEndAction('pointerup'), 'commit');
  assert.equal(resolvePointerEndAction('pointercancel'), 'rollback');
  assert.equal(resolvePointerEndAction('lostpointercapture'), 'rollback');
  assert.equal(resolvePointerEndAction('unmount'), 'rollback');
});

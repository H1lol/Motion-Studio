import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDocumentVisibilityAction } from './documentLifecycle';

test('a visible document leaves playback and recording unchanged', () => {
  assert.deepEqual(resolveDocumentVisibilityAction(false, true, true), {
    pausePlayback: false,
    cancelWebmRecording: false,
  });
});

test('backgrounding pauses active playback', () => {
  assert.deepEqual(resolveDocumentVisibilityAction(true, true, false), {
    pausePlayback: true,
    cancelWebmRecording: false,
  });
});

test('backgrounding cancels frame-driven WebM recording', () => {
  assert.deepEqual(resolveDocumentVisibilityAction(true, false, true), {
    pausePlayback: false,
    cancelWebmRecording: true,
  });
});

test('backgrounding an idle editor is a no-op', () => {
  assert.deepEqual(resolveDocumentVisibilityAction(true, false, false), {
    pausePlayback: false,
    cancelWebmRecording: false,
  });
});

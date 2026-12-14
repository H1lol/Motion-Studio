import test from 'node:test';
import assert from 'node:assert/strict';
import { isCurrentRenderResult } from './renderLifecycle';

const current = {
  mounted: true,
  requestVersion: 12,
  currentVersion: 12,
  requestProjectId: 'project-current',
  currentProjectId: 'project-current',
};

test('current render result is accepted for the active mounted project', () => {
  assert.equal(isCurrentRenderResult(current), true);
});

test('stale render version is ignored', () => {
  assert.equal(isCurrentRenderResult({ ...current, requestVersion: 11 }), false);
});

test('render from a previous project is ignored even if its version matches', () => {
  assert.equal(isCurrentRenderResult({ ...current, requestProjectId: 'project-old' }), false);
});

test('render after viewer unmount is ignored', () => {
  assert.equal(isCurrentRenderResult({ ...current, mounted: false }), false);
});

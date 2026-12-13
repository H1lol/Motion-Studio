import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMobilePaneAfterWorkspaceChange } from './workspaceNavigation';

test('keeps the selected pane when the active workspace is reselected', () => {
  assert.equal(resolveMobilePaneAfterWorkspaceChange('Edit', 'Edit', 'inspector'), 'inspector');
});

test('returns to the viewer when switching between editing workspaces', () => {
  assert.equal(resolveMobilePaneAfterWorkspaceChange('Edit', 'Animation', 'inspector'), 'viewer');
  assert.equal(resolveMobilePaneAfterWorkspaceChange('3D', 'Color', 'inspector'), 'viewer');
});

test('returns to the viewer when closing export back to the prior workspace', () => {
  assert.equal(resolveMobilePaneAfterWorkspaceChange('Export', 'Edit', 'inspector'), 'viewer');
});

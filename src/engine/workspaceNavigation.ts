import type { WorkspaceId } from './types';

export type MobileEditorPane = 'viewer' | 'inspector';

/**
 * A workspace change should return the phone editor to its primary work
 * surface. Keep the current pane only when the user re-selects the same task.
 */
export function resolveMobilePaneAfterWorkspaceChange(
  currentWorkspace: WorkspaceId,
  nextWorkspace: WorkspaceId,
  currentPane: MobileEditorPane,
): MobileEditorPane {
  return currentWorkspace === nextWorkspace ? currentPane : 'viewer';
}

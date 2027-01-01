export interface StorageWriter {
  setItem(key: string, value: string): void;
}

export type PersistenceFailureReason = 'quota' | 'serialization' | 'unavailable';

export type PersistenceResult =
  | { ok: true }
  | { ok: false; reason: PersistenceFailureReason; message: string };

function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  return (error as { name?: unknown }).name === 'QuotaExceededError' ||
    (error as { name?: unknown }).name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/**
 * Persist a project list without hiding the failure mode from the caller.
 * The provider is lazy so even reading window.localStorage can be caught when
 * browsers or Android WebView storage access is blocked.
 */
export function persistProjects<T>(
  key: string,
  projects: T[],
  getStorage: () => StorageWriter,
): PersistenceResult {
  let serialized: string;
  try {
    serialized = JSON.stringify(projects);
    if (typeof serialized !== 'string') {
      return {
        ok: false,
        reason: 'serialization',
        message: 'Could not save this project list because it could not be serialized.',
      };
    }
  } catch {
    return {
      ok: false,
      reason: 'serialization',
      message: 'Could not save this project list because its data could not be serialized.',
    };
  }

  try {
    getStorage().setItem(key, serialized);
    return { ok: true };
  } catch (error) {
    if (isQuotaError(error)) {
      return {
        ok: false,
        reason: 'quota',
        message: 'Save failed: device storage is full. Export a project backup or free up storage, then try Save again.',
      };
    }
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Save failed: app storage is unavailable. Your latest edits are not stored; try again after reopening the app.',
    };
  }
}

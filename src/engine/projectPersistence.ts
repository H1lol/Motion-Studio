import type { MotionProject } from './types';
import type { PersistenceResult } from './storagePersistence';

const DATABASE_NAME = 'motion-studio-projects';
const DATABASE_VERSION = 2;
const COLLECTION_STORE = 'collections';
export const MODEL_ASSET_STORE = 'model-assets';
const PROJECTS_COLLECTION_KEY = 'projects-v1';
export const PROJECT_AUTOSAVE_INTERVAL_MS = 5 * 1000;

export interface ProjectCollectionBackend<T> {
  read(): Promise<T[] | null>;
  write(projects: T[]): Promise<void>;
  canFallbackToLegacy?: () => boolean;
}

export interface LegacyProjectCollection<T> {
  read(): T[];
  write(projects: T[]): PersistenceResult;
  clear(): void;
  preference?: () => 'legacy' | 'indexeddb' | 'none';
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(COLLECTION_STORE)) {
        database.createObjectStore(COLLECTION_STORE);
      }
      if (!database.objectStoreNames.contains(MODEL_ASSET_STORE)) {
        database.createObjectStore(MODEL_ASSET_STORE, { keyPath: 'id' });
      }
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open project storage.'));
    request.onblocked = () => reject(new Error('Project storage upgrade is blocked by another app window.'));
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

/** Shared database handle for binary assets stored beside the project collection. */
export function openProjectAssetDatabase(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }
  return openDatabase(window.indexedDB);
}

/** IndexedDB keeps binary-sized project payloads out of the small localStorage quota. */
export function createIndexedDbProjectBackend(
  factoryProvider: () => IDBFactory = () => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      throw new Error('IndexedDB is unavailable in this browser.');
    }
    return window.indexedDB;
  },
): ProjectCollectionBackend<MotionProject> {
  const open = () => openDatabase(factoryProvider());
  let indexedDbIsAuthoritative = false;

  return {
    canFallbackToLegacy: () => !indexedDbIsAuthoritative,
    async read() {
      const database = await open();
      return new Promise<MotionProject[] | null>((resolve, reject) => {
        let value: MotionProject[] | null = null;
        let settled = false;
        const finish = (error?: unknown) => {
          if (settled) return;
          settled = true;
          database.close();
          if (error) reject(error);
          else resolve(value);
        };
        let transaction: IDBTransaction;
        try {
          transaction = database.transaction(COLLECTION_STORE, 'readonly');
          const request = transaction.objectStore(COLLECTION_STORE).get(PROJECTS_COLLECTION_KEY);
          request.onsuccess = () => {
            value = Array.isArray(request.result) ? request.result as MotionProject[] : null;
            if (value !== null) indexedDbIsAuthoritative = true;
          };
          request.onerror = () => finish(request.error ?? new Error('Could not read saved projects.'));
          transaction.oncomplete = () => finish();
          transaction.onerror = () => finish(transaction.error ?? new Error('Could not read saved projects.'));
          transaction.onabort = () => finish(transaction.error ?? new Error('Project read was aborted.'));
        } catch (error) {
          finish(error);
        }
      });
    },

    async write(projects) {
      const database = await open();
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: unknown) => {
          if (settled) return;
          settled = true;
          database.close();
          if (error) reject(error);
          else resolve();
        };
        try {
          const transaction = database.transaction(COLLECTION_STORE, 'readwrite');
          transaction.objectStore(COLLECTION_STORE).put(projects, PROJECTS_COLLECTION_KEY);
          transaction.oncomplete = () => {
            indexedDbIsAuthoritative = true;
            finish();
          };
          transaction.onerror = () => finish(transaction.error ?? new Error('Could not save projects.'));
          transaction.onabort = () => finish(transaction.error ?? new Error('Project save was aborted.'));
        } catch (error) {
          finish(error);
        }
      });
    },
  };
}

let writeQueue: Promise<void> = Promise.resolve();

/** Restore the IndexedDB collection, migrating the legacy localStorage copy once. */
export async function loadProjectCollection<T>(
  backend: ProjectCollectionBackend<T>,
  legacy: LegacyProjectCollection<T>,
): Promise<T[]> {
  const previous = legacy.read();
  const preference = legacy.preference?.() ?? 'none';

  // A marked fallback was written after an IndexedDB snapshot failed. Restore
  // it before reading the older primary record.
  if (preference === 'legacy' && previous.length > 0) {
    try {
      await backend.write(previous);
      try {
        legacy.clear();
      } catch {
        // IndexedDB now contains the fallback copy; failed cleanup must not
        // make this loader return a potentially stale record.
      }
    } catch {
      // The newer fallback remains the readable source.
    }
    return previous;
  }

  let stored: T[] | null;
  try {
    stored = await backend.read();
  } catch (error) {
    if (preference !== 'none') {
      // A declared backend must not silently become an empty project list.
      // Surface one stable recovery message regardless of the lower-level IDB
      // error so callers and users know the saved collection is being protected.
      throw new Error(
        'The saved project database is temporarily unavailable. Your projects have not been deleted; reopen Motion Studio and retry before creating or importing new projects.',
        { cause: error },
      );
    }
    return previous;
  }

  if (stored !== null) {
    try {
      legacy.clear();
    } catch {
      // The read result is already authoritative. A failed best-effort cleanup
      // must never cause an older localStorage copy to replace it.
    }
    return stored;
  }

  if (preference === 'indexeddb') {
    throw new Error('The saved project database is temporarily unavailable or its collection is missing. Your projects have not been deleted; reopen Motion Studio and retry before creating or importing new projects.');
  }

  if (previous.length > 0) {
    try {
      await backend.write(previous);
      try {
        legacy.clear();
      } catch {
        // The committed IndexedDB copy remains authoritative on next launch.
      }
    } catch {
      // Keep the old copy intact; the caller can continue with the fallback.
    }
  }
  return previous;
}

/** Serialize writes so a slow earlier save cannot overwrite a newer project list. */
export function saveProjectCollection<T>(
  backend: ProjectCollectionBackend<T>,
  projects: T[],
  legacy: LegacyProjectCollection<T>,
): Promise<PersistenceResult> {
  const operation = writeQueue.then(async () => {
    try {
      await backend.write(projects);
      legacy.clear();
      return { ok: true } as const;
    } catch {
      if (backend.canFallbackToLegacy && !backend.canFallbackToLegacy()) {
        return {
          ok: false as const,
          reason: 'unavailable' as const,
          message: 'Save failed: the existing project database could not be updated. Your last committed project copy is kept intact; the latest edits are still unsaved. Reopen the app or retry when device storage is available.',
        };
      }
      return legacy.write(projects);
    }
  });
  writeQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

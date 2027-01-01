import { MODEL_ASSET_STORE, openProjectAssetDatabase } from './projectPersistence';

export type ModelAssetFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx';

export const MAX_MODEL_IMPORT_BYTES = 1026 * 1024 * 1024;

export interface ModelAssetRecord {
  id: string;
  name: string;
  format: ModelAssetFormat;
  sizeBytes: number;
  blob: Blob;
}

export interface ModelAssetSummary {
  id: string;
  name: string;
  format: ModelAssetFormat;
  sizeBytes: number;
}

const MODEL_FORMATS = new Set<ModelAssetFormat>(['glb', 'gltf', 'obj', 'stl', 'fbx']);

export function getModelAssetFormat(fileName: string): ModelAssetFormat | null {
  const ext = fileName.trim().toLowerCase().split('.').pop() ?? '';
  return MODEL_FORMATS.has(ext as ModelAssetFormat) ? ext as ModelAssetFormat : null;
}

export function validateModelAssetFile(
  file: Pick<File, 'name' | 'size'>,
): { ok: true; format: ModelAssetFormat } | { ok: false; message: string } {
  const format = getModelAssetFormat(file.name);
  if (!format) {
    if (file.name.toLowerCase().endsWith('.blend')) {
      return {
        ok: false,
        message: 'Blender .blend projects cannot be opened directly in the mobile editor. In Blender, export glTF 2.0 (.glb) using File → Export → glTF 2.0, then import the resulting GLB here.',
      };
    }
    return {
      ok: false,
      message: 'Unsupported 3D format. Import GLB, glTF, OBJ, STL or FBX.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, message: 'The selected model file is empty or unreadable.' };
  }
  if (file.size > MAX_MODEL_IMPORT_BYTES) {
    return {
      ok: false,
      message: 'The model exceeds Motion Studio’s 1026 MB import limit.',
    };
  }
  return { ok: true, format };
}

function closeAfter<T>(database: IDBDatabase, promise: Promise<T>): Promise<T> {
  return promise.finally(() => database.close());
}

/** Store model binaries separately from JSON project documents. */
export async function saveModelAsset(file: File, id: string): Promise<ModelAssetSummary> {
  const validation = validateModelAssetFile(file);
  if (!validation.ok) throw new Error(validation.message);
  const database = await openProjectAssetDatabase();
  const record: ModelAssetRecord = {
    id,
    name: file.name,
    format: validation.format,
    sizeBytes: file.size,
    blob: file,
  };
  const write = new Promise<void>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(MODEL_ASSET_STORE, 'readwrite');
      transaction.objectStore(MODEL_ASSET_STORE).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not store the 3D model.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The 3D model import was cancelled.'));
    } catch (error) {
      reject(error);
    }
  });
  await closeAfter(database, write);
  return { id, name: file.name, format: validation.format, sizeBytes: file.size };
}

export async function loadModelAsset(id: string): Promise<ModelAssetRecord | null> {
  const database = await openProjectAssetDatabase();
  const read = new Promise<ModelAssetRecord | null>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(MODEL_ASSET_STORE, 'readonly');
      const request = transaction.objectStore(MODEL_ASSET_STORE).get(id);
      request.onsuccess = () => resolve((request.result as ModelAssetRecord | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Could not read the stored 3D model.'));
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not read the stored 3D model.'));
    } catch (error) {
      reject(error);
    }
  });
  return closeAfter(database, read);
}

export async function deleteModelAsset(id: string): Promise<void> {
  const database = await openProjectAssetDatabase();
  const remove = new Promise<void>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(MODEL_ASSET_STORE, 'readwrite');
      transaction.objectStore(MODEL_ASSET_STORE).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not remove the 3D model.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Model removal was aborted.'));
    } catch (error) {
      reject(error);
    }
  });
  await closeAfter(database, remove);
}

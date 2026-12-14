import type { MediaAsset, MotionProject } from './types';
import { createEmptyProject, createNewLayer } from './projectStore';

/** Infer supported media from its MIME type, falling back to the file extension. */
export function inferMediaKind(
  mimeType: string | undefined,
  fileName: string,
): MediaAsset['kind'] | null {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';

  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'svg'].includes(extension)) {
    return 'image';
  }
  if (['mp4', 'm4v', 'mov', 'webm', 'mkv', '3gp', 'avi', 'mpeg', 'mpg'].includes(extension)) {
    return 'video';
  }
  if (['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus'].includes(extension)) {
    return 'audio';
  }
  return null;
}

/**
 * Create one starter project containing every successfully imported asset.
 * The first asset determines the project name; all assets become editable
 * layers so selecting several files never silently discards the later items.
 */
export function createMediaImportProject(assets: MediaAsset[]): MotionProject | null {
  if (assets.length === 0) return null;

  const firstAsset = assets[0];
  const baseName = firstAsset.name.replace(/\.[^/.]+$/, '').trim() || 'Media Composition';
  const name = assets.length > 1 ? `${baseName} + ${assets.length - 1} more` : baseName;
  const knownDurations = assets
    .map((asset) => asset.duration)
    .filter((duration): duration is number => typeof duration === 'number' && Number.isFinite(duration) && duration > 0);
  const duration = Math.max(1, Math.min(600, Math.ceil(knownDurations.length ? Math.max(...knownDurations) : 8)));

  const project = createEmptyProject({
    name,
    width: firstAsset.width && firstAsset.width > 0 ? firstAsset.width : 1920,
    height: firstAsset.height && firstAsset.height > 0 ? firstAsset.height : 1080,
    fps: 30,
    duration,
  });
  project.media = [...assets];
  project.layers = assets.map((asset, index) =>
    createNewLayer(asset.kind === 'audio' ? 'audio' : asset.kind === 'video' ? 'video' : 'image', duration, index + 1, asset),
  );
  return project;
}

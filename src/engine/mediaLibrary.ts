import type { MediaAsset } from './types';

export type MediaKindFilter = 'all' | MediaAsset['kind'];

/** Filter a project media collection by file type and a case-insensitive name query. */
export function filterMediaAssets(
  assets: readonly MediaAsset[],
  query: string,
  kind: MediaKindFilter = 'all',
): MediaAsset[] {
  const normalized = query.trim().toLocaleLowerCase();
  return assets.filter((asset) => {
    if (kind !== 'all' && asset.kind !== kind) return false;
    if (!normalized) return true;
    return asset.name.toLocaleLowerCase().includes(normalized);
  });
}

/** Human-readable media size for the asset browser. */
export function formatMediaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const precision = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

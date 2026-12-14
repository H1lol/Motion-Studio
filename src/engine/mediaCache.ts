export interface MediaCacheEntry {
  src: string;
}

export function getStaleMediaCacheIds<T extends MediaCacheEntry>(
  cache: ReadonlyMap<string, T>,
  activeSources: ReadonlyMap<string, string>,
): string[] {
  const stale: string[] = [];
  for (const [id, entry] of cache) {
    if (activeSources.get(id) !== entry.src) stale.push(id);
  }
  return stale;
}

type UuidFactory = () => string;

function getDefaultUuidFactory(): UuidFactory | null {
  try {
    const cryptoSource = globalThis.crypto;
    if (cryptoSource && typeof cryptoSource.randomUUID === 'function') {
      return () => cryptoSource.randomUUID();
    }
  } catch {
    // Some older Android WebViews expose a restricted crypto object.
  }
  return null;
}

let fallbackCounter = 0;
const defaultUuidFactory = getDefaultUuidFactory();

/**
 * Generate a prefixed ID for user-created document objects.
 * Prefer the platform UUID source; fall back to a monotonic runtime counter
 * plus time and entropy so rapid same-tick edits do not reuse IDs on WebViews
 * that lack crypto.randomUUID().
 */
export function createUniqueId(
  prefix: string,
  uuidFactory: UuidFactory | null = defaultUuidFactory,
): string {
  const safePrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'id';

  if (uuidFactory) {
    try {
      const token = uuidFactory().replace(/[^a-z0-9]/gi, '').toLowerCase();
      if (token.length >= 24) return `${safePrefix}_${token}`;
    } catch {
      // Fall back to a monotonic runtime ID.
    }
  }

  fallbackCounter = fallbackCounter >= Number.MAX_SAFE_INTEGER ? 1 : fallbackCounter + 1;
  const timestamp = Date.now().toString(36);
  const counter = fallbackCounter.toString(36);
  const entropy = Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return `${safePrefix}_${timestamp}_${counter}_${entropy}`;
}

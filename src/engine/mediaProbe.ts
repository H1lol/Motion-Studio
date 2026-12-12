/**
 * Read the duration of an audio or video data URL without adding it to the
 * page. Resolves to null when the browser cannot decode the file, or after a
 * short timeout so an import never hangs on a bad file.
 */
export function probeMediaDuration(
  dataUrl: string,
  kind: 'audio' | 'video',
  timeoutMs = 4000,
): Promise<number | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.removeAttribute('src');
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const d = el.duration;
      finish(Number.isFinite(d) && d > 0 ? Math.round(d * 100) / 100 : null);
    };
    el.onerror = () => finish(null);
    el.src = dataUrl;
  });
}

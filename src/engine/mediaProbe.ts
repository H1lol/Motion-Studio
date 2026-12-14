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
      el.onloadedmetadata = null;
      el.onerror = null;
      try {
        el.pause();
        el.removeAttribute('src');
        // load() aborts any pending metadata/decode work and releases the
        // detached media element's source after a successful probe or timeout.
        el.load();
      } catch {
        // Some WebViews reject load() during teardown; the probe is settled.
      }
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

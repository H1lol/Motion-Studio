import type { MotionProject, RenderJob } from './types';

export interface NativeHistogram {
  red: number[];
  green: number[];
  blue: number[];
  luma: number[];
}

export interface NativeRenderResponse {
  ok: boolean;
  cached?: boolean;
  framePngDataUrl?: string;
  width?: number;
  height?: number;
  frameMs?: number;
  decoderBackend?: string;
  histogram?: NativeHistogram;
  msprojJson?: string;
  signature?: number | string;
  error?: string;
}

export interface NativeHealthResponse {
  ok: boolean;
  engine?: string;
  decoderBackend?: string;
  fonts?: string[];
  error?: string;
}

export interface NativeExportResponse {
  ok: boolean;
  fileName?: string;
  downloadUrl?: string;
  frames?: number;
  elapsedMs?: number;
  sizeBytes?: number;
  error?: string;
}

/** Android WebView injects this object when the APK is running. */
interface MotionStudioNativeBridge {
  health(): string;
  init(width: number, height: number): string;
  newProject(name: string, width: number, height: number, fps: number): string;
  loadProject(json: string): string;
  projectJson(): string;
  seek(seconds: number): string;
  play(): string;
  pause(): string;
  renderSignature(): string;
  renderFrame(): string;
  renderFramePng(): string;
  previewState(): string;
  export(json: string): string;
}

declare global {
  interface Window {
    MotionStudioNative?: MotionStudioNativeBridge;
  }
}

function androidBridge(): MotionStudioNativeBridge | null {
  if (typeof window === 'undefined') return null;
  return window.MotionStudioNative ?? null;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function fetchNativeEngineHealth(): Promise<NativeHealthResponse> {
  const bridge = androidBridge();
  if (bridge) {
    return parseJson<NativeHealthResponse>(bridge.health(), { ok: false, error: 'bad health payload' });
  }
  const res = await fetch('/api/engine/health');
  return (await res.json()) as NativeHealthResponse;
}

export async function renderFrameViaNativeEngine(
  project: MotionProject,
  time: number,
  width: number,
  height: number,
  signal?: AbortSignal,
  requirePng = false,
): Promise<NativeRenderResponse> {
  const bridge = androidBridge();
  if (bridge) {
    // Ensure the native document matches the web project, then seek + render.
    const loaded = parseJson<{ ok?: boolean; error?: string }>(
      bridge.loadProject(JSON.stringify(project)),
      { ok: false, error: 'load failed' },
    );
    if (!loaded.ok) {
      // First run: try init + new project, then load again.
      bridge.init(width, height);
      bridge.newProject(project.name || 'Untitled', width, height, project.fps || 30);
      const again = parseJson<{ ok?: boolean; error?: string }>(
        bridge.loadProject(JSON.stringify(project)),
        { ok: false, error: 'load failed' },
      );
      if (!again.ok) {
        return { ok: false, error: again.error || loaded.error || 'native load failed' };
      }
    }
    bridge.seek(time);

    // Prefer the PNG path when the UI needs pixels (preview canvas).
    if (requirePng && typeof bridge.renderFramePng === 'function') {
      const png = parseJson<NativeRenderResponse>(bridge.renderFramePng(), { ok: false });
      return png;
    }

    const rendered = parseJson<NativeRenderResponse>(bridge.renderFrame(), { ok: false });
    // Legacy path without PNG; mark as cached so callers know pixels are missing.
    if (requirePng && rendered.ok && !rendered.framePngDataUrl) {
      rendered.cached = true;
    }
    return rendered;
  }

  const res = await fetch('/api/engine/render', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, time, width, height, requirePng }),
    signal,
  });
  return (await res.json()) as NativeRenderResponse;
}

export async function exportViaNativeEngine(
  project: MotionProject,
  job: Pick<RenderJob, 'width' | 'height' | 'fps' | 'codec' | 'bitrateMbps' | 'preset' | 'outputName'>,
): Promise<NativeExportResponse> {
  const bridge = androidBridge();
  if (bridge) {
    if (typeof bridge.export === 'function') {
      const payload = JSON.stringify({
        project,
        width: job.width,
        height: job.height,
        fps: job.fps,
        codec: job.codec,
        bitrateMbps: job.bitrateMbps,
        preset: job.preset,
        outputName: job.outputName,
      });
      return parseJson<NativeExportResponse>(bridge.export(payload), {
        ok: false,
        error: 'export bridge returned invalid JSON',
      });
    }
    return {
      ok: false,
      error: 'Export from the WebView bridge is not wired yet — use the native export path.',
    };
  }

  const res = await fetch('/api/engine/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project,
      width: job.width,
      height: job.height,
      fps: job.fps,
      codec: job.codec,
      bitrateMbps: job.bitrateMbps,
      preset: job.preset,
      outputName: job.outputName,
    }),
  });
  return (await res.json()) as NativeExportResponse;
}

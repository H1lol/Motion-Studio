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
  ffmpeg?: boolean;
  fonts?: string[];
  error?: string;
}

export interface NativeCommandResponse {
  ok: boolean;
  output?: string;
  error?: string;
}

export interface NativeExportResponse {
  ok: boolean;
  fileName?: string;
  path?: string;
  downloadUrl?: string;
  frames?: number;
  elapsedMs?: number;
  sizeBytes?: number;
  hasAudio?: boolean;
  note?: string;
  error?: string;
  cancelled?: boolean;
}

/** Android WebView injects this object when the APK is running. */
interface MotionStudioNativeBridge {
  health(): string;
  init(width: number, height: number): string;
  newProject(name: string, width: number, height: number, fps: number): string;
  loadProject(json: string): string;
  projectJson(): string;
  executeCommand(command: string): string;
  seek(seconds: number): string;
  play(): string;
  pause(): string;
  renderSignature(): string;
  renderFrame(): string;
  renderFramePng(): string;
  previewState(): string;
  export(json: string): string;
  shareExport(path: string): string;
  undo(): string;
  redo(): string;
  importMedia(path: string): string;
  addClip(trackId: number, mediaId: number, start: number, duration: number): string;
  effectAdd(trackId: number, clipId: number, baseId: string): string;
  effectSetParam(trackId: number, clipId: number, index: number, name: string, value: number): string;
  effectSetEnabled(trackId: number, clipId: number, index: number, enabled: boolean): string;
  effectRemove(trackId: number, clipId: number, index: number): string;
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

// Keep the native document loaded while only the playhead changes. Re-parsing
// the complete project JSON on every preview tick was expensive; failed loads
// were also retried on every tick even though the canvas renderer can continue.
let cachedAndroidBridge: MotionStudioNativeBridge | null = null;
let loadedAndroidProject: MotionProject | null = null;
let failedAndroidProject: MotionProject | null = null;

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
    if (bridge !== cachedAndroidBridge) {
      cachedAndroidBridge = bridge;
      loadedAndroidProject = null;
      failedAndroidProject = null;
    }
    if (loadedAndroidProject !== project) {
      if (failedAndroidProject === project) {
        return { ok: false, error: 'Native project load failed; using the canvas renderer.' };
      }
      const projectJson = JSON.stringify(project);
      const loaded = parseJson<{ ok?: boolean; error?: string }>(
        bridge.loadProject(projectJson),
        { ok: false, error: 'load failed' },
      );
      if (!loaded.ok) {
        const initialized = parseJson<{ ok?: boolean; error?: string }>(
          bridge.init(width, height),
          { ok: false, error: 'native init failed' },
        );
        if (!initialized.ok) {
          failedAndroidProject = project;
          return { ok: false, error: initialized.error || loaded.error || 'native init failed' };
        }
        const created = parseJson<{ ok?: boolean; error?: string }>(
          bridge.newProject(project.name || 'Untitled', width, height, project.fps || 30),
          { ok: false, error: 'native project creation failed' },
        );
        if (!created.ok) {
          failedAndroidProject = project;
          return { ok: false, error: created.error || 'native project creation failed' };
        }
        const again = parseJson<{ ok?: boolean; error?: string }>(
          bridge.loadProject(projectJson),
          { ok: false, error: 'load failed' },
        );
        if (!again.ok) {
          failedAndroidProject = project;
          return { ok: false, error: again.error || loaded.error || 'native load failed' };
        }
      }
      loadedAndroidProject = project;
      failedAndroidProject = null;
    }
    bridge.seek(time);

    if (requirePng && typeof bridge.renderFramePng === 'function') {
      return parseJson<NativeRenderResponse>(bridge.renderFramePng(), { ok: false });
    }

    const rendered = parseJson<NativeRenderResponse>(bridge.renderFrame(), { ok: false });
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

/** Execute one allow-listed editor command on the Android native engine. */
export async function executeNativeCommand(command: string): Promise<NativeCommandResponse> {
  const bridge = androidBridge();
  if (!bridge || typeof bridge.executeCommand !== 'function') {
    return { ok: false, error: 'The native command terminal is only available in the Android app.' };
  }
  if (command.length > 4096) {
    return { ok: false, error: 'Command is too long (maximum 4096 characters).' };
  }
  return parseJson<NativeCommandResponse>(bridge.executeCommand(command), {
    ok: false,
    error: 'Terminal bridge returned invalid JSON.',
  });
}

export async function exportViaNativeEngine(
  project: MotionProject,
  job: Pick<RenderJob, 'width' | 'height' | 'fps' | 'codec' | 'bitrateMbps' | 'preset' | 'outputName'> &
    { startSec?: number; endSec?: number; timelineEnd?: number },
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
        startSec: job.startSec ?? 0,
        endSec: job.endSec ?? 0,
        timelineEnd: job.timelineEnd ?? 0,
      });
      return parseJson<NativeExportResponse>(bridge.export(payload), {
        ok: false,
        error: 'export bridge returned invalid JSON',
      });
    }
    return {
      ok: false,
      error: 'Export from the WebView bridge is not available in this build.',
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

/** Open the system share sheet for a path returned by exportViaNativeEngine. */
export async function shareExportViaNative(path: string): Promise<{ ok: boolean; error?: string }> {
  const bridge = androidBridge();
  if (bridge && typeof bridge.shareExport === 'function') {
    return parseJson(bridge.shareExport(path), { ok: false, error: 'share failed' });
  }
  return { ok: false, error: 'shareExport only available on device' };
}

export async function undoViaNative(): Promise<{ ok: boolean }> {
  const bridge = androidBridge();
  if (bridge && typeof bridge.undo === 'function') {
    return parseJson(bridge.undo(), { ok: false });
  }
  return { ok: false };
}

export async function redoViaNative(): Promise<{ ok: boolean }> {
  const bridge = androidBridge();
  if (bridge && typeof bridge.redo === 'function') {
    return parseJson(bridge.redo(), { ok: false });
  }
  return { ok: false };
}

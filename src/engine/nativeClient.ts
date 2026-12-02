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

export async function fetchNativeEngineHealth(): Promise<NativeHealthResponse> {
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

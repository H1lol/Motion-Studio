import express from 'express';
import { createServer as createViteServer } from 'vite';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { deflateSync } from 'node:zlib';
import {
  computeSyntheticScopeData,
  evaluateLayerTransform,
  isLayerActiveAtTime,
} from './src/engine/interpolator';
import type { ColorGradeSettings, MotionProject } from './src/engine/types';
import { applyEffectChain, hasRenderableEffect } from './src/engine/effectPipeline';

const ROOT_DIR = process.cwd();
const PORT = Number(process.env.PORT) || 3000;
const NATIVE_DIR = path.resolve(ROOT_DIR, 'build', 'native');
const DAEMON_PATH = path.resolve(NATIVE_DIR, 'ms_web_daemon');
const MEDIA_DIR = path.resolve(NATIVE_DIR, 'session_media');
const EXPORT_DIR = path.resolve(NATIVE_DIR, 'exports');

function detectFfmpeg(): boolean {
  try {
    const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return probe.status === 0;
  } catch {
    return false;
  }
}

const FFMPEG_AVAILABLE = detectFfmpeg();

fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(EXPORT_DIR, { recursive: true });
for (const f of fs.readdirSync(EXPORT_DIR)) {
  if (f.endsWith('.rgba')) {
    try { fs.unlinkSync(path.resolve(EXPORT_DIR, f)); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA8 -> image/png Buffer) using node:zlib
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(rgba: Buffer, width: number, height: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 1 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Persistent C++17 ms_web_daemon manager with sequential request queue
// ---------------------------------------------------------------------------
interface DaemonResponse {
  ok: boolean;
  error?: string;
  engine?: string;
  decoderBackend?: string;
  fonts?: string[];
  width?: number;
  height?: number;
  frameMs?: number;
  histogram?: { red: number[]; green: number[]; blue: number[]; luma: number[] };
  msprojJson?: string;
  rgbaBase64?: string;
  frames?: number;
  elapsedMs?: number;
}

class NativeEngineClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private queue: Array<{
    payload: string;
    resolve: (res: DaemonResponse) => void;
    reject: (err: Error) => void;
  }> = [];
  private inflight: {
    resolve: (res: DaemonResponse) => void;
    reject: (err: Error) => void;
  } | null = null;

  private ensureStarted() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) return;
    if (!fs.existsSync(DAEMON_PATH)) {
      throw new Error('Native C++ daemon binary not built yet');
    }
    const child = spawn(DAEMON_PATH, [], {
      cwd: ROOT_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const current = this.inflight;
      this.inflight = null;
      if (current) {
        try {
          current.resolve(JSON.parse(line) as DaemonResponse);
        } catch {
          current.reject(new Error('Malformed JSON from native C++ engine'));
        }
      }
      this.pump();
    });
    child.on('exit', () => {
      if (this.inflight) {
        this.inflight.reject(new Error('Native C++ engine process exited unexpectedly'));
        this.inflight = null;
      }
      this.proc = null;
      this.rl?.close();
      this.rl = null;
    });
    this.proc = child;
    this.rl = rl;
  }

  private pump() {
    if (this.inflight || this.queue.length === 0) return;
    try {
      this.ensureStarted();
    } catch (err) {
      const next = this.queue.shift();
      next?.reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    const next = this.queue.shift();
    if (!next || !this.proc) return;
    this.inflight = { resolve: next.resolve, reject: next.reject };
    this.proc.stdin.write(`${next.payload}\n`);
  }

  request(body: Record<string, unknown>): Promise<DaemonResponse> {
    return new Promise((resolve, reject) => {
      this.queue.push({ payload: JSON.stringify(body), resolve, reject });
      this.pump();
    });
  }
}

const nativeEngine = new NativeEngineClient();

// Persist uploaded media assets safely inside MEDIA_DIR
const mediaFileMap = new Map<string, string>();
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp)|video\/(?:mp4|webm|quicktime)|audio\/(?:wav|mpeg|ogg));base64,([A-Za-z0-9+/=]+)$/;
const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/wav': '.wav',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
};

function resolveSessionMediaPaths(project: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  const media = Array.isArray(project.media) ? project.media : [];
  for (const item of media) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id : '';
    const dataUrl = typeof rec.dataUrl === 'string' ? rec.dataUrl : '';
    if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;

    const existing = mediaFileMap.get(id);
    if (existing && fs.existsSync(existing)) {
      out[id] = existing;
      continue;
    }

    const match = DATA_URL_RE.exec(dataUrl);
    if (!match) continue;
    const ext = EXT_BY_MIME[match[1]];
    if (!ext) continue;
    const fileName = `${id}${ext}`;
    const resolved = path.resolve(MEDIA_DIR, fileName);
    if (!resolved.startsWith(MEDIA_DIR + path.sep)) continue;
    fs.writeFileSync(resolved, Buffer.from(match[2], 'base64'));
    mediaFileMap.set(id, resolved);
    out[id] = resolved;
  }
  return out;
}

function stripMediaDataUrls(project: Record<string, unknown>): Record<string, unknown> {
  const media = Array.isArray(project.media) ? project.media : [];
  return {
    ...project,
    media: media.map((m) => {
      if (!m || typeof m !== 'object') return m;
      const { dataUrl: _omit, ...rest } = m as Record<string, unknown>;
      return rest;
    }),
  };
}

// LRU frame PNG cache to make scrubbed / paused frames instantaneous
const frameCache = new Map<string, {
  framePngDataUrl: string;
  width: number;
  height: number;
  frameMs: number;
  decoderBackend: string;
  histogram: DaemonResponse['histogram'];
  msprojJson: string;
}>();

function clampNumber(val: unknown, min: number, max: number, def: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : def;
  return Math.min(max, Math.max(min, n));
}

function parseHexColor(hex: unknown, fallback: [number, number, number] = [12, 12, 18]): [number, number, number] {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return fallback;
}

function renderSoftwareFrameRgba(
  project: MotionProject,
  timeSec: number,
  width: number,
  height: number,
): Buffer {
  const rgba = Buffer.alloc(width * height * 4);
  const [bgR, bgG, bgB] = parseHexColor(project.backgroundColor, [12, 12, 18]);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = bgR;
    rgba[i + 1] = bgG;
    rgba[i + 2] = bgB;
    rgba[i + 3] = 255;
  }

  const projW = Math.max(1, project.width || 1920);
  const projH = Math.max(1, project.height || 1080);
  const scaleX = width / projW;
  const scaleY = height / projH;
  const layers = Array.isArray(project.layers) ? project.layers : [];
  const anySolo = layers.some((l) => l.solo && l.type !== 'audio');
  const visualLayers = [...layers]
    .reverse()
    .filter((l) => l.type !== 'audio' && l.type !== 'camera' && l.type !== 'light' && l.type !== 'null');

  const blendPixel = (
    target: Uint8ClampedArray | Buffer,
    px: number,
    py: number,
    sr: number,
    sg: number,
    sb: number,
    alpha: number,
    additive: boolean,
  ) => {
    if (px < 0 || px >= width || py < 0 || py >= height || alpha <= 0) return;
    const idx = (py * width + px) * 4;
    const da = target[idx + 3] / 255;
    const outA = alpha + da * (1 - alpha);
    if (outA <= 0.0001) return;
    if (additive) {
      target[idx] = Math.min(255, Math.round(target[idx] + sr * alpha));
      target[idx + 1] = Math.min(255, Math.round(target[idx + 1] + sg * alpha));
      target[idx + 2] = Math.min(255, Math.round(target[idx + 2] + sb * alpha));
    } else {
      const inv = da * (1 - alpha);
      target[idx] = Math.round((sr * alpha + target[idx] * inv) / outA);
      target[idx + 1] = Math.round((sg * alpha + target[idx + 1] * inv) / outA);
      target[idx + 2] = Math.round((sb * alpha + target[idx + 2] * inv) / outA);
    }
    target[idx + 3] = Math.round(outA * 255);
  };

  const compositeLayer = (buffer: Uint8ClampedArray, opacity: number, additive: boolean) => {
    const a0 = Math.min(1, Math.max(0, opacity));
    if (a0 <= 0) return;
    for (let i = 0; i < buffer.length; i += 4) {
      const sa = (buffer[i + 3] / 255) * a0;
      if (sa <= 0.002) continue;
      if (additive) {
        rgba[i] = Math.min(255, Math.round(rgba[i] + buffer[i] * sa));
        rgba[i + 1] = Math.min(255, Math.round(rgba[i + 1] + buffer[i + 1] * sa));
        rgba[i + 2] = Math.min(255, Math.round(rgba[i + 2] + buffer[i + 2] * sa));
      } else {
        const inv = 1 - sa;
        rgba[i] = Math.round(buffer[i] * sa + rgba[i] * inv);
        rgba[i + 1] = Math.round(buffer[i + 1] * sa + rgba[i + 1] * inv);
        rgba[i + 2] = Math.round(buffer[i + 2] * sa + rgba[i + 2] * inv);
      }
      rgba[i + 3] = 255;
    }
  };

  for (const layer of visualLayers) {
    if (anySolo && !layer.solo) continue;
    if (!isLayerActiveAtTime(layer, timeSec)) continue;
    const t = evaluateLayerTransform(layer, timeSec);
    if (t.opacity <= 0.1) continue;

    const alpha = Math.min(1, Math.max(0, t.opacity / 100));
    const additive = layer.blendMode === 'screen' || layer.blendMode === 'add';
    const s = Math.max(0.05, t.scale / 100);
    const cx = width / 2 + t.x * scaleX;
    const cy = height / 2 + t.y * scaleY;

    // Layers with effects render into their own buffer so the effect stack is
    // applied to this layer only, matching the interactive canvas viewer.
    const fxList = (Array.isArray(layer.effects) ? layer.effects : []).filter(
      (fx) => fx.enabled && hasRenderableEffect(fx.definitionId),
    );
    const layerBuffer =
      fxList.length > 0 ? new Uint8ClampedArray(width * height * 4) : null;
    const target: Uint8ClampedArray | Buffer = layerBuffer ?? rgba;

    const baseW =
      layer.type === 'text'
        ? Math.max(120, (layer.text?.length ?? 10) * (layer.fontSize ?? 64) * 0.56)
        : layer.width ?? 320;
    const baseH =
      layer.type === 'text'
        ? Math.max(36, (layer.fontSize ?? 64) * 1.15)
        : layer.height ?? 180;

    const hw = Math.max(2, (baseW * scaleX * s) / 2);
    const hh = Math.max(2, (baseH * scaleY * s) / 2);
    const rad = (t.rotation * Math.PI) / 180;
    const cosR = Math.cos(-rad);
    const sinR = Math.sin(-rad);
    const boundR = Math.ceil(Math.hypot(hw, hh)) + 2;

    const x0 = Math.max(0, Math.floor(cx - boundR));
    const x1 = Math.min(width - 1, Math.ceil(cx + boundR));
    const y0 = Math.max(0, Math.floor(cy - boundR));
    const y1 = Math.min(height - 1, Math.ceil(cy + boundR));

    const hasFill = Boolean(layer.fillColor && layer.fillColor !== 'transparent');
    const [fr, fg, fb] = parseHexColor(layer.fillColor, [167, 139, 250]);
    const strokeW = (layer.strokeWidth ?? 0) * scaleX * s;
    const [sr, sg, sb] = parseHexColor(layer.strokeColor, [196, 181, 253]);

    if (layer.type === 'adjustment') {
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          blendPixel(target, px, py, 167, 139, 250, 0.08 * alpha, false);
        }
      }
      if (layerBuffer) {
        applyEffectChain(layerBuffer, width, height, fxList, {
          pixelScale: scaleX,
          time: timeSec,
          seed: 1,
        });
        compositeLayer(layerBuffer, alpha, additive);
      }
      continue;
    }

    const isEllipse = layer.shapeKind === 'circle' || layer.shapeKind === 'ring';
    const isRing = layer.shapeKind === 'ring';
    const cornerR = layer.shapeKind === 'rounded' ? Math.min(hw, hh, (layer.cornerRadius ?? 20) * scaleX * s) : 0;

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        const dy = py - cy;
        const lx = dx * cosR - dy * sinR;
        const ly = dx * sinR + dy * cosR;

        if (isEllipse) {
          const nx = lx / hw;
          const ny = ly / hh;
          const dist = Math.hypot(nx, ny);
          if (dist > 1) continue;
          const rimThresh = Math.max(0.02, strokeW / Math.max(1, Math.min(hw, hh)));
          if (strokeW > 0 && dist >= 1 - rimThresh) {
            blendPixel(target, px, py, sr, sg, sb, alpha, additive);
          } else if (!isRing && hasFill) {
            blendPixel(target, px, py, fr, fg, fb, alpha, additive);
          }
        } else {
          const ax = Math.abs(lx);
          const ay = Math.abs(ly);
          if (ax > hw || ay > hh) continue;
          if (cornerR > 0) {
            const qx = ax - (hw - cornerR);
            const qy = ay - (hh - cornerR);
            if (qx > 0 && qy > 0 && qx * qx + qy * qy > cornerR * cornerR) continue;
          }
          if (layer.type === 'text') {
            // Render crisp typographic bar segments for fallback text representation
            const barBand = Math.abs(ly) <= hh * 0.42;
            const charCount = Math.max(3, Math.min(18, (layer.text || 'TEXT').length));
            const u = (lx + hw) / (2 * hw);
            const cell = (u * charCount) % 1;
            if (barBand && cell > 0.14 && cell < 0.86) {
              blendPixel(target, px, py, fr, fg, fb, alpha * 0.92, additive);
            }
          } else {
            const onStroke =
              strokeW > 0 && (hw - ax <= strokeW || hh - ay <= strokeW);
            if (onStroke) {
              blendPixel(target, px, py, sr, sg, sb, alpha, additive);
            } else if (hasFill) {
              blendPixel(target, px, py, fr, fg, fb, alpha, additive);
            }
          }
        }
      }
    }

    if (layerBuffer) {
      applyEffectChain(layerBuffer, width, height, fxList, {
        pixelScale: scaleX,
        time: timeSec,
        seed: 1,
      });
      compositeLayer(layerBuffer, alpha, additive);
    }
  }

  const grade: Partial<ColorGradeSettings> = project.colorGrade || {};
  const exposure = typeof grade.exposure === 'number' ? grade.exposure : 0;
  const contrast = (typeof grade.contrast === 'number' ? grade.contrast : 100) / 100;
  const saturation = (typeof grade.saturation === 'number' ? grade.saturation : 100) / 100;
  const temp = typeof grade.temperature === 'number' ? grade.temperature : 0;
  if (exposure !== 0 || contrast !== 1 || saturation !== 1 || temp !== 0) {
    const expMul = Math.pow(2, exposure * 0.5);
    for (let i = 0; i < rgba.length; i += 4) {
      let r = rgba[i] * expMul;
      let g = rgba[i + 1] * expMul;
      let b = rgba[i + 2] * expMul;
      r = (r - 127.5) * contrast + 127.5 + temp * 0.6;
      g = (g - 127.5) * contrast + 127.5;
      b = (b - 127.5) * contrast + 127.5 - temp * 0.6;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;
      rgba[i] = Math.min(255, Math.max(0, Math.round(r)));
      rgba[i + 1] = Math.min(255, Math.max(0, Math.round(g)));
      rgba[i + 2] = Math.min(255, Math.max(0, Math.round(b)));
    }
  }

  return rgba;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/engine/health', async (_req, res) => {
    if (!fs.existsSync(DAEMON_PATH)) {
      res.json({
        ok: true,
        engine: 'MotionStudio Web Engine (Node.js)',
        decoderBackend: 'js-software',
        ffmpeg: FFMPEG_AVAILABLE,
        fonts: ['Archivo', 'Bebas', 'Inter', 'Oswald', 'Playfair'],
      });
      return;
    }
    try {
      const health = await nativeEngine.request({ op: 'health' });
      res.json({ ...health, ffmpeg: FFMPEG_AVAILABLE });
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Native engine unavailable',
      });
    }
  });

  app.post('/api/engine/render', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const project = body?.project;
      if (!project || typeof project !== 'object' || Array.isArray(project)) {
        res.status(400).json({ ok: false, error: 'Invalid project payload' });
        return;
      }

      const projRec = project as Record<string, unknown>;
      const time = clampNumber(body.time, 0, 3600, 0);
      const width = Math.round(clampNumber(body.width, 64, 1280, 640));
      const height = Math.round(clampNumber(body.height, 64, 1280, 360));
      const mediaPaths = resolveSessionMediaPaths(projRec);
      const slimProject = stripMediaDataUrls(projRec);

      const cacheKey = createHash('sha1')
        .update(JSON.stringify({ slimProject, time: Math.round(time * 1000) / 1000, width, height }))
        .digest('hex');

      const cached = frameCache.get(cacheKey);
      if (cached) {
        res.json({ ok: true, cached: true, ...cached });
        return;
      }

      if (!fs.existsSync(DAEMON_PATH)) {
        const typedProj = projRec as unknown as MotionProject;
        const histogram = computeSyntheticScopeData(
          Array.isArray(typedProj.layers) ? typedProj.layers : [],
          time,
          typedProj.colorGrade || {
            exposure: 0,
            contrast: 100,
            saturation: 100,
            temperature: 0,
            tint: 0,
            highlights: 0,
            shadows: 0,
            lift: [0, 0, 0],
            gamma: [1, 1, 1],
            gain: [1, 1, 1],
          },
        );
        const msprojJson = JSON.stringify(slimProject);
        let framePngDataUrl: string | undefined;
        if (body.requirePng === true) {
          const rgba = renderSoftwareFrameRgba(typedProj, time, width, height);
          const png = encodeRgbaToPng(rgba, width, height);
          framePngDataUrl = `data:image/png;base64,${png.toString('base64')}`;
        }
        res.json({
          ok: true,
          cached: false,
          ...(framePngDataUrl ? { framePngDataUrl } : {}),
          width,
          height,
          frameMs: 0,
          decoderBackend: 'js-canvas',
          histogram,
          msprojJson,
        });
        return;
      }

      const daemonRes = await nativeEngine.request({
        op: 'sync_and_render',
        project: slimProject,
        mediaPaths,
        time,
        width,
        height,
      });

      if (!daemonRes.ok || !daemonRes.rgbaBase64 || !daemonRes.width || !daemonRes.height) {
        res.status(500).json({ ok: false, error: daemonRes.error || 'Native render failed' });
        return;
      }

      const rgba = Buffer.from(daemonRes.rgbaBase64, 'base64');
      const png = encodeRgbaToPng(rgba, daemonRes.width, daemonRes.height);
      const result = {
        framePngDataUrl: `data:image/png;base64,${png.toString('base64')}`,
        width: daemonRes.width,
        height: daemonRes.height,
        frameMs: daemonRes.frameMs ?? 0,
        decoderBackend: daemonRes.decoderBackend ?? 'ffmpeg',
        histogram: daemonRes.histogram,
        msprojJson: daemonRes.msprojJson ?? '',
      };

      if (frameCache.size > 60) {
        const oldestKey = frameCache.keys().next().value;
        if (oldestKey) frameCache.delete(oldestKey);
      }
      frameCache.set(cacheKey, result);
      res.json({ ok: true, cached: false, ...result });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Render request failed',
      });
    }
  });

  app.post('/api/engine/export', async (req, res) => {
    const rawId = randomUUID();
    try {
      const body = req.body as Record<string, unknown>;
      const project = body?.project;
      if (!project || typeof project !== 'object' || Array.isArray(project)) {
        res.status(400).json({ ok: false, error: 'Invalid project payload' });
        return;
      }

      const projRec = project as Record<string, unknown>;
      const width = Math.round(clampNumber(body.width, 64, 1920, 1280));
      const height = Math.round(clampNumber(body.height, 64, 1920, 720));
      const fps = clampNumber(body.fps, 1, 60, 30);
      const bitrateMbps = clampNumber(body.bitrateMbps, 1, 120, 16);
      const duration = clampNumber(projRec.duration, 0.2, 600, 8);
      const codec = typeof body.codec === 'string' ? body.codec : 'H.264';

      if (codec !== 'PNG Sequence' && !FFMPEG_AVAILABLE) {
        res.status(503).json({
          ok: false,
          error:
            'FFmpeg is not installed on this host, so video codecs cannot be encoded. ' +
            'Install FFmpeg (verify with `ffmpeg -version`) and retry, or export a PNG frame instead.',
        });
        return;
      }
      const exportDuration = codec === 'PNG Sequence' ? 1 / fps : duration;
      const expectedFrames = Math.max(1, Math.ceil(exportDuration * fps));

      const mediaPaths = resolveSessionMediaPaths(projRec);
      const slimProject = stripMediaDataUrls(projRec);

      const evenW = width & ~1;
      const evenH = height & ~1;
      let ext = '.mp4';
      const args = [
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${width}x${height}`,
        '-r',
        String(fps),
        '-i',
        'pipe:0',
      ];

      if (codec === 'PNG Sequence') {
        ext = '.png';
        args.push('-frames:v', '1');
      } else if (codec === 'WebM VP9') {
        ext = '.webm';
        args.push('-vf', `scale=${evenW}:${evenH}`, '-c:v', 'libvpx-vp9', '-b:v', `${bitrateMbps}M`);
      } else if (codec === 'ProRes 422') {
        ext = '.mov';
        args.push('-vf', `scale=${evenW}:${evenH}`, '-c:v', 'prores_ks', '-profile:v', '2');
      } else if (codec === 'H.265') {
        ext = '.mp4';
        args.push('-vf', `scale=${evenW}:${evenH}`, '-c:v', 'libx265', '-b:v', `${bitrateMbps}M`, '-pix_fmt', 'yuv420p');
      } else {
        ext = '.mp4';
        args.push(
          '-vf',
          `scale=${evenW}:${evenH}`,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-b:v',
          `${bitrateMbps}M`,
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        );
      }

      const outFileName = `${rawId}${ext}`;
      const outPath = path.resolve(EXPORT_DIR, outFileName);
      if (!outPath.startsWith(EXPORT_DIR + path.sep)) {
        res.status(400).json({ ok: false, error: 'Invalid export output path' });
        return;
      }
      args.push(outPath);

      const started = Date.now();
      if (!fs.existsSync(DAEMON_PATH)) {
        const typedProj = projRec as unknown as MotionProject;
        if (codec === 'PNG Sequence') {
          const rgba = renderSoftwareFrameRgba(typedProj, 0, width, height);
          fs.writeFileSync(outPath, encodeRgbaToPng(rgba, width, height));
        } else {
          await new Promise<void>((resolve, reject) => {
            const ff = spawn('ffmpeg', args, {
              cwd: ROOT_DIR,
              stdio: ['pipe', 'ignore', 'pipe'],
            });
            let ffErr = '';
            let settled = false;
            const timer = setTimeout(() => {
              if (settled) return;
              settled = true;
              ff.kill('SIGKILL');
              reject(new Error('Export timed out'));
            }, 240000);

            ff.stderr.on('data', (chunk) => {
              ffErr += chunk.toString();
              if (ffErr.length > 4000) ffErr = ffErr.slice(-4000);
            });
            ff.stdin.on('error', () => {
              // Ignore EPIPE if ffmpeg terminates early
            });
            ff.on('error', (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              reject(err);
            });
            ff.on('exit', (code) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (code === 0) resolve();
              else reject(new Error(ffErr || `FFmpeg exited with code ${code}`));
            });

            void (async () => {
              try {
                for (let f = 0; f < expectedFrames; f++) {
                  if (settled || ff.stdin.destroyed) break;
                  const buf = renderSoftwareFrameRgba(typedProj, f / fps, width, height);
                  if (!ff.stdin.write(buf)) {
                    await once(ff.stdin, 'drain');
                  }
                }
                if (!ff.stdin.destroyed) ff.stdin.end();
              } catch {
                // Handled by ff exit/error listeners
              }
            })();
          });
        }
      } else {
        await new Promise<void>((resolve, reject) => {
          const renderer = spawn(DAEMON_PATH, ['--pipe-export'], {
            cwd: ROOT_DIR,
            stdio: ['pipe', 'pipe', 'pipe'],
          });
          const ff = spawn('ffmpeg', args, {
            cwd: ROOT_DIR,
            stdio: ['pipe', 'ignore', 'pipe'],
          });

          let ffErr = '';
          let rErr = '';
          let settled = false;
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            renderer.kill('SIGKILL');
            ff.kill('SIGKILL');
            reject(new Error('Export timed out'));
          }, 240000);

          ff.stderr.on('data', (chunk) => {
            ffErr += chunk.toString();
            if (ffErr.length > 4000) ffErr = ffErr.slice(-4000);
          });
          renderer.stderr.on('data', (chunk) => {
            rErr += chunk.toString();
          });
          ff.stdin.on('error', () => {
            // Ignore EPIPE if ffmpeg terminates early (e.g., single PNG frame)
          });

          renderer.stdout.pipe(ff.stdin);
          renderer.stdin.end(
            JSON.stringify({
              project: slimProject,
              mediaPaths,
              width,
              height,
              fps,
              duration: exportDuration,
            }) + '\n',
          );

          let rendererExitCode: number | null = null;
          renderer.on('exit', (code) => {
            rendererExitCode = code;
            if (code !== 0 && !settled) {
              ff.stdin.destroy();
            }
          });
          renderer.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            ff.kill('SIGKILL');
            reject(err);
          });
          ff.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            renderer.kill('SIGKILL');
            reject(err);
          });
          ff.on('exit', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code === 0 && (rendererExitCode === null || rendererExitCode === 0)) {
              resolve();
            } else {
              reject(new Error(rErr || ffErr || `FFmpeg exited with code ${code}`));
            }
          });
        });
      }

      const stat = fs.statSync(outPath);
      res.json({
        ok: true,
        fileName: outFileName,
        downloadUrl: `/api/engine/export/${outFileName}`,
        frames: expectedFrames,
        elapsedMs: Date.now() - started,
        sizeBytes: stat.size,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Export encode failed',
      });
    }
  });

  app.get('/api/engine/export/:fileName', (req, res) => {
    const fileName = req.params.fileName;
    if (!/^[a-f0-9-]{36}\.(mp4|mov|webm|png)$/.test(fileName)) {
      res.status(400).json({ ok: false, error: 'Invalid export file identifier' });
      return;
    }
    const resolved = path.resolve(EXPORT_DIR, fileName);
    if (!resolved.startsWith(EXPORT_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ ok: false, error: 'Export file not found' });
      return;
    }
    res.download(resolved, `motionstudio_${fileName}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MotionStudio full-stack server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MotionStudio server:', err);
  process.exit(1);
});

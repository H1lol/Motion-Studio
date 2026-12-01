import express from 'express';
import { createServer as createViteServer } from 'vite';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { deflateSync } from 'node:zlib';

const ROOT_DIR = process.cwd();
const PORT = 3000;
const NATIVE_DIR = path.resolve(ROOT_DIR, 'build', 'native');
const DAEMON_PATH = path.resolve(NATIVE_DIR, 'ms_web_daemon');
const MEDIA_DIR = path.resolve(NATIVE_DIR, 'session_media');
const EXPORT_DIR = path.resolve(NATIVE_DIR, 'exports');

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/engine/health', async (_req, res) => {
    try {
      const health = await nativeEngine.request({ op: 'health' });
      res.json(health);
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
      const duration = clampNumber(projRec.duration, 0.2, 20, 8);
      const codec = typeof body.codec === 'string' ? body.codec : 'H.264';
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
      await new Promise<void>((resolve, reject) => {
        if (!fs.existsSync(DAEMON_PATH)) {
          reject(new Error('Native C++ daemon binary not built yet'));
          return;
        }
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

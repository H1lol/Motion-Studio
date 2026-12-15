import type { AppliedEffect } from './types';

/**
 * CPU image-effect pipeline shared by the interactive canvas viewer and the
 * server-side software frame renderer. Every pass works on straight RGBA bytes
 * (Uint8ClampedArray, row-major) so both backends produce identical pixels.
 *
 * The effect ids mirror the ones listed in `effectsCatalog.ts`; unknown ids are
 * skipped instead of failing so older projects keep rendering.
 */

export interface EffectPassOptions {
  /** Composition pixels -> surface pixels. Keeps blur radii visually stable. */
  pixelScale: number;
  /** Current time in seconds (used by animated effects like grain / glitch). */
  time: number;
  /** Stable per-layer seed so noise replays identically. */
  seed?: number;
}

type Params = Record<string, number>;
type Surface = { data: Uint8ClampedArray; width: number; height: number };
type Pass = (s: Surface, p: Params, o: EffectPassOptions) => void;

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = hh / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// ---------------------------------------------------------------------------
// Separable box blur (two/three passes approximate a gaussian)
// ---------------------------------------------------------------------------
function blurHorizontal(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number) {
  const win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let k = -r; k <= r; k++) {
      const x = k < 0 ? 0 : k >= w ? w - 1 : k;
      const i = row + x * 4;
      s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3];
    }
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      dst[o] = s0 / win; dst[o + 1] = s1 / win; dst[o + 2] = s2 / win; dst[o + 3] = s3 / win;
      const xa = Math.max(0, x - r);
      const xb = Math.min(w - 1, x + r + 1);
      const ia = row + xa * 4;
      const ib = row + xb * 4;
      s0 += src[ib] - src[ia];
      s1 += src[ib + 1] - src[ia + 1];
      s2 += src[ib + 2] - src[ia + 2];
      s3 += src[ib + 3] - src[ia + 3];
    }
  }
}

function blurVertical(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number) {
  const win = r * 2 + 1;
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    const col = x * 4;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let k = -r; k <= r; k++) {
      const y = k < 0 ? 0 : k >= h ? h - 1 : k;
      const i = y * stride + col;
      s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3];
    }
    for (let y = 0; y < h; y++) {
      const o = y * stride + col;
      dst[o] = s0 / win; dst[o + 1] = s1 / win; dst[o + 2] = s2 / win; dst[o + 3] = s3 / win;
      const ya = Math.max(0, y - r);
      const yb = Math.min(h - 1, y + r + 1);
      const ia = ya * stride + col;
      const ib = yb * stride + col;
      s0 += src[ib] - src[ia];
      s1 += src[ib + 1] - src[ia + 1];
      s2 += src[ib + 2] - src[ia + 2];
      s3 += src[ib + 3] - src[ia + 3];
    }
  }
}

function blurSurface(radius: number, passes = 3): Pass {
  return (s, _p, o) => {
    const r = Math.round(radius * o.pixelScale);
    if (r <= 0 || s.width <= 0 || s.height <= 0 || passes <= 0) return;
    const w = s.width;
    const h = s.height;

    // Three distinct buffers rotate through each separable pass. Reusing the
    // input buffer as the third destination avoids allocating a full-frame
    // Uint8ClampedArray after every pass (expensive on phone-sized 4K frames).
    let src: Surface['data'] = s.data;
    // Explicitly use the Surface buffer type so TS 5.9 doesn't infer the
    // narrower ArrayBuffer generic from the typed-array constructor.
    let horizontal: Surface['data'] = new Uint8ClampedArray(src.length);
    let vertical: Surface['data'] = new Uint8ClampedArray(src.length);
    for (let i = 0; i < passes; i++) {
      blurHorizontal(src, horizontal, w, h, r);
      blurVertical(horizontal, vertical, w, h, r);

      const previousSource = src;
      src = vertical;
      vertical = horizontal;
      horizontal = previousSource;
    }
    if (src !== s.data) s.data.set(src);
  };
}

function sampleBilinear(s: Surface, x: number, y: number, out: number[]) {
  const { data, width: w, height: h } = s;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const cx0 = Math.min(w - 1, Math.max(0, x0));
  const cx1 = Math.min(w - 1, Math.max(0, x1));
  const cy0 = Math.min(h - 1, Math.max(0, y0));
  const cy1 = Math.min(h - 1, Math.max(0, y1));
  const i00 = (cy0 * w + cx0) * 4;
  const i10 = (cy0 * w + cx1) * 4;
  const i01 = (cy1 * w + cx0) * 4;
  const i11 = (cy1 * w + cx1) * 4;
  for (let c = 0; c < 4; c++) {
    const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
    const bottom = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
    out[c] = top * (1 - fy) + bottom * fy;
  }
}

function hash2(x: number, y: number, seed: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

// ---------------------------------------------------------------------------
// Individual passes
// ---------------------------------------------------------------------------
const passes: Record<string, Pass> = {
  'org.motionstudio.gaussian_blur': (s, p, o) => blurSurface(Math.max(0, p.radius ?? 6))(s, p, o),
  'org.motionstudio.box_blur': (s, p, o) => blurSurface(Math.max(0, p.radius ?? 4), 1)(s, p, o),

  'org.motionstudio.unsharp_mask': (s, p, o) => {
    const radius = Math.max(0.25, p.radius ?? 1.5);
    const amount = p.amount ?? 0.8;
    const threshold = (p.threshold ?? 0.02) * 255;
    const blurred = new Uint8ClampedArray(s.data);
    blurSurface(radius, 2)({ data: blurred, width: s.width, height: s.height }, p, o);
    for (let i = 0; i < s.data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = s.data[i + c] - blurred[i + c];
        if (Math.abs(diff) >= threshold) {
          s.data[i + c] = clampByte(s.data[i + c] + diff * amount);
        }
      }
    }
  },

  'org.motionstudio.sharpen': (s, p, o) => {
    const amount = (p.amount ?? 0.6) * (o.pixelScale > 0 ? 1 : 1);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const xm = Math.max(0, x - 1);
        const xp = Math.min(w - 1, x + 1);
        const ym = Math.max(0, y - 1);
        const yp = Math.min(h - 1, y + 1);
        for (let c = 0; c < 3; c++) {
          const center = src[i + c];
          const neighbours =
            src[(y * w + xm) * 4 + c] +
            src[(y * w + xp) * 4 + c] +
            src[(ym * w + x) * 4 + c] +
            src[(yp * w + x) * 4 + c];
          s.data[i + c] = clampByte(center + (center * 4 - neighbours) * amount * 0.25);
        }
      }
    }
  },

  'org.motionstudio.brightness_contrast': (s, p) => {
    const b = (p.brightness ?? 112) / 100;
    const c = (p.contrast ?? 115) / 100;
    for (let i = 0; i < s.data.length; i += 4) {
      if (s.data[i + 3] === 0) continue;
      for (let k = 0; k < 3; k++) {
        s.data[i + k] = clampByte((s.data[i + k] * b - 128) * c + 128);
      }
    }
  },

  'org.motionstudio.saturation': (s, p) => {
    const sat = p.saturation ?? 1.4;
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
      for (let k = 0; k < 3; k++) s.data[i + k] = clampByte(l + (s.data[i + k] - l) * sat);
    }
  },

  'org.motionstudio.hue_shift': (s, p) => {
    const rad = ((p.degrees ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const m = [
      0.213 + cos * 0.787 - sin * 0.213,
      0.715 - cos * 0.715 - sin * 0.715,
      0.072 - cos * 0.072 + sin * 0.928,
      0.213 - cos * 0.213 + sin * 0.143,
      0.715 + cos * 0.285 + sin * 0.14,
      0.072 - cos * 0.072 - sin * 0.283,
      0.213 - cos * 0.213 - sin * 0.787,
      0.715 - cos * 0.715 + sin * 0.715,
      0.072 + cos * 0.928 + sin * 0.072,
    ];
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i];
      const g = s.data[i + 1];
      const b = s.data[i + 2];
      s.data[i] = clampByte(m[0] * r + m[1] * g + m[2] * b);
      s.data[i + 1] = clampByte(m[3] * r + m[4] * g + m[5] * b);
      s.data[i + 2] = clampByte(m[6] * r + m[7] * g + m[8] * b);
    }
  },

  'org.motionstudio.levels': (s, p) => {
    const black = p.black ?? 0;
    const white = p.white ?? 1;
    const gamma = Math.max(0.05, p.gamma ?? 1.2);
    const span = Math.max(1e-4, white - black);
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const n = Math.min(1, Math.max(0, v / 255 - black) / span);
      lut[v] = Math.round(Math.pow(n, 1 / gamma) * 255);
    }
    for (let i = 0; i < s.data.length; i += 4) {
      s.data[i] = lut[s.data[i]];
      s.data[i + 1] = lut[s.data[i + 1]];
      s.data[i + 2] = lut[s.data[i + 2]];
    }
  },

  'org.motionstudio.white_balance': (s, p) => {
    const temp = p.temperature ?? 0;
    const tint = p.tint ?? 0;
    for (let i = 0; i < s.data.length; i += 4) {
      s.data[i] = clampByte(s.data[i] + temp * 34 - tint * 6);
      s.data[i + 1] = clampByte(s.data[i + 1] + tint * 22);
      s.data[i + 2] = clampByte(s.data[i + 2] - temp * 34 - tint * 6);
    }
  },

  'org.motionstudio.grayscale': (s, p) => {
    const amount = Math.min(1, Math.max(0, (p.amount ?? 100) / 100));
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
      s.data[i] = s.data[i] + (l - s.data[i]) * amount;
      s.data[i + 1] = s.data[i + 1] + (l - s.data[i + 1]) * amount;
      s.data[i + 2] = s.data[i + 2] + (l - s.data[i + 2]) * amount;
    }
  },

  'org.motionstudio.sepia': (s, p) => {
    const amount = Math.min(1, Math.max(0, (p.amount ?? 75) / 100));
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i];
      const g = s.data[i + 1];
      const b = s.data[i + 2];
      const sr = 0.393 * r + 0.769 * g + 0.189 * b;
      const sg = 0.349 * r + 0.686 * g + 0.168 * b;
      const sb = 0.272 * r + 0.534 * g + 0.131 * b;
      s.data[i] = r + (sr - r) * amount;
      s.data[i + 1] = g + (sg - g) * amount;
      s.data[i + 2] = b + (sb - b) * amount;
    }
  },

  'org.motionstudio.invert': (s, p) => {
    const amount = Math.min(1, Math.max(0, (p.amount ?? 100) / 100));
    for (let i = 0; i < s.data.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        s.data[i + k] = clampByte(s.data[i + k] + (255 - 2 * s.data[i + k]) * amount);
      }
    }
  },

  'org.motionstudio.chromakey': (s, p) => {
    const kr = (p.key_r ?? 0.1) * 255;
    const kg = (p.key_g ?? 0.8) * 255;
    const kb = (p.key_b ?? 0.1) * 255;
    const tolerance = Math.max(0.01, p.tolerance ?? 0.18) * 442;
    const softness = Math.max(0.001, p.softness ?? 0.08) * 442;
    const spill = p.spill ?? 0.55;
    const balance = p.despill_balance ?? 0;
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i];
      const g = s.data[i + 1];
      const b = s.data[i + 2];
      const dist = Math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2);
      const keep = smoothstep(tolerance, tolerance + softness, dist);
      if (keep >= 0.999) continue;
      s.data[i + 3] = Math.round(s.data[i + 3] * keep);
      if (spill > 0) {
        const dominant = (g - (r + b) / 2) * (1 - balance);
        const spillAmount = Math.max(0, dominant) * spill * (1 - keep);
        s.data[i + 1] = clampByte(g - spillAmount);
      }
    }
  },

  'org.motionstudio.vignette': (s, p) => {
    const strength = Math.min(1, Math.max(0, (p.strength ?? 48) / 100));
    const radius = Math.max(0.05, p.radius ?? 1);
    const cx = (s.width - 1) / 2;
    const cy = (s.height - 1) / 2;
    const maxD = Math.hypot(cx, cy) * radius;
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        const i = (y * s.width + x) * 4;
        const d = Math.hypot(x - cx, y - cy) / Math.max(1, maxD);
        const falloff = 1 - strength * smoothstep(0.35, 1, d);
        s.data[i] *= falloff;
        s.data[i + 1] *= falloff;
        s.data[i + 2] *= falloff;
      }
    }
  },

  'org.motionstudio.glow': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.5));
    const radius = Math.max(1, p.radius ?? 8);
    const bright = new Uint8ClampedArray(s.data.length);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]) / 255;
      const keep = Math.max(0, l - 0.45) / 0.55;
      bright[i] = s.data[i] * keep;
      bright[i + 1] = s.data[i + 1] * keep;
      bright[i + 2] = s.data[i + 2] * keep;
      bright[i + 3] = s.data[i + 3] * keep;
    }
    const halo: Surface = { data: bright, width: s.width, height: s.height };
    blurSurface(radius, 2)(halo, p, o);
    for (let i = 0; i < s.data.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        s.data[i + k] = clampByte(s.data[i + k] + bright[i + k] * amount * 1.6);
      }
    }
  },

  'org.motionstudio.bloom': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.45));
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.65)) * 255;
    const bright = new Uint8ClampedArray(s.data.length);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
      const w = smoothstep(threshold, 255, l);
      bright[i] = s.data[i] * w;
      bright[i + 1] = s.data[i + 1] * w;
      bright[i + 2] = s.data[i + 2] * w;
      bright[i + 3] = s.data[i + 3] * w;
    }
    const halo: Surface = { data: bright, width: s.width, height: s.height };
    blurSurface(Math.max(1, p.radius ?? 12), 3)(halo, p, o);
    for (let i = 0; i < s.data.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        s.data[i + k] = clampByte(s.data[i + k] + bright[i + k] * amount);
      }
    }
  },

  'org.motionstudio.light_leak': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.45));
    const angle = ((p.angle ?? 225) * Math.PI) / 180;
    const warmth = Math.min(1, Math.max(0, p.warmth ?? 0.75));
    const spread = Math.max(0.05, p.spread ?? 0.85);
    const cx = s.width / 2;
    const cy = s.height / 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const reach = Math.hypot(cx, cy);
    const warm = [255, 170 + warmth * 40, 90 + (1 - warmth) * 90];
    const cool = [120, 190, 255];
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        const px = (x - cx) / reach;
        const py = (y - cy) / reach;
        const along = px * dx + py * dy;
        const band = Math.exp(-((along / spread) ** 2) * 2.4);
        const side = Math.min(1, Math.max(0, (px * dy - py * dx) * 2 + 0.5));
        const i = (y * s.width + x) * 4;
        const a = band * amount;
        for (let k = 0; k < 3; k++) {
          const tint = warm[k] * (1 - side) + cool[k] * side;
          s.data[i + k] = clampByte(s.data[i + k] * (1 - a) + tint * a);
        }
      }
    }
  },

  'org.motionstudio.noise': (s, p, o) => {
    const amount = Math.max(0, p.amount ?? 0.15);
    const seed = (p.seed ?? 1) + Math.floor((o.time ?? 0) * 12) * 17;
    for (let i = 0; i < s.data.length; i += 4) {
      if (s.data[i + 3] === 0) continue;
      const n = (Math.sin((i * 12.9898 + seed * 78.233) % (Math.PI * 2)) * 43758.5453) % 1;
      const delta = (n - Math.floor(n) - 0.5) * 255 * amount;
      s.data[i] = clampByte(s.data[i] + delta);
      s.data[i + 1] = clampByte(s.data[i + 1] + delta);
      s.data[i + 2] = clampByte(s.data[i + 2] + delta);
    }
  },

  'org.motionstudio.poster_edge': (s, p) => {
    const levels = Math.max(2, Math.round(p.levels ?? 6));
    const edge = p.edge_amount ?? 1.2;
    const mix = Math.min(1, Math.max(0, p.mix ?? 0.85));
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const step = 255 / (levels - 1);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const xp = Math.min(w - 1, x + 1);
        const yp = Math.min(h - 1, y + 1);
        const l = luma(src[i], src[i + 1], src[i + 2]);
        const lx = luma(src[(y * w + xp) * 4], src[(y * w + xp) * 4 + 1], src[(y * w + xp) * 4 + 2]);
        const ly = luma(src[(yp * w + x) * 4], src[(yp * w + x) * 4 + 1], src[(yp * w + x) * 4 + 2]);
        const edgeMask = Math.min(1, (Math.abs(lx - l) + Math.abs(ly - l)) / 90 * edge);
        const poster = Math.round(l / step) * step;
        const value = poster * (1 - edgeMask * 0.9);
        for (let k = 0; k < 3; k++) {
          s.data[i + k] = clampByte(src[i + k] * (1 - mix) + value * mix);
        }
      }
    }
  },

  'org.motionstudio.posterize': (s, p) => {
    const levels = Math.max(2, Math.round(p.levels ?? 8));
    const step = 255 / (levels - 1);
    for (let i = 0; i < s.data.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        s.data[i + k] = Math.round(s.data[i + k] / step) * step;
      }
    }
  },

  'org.motionstudio.pixelate': (s, p, o) => {
    const size = Math.max(1, Math.round((p.size ?? 8) * o.pixelScale));
    if (size <= 1) return;
    const w = s.width;
    const h = s.height;
    for (let by = 0; by < h; by += size) {
      for (let bx = 0; bx < w; bx += size) {
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        const yEnd = Math.min(h, by + size);
        const xEnd = Math.min(w, bx + size);
        for (let y = by; y < yEnd; y++) {
          for (let x = bx; x < xEnd; x++) {
            const i = (y * w + x) * 4;
            r += s.data[i]; g += s.data[i + 1]; b += s.data[i + 2]; a += s.data[i + 3]; n++;
          }
        }
        if (!n) continue;
        r /= n; g /= n; b /= n; a /= n;
        for (let y = by; y < yEnd; y++) {
          for (let x = bx; x < xEnd; x++) {
            const i = (y * w + x) * 4;
            s.data[i] = r; s.data[i + 1] = g; s.data[i + 2] = b; s.data[i + 3] = a;
          }
        }
      }
    }
  },

  'org.motionstudio.mirror': (s, p) => {
    const horizontal = (p.horizontal ?? 1) >= 1;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = horizontal ? w - 1 - x : x;
        const sy = horizontal ? y : h - 1 - y;
        const i = (y * w + x) * 4;
        const j = (sy * w + sx) * 4;
        s.data[i] = src[j]; s.data[i + 1] = src[j + 1]; s.data[i + 2] = src[j + 2]; s.data[i + 3] = src[j + 3];
      }
    }
  },

  chromatic_aberration: (s, p, o) => {
    const amount = Math.max(0, p.amount ?? 0.8) * o.pixelScale;
    if (amount < 0.05) return;
    const w = s.width;
    const h = s.height;
    const cx = w / 2;
    const cy = h / 2;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / Math.max(1, cx);
        const dy = (y - cy) / Math.max(1, cy);
        const i = (y * w + x) * 4;
        sampleBilinear(tmp, x + dx * amount, y + dy * amount, out);
        s.data[i] = out[0];
        sampleBilinear(tmp, x - dx * amount, y - dy * amount, out);
        s.data[i + 2] = out[2];
        s.data[i + 1] = src[i + 1];
        s.data[i + 3] = src[i + 3];
      }
    }
  },

  vhs: (s, p, o) => {
    const amount = Math.min(1.5, Math.max(0, p.amount ?? 0.65));
    const tracking = Math.min(1, Math.max(0, p.tracking ?? 0.45));
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const t = o.time ?? 0;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      const jitter = Math.sin(y * 0.09 + t * 9) * amount * 2.2 * (y % 3 === 0 ? 1 : 0.25);
      const band = Math.max(0, 1 - Math.abs(((y / h) - ((t * 0.35) % 1) + 1) % 1) * 22) * tracking;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const shift = jitter + band * amount * 8;
        sampleBilinear({ data: src, width: w, height: h }, x + shift, y, out);
        let r = out[0];
        let g = out[1];
        let b = out[2];
        const ca = amount * 1.6;
        sampleBilinear({ data: src, width: w, height: h }, x + shift + ca, y, out);
        r = out[0];
        sampleBilinear({ data: src, width: w, height: h }, x + shift - ca, y, out);
        b = out[2];
        if ((y % 4) < 2) {
          const k = 1 - 0.16 * amount;
          r *= k; g *= k; b *= k;
        }
        if (band > 0.05) {
          r = clampByte(r + band * 90);
          g = clampByte(g + band * 90);
          b = clampByte(b + band * 90);
        }
        s.data[i] = r;
        s.data[i + 1] = g;
        s.data[i + 2] = b;
      }
    }
  },

  halftone: (s, p, o) => {
    const cell = Math.max(3, (p.cell ?? 6) * o.pixelScale);
    const angle = ((p.angle ?? 45) * Math.PI) / 180;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const rx = (x * cos - y * sin) / cell;
        const ry = (x * sin + y * cos) / cell;
        const gx = (Math.floor(rx) + 0.5) * cell;
        const gy = (Math.floor(ry) + 0.5) * cell;
        const px = Math.round(gx * cos + gy * sin);
        const py = Math.round(-gx * sin + gy * cos);
        const sx = Math.min(w - 1, Math.max(0, px));
        const sy = Math.min(h - 1, Math.max(0, py));
        const j = (sy * w + sx) * 4;
        const l = luma(src[j], src[j + 1], src[j + 2]) / 255;
        const d = Math.hypot(rx - Math.floor(rx) - 0.5, ry - Math.floor(ry) - 0.5);
        const radius = (1 - l) * 0.6;
        if (d > radius) {
          // Outside the dot: punch the cell out instead of painting it black,
          // otherwise the layer shows as a solid rectangle of dots.
          s.data[i + 3] = 0;
        } else {
          s.data[i] = src[j]; s.data[i + 1] = src[j + 1]; s.data[i + 2] = src[j + 2];
          s.data[i + 3] = src[j + 3];
        }
      }
    }
  },

  kaleidoscope: (s, p) => {
    const segments = Math.max(2, Math.round(p.segments ?? 6));
    const zoom = Math.max(0.1, p.zoom ?? 1.1);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const seg = (Math.PI * 2) / segments;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        let a = Math.atan2(dy, dx);
        a = ((a % seg) + seg) % seg;
        if (a > seg / 2) a = seg - a;
        const out = [0, 0, 0, 0];
        sampleBilinear(tmp, cx + (Math.cos(a) * r) / zoom, cy + (Math.sin(a) * r) / zoom, out);
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'community.pack.film_look': (s, p) => {
    const warmth = Math.min(1, Math.max(0, (p.warmth ?? 35) / 100));
    const contrast = (p.contrast ?? 118) / 100;
    for (let i = 0; i < s.data.length; i += 4) {
      let r = s.data[i];
      let g = s.data[i + 1];
      let b = s.data[i + 2];
      r = (r - 128) * contrast + 128 + warmth * 16;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128 - warmth * 10;
      const l = luma(r, g, b);
      r = l + (r - l) * 0.94;
      g = l + (g - l) * 0.94;
      b = l + (b - l) * 0.94;
      s.data[i] = clampByte(r);
      s.data[i + 1] = clampByte(g);
      s.data[i + 2] = clampByte(b);
    }
  },

  'org.motionstudio.directional_blur': (s, p, o) => {
    const length = Math.max(0, p.length ?? 12) * o.pixelScale;
    const angle = ((p.angle ?? 0) * Math.PI) / 180;
    const samples = Math.max(2, Math.min(24, Math.round(length / 2)));
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let k = 0; k < samples; k++) {
          const t = k / (samples - 1) - 0.5;
          sampleBilinear(tmp, x + dx * t, y + dy * t, out);
          r += out[0]; g += out[1]; b += out[2]; a += out[3];
        }
        const i = (y * w + x) * 4;
        s.data[i] = r / samples;
        s.data[i + 1] = g / samples;
        s.data[i + 2] = b / samples;
        s.data[i + 3] = a / samples;
      }
    }
  },

  'org.motionstudio.radial_blur': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.35));
    const w = s.width;
    const h = s.height;
    const cx = w / 2;
    const cy = h / 2;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    const samples = 10;
    const scale = 1 - amount * 0.28;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let k = 0; k < samples; k++) {
          const f = k / (samples - 1);
          const z = 1 + (scale - 1) * f;
          sampleBilinear(tmp, cx + (x - cx) * z, cy + (y - cy) * z, out);
          r += out[0]; g += out[1]; b += out[2]; a += out[3];
        }
        const i = (y * w + x) * 4;
        s.data[i] = r / samples;
        s.data[i + 1] = g / samples;
        s.data[i + 2] = b / samples;
        s.data[i + 3] = a / samples;
      }
    }
  },

  'org.motionstudio.tilt_shift': (s, p, o) => {
    const focus = Math.max(0.05, p.focus ?? 0.35);
    const amount = Math.max(0, p.amount ?? 8) * o.pixelScale;
    const position = Math.min(1, Math.max(0, p.position ?? 0.5));
    const blurred = new Uint8ClampedArray(s.data);
    blurSurface(amount, 2)({ data: blurred, width: s.width, height: s.height }, p, o);
    const band = focus * s.height;
    const center = position * s.height;
    for (let y = 0; y < s.height; y++) {
      const w = smoothstep(band * 0.5, band * 1.4, Math.abs(y - center)) * 0.85;
      for (let x = 0; x < s.width; x++) {
        const i = (y * s.width + x) * 4;
        for (let k = 0; k < 4; k++) {
          s.data[i + k] = s.data[i + k] * (1 - w) + blurred[i + k] * w;
        }
      }
    }
  },

  'org.motionstudio.sobel_edge': (s, p) => {
    const mix = Math.min(1, Math.max(0, p.mix ?? 0.8));
    const gain = Math.max(0.1, p.gain ?? 1.2);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const gray = new Float32Array(w * h);
    for (let i = 0, px = 0; i < src.length; i += 4, px++) {
      gray[px] = luma(src[i], src[i + 1], src[i + 2]);
    }
    const at = (x: number, y: number) => gray[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const gx =
          -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) +
          at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
        const gy =
          -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
          at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
        const edge = clampByte(Math.hypot(gx, gy) * gain);
        const i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) {
          s.data[i + k] = src[i + k] * (1 - mix) + edge * mix;
        }
      }
    }
  },

  'org.motionstudio.pixel_sort': (s, p) => {
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.55)) * 255;
    const maxLen = Math.max(2, Math.round(p.length ?? 60));
    const vertical = (p.direction ?? 0) >= 0.5;
    const w = s.width;
    const h = s.height;
    const key = (i: number) => luma(s.data[i], s.data[i + 1], s.data[i + 2]);
    const lines = vertical ? w : h;
    const span = vertical ? h : w;
    const idx = (line: number, step: number) =>
      vertical ? (step * w + line) * 4 : (line * w + step) * 4;
    for (let line = 0; line < lines; line++) {
      let start = -1;
      for (let step = 0; step <= span; step++) {
        const bright = step < span && key(idx(line, step)) > threshold;
        if (bright && start < 0) start = step;
        if (!bright && start >= 0) {
          const runLen = Math.min(step - start, maxLen);
          if (runLen > 1) {
            const run: { l: number; px: number[] }[] = [];
            for (let k = start; k < start + runLen; k++) {
              const o = idx(line, k);
              run.push({ l: key(o), px: [s.data[o], s.data[o + 1], s.data[o + 2], s.data[o + 3]] });
            }
            run.sort((a, b) => a.l - b.l);
            for (let k = 0; k < run.length; k++) {
              const o = idx(line, start + k);
              s.data[o] = run[k].px[0];
              s.data[o + 1] = run[k].px[1];
              s.data[o + 2] = run[k].px[2];
              s.data[o + 3] = run[k].px[3];
            }
          }
          start = -1;
        }
      }
    }
  },

  'org.motionstudio.scanlines': (s, p) => {
    const spacing = Math.max(2, Math.round(p.spacing ?? 4));
    const opacity = Math.min(1, Math.max(0, p.opacity ?? 0.35));
    const speed = p.speed ?? 0;
    const offset = Math.round((spacing * 0) + speed * 0);
    for (let y = 0; y < s.height; y++) {
      const on = (((y + offset) % spacing) + spacing) % spacing < spacing / 2;
      if (!on) continue;
      const k = 1 - opacity;
      for (let x = 0; x < s.width; x++) {
        const i = (y * s.width + x) * 4;
        s.data[i] *= k;
        s.data[i + 1] *= k;
        s.data[i + 2] *= k;
      }
    }
  },

  'org.motionstudio.glitch': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.4));
    const block = Math.max(2, Math.round(p.block ?? 18));
    const t = o.time ?? 0;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const out = [0, 0, 0, 0];
    for (let by = 0; by < h; by += block) {
      const seed = (Math.floor(by / block) + 1) * 3.7 + Math.floor(t * 4) * 11.3;
      const shift = (hash2(1, 7, seed) - 0.5) * amount * 60;
      const split = (hash2(3, 9, seed) - 0.5) * amount * 10;
      for (let y = by; y < Math.min(h, by + block); y++) {
        for (let x = 0; x < w; x++) {
          sampleBilinear({ data: src, width: w, height: h }, x + shift, y, out);
          let r = out[0];
          let g = out[1];
          let b = out[2];
          sampleBilinear({ data: src, width: w, height: h }, x + shift + split, y, out);
          r = out[0];
          sampleBilinear({ data: src, width: w, height: h }, x + shift - split, y, out);
          b = out[2];
          const i = (y * w + x) * 4;
          s.data[i] = r; s.data[i + 1] = g; s.data[i + 2] = b;
        }
      }
    }
  },

  'org.motionstudio.duotone': (s, p) => {
    const shadowHue = p.shadow_hue ?? 220;
    const highlightHue = p.highlight_hue ?? 35;
    const intensity = Math.min(1, Math.max(0, (p.intensity ?? 100) / 100));
    const [sr, sg, sb] = hslToRgb(shadowHue, 0.65, 0.18);
    const [hr, hg, hb] = hslToRgb(highlightHue, 0.75, 0.78);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]) / 255;
      const r = sr + (hr - sr) * l;
      const g = sg + (hg - sg) * l;
      const b = sb + (hb - sb) * l;
      s.data[i] = s.data[i] + (r - s.data[i]) * intensity;
      s.data[i + 1] = s.data[i + 1] + (g - s.data[i + 1]) * intensity;
      s.data[i + 2] = s.data[i + 2] + (b - s.data[i + 2]) * intensity;
    }
  },

  'org.motionstudio.threshold': (s, p) => {
    const level = Math.min(1, Math.max(0, p.level ?? 0.5)) * 255;
    const softness = Math.max(0.1, (p.softness ?? 0.05) * 255);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
      const v = smoothstep(level - softness, level + softness, l) * 255;
      s.data[i] = v;
      s.data[i + 1] = v;
      s.data[i + 2] = v;
    }
  },

  'org.motionstudio.color_balance': (s, p) => {
    const shadows = p.shadows ?? 0;
    const midtones = p.midtones ?? 0;
    const highlights = p.highlights ?? 0;
    const hue = ((p.hue ?? 25) * Math.PI) / 180;
    const wr = Math.cos(hue);
    const wb = Math.sin(hue);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]) / 255;
      const wS = Math.pow(1 - l, 2);
      const wM = 1 - Math.abs(l - 0.5) * 2;
      const wH = Math.pow(l, 2);
      const shift = shadows * wS + midtones * wM + highlights * wH;
      s.data[i] = clampByte(s.data[i] + shift * wr * 26);
      s.data[i + 1] = clampByte(s.data[i + 1] - shift * 8);
      s.data[i + 2] = clampByte(s.data[i + 2] + shift * wb * 26);
    }
  },

  'org.motionstudio.bleach_bypass': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.8));
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i];
      const g = s.data[i + 1];
      const b = s.data[i + 2];
      const l = luma(r, g, b);
      for (let k = 0; k < 3; k++) {
        const desat = s.data[i + k] * 0.35 + l * 0.65;
        const contrast = (desat - 128) * 1.3 + 128 + (k === 0 ? 8 : k === 2 ? -6 : 0);
        s.data[i + k] = s.data[i + k] + (contrast - s.data[i + k]) * amount;
      }
    }
  },

  'org.motionstudio.cross_process': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.8));
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i];
      const g = s.data[i + 1];
      const b = s.data[i + 2];
      const nr = clampByte((r - 128) * 1.25 + 138);
      const ng = clampByte((g - 128) * 1.08 + 122);
      const nb = clampByte((b - 128) * 0.82 + 148);
      s.data[i] = r + (nr - r) * amount;
      s.data[i + 1] = g + (ng - g) * amount;
      s.data[i + 2] = b + (nb - b) * amount;
    }
  },

  'org.motionstudio.displacement': (s, p, o) => {
    const amount = Math.max(0, p.amount ?? 12) * o.pixelScale;
    const scale = Math.max(0.005, p.scale ?? 0.08);
    const t = o.time ?? 0;
    const seed = o.seed ?? 1;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = valueNoise(x * scale, y * scale + t * 0.2, seed) - 0.5;
        const ny = valueNoise(x * scale + 31.7, y * scale + t * 0.2, seed + 7) - 0.5;
        sampleBilinear(tmp, x + nx * amount * 2, y + ny * amount * 2, out);
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.twirl': (s, p) => {
    const amount = Math.min(1, Math.max(-1, p.amount ?? 0.6));
    const radius = Math.max(0.05, p.radius ?? 0.5);
    const w = s.width;
    const h = s.height;
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.hypot(cx, cy) * radius;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        if (r > maxR) {
          const i = (y * w + x) * 4;
          s.data[i] = src[i]; s.data[i + 1] = src[i + 1]; s.data[i + 2] = src[i + 2];
          continue;
        }
        const f = 1 - r / maxR;
        const a = Math.atan2(dy, dx) + amount * Math.PI * 1.6 * f * f;
        sampleBilinear(tmp, cx + Math.cos(a) * r, cy + Math.sin(a) * r, out);
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.wave': (s, p, o) => {
    const amplitude = Math.max(0, p.amplitude ?? 10) * o.pixelScale;
    const frequency = Math.max(0.005, p.frequency ?? 0.08);
    const speed = p.speed ?? 0.6;
    const t = o.time ?? 0;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const shift = Math.sin(y * frequency * Math.PI * 2 + t * speed * 3) * amplitude;
        sampleBilinear(tmp, x + shift, y, out);
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.luma_key': (s, p) => {
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.25)) * 255;
    const softness = Math.max(1, (p.softness ?? 0.08) * 255);
    const invert = (p.invert ?? 0) >= 0.5;
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
      let keep = smoothstep(threshold - softness, threshold + softness, l);
      if (invert) keep = 1 - keep;
      s.data[i + 3] = Math.round(s.data[i + 3] * keep);
    }
  },

  'org.motionstudio.emboss': (s, p) => {
    const amount = Math.max(0, p.amount ?? 0.8);
    const mix = Math.min(1, Math.max(0, p.mix ?? 0.9));
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const xm = Math.max(0, x - 1);
        const ym = Math.max(0, y - 1);
        const a = (ym * w + xm) * 4;
        const b = (y * w + xm) * 4;
        const c = (ym * w + x) * 4;
        const d = (y * w + Math.min(w - 1, x + 1)) * 4;
        let total = 0;
        for (let k = 0; k < 3; k++) {
          total += src[a + k] * -1 + src[b + k] * -1 + src[c + k] * 0.5 + src[d + k] * 0.5;
        }
        const value = 128 + total * amount * 0.6;
        for (let k = 0; k < 3; k++) {
          s.data[i + k] = src[i + k] * (1 - mix) + value * mix;
        }
      }
    }
  },
  // --------------------------------------------------- Extra effect passes --
  'org.motionstudio.spin_blur': (s, p) => {
    const angle = ((p.amount ?? 20) * Math.PI) / 180;
    if (Math.abs(angle) < 0.002) return;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const samples = 14;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        let r = 0, g = 0, b = 0, a = 0;
        for (let i = 0; i < samples; i++) {
          const t = (i / (samples - 1) - 0.5) * angle;
          const ca = Math.cos(t);
          const sa = Math.sin(t);
          sampleBilinear(tmp, cx + dx * ca - dy * sa, cy + dx * sa + dy * ca, out);
          r += out[0]; g += out[1]; b += out[2]; a += out[3];
        }
        const j = (y * w + x) * 4;
        s.data[j] = r / samples;
        s.data[j + 1] = g / samples;
        s.data[j + 2] = b / samples;
        s.data[j + 3] = a / samples;
      }
    }
  },

  'org.motionstudio.diffusion': (s, p, o) => {
    const mix = Math.min(1, Math.max(0, p.mix ?? 0.5));
    if (mix <= 0) return;
    const blurred = new Uint8ClampedArray(s.data);
    blurSurface(Math.max(0, p.softness ?? 10), 2)({ data: blurred, width: s.width, height: s.height }, p, o);
    for (let i = 0; i < s.data.length; i += 4) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]) / 255;
      const weight = mix * (0.3 + 0.7 * l);
      for (let c = 0; c < 3; c++) {
        s.data[i + c] = s.data[i + c] * (1 - weight) + blurred[i + c] * weight;
      }
    }
  },

  'org.motionstudio.vibrance': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.45));
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i], g = s.data[i + 1], b = s.data[i + 2];
      const avg = (r + g + b) / 3;
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      const boost = 1 + amount * (1 - sat) * 1.6;
      s.data[i] = clampByte(avg + (r - avg) * boost);
      s.data[i + 1] = clampByte(avg + (g - avg) * boost);
      s.data[i + 2] = clampByte(avg + (b - avg) * boost);
    }
  },

  'org.motionstudio.exposure': (s, p) => {
    const gain = Math.pow(2, p.stops ?? 0.35);
    for (let i = 0; i < s.data.length; i += 4) {
      s.data[i] = clampByte(s.data[i] * gain);
      s.data[i + 1] = clampByte(s.data[i + 1] * gain);
      s.data[i + 2] = clampByte(s.data[i + 2] * gain);
    }
  },

  'org.motionstudio.cinematic_teal_orange': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.7));
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i], g = s.data[i + 1], b = s.data[i + 2];
      const l = luma(r, g, b) / 255;
      const highlight = l * l;
      const shadow = (1 - l) * (1 - l);
      s.data[i] = clampByte(r + (highlight * 26 - shadow * 12) * amount);
      s.data[i + 1] = clampByte(g + (highlight * 10 - shadow * 2) * amount);
      s.data[i + 2] = clampByte(b + (shadow * 30 - highlight * 22) * amount);
    }
  },

  'org.motionstudio.faded_matte': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.6));
    const lift = 34 * amount;
    for (let i = 0; i < s.data.length; i += 4) {
      const r = s.data[i], g = s.data[i + 1], b = s.data[i + 2];
      const l = luma(r, g, b);
      const contrast = 1 - 0.22 * amount;
      s.data[i] = clampByte(lift + (l + (r - l) * (1 - 0.15 * amount) - 128) * contrast + 128 + 4 * amount);
      s.data[i + 1] = clampByte(lift + (l + (g - l) * (1 - 0.15 * amount) - 128) * contrast + 128);
      s.data[i + 2] = clampByte(lift + (l + (b - l) * (1 - 0.15 * amount) - 128) * contrast + 128 - 3 * amount);
    }
  },

  'org.motionstudio.solarize': (s, p) => {
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.55)) * 255;
    const amount = Math.min(1, Math.max(0, p.amount ?? 1));
    for (let i = 0; i < s.data.length; i += 4) {
      if (luma(s.data[i], s.data[i + 1], s.data[i + 2]) < threshold) continue;
      for (let c = 0; c < 3; c++) {
        s.data[i + c] = s.data[i + c] * (1 - amount) + (255 - s.data[i + c]) * amount;
      }
    }
  },

  'org.motionstudio.spherize': (s, p) => {
    const amount = Math.min(0.9, Math.max(-0.9, p.amount ?? 0.5));
    if (Math.abs(amount) < 0.005) return;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const maxR = (Math.min(w, h) / 2) * Math.min(1, Math.max(0.1, p.radius ?? 0.85));
    const exponent = amount >= 0 ? 1 + amount : 1 / (1 - amount);
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy) / maxR;
        if (d >= 1 || d < 1e-4) continue;
        const scale = Math.pow(d, exponent) / d;
        sampleBilinear(tmp, cx + dx * scale, cy + dy * scale, out);
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.lens_distortion': (s, p) => {
    const amount = Math.min(0.5, Math.max(-0.5, p.amount ?? 0.18));
    const zoom = Math.max(0.3, p.zoom ?? 1);
    if (Math.abs(amount) < 0.002 && Math.abs(zoom - 1) < 0.002) return;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const maxR = Math.min(w, h) / 2;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const nx = dx / maxR;
        const ny = dy / maxR;
        const r2 = nx * nx + ny * ny;
        const f = (1 + amount * r2) / zoom;
        sampleBilinear(tmp, cx + dx * f, cy + dy * f, out);
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.mirror_repeat': (s, p) => {
    const mode = Math.round(p.mode ?? 0);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const halfW = Math.max(1, Math.ceil(w / 2));
    const halfH = Math.max(1, Math.ceil(h / 2));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sx = x;
        let sy = y;
        if (mode === 0 && x >= w / 2) sx = w - 1 - x;
        else if (mode === 1 && y >= h / 2) sy = h - 1 - y;
        else if (mode === 2) {
          if (x >= w / 2) sx = w - 1 - x;
          if (y >= h / 2) sy = h - 1 - y;
        } else if (mode === 3) {
          sx = x % halfW;
          sy = y % halfH;
        }
        const i = (y * w + x) * 4;
        const j = (sy * w + sx) * 4;
        s.data[i] = src[j]; s.data[i + 1] = src[j + 1]; s.data[i + 2] = src[j + 2]; s.data[i + 3] = src[j + 3];
      }
    }
  },

  'org.motionstudio.polar': (s, p) => {
    const mode = Math.round(p.mode ?? 0);
    const zoom = Math.max(0.1, p.zoom ?? 1);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const maxR = Math.min(w, h) / 2;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mode === 0) {
          const a = (x / w) * Math.PI * 2;
          const r = (y / h) * maxR * zoom;
          sampleBilinear(tmp, cx + Math.cos(a) * r, cy + Math.sin(a) * r, out);
        } else {
          const dx = x - cx;
          const dy = y - cy;
          const a = Math.atan2(dy, dx);
          const r = Math.hypot(dx, dy);
          sampleBilinear(tmp, ((a + Math.PI) / (Math.PI * 2)) * (w - 1), (r / (maxR * zoom)) * (h - 1), out);
        }
        const i = (y * w + x) * 4;
        s.data[i] = out[0]; s.data[i + 1] = out[1]; s.data[i + 2] = out[2]; s.data[i + 3] = out[3];
      }
    }
  },

  'org.motionstudio.comic': (s, p) => {
    const levels = Math.max(2, Math.round(p.levels ?? 4));
    const ink = Math.max(0, p.edge ?? 1.2);
    const step = 255 / (levels - 1);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const lum = (x: number, y: number) => {
      const cx = Math.min(w - 1, Math.max(0, x));
      const cy = Math.min(h - 1, Math.max(0, y));
      const j = (cy * w + cx) * 4;
      return luma(src[j], src[j + 1], src[j + 2]);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const gx = lum(x + 1, y) - lum(x - 1, y);
        const gy = lum(x, y + 1) - lum(x, y - 1);
        const mag = Math.hypot(gx, gy) * ink;
        const inkFactor = Math.max(0.12, 1 - mag / 200);
        const r = Math.round(src[i] / step) * step;
        const g = Math.round(src[i + 1] / step) * step;
        const b = Math.round(src[i + 2] / step) * step;
        const l = luma(r, g, b);
        s.data[i] = clampByte((l + (r - l) * 1.3) * inkFactor);
        s.data[i + 1] = clampByte((l + (g - l) * 1.3) * inkFactor);
        s.data[i + 2] = clampByte((l + (b - l) * 1.3) * inkFactor);
      }
    }
  },

  'org.motionstudio.pencil_sketch': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.85));
    const detail = Math.max(0.1, p.detail ?? 1.4);
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const lum = (x: number, y: number) => {
      const cx = Math.min(w - 1, Math.max(0, x));
      const cy = Math.min(h - 1, Math.max(0, y));
      const j = (cy * w + cx) * 4;
      return luma(src[j], src[j + 1], src[j + 2]);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const gx = lum(x + 1, y) - lum(x - 1, y);
        const gy = lum(x, y + 1) - lum(x, y - 1);
        const edge = Math.hypot(gx, gy) * detail;
        const l = lum(x, y);
        const value = clampByte(246 - Math.min(215, edge * 1.15) - (255 - l) * 0.1);
        s.data[i] = s.data[i] * (1 - amount) + clampByte(value + 5) * amount;
        s.data[i + 1] = s.data[i + 1] * (1 - amount) + clampByte(value + 2) * amount;
        s.data[i + 2] = s.data[i + 2] * (1 - amount) + clampByte(value - 4) * amount;
      }
    }
  },

  'org.motionstudio.dither': (s, p, o) => {
    const scale = Math.max(1, Math.round((p.scale ?? 1) * o.pixelScale));
    const amount = Math.min(1, Math.max(0, p.amount ?? 1));
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const w = s.width;
    const h = s.height;
    for (let by = 0; by < h; by += scale) {
      for (let bx = 0; bx < w; bx += scale) {
        let sum = 0;
        let count = 0;
        const yEnd = Math.min(h, by + scale);
        const xEnd = Math.min(w, bx + scale);
        for (let y = by; y < yEnd; y++) {
          for (let x = bx; x < xEnd; x++) {
            const i = (y * w + x) * 4;
            sum += luma(s.data[i], s.data[i + 1], s.data[i + 2]);
            count++;
          }
        }
        if (!count) continue;
        const level = sum / count / 255;
        const threshold = (bayer[((by / scale) % 4) * 4 + ((bx / scale) % 4)] + 0.5) / 16;
        const on = level > threshold;
        const ink = on ? 238 : 14;
        for (let y = by; y < yEnd; y++) {
          for (let x = bx; x < xEnd; x++) {
            const i = (y * w + x) * 4;
            for (let c = 0; c < 3; c++) {
              s.data[i + c] = s.data[i + c] * (1 - amount) + ink * amount;
            }
          }
        }
      }
    }
  },

  'org.motionstudio.neon_edge': (s, p) => {
    const gain = Math.max(0, p.gain ?? 1.4);
    const hue = p.hue ?? 190;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const lum = (x: number, y: number) => {
      const cx = Math.min(w - 1, Math.max(0, x));
      const cy = Math.min(h - 1, Math.max(0, y));
      const j = (cy * w + cx) * 4;
      return luma(src[j], src[j + 1], src[j + 2]);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const gx = lum(x + 1, y) - lum(x - 1, y);
        const gy = lum(x, y + 1) - lum(x, y - 1);
        const mag = Math.min(255, Math.hypot(gx, gy) * gain);
        const angle = Math.atan2(gy, gx) / Math.PI;
        const [cr, cg, cb] = hslToRgb(hue + angle * 70, 0.9, 0.6);
        s.data[i] = clampByte(src[i] * 0.16 + cr * mag * 0.9);
        s.data[i + 1] = clampByte(src[i + 1] * 0.16 + cg * mag * 0.9);
        s.data[i + 2] = clampByte(src[i + 2] * 0.16 + cb * mag * 0.9);
      }
    }
  },

  'org.motionstudio.crt': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.8));
    const scan = Math.min(1, Math.max(0, p.scanlines ?? 0.5));
    if (amount < 0.005 && scan < 0.005) return;
    const w = s.width;
    const h = s.height;
    const src = new Uint8ClampedArray(s.data);
    const tmp: Surface = { data: src, width: w, height: h };
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const maxR = Math.min(w, h) / 2;
    const shift = 1.4 * amount;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const nx = dx / maxR;
        const ny = dy / maxR;
        const r2 = nx * nx + ny * ny;
        const f = 1 + 0.17 * amount * r2;
        const i = (y * w + x) * 4;
        sampleBilinear(tmp, cx + dx * f + shift, cy + dy * f, out);
        const rr = out[0];
        sampleBilinear(tmp, cx + dx * f, cy + dy * f, out);
        const gg = out[1];
        const aa = out[3];
        sampleBilinear(tmp, cx + dx * f - shift, cy + dy * f, out);
        const bb = out[2];
        const line = 1 - scan * 0.42 * (y % 3 === 0 ? 1 : 0);
        const triad = x % 3 === 0 ? 1.07 : 0.94;
        const vignette = 1 - 0.28 * amount * Math.min(1, r2 * 1.1);
        s.data[i] = clampByte(rr * line * triad * vignette);
        s.data[i + 1] = clampByte(gg * line * triad * vignette);
        s.data[i + 2] = clampByte(bb * line * triad * vignette);
        s.data[i + 3] = aa;
      }
    }
  },

  'org.motionstudio.hologram': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.8));
    const speed = Math.max(0, p.speed ?? 1);
    const t = o.time ?? 0;
    for (let y = 0; y < s.height; y++) {
      const band = 0.72 + 0.28 * Math.sin(y * 0.1 - t * 6 * speed);
      const scan = (y + Math.floor(t * 26 * speed)) % 4 === 0 ? 0.7 : 1;
      for (let x = 0; x < s.width; x++) {
        const i = (y * s.width + x) * 4;
        const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
        const flicker = 0.85 + 0.15 * Math.sin(t * 11 + x * 0.02);
        const nr = s.data[i] * 0.35 + l * 0.5 * band;
        const ng = s.data[i + 1] * 0.62 + l * 0.75 * band;
        const nb = s.data[i + 2] * 0.85 + l * 0.95 * band;
        s.data[i] = clampByte(s.data[i] * (1 - amount) + nr * scan * flicker * amount);
        s.data[i + 1] = clampByte(s.data[i + 1] * (1 - amount) + ng * scan * flicker * amount);
        s.data[i + 2] = clampByte(s.data[i + 2] * (1 - amount) + nb * scan * flicker * amount);
      }
    }
  },

  'org.motionstudio.lens_flare': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.6));
    if (amount <= 0) return;
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.75)) * 255;
    const w = s.width;
    const h = s.height;
    let sx = 0, sy = 0, weight = 0;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]);
        if (l <= threshold) continue;
        const wgt = l - threshold;
        sx += x * wgt;
        sy += y * wgt;
        weight += wgt;
      }
    }
    if (weight <= 0) return;
    const lx = sx / weight;
    const ly = sy / weight;
    const cx = w / 2;
    const cy = h / 2;
    const ghosts = [
      { k: 1.35, r: 0.055, c: [255, 190, 110], strength: 0.5 },
      { k: 0.62, r: 0.04, c: [120, 220, 255], strength: 0.4 },
      { k: -0.45, r: 0.07, c: [190, 120, 255], strength: 0.32 },
      { k: -1.1, r: 0.03, c: [255, 140, 90], strength: 0.28 },
    ];
    const coreR = Math.min(w, h) * 0.04;
    const streakY = Math.max(1.5, h * 0.006);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let addR = 0, addG = 0, addB = 0;
        const dl = Math.hypot(x - lx, y - ly);
        const core = Math.exp(-(dl * dl) / (2 * coreR * coreR)) * amount;
        addR += core * 255; addG += core * 220; addB += core * 165;
        for (const g of ghosts) {
          const gx = cx + (lx - cx) * g.k;
          const gy = cy + (ly - cy) * g.k;
          const rad = Math.min(w, h) * g.r;
          const d = Math.hypot(x - gx, y - gy);
          const glow = Math.exp(-(d * d) / (2 * rad * rad)) * amount * g.strength;
          addR += glow * g.c[0]; addG += glow * g.c[1]; addB += glow * g.c[2];
        }
        const streak =
          Math.exp(-((y - ly) * (y - ly)) / (2 * streakY * streakY)) *
          Math.exp(-Math.abs(x - lx) / (w * 0.3)) * amount * 0.55;
        addR += streak * 255; addG += streak * 205; addB += streak * 150;
        s.data[i] = clampByte(255 - (255 - s.data[i]) * (1 - Math.min(1, addR / 255)));
        s.data[i + 1] = clampByte(255 - (255 - s.data[i + 1]) * (1 - Math.min(1, addG / 255)));
        s.data[i + 2] = clampByte(255 - (255 - s.data[i + 2]) * (1 - Math.min(1, addB / 255)));
      }
    }
  },

  'org.motionstudio.god_rays': (s, p) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.55));
    if (amount <= 0) return;
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.7));
    const length = Math.min(1, Math.max(0.05, p.length ?? 0.7));
    const w = s.width;
    const h = s.height;
    const mask = new Float32Array(w * h);
    for (let i = 0, j = 0; i < s.data.length; i += 4, j++) {
      const l = luma(s.data[i], s.data[i + 1], s.data[i + 2]) / 255;
      mask[j] = l > threshold ? (l - threshold) / (1 - threshold) : 0;
    }
    const cx = w / 2;
    const cy = h / 2;
    const samples = 20;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const stepX = ((cx - x) * length) / samples;
        const stepY = ((cy - y) * length) / samples;
        let sum = 0;
        let px = x;
        let py = y;
        for (let i = 0; i < samples; i++) {
          px += stepX;
          py += stepY;
          const mx = Math.round(px);
          const my = Math.round(py);
          if (mx < 0 || my < 0 || mx >= w || my >= h) continue;
          sum += mask[my * w + mx] * (1 - (i / samples) * 0.55);
        }
        const ray = (sum / samples) * amount * 0.55;
        const i = (y * w + x) * 4;
        if (ray <= 0.001) continue;
        s.data[i] = clampByte(255 - (255 - s.data[i]) * (1 - Math.min(1, ray)));
        s.data[i + 1] = clampByte(255 - (255 - s.data[i + 1]) * (1 - Math.min(1, ray * 0.82)));
        s.data[i + 2] = clampByte(255 - (255 - s.data[i + 2]) * (1 - Math.min(1, ray * 0.55)));
      }
    }
  },

  'org.motionstudio.halation': (s, p, o) => {
    const amount = Math.min(1, Math.max(0, p.amount ?? 0.5));
    if (amount <= 0) return;
    const threshold = Math.min(1, Math.max(0, p.threshold ?? 0.55)) * 255;
    const glow = new Uint8ClampedArray(s.data.length);
    for (let i = 0; i < s.data.length; i += 4) {
      const excess = Math.max(0, luma(s.data[i], s.data[i + 1], s.data[i + 2]) - threshold);
      glow[i] = excess;
      glow[i + 1] = excess;
      glow[i + 2] = excess;
      glow[i + 3] = 255;
    }
    blurSurface(Math.max(1, p.radius ?? 14), 2)({ data: glow, width: s.width, height: s.height }, p, o);
    for (let i = 0; i < s.data.length; i += 4) {
      const g = (glow[i] / 255) * amount;
      if (g <= 0.001) continue;
      const tint: [number, number, number] = [255, 110, 70];
      for (let c = 0; c < 3; c++) {
        const add = Math.min(1, (g * tint[c]) / 255);
        s.data[i + c] = clampByte(255 - (255 - s.data[i + c]) * (1 - add));
      }
    }
  },
};

const effectPadding: Record<string, (p: Params) => number> = {
  'org.motionstudio.gaussian_blur': (p) => (p.radius ?? 6) * 2,
  'org.motionstudio.box_blur': (p) => (p.radius ?? 4) * 2,
  'org.motionstudio.unsharp_mask': (p) => (p.radius ?? 1.5) * 2,
  'org.motionstudio.glow': (p) => (p.radius ?? 8) * 2,
  'org.motionstudio.bloom': (p) => (p.radius ?? 12) * 2,
  'org.motionstudio.tilt_shift': (p) => (p.amount ?? 8) * 2,
  'chromatic_aberration': (p) => Math.max(4, (p.amount ?? 0.8) * 4),
  vhs: (p) => 12 + (p.amount ?? 0.65) * 12,
  'org.motionstudio.directional_blur': (p) => (p.length ?? 12) / 2 + 2,
  'org.motionstudio.radial_blur': () => 8,
  'org.motionstudio.displacement': (p) => (p.amount ?? 12) + 2,
  'org.motionstudio.glitch': (p) => (p.amount ?? 0.4) * 34,
  'org.motionstudio.wave': (p) => (p.amplitude ?? 10) + 2,
  'org.motionstudio.pixelate': (p) => (p.size ?? 8) * 2,
  halftone: (p) => (p.cell ?? 6) * 2,
  'org.motionstudio.spin_blur': () => 24,
  'org.motionstudio.diffusion': (p) => (p.softness ?? 10) * 2,
  'org.motionstudio.lens_distortion': () => 10,
  'org.motionstudio.crt': () => 10,
  'org.motionstudio.lens_flare': () => 8,
  'org.motionstudio.halation': (p) => (p.radius ?? 14) * 2,
};

export function hasRenderableEffect(definitionId: string): boolean {
  return Boolean(passes[definitionId]);
}

export function hasRenderableEffects(effects: AppliedEffect[] | undefined): boolean {
  if (!effects || effects.length === 0) return false;
  return effects.some((fx) => fx.enabled && hasRenderableEffect(fx.definitionId));
}

/** Extra pixels a body needs so kernels are not clipped at the layer bounds. */
export function getEffectPaddingPx(effects: AppliedEffect[], pixelScale: number): number {
  let pad = 0;
  for (const fx of effects) {
    if (!fx.enabled) continue;
    const fn = effectPadding[fx.definitionId];
    if (fn) pad = Math.max(pad, fn(fx.params));
  }
  return Math.ceil(pad * pixelScale) + 2;
}

export function applyEffectChain(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  effects: AppliedEffect[],
  options: EffectPassOptions,
): void {
  if (width <= 0 || height <= 0) return;
  const surface: Surface = { data, width, height };
  let index = 0;
  for (const fx of effects) {
    if (!fx.enabled) continue;
    const pass = passes[fx.definitionId];
    if (!pass) continue;
    pass(surface, fx.params ?? {}, {
      pixelScale: Number.isFinite(options.pixelScale) ? options.pixelScale : 1,
      time: Number.isFinite(options.time) ? options.time : 0,
      seed: (options.seed ?? 1) + index * 97,
    });
    index++;
  }
}

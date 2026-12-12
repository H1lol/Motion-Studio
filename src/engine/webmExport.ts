/** Helpers for the in-browser WebM preview export. */
import type { MotionProject } from './types';

export interface WebmExportState {
  status: 'idle' | 'recording' | 'done' | 'failed' | 'canceled';
  progress: number; // 0..100
  message?: string;
}

export const IDLE_WEBM_EXPORT: WebmExportState = { status: 'idle', progress: 0 };

/**
 * First supported WebM type, best quality first. With audio the recorder needs
 * an Opus track, so the audio-capable codec strings come first.
 */
export function pickWebmMimeType(
  isSupported: (mime: string) => boolean,
  withAudio = false,
): string | null {
  const candidates = withAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=opus',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const mime of candidates) {
    if (isSupported(mime)) return mime;
  }
  return null;
}

/** Rough bitrate for a canvas recording, clamped to a sane range. */
export function estimateVideoBitrate(width: number, height: number, fps: number): number {
  const bitsPerPixel = 0.08;
  const raw = Math.max(1, width) * Math.max(1, height) * Math.max(1, fps) * bitsPerPixel;
  return Math.round(Math.min(80_000_000, Math.max(2_000_000, raw)));
}

/** Opus bitrate for the mixed master bus of the preview. */
export function estimateAudioBitrate(): number {
  return 160_000;
}

/**
 * True when the mix has something to hear: an audio-capable layer that is
 * visible, not muted, and points at imported media. Respects solo.
 */
export function projectHasExportAudio(
  project: Pick<MotionProject, 'layers' | 'media'>,
): boolean {
  const layers = project.layers.filter((l) => l.type === 'audio' || l.type === 'video');
  const soloed = layers.some((l) => l.solo && l.visible && !l.muted);
  return layers.some((l) => {
    if (!l.visible || l.muted) return false;
    if (soloed && !l.solo) return false;
    if (!l.mediaId) return false;
    const asset = project.media.find((m) => m.id === l.mediaId);
    return Boolean(asset?.dataUrl);
  });
}

export function buildWebmFileName(projectName: string): string {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${slug || 'composition'}_preview.webm`;
}

export function recordingFrameCount(duration: number, fps: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(1, Math.round(duration * Math.max(1, fps)));
}

/*
 * Duration metadata.
 *
 * MediaRecorder writes a live WebM stream: the Segment and the Clusters have
 * no fixed size, and the Info element carries no Duration. Players then show
 * no total length (and some report Infinity). We add a Duration element to
 * Info, which is the field players read for the total length.
 */

const EBML_SEGMENT = 0x18538067;
const EBML_INFO = 0x1549a966;
const EBML_TIMECODE_SCALE = 0x2ad7b1;
const EBML_DURATION = 0x4489;

interface EbmlElement {
  id: number;
  headerStart: number;
  dataStart: number;
  dataEnd: number;
  unknownSize: boolean;
}

function readElementId(buf: Uint8Array, pos: number): { id: number; length: number } | null {
  const first = buf[pos];
  if (first === undefined || first === 0) return null;
  let length: number;
  if (first & 0x80) length = 1;
  else if (first & 0x40) length = 2;
  else if (first & 0x20) length = 3;
  else if (first & 0x10) length = 4;
  else return null;
  if (pos + length > buf.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + buf[pos + i];
  return { id, length };
}

function readElementSize(
  buf: Uint8Array,
  pos: number,
): { value: number; length: number; unknown: boolean } | null {
  const first = buf[pos];
  if (first === undefined || first === 0) return null;
  let length = 1;
  for (let mask = 0x80; mask > 0 && !(first & mask); mask >>= 1) length++;
  if (length > 8 || pos + length > buf.length) return null;
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const b = buf[pos + i];
    value = value * 256 + b;
    if (b !== 0xff) allOnes = false;
  }
  return { value, length, unknown: allOnes };
}

function readChildren(buf: Uint8Array, start: number, end: number): EbmlElement[] {
  const out: EbmlElement[] = [];
  let pos = start;
  while (pos < end) {
    const id = readElementId(buf, pos);
    if (!id) break;
    const size = readElementSize(buf, pos + id.length);
    if (!size) break;
    const dataStart = pos + id.length + size.length;
    const dataEnd = size.unknown ? end : Math.min(end, dataStart + size.value);
    out.push({ id: id.id, headerStart: pos, dataStart, dataEnd, unknownSize: size.unknown });
    if (dataEnd <= pos) break;
    pos = dataEnd;
  }
  return out;
}

function encodeId(id: number): Uint8Array {
  const bytes: number[] = [];
  let value = id;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return new Uint8Array(bytes);
}

function encodeSize(value: number): Uint8Array {
  let length = 1;
  while (length < 8 && value >= 2 ** (7 * length) - 1) length++;
  const out = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  out[0] |= 1 << (8 - length);
  return out;
}

function readUint(buf: Uint8Array, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i++) value = value * 256 + buf[i];
  return value;
}

function float64Bytes(value: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value, false);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Write the clip length into the WebM Info element, so players can show the
 * total time. The recorder leaves the Segment size open, so adding bytes does
 * not move any stored offset. Files with a fixed Segment size have a seek
 * index with offsets, so those files are returned unchanged.
 */
export function patchWebmDuration(bytes: Uint8Array, durationMs: number): Uint8Array {
  if (!(durationMs > 0)) return bytes;
  const segment = readChildren(bytes, 0, bytes.length).find((el) => el.id === EBML_SEGMENT);
  if (!segment || !segment.unknownSize) return bytes;

  const kids = readChildren(bytes, segment.dataStart, bytes.length);
  const info = kids.find((el) => el.id === EBML_INFO && !el.unknownSize);
  if (!info) return bytes;

  const infoKids = readChildren(bytes, info.dataStart, info.dataEnd);
  const scaleEl = infoKids.find((el) => el.id === EBML_TIMECODE_SCALE);
  const scaleNs = scaleEl ? readUint(bytes, scaleEl.dataStart, scaleEl.dataEnd) : 1_000_000;
  const safeScaleNs = Number.isFinite(scaleNs) && scaleNs > 0 ? scaleNs : 1_000_000;

  // Duration is counted in TimecodeScale units, which is 1 ms by default.
  const ticks = (durationMs * 1_000_000) / safeScaleNs;
  const durationEl = concatBytes([encodeId(EBML_DURATION), encodeSize(8), float64Bytes(ticks)]);

  const keptInfo = infoKids
    .filter((el) => el.id !== EBML_DURATION)
    .map((el) => bytes.subarray(el.headerStart, el.dataEnd));
  const infoBody = concatBytes([...keptInfo, durationEl]);
  const newInfo = concatBytes([encodeId(EBML_INFO), encodeSize(infoBody.length), infoBody]);

  return concatBytes([bytes.subarray(0, info.headerStart), newInfo, bytes.subarray(info.dataEnd)]);
}

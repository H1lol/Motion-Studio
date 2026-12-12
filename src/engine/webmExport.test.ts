import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWebmFileName,
  estimateAudioBitrate,
  estimateVideoBitrate,
  patchWebmDuration,
  pickWebmMimeType,
  projectHasExportAudio,
  recordingFrameCount,
} from './webmExport';
import { createEmptyProject, createNewLayer } from './projectStore';

test('mime picker prefers VP9, then VP8, then plain WebM', () => {
  assert.equal(pickWebmMimeType((m) => m.includes('vp9')), 'video/webm;codecs=vp9');
  assert.equal(pickWebmMimeType((m) => m.includes('vp8')), 'video/webm;codecs=vp8');
  assert.equal(pickWebmMimeType((m) => m === 'video/webm'), 'video/webm');
  assert.equal(pickWebmMimeType(() => false), null);
});

test('mime picker asks for Opus when the mix is recorded', () => {
  assert.equal(
    pickWebmMimeType((m) => m.includes('vp9'), true),
    'video/webm;codecs=vp9,opus',
  );
  assert.equal(
    pickWebmMimeType((m) => m.includes('vp8'), true),
    'video/webm;codecs=vp8,opus',
  );
  assert.equal(pickWebmMimeType((m) => m === 'video/webm', true), 'video/webm');
  assert.equal(pickWebmMimeType(() => false, true), null);
});

test('bitrate estimate stays inside the allowed range', () => {
  assert.equal(estimateVideoBitrate(1920, 1080, 30), 4_976_640);
  assert.equal(estimateVideoBitrate(1, 1, 1), 2_000_000);
  assert.equal(estimateVideoBitrate(7680, 4320, 60), 80_000_000);
});

test('audio bitrate is a sane Opus value', () => {
  assert.equal(estimateAudioBitrate(), 160_000);
});

test('file name is slugged and always ends in webm', () => {
  assert.equal(buildWebmFileName('My Title!'), 'my_title_preview.webm');
  assert.equal(buildWebmFileName('  '), 'composition_preview.webm');
});

test('frame count rounds and never goes negative', () => {
  assert.equal(recordingFrameCount(6, 30), 180);
  assert.equal(recordingFrameCount(0, 30), 0);
  assert.equal(recordingFrameCount(-2, 30), 0);
});

/* --- Duration metadata ------------------------------------------------- */

function bytesOf(values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function sizeBytes(value: number): number[] {
  // Two-byte size field is enough for the small test elements.
  return [0x40 | (value >> 8), value & 0xff];
}

function uintBytes(value: number, width: number): number[] {
  const out: number[] = [];
  for (let i = width - 1; i >= 0; i--) out.push(Math.floor(value / 256 ** i) % 256);
  return out;
}

function concat(...parts: number[][]): number[] {
  return parts.reduce((all, part) => all.concat(part), [] as number[]);
}

/** A tiny WebM shaped like MediaRecorder output: open Segment, Info, Cluster. */
const UNKNOWN_SIZE = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

function liveWebm(timecodeScale = 1_000_000): Uint8Array {
  const infoBody = concat(
    [0x2a, 0xd7, 0xb1],
    sizeBytes(4),
    uintBytes(timecodeScale, 4),
    [0x4d, 0x80],
    sizeBytes(6),
    [...'chrome'],
    [0x57, 0x41],
    sizeBytes(6),
    [...'chrome'],
  );
  const info = concat([0x15, 0x49, 0xa9, 0x66], sizeBytes(infoBody.length), infoBody);
  const clusterBody = concat(
    [0xe7],
    sizeBytes(1),
    [0],
    [0xa3],
    sizeBytes(4),
    [0x81, 0x00, 0x00, 0x09],
  );
  const cluster = concat([0x1f, 0x43, 0xb6, 0x75], UNKNOWN_SIZE, clusterBody);
  const header = concat([0x1a, 0x45, 0xdf, 0xa3], sizeBytes(4), [0x42, 0x86, 0x81, 0x01]);
  const segment = concat([0x18, 0x53, 0x80, 0x67], UNKNOWN_SIZE, info, cluster);
  return bytesOf(concat(header, segment));
}

function readDuration(bytes: Uint8Array): number[] {
  // Find every Duration element (0x44 0x89, size 8) and return its values.
  const found: number[] = [];
  for (let i = 0; i < bytes.length - 9; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + i + 3, 8);
      found.push(view.getFloat64(0, false));
    }
  }
  return found;
}

test('duration patch writes the clip length into Info', () => {
  const source = liveWebm();
  const patched = patchWebmDuration(source, 6000);

  const durations = readDuration(patched);
  assert.equal(durations.length, 1, 'one Duration element');
  assert.ok(Math.abs(durations[0] - 6000) < 0.5, 'six seconds in milliseconds');

  // The byte stream still ends with the same cluster bytes.
  assert.deepEqual(
    Array.from(patched.subarray(patched.length - 10)),
    Array.from(source.subarray(source.length - 10)),
  );
  // The EBML header and the open Segment header stay as they were.
  assert.deepEqual(Array.from(patched.subarray(0, 22)), Array.from(source.subarray(0, 22)));
});

test('duration patch replaces an old value instead of adding a second one', () => {
  const once = patchWebmDuration(liveWebm(), 3000);
  const twice = patchWebmDuration(once, 7000);
  const durations = readDuration(twice);
  assert.equal(durations.length, 1, 'still one Duration element');
  assert.ok(Math.abs(durations[0] - 7000) < 0.5);
});

test('duration patch follows a non-default timecode scale', () => {
  const patched = patchWebmDuration(liveWebm(1_000_000_000), 6000);
  const durations = readDuration(patched);
  assert.equal(durations.length, 1);
  assert.ok(Math.abs(durations[0] - 6) < 0.001, 'seconds when the scale is one second');
});

test('duration patch leaves files it cannot patch alone', () => {
  const junk = bytesOf([1, 2, 3, 4, 5]);
  assert.deepEqual(patchWebmDuration(junk, 5000), junk);

  const source = liveWebm();
  assert.deepEqual(patchWebmDuration(source, 0), source);
  assert.deepEqual(patchWebmDuration(source, Number.NaN), source);
});

function audioProject() {
  const project = createEmptyProject({ name: 'Mix', width: 1920, height: 1080, fps: 30, duration: 10 });
  const asset = {
    id: 'med_a',
    name: 'tone.wav',
    kind: 'audio' as const,
    dataUrl: 'data:audio/wav;base64,AAAA',
    sizeBytes: 100,
    addedAt: 'Just now',
  };
  const layer = createNewLayer('audio', 10, 1, asset);
  layer.mediaId = asset.id;
  project.media = [asset];
  project.layers = [layer];
  return { project, layer };
}

test('project audio check finds a playable clip', () => {
  const { project } = audioProject();
  assert.equal(projectHasExportAudio(project), true);
});

test('project audio check ignores muted, hidden, soloed-out and empty layers', () => {
  const { project, layer } = audioProject();

  assert.equal(projectHasExportAudio({ ...project, layers: [{ ...layer, muted: true }] }), false);
  assert.equal(projectHasExportAudio({ ...project, layers: [{ ...layer, visible: false }] }), false);

  // A muted layer keeps no sound, even when it is soloed.
  assert.equal(
    projectHasExportAudio({ ...project, layers: [{ ...layer, solo: true, muted: true }] }),
    false,
  );
  // A soloed audible layer keeps the mix alive next to a muted one.
  assert.equal(
    projectHasExportAudio({
      ...project,
      layers: [{ ...layer, muted: true }, { ...layer, id: 'other', solo: true }],
    }),
    true,
  );
  // Solo silences the layers that are not soloed.
  assert.equal(
    projectHasExportAudio({
      ...project,
      layers: [layer, { ...layer, id: 'other', solo: true, mediaId: undefined }],
    }),
    false,
  );

  assert.equal(
    projectHasExportAudio({ ...project, layers: [{ ...layer, mediaId: undefined }] }),
    false,
    'a layer with no media has no sound',
  );
  assert.equal(projectHasExportAudio({ ...project, media: [] }), false);
  assert.equal(
    projectHasExportAudio(
      createEmptyProject({ name: 'Text Only', width: 1920, height: 1080, fps: 30, duration: 10 }),
    ),
    false,
  );
});

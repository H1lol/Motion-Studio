import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaImportProject, inferMediaKind } from './mediaImport';
import type { MediaAsset } from './types';

test('inferMediaKind prefers a supported MIME type and falls back to extensions', () => {
  assert.equal(inferMediaKind('video/mp4', 'clip.bin'), 'video');
  assert.equal(inferMediaKind('image/jpeg', 'asset.unknown'), 'image');
  assert.equal(inferMediaKind('', 'sound.M4A'), 'audio');
  assert.equal(inferMediaKind('application/octet-stream', 'clip.webm'), 'video');
  assert.equal(inferMediaKind('', 'archive.zip'), null);
});

test('createMediaImportProject retains every selected asset as a correctly typed layer', () => {
  const assets: MediaAsset[] = [
    { id: 'media-a', name: 'main.mp4', kind: 'video', dataUrl: 'data:video/mp4;base64,AA==', sizeBytes: 10, addedAt: 'Just now', duration: 12.2 },
    { id: 'media-b', name: 'overlay.png', kind: 'image', dataUrl: 'data:image/png;base64,AA==', sizeBytes: 20, addedAt: 'Just now' },
    { id: 'media-c', name: 'music.wav', kind: 'audio', dataUrl: 'data:audio/wav;base64,AA==', sizeBytes: 30, addedAt: 'Just now', duration: 18.1 },
  ];

  const project = createMediaImportProject(assets);
  assert.ok(project);
  assert.equal(project.media.length, 3);
  assert.equal(project.layers.length, 3);
  assert.deepEqual(project.layers.map((layer) => layer.type), ['video', 'image', 'audio']);
  assert.equal(project.duration, 19);
  assert.equal(project.name, 'main + 2 more');
  assert.equal(new Set(project.layers.map((layer) => layer.id)).size, 3);
});

test('createMediaImportProject returns null for an empty selection', () => {
  assert.equal(createMediaImportProject([]), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaAsset } from './types';
import { filterMediaAssets, formatMediaFileSize } from './mediaLibrary';

const assets: MediaAsset[] = [
  { id: 'img-1', name: 'City Night.png', kind: 'image', dataUrl: 'data:image/png;base64,x', sizeBytes: 1536, addedAt: 'Today' },
  { id: 'vid-1', name: 'City Timelapse.mp4', kind: 'video', dataUrl: 'data:video/mp4;base64,x', sizeBytes: 3 * 1024 * 1024, addedAt: 'Today' },
  { id: 'aud-1', name: 'Ambient.wav', kind: 'audio', dataUrl: 'data:audio/wav;base64,x', sizeBytes: 0, addedAt: 'Today' },
];

test('media browser filters all media when no query or type is selected', () => {
  assert.deepEqual(filterMediaAssets(assets, ''), assets);
});

test('media browser filters by type', () => {
  assert.deepEqual(filterMediaAssets(assets, '', 'video').map((asset) => asset.id), ['vid-1']);
});

test('media browser searches names case-insensitively and trims whitespace', () => {
  assert.deepEqual(filterMediaAssets(assets, '  CITY  ').map((asset) => asset.id), ['img-1', 'vid-1']);
});

test('media browser combines type and search filters', () => {
  assert.deepEqual(filterMediaAssets(assets, 'city', 'image').map((asset) => asset.id), ['img-1']);
});

test('file size formatter handles bytes and binary units', () => {
  assert.equal(formatMediaFileSize(0), '0 B');
  assert.equal(formatMediaFileSize(900), '900 B');
  assert.equal(formatMediaFileSize(1024), '1.00 KB');
  assert.equal(formatMediaFileSize(3 * 1024 * 1024), '3.00 MB');
  assert.equal(formatMediaFileSize(Number.NaN), '0 B');
});

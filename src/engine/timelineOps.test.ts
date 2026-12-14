import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createNewLayer } from './projectStore';
import {
  closeTimelineGaps,
  findNearestEditPoint,
  getPlaybackBounds,
  quantizeTimeToFrame,
  rippleDeleteLayer,
  rollEdit,
  slipLayer,
  splitLayerAtTime,
  trimLayerEdges,
} from './timelineOps';

function layer(name: string, startTime: number, duration: number) {
  const l = createNewLayer('shape', 10, 1);
  l.id = name;
  l.name = name;
  l.startTime = startTime;
  l.duration = duration;
  return l;
}

test('ripple delete removes the clip and closes the gap for later clips', () => {
  const layers = [layer('a', 0, 2), layer('b', 2, 3), layer('c', 6, 2)];
  const next = rippleDeleteLayer(layers, 'a');
  assert.ok(next);
  assert.equal(next.length, 2);
  assert.equal(next.find((l) => l.id === 'b')?.startTime, 0);
  assert.equal(next.find((l) => l.id === 'c')?.startTime, 4);
});

test('ripple delete keeps clips that overlap the removed clip in place', () => {
  const layers = [layer('a', 0, 4), layer('overlap', 1, 1), layer('after', 4, 2)];
  const next = rippleDeleteLayer(layers, 'a');
  assert.ok(next);
  assert.equal(next.find((l) => l.id === 'overlap')?.startTime, 1);
  assert.equal(next.find((l) => l.id === 'after')?.startTime, 0);
});

test('ripple delete returns null for an unknown layer', () => {
  assert.equal(rippleDeleteLayer([layer('a', 0, 2)], 'missing'), null);
});

test('playback bounds use the work area and stay inside the composition', () => {
  const project = createEmptyProject({
    name: 'Range',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 10,
  });
  assert.deepEqual(getPlaybackBounds(project), { start: 0, end: 10 });

  assert.deepEqual(getPlaybackBounds({ ...project, inPoint: 2, outPoint: 6 }), {
    start: 2,
    end: 6,
  });

  assert.deepEqual(getPlaybackBounds({ ...project, inPoint: 8, outPoint: 3 }), {
    start: 8,
    end: 8.1,
  });
  assert.deepEqual(getPlaybackBounds({ ...project, inPoint: 9.95, outPoint: 15 }), {
    start: 9.9,
    end: 10,
  });
});

test('quantizeTimeToFrame snaps to frame boundaries', () => {
  assert.equal(quantizeTimeToFrame(1.016, 30), 1);
  assert.ok(Math.abs(quantizeTimeToFrame(1.02, 30) - (1 + 1 / 30)) < 1e-9);
  assert.equal(quantizeTimeToFrame(-0.5, 24), 0);
});

test('splitLayerAtTime cuts interior frames and rejects edge stubs', () => {
  const src = layer('title', 1, 4);
  const cut = splitLayerAtTime(src, 3, 30);
  assert.ok(cut);
  assert.equal(cut.left.startTime, 1);
  assert.ok(Math.abs(cut.left.duration - 2) < 1e-6);
  assert.ok(Math.abs(cut.right.startTime - 3) < 1e-6);
  assert.ok(Math.abs(cut.right.duration - 2) < 1e-6);
  assert.notEqual(cut.right.id, src.id);

  assert.equal(splitLayerAtTime(src, 1.01, 30), null);
  assert.equal(splitLayerAtTime(src, 4.99, 30), null);
});

test('trimLayerEdges shortens head and tail without collapsing the clip', () => {
  const src = layer('clip', 2, 4);
  const trimmed = trimLayerEdges(src, 0.5, 1, 30);
  assert.ok(trimmed);
  assert.ok(Math.abs(trimmed.startTime - 2.5) < 1e-6);
  assert.ok(Math.abs(trimmed.duration - 2.5) < 1e-6);
  assert.equal(trimLayerEdges(src, 3, 2, 30), null);
});

test('rollEdit moves a shared boundary between adjacent clips', () => {
  const left = layer('L', 0, 2);
  const right = layer('R', 2, 3);
  const rolled = rollEdit(left, right, 0.5, 30);
  assert.ok(rolled);
  assert.ok(Math.abs(rolled.left.duration - 2.5) < 1e-6);
  assert.ok(Math.abs(rolled.right.startTime - 2.5) < 1e-6);
  assert.ok(Math.abs(rolled.right.duration - 2.5) < 1e-6);
  assert.equal(rollEdit(left, layer('gap', 3, 1), 0.2, 30), null);
});

test('slipLayer shifts the source window without changing timeline footprint', () => {
  const src = { ...layer('vid', 0, 4), trimStartPct: 10, trimEndPct: 80 };
  const slipped = slipLayer(src, 5);
  assert.ok(Math.abs((slipped.trimStartPct ?? 0) - 15) < 1e-6);
  assert.ok(Math.abs((slipped.trimEndPct ?? 0) - 85) < 1e-6);
  assert.equal(slipped.startTime, src.startTime);
  assert.equal(slipped.duration, src.duration);
});

test('closeTimelineGaps packs non-overlapping clips to the left', () => {
  const packed = closeTimelineGaps([
    layer('a', 0, 1),
    layer('b', 3, 1),
    layer('c', 5, 2),
  ]);
  assert.equal(packed.find((l) => l.id === 'a')?.startTime, 0);
  assert.equal(packed.find((l) => l.id === 'b')?.startTime, 1);
  assert.equal(packed.find((l) => l.id === 'c')?.startTime, 2);
});

test('findNearestEditPoint returns the closest edge within threshold', () => {
  const layers = [layer('a', 0, 2), layer('b', 4, 1)];
  const hit = findNearestEditPoint(layers, 1.95, 0.2);
  assert.ok(hit);
  assert.equal(hit.layerId, 'a');
  assert.equal(hit.edge, 'end');
  assert.equal(findNearestEditPoint(layers, 3, 0.1), null);
});

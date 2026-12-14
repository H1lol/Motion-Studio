import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createNewLayer } from './projectStore';
import {
  getPlaybackBounds,
  quantizeTimeToFrame,
  rippleDeleteLayer,
  splitLayerAtTime,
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

  // Bad ranges are repaired rather than throwing.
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
  assert.equal(quantizeTimeToFrame(1.02, 30), 1 + 1 / 30);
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

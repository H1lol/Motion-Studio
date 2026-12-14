import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createNewLayer } from './projectStore';
import { getPlaybackBounds, rippleDeleteLayer, trimClipEndAtTime, trimClipStartAtTime } from './timelineOps';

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

test('trimClipStartAtTime moves the leading edge and preserves the original end', () => {
  assert.deepEqual(trimClipStartAtTime(2, 6, 4.25), {
    startTime: 4.25,
    duration: 3.75,
  });
});

test('trimClipEndAtTime shortens a clip to the playhead without changing its start', () => {
  assert.equal(trimClipEndAtTime(2, 6, 5.5), 3.5);
});

test('clip trim helpers do not extend a clip when the playhead is outside its interior', () => {
  assert.equal(trimClipStartAtTime(2, 6, 1), null);
  assert.equal(trimClipStartAtTime(2, 6, 8), null);
  assert.equal(trimClipEndAtTime(2, 6, 1), null);
  assert.equal(trimClipEndAtTime(2, 6, 8), null);
});

test('clip trim helpers allow exactly the minimum valid retained duration', () => {
  assert.deepEqual(trimClipStartAtTime(2, 6, 7.9), {
    startTime: 7.9,
    duration: 0.1,
  });
  assert.equal(trimClipEndAtTime(2, 6, 2.1), 0.1);
});

test('clip trim helpers enforce the minimum duration and reject invalid values', () => {
  assert.equal(trimClipStartAtTime(2, 6, 7.95), null);
  assert.equal(trimClipEndAtTime(2, 6, 2.05), null);
  assert.equal(trimClipStartAtTime(Number.NaN, 6, 4), null);
  assert.equal(trimClipEndAtTime(2, Number.POSITIVE_INFINITY, 4), null);
});

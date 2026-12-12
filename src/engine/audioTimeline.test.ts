import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createNewLayer } from './projectStore';
import { getActiveAudioTracks } from './audioTimeline';

function projectWithAudio(startTime: number, duration: number, muted = false) {
  const project = createEmptyProject({
    name: 'Audio Test',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 12,
  });
  const asset = {
    id: 'med_audio',
    name: 'voice.wav',
    kind: 'audio' as const,
    dataUrl: 'data:audio/wav;base64,AAAA',
    sizeBytes: 4,
    addedAt: 'Just now',
  };
  const layer = createNewLayer('audio', 12, 1, asset);
  layer.startTime = startTime;
  layer.duration = duration;
  layer.muted = muted;
  layer.audioGainDb = -6;
  layer.audioPan = 25;
  project.media = [asset];
  project.layers = [layer];
  return project;
}

test('audio plays only inside its clip window', () => {
  const project = projectWithAudio(2, 4);
  assert.equal(getActiveAudioTracks(project, 1.9).length, 0);
  assert.equal(getActiveAudioTracks(project, 2).length, 1);
  assert.equal(getActiveAudioTracks(project, 5.9).length, 1);
  assert.equal(getActiveAudioTracks(project, 6).length, 0);
});

test('offset follows the playhead from the clip start and obeys speed', () => {
  const project = projectWithAudio(2, 4);
  const mid = getActiveAudioTracks(project, 3.5)[0];
  assert.equal(mid.offset, 1.5);
  assert.equal(mid.gainDb, -6);
  assert.equal(mid.pan, 25);

  const layer = project.layers[0];
  project.layers = [{ ...layer, speed: 2 }];
  const fast = getActiveAudioTracks(project, 3.5)[0];
  assert.equal(fast.offset, 3);
});

test('fade in and fade out ramp the envelope linearly', () => {
  const project = projectWithAudio(0, 4);
  project.layers = [{ ...project.layers[0], audioFadeIn: 1, audioFadeOut: 1 }];
  assert.equal(getActiveAudioTracks(project, 0.25)[0].fade, 0.25);
  assert.equal(getActiveAudioTracks(project, 2)[0].fade, 1);
  assert.equal(getActiveAudioTracks(project, 3.5)[0].fade, 0.5);
});

test('solo isolates one track from the rest', () => {
  const project = projectWithAudio(0, 4);
  const second = createNewLayer('audio', 12, 2, project.media[0]);
  second.startTime = 0;
  second.duration = 4;
  project.layers = [...project.layers, second];
  assert.equal(getActiveAudioTracks(project, 1).length, 2);

  project.layers = project.layers.map((l, i) => (i === 0 ? { ...l, solo: true } : l));
  const soloed = getActiveAudioTracks(project, 1);
  assert.equal(soloed.length, 1);
  assert.equal(soloed[0].layerId, project.layers[0].id);
});

test('EQ gains pass through with a flat default', () => {
  const project = projectWithAudio(0, 4);
  assert.deepEqual(getActiveAudioTracks(project, 1)[0].eq, { lowDb: 0, midDb: 0, highDb: 0 });

  project.layers = [
    { ...project.layers[0], audioEq: { lowDb: 4, midDb: -3, highDb: 6 } },
  ];
  assert.deepEqual(getActiveAudioTracks(project, 1)[0].eq, { lowDb: 4, midDb: -3, highDb: 6 });
});

test('muted tracks and layers without media are skipped', () => {
  const muted = projectWithAudio(0, 4, true);
  assert.equal(getActiveAudioTracks(muted, 1).length, 0);

  const noMedia = projectWithAudio(0, 4);
  noMedia.layers = [{ ...noMedia.layers[0], mediaId: undefined }];
  assert.equal(getActiveAudioTracks(noMedia, 1).length, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportCaptionsToSrt,
  exportCaptionsToVtt,
  exportProjectToEdl,
  exportProjectToLottie,
  exportProjectToObj,
  parseSubtitles,
} from './interchange';
import { createStarterProjects } from './projectFixtures';

test('parseSubtitles and SRT/VTT roundtrip preserve timing and text', () => {
  const cues = [
    { id: 'c1', startTime: 0.5, endTime: 2.25, text: 'First beat title' },
    { id: 'c2', startTime: 3.0, endTime: 5.5, text: 'Closing slate' },
  ];
  const srt = exportCaptionsToSrt(cues);
  assert.match(srt, /00:00:00,500 --> 00:00:02,250/);
  const parsedSrt = parseSubtitles(srt);
  assert.equal(parsedSrt.length, 2);
  assert.equal(parsedSrt[0].text, 'First beat title');
  assert.ok(Math.abs(parsedSrt[1].endTime - 5.5) < 0.01);

  const vtt = exportCaptionsToVtt(cues);
  assert.match(vtt, /^WEBVTT/);
  const parsedVtt = parseSubtitles(vtt);
  assert.equal(parsedVtt.length, 2);
});

test('exportProjectToLottie outputs valid Bodymovin JSON with animated layers', () => {
  const project = createStarterProjects()[0];
  const raw = exportProjectToLottie(project);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.w, project.width);
  assert.equal(parsed.h, project.height);
  assert.equal(parsed.fr, project.fps);
  assert.ok(Array.isArray(parsed.layers));
  assert.ok(parsed.layers.length >= 3);
});

test('exportProjectToEdl and exportProjectToObj emit valid CMX3600 EDL and Wavefront OBJ', () => {
  const project = createStarterProjects()[0];
  const edl = exportProjectToEdl(project);
  assert.match(edl, /TITLE: KINETIC TITLE OPENER/);
  assert.match(edl, /FROM CLIP NAME: Main Title/);

  const obj = exportProjectToObj(project);
  assert.match(obj, /^# MotionStudio 3D Scene Export/m);
  assert.match(obj, /^v /m);
  assert.match(obj, /^f /m);
});

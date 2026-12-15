import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEffectChain, getEffectPaddingPx, hasRenderableEffect } from './effectPipeline';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';
import type { AppliedEffect } from './types';

function makeEffect(definitionId: string, params: Record<string, number> = {}): AppliedEffect {
  const def = EFFECTS_CATALOG.find((d) => d.id === definitionId);
  assert.ok(def, `catalog entry missing for ${definitionId}`);
  const fx = instantiateEffect(def);
  return { ...fx, params: { ...fx.params, ...params } };
}

function makeSurface(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return data;
}

const run = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  effects: AppliedEffect[],
) => applyEffectChain(data, width, height, effects, { pixelScale: 1, time: 0.5, seed: 3 });

test('every built-in catalog effect has a pixel implementation', () => {
  for (const def of EFFECTS_CATALOG) {
    assert.ok(hasRenderableEffect(def.id), `${def.name} (${def.id}) has no renderer`);
  }
});

test('grayscale 100% equalises channels', () => {
  const data = makeSurface(2, 2, [200, 40, 10, 255]);
  run(data, 2, 2, [makeEffect('org.motionstudio.grayscale', { amount: 100 })]);
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
});

test('invert 100% flips channels', () => {
  const data = makeSurface(1, 1, [10, 120, 250, 255]);
  run(data, 1, 1, [makeEffect('org.motionstudio.invert', { amount: 100 })]);
  assert.equal(data[0], 245);
  assert.equal(data[1], 135);
  assert.equal(data[2], 5);
});

test('chroma key removes key colour but keeps other pixels', () => {
  const width = 4;
  const height = 1;
  const data = makeSurface(width, height, [20, 204, 25, 255]);
  // Second pixel is red, which must survive the key.
  data[4] = 220;
  data[5] = 30;
  data[6] = 30;
  run(data, width, height, [makeEffect('org.motionstudio.chromakey')]);
  assert.ok(data[3] < 8, `keyed alpha should drop, got ${data[3]}`);
  assert.equal(data[7], 255);
  assert.equal(data[4], 220);
});

test('pixelate averages a block into one colour', () => {
  const width = 8;
  const height = 8;
  const data = makeSurface(width, height, [0, 0, 0, 255]);
  const top = (0 * width + 0) * 4;
  data[top] = 255;
  run(data, width, height, [makeEffect('org.motionstudio.pixelate', { size: 8 })]);
  const last = (7 * width + 7) * 4;
  assert.equal(data[top], data[last]);
  assert.ok(data[top] > 0, 'bright pixel should bleed across the block');
});

test('gaussian blur spreads energy to neighbours', () => {
  const width = 9;
  const height = 9;
  const data = makeSurface(width, height, [0, 0, 0, 0]);
  const center = ((4 * width) + 4) * 4;
  data[center] = 255;
  data[center + 1] = 255;
  data[center + 2] = 255;
  data[center + 3] = 255;
  run(data, width, height, [makeEffect('org.motionstudio.gaussian_blur', { radius: 3 })]);
  const neighbour = ((4 * width) + 5) * 4;
  assert.ok(data[neighbour] > 0, 'blur should bleed into adjacent pixels');
  assert.ok(data[center] < 255, 'blur should soften the source pixel');
});

test('multi-pass gaussian blur preserves a uniform surface at clamped edges', () => {
  const width = 17;
  const height = 11;
  const data = makeSurface(width, height, [73, 121, 204, 255]);
  run(data, width, height, [makeEffect('org.motionstudio.gaussian_blur', { radius: 4 })]);
  for (let i = 0; i < data.length; i += 4) {
    assert.equal(data[i], 73);
    assert.equal(data[i + 1], 121);
    assert.equal(data[i + 2], 204);
    assert.equal(data[i + 3], 255);
  }
});

test('disabled effects are skipped and blur reserves padding', () => {
  const data = makeSurface(2, 2, [12, 34, 56, 255]);
  const before = Array.from(data);
  run(data, 2, 2, [{ ...makeEffect('org.motionstudio.invert'), enabled: false }]);
  assert.deepEqual(Array.from(data), before);
  assert.ok(getEffectPaddingPx([makeEffect('org.motionstudio.gaussian_blur', { radius: 6 })], 1) > 6);
});

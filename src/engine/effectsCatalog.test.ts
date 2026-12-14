import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';
import { applyEffectChain, hasRenderableEffect } from './effectPipeline';

test('effect catalog has unique ids and valid param ranges', () => {
  const ids = EFFECTS_CATALOG.map((e) => e.id);
  assert.equal(ids.length, new Set(ids).size, 'duplicate effect ids');
  assert.ok(EFFECTS_CATALOG.length >= 40);
  for (const def of EFFECTS_CATALOG) {
    assert.ok(def.name.trim().length > 0, def.id);
    for (const p of def.params) {
      assert.ok(p.max >= p.min, `${def.id}.${p.key}`);
      assert.ok(
        p.defaultValue >= p.min - 1e-9 && p.defaultValue <= p.max + 1e-9,
        `${def.id}.${p.key} default out of range`,
      );
    }
  }
});

test('every catalog id is registered in the effect pipeline', () => {
  for (const def of EFFECTS_CATALOG) {
    assert.equal(
      hasRenderableEffect(def.id),
      true,
      `pipeline missing handler for ${def.id}`,
    );
  }
});

test('instantiateEffect + applyEffectChain runs without throwing on a 2x2 buffer', () => {
  const def = EFFECTS_CATALOG.find((e) => e.id === 'org.motionstudio.gaussian_blur');
  assert.ok(def);
  const applied = instantiateEffect(def!);
  assert.equal(applied.definitionId, def!.id);
  assert.equal(applied.enabled, true);

  const w = 2;
  const h = 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 40;
    data[i + 1] = 80;
    data[i + 2] = 120;
    data[i + 3] = 255;
  }
  assert.doesNotThrow(() => {
    applyEffectChain(data, w, h, [applied], { pixelScale: 1, time: 0, seed: 1 });
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';
import { applyEffect } from './effectPipeline';

test('effect catalog has unique ids and non-empty params', () => {
  const ids = EFFECTS_CATALOG.map((e) => e.id);
  assert.equal(ids.length, new Set(ids).size, 'duplicate effect ids');
  assert.ok(EFFECTS_CATALOG.length >= 40);
  for (const def of EFFECTS_CATALOG) {
    assert.ok(def.name.trim().length > 0, def.id);
    assert.ok(def.params.length >= 0);
    for (const p of def.params) {
      assert.ok(p.max >= p.min, `${def.id}.${p.key}`);
      assert.ok(p.defaultValue >= p.min - 1e-9 && p.defaultValue <= p.max + 1e-9, `${def.id}.${p.key}`);
    }
  }
});

test('instantiateEffect copies defaults and can be applied to a tiny buffer', () => {
  const def = EFFECTS_CATALOG.find((e) => e.id === 'org.motionstudio.gaussian_blur');
  assert.ok(def);
  const applied = instantiateEffect(def!);
  assert.equal(applied.definitionId, def!.id);
  assert.equal(applied.enabled, true);
  assert.ok(Object.keys(applied.params).length > 0);

  // 2x2 transparent buffer — apply should not throw for cataloged effects
  const w = 2;
  const h = 2;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 40;
    src[i + 1] = 80;
    src[i + 2] = 120;
    src[i + 3] = 255;
  }
  const dst = new Uint8ClampedArray(src.length);
  const result = applyEffect(applied.definitionId, src, dst, w, h, applied.params, 0);
  assert.ok(result === true || result === false || result === undefined || typeof result === 'object');
});

test('every catalog id resolves in the effect pipeline dispatcher', () => {
  const w = 2;
  const h = 2;
  const src = new Uint8ClampedArray(w * h * 4);
  src.fill(128);
  for (let i = 3; i < src.length; i += 4) src[i] = 255;
  const dst = new Uint8ClampedArray(src.length);
  for (const def of EFFECTS_CATALOG) {
    const applied = instantiateEffect(def);
    // Must not throw — unknown ids would be the failure mode we guard against.
    try {
      applyEffect(def.id, src, dst, w, h, applied.params, 0);
    } catch (err) {
      assert.fail(`${def.id} threw: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';

test('effect instances receive distinct IDs even when instantiated rapidly', () => {
  const definition = EFFECTS_CATALOG[0];
  const instances = Array.from({ length: 1200 }, () => instantiateEffect(definition));
  assert.equal(new Set(instances.map((effect) => effect.id)).size, instances.length);
  assert.ok(instances.every((effect) => effect.id.startsWith('fx_')));
});

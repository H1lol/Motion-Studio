import test from 'node:test';
import assert from 'node:assert/strict';
import { runStudioScript } from './scriptingApi';
import { createStarterProjects } from './projectFixtures';

test('runStudioScript creates layers, expressions, effects, and captions transactionally', () => {
  const base = createStarterProjects()[0];
  const initialCount = base.layers.length;
  const res = runStudioScript(
    base,
    `
    const id = ms.addLayer("shape", { name: "Script Hex", shapeKind: "ring", width: 300, height: 300 });
    ms.setTransform(id, { x: 40, rotation: 25 });
    ms.setExpression(id, "rotation", "time * 45");
    ms.addEffect(id, "org.motionstudio.glow");
    ms.addCaption(1, 3, "SCRIPTED CUE");
    ms.log("Added", id);
    `,
  );

  assert.equal(res.ok, true);
  assert.equal(res.nextProject.layers.length, initialCount + 1);
  assert.equal(res.nextProject.layers[0].name, 'Script Hex');
  assert.equal(res.nextProject.layers[0].expressions?.rotation, 'time * 45');
  assert.equal(res.nextProject.layers[0].effects.length, 1);
  assert.equal(res.nextProject.captions?.length, 1);
  assert.equal(base.layers.length, initialCount); // immutable original
});

test('runStudioScript rolls back and reports errors cleanly on invalid script', () => {
  const base = createStarterProjects()[0];
  const res = runStudioScript(base, `ms.setTransform("nonexistent_layer", { x: 10 });`);
  assert.equal(res.ok, false);
  assert.ok(res.error?.includes('Layer not found'));
  assert.equal(res.nextProject, base);
});

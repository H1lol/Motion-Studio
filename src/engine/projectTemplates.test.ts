import test from 'node:test';
import assert from 'node:assert/strict';
import { createTemplateProject, STARTER_TEMPLATES } from './projectTemplates';
import { evaluateLayerTransform } from './interpolator';

test('every starter template builds a valid composition', () => {
  for (const tpl of STARTER_TEMPLATES) {
    const project = createTemplateProject(tpl.id);
    assert.ok(project, `template ${tpl.id} should build`);
    assert.equal(project.name, tpl.name);
    assert.equal(project.width, tpl.width);
    assert.equal(project.height, tpl.height);
    assert.equal(project.fps, tpl.fps);
    assert.equal(project.duration, tpl.duration);
    assert.ok(project.layers.length >= 2, 'templates should ship with layers');

    const ids = project.layers.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length, 'layer ids must be unique');

    for (const marker of project.markers) {
      assert.ok(marker.time >= 0 && marker.time <= project.duration);
      assert.ok(marker.label.length > 0);
    }

    for (const layer of project.layers) {
      assert.ok(layer.duration > 0);
      assert.ok(layer.startTime >= 0);
      assert.ok(layer.startTime + layer.duration <= project.duration + 0.001);
      for (const [prop, list] of Object.entries(layer.keyframes)) {
        assert.ok(Array.isArray(list) && list.length >= 2, `${layer.name}.${prop} should animate`);
        for (const kf of list ?? []) {
          assert.ok(kf.time >= 0 && kf.time <= project.duration);
        }
      }
    }
  }
});

test('title reveal animates its title between the first and last key', () => {
  const project = createTemplateProject('title_reveal');
  assert.ok(project);
  const title = project.layers.find((l) => l.name === 'Main Title');
  assert.ok(title);
  const start = evaluateLayerTransform(title, 0.15, project);
  const end = evaluateLayerTransform(title, 1.2, project);
  assert.ok(end.opacity > start.opacity, 'title should fade in');
  assert.ok(end.y < start.y, 'title should slide up');
  assert.ok(end.scale >= start.scale, 'title should settle at full scale');
});

test('template copies get unique ids and unknown ids return null', () => {
  const a = createTemplateProject('end_card');
  const b = createTemplateProject('end_card');
  assert.ok(a && b);
  assert.notEqual(a.id, b.id);
  assert.equal(createTemplateProject('does_not_exist'), null);
});

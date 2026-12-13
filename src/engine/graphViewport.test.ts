import test from 'node:test';
import assert from 'node:assert/strict';
import { clientPointToGraphSpace, getGraphCanvasSize, getGraphFitZoom } from './graphViewport';

test('empty graphs use a compact default canvas', () => {
  assert.deepEqual(getGraphCanvasSize([]), { width: 640, height: 360 });
});

test('graph canvas expands to include nodes beyond the default extent', () => {
  assert.deepEqual(getGraphCanvasSize([{ x: 1200, y: 520 }]), { width: 1444, height: 744 });
});

test('fit zoom uses both viewport axes and caps at one-to-one', () => {
  assert.equal(getGraphFitZoom(400, 300, 1000, 500), 0.376);
  assert.equal(getGraphFitZoom(1600, 1000, 640, 360), 1);
});

test('fit zoom is clamped for very small viewports and invalid measurements', () => {
  assert.equal(getGraphFitZoom(100, 100, 1200, 900), 0.35);
  assert.equal(getGraphFitZoom(0, 0, 1200, 900), 1);
});


test('graph pointer mapping accounts for viewport offset, scroll, and zoom', () => {
  assert.deepEqual(clientPointToGraphSpace(150, 120, 50, 20, 100, 40, 2), { x: 100, y: 70 });
  assert.deepEqual(clientPointToGraphSpace(150, 120, 50, 20, 0, 0, 0), { x: 100, y: 100 });
});

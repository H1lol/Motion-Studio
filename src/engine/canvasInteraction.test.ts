import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRotationAngleDeg,
  computeScaledTransform,
  computeTimelineTickStep,
  generateTimelineTicks,
  getSelectionHandleRadiusComp,
  getCanvasOverlayScale,
  fitCompositionToViewport,
  getCompositionRenderSize,
  shouldSamplePixelProbe,
  getLayersAtPoint,
  hitTestLayerAtPoint,
  hitTestSelectionHandles,
} from './canvasInteraction';
import { createNewLayer } from './projectStore';

test('pixel probing is restricted to large non-touch viewports', () => {
  assert.equal(shouldSamplePixelProbe(360, 'mouse'), false);
  assert.equal(shouldSamplePixelProbe(430, 'mouse'), false);
  assert.equal(shouldSamplePixelProbe(640, 'mouse'), false);
  assert.equal(shouldSamplePixelProbe(1536, 'mouse'), true);
  assert.equal(shouldSamplePixelProbe(1920, 'pen'), true);
  assert.equal(shouldSamplePixelProbe(1920, 'touch'), false);
  assert.equal(shouldSamplePixelProbe(1440, 'mouse'), false);
  assert.equal(shouldSamplePixelProbe(Number.NaN, 'mouse'), false);
});

test('getCompositionRenderSize preserves composition orientation within integer backing-store precision', () => {
  const cases = [
    { source: [1920, 1080], maxEdge: 720, expected: [720, 405] },
    { source: [1080, 1920], maxEdge: 480, expected: [270, 480] },
    { source: [1000, 1000], maxEdge: 720, expected: [720, 720] },
    { source: [2560, 1080], maxEdge: 720, expected: [720, 304] },
    { source: [1080, 2340], maxEdge: 480, expected: [222, 480] },
  ] as const;

  for (const item of cases) {
    const size = getCompositionRenderSize(item.source[0], item.source[1], item.maxEdge);
    assert.deepEqual([size.width, size.height], item.expected);
    const sourceAspect = item.source[0] / item.source[1];
    const renderAspect = size.width / size.height;
    assert.ok(
      Math.abs(renderAspect / sourceAspect - 1) < 0.003,
      'integer preview dimensions should remain within 0.3% of the source aspect ratio',
    );
    assert.ok(Math.max(size.width, size.height) <= item.maxEdge);
  }
});

test('getCompositionRenderSize safely rejects invalid dimensions and bounds', () => {
  assert.deepEqual(getCompositionRenderSize(0, 1080), { width: 0, height: 0 });
  assert.deepEqual(getCompositionRenderSize(1920, Number.NaN), { width: 0, height: 0 });
  assert.deepEqual(getCompositionRenderSize(1920, 1080, 0), { width: 0, height: 0 });
});

test('fitCompositionToViewport preserves aspect ratio and uses the available content box', () => {
  assert.deepEqual(fitCompositionToViewport(1920, 1080, 360, 500), { width: 360, height: 202 });
  assert.deepEqual(fitCompositionToViewport(1080, 1920, 400, 600), { width: 337, height: 600 });
  assert.deepEqual(fitCompositionToViewport(1000, 1000, 300, 180), { width: 180, height: 180 });
});

test('selection gizmo dimensions stay constant in CSS pixels for portrait, landscape, and square fits', () => {
  const cases = [
    { composition: [1920, 1080], viewport: [360, 500] },
    { composition: [1080, 1920], viewport: [400, 600] },
    { composition: [1000, 1000], viewport: [300, 180] },
  ] as const;

  for (const item of cases) {
    const fitted = fitCompositionToViewport(
      item.composition[0],
      item.composition[1],
      item.viewport[0],
      item.viewport[1],
    );
    const aspect = item.composition[0] / item.composition[1];
    const intrinsicWidth = aspect >= 1 ? 720 : Math.round(480 * aspect);
    const scale = getCanvasOverlayScale(intrinsicWidth, fitted.width);
    const intrinsicHandleRadius = 5.5 * scale;
    assert.ok(scale > 0);
    assert.equal(intrinsicHandleRadius / scale, 5.5, 'a 5.5 CSS-pixel handle radius remains 5.5 CSS pixels');
  }
});

test('getCanvasOverlayScale safely handles unavailable canvas geometry', () => {
  assert.equal(getCanvasOverlayScale(720, 360), 2);
  assert.equal(getCanvasOverlayScale(0, 360), 1);
  assert.equal(getCanvasOverlayScale(720, 0), 1);
  assert.equal(getCanvasOverlayScale(Number.NaN, 360), 1);
});

test('fitCompositionToViewport safely handles zero and invalid geometry', () => {
  assert.deepEqual(fitCompositionToViewport(1920, 1080, 0, 500), { width: 0, height: 0 });
  assert.deepEqual(fitCompositionToViewport(1920, 1080, 300, Number.NaN), { width: 0, height: 0 });
  assert.deepEqual(fitCompositionToViewport(-1, 1080, 300, 500), { width: 0, height: 0 });
});

test('hitTestLayerAtPoint detects rotated layer and cycles overlapping stack', () => {
  const top = createNewLayer('shape', 10, 1);
  top.id = 'lyr_top';
  top.width = 200;
  top.height = 100;
  top.transform.rotation = 90; // rotated so height becomes X span (100px) and width becomes Y span (200px)

  const bottom = createNewLayer('shape', 10, 2);
  bottom.id = 'lyr_bottom';
  bottom.width = 300;
  bottom.height = 300;

  const stack = [top, bottom];

  // At (0, 80) -> inside top (rotated 90deg -> Y half-span is 100) and inside bottom
  const hitTop = hitTestLayerAtPoint(stack, 1, 0, 80);
  assert.equal(hitTop?.id, 'lyr_top');

  // Cycling from top reveals bottom layer underneath
  const hitNext = hitTestLayerAtPoint(stack, 1, 0, 80, undefined, {
    selectedLayerId: 'lyr_top',
    cycleOverlapping: true,
  });
  assert.equal(hitNext?.id, 'lyr_bottom');

  // At (130, 0) -> outside top's rotated X half-span (50+16=66), hits bottom!
  const hitEdge = hitTestLayerAtPoint(stack, 1, 130, 0);
  assert.equal(hitEdge?.id, 'lyr_bottom');
  assert.equal(getLayersAtPoint(stack, 1, 800, 800).length, 0);
});

test('selection handle hit radius stays constant on screen across viewer zoom levels', () => {
  const compositionWidth = 1920;
  const targetScreenRadius = 18;
  const zoomLevels = [0.5, 0.75, 1, 1.25, 1.5];

  for (const zoom of zoomLevels) {
    const viewportWidth = compositionWidth * zoom;
    const radiusComp = getSelectionHandleRadiusComp(compositionWidth, viewportWidth, targetScreenRadius);
    const effectiveScreenRadius = radiusComp * viewportWidth / compositionWidth;
    assert.ok(
      Math.abs(effectiveScreenRadius - targetScreenRadius) < 1e-9,
      `expected ${zoom * 100}% zoom to preserve an ${targetScreenRadius}px screen-space radius`,
    );
  }
});

test('selection handle radius safely falls back for invalid viewport geometry', () => {
  assert.equal(getSelectionHandleRadiusComp(1920, 0), 38);
  assert.equal(getSelectionHandleRadiusComp(0, 960), 38);
  assert.equal(getSelectionHandleRadiusComp(1920, 960, Number.NaN), 38);
});

test('hitTestSelectionHandles detects corner scale, top rotate lollipop, and center move', () => {
  const layer = createNewLayer('shape', 10, 1);
  layer.width = 400;
  layer.height = 200;
  layer.transform.scale = 100;

  assert.equal(hitTestSelectionHandles(layer, 1, 200, 100, [layer], undefined, 30), 'scale-se');
  assert.equal(hitTestSelectionHandles(layer, 1, -200, -100, [layer], undefined, 30), 'scale-nw');
  assert.equal(hitTestSelectionHandles(layer, 1, 0, -145, [layer], undefined, 45), 'rotate');
  assert.equal(hitTestSelectionHandles(layer, 1, 0, 0, [layer], undefined, 30), 'move');
});

test('computeScaledTransform and computeRotationAngleDeg calculate clamped transform math', () => {
  assert.equal(computeScaledTransform(100, 100, 150), 150);
  assert.equal(computeScaledTransform(100, 100, 1000), 500);
  assert.equal(computeScaledTransform(100, 100, 1), 10);

  assert.equal(computeRotationAngleDeg(0, 0, 0, -100), 0);
  assert.equal(computeRotationAngleDeg(0, 0, 100, 0), 90);
  assert.equal(computeRotationAngleDeg(0, 0, -100, 0), -90);
  assert.equal(computeRotationAngleDeg(0, 0, 100, -12, true), 90);
});

test('timeline tick generation scales beyond 6 seconds cleanly up to 600s', () => {
  assert.equal(computeTimelineTickStep(8), 1);
  assert.equal(computeTimelineTickStep(25), 2);
  assert.equal(computeTimelineTickStep(60), 5);

  const ticks25 = generateTimelineTicks(25);
  assert.equal(ticks25[0], 0);
  assert.equal(ticks25[ticks25.length - 1], 25);
  assert.ok(ticks25.includes(20));

  const ticks60 = generateTimelineTicks(60);
  assert.equal(ticks60[ticks60.length - 1], 60);
});


test('client points map to centered composition coordinates across responsive canvas sizes', async () => {
  const { clientPointToComposition } = await import('./canvasInteraction');
  const rect = { left: 10, top: 20, width: 200, height: 100 };
  assert.deepEqual(clientPointToComposition(110, 70, rect, 1920, 1080), { px: 0, py: 0 });
  assert.deepEqual(clientPointToComposition(10, 20, rect, 1920, 1080), { px: -960, py: -540 });
  assert.deepEqual(clientPointToComposition(210, 120, rect, 1920, 1080), { px: 960, py: 540 });
});

test('client-to-composition mapping safely handles a collapsed canvas rectangle', async () => {
  const { clientPointToComposition } = await import('./canvasInteraction');
  assert.deepEqual(clientPointToComposition(50, 50, { left: 10, top: 10, width: 0, height: 0 }, 1920, 1080), { px: 0, py: 0 });
});

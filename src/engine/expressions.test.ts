import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExpression } from './expressions';

const baseCtx = {
  time: 1.5,
  value: 100,
  duration: 8,
  fps: 30,
  frame: 45,
  index: 0,
};

test('evaluateExpression handles arithmetic precedence and parentheses', () => {
  const res = evaluateExpression('2 + 3 * (4 + 1) ^ 2', baseCtx);
  assert.equal(res.ok, true);
  assert.equal(res.value, 77);
});

test('evaluateExpression injects context vars and trig functions', () => {
  const res = evaluateExpression('value + sin(PI / 2) * 25 + frame * 0', baseCtx);
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.value - 125) < 1e-6);
});

test('evaluateExpression supports clamp, linear, smoothstep, and wiggle', () => {
  const clamped = evaluateExpression('clamp(value * 2, 0, 120)', baseCtx);
  assert.equal(clamped.value, 120);

  const lin = evaluateExpression('linear(t, 0, 3, 10, 50)', baseCtx);
  assert.ok(Math.abs(lin.value - 30) < 1e-6);

  const smooth = evaluateExpression('smoothstep(0, 3, 1.5)', baseCtx);
  assert.ok(Math.abs(smooth.value - 0.5) < 1e-6);

  const w1 = evaluateExpression('wiggle(3, 20)', baseCtx);
  const w2 = evaluateExpression('wiggle(3, 20)', baseCtx);
  assert.equal(w1.ok, true);
  assert.equal(w1.value, w2.value);
  assert.ok(w1.value >= 80 && w1.value <= 120);
});

test('evaluateExpression catches syntax errors cleanly without throwing', () => {
  const bad = evaluateExpression('sin(1 + ', baseCtx);
  assert.equal(bad.ok, false);
  assert.equal(bad.value, baseCtx.value);
  assert.ok(bad.error && bad.error.length > 0);
});

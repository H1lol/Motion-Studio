import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject } from './projectStore';
import { ProjectHistory } from './projectHistory';

test('ProjectHistory supports seed, push, undo, and redo', () => {
  const hist = new ProjectHistory(20);
  const a = createEmptyProject({
    name: 'A',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5,
  });
  hist.seed(a);
  assert.equal(hist.canUndo, false);
  assert.equal(hist.canRedo, false);

  const b = { ...a, name: 'B' };
  hist.push(b);
  assert.equal(hist.canUndo, true);

  const undone = hist.undo();
  assert.ok(undone);
  assert.equal(undone.name, 'A');
  assert.equal(hist.canRedo, true);

  const redone = hist.redo();
  assert.ok(redone);
  assert.equal(redone.name, 'B');
  assert.equal(hist.canRedo, false);
});

test('ProjectHistory ignores duplicate consecutive pushes and respects limit', () => {
  const hist = new ProjectHistory(5);
  const base = createEmptyProject({
    name: 'Base',
    width: 1280,
    height: 720,
    fps: 24,
    duration: 3,
  });
  hist.seed(base);
  hist.push(base);
  assert.equal(hist.undoDepth, 0);

  for (let i = 0; i < 10; i++) {
    hist.push({ ...base, name: `N${i}` });
  }
  // limit 5 total snapshots including seed tip
  assert.ok(hist.undoDepth <= 4);
  const tip = hist.current();
  assert.equal(tip?.name, 'N9');
});

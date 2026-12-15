import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPH_OPERATORS,
  applyRecipeToGraph,
  collectUpstream,
  createOperatorNode,
  recipeChromaKeyChain,
  recipeGlowMerge,
  recipeGradeStack,
  topologicalOrder,
} from './nodeGraph';

test('operator catalog covers core compositor categories', () => {
  const cats = new Set(GRAPH_OPERATORS.map((o) => o.category));
  for (const required of ['Input', 'Output', 'Color', 'Blur', 'Keying', 'Merge', 'Transform', 'Utility']) {
    assert.ok(cats.has(required as never), required);
  }
  assert.ok(GRAPH_OPERATORS.length >= 10);
});

test('createOperatorNode builds a valid grade node', () => {
  const node = createOperatorNode('grade', 10, 20, { contrast: 120 });
  assert.ok(node);
  assert.equal(node.category, 'Color');
  assert.equal(node.params.contrast, 120);
  assert.ok(node.inputs.includes('rgba'));
  assert.ok(node.outputs.includes('rgba'));
});

test('topologicalOrder returns a valid linearization for grade stack', () => {
  const recipe = recipeGradeStack();
  const order = topologicalOrder(recipe.nodes, recipe.edges);
  assert.ok(order);
  assert.equal(order[0], 'node_in');
  assert.equal(order[order.length - 1], 'node_out');
  assert.equal(order.length, recipe.nodes.length);
});

test('topologicalOrder detects cycles', () => {
  const a = createOperatorNode('grade', 0, 0)!;
  const b = createOperatorNode('blur', 100, 0)!;
  const edges = [
    { id: 'e1', fromNodeId: a.id, fromPort: 'rgba', toNodeId: b.id, toPort: 'rgba' },
    { id: 'e2', fromNodeId: b.id, fromPort: 'rgba', toNodeId: a.id, toPort: 'rgba' },
  ];
  assert.equal(topologicalOrder([a, b], edges), null);
});

test('topologicalOrder handles wide graphs with thousands of independent nodes', () => {
  const nodes = Array.from({ length: 10_000 }, (_, index) => {
    const node = createOperatorNode('read')!;
    node.id = `wide_${index}`;
    return node;
  });

  const order = topologicalOrder(nodes, []);
  assert.ok(order);
  assert.equal(order.length, nodes.length);
  assert.equal(order[0], 'wide_0');
  assert.equal(order[order.length - 1], 'wide_9999');
});

test('chroma key and glow recipes are connected and acyclic', () => {
  for (const recipe of [recipeChromaKeyChain(), recipeGlowMerge()]) {
    const order = topologicalOrder(recipe.nodes, recipe.edges);
    assert.ok(order, recipe.id);
    assert.ok(order.includes('node_in'));
    assert.ok(order.includes('node_out'));
    const applied = applyRecipeToGraph(recipe);
    assert.equal(applied.nodes.length, recipe.nodes.length);
    assert.equal(applied.edges.length, recipe.edges.length);
  }
});

test('collectUpstream includes the full grade chain into Write', () => {
  const recipe = recipeGradeStack();
  const up = collectUpstream(recipe.nodes, recipe.edges, 'node_out');
  assert.ok(up.has('node_in'));
  assert.ok(up.has('node_out'));
  assert.equal(up.size, recipe.nodes.length);
});

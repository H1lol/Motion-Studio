import type { GraphEdge, GraphNode, GraphNodeCategory } from './types';

/** Operator metadata for the compositor graph (Nuke / Houdini style). */
export interface GraphOperatorDef {
  id: string;
  title: string;
  category: GraphNodeCategory;
  inputs: string[];
  outputs: string[];
  defaultParams: Record<string, number | string>;
  description: string;
}

export const GRAPH_OPERATORS: GraphOperatorDef[] = [
  {
    id: 'read',
    title: 'Read',
    category: 'Input',
    inputs: [],
    outputs: ['rgba'],
    defaultParams: {},
    description: 'Composition / media input',
  },
  {
    id: 'write',
    title: 'Write',
    category: 'Output',
    inputs: ['rgba'],
    outputs: [],
    defaultParams: {},
    description: 'Final media out',
  },
  {
    id: 'grade',
    title: 'Grade',
    category: 'Color',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: { contrast: 100, saturation: 100, exposure: 0, gain: 1 },
    description: 'Exposure / contrast / saturation',
  },
  {
    id: 'blur',
    title: 'Blur',
    category: 'Blur',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: { radius: 8 },
    description: 'Gaussian-style blur radius',
  },
  {
    id: 'glow',
    title: 'Glow',
    category: 'Glow',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: { radius: 12, amount: 0.5 },
    description: 'Soft glow / bloom contribution',
  },
  {
    id: 'chroma_key',
    title: 'ChromaKey',
    category: 'Keying',
    inputs: ['rgba'],
    outputs: ['rgba', 'mask'],
    defaultParams: { softness: 0.08, tolerance: 0.18, spill: 0.55 },
    description: 'Green/blue screen key with spill control',
  },
  {
    id: 'merge',
    title: 'Merge',
    category: 'Merge',
    inputs: ['bg', 'fg'],
    outputs: ['rgba'],
    defaultParams: { mix: 1 },
    description: 'Over / mix foreground over background',
  },
  {
    id: 'transform',
    title: 'Transform',
    category: 'Transform',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: { scale: 100, rotation: 0 },
    description: 'Scale and rotate the image plane',
  },
  {
    id: 'stylize',
    title: 'Stylize',
    category: 'Stylize',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: { amount: 0.5 },
    description: 'Poster / edge / grain stylize pass',
  },
  {
    id: 'premult',
    title: 'Premult',
    category: 'Utility',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: {},
    description: 'Premultiply alpha',
  },
  {
    id: 'unpremult',
    title: 'Unpremult',
    category: 'Utility',
    inputs: ['rgba'],
    outputs: ['rgba'],
    defaultParams: {},
    description: 'Unpremultiply alpha',
  },
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createOperatorNode(
  opId: string,
  x = 120,
  y = 120,
  paramOverrides: Record<string, number | string> = {},
): GraphNode | null {
  const def = GRAPH_OPERATORS.find((o) => o.id === opId);
  if (!def) return null;
  return {
    id: uid(`node_${opId}`),
    title: def.title,
    category: def.category,
    x,
    y,
    bypassed: false,
    inputs: [...def.inputs],
    outputs: [...def.outputs],
    params: { ...def.defaultParams, ...paramOverrides },
  };
}

/** Kahn-style topological order. Returns null if a cycle is present. */
export function topologicalOrder(nodes: GraphNode[], edges: GraphEdge[]): string[] | null {
  const ids = new Set(nodes.map((n) => n.id));
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of ids) {
    indeg.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    if (!ids.has(e.fromNodeId) || !ids.has(e.toNodeId)) continue;
    adj.get(e.fromNodeId)!.push(e.toNodeId);
    indeg.set(e.toNodeId, (indeg.get(e.toNodeId) ?? 0) + 1);
  }
  const queue = [...ids].filter((id) => (indeg.get(id) ?? 0) === 0);
  const order: string[] = [];
  // An index avoids Array.shift(), which reindexes the remaining queue on
  // every iteration and can make wide graphs needlessly expensive.
  let queueIndex = 0;
  while (queueIndex < queue.length) {
    const cur = queue[queueIndex++];
    order.push(cur);
    for (const nxt of adj.get(cur) ?? []) {
      const nextDeg = (indeg.get(nxt) ?? 1) - 1;
      indeg.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  return order.length === ids.size ? order : null;
}

export function collectUpstream(
  nodes: GraphNode[],
  edges: GraphEdge[],
  startId: string,
): Set<string> {
  const rev = new Map<string, string[]>();
  for (const e of edges) {
    const list = rev.get(e.toNodeId) ?? [];
    list.push(e.fromNodeId);
    rev.set(e.toNodeId, list);
  }
  const seen = new Set<string>();
  const stack = [startId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const prev of rev.get(cur) ?? []) stack.push(prev);
  }
  return seen;
}

export interface GraphRecipe {
  id: string;
  name: string;
  description: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Grade stack: Read → Grade → Blur → Write */
export function recipeGradeStack(): GraphRecipe {
  const read = createOperatorNode('read', 80, 140)!;
  const grade = createOperatorNode('grade', 260, 140, { contrast: 112, saturation: 108 })!;
  const blur = createOperatorNode('blur', 440, 140, { radius: 2 })!;
  const write = createOperatorNode('write', 620, 140)!;
  read.id = 'node_in';
  write.id = 'node_out';
  const edges: GraphEdge[] = [
    { id: uid('ed'), fromNodeId: read.id, fromPort: 'rgba', toNodeId: grade.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: grade.id, fromPort: 'rgba', toNodeId: blur.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: blur.id, fromPort: 'rgba', toNodeId: write.id, toPort: 'rgba' },
  ];
  return {
    id: 'grade_stack',
    name: 'Grade Stack',
    description: 'Input → Grade → mild Blur → Output',
    nodes: [read, grade, blur, write],
    edges,
  };
}

/** Chroma key chain: Read → ChromaKey → Premult → Merge(bg) → Write */
export function recipeChromaKeyChain(): GraphRecipe {
  const read = createOperatorNode('read', 60, 80)!;
  const key = createOperatorNode('chroma_key', 240, 80)!;
  const pre = createOperatorNode('premult', 420, 80)!;
  const bg = createOperatorNode('read', 240, 220)!;
  bg.title = 'BG Read';
  bg.id = uid('node_bg');
  const merge = createOperatorNode('merge', 600, 140)!;
  const write = createOperatorNode('write', 780, 140)!;
  read.id = 'node_in';
  write.id = 'node_out';
  const edges: GraphEdge[] = [
    { id: uid('ed'), fromNodeId: read.id, fromPort: 'rgba', toNodeId: key.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: key.id, fromPort: 'rgba', toNodeId: pre.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: bg.id, fromPort: 'rgba', toNodeId: merge.id, toPort: 'bg' },
    { id: uid('ed'), fromNodeId: pre.id, fromPort: 'rgba', toNodeId: merge.id, toPort: 'fg' },
    { id: uid('ed'), fromNodeId: merge.id, fromPort: 'rgba', toNodeId: write.id, toPort: 'rgba' },
  ];
  return {
    id: 'chroma_key_chain',
    name: 'Chroma Key Chain',
    description: 'Key plate → Premult → Merge over background',
    nodes: [read, key, pre, bg, merge, write],
    edges,
  };
}

/** Glow merge: Read → Blur (fg path) → Merge over original → Write */
export function recipeGlowMerge(): GraphRecipe {
  const read = createOperatorNode('read', 80, 140)!;
  const blur = createOperatorNode('blur', 280, 60, { radius: 16 })!;
  const glow = createOperatorNode('glow', 460, 60, { radius: 20, amount: 0.6 })!;
  const merge = createOperatorNode('merge', 460, 200, { mix: 0.85 })!;
  const write = createOperatorNode('write', 660, 140)!;
  read.id = 'node_in';
  write.id = 'node_out';
  const edges: GraphEdge[] = [
    { id: uid('ed'), fromNodeId: read.id, fromPort: 'rgba', toNodeId: blur.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: blur.id, fromPort: 'rgba', toNodeId: glow.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: read.id, fromPort: 'rgba', toNodeId: merge.id, toPort: 'bg' },
    { id: uid('ed'), fromNodeId: glow.id, fromPort: 'rgba', toNodeId: merge.id, toPort: 'fg' },
    { id: uid('ed'), fromNodeId: merge.id, fromPort: 'rgba', toNodeId: write.id, toPort: 'rgba' },
  ];
  return {
    id: 'glow_merge',
    name: 'Glow Merge',
    description: 'Blur + Glow merged over the original plate',
    nodes: [read, blur, glow, merge, write],
    edges,
  };
}

/** Transform cascade: Read → Transform → Stylize → Write */
export function recipeTransformCascade(): GraphRecipe {
  const read = createOperatorNode('read', 80, 140)!;
  const xform = createOperatorNode('transform', 280, 140, { scale: 105, rotation: 2 })!;
  const style = createOperatorNode('stylize', 480, 140, { amount: 0.35 })!;
  const write = createOperatorNode('write', 680, 140)!;
  read.id = 'node_in';
  write.id = 'node_out';
  const edges: GraphEdge[] = [
    { id: uid('ed'), fromNodeId: read.id, fromPort: 'rgba', toNodeId: xform.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: xform.id, fromPort: 'rgba', toNodeId: style.id, toPort: 'rgba' },
    { id: uid('ed'), fromNodeId: style.id, fromPort: 'rgba', toNodeId: write.id, toPort: 'rgba' },
  ];
  return {
    id: 'transform_cascade',
    name: 'Transform Cascade',
    description: 'Scale/rotate then stylize into Write',
    nodes: [read, xform, style, write],
    edges,
  };
}

export const GRAPH_RECIPES: (() => GraphRecipe)[] = [
  recipeGradeStack,
  recipeChromaKeyChain,
  recipeGlowMerge,
  recipeTransformCascade,
];

/** Apply a recipe onto a project graph, replacing nodes/edges. */
export function applyRecipeToGraph(recipe: GraphRecipe): {
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  return {
    nodes: recipe.nodes.map((n) => ({ ...n, params: { ...n.params } })),
    edges: recipe.edges.map((e) => ({ ...e })),
  };
}

import type {
  ColorGradeSettings,
  GraphNode,
  KeyframeProperty,
  LayerTransform,
  LayerType,
  MotionProject,
} from './types';
import { createNewLayer, upsertLayerKeyframe } from './projectStore';
import { EFFECTS_CATALOG, instantiateEffect } from './effectsCatalog';
import {
  applyRecipeToGraph,
  recipeChromaKeyChain,
  recipeGlowMerge,
  recipeGradeStack,
  recipeTransformCascade,
} from './nodeGraph';

export interface ScriptExecutionResult {
  ok: boolean;
  nextProject: MotionProject;
  logs: string[];
  error?: string;
}

const RECIPE_BUILDERS: Record<string, () => ReturnType<typeof recipeGradeStack>> = {
  grade_stack: recipeGradeStack,
  chroma_key_chain: recipeChromaKeyChain,
  glow_merge: recipeGlowMerge,
  transform_cascade: recipeTransformCascade,
};

export const SAMPLE_SCRIPTS: { id: string; title: string; code: string }[] = [
  {
    id: 'kinetic-pulse',
    title: 'Oscillating Pulse Expression',
    code: `// Adds an animated expression & directional glow to the top layer\nconst layers = ms.listLayers();\nms.log("Layers in comp:", layers.length);\nif (layers[0]) {\n  ms.setExpression(layers[0].id, "scale", "100 + sin(time * 3) * 10");\n  ms.addEffect(layers[0].id, "org.motionstudio.glow");\n  ms.log("Applied pulse expression to", layers[0].name);\n}`,
  },
  {
    id: 'radial-grid',
    title: 'Procedural Ring Array',
    code: `// Generates 4 staggered procedural orbit shapes\nfor (let i = 0; i < 4; i++) {\n  const id = ms.addLayer("shape", { name: "Proc Ring " + (i + 1), shapeKind: "ring", width: 220 + i * 90, height: 220 + i * 90 });\n  ms.setTransform(id, { rotation: i * 18, opacity: 70 - i * 10 });\n  ms.setExpression(id, "rotation", "time * " + (18 + i * 12));\n}\nms.log("Created 4 procedural animated rings");`,
  },
  {
    id: 'cinema-grade',
    title: 'Cinema Teal & Orange Look',
    code: `// Applies filmic contrast, LUT, and subtitle cue\nms.setGrade({ contrast: 114, saturation: 112, lutId: "teal_orange", lutIntensity: 75 });\nms.addCaption(0.5, 3.2, "MOTION STUDIO · PROCEDURAL PIPELINE");\nms.log("Applied Teal & Orange LUT + caption cue");`,
  },
  {
    id: 'light-leak-stack',
    title: 'Light Leak + Grain Stack',
    code: `// Stylize the top layer with a warm leak and film grain\nconst layers = ms.listLayers();\nif (layers[0]) {\n  ms.addEffect(layers[0].id, "org.motionstudio.light_leak");\n  ms.addEffect(layers[0].id, "org.motionstudio.noise");\n  ms.log("Light leak + grain on", layers[0].name);\n} else {\n  const id = ms.addLayer("shape", { name: "Leak Plate", shapeKind: "rounded", width: 960, height: 540, fillColor: "#1a1430" });\n  ms.addEffect(id, "org.motionstudio.light_leak");\n  ms.addEffect(id, "org.motionstudio.noise");\n  ms.log("Created plate with light leak + grain");\n}`,
  },
  {
    id: 'chroma-ready',
    title: 'Chroma Key Ready Plate',
    code: `// Green solid + chroma key effect preconfigured for spill kill\nconst id = ms.addLayer("shape", {\n  name: "Key Plate",\n  shapeKind: "rect",\n  width: 1920,\n  height: 1080,\n  fillColor: "#19c95a",\n});\nms.addEffect(id, "org.motionstudio.chromakey");\nms.log("Chroma key plate ready — adjust Key RGB / Spill in Effects");`,
  },
  {
    id: 'title-cascade',
    title: 'Staggered Title Cascade',
    code: `// Three title lines with staggered opacity expressions\nconst lines = ["MOTION", "STUDIO", "2026"];\nfor (let i = 0; i < lines.length; i++) {\n  const id = ms.addLayer("text", { name: "Line " + (i + 1), text: lines[i], fillColor: "#f4f4ff" });\n  ms.setTransform(id, { y: -48 + i * 56, scale: 110 - i * 8 });\n  ms.setExpression(id, "opacity", "clamp((time - " + (0.2 * i) + ") * 120, 0, 100)");\n  ms.setExpression(id, "y", "(" + (-48 + i * 56) + ") + sin((time - " + (0.15 * i) + ") * 2) * 6");\n}\nms.log("Cascade titles with staggered fade/float");`,
  },
  {
    id: 'neon-type',
    title: 'Neon Type Glow',
    code: `// Bold title with dual glow stack\nconst id = ms.addLayer("text", { name: "Neon", text: "NEON", fillColor: "#7df9ff" });\nms.setTransform(id, { scale: 140 });\nms.addEffect(id, "org.motionstudio.glow");\nms.addEffect(id, "org.motionstudio.unsharp_mask");\nms.setExpression(id, "opacity", "90 + sin(time * 4) * 10");\nms.log("Neon type with glow + unsharp");`,
  },
  {
    id: 'glitch-pass',
    title: 'Glitch + Poster Edge',
    code: `// Stylize plate with poster edge and grain for a broadcast glitch look\nconst id = ms.addLayer("shape", { name: "Glitch Plate", shapeKind: "rect", width: 1280, height: 720, fillColor: "#0b0d12" });\nms.addEffect(id, "org.motionstudio.poster_edge");\nms.addEffect(id, "org.motionstudio.noise");\nms.setExpression(id, "x", "wiggle(6, 8)");\nms.setWorkArea(0, 4);\nms.log("Glitch plate + work area 0-4s");`,
  },
  {
    id: 'node-grade-recipe',
    title: 'Apply Grade Stack Graph',
    code: `// Replace the node graph with a Houdini-style grade stack recipe\nms.applyGraphRecipe("grade_stack");\nms.log("Node graph replaced with grade stack recipe");`,
  },
  {
    id: 'node-glow-recipe',
    title: 'Apply Glow Merge Graph',
    code: `ms.applyGraphRecipe("glow_merge");\nms.log("Node graph replaced with glow merge recipe");`,
  },
];

export function runStudioScript(
  project: MotionProject,
  code: string,
): ScriptExecutionResult {
  const working: MotionProject = structuredClone(project);
  const logs: string[] = [];

  const ms = {
    log: (...args: unknown[]) => {
      logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    },
    getProject: () => ({
      id: working.id,
      name: working.name,
      width: working.width,
      height: working.height,
      fps: working.fps,
      duration: working.duration,
    }),
    listLayers: () =>
      working.layers.map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        startTime: l.startTime,
        duration: l.duration,
      })),
    removeLayer: (layerId: string) => {
      const before = working.layers.length;
      working.layers = working.layers.filter((l) => l.id !== layerId);
      if (working.layers.length === before) throw new Error(`Layer not found: ${layerId}`);
    },
    setLayerTiming: (layerId: string, startTime: number, duration: number) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      l.startTime = Math.max(0, startTime);
      l.duration = Math.max(1 / Math.max(1, working.fps), duration);
    },
    addLayer: (
      type: LayerType = 'shape',
      opts: Partial<{
        name: string;
        text: string;
        fillColor: string;
        strokeColor: string;
        width: number;
        height: number;
        shapeKind: 'rect' | 'circle' | 'rounded' | 'ring' | 'polygon';
      }> = {},
    ): string => {
      const layer = createNewLayer(type, working.duration, working.layers.length + 1);
      if (opts.name) layer.name = opts.name;
      if (opts.text) layer.text = opts.text;
      if (opts.fillColor) layer.fillColor = opts.fillColor;
      if (opts.strokeColor) layer.strokeColor = opts.strokeColor;
      if (opts.width) layer.width = opts.width;
      if (opts.height) layer.height = opts.height;
      if (opts.shapeKind) layer.shapeKind = opts.shapeKind;
      working.layers.unshift(layer);
      return layer.id;
    },
    setTransform: (layerId: string, patch: Partial<LayerTransform>) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      l.transform = { ...l.transform, ...patch };
    },
    setKeyframe: (layerId: string, prop: KeyframeProperty, time: number, value: number) => {
      const idx = working.layers.findIndex((x) => x.id === layerId);
      if (idx < 0) throw new Error(`Layer not found: ${layerId}`);
      working.layers[idx] = upsertLayerKeyframe(working.layers[idx], prop, time, value);
    },
    setExpression: (layerId: string, prop: KeyframeProperty, expr: string) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      l.expressions = { ...(l.expressions ?? {}), [prop]: expr };
    },
    addEffect: (layerId: string, definitionId: string) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      const def = EFFECTS_CATALOG.find((d) => d.id === definitionId);
      if (!def) throw new Error(`Effect not found: ${definitionId}`);
      l.effects.push(instantiateEffect(def));
    },
    listEffects: (layerId: string) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      return l.effects.map((e, index) => ({
        index,
        id: e.id,
        definitionId: e.definitionId,
        name: e.name,
        enabled: e.enabled,
      }));
    },
    setEffectParam: (layerId: string, index: number, key: string, value: number) => {
      const l = working.layers.find((x) => x.id === layerId);
      if (!l) throw new Error(`Layer not found: ${layerId}`);
      const fx = l.effects[index];
      if (!fx) throw new Error(`Effect index out of range: ${index}`);
      fx.params = { ...fx.params, [key]: value };
    },
    setWorkArea: (inPoint: number, outPoint: number) => {
      working.inPoint = Math.max(0, inPoint);
      working.outPoint = Math.max(working.inPoint + 0.1, outPoint);
    },
    applyGraphRecipe: (recipeId: string) => {
      const builder = RECIPE_BUILDERS[recipeId];
      if (!builder) {
        throw new Error(
          `Unknown graph recipe: ${recipeId}. Available: ${Object.keys(RECIPE_BUILDERS).join(', ')}`,
        );
      }
      const graph = applyRecipeToGraph(builder());
      working.nodes = graph.nodes;
      working.edges = graph.edges;
    },
    listGraphRecipes: () => Object.keys(RECIPE_BUILDERS),
    addNode: (category: GraphNode['category'], title?: string): string => {
      const id = `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      working.nodes.push({
        id,
        title: title || `${category} Node`,
        category,
        x: 240 + working.nodes.length * 40,
        y: 120,
        bypassed: false,
        inputs: ['rgba'],
        outputs: ['rgba'],
        params: category === 'Blur' ? { radius: 8 } : { gain: 1 },
      });
      return id;
    },
    setGrade: (patch: Partial<ColorGradeSettings>) => {
      working.colorGrade = { ...working.colorGrade, ...patch };
    },
    addCaption: (startTime: number, endTime: number, text: string) => {
      working.captions = [
        ...(working.captions ?? []),
        {
          id: `cap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          startTime,
          endTime,
          text,
        },
      ];
    },
  };

  try {
    const fn = new Function(
      'ms',
      'window',
      'document',
      'fetch',
      'localStorage',
      `"use strict";\n${code}`,
    );
    fn(ms, undefined, undefined, undefined, undefined);
    working.updatedAt = 'Just now';
    return { ok: true, nextProject: working, logs };
  } catch (err) {
    return {
      ok: false,
      nextProject: project,
      logs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

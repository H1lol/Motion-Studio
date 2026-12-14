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

export interface ScriptExecutionResult {
  ok: boolean;
  nextProject: MotionProject;
  logs: string[];
  error?: string;
}

export const SAMPLE_SCRIPTS: { id: string; title: string; code: string }[] = [
  {
    id: 'kinetic-pulse',
    title: 'Oscillating Pulse Expression',
    code: `// Adds an animated expression & directional glow to the top layer
const layers = ms.listLayers();
ms.log("Layers in comp:", layers.length);
if (layers[0]) {
  ms.setExpression(layers[0].id, "scale", "100 + sin(time * 3) * 10");
  ms.addEffect(layers[0].id, "org.motionstudio.glow");
  ms.log("Applied pulse expression to", layers[0].name);
}`,
  },
  {
    id: 'radial-grid',
    title: 'Procedural Ring Array',
    code: `// Generates 4 staggered procedural orbit shapes
for (let i = 0; i < 4; i++) {
  const id = ms.addLayer("shape", { name: "Proc Ring " + (i + 1), shapeKind: "ring", width: 220 + i * 90, height: 220 + i * 90 });
  ms.setTransform(id, { rotation: i * 18, opacity: 70 - i * 10 });
  ms.setExpression(id, "rotation", "time * " + (18 + i * 12));
}
ms.log("Created 4 procedural animated rings");`,
  },
  {
    id: 'cinema-grade',
    title: 'Cinema Teal & Orange Look',
    code: `// Applies filmic contrast, LUT, and subtitle cue
ms.setGrade({ contrast: 114, saturation: 112, lutId: "teal_orange", lutIntensity: 75 });
ms.addCaption(0.5, 3.2, "MOTION STUDIO · PROCEDURAL PIPELINE");
ms.log("Applied Teal & Orange LUT + caption cue");`,
  },
  {
    id: 'light-leak-stack',
    title: 'Light Leak + Grain Stack',
    code: `// Stylize the top layer with a warm leak and film grain
const layers = ms.listLayers();
if (layers[0]) {
  ms.addEffect(layers[0].id, "org.motionstudio.light_leak");
  ms.addEffect(layers[0].id, "org.motionstudio.noise");
  ms.log("Light leak + grain on", layers[0].name);
} else {
  const id = ms.addLayer("shape", { name: "Leak Plate", shapeKind: "rounded", width: 960, height: 540, fillColor: "#1a1430" });
  ms.addEffect(id, "org.motionstudio.light_leak");
  ms.addEffect(id, "org.motionstudio.noise");
  ms.log("Created plate with light leak + grain");
}`,
  },
  {
    id: 'chroma-ready',
    title: 'Chroma Key Ready Plate',
    code: `// Green solid + chroma key effect preconfigured for spill kill
const id = ms.addLayer("shape", {
  name: "Key Plate",
  shapeKind: "rect",
  width: 1920,
  height: 1080,
  fillColor: "#19c95a",
});
ms.addEffect(id, "org.motionstudio.chromakey");
ms.log("Chroma key plate ready — adjust Key RGB / Spill in Effects");`,
  },
  {
    id: 'title-cascade',
    title: 'Staggered Title Cascade',
    code: `// Three title lines with staggered opacity expressions
const lines = ["MOTION", "STUDIO", "2026"];
for (let i = 0; i < lines.length; i++) {
  const id = ms.addLayer("text", { name: "Line " + (i + 1), text: lines[i], fillColor: "#f4f4ff" });
  ms.setTransform(id, { y: -48 + i * 56, scale: 110 - i * 8 });
  ms.setExpression(id, "opacity", "clamp((time - " + (0.2 * i) + ") * 120, 0, 100)");
  ms.setExpression(id, "y", "(" + (-48 + i * 56) + ") + sin((time - " + (0.15 * i) + ") * 2) * 6");
}
ms.log("Cascade titles with staggered fade/float");`,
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
    // Execute with sandboxed argument scope (shadowing window/document/fetch)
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

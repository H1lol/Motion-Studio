import type { AppliedEffect, EffectDefinition } from './types';

export const EFFECTS_CATALOG: EffectDefinition[] = [
  {
    id: 'org.motionstudio.gaussian_blur',
    name: 'Gaussian Blur',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'radius', label: 'Blur Radius', min: 0, max: 40, step: 0.5, defaultValue: 6, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.box_blur',
    name: 'Box Blur',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'radius', label: 'Radius', min: 0, max: 32, step: 1, defaultValue: 4, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.unsharp_mask',
    name: 'Unsharp Mask',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 4, step: 0.05, defaultValue: 0.8 },
      { key: 'radius', label: 'Radius', min: 0.25, max: 12, step: 0.25, defaultValue: 1.5, unit: 'px' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 0.2, step: 0.005, defaultValue: 0.02 },
    ],
  },
  {
    id: 'org.motionstudio.sharpen',
    name: 'Sharpen',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 3, step: 0.05, defaultValue: 0.6 },
    ],
  },
  {
    id: 'org.motionstudio.brightness_contrast',
    name: 'Brightness & Contrast',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'brightness', label: 'Brightness', min: 20, max: 200, step: 1, defaultValue: 112, unit: '%' },
      { key: 'contrast', label: 'Contrast', min: 20, max: 200, step: 1, defaultValue: 115, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.saturation',
    name: 'Saturation',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'saturation', label: 'Saturation', min: 0, max: 3, step: 0.05, defaultValue: 1.4 },
    ],
  },
  {
    id: 'org.motionstudio.hue_shift',
    name: 'Hue Shift',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'degrees', label: 'Degrees', min: -180, max: 180, step: 1, defaultValue: 0, unit: 'deg' },
    ],
  },
  {
    id: 'org.motionstudio.levels',
    name: 'Levels',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'black', label: 'Black', min: 0, max: 0.5, step: 0.01, defaultValue: 0 },
      { key: 'white', label: 'White', min: 0.5, max: 1, step: 0.01, defaultValue: 1 },
      { key: 'gamma', label: 'Gamma', min: 0.2, max: 3, step: 0.05, defaultValue: 1.2 },
    ],
  },
  {
    id: 'org.motionstudio.white_balance',
    name: 'White Balance',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.05, defaultValue: 0 },
      { key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.05, defaultValue: 0 },
    ],
  },
  {
    id: 'org.motionstudio.grayscale',
    name: 'Grayscale',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.sepia',
    name: 'Sepia',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, defaultValue: 75, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.invert',
    name: 'Invert',
    category: 'Color',
    builtin: true,
    params: [],
  },
  {
    id: 'org.motionstudio.chromakey',
    name: 'Chroma Key',
    category: 'Keying',
    builtin: true,
    params: [
      { key: 'key_r', label: 'Key R', min: 0, max: 1, step: 0.01, defaultValue: 0.1 },
      { key: 'key_g', label: 'Key G', min: 0, max: 1, step: 0.01, defaultValue: 0.8 },
      { key: 'key_b', label: 'Key B', min: 0, max: 1, step: 0.01, defaultValue: 0.1 },
      { key: 'tolerance', label: 'Tolerance', min: 0.01, max: 0.6, step: 0.01, defaultValue: 0.18 },
      { key: 'softness', label: 'Softness', min: 0, max: 0.4, step: 0.01, defaultValue: 0.08 },
      { key: 'spill', label: 'Spill Kill', min: 0, max: 1, step: 0.05, defaultValue: 0.55 },
      { key: 'despill_balance', label: 'Green↔Blue', min: 0, max: 1, step: 0.05, defaultValue: 0 },
    ],
  },
  {
    id: 'org.motionstudio.vignette',
    name: 'Vignette',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'strength', label: 'Strength', min: 0, max: 100, step: 1, defaultValue: 48, unit: '%' },
      { key: 'radius', label: 'Radius', min: 0.2, max: 1.5, step: 0.05, defaultValue: 1 },
    ],
  },
  {
    id: 'org.motionstudio.glow',
    name: 'Glow',
    category: 'Glow',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
      { key: 'radius', label: 'Radius', min: 1, max: 40, step: 1, defaultValue: 8, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.light_leak',
    name: 'Light Leak',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.45 },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 5, defaultValue: 225, unit: 'deg' },
      { key: 'warmth', label: 'Warmth', min: 0, max: 1, step: 0.05, defaultValue: 0.75 },
      { key: 'spread', label: 'Spread', min: 0.15, max: 1.5, step: 0.05, defaultValue: 0.85 },
    ],
  },
  {
    id: 'org.motionstudio.noise',
    name: 'Film Grain',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, defaultValue: 0.15 },
      { key: 'seed', label: 'Seed', min: 1, max: 9999, step: 1, defaultValue: 1 },
    ],
  },
  {
    id: 'org.motionstudio.poster_edge',
    name: 'Poster Edge',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'levels', label: 'Levels', min: 2, max: 16, step: 1, defaultValue: 6 },
      { key: 'edge_amount', label: 'Edge', min: 0, max: 3, step: 0.1, defaultValue: 1.2 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.05, defaultValue: 0.85 },
    ],
  },
  {
    id: 'org.motionstudio.posterize',
    name: 'Posterize',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'levels', label: 'Levels', min: 2, max: 32, step: 1, defaultValue: 8 },
    ],
  },
  {
    id: 'org.motionstudio.pixelate',
    name: 'Pixelate',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'size', label: 'Block Size', min: 1, max: 64, step: 1, defaultValue: 8, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.mirror',
    name: 'Mirror',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'horizontal', label: 'Flip X (0/1)', min: 0, max: 1, step: 1, defaultValue: 1 },
    ],
  },
  {
    id: 'chromatic_aberration',
    name: 'Chromatic Aberration',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amount', label: 'Dispersion', min: 0, max: 3, step: 0.1, defaultValue: 0.8 },
    ],
  },
  {
    id: 'vhs',
    name: 'VHS Tape',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Wear', min: 0, max: 1.5, step: 0.05, defaultValue: 0.65 },
      { key: 'tracking', label: 'Tracking', min: 0, max: 1, step: 0.05, defaultValue: 0.45 },
    ],
  },
  {
    id: 'halftone',
    name: 'Halftone Dots',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'cell', label: 'Cell Size', min: 3, max: 20, step: 1, defaultValue: 6, unit: 'px' },
      { key: 'angle', label: 'Angle', min: 0, max: 90, step: 5, defaultValue: 45, unit: 'deg' },
    ],
  },
  {
    id: 'kaleidoscope',
    name: 'Kaleidoscope',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'segments', label: 'Segments', min: 3, max: 16, step: 1, defaultValue: 6 },
      { key: 'zoom', label: 'Zoom', min: 0.5, max: 2.5, step: 0.1, defaultValue: 1.1 },
    ],
  },
  {
    id: 'community.pack.film_look',
    name: 'Film Look Pack',
    category: 'Stylize',
    builtin: false,
    packName: 'H1lol/ms-effects',
    params: [
      { key: 'warmth', label: 'Warmth', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%' },
      { key: 'contrast', label: 'Print Contrast', min: 80, max: 160, step: 1, defaultValue: 118, unit: '%' },
    ],
  },
];

export function instantiateEffect(definition: EffectDefinition): AppliedEffect {
  const params: Record<string, number> = {};
  for (const p of definition.params) {
    params[p.key] = p.defaultValue;
  }
  return {
    id: `fx_${definition.id.split('.').pop()}_${Math.random().toString(36).slice(2, 7)}`,
    definitionId: definition.id,
    name: definition.name,
    enabled: true,
    params,
  };
}

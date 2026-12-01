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
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.vignette',
    name: 'Vignette',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'strength', label: 'Strength', min: 0, max: 100, step: 1, defaultValue: 48, unit: '%' },
      { key: 'feather', label: 'Feather', min: 10, max: 100, step: 1, defaultValue: 65, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.glow',
    name: 'Directional Glow',
    category: 'Glow',
    builtin: true,
    params: [
      { key: 'intensity', label: 'Intensity', min: 0, max: 30, step: 1, defaultValue: 12, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.mirror',
    name: 'Mirror',
    category: 'Distortion',
    builtin: false,
    packName: 'ms-effects / distort',
    params: [
      { key: 'horizontal', label: 'Flip X (0/1)', min: 0, max: 1, step: 1, defaultValue: 1 },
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
  {
    id: 'org.motionstudio.chromakey',
    name: 'Chroma Key',
    category: 'Keying',
    builtin: true,
    params: [
      { key: 'tolerance', label: 'Tolerance', min: 0, max: 100, step: 1, defaultValue: 32, unit: '%' },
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

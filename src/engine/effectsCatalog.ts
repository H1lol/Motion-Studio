import type { AppliedEffect, EffectDefinition } from './types';
import { createUniqueId } from './uniqueId';

/**
 * Built-in effect catalog. Every entry has a matching pass in
 * `effectPipeline.ts`, so what the inspector lists is what the viewer and the
 * exported frames actually render.
 */
export const EFFECTS_CATALOG: EffectDefinition[] = [
  // ---------------------------------------------------------------- Blur ----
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
    id: 'org.motionstudio.directional_blur',
    name: 'Motion Blur',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, defaultValue: 0, unit: 'deg' },
      { key: 'length', label: 'Length', min: 0, max: 80, step: 1, defaultValue: 12, unit: 'px' },
    ],
  },
  {
    id: 'org.motionstudio.radial_blur',
    name: 'Zoom Blur',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.35 },
    ],
  },
  {
    id: 'org.motionstudio.tilt_shift',
    name: 'Tilt Shift',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'focus', label: 'Focus Band', min: 0.05, max: 1, step: 0.05, defaultValue: 0.35 },
      { key: 'position', label: 'Centre Y', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
      { key: 'amount', label: 'Blur', min: 0, max: 30, step: 1, defaultValue: 8, unit: 'px' },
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

  // --------------------------------------------------------------- Color ----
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
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.color_balance',
    name: 'Color Balance',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'shadows', label: 'Shadows', min: -1, max: 1, step: 0.05, defaultValue: 0 },
      { key: 'midtones', label: 'Midtones', min: -1, max: 1, step: 0.05, defaultValue: 0 },
      { key: 'highlights', label: 'Highlights', min: -1, max: 1, step: 0.05, defaultValue: 0 },
      { key: 'hue', label: 'Hue Bias', min: -180, max: 180, step: 5, defaultValue: 25, unit: 'deg' },
    ],
  },
  {
    id: 'org.motionstudio.duotone',
    name: 'Duotone',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'shadow_hue', label: 'Shadow Hue', min: 0, max: 360, step: 5, defaultValue: 220, unit: 'deg' },
      { key: 'highlight_hue', label: 'Highlight Hue', min: 0, max: 360, step: 5, defaultValue: 35, unit: 'deg' },
      { key: 'intensity', label: 'Intensity', min: 0, max: 100, step: 1, defaultValue: 100, unit: '%' },
    ],
  },
  {
    id: 'org.motionstudio.threshold',
    name: 'Threshold',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'level', label: 'Level', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
      { key: 'softness', label: 'Softness', min: 0, max: 0.5, step: 0.01, defaultValue: 0.05 },
    ],
  },
  {
    id: 'org.motionstudio.bleach_bypass',
    name: 'Bleach Bypass',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.8 },
    ],
  },
  {
    id: 'org.motionstudio.cross_process',
    name: 'Cross Process',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.8 },
    ],
  },

  // -------------------------------------------------------------- Keying ----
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
    id: 'org.motionstudio.luma_key',
    name: 'Luma Key',
    category: 'Keying',
    builtin: true,
    params: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.01, defaultValue: 0.25 },
      { key: 'softness', label: 'Softness', min: 0, max: 0.5, step: 0.01, defaultValue: 0.08 },
      { key: 'invert', label: 'Invert (0/1)', min: 0, max: 1, step: 1, defaultValue: 0 },
    ],
  },

  // ---------------------------------------------------------- Distortion ----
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
    id: 'org.motionstudio.displacement',
    name: 'Displacement Map',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 60, step: 1, defaultValue: 12, unit: 'px' },
      { key: 'scale', label: 'Noise Scale', min: 0.01, max: 0.3, step: 0.005, defaultValue: 0.08 },
      { key: 'speed', label: 'Drift', min: 0, max: 2, step: 0.05, defaultValue: 0.3 },
    ],
  },
  {
    id: 'org.motionstudio.twirl',
    name: 'Twirl',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amount', label: 'Twist', min: -1, max: 1, step: 0.05, defaultValue: 0.6 },
      { key: 'radius', label: 'Radius', min: 0.1, max: 1, step: 0.05, defaultValue: 0.5 },
    ],
  },
  {
    id: 'org.motionstudio.wave',
    name: 'Wave Ripple',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amplitude', label: 'Amplitude', min: 0, max: 60, step: 1, defaultValue: 10, unit: 'px' },
      { key: 'frequency', label: 'Frequency', min: 0.01, max: 0.3, step: 0.005, defaultValue: 0.08 },
      { key: 'speed', label: 'Speed', min: 0, max: 3, step: 0.05, defaultValue: 0.6 },
    ],
  },

  // ------------------------------------------------------------- Stylize ----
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
    id: 'org.motionstudio.sobel_edge',
    name: 'Edge Detect',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'gain', label: 'Gain', min: 0.1, max: 4, step: 0.1, defaultValue: 1.2 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.05, defaultValue: 0.8 },
    ],
  },
  {
    id: 'org.motionstudio.emboss',
    name: 'Emboss',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 2, step: 0.05, defaultValue: 0.8 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.05, defaultValue: 0.9 },
    ],
  },
  {
    id: 'org.motionstudio.pixel_sort',
    name: 'Pixel Sort',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.01, defaultValue: 0.55 },
      { key: 'length', label: 'Run Length', min: 2, max: 200, step: 1, defaultValue: 60, unit: 'px' },
      { key: 'direction', label: 'Vertical (0/1)', min: 0, max: 1, step: 1, defaultValue: 0 },
    ],
  },
  {
    id: 'org.motionstudio.scanlines',
    name: 'Scanlines',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'spacing', label: 'Spacing', min: 2, max: 24, step: 1, defaultValue: 4, unit: 'px' },
      { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.05, defaultValue: 0.35 },
    ],
  },
  {
    id: 'org.motionstudio.glitch',
    name: 'Glitch',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.4 },
      { key: 'block', label: 'Block Height', min: 2, max: 100, step: 1, defaultValue: 18, unit: 'px' },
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

  // ---------------------------------------------------------------- Glow ----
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
    id: 'org.motionstudio.bloom',
    name: 'Bloom',
    category: 'Glow',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.45 },
      { key: 'radius', label: 'Radius', min: 1, max: 40, step: 1, defaultValue: 12, unit: 'px' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.05, defaultValue: 0.65 },
    ],
  },

  // -------------------------------------------------------------- Blur -----
  {
    id: 'org.motionstudio.spin_blur',
    name: 'Spin Blur',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'amount', label: 'Rotation', min: 0, max: 180, step: 1, defaultValue: 20, unit: 'deg' },
    ],
  },
  {
    id: 'org.motionstudio.diffusion',
    name: 'Diffusion / Pro Mist',
    category: 'Blur',
    builtin: true,
    params: [
      { key: 'softness', label: 'Softness', min: 0, max: 40, step: 1, defaultValue: 10, unit: 'px' },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    ],
  },

  // ------------------------------------------------------------- Color -----
  {
    id: 'org.motionstudio.vibrance',
    name: 'Vibrance',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.45 },
    ],
  },
  {
    id: 'org.motionstudio.exposure',
    name: 'Exposure',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'stops', label: 'Stops', min: -3, max: 3, step: 0.05, defaultValue: 0.35 },
    ],
  },
  {
    id: 'org.motionstudio.cinematic_teal_orange',
    name: 'Teal & Orange Grade',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.7 },
    ],
  },
  {
    id: 'org.motionstudio.faded_matte',
    name: 'Faded Matte',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    ],
  },
  {
    id: 'org.motionstudio.solarize',
    name: 'Solarize',
    category: 'Color',
    builtin: true,
    params: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.01, defaultValue: 0.55 },
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 1 },
    ],
  },

  // -------------------------------------------------------- Distortion -----
  {
    id: 'org.motionstudio.spherize',
    name: 'Spherize',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amount', label: 'Bulge / Pinch', min: -0.9, max: 0.9, step: 0.05, defaultValue: 0.5 },
      { key: 'radius', label: 'Radius', min: 0.1, max: 1, step: 0.05, defaultValue: 0.85 },
    ],
  },
  {
    id: 'org.motionstudio.lens_distortion',
    name: 'Lens Distortion',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'amount', label: 'Barrel / Pincushion', min: -0.5, max: 0.5, step: 0.01, defaultValue: 0.18 },
      { key: 'zoom', label: 'Zoom', min: 0.6, max: 1.6, step: 0.05, defaultValue: 1 },
    ],
  },
  {
    id: 'org.motionstudio.mirror_repeat',
    name: 'Mirror Repeat',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'mode', label: 'Mode (X/Y/Quad/Tile)', min: 0, max: 3, step: 1, defaultValue: 0 },
    ],
  },
  {
    id: 'org.motionstudio.polar',
    name: 'Polar Coordinates',
    category: 'Distortion',
    builtin: true,
    params: [
      { key: 'mode', label: 'Mode (Polar/Rect)', min: 0, max: 1, step: 1, defaultValue: 0 },
      { key: 'zoom', label: 'Zoom', min: 0.3, max: 2, step: 0.05, defaultValue: 1 },
    ],
  },

  // ----------------------------------------------------------- Stylize -----
  {
    id: 'org.motionstudio.comic',
    name: 'Comic / Toon',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'levels', label: 'Color Levels', min: 2, max: 8, step: 1, defaultValue: 4 },
      { key: 'edge', label: 'Ink Lines', min: 0, max: 3, step: 0.1, defaultValue: 1.2 },
    ],
  },
  {
    id: 'org.motionstudio.pencil_sketch',
    name: 'Pencil Sketch',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.85 },
      { key: 'detail', label: 'Detail', min: 0.2, max: 3, step: 0.1, defaultValue: 1.4 },
    ],
  },
  {
    id: 'org.motionstudio.dither',
    name: 'Dither',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'scale', label: 'Dot Size', min: 1, max: 8, step: 1, defaultValue: 1, unit: 'px' },
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 1 },
    ],
  },
  {
    id: 'org.motionstudio.neon_edge',
    name: 'Neon Edge',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'gain', label: 'Gain', min: 0.1, max: 4, step: 0.1, defaultValue: 1.4 },
      { key: 'hue', label: 'Hue', min: 0, max: 360, step: 5, defaultValue: 190, unit: 'deg' },
    ],
  },
  {
    id: 'org.motionstudio.crt',
    name: 'CRT Monitor',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Curvature', min: 0, max: 1, step: 0.05, defaultValue: 0.8 },
      { key: 'scanlines', label: 'Scanlines', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    ],
  },
  {
    id: 'org.motionstudio.hologram',
    name: 'Hologram',
    category: 'Stylize',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.8 },
      { key: 'speed', label: 'Scan Speed', min: 0, max: 3, step: 0.05, defaultValue: 1 },
    ],
  },

  // ---------------------------------------------------------- Lighting -----
  {
    id: 'org.motionstudio.lens_flare',
    name: 'Lens Flare',
    category: 'Lighting',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.05, defaultValue: 0.75 },
    ],
  },
  {
    id: 'org.motionstudio.god_rays',
    name: 'God Rays',
    category: 'Lighting',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.55 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.05, defaultValue: 0.7 },
      { key: 'length', label: 'Ray Length', min: 0.1, max: 1, step: 0.05, defaultValue: 0.7 },
    ],
  },
  {
    id: 'org.motionstudio.halation',
    name: 'Halation',
    category: 'Lighting',
    builtin: true,
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
      { key: 'radius', label: 'Radius', min: 2, max: 40, step: 1, defaultValue: 14, unit: 'px' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.05, defaultValue: 0.55 },
    ],
  },

  // ------------------------------------------------------------- Packs ------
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
    id: createUniqueId(`fx_${definition.id.split('.').pop() ?? 'effect'}`),
    definitionId: definition.id,
    name: definition.name,
    enabled: true,
    params,
  };
}

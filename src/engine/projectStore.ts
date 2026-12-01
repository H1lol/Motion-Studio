import type {
  ColorGradeSettings,
  Keyframe,
  KeyframeProperty,
  LayerType,
  MotionProject,
  StudioLayer,
  StudioSettings,
} from './types';

export const DEFAULT_COLOR_GRADE: ColorGradeSettings = {
  exposure: 0,
  contrast: 100,
  saturation: 100,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
};

export const DEFAULT_SETTINGS: StudioSettings = {
  theme: 'motion-dark',
  accentColor: '#a78bfa',
  defaultSnap: true,
  showSafeAreas: false,
  autosaveEnabled: true,
  installedPackIds: ['org.motionstudio.gaussian_blur', 'org.motionstudio.grayscale', 'org.motionstudio.vignette'],
};

export function createStarterProjects(): MotionProject[] {
  return [
    {
      id: 'proj_kinetic_reel',
      name: 'Kinetic Title Opener',
      width: 1920,
      height: 1080,
      fps: 30,
      duration: 8,
      backgroundColor: '#0c0c12',
      colorSpace: 'Rec.709',
      bitDepth: '10-bit',
      audioSampleRate: 48000,
      audioChannels: 'Stereo',
      updatedAt: 'Today, 03:45',
      masterGainDb: -1.5,
      colorGrade: { ...DEFAULT_COLOR_GRADE, contrast: 106, saturation: 108 },
      markers: [
        { id: 'mk_1', time: 1.5, label: 'Title Reveal', color: '#a78bfa' },
        { id: 'mk_2', time: 4.5, label: 'Accent Pulse', color: '#38bdf8' },
      ],
      layers: [
        {
          id: 'lyr_headline',
          name: 'Main Title',
          type: 'text',
          startTime: 0,
          duration: 8,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: true,
          is3D: true,
          blendMode: 'normal',
          colorTag: '#a78bfa',
          text: 'MOTION STUDIO',
          fontSize: 88,
          fontWeight: 700,
          fillColor: '#f5f4ff',
          transform: {
            x: 0,
            y: -24,
            z: 40,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 100,
          },
          keyframes: {
            y: [
              { id: 'kf_1', time: 0, value: 48, interpolation: 'easeOut' },
              { id: 'kf_2', time: 1.4, value: -24, interpolation: 'bezier' },
              { id: 'kf_3', time: 6.5, value: -24, interpolation: 'easeIn' },
              { id: 'kf_4', time: 7.8, value: -72, interpolation: 'linear' },
            ],
            opacity: [
              { id: 'kf_5', time: 0, value: 0, interpolation: 'easeOut' },
              { id: 'kf_6', time: 0.9, value: 100, interpolation: 'linear' },
              { id: 'kf_7', time: 7.0, value: 100, interpolation: 'easeIn' },
              { id: 'kf_8', time: 8.0, value: 15, interpolation: 'linear' },
            ],
          },
          effects: [
            {
              id: 'fx_glow_1',
              definitionId: 'org.motionstudio.glow',
              name: 'Directional Glow',
              enabled: true,
              params: { intensity: 8 },
            },
          ],
          masks: [],
        },
        {
          id: 'lyr_subhead',
          name: 'Subtitle Spec',
          type: 'text',
          startTime: 0.5,
          duration: 7.2,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: false,
          blendMode: 'normal',
          colorTag: '#38bdf8',
          text: 'KEYFRAME · NODE COMPOSITOR · 3D STAGE',
          fontSize: 26,
          fontWeight: 500,
          fillColor: '#b5a0ff',
          transform: {
            x: 0,
            y: 54,
            z: 0,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 90,
          },
          keyframes: {
            opacity: [
              { id: 'kf_s1', time: 0.5, value: 0, interpolation: 'easeOut' },
              { id: 'kf_s2', time: 1.6, value: 92, interpolation: 'linear' },
            ],
          },
          effects: [],
          masks: [],
        },
        {
          id: 'lyr_frame_ring',
          name: 'Orbit Frame Ring',
          type: 'shape',
          shapeKind: 'ring',
          width: 460,
          height: 460,
          fillColor: 'transparent',
          strokeColor: '#8b5cf6',
          strokeWidth: 4,
          startTime: 0,
          duration: 8,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: true,
          blendMode: 'screen',
          colorTag: '#c084fc',
          transform: {
            x: 0,
            y: 0,
            z: -80,
            scale: 100,
            rotation: 0,
            rotationX: 18,
            rotationY: -12,
            anchorX: 0,
            anchorY: 0,
            opacity: 55,
          },
          keyframes: {
            rotation: [
              { id: 'kf_r1', time: 0, value: -18, interpolation: 'bezier' },
              { id: 'kf_r2', time: 4, value: 12, interpolation: 'bezier' },
              { id: 'kf_r3', time: 8, value: 36, interpolation: 'linear' },
            ],
            scale: [
              { id: 'kf_sc1', time: 0, value: 84, interpolation: 'easeOut' },
              { id: 'kf_sc2', time: 2.2, value: 105, interpolation: 'bezier' },
              { id: 'kf_sc3', time: 8, value: 112, interpolation: 'linear' },
            ],
          },
          effects: [],
          masks: [],
        },
        {
          id: 'lyr_bg_plate',
          name: 'Backdrop Accent Plate',
          type: 'shape',
          shapeKind: 'rounded',
          width: 940,
          height: 320,
          cornerRadius: 28,
          fillColor: '#1b1636',
          strokeColor: '#3f3478',
          strokeWidth: 2,
          startTime: 0,
          duration: 8,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: false,
          blendMode: 'normal',
          colorTag: '#6366f1',
          transform: {
            x: 0,
            y: 0,
            z: -160,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 75,
          },
          keyframes: {},
          effects: [
            {
              id: 'fx_vig_bg',
              definitionId: 'org.motionstudio.vignette',
              name: 'Vignette',
              enabled: true,
              params: { strength: 40, feather: 70 },
            },
          ],
          masks: [],
        },
        {
          id: 'lyr_bed_audio',
          name: 'Synth Pulse Stem.wav',
          type: 'audio',
          startTime: 0,
          duration: 8,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: false,
          blendMode: 'normal',
          colorTag: '#10b981',
          audioGainDb: -3,
          audioPan: 0,
          transform: {
            x: 0,
            y: 0,
            z: 0,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 100,
          },
          keyframes: {},
          effects: [],
          masks: [],
        },
      ],
      media: [],
      nodes: [
        {
          id: 'node_in',
          title: 'Comp Input',
          category: 'Input',
          x: 60,
          y: 120,
          bypassed: false,
          inputs: [],
          outputs: ['rgba'],
          params: { source: 'Active Timeline' },
        },
        {
          id: 'node_grade',
          title: 'Color Grade',
          category: 'Color',
          x: 310,
          y: 70,
          bypassed: false,
          inputs: ['rgba'],
          outputs: ['rgba'],
          params: { contrast: 106, saturation: 108 },
        },
        {
          id: 'node_glow',
          title: 'Soft Glow',
          category: 'Blur',
          x: 310,
          y: 220,
          bypassed: false,
          inputs: ['rgba'],
          outputs: ['rgba'],
          params: { radius: 8 },
        },
        {
          id: 'node_merge',
          title: 'Merge Over',
          category: 'Merge',
          x: 570,
          y: 130,
          bypassed: false,
          inputs: ['bg', 'fg'],
          outputs: ['rgba'],
          params: { blend: 'Screen' },
        },
        {
          id: 'node_out',
          title: 'Media Out',
          category: 'Output',
          x: 820,
          y: 130,
          bypassed: false,
          inputs: ['rgba'],
          outputs: [],
          params: { format: 'RGBA 10-bit' },
        },
      ],
      edges: [
        { id: 'ed_1', fromNodeId: 'node_in', fromPort: 'rgba', toNodeId: 'node_grade', toPort: 'rgba' },
        { id: 'ed_2', fromNodeId: 'node_in', fromPort: 'rgba', toNodeId: 'node_glow', toPort: 'rgba' },
        { id: 'ed_3', fromNodeId: 'node_grade', fromPort: 'rgba', toNodeId: 'node_merge', toPort: 'bg' },
        { id: 'ed_4', fromNodeId: 'node_glow', fromPort: 'rgba', toNodeId: 'node_merge', toPort: 'fg' },
        { id: 'ed_5', fromNodeId: 'node_merge', fromPort: 'rgba', toNodeId: 'node_out', toPort: 'rgba' },
      ],
    },
    {
      id: 'proj_vertical_social',
      name: 'Vertical Product Cut',
      width: 1080,
      height: 1920,
      fps: 60,
      duration: 6,
      backgroundColor: '#101218',
      colorSpace: 'sRGB',
      bitDepth: '8-bit',
      audioSampleRate: 48000,
      audioChannels: 'Stereo',
      updatedAt: 'Yesterday, 21:14',
      masterGainDb: 0,
      colorGrade: { ...DEFAULT_COLOR_GRADE },
      markers: [{ id: 'mk_v1', time: 2.0, label: 'Beat Drop', color: '#f59e0b' }],
      layers: [
        {
          id: 'lyr_v_title',
          name: 'Headline Banner',
          type: 'text',
          startTime: 0,
          duration: 6,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: false,
          blendMode: 'normal',
          colorTag: '#a78bfa',
          text: 'FRAME BY FRAME',
          fontSize: 64,
          fontWeight: 700,
          fillColor: '#ffffff',
          transform: {
            x: 0,
            y: -120,
            z: 0,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 100,
          },
          keyframes: {
            scale: [
              { id: 'kf_vs1', time: 0, value: 82, interpolation: 'easeOut' },
              { id: 'kf_vs2', time: 1.2, value: 100, interpolation: 'linear' },
            ],
          },
          effects: [],
          masks: [],
        },
        {
          id: 'lyr_v_shape',
          name: 'Accent Pill Shape',
          type: 'shape',
          shapeKind: 'rounded',
          width: 440,
          height: 120,
          cornerRadius: 24,
          fillColor: '#4c1d95',
          strokeColor: '#a78bfa',
          strokeWidth: 3,
          startTime: 0.4,
          duration: 5.6,
          visible: true,
          locked: false,
          solo: false,
          muted: false,
          expanded: false,
          is3D: false,
          blendMode: 'normal',
          colorTag: '#38bdf8',
          transform: {
            x: 0,
            y: 90,
            z: 0,
            scale: 100,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            anchorX: 0,
            anchorY: 0,
            opacity: 90,
          },
          keyframes: {},
          effects: [],
          masks: [],
        },
      ],
      media: [],
      nodes: [
        {
          id: 'node_vin',
          title: 'Comp Input',
          category: 'Input',
          x: 80,
          y: 140,
          bypassed: false,
          inputs: [],
          outputs: ['rgba'],
          params: {},
        },
        {
          id: 'node_vout',
          title: 'Media Out',
          category: 'Output',
          x: 420,
          y: 140,
          bypassed: false,
          inputs: ['rgba'],
          outputs: [],
          params: {},
        },
      ],
      edges: [
        { id: 'ed_v1', fromNodeId: 'node_vin', fromPort: 'rgba', toNodeId: 'node_vout', toPort: 'rgba' },
      ],
    },
  ];
}

export function createEmptyProject(opts: {
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  backgroundColor?: string;
  colorSpace?: MotionProject['colorSpace'];
  bitDepth?: MotionProject['bitDepth'];
  audioSampleRate?: MotionProject['audioSampleRate'];
  audioChannels?: MotionProject['audioChannels'];
}): MotionProject {
  return {
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: opts.name.trim() || 'Untitled Composition',
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
    duration: opts.duration,
    backgroundColor: opts.backgroundColor || '#0c0c12',
    colorSpace: opts.colorSpace || 'Rec.709',
    bitDepth: opts.bitDepth || '8-bit',
    audioSampleRate: opts.audioSampleRate || 48000,
    audioChannels: opts.audioChannels || 'Stereo',
    updatedAt: 'Just now',
    masterGainDb: 0,
    colorGrade: { ...DEFAULT_COLOR_GRADE },
    markers: [],
    layers: [],
    media: [],
    nodes: [
      {
        id: 'node_in',
        title: 'Comp Input',
        category: 'Input',
        x: 90,
        y: 140,
        bypassed: false,
        inputs: [],
        outputs: ['rgba'],
        params: {},
      },
      {
        id: 'node_out',
        title: 'Media Out',
        category: 'Output',
        x: 460,
        y: 140,
        bypassed: false,
        inputs: ['rgba'],
        outputs: [],
        params: {},
      },
    ],
    edges: [
      { id: 'ed_init', fromNodeId: 'node_in', fromPort: 'rgba', toNodeId: 'node_out', toPort: 'rgba' },
    ],
  };
}

export function createNewLayer(
  type: LayerType,
  projectDuration: number,
  indexOffset = 1,
  mediaAsset?: { id: string; name: string; width?: number; height?: number; duration?: number },
): StudioLayer {
  const id = `lyr_${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const colorMap: Record<LayerType, string> = {
    text: '#a78bfa',
    shape: '#38bdf8',
    image: '#f472b6',
    video: '#fb923c',
    adjustment: '#facc15',
    audio: '#10b981',
    camera: '#f87171',
    light: '#fde047',
    '3d': '#818cf8',
  };

  const base: StudioLayer = {
    id,
    name:
      mediaAsset?.name ??
      `${type.charAt(0).toUpperCase() + type.slice(1)} Layer ${indexOffset}`,
    type,
    startTime: 0,
    duration: Math.min(projectDuration, mediaAsset?.duration ?? projectDuration),
    visible: true,
    locked: false,
    solo: false,
    muted: false,
    expanded: false,
    is3D: type === '3d' || type === 'camera' || type === 'light',
    blendMode: 'normal',
    colorTag: colorMap[type],
    transform: {
      x: 0,
      y: 0,
      z: 0,
      scale: 100,
      rotation: 0,
      rotationX: 0,
      rotationY: 0,
      anchorX: 0,
      anchorY: 0,
      opacity: 100,
    },
    keyframes: {},
    effects: [],
    masks: [],
  };

  if (type === 'text') {
    base.text = 'New Title Layer';
    base.fontSize = 68;
    base.fontWeight = 700;
    base.fillColor = '#f4f4ff';
  } else if (type === 'shape') {
    base.shapeKind = 'rounded';
    base.width = 320;
    base.height = 180;
    base.cornerRadius = 24;
    base.fillColor = '#6d28d9';
    base.strokeColor = '#c4b5fd';
    base.strokeWidth = 3;
  } else if (type === '3d') {
    base.shapeKind = 'rect';
    base.width = 260;
    base.height = 260;
    base.fillColor = '#312e81';
    base.strokeColor = '#818cf8';
    base.strokeWidth = 4;
    base.transform.rotationX = 20;
    base.transform.rotationY = -25;
  } else if (type === 'image' || type === 'video') {
    base.mediaId = mediaAsset?.id;
    base.width = mediaAsset?.width || 480;
    base.height = mediaAsset?.height || 270;
  } else if (type === 'audio') {
    base.audioGainDb = 0;
    base.audioPan = 0;
  }

  return base;
}

export function upsertLayerKeyframe(
  layer: StudioLayer,
  property: KeyframeProperty,
  time: number,
  value: number,
  interpolation: Keyframe['interpolation'] = 'bezier',
): StudioLayer {
  const existing = layer.keyframes[property] ? [...layer.keyframes[property]!] : [];
  const roundedTime = Math.round(time * 1000) / 1000;
  const idx = existing.findIndex((k) => Math.abs(k.time - roundedTime) < 0.04);

  if (idx >= 0) {
    existing[idx] = { ...existing[idx], value, interpolation };
  } else {
    existing.push({
      id: `kf_${property}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      time: roundedTime,
      value,
      interpolation,
    });
  }

  existing.sort((a, b) => a.time - b.time);

  return {
    ...layer,
    keyframes: {
      ...layer.keyframes,
      [property]: existing,
    },
  };
}

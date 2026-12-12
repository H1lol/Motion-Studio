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
  accentColor: '#8b7cf6',
  defaultSnap: true,
  showSafeAreas: false,
  autosaveEnabled: true,
  installedPackIds: ['org.motionstudio.gaussian_blur', 'org.motionstudio.grayscale', 'org.motionstudio.vignette'],
};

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
  // Muted NLE label colors: distinguishable at 24px row height, never candy-bright.
  const colorMap: Record<LayerType, string> = {
    text: '#6f6cc4',
    shape: '#2f7d90',
    image: '#9c5a78',
    video: '#a2653a',
    adjustment: '#5c58a0',
    audio: '#2f7d5a',
    camera: '#8a6a2f',
    light: '#8a7a37',
    null: '#8a3f45',
    '3d': '#5566a8',
  };
  const labelMap: Partial<Record<LayerType, string>> = {
    null: 'Null Object',
    camera: 'Camera',
    light: 'Light',
  };

  const base: StudioLayer = {
    id,
    name:
      mediaAsset?.name ??
      (labelMap[type] ? `${labelMap[type]} ${indexOffset}` : `${type.charAt(0).toUpperCase() + type.slice(1)} Layer ${indexOffset}`),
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
    // Audio layers need the media link too, or they never play or draw a wave.
    base.mediaId = mediaAsset?.id;
    base.audioGainDb = 0;
    base.audioPan = 0;
    base.audioFadeIn = 0;
    base.audioFadeOut = 0;
  }

  return base;
}

/**
 * Older saves linked audio and video layers to media only by name. Reconnect
 * those layers so playback and waveforms work after the format fix.
 */
export function repairProjectMediaLinks(project: MotionProject): MotionProject {
  if (!Array.isArray(project.media) || project.media.length === 0) return project;
  let changed = false;
  const layers = project.layers.map((layer) => {
    if (!['audio', 'video', 'image'].includes(layer.type) || layer.mediaId) return layer;
    const match =
      project.media.find((m) => m.name === layer.name) ??
      (project.media.length === 1 ? project.media[0] : undefined);
    if (!match) return layer;
    changed = true;
    return { ...layer, mediaId: match.id };
  });
  return changed ? { ...project, layers } : project;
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

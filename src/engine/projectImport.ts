import type {
  AppliedEffect,
  ColorGradeSettings,
  GraphEdge,
  GraphNode,
  LayerMask,
  LayerType,
  MediaAsset,
  MotionProject,
  StudioLayer,
  TimelineMarker,
} from './types';
import { createEmptyProject, createNewLayer } from './projectStore';

type RecordValue = Record<string, unknown>;

export type ImportedProjectValidation =
  | { ok: true; project: MotionProject }
  | { ok: false; message: string };

const LAYER_TYPES: readonly LayerType[] = [
  'text', 'shape', 'image', 'video', 'adjustment', 'audio', 'camera', 'light', 'null', '3d',
];
const TRANSFORM_KEYS = [
  'x', 'y', 'z', 'scale', 'rotation', 'rotationX', 'rotationY', 'anchorX', 'anchorY', 'opacity',
] as const;
const KEYFRAME_PROPERTIES = ['x', 'y', 'scale', 'rotation', 'opacity', 'z'] as const;
const INTERPOLATIONS = ['linear', 'easeIn', 'easeOut', 'bezier', 'hold'] as const;
const NODE_CATEGORIES = ['Input', 'Color', 'Blur', 'Keying', 'Stylize', 'Glow', 'Merge', 'Transform', 'Utility', 'Output'] as const;
const COLOR_SPACES = ['Rec.709', 'sRGB', 'ACEScg', 'Display P3'] as const;
const BIT_DEPTHS = ['8-bit', '10-bit', '16-bit float'] as const;
const AUDIO_SAMPLE_RATES = [44100, 48000, 96000] as const;
const AUDIO_CHANNELS = ['Stereo', 'Mono', '5.1 Surround'] as const;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function validateKeyframes(value: unknown): value is StudioLayer['keyframes'] {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([property, frames]) => {
    if (!(KEYFRAME_PROPERTIES as readonly string[]).includes(property) || !Array.isArray(frames)) return false;
    return frames.every((frame) =>
      isRecord(frame) &&
      isNonEmptyString(frame.id) &&
      isFiniteNumber(frame.time) &&
      frame.time >= 0 &&
      isFiniteNumber(frame.value) &&
      typeof frame.interpolation === 'string' &&
      (INTERPOLATIONS as readonly string[]).includes(frame.interpolation),
    );
  });
}

function validateMedia(value: unknown): value is MediaAsset[] {
  if (!Array.isArray(value) || value.length > 1000) return false;
  return value.every((asset) =>
    isRecord(asset) &&
    isNonEmptyString(asset.id) &&
    isNonEmptyString(asset.name) &&
    ['image', 'video', 'audio'].includes(String(asset.kind)) &&
    typeof asset.dataUrl === 'string' &&
    asset.dataUrl.length > 0 &&
    isFiniteNumber(asset.sizeBytes) &&
    asset.sizeBytes >= 0 &&
    typeof asset.addedAt === 'string',
  );
}

function validateEffects(value: unknown): value is AppliedEffect[] {
  if (!Array.isArray(value) || value.length > 500) return false;
  return value.every((effect) =>
    isRecord(effect) &&
    isNonEmptyString(effect.id) &&
    isNonEmptyString(effect.definitionId) &&
    isNonEmptyString(effect.name) &&
    typeof effect.enabled === 'boolean' &&
    isRecord(effect.params) &&
    Object.values(effect.params).every(isFiniteNumber),
  );
}

function validateMasks(value: unknown): value is LayerMask[] {
  if (!Array.isArray(value) || value.length > 500) return false;
  return value.every((mask) =>
    isRecord(mask) &&
    isNonEmptyString(mask.id) &&
    isNonEmptyString(mask.name) &&
    ['rect', 'ellipse', 'bezier'].includes(String(mask.shape)) &&
    isFiniteNumber(mask.feather) &&
    mask.feather >= 0 &&
    typeof mask.inverted === 'boolean' &&
    typeof mask.enabled === 'boolean' &&
    isFiniteNumber(mask.widthPct) &&
    isFiniteNumber(mask.heightPct) &&
    (mask.points === undefined ||
      (Array.isArray(mask.points) &&
        mask.points.length <= 10000 &&
        mask.points.every((point) =>
          isRecord(point) && isFiniteNumber(point.x) && isFiniteNumber(point.y),
        ))),
  );
}

function validateMarkers(value: unknown): value is TimelineMarker[] {
  if (!Array.isArray(value) || value.length > 10000) return false;
  return value.every((marker) =>
    isRecord(marker) &&
    isNonEmptyString(marker.id) &&
    isFiniteNumber(marker.time) &&
    marker.time >= 0 &&
    typeof marker.label === 'string' &&
    typeof marker.color === 'string',
  );
}

function validateNodes(value: unknown): value is GraphNode[] {
  if (!Array.isArray(value) || value.length > 2000) return false;
  return value.every((node) =>
    isRecord(node) &&
    isNonEmptyString(node.id) &&
    isNonEmptyString(node.title) &&
    typeof node.category === 'string' &&
    (NODE_CATEGORIES as readonly string[]).includes(node.category) &&
    isFiniteNumber(node.x) &&
    isFiniteNumber(node.y) &&
    typeof node.bypassed === 'boolean' &&
    isStringArray(node.inputs) &&
    isStringArray(node.outputs) &&
    isRecord(node.params) &&
    Object.values(node.params).every((param) => typeof param === 'string' || isFiniteNumber(param)),
  );
}

function validateEdges(value: unknown): value is GraphEdge[] {
  if (!Array.isArray(value) || value.length > 4000) return false;
  return value.every((edge) =>
    isRecord(edge) &&
    isNonEmptyString(edge.id) &&
    isNonEmptyString(edge.fromNodeId) &&
    isNonEmptyString(edge.fromPort) &&
    isNonEmptyString(edge.toNodeId) &&
    isNonEmptyString(edge.toPort),
  );
}

function validateColorGrade(value: unknown, fallback: ColorGradeSettings): ColorGradeSettings | null {
  if (value === undefined) return fallback;
  if (!isRecord(value)) return null;

  const scalarKeys = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'] as const;
  for (const key of scalarKeys) {
    if (value[key] !== undefined && !isFiniteNumber(value[key])) return null;
  }
  const tuple = (candidate: unknown, fallbackValue: [number, number, number]) => {
    if (candidate === undefined) return fallbackValue;
    if (!Array.isArray(candidate) || candidate.length !== 3 || !candidate.every(isFiniteNumber)) return null;
    return candidate as [number, number, number];
  };
  const lift = tuple(value.lift, fallback.lift);
  const gamma = tuple(value.gamma, fallback.gamma);
  const gain = tuple(value.gain, fallback.gain);
  if (!lift || !gamma || !gain) return null;

  return { ...fallback, ...value, lift, gamma, gain } as ColorGradeSettings;
}

function hasUniqueIds(groups: readonly (readonly { id: string }[])[]): boolean {
  const seen = new Set<string>();
  for (const group of groups) {
    for (const item of group) {
      if (!isNonEmptyString(item.id) || seen.has(item.id)) return false;
      seen.add(item.id);
    }
  }
  return true;
}

function validateCaptions(value: unknown): value is NonNullable<MotionProject['captions']> {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > 10000) return false;
  return value.every((cue) =>
    isRecord(cue) &&
    isNonEmptyString(cue.id) &&
    isFiniteNumber(cue.startTime) &&
    isFiniteNumber(cue.endTime) &&
    cue.startTime >= 0 &&
    cue.endTime > cue.startTime &&
    typeof cue.text === 'string',
  );
}

export function validateImportedProject(value: unknown): ImportedProjectValidation {
  if (!isRecord(value)) return { ok: false, message: 'The file does not contain a project object.' };
  if (!isNonEmptyString(value.name) || value.name.trim().length > 120) {
    return { ok: false, message: 'The project name is missing or too long.' };
  }
  if (!isFiniteNumber(value.width) || value.width < 1 || value.width > 32768 ||
      !isFiniteNumber(value.height) || value.height < 1 || value.height > 32768) {
    return { ok: false, message: 'The composition dimensions are invalid.' };
  }
  if (!isFiniteNumber(value.fps) || value.fps < 1 || value.fps > 240) {
    return { ok: false, message: 'The frame rate must be between 1 and 240 fps.' };
  }
  if (!isFiniteNumber(value.duration) || value.duration <= 0 || value.duration > 86400) {
    return { ok: false, message: 'The composition duration is invalid.' };
  }
  if (!Array.isArray(value.layers) || value.layers.length > 1000) {
    return { ok: false, message: 'The project layer list is missing or exceeds the 1,000-layer limit.' };
  }

  const name = value.name.trim();
  const width = value.width;
  const height = value.height;
  const fps = value.fps;
  const duration = value.duration;
  const defaults = createEmptyProject({ name, width, height, fps, duration });

  const layers: StudioLayer[] = [];
  for (const [index, candidate] of value.layers.entries()) {
    if (!isRecord(candidate) ||
        !isNonEmptyString(candidate.id) ||
        !isNonEmptyString(candidate.name) ||
        typeof candidate.type !== 'string' ||
        !(LAYER_TYPES as readonly string[]).includes(candidate.type) ||
        !isFiniteNumber(candidate.startTime) ||
        candidate.startTime < 0 ||
        !isFiniteNumber(candidate.duration) ||
        candidate.duration <= 0) {
      return { ok: false, message: `Layer ${index + 1} has invalid identity or timing data.` };
    }

    const type = candidate.type as LayerType;
    const base = createNewLayer(type, duration, index + 1);
    if (candidate.transform !== undefined && !isRecord(candidate.transform)) {
      return { ok: false, message: `Layer “${candidate.name}” has invalid transform data.` };
    }
    const suppliedTransform = isRecord(candidate.transform) ? candidate.transform : {};
    const transform = { ...base.transform };
    for (const key of TRANSFORM_KEYS) {
      const supplied = suppliedTransform[key];
      if (supplied !== undefined) {
        if (!isFiniteNumber(supplied)) {
          return { ok: false, message: `Layer “${candidate.name}” has an invalid ${key} transform value.` };
        }
        transform[key] = supplied;
      }
    }

    const keyframes = candidate.keyframes === undefined ? base.keyframes : candidate.keyframes;
    if (!validateKeyframes(keyframes)) {
      return { ok: false, message: `Layer “${candidate.name}” has malformed keyframes.` };
    }
    const effectsValue = candidate.effects === undefined ? [] : candidate.effects;
    const masksValue = candidate.masks === undefined ? [] : candidate.masks;
    if (!validateEffects(effectsValue) || !validateMasks(masksValue)) {
      return { ok: false, message: `Layer “${candidate.name}” has malformed effects or masks.` };
    }
    for (const key of ['visible', 'locked', 'solo', 'muted', 'is3D'] as const) {
      if (candidate[key] !== undefined && typeof candidate[key] !== 'boolean') {
        return { ok: false, message: `Layer “${candidate.name}” has invalid state flags.` };
      }
    }

    layers.push({
      ...base,
      ...candidate,
      id: candidate.id,
      name: candidate.name.trim(),
      type,
      startTime: candidate.startTime,
      duration: candidate.duration,
      transform,
      keyframes,
      effects: effectsValue,
      masks: masksValue,
    } as StudioLayer);
  }

  const media = value.media === undefined ? [] : value.media;
  const markers = value.markers === undefined ? [] : value.markers;
  const nodes = value.nodes === undefined ? defaults.nodes : value.nodes;
  const edges = value.edges === undefined ? (value.nodes === undefined ? defaults.edges : []) : value.edges;
  if (!validateMedia(media)) return { ok: false, message: 'The media list contains unsupported or incomplete assets.' };
  if (!validateMarkers(markers)) return { ok: false, message: 'The marker list contains invalid entries.' };
  if (!validateNodes(nodes)) return { ok: false, message: 'The node graph contains invalid nodes.' };
  if (!validateEdges(edges)) return { ok: false, message: 'The node graph contains invalid connections.' };
  if (!validateCaptions(value.captions)) return { ok: false, message: 'The caption list contains invalid entries.' };

  const keyframeIds = layers.flatMap((layer) => Object.values(layer.keyframes).flat().map((frame) => ({ id: frame.id })));
  const effectIds = layers.flatMap((layer) => layer.effects.map((effect) => ({ id: effect.id })));
  const maskIds = layers.flatMap((layer) => layer.masks.map((mask) => ({ id: mask.id })));
  const layerIds = layers.map(({ id }) => ({ id }));
  const mediaIds = media.map(({ id }) => ({ id }));
  const markerIds = markers.map(({ id }) => ({ id }));
  const nodeIds = nodes.map(({ id }) => ({ id }));
  const edgeIds = edges.map(({ id }) => ({ id }));
  const captionIds = (value.captions ?? []).map((cue) => ({ id: cue.id }));
  if (!hasUniqueIds([layerIds, mediaIds, markerIds, nodeIds, edgeIds, effectIds, maskIds, keyframeIds, captionIds])) {
    return { ok: false, message: 'The project contains duplicate object IDs. Export a fresh project copy and try importing again.' };
  }

  const nodeIdSet = new Set(nodes.map((node) => node.id));
  if (edges.some((edge) => !nodeIdSet.has(edge.fromNodeId) || !nodeIdSet.has(edge.toNodeId))) {
    return { ok: false, message: 'The node graph contains a connection to a missing node.' };
  }
  const mediaIdSet = new Set(media.map((asset) => asset.id));
  if (layers.some((layer) => layer.mediaId && !mediaIdSet.has(layer.mediaId))) {
    return { ok: false, message: 'A layer refers to media that is missing from the project.' };
  }
  const layerIdSet = new Set(layers.map((layer) => layer.id));
  if (layers.some((layer) => layer.parentId && !layerIdSet.has(layer.parentId))) {
    return { ok: false, message: 'A layer refers to a parent layer that is missing from the project.' };
  }

  const colorGrade = validateColorGrade(value.colorGrade, defaults.colorGrade);
  if (!colorGrade) return { ok: false, message: 'The color grade settings are malformed.' };

  const colorSpace: MotionProject['colorSpace'] | null =
    value.colorSpace === undefined ? defaults.colorSpace :
      (COLOR_SPACES as readonly unknown[]).includes(value.colorSpace) ? value.colorSpace as MotionProject['colorSpace'] : null;
  const bitDepth: MotionProject['bitDepth'] | null =
    value.bitDepth === undefined ? defaults.bitDepth :
      (BIT_DEPTHS as readonly unknown[]).includes(value.bitDepth) ? value.bitDepth as MotionProject['bitDepth'] : null;
  const audioSampleRate: MotionProject['audioSampleRate'] | null =
    value.audioSampleRate === undefined ? defaults.audioSampleRate :
      (AUDIO_SAMPLE_RATES as readonly unknown[]).includes(value.audioSampleRate) ? value.audioSampleRate as MotionProject['audioSampleRate'] : null;
  const audioChannels: MotionProject['audioChannels'] | null =
    value.audioChannels === undefined ? defaults.audioChannels :
      (AUDIO_CHANNELS as readonly unknown[]).includes(value.audioChannels) ? value.audioChannels as MotionProject['audioChannels'] : null;

  if (!colorSpace || !bitDepth || !audioSampleRate || !audioChannels) {
    return { ok: false, message: 'The project uses unsupported color or audio settings.' };
  }
  if (value.backgroundColor !== undefined && typeof value.backgroundColor !== 'string') {
    return { ok: false, message: 'The composition background color is invalid.' };
  }
  if (value.masterGainDb !== undefined && !isFiniteNumber(value.masterGainDb)) {
    return { ok: false, message: 'The master audio gain is invalid.' };
  }

  const project: MotionProject = {
    ...defaults,
    ...value,
    name,
    width,
    height,
    fps,
    duration,
    backgroundColor: typeof value.backgroundColor === 'string' ? value.backgroundColor : defaults.backgroundColor,
    colorSpace,
    bitDepth,
    audioSampleRate,
    audioChannels,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : 'Imported',
    masterGainDb: isFiniteNumber(value.masterGainDb) ? value.masterGainDb : defaults.masterGainDb,
    layers,
    media,
    markers,
    nodes,
    edges,
    colorGrade,
  };
  return { ok: true, project };
}

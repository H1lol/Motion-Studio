export type WorkspaceId =
  | 'Edit'
  | 'Animation'
  | 'Compositing'
  | 'Nodes'
  | '3D'
  | 'Color'
  | 'Audio'
  | 'Script'
  | 'Export';

export type StudioTheme = 'motion-dark' | 'dark' | 'light' | 'high-contrast';

export type HotkeyPreset = 'default' | 'after-effects' | 'nuke' | 'blender';

export type ViewerChannel = 'rgba' | 'r' | 'g' | 'b' | 'a' | 'luma';

export type ViewportShadingMode = 'wireframe' | 'solid' | 'material' | 'rendered';

export type LayerType =
  | 'text'
  | 'shape'
  | 'image'
  | 'video'
  | 'adjustment'
  | 'audio'
  | 'camera'
  | 'light'
  | 'null'
  | '3d';

export type InterpolationType = 'linear' | 'easeIn' | 'easeOut' | 'bezier' | 'hold';

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'z';

export interface Keyframe {
  id: string;
  time: number; // seconds
  value: number;
  interpolation: InterpolationType;
  handleIn?: { dt: number; dv: number };
  handleOut?: { dt: number; dv: number };
}

export type KeyframeTrackMap = Partial<Record<KeyframeProperty, Keyframe[]>>;

export type ExpressionMap = Partial<Record<KeyframeProperty, string>>;

export interface LayerTransform {
  x: number; // relative to comp center in px
  y: number;
  z: number;
  scale: number; // percentage (100 = 1.0x)
  rotation: number; // degrees
  rotationX: number;
  rotationY: number;
  anchorX: number;
  anchorY: number;
  opacity: number; // 0..100
}

export interface EffectParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
}

export interface EffectDefinition {
  id: string;
  name: string;
  category:
    | 'Blur'
    | 'Color'
    | 'Stylize'
    | 'Distortion'
    | 'Keying'
    | 'Glow'
    | 'Lighting'
    | 'Utility';
  builtin: boolean;
  packName?: string;
  params: EffectParamDef[];
}

export interface AppliedEffect {
  id: string;
  definitionId: string;
  name: string;
  enabled: boolean;
  params: Record<string, number>;
}

export interface RotoPoint {
  x: number; // normalized -1..1 relative to layer center or comp
  y: number;
}

export interface LayerMask {
  id: string;
  name: string;
  shape: 'rect' | 'ellipse' | 'bezier';
  feather: number;
  inverted: boolean;
  enabled: boolean;
  widthPct: number;
  heightPct: number;
  points?: RotoPoint[];
}

export type ModelAssetFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx';

export interface Layer3DProps {
  geometryKind: 'plane' | 'studio-rig' | 'torus-knot' | 'terrain' | 'particles' | 'imported-mesh';
  modelAssetId?: string;
  modelFileName?: string;
  modelFormat?: ModelAssetFormat;
  roughness: number; // 0..1
  metalness: number; // 0..1
  wireframe: boolean;
  emissiveColor?: string;
  particleCount?: number;
}

export interface AudioEqSettings {
  lowDb: number; // -12..12
  midDb: number;
  highDb: number;
}

export interface StudioLayer {
  id: string;
  name: string;
  type: LayerType;
  startTime: number;
  duration: number;
  visible: boolean;
  locked: boolean;
  solo: boolean;
  muted: boolean;
  /** Layer row shows its audio/keyframe detail. Saved projects may set it. */
  expanded?: boolean;
  is3D: boolean;
  blendMode: 'normal' | 'screen' | 'multiply' | 'overlay' | 'add';
  colorTag: string;
  parentId?: string | null;
  speed?: number; // time remap multiplier, default 1
  motionBlur?: boolean;
  transitionIn?: 'none' | 'fade' | 'wipe' | 'slide';
  transitionDuration?: number;
  transform: LayerTransform;
  keyframes: KeyframeTrackMap;
  expressions?: ExpressionMap;
  effects: AppliedEffect[];
  masks: LayerMask[];
  // Content properties
  text?: string;
  fontSize?: number;
  fontWeight?: number;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  shadowBlur?: number;
  shadowColor?: string;
  shadowOffsetY?: number;
  shapeKind?: 'rect' | 'circle' | 'rounded' | 'ring' | 'polygon';
  trimStartPct?: number; // 0..100
  trimEndPct?: number; // 0..100
  width?: number;
  height?: number;
  cornerRadius?: number;
  mediaId?: string;
  audioGainDb?: number;
  audioPan?: number; // -100..100
  audioFadeIn?: number; // seconds, 0 = no fade
  audioFadeOut?: number;
  audioEq?: AudioEqSettings;
  threeD?: Layer3DProps;
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
  width?: number;
  height?: number;
  duration?: number;
  dataUrl: string;
  sizeBytes: number;
  addedAt: string;
  proxyEnabled?: boolean;
}

/** Node categories aligned with Nuke/Houdini-style graph operators. */
export type GraphNodeCategory =
  | 'Input'
  | 'Color'
  | 'Blur'
  | 'Keying'
  | 'Stylize'
  | 'Glow'
  | 'Merge'
  | 'Transform'
  | 'Utility'
  | 'Output';

export interface GraphNode {
  id: string;
  title: string;
  category: GraphNodeCategory;
  x: number;
  y: number;
  bypassed: boolean;
  inputs: string[];
  outputs: string[];
  params: Record<string, number | string>;
}

export interface GraphEdge {
  id: string;
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
}

export interface ColorGradeSettings {
  exposure: number; // -2 .. +2
  contrast: number; // 50 .. 150 (%)
  saturation: number; // 0 .. 200 (%)
  temperature: number; // -50 .. +50
  tint: number; // -50 .. +50
  highlights: number; // -50 .. +50
  shadows: number; // -50 .. +50
  lift: [number, number, number]; // -0.25 .. 0.25
  gamma: [number, number, number]; // 0.5 .. 1.5
  gain: [number, number, number]; // 0.5 .. 1.5
  lutId?: string; // 'none' | 'teal_orange' | 'warm_film' | 'cool_noir' | 'bleach_bypass' | 'fade_matte' | 'vivid_punch'
  lutIntensity?: number; // 0..100
}

export interface CaptionCue {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
}

export interface ProjectSnapshot {
  id: string;
  label: string;
  createdAt: string;
  projectJson: string;
}

export interface RenderJob {
  id: string;
  projectId: string;
  projectName: string;
  preset: 'Social' | 'YouTube' | 'Broadcast' | 'Master' | 'Custom';
  width: number;
  height: number;
  fps: number;
  codec: 'H.264' | 'H.265' | 'ProRes 422' | 'PNG Sequence' | 'WebM VP9';
  bitrateMbps: number;
  status: 'queued' | 'rendering' | 'completed' | 'paused' | 'canceled' | 'failed';
  progress: number; // 0..100
  createdAt: string;
  outputName: string;
  downloadUrl?: string;
  sizeBytes?: number;
  errorMessage?: string;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface MotionProject {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  backgroundColor: string;
  colorSpace: 'Rec.709' | 'sRGB' | 'ACEScg' | 'Display P3';
  bitDepth: '8-bit' | '10-bit' | '16-bit float';
  audioSampleRate: 44100 | 48000 | 96000;
  audioChannels: 'Stereo' | 'Mono' | '5.1 Surround';
  updatedAt: string;
  layers: StudioLayer[];
  media: MediaAsset[];
  markers: TimelineMarker[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  colorGrade: ColorGradeSettings;
  masterGainDb: number;
  /** Optional work area: playback loops between these two times. */
  inPoint?: number;
  outPoint?: number;
  captions?: CaptionCue[];
  cameraFov?: number;
}

export interface StudioSettings {
  theme: StudioTheme;
  accentColor: string;
  defaultSnap: boolean;
  showSafeAreas: boolean;
  autosaveEnabled: boolean;
  installedPackIds: string[];
  hotkeyPreset?: HotkeyPreset;
}

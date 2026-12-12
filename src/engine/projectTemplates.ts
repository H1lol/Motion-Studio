import type { InterpolationType, MotionProject, StudioLayer } from './types';
import { createEmptyProject, createNewLayer, upsertLayerKeyframe } from './projectStore';

/**
 * Starter compositions offered on the home screen. These are built only when
 * the user picks one, so a fresh install still opens on an empty workspace.
 */
export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'title_reveal',
    name: 'Title Reveal',
    description: 'Animated title with an accent line, 6 s',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 6,
  },
  {
    id: 'lower_third',
    name: 'Lower Third',
    description: 'Name and role sliding in over footage, 6 s',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 6,
  },
  {
    id: 'end_card',
    name: 'End Card',
    description: 'Closing card with a ring and handle, 5 s',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5,
  },
  {
    id: 'vertical_story',
    name: 'Vertical Story',
    description: '9:16 hook and call to action, 10 s',
    width: 1080,
    height: 1920,
    fps: 60,
    duration: 10,
  },
];

const uid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function key(
  layer: StudioLayer,
  prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity',
  time: number,
  value: number,
  interpolation: InterpolationType = 'bezier',
): StudioLayer {
  return upsertLayerKeyframe(layer, prop, time, value, interpolation);
}

interface TextOptions {
  x?: number;
  y?: number;
  start?: number;
  duration?: number;
  fill?: string;
  weight?: number;
}

function textLayer(
  projectDuration: number,
  index: number,
  name: string,
  text: string,
  fontSize: number,
  opts: TextOptions = {},
): StudioLayer {
  const layer = createNewLayer('text', projectDuration, index);
  layer.name = name;
  layer.text = text;
  layer.fontSize = fontSize;
  layer.fontWeight = opts.weight ?? 700;
  layer.fillColor = opts.fill ?? '#f4f4ff';
  layer.transform = { ...layer.transform, x: opts.x ?? 0, y: opts.y ?? 0 };
  layer.startTime = opts.start ?? 0;
  layer.duration = opts.duration ?? projectDuration;
  return layer;
}

interface ShapeOptions {
  x?: number;
  y?: number;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  kind?: StudioLayer['shapeKind'];
  start?: number;
  duration?: number;
}

function shapeLayer(
  projectDuration: number,
  index: number,
  name: string,
  opts: ShapeOptions,
): StudioLayer {
  const layer = createNewLayer('shape', projectDuration, index);
  layer.name = name;
  layer.shapeKind = opts.kind ?? 'rect';
  layer.width = opts.width;
  layer.height = opts.height;
  layer.cornerRadius = opts.radius ?? 0;
  layer.fillColor = opts.fill ?? '#8b7cf6';
  layer.strokeColor = opts.stroke ?? '#8b7cf6';
  layer.strokeWidth = opts.strokeWidth ?? 0;
  layer.transform = { ...layer.transform, x: opts.x ?? 0, y: opts.y ?? 0 };
  layer.startTime = opts.start ?? 0;
  layer.duration = opts.duration ?? projectDuration;
  return layer;
}

function buildTitleReveal(): MotionProject {
  const project = createEmptyProject({
    name: 'Title Reveal',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 6,
    backgroundColor: '#0b0b12',
  });

  let title = textLayer(project.duration, 1, 'Main Title', 'MOTION STUDIO', 88);
  title = key(title, 'opacity', 0.2, 0, 'easeOut');
  title = key(title, 'opacity', 0.9, 100);
  title = key(title, 'y', 0.2, 40, 'easeOut');
  title = key(title, 'y', 0.9, 0);
  title = key(title, 'scale', 0.2, 94, 'easeOut');
  title = key(title, 'scale', 1.0, 100);

  let accent = shapeLayer(project.duration, 1, 'Accent Line', {
    width: 420,
    height: 8,
    radius: 4,
    y: 88,
    fill: '#8b7cf6',
  });
  accent = key(accent, 'scale', 0.55, 0, 'easeOut');
  accent = key(accent, 'scale', 1.25, 100);

  project.layers = [accent, title];
  project.markers = [
    { id: uid('mk'), time: 0.2, label: 'Title in', color: '#8b7cf6' },
    { id: uid('mk'), time: 1.25, label: 'Line in', color: '#22d3ee' },
  ];
  return project;
}

function buildLowerThird(): MotionProject {
  const project = createEmptyProject({
    name: 'Lower Third',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 6,
    backgroundColor: '#0a0f14',
  });

  let panel = shapeLayer(project.duration, 1, 'Panel', {
    width: 660,
    height: 108,
    radius: 6,
    x: -120,
    y: 150,
    fill: '#151522',
    stroke: '#2f7d90',
    strokeWidth: 2,
    start: 0.2,
    duration: 5.4,
  });
  panel = key(panel, 'x', 0.2, -620, 'easeOut');
  panel = key(panel, 'x', 0.85, -120);

  let name = textLayer(project.duration, 2, 'Speaker Name', 'Jordan Reyes', 38, {
    x: -120,
    y: 128,
    start: 0.2,
    duration: 5.4,
  });
  name = key(name, 'x', 0.2, -620, 'easeOut');
  name = key(name, 'x', 0.85, -120);
  name = key(name, 'opacity', 0.2, 0);
  name = key(name, 'opacity', 0.6, 100);

  let role = textLayer(project.duration, 3, 'Speaker Role', 'Creative Director', 20, {
    x: -120,
    y: 172,
    fill: '#a9a9c4',
    weight: 500,
    start: 0.35,
    duration: 5.25,
  });
  role = key(role, 'x', 0.35, -620, 'easeOut');
  role = key(role, 'x', 1.0, -120);
  role = key(role, 'opacity', 0.45, 0);
  role = key(role, 'opacity', 1.0, 100);

  project.layers = [role, name, panel];
  project.markers = [
    { id: uid('mk'), time: 0.85, label: 'Name in', color: '#2f7d90' },
    { id: uid('mk'), time: 1.0, label: 'Role in', color: '#22d3ee' },
  ];
  return project;
}

function buildEndCard(): MotionProject {
  const project = createEmptyProject({
    name: 'End Card',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5,
    backgroundColor: '#08080d',
  });

  let ring = shapeLayer(project.duration, 1, 'Ring', {
    width: 260,
    height: 260,
    kind: 'ring',
    fill: '#0d0d18',
    stroke: '#8b7cf6',
    strokeWidth: 6,
    y: -60,
  });
  ring = key(ring, 'scale', 0.2, 0, 'easeOut');
  ring = key(ring, 'scale', 1.2, 100);
  ring = key(ring, 'rotation', 0.2, -45, 'easeOut');
  ring = key(ring, 'rotation', 1.4, 0);

  let thanks = textLayer(project.duration, 2, 'Closing Title', 'Thanks for watching', 60, {
    y: 40,
  });
  thanks = key(thanks, 'opacity', 0.5, 0, 'easeOut');
  thanks = key(thanks, 'opacity', 1.3, 100);
  thanks = key(thanks, 'y', 0.5, 64, 'easeOut');
  thanks = key(thanks, 'y', 1.3, 40);

  let handle = textLayer(project.duration, 3, 'Handle', '@motionstudio', 24, {
    y: 112,
    fill: '#a9a9c4',
    weight: 500,
  });
  handle = key(handle, 'opacity', 0.9, 0);
  handle = key(handle, 'opacity', 1.6, 100);

  project.layers = [handle, thanks, ring];
  project.markers = [
    { id: uid('mk'), time: 1.3, label: 'Title settled', color: '#8b7cf6' },
    { id: uid('mk'), time: 1.6, label: 'Handle in', color: '#22d3ee' },
  ];
  return project;
}

function buildVerticalStory(): MotionProject {
  const project = createEmptyProject({
    name: 'Vertical Story',
    width: 1080,
    height: 1920,
    fps: 60,
    duration: 10,
    backgroundColor: '#0b0713',
  });

  const backdrop = shapeLayer(project.duration, 1, 'Backdrop', {
    width: 1080,
    height: 1920,
    fill: '#171126',
  });

  let headline = textLayer(project.duration, 2, 'Hook', 'YOUR STORY', 104, { y: -420 });
  headline = key(headline, 'opacity', 0.1, 0);
  headline = key(headline, 'opacity', 0.8, 100);
  headline = key(headline, 'y', 0.1, -460, 'easeOut');
  headline = key(headline, 'y', 0.9, -420);
  headline = key(headline, 'scale', 0.1, 92, 'easeOut');
  headline = key(headline, 'scale', 0.9, 100);

  let caption = textLayer(project.duration, 3, 'Call To Action', 'Swipe up for more', 30, {
    y: 760,
    fill: '#bdbdd8',
    weight: 500,
  });
  caption = key(caption, 'opacity', 0.9, 0);
  caption = key(caption, 'opacity', 1.5, 100);
  caption = key(caption, 'y', 0.9, 790, 'easeOut');
  caption = key(caption, 'y', 1.5, 760);

  project.layers = [caption, headline, backdrop];
  project.markers = [
    { id: uid('mk'), time: 0.9, label: 'Headline in', color: '#8b7cf6' },
    { id: uid('mk'), time: 1.5, label: 'CTA in', color: '#22d3ee' },
  ];
  return project;
}

const BUILDERS: Record<string, () => MotionProject> = {
  title_reveal: buildTitleReveal,
  lower_third: buildLowerThird,
  end_card: buildEndCard,
  vertical_story: buildVerticalStory,
};

/** Build a fresh copy of a starter composition, or null for an unknown id. */
export function createTemplateProject(templateId: string): MotionProject | null {
  const factory = BUILDERS[templateId];
  if (!factory) return null;
  // Give every copy a unique project id even when two are made in one millisecond.
  const project = factory();
  return {
    ...project,
    id: `proj_tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    updatedAt: 'Just now',
  };
}

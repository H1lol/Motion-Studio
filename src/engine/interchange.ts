import type { CaptionCue, MotionProject, TimelineMarker } from './types';
import { evaluateLayerTransform } from './interpolator';
import { createUniqueId } from './uniqueId';

function parseTimestampToSeconds(ts: string): number {
  const clean = ts.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

function formatSrtTime(sec: number, separator = ','): string {
  const s = Math.max(0, sec);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}${separator}${pad3(ms % 1000)}`;
}

export function parseSubtitles(text: string): CaptionCue[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/^WEBVTT.*\n+/i, '').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: CaptionCue[] = [];
  blocks.forEach((block, idx) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;
    const arrowLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowLineIdx < 0) return;
    const [startRaw, endRaw] = lines[arrowLineIdx].split('-->');
    const startTime = parseTimestampToSeconds(startRaw);
    const endTime = parseTimestampToSeconds((endRaw || '').trim().split(' ')[0]);
    const captionText = lines.slice(arrowLineIdx + 1).join(' ').trim();
    if (captionText && endTime > startTime) {
      cues.push({
        id: createUniqueId('caption_import'),
        startTime,
        endTime,
        text: captionText,
      });
    }
  });
  return cues;
}

export function exportCaptionsToSrt(cues: CaptionCue[]): string {
  return cues
    .slice()
    .sort((a, b) => a.startTime - b.startTime)
    .map((cue, idx) => {
      return `${idx + 1}\n${formatSrtTime(cue.startTime, ',')} --> ${formatSrtTime(cue.endTime, ',')}\n${cue.text}`;
    })
    .join('\n\n');
}

export function exportCaptionsToVtt(cues: CaptionCue[]): string {
  const body = cues
    .slice()
    .sort((a, b) => a.startTime - b.startTime)
    .map((cue) => `${formatSrtTime(cue.startTime, '.')} --> ${formatSrtTime(cue.endTime, '.')}\n${cue.text}`)
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

/** CSV: time_sec,label,color — for spreadsheet / other NLEs. */
export function exportMarkersToCsv(markers: TimelineMarker[]): string {
  const rows = ['time_sec,label,color'];
  for (const m of markers.slice().sort((a, b) => a.time - b.time)) {
    const label = JSON.stringify(m.label ?? '');
    const color = JSON.stringify(m.color ?? '#8b7cf6');
    rows.push(`${m.time.toFixed(3)},${label},${color}`);
  }
  return rows.join('\n');
}

/** Minimal FCPXML-ish marker list for handoff (not a full project). */
export function exportMarkersToFcpxml(project: MotionProject): string {
  const fps = Math.max(1, Math.round(project.fps));
  const frameDuration = `100/${fps * 100}s`;
  const markerXml = project.markers
    .slice()
    .sort((a, b) => a.time - b.time)
    .map((m) => {
      const startFrames = Math.round(m.time * fps);
      const start = `${startFrames}/${fps}s`;
      const value = (m.label || 'Marker').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      return `        <marker start="${start}" duration="${frameDuration}" value="${value}"/>`;
    })
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.9">',
    '  <resources/>',
    '  <library>',
    `    <event name="${project.name.replace(/&/g, '&amp;')}">`,
    `      <project name="${project.name.replace(/&/g, '&amp;')}">`,
    `        <sequence format="r${project.width}x${project.height}" tcStart="0s" tcFormat="NDF">`,
    markerXml || '        <!-- no markers -->',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n');
}

function hexToLottieRgba(hex: string | undefined): [number, number, number, number] {
  const clean = (hex || '#a78bfa').replace('#', '');
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [
      Number.isFinite(r) ? Number(r.toFixed(3)) : 0.65,
      Number.isFinite(g) ? Number(g.toFixed(3)) : 0.55,
      Number.isFinite(b) ? Number(b.toFixed(3)) : 0.98,
      1,
    ];
  }
  return [0.65, 0.55, 0.98, 1];
}

export function exportProjectToLottie(project: MotionProject): string {
  const fps = Math.max(1, Math.round(project.fps));
  const op = Math.max(1, Math.round(project.duration * fps));

  const lottieLayers = project.layers
    .filter((l) => l.visible && (l.type === 'shape' || l.type === 'text' || l.type === '3d'))
    .map((layer, idx) => {
      const t0 = evaluateLayerTransform(layer, layer.startTime);
      const tMid = evaluateLayerTransform(layer, layer.startTime + layer.duration * 0.5);
      const tEnd = evaluateLayerTransform(layer, layer.startTime + layer.duration);
      const ip = Math.round(layer.startTime * fps);
      const outF = Math.round((layer.startTime + layer.duration) * fps);

      const cx = project.width / 2;
      const cy = project.height / 2;
      const hasAnim =
        (layer.keyframes.x?.length ?? 0) > 1 ||
        (layer.keyframes.y?.length ?? 0) > 1 ||
        (layer.keyframes.opacity?.length ?? 0) > 1;

      const baseLayer = {
        ddd: layer.is3D ? 1 : 0,
        ind: idx + 1,
        ty: layer.type === 'text' ? 5 : 4,
        nm: layer.name,
        sr: 1,
        ks: {
          o: hasAnim
            ? {
                a: 1,
                k: [
                  { t: ip, s: [t0.opacity], e: [tMid.opacity] },
                  { t: Math.round((ip + outF) / 2), s: [tMid.opacity], e: [tEnd.opacity] },
                  { t: outF, s: [tEnd.opacity] },
                ],
              }
            : { a: 0, k: t0.opacity },
          r: { a: 0, k: t0.rotation },
          p: hasAnim
            ? {
                a: 1,
                k: [
                  { t: ip, s: [cx + t0.x, cy + t0.y, 0], e: [cx + tMid.x, cy + tMid.y, 0] },
                  {
                    t: Math.round((ip + outF) / 2),
                    s: [cx + tMid.x, cy + tMid.y, 0],
                    e: [cx + tEnd.x, cy + tEnd.y, 0],
                  },
                  { t: outF, s: [cx + tEnd.x, cy + tEnd.y, 0] },
                ],
              }
            : { a: 0, k: [cx + t0.x, cy + t0.y, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [t0.scale, t0.scale, 100] },
        },
        ao: 0,
        ip,
        op: outF,
        st: ip,
        bm: 0,
      };

      if (layer.type === 'text') {
        return {
          ...baseLayer,
          t: {
            d: {
              k: [
                {
                  s: {
                    s: layer.fontSize ?? 64,
                    f: 'PlusJakartaSans-Bold',
                    t: layer.text ?? layer.name,
                    j: 2,
                    fc: hexToLottieRgba(layer.fillColor).slice(0, 3),
                  },
                  t: ip,
                },
              ],
            },
          },
        };
      }

      const w = layer.width ?? 320;
      const h = layer.height ?? 180;
      return {
        ...baseLayer,
        shapes: [
          {
            ty: 'gr',
            nm: layer.name,
            it: [
              layer.shapeKind === 'circle' || layer.shapeKind === 'ring'
                ? { ty: 'el', d: 1, s: { a: 0, k: [w, h] }, p: { a: 0, k: [0, 0] }, nm: 'Ellipse' }
                : {
                    ty: 'rc',
                    d: 1,
                    s: { a: 0, k: [w, h] },
                    p: { a: 0, k: [0, 0] },
                    r: { a: 0, k: layer.cornerRadius ?? 0 },
                    nm: 'Rect',
                  },
              {
                ty: 'fl',
                c: { a: 0, k: hexToLottieRgba(layer.fillColor) },
                o: { a: 0, k: layer.fillColor === 'transparent' ? 0 : 100 },
                nm: 'Fill',
              },
              {
                ty: 'tr',
                p: { a: 0, k: [0, 0] },
                a: { a: 0, k: [0, 0] },
                s: { a: 0, k: [100, 100] },
                r: { a: 0, k: 0 },
                o: { a: 0, k: 100 },
              },
            ],
          },
        ],
      };
    });

  return JSON.stringify(
    {
      v: '5.7.4',
      fr: fps,
      ip: 0,
      op,
      w: project.width,
      h: project.height,
      nm: project.name,
      ddd: 1,
      assets: [],
      layers: lottieLayers,
    },
    null,
    2,
  );
}

function toSmpte(sec: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps));
  const totalFrames = Math.max(0, Math.round(sec * safeFps));
  const frames = totalFrames % safeFps;
  const totalSec = Math.floor(totalFrames / safeFps);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`;
}

export function exportProjectToEdl(project: MotionProject): string {
  const lines: string[] = [
    `TITLE: ${project.name.toUpperCase()}`,
    'FCM: NON-DROP FRAME',
    '',
  ];
  project.layers.forEach((layer, idx) => {
    const num = String(idx + 1).padStart(3, '0');
    const track = layer.type === 'audio' ? 'A' : 'V';
    const srcIn = toSmpte(0, project.fps);
    const srcOut = toSmpte(layer.duration, project.fps);
    const recIn = toSmpte(layer.startTime, project.fps);
    const recOut = toSmpte(layer.startTime + layer.duration, project.fps);
    lines.push(`${num}  AX       ${track}     C        ${srcIn} ${srcOut} ${recIn} ${recOut}`);
    lines.push(`* FROM CLIP NAME: ${layer.name}`);
  });
  return lines.join('\n');
}

export function exportProjectToObj(project: MotionProject): string {
  const lines: string[] = [
    `# MotionStudio 3D Scene Export`,
    `# Project: ${project.name}`,
    '',
  ];
  let vertexOffset = 1;
  project.layers
    .filter((l) => l.type !== 'audio' && l.visible)
    .forEach((layer, idx) => {
      const t = evaluateLayerTransform(layer, 0);
      const sx = ((layer.width ?? 320) / 240) * (t.scale / 100);
      const sy = ((layer.height ?? 180) / 240) * (t.scale / 100);
      const cx = t.x / 240;
      const cy = -t.y / 240 + 0.7;
      const cz = t.z / 120 - idx * 0.25;
      const hw = sx / 2;
      const hh = sy / 2;

      lines.push(`o ${layer.name.replace(/\s+/g, '_')}`);
      lines.push(`v ${(cx - hw).toFixed(4)} ${(cy - hh).toFixed(4)} ${cz.toFixed(4)}`);
      lines.push(`v ${(cx + hw).toFixed(4)} ${(cy - hh).toFixed(4)} ${cz.toFixed(4)}`);
      lines.push(`v ${(cx + hw).toFixed(4)} ${(cy + hh).toFixed(4)} ${cz.toFixed(4)}`);
      lines.push(`v ${(cx - hw).toFixed(4)} ${(cy + hh).toFixed(4)} ${cz.toFixed(4)}`);
      lines.push(`vn 0 0 1`);
      lines.push(`f ${vertexOffset}//1 ${vertexOffset + 1}//1 ${vertexOffset + 2}//1 ${vertexOffset + 3}//1`);
      vertexOffset += 4;
    });
  return lines.join('\n');
}

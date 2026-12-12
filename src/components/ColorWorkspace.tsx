import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ColorGradeSettings, MotionProject } from '../engine/types';
import type { NativeHistogram } from '../engine/nativeClient';
import { computeSyntheticScopeData, LOOK_LUTS } from '../engine/interpolator';
import { DEFAULT_COLOR_GRADE } from '../engine/projectStore';

interface ColorWorkspaceProps {
  project: MotionProject;
  currentTime: number;
  nativeHistogram?: NativeHistogram | null;
  onUpdateGrade: (grade: ColorGradeSettings) => void;
}

type ScopeMode = 'histogram' | 'parade' | 'waveform' | 'vectorscope';

export const ColorWorkspace: React.FC<ColorWorkspaceProps> = ({
  project,
  currentTime,
  nativeHistogram,
  onUpdateGrade,
}) => {
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('histogram');
  const grade = project.colorGrade;

  useEffect(() => {
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const scope =
      nativeHistogram && nativeHistogram.luma.length > 1
        ? nativeHistogram
        : computeSyntheticScopeData(project.layers, currentTime, grade);

    if (scopeMode === 'histogram') {
      const drawCurve = (vals: number[], stroke: string, fill: string) => {
        ctx.beginPath();
        vals.forEach((v, idx) => {
          const x = (idx / (vals.length - 1)) * w;
          const y = h - (v / 100) * (h - 14) - 6;
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      drawCurve(scope.red, 'rgba(244,63,94,0.85)', 'rgba(244,63,94,0.12)');
      drawCurve(scope.green, 'rgba(52,211,153,0.85)', 'rgba(52,211,153,0.12)');
      drawCurve(scope.blue, 'rgba(96,165,250,0.85)', 'rgba(96,165,250,0.12)');
      drawCurve(scope.luma, 'rgba(244,244,250,0.9)', 'rgba(255,255,255,0.06)');
    } else if (scopeMode === 'parade') {
      const channels: [number[], string, number][] = [
        [scope.red, 'rgba(244,63,94,0.85)', 0],
        [scope.green, 'rgba(52,211,153,0.85)', w / 3],
        [scope.blue, 'rgba(96,165,250,0.85)', (w * 2) / 3],
      ];
      const cw = w / 3;
      channels.forEach(([vals, color, xOff]) => {
        ctx.fillStyle = color;
        vals.forEach((v, idx) => {
          const bx = xOff + (idx / vals.length) * (cw - 6) + 3;
          const bh = (v / 100) * (h - 16);
          ctx.fillRect(bx, h - bh - 6, Math.max(2, cw / vals.length - 1), bh);
        });
      });
    } else if (scopeMode === 'waveform') {
      ctx.fillStyle = 'rgba(167, 139, 250, 0.75)';
      scope.luma.forEach((v, idx) => {
        const x = (idx / (scope.luma.length - 1)) * (w - 12) + 6;
        const yCenter = h - (v / 100) * (h - 24) - 12;
        for (let s = -4; s <= 4; s++) {
          ctx.fillRect(x, yCenter + s * 2.5, 4, 2);
        }
      });
    } else {
      // Vectorscope graticule + color cloud
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.min(w, h) * 0.4;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      const satScale = (grade.saturation / 100) * 0.65;
      const shiftX = (grade.temperature / 50) * r * 0.4;
      const shiftY = (grade.tint / 50) * r * 0.4;
      scope.red.forEach((rv, i) => {
        const gv = scope.green[i] ?? 0;
        const bv = scope.blue[i] ?? 0;
        const px = cx + ((rv - bv) / 100) * r * satScale + shiftX;
        const py = cy - ((gv - (rv + bv) * 0.5) / 100) * r * satScale + shiftY;
        ctx.fillStyle = 'rgba(167, 139, 250, 0.85)';
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      });
    }
  }, [project.layers, currentTime, grade, nativeHistogram, scopeMode]);

  return (
    <div
      className="border-t p-4 flex flex-col gap-3 max-h-72 overflow-y-auto shrink-0"
      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
          Color Grading, Scopes & Look LUTs
        </span>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-0.5 rounded-[2px] border text-[11px]" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
            {(
              [
                ['histogram', 'Hist'],
                ['parade', 'Parade'],
                ['waveform', 'Wave'],
                ['vectorscope', 'Vector'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setScopeMode(m)}
                className="px-2 py-0.5 rounded-[2px] cursor-pointer"
                style={{
                  backgroundColor: scopeMode === m ? 'var(--ms-surface)' : 'transparent',
                  color: scopeMode === m ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onUpdateGrade({ ...DEFAULT_COLOR_GRADE })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Grade</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 items-start">
        <div className="rounded-[3px] border p-2.5 flex flex-col gap-2" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
          <canvas
            ref={scopeCanvasRef}
            width={320}
            height={118}
            className="w-full h-28 rounded-[2px] border"
            style={{ borderColor: 'var(--ms-border)' }}
          />
          <div className="flex items-center gap-2 text-[11px]">
            <select
              aria-label="Look LUT preset"
              value={grade.lutId ?? 'none'}
              onChange={(e) =>
                onUpdateGrade({
                  ...grade,
                  lutId: e.target.value,
                  lutIntensity: grade.lutIntensity ?? 100,
                })
              }
              className="flex-1 px-2 py-1 rounded-[2px] border text-[11px]"
              style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
            >
              {LOOK_LUTS.map((lut) => (
                <option key={lut.id} value={lut.id}>
                  {lut.name}
                </option>
              ))}
            </select>
            <span className="font-mono tabular-nums w-9 text-right" style={{ color: 'var(--ms-accent)' }}>
              {grade.lutIntensity ?? 100}%
            </span>
          </div>
          <input
            type="range"
            aria-label="LUT Intensity"
            min={0}
            max={100}
            value={grade.lutIntensity ?? 100}
            onChange={(e) => onUpdateGrade({ ...grade, lutIntensity: Number(e.target.value) })}
            className="accent-violet-500 cursor-pointer"
          />
        </div>

        <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {(
            [
              ['exposure', 'Exposure', -2, 2, 0.05, ' EV'],
              ['contrast', 'Contrast', 50, 150, 1, '%'],
              ['saturation', 'Saturation', 0, 200, 1, '%'],
              ['temperature', 'Temperature', -50, 50, 1, ''],
              ['tint', 'Tint', -50, 50, 1, ''],
              ['highlights', 'Highlights', -50, 50, 1, ''],
            ] as const
          ).map(([key, label, min, max, step, unit]) => (
            <div
              key={key}
              className="p-2 rounded-[3px] border flex flex-col gap-1"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span>{label}</span>
                <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
                  {grade[key]}{unit}
                </span>
              </div>
              <input
                type="range"
                aria-label={label}
                min={min}
                max={max}
                step={step}
                value={grade[key]}
                onChange={(e) => onUpdateGrade({ ...grade, [key]: Number(e.target.value) })}
                className="accent-violet-500 cursor-pointer"
              />
            </div>
          ))}

          {/* 3-Way Wheels (Lift / Gamma / Gain) */}
          <div
            className="p-2 rounded-[3px] border flex flex-col gap-1"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span>Shadows Lift</span>
              <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
                {grade.lift[0].toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              aria-label="Shadows Lift"
              min={-0.25}
              max={0.25}
              step={0.01}
              value={grade.lift[0]}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateGrade({ ...grade, lift: [v, v, v] });
              }}
              className="accent-violet-500 cursor-pointer"
            />
          </div>

          <div
            className="p-2 rounded-[3px] border flex flex-col gap-1"
            style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span>Master Gain</span>
              <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
                {grade.gain[0].toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              aria-label="Master Gain"
              min={0.5}
              max={1.5}
              step={0.02}
              value={grade.gain[0]}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateGrade({ ...grade, gain: [v, v, v] });
              }}
              className="accent-violet-500 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

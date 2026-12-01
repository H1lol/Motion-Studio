import React, { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ColorGradeSettings, MotionProject } from '../engine/types';
import type { NativeHistogram } from '../engine/nativeClient';
import { computeSyntheticScopeData } from '../engine/interpolator';
import { DEFAULT_COLOR_GRADE } from '../engine/projectStore';

interface ColorWorkspaceProps {
  project: MotionProject;
  currentTime: number;
  nativeHistogram?: NativeHistogram | null;
  onUpdateGrade: (grade: ColorGradeSettings) => void;
}

export const ColorWorkspace: React.FC<ColorWorkspaceProps> = ({
  project,
  currentTime,
  nativeHistogram,
  onUpdateGrade,
}) => {
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);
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
  }, [project.layers, currentTime, grade, nativeHistogram]);

  return (
    <div
      className="border-t p-4 flex flex-col gap-4"
      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ms-text-muted)' }}>
          Color Grading & Scopes
        </span>
        <button
          type="button"
          onClick={() => onUpdateGrade({ ...DEFAULT_COLOR_GRADE })}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Grade</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="rounded-lg border p-3" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
          <div className="text-xs font-medium mb-2">RGB & Luma Histogram</div>
          <canvas
            ref={scopeCanvasRef}
            width={340}
            height={140}
            className="w-full h-32 rounded border"
            style={{ borderColor: 'var(--ms-border)' }}
          />
        </div>

        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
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
              className="p-2.5 rounded-lg border flex flex-col gap-1.5"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <div className="flex items-center justify-between text-xs">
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
        </div>
      </div>
    </div>
  );
};

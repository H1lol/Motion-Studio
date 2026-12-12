import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { MotionProject } from '../engine/types';

interface CompositionSettingsModalProps {
  open: boolean;
  project: MotionProject;
  onClose: () => void;
  onSave: (patch: Partial<MotionProject>) => void;
}

const inputStyle: React.CSSProperties = {
  backgroundColor: 'var(--ms-panel-alt)',
  borderColor: 'var(--ms-border)',
  color: 'var(--ms-text)',
};

export const CompositionSettingsModal: React.FC<CompositionSettingsModalProps> = ({
  open,
  project,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(project.name);
  const [width, setWidth] = useState(project.width);
  const [height, setHeight] = useState(project.height);
  const [fps, setFps] = useState(project.fps);
  const [backgroundColor, setBackgroundColor] = useState(project.backgroundColor);
  const [colorSpace, setColorSpace] = useState<MotionProject['colorSpace']>(project.colorSpace);
  const [bitDepth, setBitDepth] = useState<MotionProject['bitDepth']>(project.bitDepth);
  const [audioSampleRate, setAudioSampleRate] = useState<MotionProject['audioSampleRate']>(
    project.audioSampleRate,
  );
  const [audioChannels, setAudioChannels] = useState<MotionProject['audioChannels']>(
    project.audioChannels,
  );
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setWidth(project.width);
    setHeight(project.height);
    setFps(project.fps);
    setBackgroundColor(project.backgroundColor);
    setColorSpace(project.colorSpace);
    setBitDepth(project.bitDepth);
    setAudioSampleRate(project.audioSampleRate);
    setAudioChannels(project.audioChannels);
    setError('');
  }, [open, project]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a composition name.');
      return;
    }
    if (width < 64 || height < 64 || width > 7680 || height > 7680) {
      setError('Width and height must be between 64 and 7680 pixels.');
      return;
    }
    if (!(fps > 0 && fps <= 120)) {
      setError('Frame rate must be between 1 and 120 fps.');
      return;
    }
    onSave({
      name: name.trim(),
      width: Math.round(width),
      height: Math.round(height),
      fps,
      backgroundColor,
      colorSpace,
      bitDepth,
      audioSampleRate,
      audioChannels,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="composition-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 ms-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-[3px] border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="flex items-center justify-between px-4 h-11 border-b"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <h2 id="composition-settings-title" className="text-[13px] font-semibold">
            Composition Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composition settings"
            className="p-1 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3 max-h-[80vh] overflow-y-auto">
          <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
              style={inputStyle}
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Width (px)
              <input
                type="number"
                min={64}
                max={7680}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="px-2 py-1.5 rounded-[2px] border text-[12px] font-mono outline-none"
                style={inputStyle}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Height (px)
              <input
                type="number"
                min={64}
                max={7680}
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="px-2 py-1.5 rounded-[2px] border text-[12px] font-mono outline-none"
                style={inputStyle}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Frame rate
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
                style={inputStyle}
              >
                {[23.976, 24, 25, 29.97, 30, 50, 60, 120].map((v) => (
                  <option key={v} value={v}>
                    {v} fps
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Background
              <input
                type="color"
                value={backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="h-[31px] w-full rounded-[2px] border bg-transparent cursor-pointer"
                style={{ borderColor: 'var(--ms-border)' }}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
            Color space
            <select
              value={colorSpace}
              onChange={(e) => setColorSpace(e.target.value as MotionProject['colorSpace'])}
              className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
              style={inputStyle}
            >
              {(['Rec.709', 'sRGB', 'ACEScg', 'Display P3'] as const).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
            Bit depth
            <select
              value={bitDepth}
              onChange={(e) => setBitDepth(e.target.value as MotionProject['bitDepth'])}
              className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
              style={inputStyle}
            >
              {(['8-bit', '10-bit', '16-bit float'] as const).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Audio rate
              <select
                value={audioSampleRate}
                onChange={(e) =>
                  setAudioSampleRate(Number(e.target.value) as MotionProject['audioSampleRate'])
                }
                className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
                style={inputStyle}
              >
                {[44100, 48000, 96000].map((v) => (
                  <option key={v} value={v}>
                    {v / 1000} kHz
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              Audio channels
              <select
                value={audioChannels}
                onChange={(e) =>
                  setAudioChannels(e.target.value as MotionProject['audioChannels'])
                }
                className="px-2 py-1.5 rounded-[2px] border text-[12px] outline-none"
                style={inputStyle}
              >
                {(['Stereo', 'Mono', '5.1 Surround'] as const).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <p className="text-[11px]" style={{ color: '#fb7185' }}>
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[2px] border text-[11px] cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-[2px] text-[11px] font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
            >
              Apply
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

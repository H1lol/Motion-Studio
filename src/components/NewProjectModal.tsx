import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import type { MotionProject } from '../engine/types';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (opts: {
    name: string;
    width: number;
    height: number;
    fps: number;
    duration: number;
    backgroundColor: string;
    colorSpace: MotionProject['colorSpace'];
    bitDepth: MotionProject['bitDepth'];
    audioSampleRate: MotionProject['audioSampleRate'];
    audioChannels: MotionProject['audioChannels'];
  }) => void;
}

const PRESETS = [
  { label: '1080p Landscape (1920×1080)', width: 1920, height: 1080 },
  { label: 'Vertical Reel (1080×1920)', width: 1080, height: 1920 },
  { label: 'Square Social (1080×1080)', width: 1080, height: 1080 },
  { label: '4K UHD (3840×2160)', width: 3840, height: 2160 },
  { label: '4K Vertical (2160×3840)', width: 2160, height: 3840 },
];

const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 60];

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [presetIdx, setPresetIdx] = useState(0);
  const [customWidth, setCustomWidth] = useState(1920);
  const [customHeight, setCustomHeight] = useState(1080);
  const [fps, setFps] = useState(30);
  const [duration, setDuration] = useState(8);
  const [backgroundColor, setBackgroundColor] = useState('#0c0c12');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [colorSpace, setColorSpace] = useState<MotionProject['colorSpace']>('Rec.709');
  const [bitDepth, setBitDepth] = useState<MotionProject['bitDepth']>('10-bit');
  const [audioSampleRate, setAudioSampleRate] = useState<MotionProject['audioSampleRate']>(48000);
  const [audioChannels, setAudioChannels] = useState<MotionProject['audioChannels']>('Stereo');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isCustom = presetIdx === PRESETS.length;
  const width = isCustom ? customWidth : PRESETS[presetIdx].width;
  const height = isCustom ? customHeight : PRESETS[presetIdx].height;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a project name before creating.');
      return;
    }
    if (width < 64 || height < 64) {
      setError('Dimensions must be at least 64×64 pixels.');
      return;
    }
    setError('');
    onCreate({
      name: name.trim(),
      width,
      height,
      fps,
      duration: Math.max(1, duration),
      backgroundColor,
      colorSpace,
      bitDepth,
      audioSampleRate,
      audioChannels,
    });
    setName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-4"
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
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <h2 id="new-project-title" className="font-display text-[13px] font-semibold">
            New Project
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new project dialog"
            className="p-1.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-3.5 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">
          <div>
            <label htmlFor="proj-name-input" className="block text-[11px] font-medium mb-1.5" style={{ color: 'var(--ms-text-muted)' }}>
              Project Name
            </label>
            <input
              id="proj-name-input"
              type="text"
              placeholder="e.g. Title Sequence 01"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              className="w-full px-3 py-2 text-[12px] rounded-[3px] border outline-none"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: error ? '#f43f5e' : 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            />
            {error && <p className="mt-1 text-[11px] text-rose-400">{error}</p>}
          </div>

          <div>
            <label htmlFor="proj-preset-select" className="block text-[11px] font-medium mb-1.5" style={{ color: 'var(--ms-text-muted)' }}>
              Resolution Preset
            </label>
            <select
              id="proj-preset-select"
              value={presetIdx}
              onChange={(e) => setPresetIdx(Number(e.target.value))}
              className="w-full px-3 py-2 text-[12px] rounded-[3px] border outline-none"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            >
              {PRESETS.map((p, idx) => (
                <option key={p.label} value={idx}>
                  {p.label}
                </option>
              ))}
              <option value={PRESETS.length}>Custom Dimensions</option>
            </select>
          </div>

          {isCustom && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="proj-width" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                  Width (px)
                </label>
                <input
                  id="proj-width"
                  type="number"
                  min={64}
                  max={7680}
                  value={customWidth}
                  onChange={(e) => setCustomWidth(Number(e.target.value))}
                  className="w-full px-3 py-2 text-[12px] font-mono rounded-[3px] border"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border)',
                  }}
                />
              </div>
              <div>
                <label htmlFor="proj-height" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                  Height (px)
                </label>
                <input
                  id="proj-height"
                  type="number"
                  min={64}
                  max={7680}
                  value={customHeight}
                  onChange={(e) => setCustomHeight(Number(e.target.value))}
                  className="w-full px-3 py-2 text-[12px] font-mono rounded-[3px] border"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border)',
                  }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="proj-fps" className="block text-[11px] font-medium mb-1.5" style={{ color: 'var(--ms-text-muted)' }}>
                Frame Rate
              </label>
              <select
                id="proj-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-3 py-2 text-[12px] font-mono rounded-[3px] border"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border)',
                }}
              >
                {FPS_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f} fps
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-duration" className="block text-[11px] font-medium mb-1.5" style={{ color: 'var(--ms-text-muted)' }}>
                Duration (s)
              </label>
              <input
                id="proj-duration"
                type="number"
                min={1}
                max={600}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="w-full px-3 py-2 text-[12px] font-mono rounded-[3px] border"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border)',
                }}
              />
            </div>

            <div>
              <label htmlFor="proj-bg" className="block text-[11px] font-medium mb-1.5" style={{ color: 'var(--ms-text-muted)' }}>
                Background
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="proj-bg"
                  type="color"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  className="w-9 h-9 rounded-[2px] border cursor-pointer bg-transparent"
                  style={{ borderColor: 'var(--ms-border)' }}
                />
                <span className="text-[11px] font-mono" style={{ color: 'var(--ms-text-muted)' }}>
                  {backgroundColor}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t pt-3" style={{ borderColor: 'var(--ms-border)' }}>
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
              style={{ color: 'var(--ms-text-muted)' }}
            >
              {advancedOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>Color Pipeline & Audio Options</span>
            </button>

            {advancedOpen && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="proj-colorspace" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Color Space
                  </label>
                  <select
                    id="proj-colorspace"
                    value={colorSpace}
                    onChange={(e) => setColorSpace(e.target.value as MotionProject['colorSpace'])}
                    className="w-full px-2.5 py-1.5 text-[11px] rounded-[2px] border"
                    style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                  >
                    <option value="Rec.709">Rec.709</option>
                    <option value="sRGB">sRGB</option>
                    <option value="Display P3">Display P3</option>
                    <option value="ACEScg">ACEScg</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-bitdepth" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Bit Depth
                  </label>
                  <select
                    id="proj-bitdepth"
                    value={bitDepth}
                    onChange={(e) => setBitDepth(e.target.value as MotionProject['bitDepth'])}
                    className="w-full px-2.5 py-1.5 text-[11px] rounded-[2px] border"
                    style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                  >
                    <option value="8-bit">8-bit</option>
                    <option value="10-bit">10-bit</option>
                    <option value="16-bit float">16-bit float</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-samplerate" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Audio Sample Rate
                  </label>
                  <select
                    id="proj-samplerate"
                    value={audioSampleRate}
                    onChange={(e) => setAudioSampleRate(Number(e.target.value) as MotionProject['audioSampleRate'])}
                    className="w-full px-2.5 py-1.5 text-[11px] rounded-[2px] border"
                    style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                  >
                    <option value={44100}>44.1 kHz</option>
                    <option value={48000}>48 kHz</option>
                    <option value={96000}>96 kHz</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-channels" className="block text-[11px] mb-1" style={{ color: 'var(--ms-text-muted)' }}>
                    Audio Channels
                  </label>
                  <select
                    id="proj-channels"
                    value={audioChannels}
                    onChange={(e) => setAudioChannels(e.target.value as MotionProject['audioChannels'])}
                    className="w-full px-2.5 py-1.5 text-[11px] rounded-[2px] border"
                    style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
                  >
                    <option value="Stereo">Stereo</option>
                    <option value="Mono">Mono</option>
                    <option value="5.1 Surround">5.1 Surround</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t" style={{ borderColor: 'var(--ms-border)' }}>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[3px] text-[12px] border cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-[3px] text-[12px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--ms-accent)', color: 'var(--ms-accent-fg)' }}
            >
              Create Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

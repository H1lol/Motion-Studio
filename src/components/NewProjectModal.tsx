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
  { label: '1080p Landscape', width: 1920, height: 1080 },
  { label: 'Vertical Reel', width: 1080, height: 1920 },
  { label: 'Square Social', width: 1080, height: 1080 },
  { label: '4K UHD', width: 3840, height: 2160 },
  { label: '4K Vertical', width: 2160, height: 3840 },
];

const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 60];

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('Untitled Project');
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
    // Start every new project with a ready name so Create works with one tap.
    setName('Untitled Project');
    setError('');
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
      setError('Enter a project name.');
      return;
    }
    if (width < 64 || height < 64) {
      setError('Dimensions must be at least 64×64.');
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
    setName('Untitled Project');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center ms-scrim p-3"
    >
      <div
        className="ms-dialog w-full max-w-md rounded-[2px] border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--ms-panel)',
          borderColor: 'var(--ms-border-strong)',
          color: 'var(--ms-text)',
        }}
      >
        <div
          className="ms-dialog-head flex items-center justify-between px-3 h-8 border-b shrink-0"
          style={{ borderColor: 'var(--ms-border)' }}
        >
          <h2 id="new-project-title" className="text-[12px] font-semibold">
            New Project
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new project dialog"
            className="p-0.5 rounded-[2px] hover:bg-white/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-3 flex flex-col gap-2.5 max-h-[80vh] overflow-y-auto">
          <div>
            <label htmlFor="proj-name-input" className="ms-label block mb-1">
              Name
            </label>
            <input
              id="proj-name-input"
              type="text"
              placeholder="Title Sequence 01"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              className="w-full px-2 py-1 rounded-[2px] border text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: error ? '#f43f5e' : 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            />
            {error && <p className="mt-0.5 text-[10px] text-rose-400">{error}</p>}
          </div>

          <div>
            <label htmlFor="proj-preset-select" className="ms-label block mb-1">
              Preset
            </label>
            <select
              id="proj-preset-select"
              value={presetIdx}
              onChange={(e) => setPresetIdx(Number(e.target.value))}
              className="w-full px-2 py-1 rounded-[2px] border text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--ms-panel-alt)',
                borderColor: 'var(--ms-border)',
                color: 'var(--ms-text)',
              }}
            >
              {PRESETS.map((p, idx) => (
                <option key={p.label} value={idx}>
                  {p.label} ({p.width}×{p.height})
                </option>
              ))}
              <option value={PRESETS.length}>Custom</option>
            </select>
          </div>

          {isCustom && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="proj-width" className="ms-label block mb-0.5">
                  Width
                </label>
                <input
                  id="proj-width"
                  type="number"
                  min={64}
                  max={7680}
                  value={customWidth}
                  onChange={(e) => setCustomWidth(Number(e.target.value))}
                  className="w-full px-2 py-1 text-[11px] font-mono rounded-[2px] border"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border)',
                  }}
                />
              </div>
              <div>
                <label htmlFor="proj-height" className="ms-label block mb-0.5">
                  Height
                </label>
                <input
                  id="proj-height"
                  type="number"
                  min={64}
                  max={7680}
                  value={customHeight}
                  onChange={(e) => setCustomHeight(Number(e.target.value))}
                  className="w-full px-2 py-1 text-[11px] font-mono rounded-[2px] border"
                  style={{
                    backgroundColor: 'var(--ms-panel-alt)',
                    borderColor: 'var(--ms-border)',
                  }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="proj-fps" className="ms-label block mb-0.5">
                FPS
              </label>
              <select
                id="proj-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2 py-1 text-[11px] font-mono rounded-[2px] border"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border)',
                }}
              >
                {FPS_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="proj-duration" className="ms-label block mb-0.5">
                Duration
              </label>
              <input
                id="proj-duration"
                type="number"
                min={1}
                max={600}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="w-full px-2 py-1 text-[11px] font-mono rounded-[2px] border"
                style={{
                  backgroundColor: 'var(--ms-panel-alt)',
                  borderColor: 'var(--ms-border)',
                }}
              />
            </div>
            <div>
              <label htmlFor="proj-bg" className="ms-label block mb-0.5">
                BG
              </label>
              <input
                id="proj-bg"
                type="color"
                value={backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="w-full h-7 rounded-[2px] border cursor-pointer bg-transparent"
                style={{ borderColor: 'var(--ms-border)' }}
              />
            </div>
          </div>

          <div className="border-t pt-2" style={{ borderColor: 'var(--ms-border)' }}>
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1 text-[10px] font-medium cursor-pointer"
              style={{ color: 'var(--ms-text-muted)' }}
            >
              {advancedOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              <span>Color & Audio</span>
            </button>

            {advancedOpen && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="proj-colorspace" className="ms-label block mb-0.5">
                    Color space
                  </label>
                  <select
                    id="proj-colorspace"
                    value={colorSpace}
                    onChange={(e) => setColorSpace(e.target.value as MotionProject['colorSpace'])}
                    className="w-full px-1.5 py-1 text-[10px] rounded-[2px] border"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <option value="Rec.709">Rec.709</option>
                    <option value="sRGB">sRGB</option>
                    <option value="Display P3">Display P3</option>
                    <option value="ACEScg">ACEScg</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-bitdepth" className="ms-label block mb-0.5">
                    Bit depth
                  </label>
                  <select
                    id="proj-bitdepth"
                    value={bitDepth}
                    onChange={(e) => setBitDepth(e.target.value as MotionProject['bitDepth'])}
                    className="w-full px-1.5 py-1 text-[10px] rounded-[2px] border"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <option value="8-bit">8-bit</option>
                    <option value="10-bit">10-bit</option>
                    <option value="16-bit float">16-bit float</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-samplerate" className="ms-label block mb-0.5">
                    Sample rate
                  </label>
                  <select
                    id="proj-samplerate"
                    value={audioSampleRate}
                    onChange={(e) =>
                      setAudioSampleRate(Number(e.target.value) as MotionProject['audioSampleRate'])
                    }
                    className="w-full px-1.5 py-1 text-[10px] rounded-[2px] border"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <option value={44100}>44.1 kHz</option>
                    <option value={48000}>48 kHz</option>
                    <option value={96000}>96 kHz</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-channels" className="ms-label block mb-0.5">
                    Channels
                  </label>
                  <select
                    id="proj-channels"
                    value={audioChannels}
                    onChange={(e) =>
                      setAudioChannels(e.target.value as MotionProject['audioChannels'])
                    }
                    className="w-full px-1.5 py-1 text-[10px] rounded-[2px] border"
                    style={{
                      backgroundColor: 'var(--ms-panel-alt)',
                      borderColor: 'var(--ms-border)',
                    }}
                  >
                    <option value="Stereo">Stereo</option>
                    <option value="Mono">Mono</option>
                    <option value="5.1 Surround">5.1</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-end gap-1.5 pt-2 border-t"
            style={{ borderColor: 'var(--ms-border)' }}
          >
            <button type="button" onClick={onClose} className="ms-btn h-7 px-2.5">
              Cancel
            </button>
            <button type="submit" className="ms-btn ms-btn--accent h-7 px-2.5">
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

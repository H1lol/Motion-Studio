import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { MotionProject, StudioLayer } from '../engine/types';

interface AudioWorkspaceProps {
  project: MotionProject;
  currentTime: number;
  isPlaying: boolean;
  onUpdateMasterGain: (db: number) => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
}

export const AudioWorkspace: React.FC<AudioWorkspaceProps> = ({
  project,
  currentTime,
  isPlaying,
  onUpdateMasterGain,
  onUpdateLayer,
}) => {
  const audioTracks = project.layers.filter((l) => l.type === 'audio' || l.type === 'video');

  const meterLevel = (gainDb: number, muted: boolean, seed: number) => {
    if (muted) return 4;
    const base = Math.max(10, Math.min(95, 65 + gainDb * 2));
    if (!isPlaying) return Math.round(base * 0.45);
    const pulse = Math.abs(Math.sin(currentTime * 6 + seed)) * 22;
    return Math.min(98, Math.round(base * 0.72 + pulse));
  };

  return (
    <div
      className="border-t p-4 flex flex-col gap-4"
      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ms-text-muted)' }}>
          Audio Mixer ({project.audioSampleRate / 1000} kHz · {project.audioChannels})
        </span>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {/* Master Bus */}
        <div
          className="w-40 rounded-lg border p-3 flex flex-col gap-2.5 shrink-0"
          style={{ borderColor: 'var(--ms-accent)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Master Bus</span>
            <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
              {project.masterGainDb.toFixed(1)} dB
            </span>
          </div>
          <div className="h-3 rounded overflow-hidden" style={{ backgroundColor: 'var(--ms-bg)' }}>
            <div
              className="h-full transition-all duration-100"
              style={{
                width: `${meterLevel(project.masterGainDb, false, 1)}%`,
                backgroundColor: '#10b981',
              }}
            />
          </div>
          <input
            type="range"
            aria-label="Master Gain dB"
            min={-36}
            max={12}
            step={0.5}
            value={project.masterGainDb}
            onChange={(e) => onUpdateMasterGain(Number(e.target.value))}
            className="accent-violet-500 cursor-pointer"
          />
        </div>

        {/* Individual Tracks */}
        {audioTracks.length === 0 ? (
          <div className="flex-1 rounded-lg border p-4 text-xs flex items-center" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}>
            Add an Audio Track in the Timeline to mix stem gain, pan, mute, and solo.
          </div>
        ) : (
          audioTracks.map((track, idx) => {
            const gain = track.audioGainDb ?? 0;
            const pan = track.audioPan ?? 0;
            return (
              <div
                key={track.id}
                className="w-44 rounded-lg border p-3 flex flex-col gap-2 shrink-0"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{track.name}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateLayer(track.id, { muted: !track.muted })}
                    aria-label={`Mute ${track.name}`}
                    className="p-1 rounded border cursor-pointer"
                    style={{
                      borderColor: 'var(--ms-border)',
                      color: track.muted ? '#f43f5e' : 'var(--ms-text-muted)',
                    }}
                  >
                    {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="h-2.5 rounded overflow-hidden" style={{ backgroundColor: 'var(--ms-bg)' }}>
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${meterLevel(gain, track.muted, idx + 2)}%`,
                      backgroundColor: track.muted ? '#6c6c7d' : '#38bdf8',
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span style={{ color: 'var(--ms-text-muted)' }}>Gain</span>
                  <span>{gain.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  aria-label={`${track.name} gain`}
                  min={-36}
                  max={12}
                  step={0.5}
                  value={gain}
                  onChange={(e) => onUpdateLayer(track.id, { audioGainDb: Number(e.target.value) })}
                  className="accent-violet-500 cursor-pointer"
                />

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span style={{ color: 'var(--ms-text-muted)' }}>Pan</span>
                  <span>{pan === 0 ? 'C' : pan < 0 ? `L${Math.abs(pan)}` : `R${pan}`}</span>
                </div>
                <input
                  type="range"
                  aria-label={`${track.name} pan`}
                  min={-100}
                  max={100}
                  step={5}
                  value={pan}
                  onChange={(e) => onUpdateLayer(track.id, { audioPan: Number(e.target.value) })}
                  className="accent-violet-500 cursor-pointer"
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

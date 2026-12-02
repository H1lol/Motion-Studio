import React, { useEffect, useRef } from 'react';
import { Volume2, VolumeX, Waves } from 'lucide-react';
import type { MotionProject, StudioLayer } from '../engine/types';
import { studioAudioEngine } from '../engine/audioEngine';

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
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const audioTracks = project.layers.filter((l) => l.type === 'audio' || l.type === 'video');

  const meterLevel = (gainDb: number, muted: boolean, seed: number) => {
    if (muted) return 4;
    const base = Math.max(10, Math.min(95, 65 + gainDb * 2));
    if (!isPlaying) return Math.round(base * 0.45);
    const pulse = Math.abs(Math.sin(currentTime * 6 + seed)) * 22;
    return Math.min(98, Math.round(base * 0.72 + pulse));
  };

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, w, h);

    const samples = studioAudioEngine.getWaveformSamples(48);
    const hasLiveSamples = samples.some((s) => Math.abs(s) > 0.01);
    const bars = 48;
    const barW = w / bars;
    for (let i = 0; i < bars; i++) {
      const mag = hasLiveSamples
        ? Math.min(1, Math.abs(samples[i]) * 2.5)
        : isPlaying
          ? Math.abs(Math.sin(currentTime * 7 + i * 0.45)) * 0.72 + 0.12
          : 0.18 + Math.abs(Math.sin(i * 0.6)) * 0.25;
      const barH = Math.max(4, mag * (h - 10));
      ctx.fillStyle = isPlaying ? '#a78bfa' : '#4c4c63';
      ctx.fillRect(i * barW + 1, (h - barH) / 2, Math.max(2, barW - 2), barH);
    }
  }, [currentTime, isPlaying, project.masterGainDb]);

  const approxLufs = (-14 + project.masterGainDb * 0.75).toFixed(1);

  return (
    <div
      className="border-t p-4 flex flex-col gap-3 max-h-72 overflow-y-auto shrink-0"
      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ms-text-muted)' }}>
            Audio Mixer ({project.audioSampleRate / 1000} kHz · {project.audioChannels})
          </span>
          <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
            {approxLufs} LUFS
          </span>
        </div>

        <button
          type="button"
          onClick={() => studioAudioEngine.playTestTone(project)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer whitespace-nowrap"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <Waves className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
          <span>Play Test Tone</span>
        </button>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {/* Master Bus */}
        <div
          className="w-52 rounded-lg border p-3 flex flex-col gap-2 shrink-0"
          style={{ borderColor: 'var(--ms-accent)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Master Bus</span>
            <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
              {project.masterGainDb.toFixed(1)} dB
            </span>
          </div>
          <canvas
            ref={waveCanvasRef}
            width={180}
            height={36}
            className="w-full h-9 rounded border"
            style={{ borderColor: 'var(--ms-border)' }}
          />
          <div className="h-2.5 rounded overflow-hidden" style={{ backgroundColor: 'var(--ms-bg)' }}>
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
            Add an Audio Track in the Timeline to mix stem gain, pan, 3-band EQ, mute, and solo.
          </div>
        ) : (
          audioTracks.map((track, idx) => {
            const gain = track.audioGainDb ?? 0;
            const pan = track.audioPan ?? 0;
            const eq = track.audioEq ?? { lowDb: 0, midDb: 0, highDb: 0 };
            return (
              <div
                key={track.id}
                className="w-56 rounded-lg border p-3 flex flex-col gap-2 shrink-0"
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

                <div className="h-2 rounded overflow-hidden" style={{ backgroundColor: 'var(--ms-bg)' }}>
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${meterLevel(gain, track.muted, idx + 2)}%`,
                      backgroundColor: track.muted ? '#6c6c7d' : '#38bdf8',
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span style={{ color: 'var(--ms-text-muted)' }}>Gain</span>
                      <span>{gain.toFixed(1)}dB</span>
                    </div>
                    <input
                      type="range"
                      aria-label={`${track.name} gain`}
                      min={-36}
                      max={12}
                      step={0.5}
                      value={gain}
                      onChange={(e) => onUpdateLayer(track.id, { audioGainDb: Number(e.target.value) })}
                      className="w-full accent-violet-500 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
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
                      className="w-full accent-violet-500 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--ms-border)' }}>
                  {(
                    [
                      ['lowDb', 'Low'],
                      ['midDb', 'Mid'],
                      ['highDb', 'High'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <div key={k} className="flex flex-col">
                      <span className="text-[10px] font-mono text-center" style={{ color: 'var(--ms-text-dim)' }}>
                        {lbl} {eq[k] > 0 ? `+${eq[k]}` : eq[k]}
                      </span>
                      <input
                        type="range"
                        aria-label={`${track.name} ${lbl} EQ`}
                        min={-12}
                        max={12}
                        step={1}
                        value={eq[k]}
                        onChange={(e) =>
                          onUpdateLayer(track.id, {
                            audioEq: { ...eq, [k]: Number(e.target.value) },
                          })
                        }
                        className="w-full accent-violet-500 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Waves } from 'lucide-react';
import type { MotionProject, StudioLayer } from '../engine/types';
import { studioAudioEngine } from '../engine/audioEngine';
import { meterPercentFromLevel, updatePeakHold } from '../engine/audioMeter';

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
  const [masterLevel, setMasterLevel] = useState(0);
  const [trackLevels, setTrackLevels] = useState<Record<string, number>>({});
  const trackPeaks = useRef<Record<string, number>>({});
  const [masterPeak, setMasterPeak] = useState(0);
  const [clipped, setClipped] = useState(false);

  // Poll the real analyser nodes. The engine only keeps nodes for tracks that
  // are sounding, so the mixer shows the true signal, not a fake pulse.
  useEffect(() => {
    if (!isPlaying) {
      setMasterLevel(0);
      setMasterPeak(0);
      setTrackLevels({});
      trackPeaks.current = {};
      return;
    }
    const id = window.setInterval(() => {
      const bus = studioAudioEngine.getMasterMeterLevel();
      setMasterLevel(bus);
      if (bus >= 0.999) setClipped(true);
      setMasterPeak((prev) => updatePeakHold(prev, bus, 0.015));
      const levels = studioAudioEngine.getTrackMeterLevels();
      const peaks: Record<string, number> = {};
      for (const [layerId, level] of Object.entries(levels)) {
        peaks[layerId] = updatePeakHold(trackPeaks.current[layerId] ?? 0, level, 0.015);
      }
      trackPeaks.current = peaks;
      setTrackLevels(levels);
    }, 60);
    return () => window.clearInterval(id);
  }, [isPlaying, project.id]);

  const meterWidth = (level: number) => `${meterPercentFromLevel(level).toFixed(1)}%`;
  const meterColor = (level: number, muted = false) => {
    if (muted) return '#6c6c7d';
    const pct = meterPercentFromLevel(level);
    if (pct >= 95) return '#f43f5e';
    if (pct >= 80) return '#f59e0b';
    return '#10b981';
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

  const masterPeakDb =
    masterPeak > 0 ? Math.round(20 * Math.log10(masterPeak)) : -60;

  return (
    <div
      className="border-t p-4 flex flex-col gap-3 max-h-72 overflow-y-auto shrink-0"
      style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
            Audio Mixer ({project.audioSampleRate / 1000} kHz · {project.audioChannels})
          </span>
          <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
            PEAK {masterPeakDb} dBFS
          </span>
        </div>

        <button
          type="button"
          onClick={() => studioAudioEngine.playTestTone(project)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-[11px] cursor-pointer whitespace-nowrap"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <Waves className="w-3.5 h-3.5" style={{ color: 'var(--ms-accent)' }} />
          <span>Play Test Tone</span>
        </button>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {/* Master Bus */}
        <div
          className="w-52 rounded-[3px] border p-3 flex flex-col gap-2 shrink-0"
          style={{ borderColor: 'var(--ms-accent)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="flex items-center gap-1.5">
              Master Bus
              <button
                type="button"
                onClick={() => setClipped(false)}
                aria-label="Reset master clip indicator"
                aria-pressed={clipped}
                title={clipped ? 'Master clipped. Click to reset.' : 'Master clip indicator'}
                className="px-1 py-0.5 rounded-[2px] border text-[9px] font-mono cursor-pointer"
                style={{
                  borderColor: clipped ? '#f43f5e' : 'var(--ms-border)',
                  backgroundColor: clipped ? 'rgba(244, 63, 94, 0.18)' : 'transparent',
                  color: clipped ? '#fb7185' : 'var(--ms-text-dim)',
                }}
              >
                CLIP
              </button>
            </span>
            <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
              {project.masterGainDb.toFixed(1)} dB
            </span>
          </div>
          <canvas
            ref={waveCanvasRef}
            width={180}
            height={36}
            className="w-full h-9 rounded-[2px] border"
            style={{ borderColor: 'var(--ms-border)' }}
          />
          <div
            className="relative h-2.5 rounded-[2px] overflow-hidden"
            style={{ backgroundColor: 'var(--ms-bg)' }}
            role="meter"
            aria-label="Master level meter"
            aria-valuemin={-60}
            aria-valuemax={0}
            aria-valuenow={Math.round(20 * Math.log10(Math.max(0.001, masterLevel)))}
          >
            <div
              className="h-full transition-[width] duration-75"
              style={{ width: meterWidth(masterLevel), backgroundColor: meterColor(masterLevel) }}
            />
            {masterPeak > 0.001 && (
              <span
                className="absolute top-0 bottom-0 w-px"
                style={{ left: meterWidth(masterPeak), backgroundColor: 'var(--ms-text)' }}
              />
            )}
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
          <div className="flex-1 rounded-[3px] border p-4 text-[11px] flex items-center" style={{ borderColor: 'var(--ms-border)', color: 'var(--ms-text-muted)' }}>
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
                className="w-56 rounded-[3px] border p-3 flex flex-col gap-2 shrink-0"
                style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium truncate">{track.name}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateLayer(track.id, { solo: !track.solo })}
                      aria-label={`Solo ${track.name}`}
                      aria-pressed={track.solo}
                      className="px-1.5 py-0.5 rounded-[2px] border text-[10px] font-bold cursor-pointer"
                      style={{
                        borderColor: track.solo ? 'var(--ms-accent)' : 'var(--ms-border)',
                        color: track.solo ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                      }}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateLayer(track.id, { muted: !track.muted })}
                      aria-label={`Mute ${track.name}`}
                      aria-pressed={track.muted}
                      className="p-1 rounded-[2px] border cursor-pointer"
                      style={{
                        borderColor: 'var(--ms-border)',
                        color: track.muted ? '#f43f5e' : 'var(--ms-text-muted)',
                      }}
                    >
                      {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div
                  className="relative h-2 rounded-[2px] overflow-hidden"
                  style={{ backgroundColor: 'var(--ms-bg)' }}
                  role="meter"
                  aria-label={`${track.name} level meter`}
                  aria-valuemin={-60}
                  aria-valuemax={0}
                  aria-valuenow={Math.round(
                    20 * Math.log10(Math.max(0.001, trackLevels[track.id] ?? 0)),
                  )}
                >
                  <div
                    className="h-full transition-[width] duration-75"
                    style={{
                      width: meterWidth(trackLevels[track.id] ?? 0),
                      backgroundColor: meterColor(trackLevels[track.id] ?? 0, track.muted),
                    }}
                  />
                  {(trackPeaks.current[track.id] ?? 0) > 0.001 && (
                    <span
                      className="absolute top-0 bottom-0 w-px"
                      style={{
                        left: meterWidth(trackPeaks.current[track.id] ?? 0),
                        backgroundColor: 'var(--ms-text)',
                      }}
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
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

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['audioFadeIn', 'Fade In'],
                      ['audioFadeOut', 'Fade Out'],
                    ] as const
                  ).map(([key, label]) => {
                    const value = track[key] ?? 0;
                    const max = Math.max(0.5, Math.min(3, Math.round(track.duration * 50) / 100));
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                          <span style={{ color: 'var(--ms-text-muted)' }}>{label}</span>
                          <span>{value.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          aria-label={`${track.name} ${label.toLowerCase()}`}
                          min={0}
                          max={max}
                          step={0.1}
                          value={value}
                          onChange={(e) => onUpdateLayer(track.id, { [key]: Number(e.target.value) })}
                          className="w-full accent-violet-500 cursor-pointer"
                        />
                      </div>
                    );
                  })}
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

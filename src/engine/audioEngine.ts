import type { MotionProject } from './types';
import { getActiveAudioTracks } from './audioTimeline';
import { peakLevelFromTimeData } from './audioMeter';

interface ActiveTrack {
  mediaId: string;
  el: HTMLAudioElement;
  src: MediaElementAudioSourceNode;
  gain: GainNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  pan: StereoPannerNode;
  analyser: AnalyserNode;
  buffer: Uint8Array<ArrayBuffer>;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private masterBuffer: Uint8Array<ArrayBuffer> | null = null;
  private active = new Map<string, ActiveTrack>();
  private exportDest: MediaStreamAudioDestinationNode | null = null;

  /**
   * Create and resume the audio context from a user gesture, so a later
   * recording is allowed to play sound.
   */
  prime() {
    const ctx = this.ensureContext();
    if (ctx && ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
    }
  }

  /**
   * Audio-only stream of the master bus (with gain, EQ and pan applied) for
   * MediaRecorder. Call stopExportCapture() when the recording ends.
   */
  startExportCapture(): MediaStream | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;
    this.stopExportCapture();
    try {
      const dest = ctx.createMediaStreamDestination();
      this.masterGain.connect(dest);
      this.exportDest = dest;
      return dest.stream;
    } catch {
      return null;
    }
  }

  stopExportCapture() {
    if (!this.exportDest) return;
    try {
      this.masterGain?.disconnect(this.exportDest);
    } catch {
      // Ignore
    }
    try {
      this.exportDest.stream.getTracks().forEach((track) => track.stop());
    } catch {
      // Ignore
    }
    this.exportDest = null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  dbToGain(db: number): number {
    return Math.pow(10, db / 20);
  }

  /**
   * Reconcile the playing audio with the transport. Safe to call every frame:
   * tracks start, stop, seek and re-gain only when their state changed.
   */
  syncPlayback(project: MotionProject, currentTime: number, isPlaying: boolean) {
    if (!isPlaying) {
      this.stopAll();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    // Let the master fader reach its +12 dB UI maximum (gain 4).
    this.masterGain.gain.setTargetAtTime(
      Math.min(4, this.dbToGain(project.masterGainDb)),
      ctx.currentTime,
      0.03,
    );

    const desired = getActiveAudioTracks(project, currentTime);

    // Stop tracks that left their clip, got muted, or point at new media.
    for (const [layerId, entry] of this.active) {
      const want = desired.find((d) => d.layerId === layerId);
      if (!want || want.mediaId !== entry.mediaId) {
        this.stopTrack(layerId);
      }
    }

    for (const track of desired) {
      let entry = this.active.get(track.layerId);
      if (!entry) {
        entry = this.startTrack(track.layerId, track.mediaId, track.dataUrl, ctx);
        if (!entry) continue;
        this.active.set(track.layerId, entry);
      }

      entry.gain.gain.setTargetAtTime(
        this.dbToGain(track.gainDb) * track.fade,
        ctx.currentTime,
        0.02,
      );
      entry.pan.pan.setTargetAtTime(
        Math.max(-1, Math.min(1, track.pan / 100)),
        ctx.currentTime,
        0.02,
      );
      entry.low.gain.setTargetAtTime(track.eq.lowDb, ctx.currentTime, 0.03);
      entry.mid.gain.setTargetAtTime(track.eq.midDb, ctx.currentTime, 0.03);
      entry.high.gain.setTargetAtTime(track.eq.highDb, ctx.currentTime, 0.03);

      const el = entry.el;
      if (el.readyState >= 1) {
        // Correct drift after a seek, a loop, or a slow frame.
        if (Math.abs(el.currentTime - track.offset) > 0.3) {
          el.currentTime = track.offset;
        }
        if (el.paused) {
          void el.play().catch(() => {});
        }
      }
    }
  }

  private startTrack(
    layerId: string,
    mediaId: string,
    dataUrl: string,
    ctx: AudioContext,
  ): ActiveTrack | undefined {
    if (!this.masterGain || typeof Audio === 'undefined') return undefined;
    try {
      const el = new Audio(dataUrl);
      el.preload = 'auto';
      const src = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 200;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 0.8;
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 4000;
      const pan = ctx.createStereoPanner();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(gain);
      gain.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(analyser);
      analyser.connect(pan);
      pan.connect(this.masterGain);
      void el.play().catch(() => {});
      return {
        mediaId,
        el,
        src,
        gain,
        low,
        mid,
        high,
        pan,
        analyser,
        buffer: new Uint8Array(analyser.fftSize),
      };
    } catch {
      // Unsupported codec or a media element the browser cannot route.
      return undefined;
    }
  }

  private stopTrack(layerId: string) {
    const entry = this.active.get(layerId);
    if (!entry) return;
    try {
      entry.el.pause();
    } catch {
      // Ignore
    }
    try {
      entry.src.disconnect();
      entry.gain.disconnect();
      entry.low.disconnect();
      entry.mid.disconnect();
      entry.high.disconnect();
      entry.analyser.disconnect();
      entry.pan.disconnect();
    } catch {
      // Ignore
    }
    this.active.delete(layerId);
  }

  playTestTone(project: MotionProject) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.masterGain.gain.setValueAtTime(
      Math.min(1.5, this.dbToGain(project.masterGainDb) * 0.2),
      ctx.currentTime,
    );
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.18);
    env.gain.setValueAtTime(0.001, ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + 0.04);
    env.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  }

  getWaveformSamples(outLength = 48): number[] {
    if (!this.analyser) {
      return new Array<number>(outLength).fill(0);
    }
    const buf = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(buf);
    const step = Math.max(1, Math.floor(buf.length / outLength));
    const res: number[] = [];
    for (let i = 0; i < outLength; i++) {
      const sample = (buf[Math.min(buf.length - 1, i * step)] - 128) / 128;
      res.push(sample);
    }
    return res;
  }

  /** Real peak level per playing track, keyed by layer id, 0..1. */
  getTrackMeterLevels(): Record<string, number> {
    const levels: Record<string, number> = {};
    for (const [layerId, entry] of this.active) {
      entry.analyser.getByteTimeDomainData(entry.buffer);
      levels[layerId] = peakLevelFromTimeData(entry.buffer);
    }
    return levels;
  }

  /** Real peak level of the master bus, 0..1. */
  getMasterMeterLevel(): number {
    if (!this.analyser) return 0;
    if (!this.masterBuffer || this.masterBuffer.length !== this.analyser.fftSize) {
      this.masterBuffer = new Uint8Array(this.analyser.fftSize);
    }
    this.analyser.getByteTimeDomainData(this.masterBuffer);
    return peakLevelFromTimeData(this.masterBuffer);
  }

  /** True while a master-bus capture stream is open for recording. */
  isExportCaptureActive(): boolean {
    return this.exportDest !== null;
  }

  /** True when at least one media track is currently sounding. */
  hasActiveTracks(): boolean {
    return this.active.size > 0;
  }

  stopAll() {
    for (const layerId of [...this.active.keys()]) {
      this.stopTrack(layerId);
    }
  }
}

export const studioAudioEngine = new StudioAudioEngine();

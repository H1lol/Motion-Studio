import type { MotionProject } from './types';

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNodes: AudioNode[] = [];
  private audioElements: HTMLAudioElement[] = [];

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

  syncPlayback(project: MotionProject, currentTime: number, isPlaying: boolean) {
    if (!isPlaying) {
      this.stopAll();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(
      Math.min(2, this.dbToGain(project.masterGainDb)),
      ctx.currentTime,
      0.03,
    );

    // Start media audio tracks if not already active
    if (this.audioElements.length === 0) {
      const tracks = project.layers.filter(
        (l) => (l.type === 'audio' || l.type === 'video') && l.visible && !l.muted,
      );
      for (const track of tracks) {
        if (track.mediaId) {
          const asset = project.media.find((m) => m.id === track.mediaId);
          if (asset?.dataUrl && typeof Audio !== 'undefined') {
            try {
              const el = new Audio(asset.dataUrl);
              el.currentTime = Math.max(0, currentTime - track.startTime);
              const src = ctx.createMediaElementSource(el);
              const gain = ctx.createGain();
              gain.gain.value = this.dbToGain(track.audioGainDb ?? 0);
              const panner = ctx.createStereoPanner();
              panner.pan.value = Math.max(-1, Math.min(1, (track.audioPan ?? 0) / 100));
              src.connect(gain);
              gain.connect(panner);
              panner.connect(this.masterGain);
              void el.play().catch(() => {});
              this.audioElements.push(el);
              this.sourceNodes.push(src, gain, panner);
            } catch {
              // Ignore unsupported browser media element errors
            }
          }
        }
      }
    }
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

  stopAll() {
    for (const el of this.audioElements) {
      try {
        el.pause();
      } catch {
        // Ignore
      }
    }
    this.audioElements = [];
    for (const node of this.sourceNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.sourceNodes = [];
  }
}

export const studioAudioEngine = new StudioAudioEngine();

/**
 * Pure Web Audio API tactile foley synthesizer.
 * Zero external MP3 dependencies; produces warm paper, brass, wind, and acoustic chime textures.
 */
class FoleySynth {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private lastTickAt = 0;

  setEnabled(val: boolean): void {
    this.enabled = val;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.45));
    }
    return buffer;
  }

  /** Soft cotton-paper whisper tick on hover */
  playPaperTick(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastTickAt < 75) return;
    this.lastTickAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.045);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650 + Math.random() * 300, t);
    filter.Q.setValueAtTime(2.4, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.028, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }

  /** Subtle brushed-brass mechanical detent click */
  playBrassClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.045);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.055, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  /** Soft stamp press when bulk-painting or toggling status */
  playStampThud(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195, t);
    osc.frequency.exponentialRampToValueAtTime(72, t + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  /** Warm wooden marimba + bell resonance on newly illuminating a territory */
  playIlluminate(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Warm D major 9th pentatonic bloom: D4, F#4, A4, E5
    const freqs = [293.66, 369.99, 440.0, 659.25];
    freqs.forEach((f, idx) => {
      const start = t + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.052 - idx * 0.008, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.15);

      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.2);
    });
  }

  /**
   * Warm cinema chapter curtain cue: soft paper breath + restrained acoustic harmonic bloom
   * + subtle rubber-postmark thump timed to the stamp landing at ~0.42s.
   */
  playChapterCurtain(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. Soft film-curtain breath (filtered paper air)
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.createNoiseBuffer(ctx, 0.42);
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.setValueAtTime(520, t);
    airFilter.frequency.exponentialRampToValueAtTime(1180, t + 0.34);
    airFilter.Q.setValueAtTime(0.95, t);
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, t);
    airGain.gain.linearRampToValueAtTime(0.036, t + 0.08);
    airGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    airSrc.connect(airFilter).connect(airGain).connect(ctx.destination);
    airSrc.start(t);

    // 2. Warm restrained acoustic fifth swell (A3 + E4)
    [220.0, 329.63].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.04);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t + idx * 0.04);
      gain.gain.linearRampToValueAtTime(0.026 - idx * 0.006, t + 0.16);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + idx * 0.04);
      osc.stop(t + 1.1);
    });

    // 3. Crisp rubber arrival postmark thump at ~0.42s
    const stampT = t + 0.42;
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(175, stampT);
    thump.frequency.exponentialRampToValueAtTime(64, stampT + 0.085);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, stampT);
    tg.gain.linearRampToValueAtTime(0.068, stampT + 0.008);
    tg.gain.exponentialRampToValueAtTime(0.0001, stampT + 0.1);
    thump.connect(tg).connect(ctx.destination);
    thump.start(stampT);
    thump.stop(stampT + 0.11);
  }

  /**
   * Quiet, grounded tactile desk foley for Plan A (Gorogoa photo-lift & oak desk slide):
   * Soft cotton-paper glide across oak + a warm subtle wooden frame settle tap.
   */
  playPortalDive(fast = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const scale = fast ? 0.6 : 1;

    // 1. Soft tactile paper-on-oak glide
    const slideDur = 0.28 * scale;
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = this.createNoiseBuffer(ctx, slideDur);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(640, t);
    filter.frequency.linearRampToValueAtTime(1280, t + slideDur * 0.55);
    filter.frequency.linearRampToValueAtTime(520, t + slideDur);
    filter.Q.setValueAtTime(1.1, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.048, t + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + slideDur);
    slideSrc.connect(filter).connect(g).connect(ctx.destination);
    slideSrc.start(t);

    // 2. Subtle warm hardwood frame settle tap as the photo lands in frame
    const landT = t + 0.34 * scale;
    const wood = ctx.createOscillator();
    wood.type = 'sine';
    wood.frequency.setValueAtTime(148, landT);
    wood.frequency.exponentialRampToValueAtTime(68, landT + 0.075);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.0001, landT);
    wg.gain.linearRampToValueAtTime(0.052, landT + 0.008);
    wg.gain.exponentialRampToValueAtTime(0.0001, landT + 0.09);
    wood.connect(wg).connect(ctx.destination);
    wood.start(landT);
    wood.stop(landT + 0.1);
  }

  /** Quiet tactile tuck-back paper slide when returning to map */
  playPortalAscend(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.24);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, t);
    filter.frequency.linearRampToValueAtTime(580, t + 0.22);
    filter.Q.setValueAtTime(1.15, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.042, t + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }

  /** Thick cotton cardstock flip when flipping a frame 180 deg or turning notebook */
  playPageFlip(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.18);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.linearRampToValueAtTime(2100, t + 0.09);
    filter.frequency.linearRampToValueAtTime(700, t + 0.17);
    filter.Q.setValueAtTime(1.2, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.065, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }
}

export const foley = new FoleySynth();

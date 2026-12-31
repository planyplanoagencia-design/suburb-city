import type { WeaponId } from '../types/game';

interface ShotProfile {
  bodyStart: number;
  bodyEnd: number;
  bodyDur: number;
  bodyType: OscillatorType;
  bodyGain: number;
  noiseFreq: number;
  noiseQ: number;
  noiseDur: number;
  noiseGain: number;
  tailFreq: number;
  tailDur: number;
  tailGain: number;
  mechDelay: number;
  mechFreq: number;
}

const MAX_VOICES = 8;

const SHOT_PROFILES: Record<WeaponId, ShotProfile> = {
  m4_suburbio: {
    bodyStart: 240,
    bodyEnd: 68,
    bodyDur: 0.085,
    bodyType: 'triangle',
    bodyGain: 0.42,
    noiseFreq: 1650,
    noiseQ: 1.1,
    noiseDur: 0.095,
    noiseGain: 0.34,
    tailFreq: 620,
    tailDur: 0.14,
    tailGain: 0.12,
    mechDelay: 0,
    mechFreq: 0,
  },
  ak_chambers: {
    bodyStart: 185,
    bodyEnd: 46,
    bodyDur: 0.125,
    bodyType: 'sawtooth',
    bodyGain: 0.46,
    noiseFreq: 1050,
    noiseQ: 0.9,
    noiseDur: 0.13,
    noiseGain: 0.4,
    tailFreq: 420,
    tailDur: 0.18,
    tailGain: 0.16,
    mechDelay: 0,
    mechFreq: 0,
  },
  mp40_barrio: {
    bodyStart: 310,
    bodyEnd: 110,
    bodyDur: 0.055,
    bodyType: 'square',
    bodyGain: 0.28,
    noiseFreq: 2150,
    noiseQ: 1.5,
    noiseDur: 0.065,
    noiseGain: 0.3,
    tailFreq: 950,
    tailDur: 0.09,
    tailGain: 0.09,
    mechDelay: 0,
    mechFreq: 0,
  },
  m1887_20: {
    bodyStart: 145,
    bodyEnd: 36,
    bodyDur: 0.17,
    bodyType: 'sawtooth',
    bodyGain: 0.56,
    noiseFreq: 760,
    noiseQ: 0.7,
    noiseDur: 0.19,
    noiseGain: 0.48,
    tailFreq: 310,
    tailDur: 0.24,
    tailGain: 0.2,
    mechDelay: 0.18,
    mechFreq: 520,
  },
  awm_estero: {
    bodyStart: 220,
    bodyEnd: 40,
    bodyDur: 0.19,
    bodyType: 'sawtooth',
    bodyGain: 0.52,
    noiseFreq: 1450,
    noiseQ: 0.8,
    noiseDur: 0.22,
    noiseGain: 0.46,
    tailFreq: 480,
    tailDur: 0.3,
    tailGain: 0.22,
    mechDelay: 0.26,
    mechFreq: 860,
  },
};

/**
 * Síntesis de audio Web Audio por arma:
 * - Golpe grave + ruido filtrado + cola corta, pasado por compresor suave.
 * - Buffer de ruido creado una sola vez por AudioContext.
 * - Límite estricto de 8 sonidos simultáneos.
 */
export class WeaponSounds {
  private cachedCtx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeVoices = 0;

  constructor(private readonly getContext: () => AudioContext | null) {}

  private ensureAudio(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
    const ctx = this.getContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (this.cachedCtx !== ctx) {
      this.cachedCtx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, ctx.currentTime);
      comp.knee.setValueAtTime(18, ctx.currentTime);
      comp.ratio.setValueAtTime(6, ctx.currentTime);
      comp.attack.setValueAtTime(0.003, ctx.currentTime);
      comp.release.setValueAtTime(0.14, ctx.currentTime);
      comp.connect(ctx.destination);
      this.compressor = comp;

      // Buffer de ruido blanco reutilizable (0.4 s) creado una sola vez
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.4));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
      this.activeVoices = 0;
    }

    if (!this.compressor || !this.noiseBuffer) return null;
    return { ctx, out: this.compressor, noise: this.noiseBuffer };
  }

  private claimVoice(): boolean {
    if (this.activeVoices >= MAX_VOICES) return false;
    this.activeVoices++;
    return true;
  }

  private releaseVoice(): void {
    this.activeVoices = Math.max(0, this.activeVoices - 1);
  }

  private playTone(
    ctx: AudioContext,
    out: AudioNode,
    startTime: number,
    fStart: number,
    fEnd: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    trackVoice: boolean,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, fStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, fEnd), startTime + dur);

    gain.gain.setValueAtTime(Math.max(0.001, vol), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    osc.connect(gain);
    gain.connect(out);
    if (trackVoice) {
      osc.onended = () => this.releaseVoice();
    }
    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);
  }

  private playNoise(
    ctx: AudioContext,
    out: AudioNode,
    noise: AudioBuffer,
    startTime: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    dur: number,
    vol: number,
    trackVoice: boolean,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = noise;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, vol), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    if (trackVoice) {
      src.onended = () => this.releaseVoice();
    }
    src.start(startTime, 0, Math.min(dur + 0.01, noise.duration));
  }

  public shot(id: WeaponId, volume: number): void {
    const vol = Math.max(0, Math.min(1, volume));
    if (vol <= 0.01) return;
    const audio = this.ensureAudio();
    if (!audio || !this.claimVoice()) return;

    const { ctx, out, noise } = audio;
    const p = SHOT_PROFILES[id];
    const now = ctx.currentTime;

    // 1. Golpe grave (cuerpo del disparo)
    this.playTone(ctx, out, now, p.bodyStart, p.bodyEnd, p.bodyDur, p.bodyType, p.bodyGain * vol, false);

    // 2. Ruido filtrado (ataque del cañón)
    this.playNoise(ctx, out, noise, now, 'bandpass', p.noiseFreq, p.noiseQ, p.noiseDur, p.noiseGain * vol, false);

    // 3. Cola corta (eco urbano de calle, libera el slot de voz al terminar)
    this.playNoise(ctx, out, noise, now + 0.02, 'lowpass', p.tailFreq, 0.7, p.tailDur, p.tailGain * vol, true);

    // 4. Detalle mecánico en palanca (M1887) o cerrojo (AWM)
    if (p.mechDelay > 0) {
      this.playTone(ctx, out, now + p.mechDelay, p.mechFreq, p.mechFreq * 1.35, 0.055, 'triangle', 0.14 * vol, false);
    }
  }

  /** Explosión: golpe grave, estallido y cola; `kind` cambia el carácter */
  public blast(kind: 'granada' | 'cegadora', volume: number): void {
    const audio = this.ensureAudio();
    if (!audio || volume < 0.02 || !this.claimVoice()) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    if (kind === 'granada') {
      this.playTone(ctx, out, now, 130, 28, 0.5, 'sine', 0.9 * volume, false);
      this.playNoise(ctx, out, noise, now, 'lowpass', 1500, 0.6, 0.3, 0.8 * volume, false);
      this.playNoise(ctx, out, noise, now + 0.06, 'lowpass', 340, 0.6, 0.85, 0.6 * volume, false);
      this.playNoise(ctx, out, noise, now + 0.38, 'bandpass', 2600, 1.4, 0.35, 0.09 * volume, true); // tierra que cae
    } else {
      this.playNoise(ctx, out, noise, now, 'highpass', 2400, 0.7, 0.12, 0.6 * volume, false);
      this.playTone(ctx, out, now, 3100, 2900, 0.7, 'sine', 0.05 * volume, true);
    }
  }

  /** Bala que pasa cerca */
  public whizz(): void {
    const audio = this.ensureAudio();
    if (!audio || !this.claimVoice()) return;
    this.playNoise(audio.ctx, audio.out, audio.noise, audio.ctx.currentTime, 'bandpass', 3400, 5, 0.09, 0.16, true);
  }

  public reload(id: WeaponId): void {
    const audio = this.ensureAudio();
    if (!audio || !this.claimVoice()) return;

    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;

    if (id === 'm1887_20') {
      // Carga doble de cartuchos + cierre de palanca
      this.playTone(ctx, out, now, 340, 240, 0.06, 'triangle', 0.14, false);
      this.playTone(ctx, out, now + 0.16, 420, 310, 0.06, 'triangle', 0.14, false);
      this.playTone(ctx, out, now + 0.34, 520, 760, 0.08, 'sine', 0.16, true);
    } else if (id === 'awm_estero') {
      // Cargador pesado + cerrojo metálico
      this.playTone(ctx, out, now, 220, 150, 0.08, 'square', 0.11, false);
      this.playNoise(ctx, out, noise, now + 0.18, 'bandpass', 1800, 2.2, 0.07, 0.14, false);
      this.playTone(ctx, out, now + 0.3, 620, 920, 0.09, 'triangle', 0.16, true);
    } else if (id === 'mp40_barrio') {
      // Clic rápido y ágil de SMG
      this.playTone(ctx, out, now, 480, 320, 0.05, 'triangle', 0.12, false);
      this.playTone(ctx, out, now + 0.13, 560, 820, 0.06, 'triangle', 0.14, true);
    } else {
      // AR (M4 / AK): sacar cargador, encajar y cargar
      const base = id === 'ak_chambers' ? 270 : 350;
      this.playTone(ctx, out, now, base, base * 0.65, 0.065, 'square', 0.09, false);
      this.playTone(ctx, out, now + 0.16, base * 1.25, base * 1.75, 0.075, 'triangle', 0.14, true);
    }
  }

  public empty(): void {
    const audio = this.ensureAudio();
    if (!audio || !this.claimVoice()) return;
    const { ctx, out } = audio;
    this.playTone(ctx, out, ctx.currentTime, 920, 420, 0.032, 'triangle', 0.14, true);
  }

  public hit(headshot: boolean): void {
    const audio = this.ensureAudio();
    if (!audio || !this.claimVoice()) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    if (headshot) {
      // Doble timbre brillante y divertido (estilo Free Fire Headshot)
      this.playTone(ctx, out, now, 1180, 1580, 0.075, 'sine', 0.22, false);
      this.playTone(ctx, out, now + 0.055, 1680, 2120, 0.11, 'triangle', 0.2, true);
    } else {
      // Golpe limpio no estridente
      this.playTone(ctx, out, now, 640, 380, 0.048, 'triangle', 0.16, true);
    }
  }
}

import { WeaponDef } from '../types/game';

class SoundFXManager {
  private ctx: AudioContext | null = null;

  private ensure(): AudioContext | null {
    try {
      if (!this.ctx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        this.ctx = new Ctx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public getContext(): AudioContext | null {
    return this.ensure();
  }

  private tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
  ): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  public playShot(category: WeaponDef['category']): void {
    if (category === 'SMG') {
      this.tone(560, 160, 0.05, 'square', 0.065);
    } else if (category === 'SG') {
      this.tone(190, 48, 0.14, 'sawtooth', 0.14);
      this.tone(420, 90, 0.08, 'square', 0.08);
    } else if (category === 'SR') {
      this.tone(720, 95, 0.22, 'sawtooth', 0.15);
      this.tone(1200, 280, 0.09, 'triangle', 0.09);
    } else {
      // AR
      this.tone(410, 120, 0.075, 'sawtooth', 0.085);
    }
  }

  public playHit(headshot: boolean): void {
    if (headshot) {
      // Doble "ding" agudo estilo Free Fire Headshot!
      this.tone(1240, 1620, 0.08, 'sine', 0.16);
      this.tone(1760, 2100, 0.11, 'triangle', 0.14, 0.055);
    } else {
      this.tone(680, 420, 0.045, 'triangle', 0.11);
    }
  }

  public playElimination(): void {
    this.tone(523, 784, 0.1, 'triangle', 0.14);
    this.tone(784, 1046, 0.16, 'sine', 0.15, 0.08);
  }

  public playGlooWall(): void {
    this.tone(240, 580, 0.14, 'sine', 0.14);
    this.tone(140, 75, 0.18, 'triangle', 0.13, 0.04);
  }

  public playLoot(): void {
    this.tone(580, 880, 0.08, 'triangle', 0.11);
  }

  public playReload(): void {
    this.tone(320, 220, 0.06, 'square', 0.06);
    this.tone(440, 620, 0.07, 'square', 0.07, 0.12);
  }

  public playMedkit(): void {
    this.tone(440, 660, 0.18, 'sine', 0.1);
    this.tone(660, 880, 0.2, 'sine', 0.1, 0.14);
  }

  public playPlaneJump(): void {
    this.tone(360, 140, 0.28, 'sine', 0.12);
  }

  public playSlide(): void {
    this.tone(240, 95, 0.18, 'triangle', 0.085);
  }

  public playDoubleJump(): void {
    this.tone(320, 780, 0.14, 'sine', 0.13);
    this.tone(540, 1080, 0.12, 'triangle', 0.1, 0.04);
  }

  public playDash(): void {
    this.tone(680, 220, 0.16, 'sawtooth', 0.12);
    this.tone(920, 420, 0.14, 'sine', 0.1, 0.02);
  }

  public playSlam(): void {
    this.tone(175, 38, 0.28, 'sawtooth', 0.18);
    this.tone(420, 90, 0.18, 'triangle', 0.14, 0.03);
  }

  /** Claxon clásico "pi-pí" de Tricimoto de Guayaquil al subir el equipo */
  public playHorn(): void {
    this.tone(540, 520, 0.09, 'sawtooth', 0.11, 0);
    this.tone(680, 660, 0.11, 'sawtooth', 0.11, 0.13);
  }

  public playThrow(): void {
    this.tone(260, 520, 0.09, 'sine', 0.09);
  }

  public playSplash(heavy = false): void {
    this.tone(heavy ? 180 : 320, 60, heavy ? 0.22 : 0.15, 'sawtooth', heavy ? 0.14 : 0.11);
    this.tone(heavy ? 540 : 780, 190, 0.12, 'triangle', 0.1, 0.03);
  }

  public playSmoke(): void {
    this.tone(380, 120, 0.34, 'sine', 0.09);
  }

  public playBooyah(): void {
    this.tone(523, 523, 0.14, 'triangle', 0.15, 0);
    this.tone(659, 659, 0.14, 'triangle', 0.15, 0.13);
    this.tone(784, 784, 0.14, 'triangle', 0.15, 0.26);
    this.tone(1046, 1046, 0.35, 'triangle', 0.18, 0.39);
  }
}

export const soundFX = new SoundFXManager();

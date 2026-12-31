import type { GunId, WeaponId } from '../types/game';

interface Point {
  x: number;
  y: number;
  z: number;
}

const RATE = 32000;
const TAU = Math.PI * 2;
type Wave = Float32Array;

// ===== Piezas con las que se arma cada sonido =====

/** Ruido que se va apagando: el filtro baja de `f0` a `f1` junto con el volumen, como el aire de un estallido */
function hiss(w: Wave, t0: number, vol: number, decay: number, f0: number, f1: number, low = 0, attack = 0): void {
  let a = 0;
  let b = 0;
  let base = 0;
  const kl = Math.min(1, (TAU * low) / RATE);
  const fade = Math.exp(-1 / (decay * RATE));
  let env = 1;
  for (let i = Math.floor(t0 * RATE), n = 0; i < w.length && env > 0.001; i++, n++) {
    const f = f1 + (f0 - f1) * env;
    const k = Math.min(1, (TAU * f) / RATE);
    a += k * (Math.random() * 2 - 1 - a);
    b += k * (a - b);
    base += kl * (b - base);
    const rise = attack > 0 ? Math.min(1, n / (attack * RATE)) : 1;
    w[i] += (b - base) * env * rise * vol * Math.sqrt(6000 / f);
    if (rise >= 1) env *= fade;
  }
}

/** Golpe de presión: grave que cae de tono */
function thump(w: Wave, t0: number, vol: number, freq: number, decay: number): void {
  let phase = 0;
  for (let i = Math.floor(t0 * RATE), n = 0; i < w.length; i++, n++) {
    const t = n / RATE;
    const env = Math.exp(-t / decay);
    if (env < 0.001) break;
    phase += (TAU * freq * (1 + 2.2 * Math.exp(-t / 0.018))) / RATE;
    w[i] += Math.sin(phase) * env * vol * Math.min(1, n / 24);
  }
}

/** Metal, madera o vidrio: varias notas que no armonizan entre sí */
function ring(w: Wave, t0: number, vol: number, notes: readonly number[], decay: number): void {
  notes.forEach((f, k) => {
    const start = Math.floor(t0 * RATE);
    const d = decay / (1 + k * 0.5);
    for (let i = start; i < w.length; i++) {
      const t = (i - start) / RATE;
      const env = Math.exp(-t / d);
      if (env < 0.002) break;
      w[i] += (Math.sin(TAU * f * t) * env * vol) / (k + 1);
    }
  });
}

/** Pieza mecánica pequeña: cargador, cerrojo, palanca */
function click(w: Wave, t0: number, vol: number, f: number): void {
  hiss(w, t0, vol, 0.006, 9000, 3000, 1200);
  ring(w, t0, vol * 0.35, [f, f * 1.63, f * 2.71], 0.022);
}

/** Rebote en las fachadas de la calle: cada vuelta regresa más opaca */
function street(w: Wave, vol: number): void {
  for (const [delay, k] of [[0.043, 0.45], [0.071, 0.36], [0.127, 0.3]]) {
    const d = Math.floor(delay * RATE);
    let lp = 0;
    for (let i = d; i < w.length; i++) {
      lp += k * (w[i - d] - lp);
      w[i] += lp * vol;
    }
  }
}

/** Garganta: pulsos graves e irregulares que resuenan en dos cavidades, como una voz sin palabras */
function throat(w: Wave, t0: number, dur: number, vol: number, f0: number, f1: number, mouth: number): void {
  let phase = 0;
  let rough = 1;
  const s = [0, 0, 0, 0];
  const n = Math.floor(dur * RATE);
  for (let i = 0; i < n && t0 * RATE + i < w.length; i++) {
    const k = i / n;
    phase += ((f0 + (f1 - f0) * k) * rough) / RATE;
    if (phase >= 1) {
      phase -= 1;
      rough = 0.75 + Math.random() * 0.5;
    }
    const src = (1 - phase) ** 3 * 2 - 0.5 + (Math.random() - 0.5) * 0.5;
    let out = 0;
    for (const [j, f, q] of [[0, mouth * (0.8 + 0.5 * Math.sin(k * Math.PI)), 0.09], [2, mouth * 2.7, 0.14]]) {
      const g = 2 * Math.sin((Math.PI * f) / RATE);
      s[j] += g * s[j + 1];
      s[j + 1] += g * (src - s[j] - q * s[j + 1]);
      out += s[j + 1];
    }
    w[Math.floor(t0 * RATE) + i] += out * vol * Math.sin(Math.PI * Math.min(1, k * 1.15) ** 0.6);
  }
}

function make(secs: number, build: (w: Wave) => void, drive = 1): AudioBuffer {
  const w = new Float32Array(Math.floor(secs * RATE));
  build(w);
  let peak = 0.001;
  for (const v of w) peak = Math.max(peak, Math.abs(v));
  const norm = Math.tanh(drive);
  const out = w.length * 0.8;
  for (let i = 0; i < w.length; i++) {
    const tail = i > out ? (w.length - i) / (w.length - out) : 1;
    w[i] = (Math.tanh((w[i] / peak) * drive) / norm) * 0.9 * tail;
  }
  const buffer = new AudioBuffer({ length: w.length, sampleRate: RATE });
  buffer.getChannelData(0).set(w);
  return buffer;
}

/** [duración, brillo del estallido, cola del estallido, grave, cola del grave, eco, cerrojo o palanca después del tiro] */
const GUNS: Record<GunId, readonly [number, number, number, number, number, number, number]> = {
  m4_suburbio: [0.75, 9500, 0.042, 105, 0.055, 0.42, 0],
  ak_chambers: [0.85, 7000, 0.06, 78, 0.085, 0.48, 0],
  mp40_barrio: [0.5, 8000, 0.028, 135, 0.04, 0.34, 0],
  m1887_20: [1.1, 5200, 0.1, 58, 0.14, 0.5, 0.42],
  awm_estero: [1.5, 11000, 0.11, 48, 0.17, 0.58, 0.55],
  aguacero: [0.8, 6200, 0.055, 88, 0.075, 0.46, 0],
  centella: [0.95, 8200, 0.07, 72, 0.1, 0.5, 0],
  manglar: [1.2, 9800, 0.085, 60, 0.12, 0.56, 0],
};

const gun = (id: GunId) => (): AudioBuffer => {
  const [secs, bright, crack, low, boom, echo, bolt] = GUNS[id];
  return make(secs, (w) => {
    hiss(w, 0, 1.1, 0.0025, 14000, 9000, 900); // chasquido de la bala
    hiss(w, 0.001, 1, crack, bright, 500, 120);
    thump(w, 0, 0.95, low, boom);
    street(w, echo);
    if (bolt === 0) click(w, 0.045, 0.1, 2100);
    else {
      click(w, bolt, 0.13, 1500);
      click(w, bolt + 0.13, 0.16, 1150);
    }
  }, 2.2);
};

const RECIPES = {
  granada: () => make(2.6, (w) => {
    hiss(w, 0, 1, 0.004, 14000, 6000);
    hiss(w, 0, 1, 0.22, 5000, 130);
    thump(w, 0, 1.2, 36, 0.42);
    hiss(w, 0.05, 0.6, 0.6, 420, 70);
    street(w, 0.5);
    for (let i = 0; i < 26; i++) hiss(w, 0.35 + Math.random() * 1.4, 0.02 + Math.random() * 0.05, 0.012, 5000, 1800, 500); // cascajo
  }, 2.6),
  cegadora: () => make(1.6, (w) => {
    hiss(w, 0, 1.2, 0.03, 15000, 3000, 700);
    thump(w, 0, 0.5, 110, 0.05);
    street(w, 0.45);
    ring(w, 0.02, 0.09, [3150, 3420], 0.6);
  }, 1.8),
  humo: () => make(1.5, (w) => {
    click(w, 0, 0.5, 900);
    hiss(w, 0.03, 0.6, 0.45, 5200, 2200, 900, 0.12);
  }),
  agua: () => make(0.6, (w) => {
    hiss(w, 0, 1, 0.06, 3800, 500, 150);
    thump(w, 0, 0.4, 170, 0.04);
    for (let i = 0; i < 12; i++) ring(w, 0.06 + Math.random() * 0.35, 0.06, [700 + Math.random() * 1300], 0.012);
  }),
  paso: () => make(0.16, (w) => {
    // Suela de goma: apoyo blando y un roce apenas; sin el chasquido agudo de antes
    hiss(w, 0, 0.5, 0.022, 520 + Math.random() * 160, 160, 60, 0.007);
    thump(w, 0.004, 0.5, 62, 0.03);
    hiss(w, 0.045, 0.1, 0.03, 1500, 700, 300, 0.02);
  }),
  zinc: () => make(0.3, (w) => {
    hiss(w, 0, 0.6, 0.012, 2500, 400);
    ring(w, 0, 0.6, [212 + Math.random() * 40, 371, 598, 934, 1420], 0.07);
  }),
  pared: () => make(0.4, (w) => {
    hiss(w, 0, 1, 0.012, 9000, 1500, 400);
    thump(w, 0, 0.3, 240, 0.015);
    for (let i = 0; i < 7; i++) hiss(w, 0.03 + Math.random() * 0.25, 0.05 + Math.random() * 0.1, 0.006, 7000, 2500, 1200);
  }),
  suelo: () => make(0.3, (w) => {
    hiss(w, 0, 1, 0.03, 2600, 250);
    hiss(w, 0.03, 0.25, 0.05, 5200, 2500, 1200, 0.02);
  }),
  metal: () => make(0.6, (w) => {
    const f = 1500 + Math.random() * 900;
    hiss(w, 0, 0.7, 0.006, 12000, 5000, 1500);
    ring(w, 0, 0.6, [f, f * 1.47, f * 2.09, f * 2.83], 0.11);
  }),
  zumbido: () => make(0.22, (w) => {
    hiss(w, 0, 1, 0.003, 14000, 8000, 2500);
    hiss(w, 0.004, 0.5, 0.045, 7500, 1800, 1400);
  }),
  sacar: () => make(0.4, (w) => {
    click(w, 0, 0.6, 1250);
    hiss(w, 0.05, 0.2, 0.05, 4200, 1800, 900, 0.03);
    click(w, 0.26, 0.4, 820);
  }),
  cargar: () => make(0.4, (w) => {
    click(w, 0, 0.7, 980);
    click(w, 0.13, 0.5, 1700);
    click(w, 0.21, 0.9, 1320);
  }),
  vacio: () => make(0.08, (w) => click(w, 0, 1, 2300)),
  aire: () => make(0.5, (w) => hiss(w, 0, 1, 0.09, 2600, 500, 250, 0.07)),
  raspar: () => make(0.6, (w) => hiss(w, 0, 1, 0.14, 3200, 700, 350, 0.03)),
  caida: () => make(1, (w) => {
    hiss(w, 0, 1, 0.09, 2200, 120);
    thump(w, 0, 1.1, 44, 0.16);
    street(w, 0.35);
  }, 2),
  venda: () => make(0.7, (w) => {
    for (const t of [0, 0.17, 0.36]) hiss(w, t, 0.7, 0.04, 6000, 2600, 1100, 0.03);
  }),
  /** Plancha de zinc que se planta o se cae: golpe y tembleque */
  lata: () => make(0.9, (w) => {
    thump(w, 0, 0.6, 110, 0.03);
    for (let i = 0; i < 4; i++) {
      hiss(w, i * 0.07, 0.5 / (i + 1), 0.02, 5000, 700);
      ring(w, i * 0.07, 0.5 / (i + 1), [148, 233, 371, 612, 987, 1530], 0.16);
    }
  }),
  // Hacheros
  grunido: () => make(1.7, (w) => {
    const f = 58 + Math.random() * 26;
    throat(w, 0, 1.1 + Math.random() * 0.4, 1, f * 1.25, f * 0.7, 420 + Math.random() * 160);
    street(w, 0.3);
  }, 1.8),
  zarpazo: () => make(0.8, (w) => {
    throat(w, 0, 0.55, 1, 190, 85, 950);
    hiss(w, 0.02, 0.6, 0.05, 4200, 900, 500, 0.03);
    thump(w, 0.12, 0.8, 95, 0.05);
  }, 2.4),
  deshecho: () => make(1.4, (w) => {
    throat(w, 0, 0.9, 1, 130, 34, 620);
    hiss(w, 0.1, 0.5, 0.3, 2600, 300, 120, 0.12);
  }, 1.6),
  m4_suburbio: gun('m4_suburbio'),
  ak_chambers: gun('ak_chambers'),
  mp40_barrio: gun('mp40_barrio'),
  m1887_20: gun('m1887_20'),
  awm_estero: gun('awm_estero'),
  aguacero: gun('aguacero'),
  centella: gun('centella'),
  manglar: gun('manglar'),
  cuchillo: () => make(0.35, (w) => {
    hiss(w, 0, 1, 0.05, 6500, 1400, 700, 0.04);
    ring(w, 0.03, 0.12, [4100, 5300], 0.06);
  }),
  rompelatas: () => make(1.5, (w) => {
    thump(w, 0, 0.9, 62, 0.09);
    hiss(w, 0, 0.8, 0.05, 3200, 500, 90);
    hiss(w, 0.06, 0.75, 0.32, 5200, 700, 260, 0.05); // el cohete se aleja
    street(w, 0.4);
  }, 1.8),
};

export type Sound = keyof typeof RECIPES;
/** Los que se repiten seguido tienen varias versiones: el oído nota la copia exacta */
const TAKES: Partial<Record<Sound, number>> = { grunido: 4, paso: 5, zinc: 3, pared: 3, m4_suburbio: 3, ak_chambers: 3, mp40_barrio: 3 };
const MAX_VOICES = 22;

/**
 * Todo el audio del juego, hecho por código: no se descarga ningún archivo.
 * Cada sonido se calcula una sola vez y luego se reproduce como una grabación, que cuesta muy poco.
 */
class SoundFXManager {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private steps!: GainNode;
  private master!: GainNode;
  private muffle!: BiquadFilterNode;
  private readonly bank = new Map<Sound, AudioBuffer[]>();
  private voices = 0;
  private volume = 1;
  private stepVolume = 1;
  private readonly ear = { x: 0, y: 0, z: 0, yaw: 0 };
  /** ¿Hay una pared entre el oído y ese punto? */
  public blocked: ((p: Point) => boolean) | null = null;

  private ensure(): AudioContext | null {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        const ctx = new Ctx();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.ratio.value = 5;
        comp.attack.value = 0.002;
        comp.release.value = 0.16;
        this.master = ctx.createGain();
        this.muffle = ctx.createBiquadFilter();
        this.muffle.frequency.value = 20000;
        this.out = ctx.createGain();
        this.steps = ctx.createGain();
        this.out.connect(this.muffle);
        this.steps.connect(this.muffle);
        this.muffle.connect(comp).connect(this.master).connect(ctx.destination);
        this.ctx = ctx;
        this.applyVolume();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private applyVolume(): void {
    if (!this.ctx) return;
    this.master.gain.value = this.volume;
    this.steps.gain.value = this.stepVolume;
  }

  public setVolume(all: number, steps: number): void {
    this.volume = all;
    this.stepVolume = steps;
    this.applyVolume();
  }

  /** Prepara los sonidos de a uno mientras se está en el menú, para que la partida no se trabe */
  public warm(): void {
    const names = Object.keys(RECIPES) as Sound[];
    const next = () => {
      const name = names.find((n) => (this.bank.get(n)?.length ?? 0) < (TAKES[n] ?? 1));
      if (!name) return;
      this.render(name);
      setTimeout(next, 40);
    };
    setTimeout(next, 600);
  }

  private render(name: Sound): AudioBuffer {
    const list = this.bank.get(name) ?? [];
    const buffer = RECIPES[name]();
    list.push(buffer);
    this.bank.set(name, list);
    return buffer;
  }

  public listen(p: Point, yaw: number): void {
    this.ear.x = p.x;
    this.ear.y = p.y;
    this.ear.z = p.z;
    this.ear.yaw = yaw;
  }

  /**
   * Reproduce un sonido. Con `at` suena desde ese lugar: lado, distancia, retraso del sonido
   * al viajar, y más opaco si está lejos, detrás del jugador o al otro lado de una pared.
   */
  private play(name: Sound, vol: number, at?: Point | null, near = 12, step = false): void {
    let gain = vol;
    let pan = 0;
    let bright = 20000;
    let delay = 0;
    if (at) {
      const dx = at.x - this.ear.x;
      const dz = at.z - this.ear.z;
      const d = Math.hypot(dx, at.y - this.ear.y, dz);
      gain *= near / (near + Math.max(0, d - 2)) * Math.max(0, 1 - d / (near * 9));
      if (gain < 0.012) return;
      const { yaw } = this.ear;
      pan = ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, d)) * Math.min(1, d / 3) * 0.9;
      bright = 600 + 17000 * Math.exp(-d / 34);
      if (-dx * Math.sin(yaw) - dz * Math.cos(yaw) < 0) bright *= 0.6;
      if (d > 3 && this.blocked?.(at)) {
        bright = Math.min(bright * 0.35, 1500);
        gain *= 0.65;
      }
      delay = d / 343;
    }
    const ctx = this.ensure();
    if (!ctx || ctx.state === 'closed' || this.voices >= (step ? MAX_VOICES - 8 : MAX_VOICES)) return;
    const takes = this.bank.get(name) ?? [this.render(name)];
    const src = ctx.createBufferSource();
    src.buffer = takes[Math.floor(Math.random() * takes.length)];
    src.playbackRate.value = 0.95 + Math.random() * 0.1;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node: AudioNode = src;
    if (bright < 15000) {
      const f = ctx.createBiquadFilter();
      f.frequency.value = bright;
      node = node.connect(f);
    }
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(g).connect(step ? this.steps : this.out);
    this.voices++;
    src.onended = () => this.voices--;
    src.start(ctx.currentTime + delay);
  }

  /** Nota simple para avisos del juego */
  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, vol: number, delay = 0): void {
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
    osc.connect(gain).connect(this.out);
    osc.start(now);
    osc.stop(now + dur);
  }

  // ===== Combate =====

  /** Sin `at` es el arma propia */
  public shot(id: WeaponId, at?: Point): void {
    this.play(id, at ? 0.8 : 0.62, at, 13);
  }

  public blast(kind: 'granada' | 'cegadora', at: Point): void {
    this.play(kind, 1, at, 22);
    const d = Math.hypot(at.x - this.ear.x, at.z - this.ear.z);
    if (kind !== 'granada' || d > 12 || !this.ctx) return;
    // Tan cerca que el oído queda tapado un momento
    const now = this.ctx.currentTime;
    const f = this.muffle.frequency;
    f.cancelScheduledValues(now);
    f.setValueAtTime(500 + d * 120, now + 0.12);
    f.exponentialRampToValueAtTime(20000, now + 1.7);
  }

  public whizz(at: Point): void {
    this.play('zumbido', 0.55, at);
  }

  /** Lo que se oye depende de lo que golpeó la bala */
  public impact(kind: 'pared' | 'suelo' | 'metal', at: Point): void {
    this.play(kind, 0.4, at, 7);
  }

  public step(at: Point | null, roof: boolean, vol: number): void {
    this.play(roof ? 'zinc' : 'paso', roof ? vol * 0.6 : vol, at, 7, true);
  }

  public zombie(kind: 'grunido' | 'zarpazo' | 'deshecho', at: Point): void {
    this.play(kind, kind === 'grunido' ? 0.75 : 0.6, at, 9);
  }

  public reload(done: boolean): void {
    this.play(done ? 'cargar' : 'sacar', 0.34);
  }

  public empty(): void {
    this.play('vacio', 0.3);
  }

  /** Aviso de acierto: no es realista a propósito, tiene que distinguirse entre los disparos */
  public hit(headshot: boolean): void {
    if (headshot) {
      this.tone(1180, 1580, 0.075, 'sine', 0.2);
      this.tone(1680, 2120, 0.11, 'triangle', 0.18, 0.055);
    } else this.tone(640, 380, 0.048, 'triangle', 0.16);
  }

  public playElimination(): void {
    this.tone(523, 784, 0.1, 'triangle', 0.14);
    this.tone(784, 1046, 0.16, 'sine', 0.15, 0.08);
  }

  // ===== Acciones =====

  public playGlooWall(at?: Point): void {
    this.play('lata', 0.45, at);
  }

  public playLoot(): void {
    this.play('sacar', 0.16);
    this.tone(580, 880, 0.08, 'triangle', 0.08);
  }

  public playMedkit(): void {
    this.play('venda', 0.35);
    this.tone(440, 660, 0.18, 'sine', 0.08, 0.3);
    this.tone(660, 880, 0.2, 'sine', 0.08, 0.44);
  }

  public playPlaneJump(): void {
    this.play('aire', 0.5);
  }

  public playSlide(): void {
    this.play('raspar', 0.3);
  }

  public playDoubleJump(): void {
    this.play('aire', 0.32);
  }

  public playDash(): void {
    this.play('aire', 0.5);
  }

  public playSlam(): void {
    this.play('caida', 0.7);
  }

  /** Claxon clásico "pi-pí" de Tricimoto de Guayaquil al subir el equipo */
  public playHorn(): void {
    for (const t of [0, 0.15]) {
      this.tone(415, 412, 0.1, 'sawtooth', 0.09, t);
      this.tone(523, 520, 0.1, 'sawtooth', 0.09, t);
    }
  }

  public playThrow(at?: Point): void {
    this.play('aire', 0.2, at);
  }

  public playSplash(at: Point): void {
    this.play('agua', 0.7, at);
  }

  public playSmoke(at: Point): void {
    this.play('humo', 0.6, at);
  }

  public playBooyah(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.14, 'triangle', 0.15, i * 0.13));
    this.tone(1046, 1046, 0.35, 'triangle', 0.18, 0.39);
  }
}

export const soundFX = new SoundFXManager();

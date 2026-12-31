import type { WeaponDef, WeaponId } from '../types/game';

export interface Stance {
  aiming: boolean;
  crouching: boolean;
  prone: boolean;
  moving: boolean;
  sprinting: boolean;
  airborne: boolean;
}

/** Patrón determinístico por arma: [pitchKickRad, yawDriftRad]. Positivo pitch = sube la mira. */
interface HandlingProfile {
  pattern: readonly (readonly [number, number])[];
  spreadPerShot: number;
  spreadCap: number;
  spreadRecovery: number;
  crosshairMax: number;
  recoilStiffness: number;
  aimMul: number;
  crouchMul: number;
  proneMul: number;
  moveMul: number;
  sprintMul: number;
  airMul: number;
  firstShotMul: readonly [number, number, number];
}

const DEG = Math.PI / 180;
const p = (pitchDeg: number, yawDeg: number): readonly [number, number] => [pitchDeg * DEG, yawDeg * DEG];

const PROFILES: Partial<Record<WeaponId, HandlingProfile>> = {
  m4_suburbio: {
    // Estable y controlable en ráfagas medias
    pattern: [
      p(0.55, 0.1), p(0.68, -0.14), p(0.74, 0.18), p(0.8, -0.22),
      p(0.86, 0.25), p(0.92, -0.26), p(0.98, 0.28), p(1.02, -0.28),
      p(1.05, 0.3), p(1.08, -0.32), p(1.12, 0.34), p(1.15, -0.35),
    ],
    spreadPerShot: 0.007,
    spreadCap: 0.065,
    spreadRecovery: 0.14,
    crosshairMax: 0.085,
    recoilStiffness: 145,
    aimMul: 0.45,
    crouchMul: 0.75,
    proneMul: 0.62,
    moveMul: 1.25,
    sprintMul: 1.7,
    airMul: 1.35,
    firstShotMul: [0.3, 0.55, 0.8],
  },
  ak_chambers: {
    // Patada fuerte con desvío lateral marcado pero aprendible
    pattern: [
      p(0.88, 0.22), p(1.08, -0.32), p(1.22, 0.4), p(1.34, -0.48),
      p(1.45, 0.55), p(1.54, -0.6), p(1.62, 0.65), p(1.7, -0.7),
      p(1.76, 0.74), p(1.82, -0.76), p(1.88, 0.8), p(1.92, -0.82),
    ],
    spreadPerShot: 0.0105,
    spreadCap: 0.105,
    spreadRecovery: 0.13,
    crosshairMax: 0.13,
    recoilStiffness: 120,
    aimMul: 0.55,
    crouchMul: 0.78,
    proneMul: 0.66,
    moveMul: 1.3,
    sprintMul: 1.82,
    airMul: 1.4,
    firstShotMul: [0.32, 0.58, 0.82],
  },
  mp40_barrio: {
    // Cadencia rápida de corto alcance, poco ascenso y zig-zag ágil
    pattern: [
      p(0.38, 0.26), p(0.44, -0.32), p(0.5, 0.36), p(0.54, -0.4),
      p(0.58, 0.44), p(0.62, -0.46), p(0.66, 0.5), p(0.7, -0.52),
      p(0.74, 0.54), p(0.78, -0.56), p(0.8, 0.58), p(0.82, -0.6),
    ],
    spreadPerShot: 0.0085,
    spreadCap: 0.088,
    spreadRecovery: 0.18,
    crosshairMax: 0.115,
    recoilStiffness: 165,
    aimMul: 0.62,
    crouchMul: 0.8,
    proneMul: 0.7,
    moveMul: 1.15,
    sprintMul: 1.5,
    airMul: 1.2,
    firstShotMul: [0.3, 0.55, 0.8],
  },
  m1887_20: {
    // Golpe seco único y recuperación pesada
    pattern: [
      p(2.4, 0.28), p(2.2, -0.36), p(2.5, 0.32), p(2.2, -0.4),
      p(2.45, 0.35), p(2.2, -0.42),
    ],
    spreadPerShot: 0.018,
    spreadCap: 0.11,
    spreadRecovery: 0.3,
    crosshairMax: 0.145,
    recoilStiffness: 88,
    aimMul: 0.72,
    crouchMul: 0.82,
    proneMul: 0.75,
    moveMul: 1.28,
    sprintMul: 1.55,
    airMul: 1.3,
    firstShotMul: [0.65, 0.85, 1.0],
  },
  awm_estero: {
    // Lenta, precisa al apuntar y con patada de francotirador
    pattern: [
      p(3.1, 0.34), p(2.7, -0.4), p(2.5, 0.3), p(2.7, -0.34), p(2.9, 0.32),
    ],
    spreadPerShot: 0.005,
    spreadCap: 0.05,
    spreadRecovery: 0.12,
    crosshairMax: 0.13,
    recoilStiffness: 76,
    aimMul: 0.02, // sin mira es muy imprecisa; con mira, casi perfecta
    crouchMul: 0.5,
    proneMul: 0.35,
    moveMul: 1.55,
    sprintMul: 2.2,
    airMul: 1.9,
    firstShotMul: [0.75, 0.9, 1.0],
  },
  rompelatas: {
    pattern: [p(3.4, 0.5), p(3.4, -0.5)],
    spreadPerShot: 0,
    spreadCap: 0,
    spreadRecovery: 0.1,
    crosshairMax: 0.09,
    recoilStiffness: 60,
    aimMul: 0.5,
    crouchMul: 0.8,
    proneMul: 0.8,
    moveMul: 1,
    sprintMul: 1,
    airMul: 1,
    firstShotMul: [1, 1, 1],
  },
};
/** Parte del comportamiento de otra arma y cambia lo suyo */
const like = (id: WeaponId, kick: number, more: Partial<HandlingProfile>): HandlingProfile => ({
  ...PROFILES[id]!, pattern: PROFILES[id]!.pattern.map(([a, b]) => [a * kick, b * kick] as const), ...more,
});
PROFILES.aguacero = like('ak_chambers', 0.72, { spreadPerShot: 0.006, spreadCap: 0.12, moveMul: 1.7, sprintMul: 2.3, crouchMul: 0.6, proneMul: 0.35 });
PROFILES.centella = like('m1887_20', 0.8, { spreadPerShot: 0.022, spreadCap: 0.07, crosshairMax: 0.1, aimMul: 0.5 });
PROFILES.manglar = like('awm_estero', 0.45, { spreadPerShot: 0.012, spreadCap: 0.045, aimMul: 0.05, recoilStiffness: 95 });
PROFILES.cuchillo = like('rompelatas', 0, { crosshairMax: 0.03 });

const DEFAULT_DEF: WeaponDef = {
  id: 'm4_suburbio',
  name: 'M4-SUBURBIO',
  category: 'AR',
  damage: 24,
  headshotDamage: 54,
  fireRate: 0.13,
  magSize: 30,
  pellets: 1,
  spread: 0.014,
  range: 78,
  adsFov: 44,
  reloadTime: 1.7,
  falloff: 38,
  recoil: 0.018,
  color: '#38bdf8',
};

/**
 * Manejo de armas estilo Free Fire:
 * - Patrón de retroceso aprendible por arma (primeros 3 tiros precisos).
 * - Resorte críticamente amortiguado analítico (idéntico a 30 y 60 FPS).
 * - `recoil.pitch` y `recoil.yaw` en RADIANES (offset temporal; no modifica la mira base del jugador).
 */
export class WeaponHandling {
  public readonly recoil = { pitch: 0, yaw: 0 };

  private def: WeaponDef = DEFAULT_DEF;
  private profile: HandlingProfile = PROFILES[DEFAULT_DEF.id]!;
  private shotIndex = 0;
  private extraSpread = 0;
  private pitchVel = 0;
  private yawVel = 0;
  private timeSinceShot = 0;
  /** 0 a 1: la mira tarda un instante en asentarse al apuntar */
  private aimBlend = 0;
  private lastEffectiveSpread = DEFAULT_DEF.spread;
  private readonly resetDelay = 0.55;

  public setWeapon(def: WeaponDef): void {
    this.def = def;
    this.profile = PROFILES[def.id] ?? PROFILES.m4_suburbio!;
    this.shotIndex = 0;
    this.extraSpread = 0;
    this.pitchVel = 0;
    this.yawVel = 0;
    this.recoil.pitch = 0;
    this.recoil.yaw = 0;
    this.timeSinceShot = 0;
    this.aimBlend = 0;
    this.lastEffectiveSpread = def.spread;
  }

  public onShot(stance: Stance): void {
    const prof = this.profile;
    const idx = this.shotIndex;
    const pat = prof.pattern[idx % prof.pattern.length];
    const firstMul = idx < 3 ? prof.firstShotMul[idx] : 1;
    const stanceKick = stance.aiming ? 0.65 : stance.prone ? 0.72 : stance.crouching ? 0.84 : 1.0;

    // Impulso de retroceso (radianes) limitado para nunca perder el horizonte
    this.recoil.pitch = Math.min(0.18, this.recoil.pitch + pat[0] * firstMul * stanceKick);
    this.recoil.yaw = Math.max(-0.1, Math.min(0.1, this.recoil.yaw + pat[1] * firstMul * stanceKick));

    // Dispersión crece en ráfaga (los 3 primeros tiros abren menos, luego florece claramente)
    const spreadMul = idx < 3 ? 0.55 + idx * 0.18 : 1.0;
    this.extraSpread = Math.min(prof.spreadCap, this.extraSpread + prof.spreadPerShot * spreadMul);
    this.shotIndex++;
    this.timeSinceShot = 0;
    this.lastEffectiveSpread = this.getSpread(stance);
  }

  public update(dt: number, stance: Stance): void {
    const prof = this.profile;
    const omega = Math.sqrt(prof.recoilStiffness);
    const exp = Math.exp(-omega * dt);

    // Resorte críticamente amortiguado (solución exacta independiente del framerate)
    const p0 = this.recoil.pitch;
    const pv0 = this.pitchVel;
    this.recoil.pitch = (p0 + (pv0 + omega * p0) * dt) * exp;
    this.pitchVel = (pv0 - omega * (pv0 + omega * p0) * dt) * exp;

    const y0 = this.recoil.yaw;
    const yv0 = this.yawVel;
    this.recoil.yaw = (y0 + (yv0 + omega * y0) * dt) * exp;
    this.yawVel = (yv0 - omega * (yv0 + omega * y0) * dt) * exp;

    if (Math.abs(this.recoil.pitch) < 1e-4 && Math.abs(this.pitchVel) < 1e-3) {
      this.recoil.pitch = 0;
      this.pitchVel = 0;
    }
    if (Math.abs(this.recoil.yaw) < 1e-4 && Math.abs(this.yawVel) < 1e-3) {
      this.recoil.yaw = 0;
      this.yawVel = 0;
    }

    const settle = dt / (this.def.category === 'SR' ? 0.32 : 0.16);
    this.aimBlend = Math.max(0, Math.min(1, this.aimBlend + (stance.aiming ? settle : -settle * 2)));
    this.timeSinceShot += dt;
    // Solo recupera dispersión al soltar el gatillo (evita que se cierre entre balas en ráfaga)
    const recoveryGrace = Math.min(0.28, this.def.fireRate * 1.15);
    if (this.extraSpread > 0 && this.timeSinceShot > recoveryGrace) {
      this.extraSpread = Math.max(0, this.extraSpread - prof.spreadRecovery * dt);
    }

    if (this.timeSinceShot > this.resetDelay) {
      this.shotIndex = 0;
    }

    this.lastEffectiveSpread = this.getSpread(stance);
  }

  public getSpread(stance: Stance): number {
    const prof = this.profile;
    let mul = 1;
    mul *= 1 + (prof.aimMul - 1) * this.aimBlend;
    if (stance.prone) mul *= prof.proneMul;
    else if (stance.crouching) mul *= prof.crouchMul;
    if (stance.airborne) mul *= prof.airMul;
    else if (stance.sprinting) mul *= prof.sprintMul;
    else if (stance.moving) mul *= prof.moveMul;
    return (this.def.spread + this.extraSpread) * mul;
  }

  /** Devuelve 0..1 para abrir/cerrar visualmente la mira en el HUD. */
  public getCrosshairGap(): number {
    const maxS = Math.max(0.01, this.profile.crosshairMax);
    return Math.max(0, Math.min(1, this.lastEffectiveSpread / maxS));
  }

  public reset(): void {
    this.setWeapon(this.def);
  }
}

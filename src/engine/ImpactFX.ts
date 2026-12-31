import * as THREE from 'three';
import type { ThrowableKind } from './ThrowableSystem';

export type ImpactKind = 'world' | 'player' | 'gloo';

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  spin: number;
  r: number;
  g: number;
  b: number;
}

const MAX_PARTICLES = 180;

const PAINT_PALETTE: readonly number[] = [0xec4899, 0xfacc15, 0x22c55e, 0xa855f7, 0xf97316, 0x38bdf8];
const FIRE_PALETTE: readonly number[] = [0xffd34d, 0xff9a1f, 0xff6a1f, 0x57534e, 0x292524];
const WATER_PALETTE: readonly number[] = [0x38bdf8, 0x0ea5e9, 0x7dd3fc, 0xe0f2fe];
const PLAYER_SPARK_PALETTE: readonly number[] = [0xfff7d6, 0xffc24d];
const GLOO_SPARK_PALETTE: readonly number[] = [0xfff7d6, 0xffc24d, 0xcbd5e1];
const WORLD_SPARK_PALETTE: readonly number[] = [0xe2e8f0, 0x94a3b8, 0xfbbf24];
/** Polvo de la calle para saltos, impulsos y golpes */
const DUST_PALETTE: readonly number[] = [0xd8c4a0, 0xb8a383, 0xe5e0d6];

/** Cuántas, altura, velocidad (+azar), subida (+azar), vida (+azar), tamaño (+azar), gravedad y colores */
type Spray = readonly [number, number, number, number, number, number, number, number, number, number, number, readonly number[]];
const SPRAYS: Record<ThrowableKind | 'double_jump' | 'dash' | 'slam', Spray> = {
  granada: [46, 0.25, 4, 12, 2.5, 9, 0.4, 0.5, 1.4, 2, 17, FIRE_PALETTE],
  cegadora: [22, 0.25, 4, 9, 2.5, 9, 0.4, 0.5, 0.9, 0, 6, [0xffffff, 0x93c5fd]],
  globo: [24, 0.15, 2.5, 6.5, 2.6, 5.2, 0.35, 0.28, 1.3, 0.8, 16, WATER_PALETTE],
  pintura: [28, 0.2, 3.2, 8.2, 3.4, 6.2, 0.42, 0.34, 1.55, 0.95, 15, PAINT_PALETTE],
  humo: [16, 0.25, 1.2, 3, 1.2, 2.2, 0.55, 0.35, 2.2, 1.4, -0.6, [0xe2e8f0, 0xcbd5e1]],
  double_jump: [14, 0.12, 3.2, 2.2, -0.6, 1.1, 0.26, 0.14, 1.25, 0, 3.5, DUST_PALETTE],
  dash: [16, 0.85, 2, 4.2, 0.6, 2, 0.22, 0.16, 1.2, 0, 4, DUST_PALETTE],
  slam: [28, 0.2, 5.5, 4.8, 2.2, 3.8, 0.38, 0.24, 1.6, 0, 14, DUST_PALETTE],
};

/**
 * Sistema de partículas en 1 solo Draw Call (`InstancedMesh`, máx. 180 partículas).
 * Chispas coloridas aptas para niños (cero sangre), fogonazos, muro de zinc y explosiones de globos/pintura/humo.
 */
export class ImpactFX {
  public readonly group = new THREE.Group();

  private readonly geo: THREE.OctahedronGeometry;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly pool: Particle[] = [];
  private cursor = 0;

  // Objetos reutilizados (cero GC por frame)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private colorDirty = false;
  private activeCount = 0;

  constructor() {
    this.geo = new THREE.OctahedronGeometry(0.085, 0);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false,
        life: 0,
        maxLife: 0.3,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 14,
        size: 1,
        spin: 0,
        r: 1,
        g: 1,
        b: 1,
      });
      this.mesh.setMatrixAt(i, this.zeroMatrix);
      this.mesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.group.add(this.mesh);
  }

  private emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    size: number,
    gravity: number,
    hexOrStr: number | string,
  ): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const p = this.pool[idx];
    if (!p.active) this.activeCount++;
    p.active = true;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.size = size;
    p.spin = (Math.random() - 0.5) * 14;

    if (typeof hexOrStr === 'number') this.tmpColor.setHex(hexOrStr);
    else this.tmpColor.set(hexOrStr);
    p.r = this.tmpColor.r;
    p.g = this.tmpColor.g;
    p.b = this.tmpColor.b;
    this.mesh.setColorAt(idx, this.tmpColor);
    this.colorDirty = true;
  }

  public muzzle(pos: THREE.Vector3, color: string, dir?: THREE.Vector3): void {
    const dx = dir ? dir.x : 0;
    const dy = dir ? dir.y : 0.15;
    const dz = dir ? dir.z : -1;
    for (let i = 0; i < 4; i++) {
      const spd = 2.6 + Math.random() * 3.4;
      this.emit(
        pos.x,
        pos.y,
        pos.z,
        dx * spd + (Math.random() - 0.5) * 1.4,
        dy * spd + (Math.random() - 0.3) * 1.2,
        dz * spd + (Math.random() - 0.5) * 1.4,
        0.09 + Math.random() * 0.06,
        0.95 + Math.random() * 0.55,
        2,
        i === 0 ? 0xfef08a : color,
      );
    }
  }

  public impact(pos: THREE.Vector3, kind: ImpactKind): void {
    const palette =
      kind === 'player' ? PLAYER_SPARK_PALETTE : kind === 'gloo' ? GLOO_SPARK_PALETTE : WORLD_SPARK_PALETTE;
    const count = kind === 'player' ? 10 : kind === 'gloo' ? 8 : 6;
    const speed = kind === 'player' ? 5.2 : 4.2;

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const horiz = (0.4 + Math.random() * 0.8) * speed;
      this.emit(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(ang) * horiz,
        1.4 + Math.random() * 3.6,
        Math.sin(ang) * horiz,
        0.22 + Math.random() * 0.18,
        kind === 'player' ? 1.25 : 0.95,
        15,
        palette[i % palette.length],
      );
    }
  }

  /** Vaina que salta a la derecha del arma */
  public casing(pos: THREE.Vector3, rightX: number, rightZ: number, big: boolean): void {
    const k = 2.2 + Math.random() * 1.2;
    this.emit(pos.x, pos.y, pos.z, rightX * k, 2.4 + Math.random(), rightZ * k, 0.6, big ? 0.75 : 0.45, 15, 0xf2b632);
  }

  /** Estrellitas sobre la cabeza de un rival cegado */
  public dizzy(x: number, y: number, z: number): void {
    const a = Math.random() * 6.28;
    this.emit(x + Math.cos(a) * 0.3, y, z + Math.sin(a) * 0.3, 0, 0.5, 0, 0.45, 0.9, 0, 0xfde047);
  }

  /** Humo verdoso de los Hacheros al salir y al deshacerse */
  public slime(x: number, y: number, z: number): void {
    const a = Math.random() * 6.28;
    this.emit(x + Math.cos(a) * 0.35, y, z + Math.sin(a) * 0.35, Math.cos(a), 0.9, Math.sin(a), 0.7, 1.6, 0, Math.random() < 0.5 ? 0x5f8c33 : 0x26331a);
  }

  /** Reparte partículas en círculo según una fila de SPRAYS */
  private spray(pos: THREE.Vector3, [n, up, spd, spdR, vy, vyR, life, lifeR, size, sizeR, gravity, colors]: Spray): void {
    for (let i = 0; i < n; i++) {
      const ang = ((i + Math.random()) / n) * Math.PI * 2;
      const v = spd + Math.random() * spdR;
      this.emit(
        pos.x, pos.y + up, pos.z,
        Math.cos(ang) * v, vy + Math.random() * vyR, Math.sin(ang) * v,
        life + Math.random() * lifeR, size + Math.random() * sizeR, gravity, colors[i % colors.length],
      );
    }
  }

  public burst(pos: THREE.Vector3, kind: ThrowableKind): void {
    this.spray(pos, SPRAYS[kind]);
  }

  public powerBurst(pos: THREE.Vector3, kind: 'double_jump' | 'dash' | 'slam'): void {
    this.spray(pos, SPRAYS[kind]);
  }

  public update(dt: number): void {
    if (this.activeCount === 0 && !this.colorDirty) return;
    let dirtyMatrix = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
        this.mesh.setMatrixAt(i, this.zeroMatrix);
        dirtyMatrix = true;
        continue;
      }

      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy = Math.abs(p.vy) * 0.32;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }

      const t = p.life / p.maxLife;
      const s = p.size * (0.25 + 0.75 * t);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * p.spin, p.life * p.spin * 0.7, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      dirtyMatrix = true;
    }

    if (dirtyMatrix) this.mesh.instanceMatrix.needsUpdate = true;
    if (this.colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this.colorDirty = false;
    }
  }

  public reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i].active = false;
      this.mesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.activeCount = 0;
    this.cursor = 0;
    this.colorDirty = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

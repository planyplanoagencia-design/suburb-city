import * as THREE from 'three';
import type { BoxCollider, WalkableSurface } from '../types/game';
import { groundAt } from './groundSafety';

export type ThrowableKind = 'globo' | 'pintura' | 'humo';

export interface ThrowEvent {
  kind: ThrowableKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  maxDamage: number;
  ownerId: string;
}

interface ActiveBomb {
  active: boolean;
  kind: ThrowableKind;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  age: number;
  spin: number;
}

interface SmokeCloud {
  active: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
}

const MAX_BOMBS = 8;
const MAX_CLOUDS = 3;
const PUFFS_PER_CLOUD = 6;
const MAX_PUFFS = MAX_CLOUDS * PUFFS_PER_CLOUD;
const PREVIEW_POINTS = 28;
const GRAVITY = 18.5;
const BOMB_RADIUS = 0.2;
const MAX_SUBSTEP = 1 / 60;

const KIND_CFG: Record<
  ThrowableKind,
  { speed: number; fuse: number; radius: number; maxDamage: number; color: number; bounce: number }
> = {
  globo: { speed: 19.0, fuse: 4.0, radius: 3.5, maxDamage: 35, color: 0x38bdf8, bounce: 0 },
  pintura: { speed: 18.0, fuse: 2.0, radius: 5.0, maxDamage: 60, color: 0xec4899, bounce: 0.52 },
  humo: { speed: 15.5, fuse: 1.25, radius: 4.5, maxDamage: 0, color: 0xcbd5e1, bounce: 0.35 },
};

// Offsets fijos de los 6 volúmenes de cada nube de humo (cero allocaciones)
const PUFF_OFFSETS: readonly (readonly [number, number, number, number])[] = [
  [0, 1.35, 0, 2.35],
  [1.55, 1.05, 0.75, 1.85],
  [-1.45, 1.1, 0.85, 1.8],
  [0.55, 1.0, -1.6, 1.9],
  [-1.15, 0.95, -1.2, 1.75],
  [0.15, 2.25, 0.15, 1.65],
];

/**
 * Lanzables aptos para niños (4 draw calls totales: bombas, humo, arco y aro):
 * - 'globo': globo de carnaval de agua, estalla al contacto (radio 3.5 m, daño 35).
 * - 'pintura': bomba de pintura que rebota y estalla a los 2 s (radio 5 m, daño 60).
 * - 'humo': nube de humo 8 s (radio 4.5 m, sin daño) con `isSmokeBetween()` para cubrirse de bots.
 */
export class ThrowableSystem {
  public readonly group = new THREE.Group();

  private readonly bombGeo: THREE.IcosahedronGeometry;
  private readonly bombMat: THREE.MeshLambertMaterial;
  private readonly bombMesh: THREE.InstancedMesh;

  private readonly smokeGeo: THREE.IcosahedronGeometry;
  private readonly smokeMat: THREE.MeshLambertMaterial;
  private readonly smokeMesh: THREE.InstancedMesh;

  private readonly previewPositions = new Float32Array(PREVIEW_POINTS * 3);
  private readonly previewGeo: THREE.BufferGeometry;
  private readonly previewMat: THREE.LineBasicMaterial;
  private readonly previewLine: THREE.Line;

  private readonly ringGeo: THREE.RingGeometry;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly previewRing: THREE.Mesh;

  private readonly bombs: ActiveBomb[] = [];
  private readonly clouds: SmokeCloud[] = [];
  private readonly sharedEvent: ThrowEvent = {
    kind: 'globo',
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
    maxDamage: 0,
    ownerId: '',
  };

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly launchVel = { x: 0, y: 0, z: 0 };
  private bombCursor = 0;
  private cloudCursor = 0;

  constructor() {
    this.bombGeo = new THREE.IcosahedronGeometry(0.18, 1);
    this.bombMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.bombMesh = new THREE.InstancedMesh(this.bombGeo, this.bombMat, MAX_BOMBS);
    this.bombMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bombMesh.frustumCulled = false;

    for (let i = 0; i < MAX_BOMBS; i++) {
      this.bombs.push({
        active: false,
        kind: 'globo',
        ownerId: '',
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        fuse: 0,
        age: 0,
        spin: 0,
      });
      this.bombMesh.setMatrixAt(i, this.zeroMatrix);
      this.bombMesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.bombMesh.instanceMatrix.needsUpdate = true;
    if (this.bombMesh.instanceColor) this.bombMesh.instanceColor.needsUpdate = true;

    this.smokeGeo = new THREE.IcosahedronGeometry(1, 1);
    this.smokeMat = new THREE.MeshLambertMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, MAX_PUFFS);
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeMesh.frustumCulled = false;

    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds.push({ active: false, x: 0, y: 0, z: 0, radius: 4.5, life: 0, maxLife: 8 });
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.smokeMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    this.previewGeo = new THREE.BufferGeometry();
    this.previewGeo.setAttribute('position', new THREE.BufferAttribute(this.previewPositions, 3));
    this.previewMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 });
    this.previewLine = new THREE.Line(this.previewGeo, this.previewMat);
    this.previewLine.frustumCulled = false;
    this.previewLine.visible = false;

    this.ringGeo = new THREE.RingGeometry(0.45, 0.66, 20);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.previewRing = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.previewRing.rotation.x = -Math.PI / 2;
    this.previewRing.visible = false;

    this.group.add(this.bombMesh, this.smokeMesh, this.previewLine, this.previewRing);
  }

  /** Calcula velocidad inicial respetando el sistema del juego: frente (-sin yaw, 0, -cos yaw), restar pitch sube mira. */
  private computeLaunchVel(kind: ThrowableKind, yaw: number, pitch: number): void {
    const speed = KIND_CFG[kind].speed;
    const elev = Math.max(-0.35, Math.min(1.05, -pitch + 0.28));
    const cosE = Math.cos(elev);
    this.launchVel.x = -Math.sin(yaw) * cosE * speed;
    this.launchVel.y = Math.sin(elev) * speed;
    this.launchVel.z = -Math.cos(yaw) * cosE * speed;
  }

  public throwItem(
    kind: ThrowableKind,
    origin: THREE.Vector3,
    yaw: number,
    pitch: number,
    ownerId: string,
  ): void {
    const cfg = KIND_CFG[kind];
    let slot = -1;
    for (let i = 0; i < MAX_BOMBS; i++) {
      if (!this.bombs[i].active) {
        slot = i;
        break;
      }
    }
    if (slot === -1) {
      slot = this.bombCursor;
      this.bombCursor = (this.bombCursor + 1) % MAX_BOMBS;
    }

    this.computeLaunchVel(kind, yaw, pitch);
    const b = this.bombs[slot];
    b.active = true;
    b.kind = kind;
    b.ownerId = ownerId;
    b.x = origin.x;
    b.y = origin.y;
    b.z = origin.z;
    b.vx = this.launchVel.x;
    b.vy = this.launchVel.y;
    b.vz = this.launchVel.z;
    b.fuse = cfg.fuse;
    b.age = 0;
    b.spin = 7 + Math.random() * 5;

    this.bombMesh.setColorAt(slot, this.tmpColor.setHex(cfg.color));
    if (this.bombMesh.instanceColor) this.bombMesh.instanceColor.needsUpdate = true;
  }

  public updatePreview(
    visible: boolean,
    kind: ThrowableKind,
    origin: THREE.Vector3,
    yaw: number,
    pitch: number,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
  ): void {
    this.previewLine.visible = visible;
    this.previewRing.visible = visible;
    if (!visible) return;

    const cfg = KIND_CFG[kind];
    this.previewMat.color.setHex(cfg.color);
    this.ringMat.color.setHex(cfg.color);

    this.computeLaunchVel(kind, yaw, pitch);
    let x = origin.x;
    let y = origin.y;
    let z = origin.z;
    let vx = this.launchVel.x;
    let vy = this.launchVel.y;
    let vz = this.launchVel.z;

    const stepDt = 0.065;
    let landed = false;

    for (let i = 0; i < PREVIEW_POINTS; i++) {
      this.previewPositions[i * 3] = x;
      this.previewPositions[i * 3 + 1] = y;
      this.previewPositions[i * 3 + 2] = z;

      if (landed) continue;

      vy -= GRAVITY * stepDt;
      const nx = x + vx * stepDt;
      const nz = z + vz * stepDt;
      const ny = y + vy * stepDt;

      if (this.hitsWall(nx, y, z, colliders)) {
        if (kind === 'globo') {
          landed = true;
          continue;
        }
        vx = -vx * cfg.bounce;
      } else {
        x = nx;
      }

      if (this.hitsWall(x, y, nz, colliders)) {
        if (kind === 'globo') {
          landed = true;
          continue;
        }
        vz = -vz * cfg.bounce;
      } else {
        z = nz;
      }

      const floorY = groundAt(x, z, y, surfaces) + BOMB_RADIUS;
      if (ny <= floorY) {
        y = floorY;
        if (kind === 'globo' || Math.abs(vy) < 1.2) {
          landed = true;
        } else {
          vy = Math.abs(vy) * cfg.bounce;
          vx *= 0.72;
          vz *= 0.72;
        }
      } else {
        y = ny;
      }
    }

    (this.previewGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.previewRing.position.set(x, Math.max(0.05, groundAt(x, z, y + 0.5, surfaces) + 0.05), z);
  }

  public update(
    dt: number,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
    onEvent: (e: ThrowEvent) => void,
  ): void {
    const subSteps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const subDt = dt / subSteps;
    let bombsDirty = false;

    for (let i = 0; i < MAX_BOMBS; i++) {
      const b = this.bombs[i];
      if (!b.active) continue;
      bombsDirty = true;

      const cfg = KIND_CFG[b.kind];
      let detonate = false;

      for (let s = 0; s < subSteps && !detonate; s++) {
        b.age += subDt;
        b.fuse -= subDt;
        if (b.fuse <= 0) {
          detonate = true;
          break;
        }

        b.vy -= GRAVITY * subDt;
        const nx = b.x + b.vx * subDt;
        const nz = b.z + b.vz * subDt;
        const ny = b.y + b.vy * subDt;

        // Colisión separada por eje X / Z para rebotes reales sin atravesar paredes
        if (this.hitsWall(nx, b.y, b.z, colliders)) {
          if (b.kind === 'globo') {
            detonate = true;
            break;
          }
          b.vx = -b.vx * cfg.bounce;
          b.vz *= 0.85;
        } else {
          b.x = nx;
        }

        if (this.hitsWall(b.x, b.y, nz, colliders)) {
          if (b.kind === 'globo') {
            detonate = true;
            break;
          }
          b.vz = -b.vz * cfg.bounce;
          b.vx *= 0.85;
        } else {
          b.z = nz;
        }

        const floorY = groundAt(b.x, b.z, b.y, surfaces) + BOMB_RADIUS;
        if (ny <= floorY) {
          b.y = floorY;
          if (b.kind === 'globo') {
            detonate = true;
            break;
          }
          if (Math.abs(b.vy) < 1.1) {
            b.vy = 0;
            b.vx *= 0.82;
            b.vz *= 0.82;
          } else {
            b.vy = Math.abs(b.vy) * cfg.bounce;
            b.vx *= 0.72;
            b.vz *= 0.72;
          }
        } else {
          b.y = ny;
        }
      }

      if (detonate) {
        b.active = false;
        this.bombMesh.setMatrixAt(i, this.zeroMatrix);

        if (b.kind === 'humo') {
          this.spawnSmokeCloud(b.x, Math.max(0, b.y - BOMB_RADIUS), b.z, cfg.radius);
        }

        this.sharedEvent.kind = b.kind;
        this.sharedEvent.x = b.x;
        this.sharedEvent.y = b.y;
        this.sharedEvent.z = b.z;
        this.sharedEvent.radius = cfg.radius;
        this.sharedEvent.maxDamage = cfg.maxDamage;
        this.sharedEvent.ownerId = b.ownerId;
        onEvent(this.sharedEvent);
      } else {
        this.dummy.position.set(b.x, b.y, b.z);
        this.dummy.rotation.set(b.age * b.spin, b.age * b.spin * 0.6, 0);
        const scale = b.kind === 'globo' ? 1.15 : 1.0;
        this.dummy.scale.set(scale, scale * (b.kind === 'globo' ? 1.15 : 1.0), scale);
        this.dummy.updateMatrix();
        this.bombMesh.setMatrixAt(i, this.dummy.matrix);
      }
    }

    if (bombsDirty) this.bombMesh.instanceMatrix.needsUpdate = true;

    // Actualizar nubes de humo activas (máx. 3)
    let smokeDirty = false;
    for (let c = 0; c < MAX_CLOUDS; c++) {
      const cl = this.clouds[c];
      if (!cl.active) continue;
      smokeDirty = true;
      cl.life -= dt;
      if (cl.life <= 0) {
        cl.active = false;
        for (let k = 0; k < PUFFS_PER_CLOUD; k++) {
          this.smokeMesh.setMatrixAt(c * PUFFS_PER_CLOUD + k, this.zeroMatrix);
        }
        continue;
      }

      const age = cl.maxLife - cl.life;
      const grow = Math.min(1, age / 0.55);
      const fade = Math.min(1, cl.life / 1.2);
      const factor = grow * fade;

      for (let k = 0; k < PUFFS_PER_CLOUD; k++) {
        const off = PUFF_OFFSETS[k];
        const pulse = 1 + Math.sin(age * 1.4 + k) * 0.06;
        const s = off[3] * factor * pulse;
        this.dummy.position.set(cl.x + off[0] * grow, cl.y + off[1] * grow, cl.z + off[2] * grow);
        this.dummy.rotation.set(0, age * 0.25 + k, 0);
        this.dummy.scale.set(s, s * 0.85, s);
        this.dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(c * PUFFS_PER_CLOUD + k, this.dummy.matrix);
      }
    }

    if (smokeDirty) this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  /** Comprueba si el segmento A->B atraviesa alguna nube de humo activa (ciega la visión de bots). */
  public isSmokeBetween(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-6) return false;

    for (let i = 0; i < MAX_CLOUDS; i++) {
      const cl = this.clouds[i];
      if (!cl.active) continue;
      const cx = cl.x;
      const cy = cl.y + 1.5;
      const cz = cl.z;
      const t = Math.max(0, Math.min(1, ((cx - a.x) * abx + (cy - a.y) * aby + (cz - a.z) * abz) / lenSq));
      const px = a.x + abx * t - cx;
      const py = a.y + aby * t - cy;
      const pz = a.z + abz * t - cz;
      const r = cl.radius * 0.88;
      if (px * px + py * py + pz * pz <= r * r) return true;
    }
    return false;
  }

  private spawnSmokeCloud(x: number, y: number, z: number, radius: number): void {
    let slot = -1;
    for (let i = 0; i < MAX_CLOUDS; i++) {
      if (!this.clouds[i].active) {
        slot = i;
        break;
      }
    }
    if (slot === -1) {
      slot = this.cloudCursor;
      this.cloudCursor = (this.cloudCursor + 1) % MAX_CLOUDS;
    }
    const cl = this.clouds[slot];
    cl.active = true;
    cl.x = x;
    cl.y = y;
    cl.z = z;
    cl.radius = radius;
    cl.life = 8.0;
    cl.maxLife = 8.0;
  }

  private hitsWall(x: number, y: number, z: number, colliders: BoxCollider[]): boolean {
    const r = BOMB_RADIUS;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.tag === 'water') continue;
      if (y + r < c.minY || y - r > c.maxY) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  public reset(): void {
    for (let i = 0; i < MAX_BOMBS; i++) {
      this.bombs[i].active = false;
      this.bombMesh.setMatrixAt(i, this.zeroMatrix);
    }
    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds[i].active = false;
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.smokeMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.bombCursor = 0;
    this.cloudCursor = 0;
    this.previewLine.visible = false;
    this.previewRing.visible = false;
    this.bombMesh.instanceMatrix.needsUpdate = true;
    this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.bombGeo.dispose();
    this.bombMat.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.previewGeo.dispose();
    this.previewMat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider, ThrowableType, WalkableSurface } from '../types/game';
import { groundAt } from './groundSafety';

export type ThrowableKind = ThrowableType;

/** Dueño de las bombas que lanza el bando rival */
export const RIVAL_OWNER = 'rival';

export interface ThrowEvent {
  kind: ThrowableKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  maxDamage: number;
  ownerId: string;
  /** Vino de otro celular: se dibuja, pero el daño lo calcula quien la lanzó */
  remote: boolean;
}

interface ActiveBomb {
  active: boolean;
  remote: boolean;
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
const MAX_CLOUDS = 4;
const PUFFS_PER_CLOUD = 15;
const MAX_PUFFS = MAX_CLOUDS * PUFFS_PER_CLOUD;
const PREVIEW_POINTS = 28;
const SMOKE_SECONDS = 12;
const GRAVITY = 18.5;
const BOMB_RADIUS = 0.2;
const MAX_SUBSTEP = 1 / 60;

const KIND_CFG: Record<
  ThrowableKind,
  { speed: number; fuse: number; radius: number; maxDamage: number; color: number; bounce: number }
> = {
  granada: { speed: 18.5, fuse: 2.3, radius: 6.5, maxDamage: 115, color: 0xffb02e, bounce: 0.38 },
  cegadora: { speed: 19.5, fuse: 1.6, radius: 11, maxDamage: 0, color: 0xf8fafc, bounce: 0.45 },
  globo: { speed: 19.0, fuse: 4.0, radius: 3.5, maxDamage: 35, color: 0x38bdf8, bounce: 0 },
  pintura: { speed: 18.0, fuse: 2.0, radius: 5.0, maxDamage: 60, color: 0xec4899, bounce: 0.52 },
  humo: { speed: 17.0, fuse: 1.25, radius: 5.4, maxDamage: 0, color: 0xcbd5e1, bounce: 0.35 },
};

// Volutas de cada nube [x, y, z, tamaño], repartidas en espiral (cero allocaciones)
const PUFF_OFFSETS: readonly (readonly [number, number, number, number])[] = Array.from({ length: PUFFS_PER_CLOUD }, (_, i) => {
  const a = i * 2.4;
  const d = 3.7 * Math.sqrt(i / PUFFS_PER_CLOUD);
  return [Math.cos(a) * d, 0.9 + (i % 3) * 0.95, Math.sin(a) * d, 4.3 - d * 0.35] as const;
});

function part(g: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  geo.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Cada bomba tiene su propia silueta, para saber qué viene volando */
function buildBombs(): Record<ThrowableKind, THREE.BufferGeometry> {
  const can = (body: number, band: number) => [
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 10), body),
    part(new THREE.CylinderGeometry(0.106, 0.106, 0.07, 10), band),
    part(new THREE.CylinderGeometry(0.05, 0.07, 0.07, 8), 0x475569, 0, 0.18),
    part(new THREE.BoxGeometry(0.03, 0.2, 0.05), 0xcbd5e1, 0.11, 0.1),
  ];
  const m = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts, false)!;
  return {
    granada: m([
      part(new THREE.IcosahedronGeometry(0.165, 1).scale(1, 1.18, 1), 0x3f7a2e),
      part(new THREE.CylinderGeometry(0.172, 0.172, 0.04, 10), 0x24491b),
      part(new THREE.CylinderGeometry(0.055, 0.07, 0.09, 8), 0xf2b632, 0, 0.22),
      part(new THREE.BoxGeometry(0.035, 0.2, 0.06), 0xf2b632, 0.12, 0.16),
      part(new THREE.TorusGeometry(0.055, 0.012, 5, 10), 0xe2e8f0, -0.09, 0.25),
    ]),
    cegadora: m(can(0xf1f5f9, 0x2563eb)),
    humo: m(can(0x64748b, 0xf97316)),
    globo: m([
      part(new THREE.IcosahedronGeometry(0.2, 2).scale(1, 1.15, 1), 0x38bdf8),
      part(new THREE.ConeGeometry(0.05, 0.07, 6), 0x0284c7, 0, 0.25),
    ]),
    pintura: m([
      part(new THREE.CylinderGeometry(0.15, 0.13, 0.26, 10), 0xf8fafc),
      part(new THREE.CylinderGeometry(0.155, 0.152, 0.09, 10), 0xec4899, 0, 0.09),
      part(new THREE.CylinderGeometry(0.156, 0.15, 0.05, 10), 0xfacc15, 0, -0.02),
    ]),
  };
}

/** Voluta suave: borde difuminado y luz desde arriba */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const x = 32 + Math.cos(a) * i * 1.7;
    const y = 32 + Math.sin(a) * i * 1.7;
    const r = 21 - i * 0.7;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.42)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Lanzables aptos para niños:
 * - 'granada': rebota y estalla a los 2,3 s (radio 6,5 m). También te daña a ti: hay que cubrirse.
 * - 'cegadora': deja a los rivales sin ver ni disparar unos segundos; si la miras, a ti también.
 * - 'humo': nube de 12 s; nadie ve a través, con `isSmokeBetween()`.
 * - 'globo': globo de carnaval, estalla al contacto. 'pintura': rebota y salpica.
 */
export class ThrowableSystem {
  public readonly group = new THREE.Group();

  private readonly bombGeos = buildBombs();
  private readonly bombMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly bombMeshes: THREE.Mesh[] = [];

  private readonly smokeGeo = new THREE.PlaneGeometry(1, 1);
  private readonly smokeTex = puffTexture();
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private readonly smokeMesh: THREE.InstancedMesh;

  private readonly dotGeo = new THREE.IcosahedronGeometry(0.06, 0);
  private readonly previewMat: THREE.MeshBasicMaterial;
  private readonly previewDots: THREE.InstancedMesh;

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
    remote: false,
  };

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly launchVel = { x: 0, y: 0, z: 0 };
  private readonly danger = { x: 0, z: 0, dist: 0 };
  private bombCursor = 0;
  private cloudCursor = 0;

  constructor() {
    for (let i = 0; i < MAX_BOMBS; i++) {
      this.bombs.push({
        active: false,
        remote: false,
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
      const mesh = new THREE.Mesh(this.bombGeos.granada, this.bombMat);
      mesh.visible = false;
      mesh.scale.setScalar(1.25);
      this.bombMeshes.push(mesh);
      this.group.add(mesh);
    }

    this.smokeMat = new THREE.MeshBasicMaterial({
      map: this.smokeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, MAX_PUFFS);
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeMesh.frustumCulled = false;

    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds.push({ active: false, x: 0, y: 0, z: 0, radius: 5, life: 0, maxLife: SMOKE_SECONDS });
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.smokeMesh.setMatrixAt(i, this.zeroMatrix);
      const shade = 0.78 + (PUFF_OFFSETS[i % PUFFS_PER_CLOUD][1] / 2.8) * 0.2;
      this.smokeMesh.setColorAt(i, this.tmpColor.setRGB(shade, shade * 1.01, shade * 1.03));
    }
    this.smokeMesh.renderOrder = 4;
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    this.previewMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, fog: false, toneMapped: false });
    this.previewDots = new THREE.InstancedMesh(this.dotGeo, this.previewMat, PREVIEW_POINTS);
    this.previewDots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.previewDots.frustumCulled = false;
    this.previewDots.visible = false;

    this.ringGeo = new THREE.RingGeometry(0.9, 1, 32);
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

    this.group.add(this.smokeMesh, this.previewDots, this.previewRing);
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
    remote = false,
  ): void {
    this.computeLaunchVel(kind, yaw, pitch);
    this.launch(kind, origin, ownerId, remote);
  }

  /** Tiro calculado de un bot: cae cerca de `target` pase lo que pase con la distancia */
  public throwAt(kind: ThrowableKind, origin: THREE.Vector3, target: THREE.Vector3, ownerId: string): void {
    const dx = target.x - origin.x;
    const dz = target.z - origin.z;
    const t = Math.max(0.7, Math.min(1.35, Math.hypot(dx, dz) / 15));
    this.launchVel.x = (dx / t) * 0.92; // el resto lo rueda
    this.launchVel.z = (dz / t) * 0.92;
    this.launchVel.y = (target.y - origin.y) / t + (GRAVITY * t) / 2;
    this.launch(kind, origin, ownerId, false);
  }

  /** Granada viva más cercana que puede dañarte (la de un compañero no), para avisar en pantalla */
  public nearestDanger(p: THREE.Vector3): { x: number; z: number; dist: number } | null {
    let best: ActiveBomb | null = null;
    let bestD = KIND_CFG.granada.radius + 2.5;
    for (const b of this.bombs) {
      if (!b.active || b.remote || b.kind !== 'granada') continue;
      const d = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) return null;
    this.danger.x = best.x;
    this.danger.z = best.z;
    this.danger.dist = bestD;
    return this.danger;
  }

  /** 0 a 1: qué tan metido está ese punto en el humo */
  public smokeAt(p: THREE.Vector3): number {
    let k = 0;
    for (const c of this.clouds) {
      if (!c.active) continue;
      const d = Math.hypot(p.x - c.x, (p.y - c.y - 1.4) * 1.3, p.z - c.z);
      k = Math.max(k, Math.min(1, (c.radius - d) / 1.6) * Math.min(1, c.life, (c.maxLife - c.life) * 2));
    }
    return k;
  }

  private launch(kind: ThrowableKind, origin: THREE.Vector3, ownerId: string, remote: boolean): void {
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

    const b = this.bombs[slot];
    b.active = true;
    b.remote = remote;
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

    this.bombMeshes[slot].geometry = this.bombGeos[kind];
    this.bombMeshes[slot].visible = true;
    this.bombMeshes[slot].position.copy(origin);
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
    this.previewDots.visible = visible;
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
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(landed ? 0 : 0.6 + i * 0.075);
      this.dummy.updateMatrix();
      this.previewDots.setMatrixAt(i, this.dummy.matrix);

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

    this.previewDots.instanceMatrix.needsUpdate = true;
    this.previewRing.scale.setScalar(kind === 'cegadora' ? 1.5 : cfg.radius);
    this.previewRing.position.set(x, Math.max(0.05, groundAt(x, z, y + 0.5, surfaces) + 0.05), z);
  }

  public update(
    dt: number,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
    cameraQuat: THREE.Quaternion,
    onEvent: (e: ThrowEvent) => void,
  ): void {
    const subSteps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const subDt = dt / subSteps;

    for (let i = 0; i < MAX_BOMBS; i++) {
      const b = this.bombs[i];
      if (!b.active) continue;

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
        this.bombMeshes[i].visible = false;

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
        this.sharedEvent.remote = b.remote;
        onEvent(this.sharedEvent);
      } else {
        const mesh = this.bombMeshes[i];
        mesh.position.set(b.x, b.y, b.z);
        mesh.rotation.set(b.age * b.spin, b.age * b.spin * 0.6, 0);
      }
    }

    // Actualizar nubes de humo activas 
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
      const fade = Math.min(1, cl.life / 1.6);
      const factor = grow * fade;

      for (let k = 0; k < PUFFS_PER_CLOUD; k++) {
        const off = PUFF_OFFSETS[k];
        const pulse = 1 + Math.sin(age * 1.4 + k) * 0.06;
        const s = off[3] * factor * pulse;
        this.dummy.position.set(cl.x + off[0] * grow, cl.y + off[1] * grow, cl.z + off[2] * grow);
        this.dummy.quaternion.copy(cameraQuat);
        this.dummy.rotateZ(k * 1.7 + age * (k % 2 ? 0.12 : -0.1));
        this.dummy.scale.set(s, s, 1);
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
    cl.life = cl.maxLife = SMOKE_SECONDS;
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
      this.bombMeshes[i].visible = false;
    }
    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds[i].active = false;
    }
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.smokeMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.bombCursor = 0;
    this.cloudCursor = 0;
    this.previewDots.visible = false;
    this.previewRing.visible = false;
    this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const g of Object.values(this.bombGeos)) g.dispose();
    this.bombMat.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.smokeTex.dispose();
    this.dotGeo.dispose();
    this.previewMat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
  }
}

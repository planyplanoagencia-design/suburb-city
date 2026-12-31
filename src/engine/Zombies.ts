import * as THREE from 'three';
import type { BoxCollider, SafeZoneState, WalkableSurface } from '../types/game';
import { START_RADIUS } from './MissionSafeZone';
import { NavGrid, type Spot } from './NavGrid';
import { blockedBy, groundAt } from './groundSafety';
import { zombieParts } from './zombieModel';

const SOLO = 12;
const ROOM = 6;
/** Todos los que se dibujan a la vez, contando los que persiguen a otros jugadores de la sala */
const DRAWN = 36;
const HP = 100;
const RISE = 1.1;
const FALL = 0.7;
/** Corriendo vas a 9: solo te escapas si no te detienes, y aun así saltan sobre ti */
const RUN = 8.1;
const LUNGE = 13.5;
const CLAW = 1.9;
const HEAD_Y = 1.62;

type Sound = 'grunido' | 'zarpazo' | 'deshecho';

interface Zombie {
  /** '' = lo muevo yo; si no, el jugador que lo mueve */
  owner: string;
  slot: number;
  state: 'off' | 'rise' | 'live' | 'down';
  pos: THREE.Vector3;
  net: THREE.Vector3;
  yaw: number;
  netYaw: number;
  hp: number;
  t: number;
  pace: number;
  stride: number;
  speed: number;
  route: Spot[];
  think: number;
  lunge: number;
  claw: number;
  growl: number;
  flinch: number;
}

export interface Prey {
  pos: THREE.Vector3;
  /** Rapidez y dirección con que huye */
  vx: number;
  vz: number;
  /** En el aire, herido o volviendo: no se le puede atacar */
  safe: boolean;
  /** En vehículo a esta velocidad; 0 a pie */
  driving: number;
}

export interface ZombieHooks {
  hurt: (damage: number, from: THREE.Vector3) => void;
  sound: (kind: Sound, at: THREE.Vector3) => void;
  smoke: (at: THREE.Vector3) => void;
  chased: () => void;
  /** Daño a un zombi que mueve otro jugador */
  hitRemote: (owner: string, slot: number, damage: number) => void;
}

/** Fuera del área segura no se está a salvo: salen del suelo, rodean y saltan. Al volver a entrar se quedan en el borde. */
export class Zombies {
  private readonly all: Zombie[] = [];
  private readonly parts: THREE.InstancedMesh[];
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private nav: NavGrid | null = null;
  private spawnIn = 0;
  private hunting = false;
  /** Rodeado, los golpes llegan de a uno: da tiempo a reaccionar */
  private mercy = 0;
  private readonly m = new THREE.Matrix4();
  private readonly root = new THREE.Matrix4();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  /** 0.6 en Fácil, 1 en Difícil, 1.3 en Leyenda */
  public fury = 1;

  constructor(private readonly scene: THREE.Scene, private readonly hooks: ZombieHooks) {
    this.parts = zombieParts().map((g, i) => {
      const mesh = new THREE.InstancedMesh(g, this.material, DRAWN * (i > 1 ? 2 : 1));
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    for (let i = 0; i < SOLO; i++) this.all.push(this.blank('', i));
  }

  public dispose(): void {
    for (const p of this.parts) {
      this.scene.remove(p);
      p.geometry.dispose();
      p.dispose();
    }
    this.material.dispose();
  }

  public clear(): void {
    for (const z of this.all) z.state = 'off';
    this.hunting = false;
    for (const p of this.parts) p.count = 0;
  }

  private blank(owner: string, slot: number): Zombie {
    return {
      owner, slot, state: 'off', pos: new THREE.Vector3(), net: new THREE.Vector3(), yaw: 0, netYaw: 0, hp: 0, t: 0,
      pace: 0.92 + ((slot * 37) % 17) / 100, stride: slot, speed: 0, route: [], think: 0, lunge: 0, claw: 0, growl: 2 + slot * 0.4, flinch: 0,
    };
  }

  public update(dt: number, prey: Prey, zone: SafeZoneState, room: boolean, colliders: BoxCollider[], surfaces: WalkableSurface[]): void {
    this.nav ??= new NavGrid(colliders, surfaces);
    const dx = prey.pos.x - zone.centerX;
    const dz = prey.pos.z - zone.centerZ;
    const depth = Math.hypot(dx, dz) - zone.currentRadius;
    const hunt = depth > 0 && !prey.safe;
    if (hunt && !this.hunting && this.all.some((z) => !z.owner && z.state === 'live')) this.hooks.chased();
    this.hunting = hunt;

    // Cuanto más se ha cerrado la zona, más salen
    const shut = (START_RADIUS - zone.currentRadius) / START_RADIUS;
    const max = room ? ROOM : SOLO;
    const want = shut < 0.02 ? 0 : Math.min(max, Math.round((room ? 3 : 5) + shut * 9));
    this.mercy -= dt;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      const mine = this.all.filter((z) => !z.owner && z.state !== 'off');
      const free = this.all.find((z) => !z.owner && z.state === 'off' && z.slot < max);
      this.spawnIn = hunt ? 0.55 : 1.3;
      if (free && mine.length < want) this.spawn(free, prey, zone, hunt);
    }

    let planned = false;
    for (const z of this.all) {
      if (z.state === 'off') continue;
      z.t += dt;
      z.flinch = Math.max(0, z.flinch - dt);
      if (z.state === 'down') {
        if (z.t > FALL) z.state = 'off';
        continue;
      }
      if (z.state === 'rise' && z.t > RISE) z.state = 'live';
      z.growl -= dt;
      const d = Math.hypot(prey.pos.x - z.pos.x, prey.pos.z - z.pos.z);
      if (z.growl <= 0) {
        z.growl = 4 + Math.random() * 3;
        if (d < 25) this.hooks.sound('grunido', z.pos);
      }
      if (z.owner) {
        const before = z.pos.x + z.pos.z;
        z.pos.lerp(z.net, 1 - Math.exp(-9 * dt));
        z.speed = Math.min(9, (Math.abs(z.pos.x + z.pos.z - before) / dt) * 1.2);
        z.yaw += Math.atan2(Math.sin(z.netYaw - z.yaw), Math.cos(z.netYaw - z.yaw)) * Math.min(1, 10 * dt);
      } else if (z.state === 'live') {
        if (d > 60) {
          z.state = 'off';
          continue;
        }
        planned = this.hunt(z, dt, prey, zone, hunt, d, colliders, surfaces, planned) || planned;
      }
      z.stride += z.speed * dt;
    }
    this.draw();
  }

  /** Sale del suelo fuera de la zona. Si huyes, a la mitad les toca cortarte el paso */
  private spawn(z: Zombie, prey: Prey, zone: SafeZoneState, hunt: boolean): void {
    for (let k = 0; k < 14; k++) {
      const flee = Math.atan2(prey.vx, prey.vz);
      const a = hunt && k % 2 === 0 && Math.hypot(prey.vx, prey.vz) > 2 ? flee + (Math.random() - 0.5) * 1.5 : Math.random() * Math.PI * 2;
      const r = hunt ? 9 + Math.random() * 13 : 14 + Math.random() * 30;
      const x = prey.pos.x + Math.sin(a) * r;
      const y = prey.pos.z + Math.cos(a) * r;
      if (Math.hypot(x - zone.centerX, y - zone.centerZ) < zone.currentRadius + 2.5 || !this.nav!.free(x, y)) continue;
      z.state = 'rise';
      z.t = 0;
      z.hp = HP;
      z.pos.set(x, 0, y);
      z.yaw = Math.atan2(prey.pos.x - x, prey.pos.z - y);
      z.route.length = 0;
      z.speed = z.think = 0;
      z.lunge = 1 + Math.random() * 2;
      z.claw = 0;
      this.hooks.smoke(z.pos);
      return;
    }
  }

  private hunt(
    z: Zombie, dt: number, prey: Prey, zone: SafeZoneState, hunt: boolean, d: number,
    colliders: BoxCollider[], surfaces: WalkableSurface[], planned: boolean,
  ): boolean {
    const rise = prey.pos.y - z.pos.y;
    if (prey.driving > 6 && d < 2.3 && Math.abs(rise) < 1.5) {
      this.kill(z);
      return false;
    }
    // Zarpazo: levanta los brazos un instante antes, para que se pueda esquivar
    if (z.claw > 0) {
      const before = z.claw;
      z.claw -= dt;
      if (before > 0.75 && z.claw <= 0.75 && hunt && d < CLAW + 0.35 && Math.abs(rise) < 1.6 && prey.driving < 5 && this.mercy <= 0) {
        this.mercy = 0.35;
        this.hooks.sound('zarpazo', z.pos);
        this.hooks.hurt(Math.round(13 * this.fury), z.pos);
      }
    }
    let tx = prey.pos.x;
    let tz = prey.pos.z;
    let pace = RUN * z.pace * (0.85 + 0.15 * this.fury);
    if (hunt) {
      if (z.claw <= 0 && d < CLAW && Math.abs(rise) < 1.4) z.claw = 1.1;
      z.lunge -= dt;
      if (z.lunge < 0) pace = LUNGE;
      if (z.lunge < -0.55 || (z.lunge < 0 && z.lunge > -dt * 1.5 && (d > 10 || d < 2.5))) z.lunge = 2.6 + Math.random() * 2;
      if (z.claw > 0.75) pace *= 0.35;
    } else {
      // Acecha en el borde, frente a donde estés
      const a = Math.atan2(prey.pos.x - zone.centerX, prey.pos.z - zone.centerZ) + ((z.slot % 6) - 2.5) * (4 / Math.max(8, zone.currentRadius)) + Math.sin(z.t * 0.3 + z.slot) * 0.1;
      const r = zone.currentRadius + 1.6 + (z.slot % 3) * 1.5;
      tx = zone.centerX + Math.sin(a) * r;
      tz = zone.centerZ + Math.cos(a) * r;
      pace = 3.4;
    }
    let did = false;
    const far = Math.hypot(tx - z.pos.x, tz - z.pos.z);
    // En un techo tampoco estás a salvo: trepan por la pared
    if (hunt && rise > 0.6 && far < 6) {
      z.route.length = 0;
      z.pos.y = Math.min(prey.pos.y, z.pos.y + 4.2 * dt);
      if (rise > 1.2) pace *= 0.25;
      this.step(z, tx, tz, pace, dt, null, far);
    } else {
      z.think -= dt;
      if (!planned && (z.think <= 0 || z.route.length === 0) && far > 2) {
        z.think = 0.9 + Math.random() * 0.5;
        z.route = this.nav!.path({ x: z.pos.x, z: z.pos.z }, { x: tx, z: tz });
        did = true;
      }
      while (z.route.length > 0 && Math.hypot(z.route[0].x - z.pos.x, z.route[0].z - z.pos.z) < 0.9) z.route.shift();
      const next = far < 3 ? undefined : z.route[0];
      this.step(z, next?.x ?? tx, next?.z ?? tz, pace, dt, colliders, far);
      const floor = groundAt(z.pos.x, z.pos.z, z.pos.y, surfaces);
      z.pos.y = z.pos.y > floor ? Math.max(floor, z.pos.y - 9 * dt) : floor;
    }
    for (const o of this.all) {
      if (o === z || o.state !== 'live') continue;
      const ox = z.pos.x - o.pos.x;
      const oz = z.pos.z - o.pos.z;
      const gap = Math.hypot(ox, oz);
      if (gap < 0.9 && gap > 0.01) this.slide(z, (ox / gap) * dt * 2.5, (oz / gap) * dt * 2.5, colliders);
    }
    // El área segura no la pisan
    const cx = z.pos.x - zone.centerX;
    const cz = z.pos.z - zone.centerZ;
    const c = Math.hypot(cx, cz);
    if (c < zone.currentRadius + 0.6) {
      z.pos.x = zone.centerX + (cx / Math.max(0.01, c)) * (zone.currentRadius + 0.6);
      z.pos.z = zone.centerZ + (cz / Math.max(0.01, c)) * (zone.currentRadius + 0.6);
    }
    const look = Math.atan2(prey.pos.x - z.pos.x, prey.pos.z - z.pos.z);
    z.yaw += Math.atan2(Math.sin(look - z.yaw), Math.cos(look - z.yaw)) * Math.min(1, 9 * dt);
    return did;
  }

  private step(z: Zombie, x: number, y: number, pace: number, dt: number, colliders: BoxCollider[] | null, far: number): void {
    const dx = x - z.pos.x;
    const dz = y - z.pos.z;
    const d = Math.hypot(dx, dz);
    const goal = far < 1.1 || d < 0.05 || z.flinch > 0.12 ? 0 : pace;
    z.speed += (goal - z.speed) * Math.min(1, 7 * dt);
    if (d < 0.05) return;
    const k = Math.min(d, z.speed * dt) / d;
    this.slide(z, dx * k, dz * k, colliders);
  }

  private slide(z: Zombie, dx: number, dz: number, colliders: BoxCollider[] | null): void {
    // Si ya está dentro de algo (bajó de un techo), se le deja salir
    const stuck = colliders && blockedBy(z.pos.x, z.pos.z, z.pos.y, 0.35, colliders);
    if (!colliders || stuck || !blockedBy(z.pos.x + dx, z.pos.z, z.pos.y, 0.35, colliders)) z.pos.x += dx;
    if (!colliders || stuck || !blockedBy(z.pos.x, z.pos.z + dz, z.pos.y, 0.35, colliders)) z.pos.z += dz;
  }

  // ===== Disparos y explosiones =====

  /** Zombi más cercano que cruza el tramo a-b, o -1. En `out` queda el punto del impacto */
  public hitBy(a: THREE.Vector3, b: THREE.Vector3, radius: number, out: THREE.Vector3): number {
    let found = -1;
    let best = Infinity;
    this.w.subVectors(b, a);
    const len = this.w.length();
    if (len < 0.001) return -1;
    this.w.divideScalar(len);
    this.all.forEach((z, i) => {
      if (z.state !== 'live' && z.state !== 'rise') return;
      const low = z.state === 'rise' ? (1 - z.t / RISE) * 2 : 0;
      for (const [h, r] of [[HEAD_Y + 0.05, 0.3], [1.15, 0.36], [0.6, 0.32]]) {
        this.v.set(z.pos.x, z.pos.y + h - low, z.pos.z);
        const along = THREE.MathUtils.clamp(this.v.clone().sub(a).dot(this.w), 0, len);
        const miss = this.v.sub(a).addScaledVector(this.w, -along).length();
        const hit = along - Math.sqrt(Math.max(0, (r + radius) ** 2 - miss * miss));
        if (miss > r + radius || hit > best) continue;
        best = hit;
        found = i;
      }
    });
    if (found >= 0) out.copy(a).addScaledVector(this.w, Math.max(0, best));
    return found;
  }

  public isHead(i: number, at: THREE.Vector3): boolean {
    return at.y - this.all[i].pos.y > 1.4;
  }

  /** Devuelve true si cayó. Los de otro jugador solo se le avisan: él lleva la cuenta */
  public damage(i: number, amount: number): boolean {
    const z = this.all[i];
    if (!z || z.state === 'off' || z.state === 'down') return false;
    z.flinch = 0.22;
    if (z.owner) {
      this.hooks.hitRemote(z.owner, z.slot, Math.round(amount));
      return false;
    }
    z.hp -= amount;
    if (z.hp > 0) return false;
    this.kill(z);
    return true;
  }

  public damageSlot(slot: number, amount: number): void {
    this.damage(this.all.findIndex((z) => !z.owner && z.slot === slot), amount);
  }

  /** Deshace en humo a los que estén dentro del radio y devuelve cuántos */
  public blast(p: THREE.Vector3, radius: number, amount = 999): number {
    let n = 0;
    this.all.forEach((z, i) => {
      if ((z.state !== 'live' && z.state !== 'rise') || Math.hypot(z.pos.x - p.x, z.pos.y + 0.9 - p.y, z.pos.z - p.z) > radius + 0.5) return;
      if (this.damage(i, amount) || (z.owner && amount >= HP)) n++;
    });
    return n;
  }

  private kill(z: Zombie): void {
    z.state = 'down';
    z.t = 0;
    this.hooks.sound('deshecho', z.pos);
    this.hooks.smoke(z.pos);
  }

  // ===== Sala =====

  public snapshot(): Array<number[] | 0> {
    const r = (n: number) => Math.round(n * 10) / 10;
    return this.all.filter((z) => !z.owner && z.slot < ROOM).map((z) => (z.state === 'live' || z.state === 'rise' ? [r(z.pos.x), r(z.pos.y), r(z.pos.z), r(z.yaw)] : 0));
  }

  public get active(): boolean {
    return this.all.some((z) => !z.owner && z.state !== 'off');
  }

  public setRemote(owner: string, rows: ReadonlyArray<number[] | 0>): void {
    rows.forEach((row, slot) => {
      let z = this.all.find((o) => o.owner === owner && o.slot === slot);
      if (!row) {
        if (z && (z.state === 'live' || z.state === 'rise')) this.kill(z);
        return;
      }
      if (!z) this.all.push((z = this.blank(owner, slot)));
      z.net.set(row[0], row[1], row[2]);
      z.netYaw = row[3];
      if (z.state === 'off' || z.state === 'down' || z.pos.distanceToSquared(z.net) > 100) {
        z.pos.copy(z.net);
        z.yaw = z.netYaw;
        z.state = 'rise';
        z.t = 0;
      }
    });
  }

  /** Se fue de la sala: sus zombis se van con él */
  public keepOwners(ids: ReadonlyMap<string, unknown>): void {
    for (const z of this.all) if (z.owner && !ids.has(z.owner)) z.state = 'off';
  }

  // ===== Dibujo: cuatro órdenes a la GPU para todos =====

  private put(part: number, at: number, x: number, y: number, z: number, rx: number, rz: number): void {
    this.m.makeRotationFromEuler(this.e.set(rx, 0, rz)).setPosition(x, y, z).premultiply(this.root);
    this.parts[part].setMatrixAt(at, this.m);
  }

  private draw(): void {
    let n = 0;
    for (const z of this.all) {
      if (z.state === 'off' || n >= DRAWN) continue;
      const up = z.state === 'rise' ? Math.min(1, z.t / RISE) : 1;
      const fall = z.state === 'down' ? Math.min(1, z.t / FALL) : 0;
      const swing = Math.sin(z.stride * 1.9);
      const run = Math.min(1, z.speed / 6);
      const sway = Math.sin(z.t * 2.1 + z.slot) * 0.06;
      this.root.makeRotationFromEuler(this.e.set(-fall * 1.3 - (z.flinch > 0 ? 0.2 : 0), z.yaw, sway + swing * 0.05 * run, 'YXZ'));
      this.root.setPosition(z.pos.x, z.pos.y - (1 - up) * 2 - fall * 0.7, z.pos.z);
      const lean = 0.22 + run * 0.35;
      const hx = Math.sin(lean) * 0.74;
      const hy = 0.86 + Math.cos(lean) * 0.74 + Math.abs(swing) * 0.04 * run;
      // Los brazos se alzan antes del zarpazo y bajan con él; al salir del suelo, buscan hacia arriba
      const reach = z.claw > 0.75 ? 2.5 : z.claw > 0.5 ? 0.5 : 1.05 + run * 0.35;
      const arms = -(up < 1 ? 2.6 : reach) + swing * 0.22 * run;
      this.put(0, n, 0, hy, hx, 0.05 + sway * 2, sway * 3 + 0.12);
      this.put(1, n, 0, 0.86, 0, lean, 0);
      const sy = 0.86 + Math.cos(lean) * 0.64;
      const sz = Math.sin(lean) * 0.64;
      this.put(2, n * 2, 0.32, sy, sz, arms, 0.16);
      this.put(2, n * 2 + 1, -0.32, sy, sz, arms + 0.3 - swing * 0.44 * run, -0.16);
      this.put(3, n * 2, 0.13, 0.86, 0, swing * 0.75 * run + 0.08, 0.1);
      this.put(3, n * 2 + 1, -0.13, 0.86, 0, -swing * 0.75 * run - 0.08, -0.1);
      n++;
    }
    this.parts.forEach((p, i) => {
      p.count = i > 1 ? n * 2 : n;
      p.instanceMatrix.needsUpdate = true;
    });
  }
}

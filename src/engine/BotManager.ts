import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARMOR, BOT_PROFILES, MAP_HALF_SIZE, WEAPONS } from '../config/constants';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, DifficultyConfig } from '../config/difficulty';
import { BoxCollider, GameMode, SafeZoneState, ThrowableType, WalkableSurface, WeaponId } from '../types/game';
import { AvatarRig, buildAvatar, createNameTagSprite } from './AvatarBuilder';
import { blockedBy, groundAt, lineBlocked, rayWorld, unstick } from './groundSafety';
import { disposeTree } from './mergeStatic';
import type { DrivableVehicle, VehicleSystem } from './VehicleSystem';

/** Cómo pelea un bot con cada arma */
interface BotGun {
  damage: number;
  /** Balas por ráfaga */
  burst: number;
  /** Pausa entre ráfagas */
  rest: number;
  /** Distancia a la que le gusta pelear */
  prefer: number;
  /** Desde aquí pierde puntería */
  reach: number;
}

const BOT_GUNS: Record<WeaponId, BotGun> = {
  m4_suburbio: { damage: 7, burst: 4, rest: 1.0, prefer: 20, reach: 42 },
  ak_chambers: { damage: 9, burst: 3, rest: 1.15, prefer: 24, reach: 46 },
  mp40_barrio: { damage: 5, burst: 6, rest: 0.9, prefer: 11, reach: 22 },
  m1887_20: { damage: 20, burst: 1, rest: 1.2, prefer: 6, reach: 12 },
  awm_estero: { damage: 42, burst: 1, rest: 2.6, prefer: 44, reach: 90 },
};
const BOT_WEAPONS: readonly WeaponId[] = ['m4_suburbio', 'mp40_barrio', 'ak_chambers', 'm1887_20', 'awm_estero'];
/** Contra otros bots pegan menos: la partida la decide el jugador */
const BOT_VS_BOT = 0.5;
/** Daño que deja pasar la protección: [cuerpo, cabeza] */
const BOT_ARMOR: ReadonlyArray<readonly [number, number]> = [[1, 1], [0.72, 1], [0.62, 0.72]];

/** Lo que un bot sabe y está haciendo */
interface BotMind {
  sees: boolean;
  losTimer: number;
  /** Segundos seguidos viendo al objetivo: de aquí salen la reacción y la puntería */
  track: number;
  react: number;
  /** Última posición conocida y cuánto hace */
  memory: THREE.Vector3;
  memoryAge: number;
  burstLeft: number;
  /** Turno para disparar al jugador (nunca disparan todos a la vez) */
  turn: number;
  strafe: number;
  strafeTimer: number;
  crouch: boolean;
  /** Cuenta del francotirador antes de tirar; el láser avisa */
  charge: number;
  blind: number;
  cover: number;
  detour: number;
  detourSide: number;
  /** Se ve en el minimapa mientras sea mayor que 0 */
  reveal: number;
  crouchBlend: number;
}

export interface BotEntity {
  id: string;
  name: string;
  isAlly: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  rig: AvatarRig;
  bodyHitbox: THREE.Mesh;
  headHitbox: THREE.Mesh;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  fireCooldown: number;
  moveTimer: number;
  weaponName: string;
  weaponId: WeaponId;
  /** 0 nada, 1 chaleco, 2 chaleco y casco */
  armor: number;
  mind: BotMind;
  zoneDamage: number;
  netPos: THREE.Vector3;
  netRot: number;
  tag: THREE.Sprite;
  /** Asiento ocupado en la Tricimoto/Camioneta del jugador (-1 si va a pie, 2 si maneja) */
  passengerSeat: -1 | 0 | 1 | 2;
}

export interface BotFireEvent {
  from: THREE.Vector3;
  to: THREE.Vector3;
  hitsPlayer: boolean;
  damage: number;
  botName: string;
  botIndex: number;
  weaponId: WeaponId;
  /** Le habría dado en la cabeza: el casco cuenta */
  head: boolean;
  /** Jugador remoto al que va el tiro; vacío si es el jugador local u otro bot */
  targetId: string;
}

export interface RemoteTarget {
  id: string;
  pos: THREE.Vector3;
  /** Altura a la que asoma: agacharse también cubre a los demás jugadores */
  height: number;
}

export interface BotThrow {
  kind: ThrowableType;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** Lo que los bots necesitan saber del mundo en cada cuadro */
export interface BotWorld {
  playerPos: THREE.Vector3;
  /** El jugador no puede ser atacado: va en el aire al empezar o ya cayó */
  playerSafe: boolean;
  /** Altura del cuerpo del jugador: agacharse o echarse sí sirve de cobertura */
  playerHeight: number;
  /** 0 a 1: cuánto cuesta darle por cómo se mueve */
  playerEvasion: number;
  safeZone: SafeZoneState;
  colliders: BoxCollider[];
  surfaces: WalkableSurface[];
  others: RemoteTarget[];
  smoke: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  vehicle: DrivableVehicle | null;
  vehicles: VehicleSystem;
}

const newMind = (): BotMind => ({
  sees: false, losTimer: Math.random() * 0.2, track: 0, react: 0, memory: new THREE.Vector3(), memoryAge: 99,
  burstLeft: 0, turn: 0, strafe: Math.random() < 0.5 ? -1 : 1, strafeTimer: 0, crouch: false, charge: 0,
  blind: 0, cover: 0, detour: 0, detourSide: 1, reveal: 0, crouchBlend: 0,
});

const armorGeos: THREE.BufferGeometry[] = [];
const armorMats: THREE.Material[] = [];
/** Chaleco (y casco) visibles: el jugador puede saber a quién le costará más tumbar */
/** Chaleco (1) o chaleco y casco (2 o más), visible en bots y en los demás jugadores */
export function armorMesh(level: number): THREE.Mesh {
  if (armorGeos.length === 0) {
    const vest = new THREE.BoxGeometry(0.52, 0.44, 0.36).translate(0, 1.1, 0).toNonIndexed();
    const helmet = new THREE.SphereGeometry(0.215, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.52).translate(0, 1.66, -0.01).toNonIndexed();
    armorGeos.push(vest, mergeGeometries([vest, helmet], false)!);
    armorMats.push(...[ARMOR[1], ARMOR[2]].map((a) => new THREE.MeshLambertMaterial({ color: a.color })));
  }
  const m = new THREE.Mesh(armorGeos[Math.min(level, 2) - 1], armorMats[Math.min(level, 2) - 1]);
  m.userData.sharedAsset = true;
  return m;
}

export class BotManager {
  public readonly group = new THREE.Group();
  private bots: BotEntity[] = [];
  private readonly vDir = new THREE.Vector3();
  private readonly vCamDir = new THREE.Vector3();
  private readonly vToBot = new THREE.Vector3();
  private readonly vAim = new THREE.Vector3();
  /** Con partida compartida, la vida la lleva el servidor: aquí solo se avisa el daño */
  public onSharedDamage: ((index: number, damage: number) => void) | null = null;
  /** Un bot tumbó a otro (solo partida local) */
  public onBotKill: ((killer: BotEntity, victim: BotEntity) => void) | null = null;
  /** Se llenan en cada update(); el motor los dibuja */
  public readonly throws: BotThrow[] = [];
  public readonly lasers: Array<{ from: THREE.Vector3; to: THREE.Vector3; urgent: boolean }> = [];

  private cfg: DifficultyConfig = DIFFICULTIES[DEFAULT_DIFFICULTY];
  private bombTimer = 12;
  private readonly vEye = new THREE.Vector3();
  private readonly vTgt = new THREE.Vector3();
  private readonly ndcA = new THREE.Vector3();
  private readonly tagSlots: Array<{ x: number; y: number }> = [];

  public setDifficulty(cfg: DifficultyConfig): void {
    this.cfg = cfg;
    this.bombTimer = cfg.bombEvery;
  }

  public spawnBots(spawns: Array<{ x: number; z: number }>, mode: GameMode): void {
    this.clear();
    const allyCount = mode === 'squad' ? 3 : 0;
    const count = Math.min(BOT_PROFILES.length, spawns.length, 11);

    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < count; i++) {
      const profile = BOT_PROFILES[i];
      const sp = spawns[i];
      const isAlly = i < allyCount;
      const rig = buildAvatar(profile, false);
      const weaponId = BOT_WEAPONS[i % BOT_WEAPONS.length];
      rig.weaponModel?.setWeapon(weaponId);
      const armor = isAlly ? 1 : this.cfg.armor[i % this.cfg.armor.length];
      if (armor > 0) rig.bodyGroup.add(armorMesh(armor));

      const tag = createNameTagSprite(profile.name, isAlly ? '#22c55e' : '#ef4444', isAlly);
      tag.position.set(0, 2.15, 0);
      rig.root.add(tag);

      const botId = `bot_${i}`;
      // Hitboxes invisibles amplias y limpias para cuerpo + HEADSHOT real estilo Free Fire
      const bodyHitbox = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.15, 0.72), invisibleMat);
      bodyHitbox.position.set(0, 0.75, 0);
      bodyHitbox.userData = { botId, isHead: false };
      rig.root.add(bodyHitbox);

      const headHitbox = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), invisibleMat);
      headHitbox.position.set(0, 1.56, 0);
      headHitbox.userData = { botId, isHead: true };
      rig.root.add(headHitbox);

      const pos = new THREE.Vector3(sp.x, 0, sp.z);
      rig.root.position.copy(pos);
      this.group.add(rig.root);

      this.bots.push({
        id: botId,
        name: profile.name,
        isAlly,
        alive: true,
        hp: 100,
        maxHp: 100,
        rig,
        bodyHitbox,
        headHitbox,
        pos,
        targetPos: pos.clone(),
        fireCooldown: 1.5 + Math.random() * 2,
        moveTimer: 0.5 + Math.random() * 2,
        weaponName: WEAPONS[weaponId].name,
        weaponId,
        armor,
        mind: newMind(),
        zoneDamage: 0,
        netPos: pos.clone(),
        netRot: 0,
        tag,
        passengerSeat: -1,
      });
    }
  }

  /** Sube hasta `capacity` aliados vivos al asiento trasero de la Tricimoto/Camioneta para atacar el otro barrio. */
  public boardVehicle(capacity: number, nearPos: THREE.Vector3): string[] {
    for (const b of this.bots) b.passengerSeat = -1;
    if (capacity <= 0) return [];
    const allies = this.bots
      .filter((b) => b.alive && b.isAlly)
      .sort((a, b) => a.pos.distanceToSquared(nearPos) - b.pos.distanceToSquared(nearPos));
    const boarded: string[] = [];
    const maxSeats = Math.min(2, capacity, allies.length);
    for (let s = 0; s < maxSeats; s++) {
      allies[s].passengerSeat = s as 0 | 1;
      boarded.push(allies[s].name);
    }
    return boarded;
  }

  /** Un aliado que va a bordo toma el volante, o lo devuelve */
  public setAllyDriver(on: boolean): string {
    const b = this.bots.find((o) => o.alive && (on ? o.passengerSeat === 0 : o.passengerSeat === 2));
    if (!b) return '';
    b.passengerSeat = on ? 2 : 0;
    return b.name;
  }

  public seatTaken(seat: 0 | 1 | 2): boolean {
    return this.bots.some((b) => b.alive && b.passengerSeat === seat);
  }

  /** Baja de forma segura a los aliados del vehículo al detenerse. */
  public disembarkAll(
    vehiclePos: THREE.Vector3,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
    seat = -1,
  ): void {
    let idx = 0;
    for (const b of this.bots) {
      if (b.passengerSeat < 0 || (seat >= 0 && b.passengerSeat !== seat)) continue;
      b.passengerSeat = -1;
      const side = idx === 0 ? -1.9 : 1.9;
      idx++;
      b.pos.set(vehiclePos.x + side, Math.max(0, vehiclePos.y), vehiclePos.z - 1.2);
      unstick(b.pos, 0.45, colliders, surfaces);
      b.rig.root.position.copy(b.pos);
    }
  }

  public clear(): void {
    disposeTree(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.bots = [];
  }

  public getEnemyHitObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const b of this.bots) {
      if (!b.alive || b.isAlly) continue;
      out.push(b.headHitbox, b.bodyHitbox);
    }
    return out;
  }

  public getAliveBots(): BotEntity[] {
    return this.bots.filter((b) => b.alive);
  }

  public getAliveEnemiesCount(): number {
    let n = 0;
    for (const b of this.bots) if (b.alive && !b.isAlly) n++;
    return n;
  }

  public getAliveAllies(): BotEntity[] {
    return this.bots.filter((b) => b.alive && b.isAlly);
  }

  public damageBot(
    botId: string,
    damage: number,
  ): { bot: BotEntity; eliminated: boolean } | null {
    const bot = this.bots.find((b) => b.id === botId && b.alive && !b.isAlly);
    if (!bot) return null;
    bot.hp -= damage;
    if (bot.hp <= 0) {
      bot.hp = 0;
      bot.alive = false;
      bot.rig.root.visible = false;
      return { bot, eliminated: true };
    }
    return { bot, eliminated: false };
  }

  /** Daño real tras el chaleco o el casco del bot. Se aplica antes de restar vida o de avisar al servidor. */
  public mitigate(index: number, damage: number, head: boolean): number {
    const b = this.bots[index];
    return b ? Math.max(1, Math.round(damage * BOT_ARMOR[b.armor][head ? 1 : 0])) : damage;
  }

  /** Le dieron: se entera de dónde viene el tiro y busca cubrirse */
  public alert(index: number, from: THREE.Vector3): void {
    const b = this.bots[index];
    if (!b || !b.alive || b.isAlly) return;
    b.mind.memory.copy(from);
    b.mind.memoryAge = 0;
    b.mind.strafeTimer = 0;
    if (b.hp < 45 && b.mind.cover <= 0 && Math.random() < this.cfg.tactics) b.mind.cover = 2.6;
  }

  /** Un disparo se oye: los rivales cercanos van a investigar */
  public hear(pos: THREE.Vector3, radius: number): void {
    for (const b of this.bots) {
      if (!b.alive || b.isAlly || b.mind.sees || b.mind.memoryAge < 2) continue;
      if (b.pos.distanceToSquared(pos) > radius * radius) continue;
      b.mind.memory.set(pos.x + (Math.random() - 0.5) * 8, 0, pos.z + (Math.random() - 0.5) * 8);
      b.mind.memoryAge = 1;
      b.moveTimer = 0;
    }
  }

  /** Bomba cegadora. Devuelve a cuántos rivales dejó sin ver. */
  public blindAround(x: number, y: number, z: number, radius: number, colliders: BoxCollider[], seconds: number): number {
    let n = 0;
    this.vEye.set(x, y + 0.3, z);
    for (const b of this.bots) {
      if (!b.alive || b.isAlly) continue;
      this.vTgt.set(b.pos.x, b.pos.y + 1.4, b.pos.z);
      const d = this.vTgt.distanceTo(this.vEye);
      if (d > radius || lineBlocked(this.vEye, this.vTgt, colliders)) continue;
      b.mind.blind = Math.max(b.mind.blind, seconds * (1.1 - d / radius / 2));
      b.mind.charge = b.mind.burstLeft = b.mind.track = 0;
      n++;
    }
    return n;
  }

  /** Rivales que el minimapa puede mostrar según la dificultad, más todos los aliados */
  public getRadarBots(): BotEntity[] {
    return this.bots.filter((b) => b.alive && (b.isAlly || this.cfg.radar || b.mind.reveal > 0));
  }

  /**
   * Muestra solo los nombres que se pueden leer y separa los que caerían uno encima de otro:
   * el segundo sube lo justo en pantalla.
   */
  public layoutTags(camera: THREE.PerspectiveCamera): void {
    const slots = this.tagSlots;
    slots.length = 0;
    const perM = 1 / Math.tan((camera.fov * Math.PI) / 360); // alto en pantalla de 1 m a 1 m de distancia
    const near = this.bots
      .filter((b) => {
        // Con la mira telescópica el nombre taparía al rival
        const max = b.isAlly ? 45 : camera.fov < 30 ? 0 : this.cfg.enemyTags;
        b.tag.visible = b.alive && b.pos.distanceToSquared(camera.position) < max * max;
        return b.tag.visible;
      })
      .sort((a, b) => a.pos.distanceToSquared(camera.position) - b.pos.distanceToSquared(camera.position));
    for (const b of near) {
      const base = b.passengerSeat >= 0 ? 2.5 : 2.15;
      this.ndcA.set(b.pos.x, b.pos.y + base, b.pos.z).project(camera);
      if (this.ndcA.z > 1) {
        b.tag.visible = false;
        continue;
      }
      const dist = Math.max(1, b.pos.distanceTo(camera.position));
      // De lejos el letrero se agranda un poco para seguir siendo legible, y de cerca no tapa la vista
      const size = THREE.MathUtils.clamp(dist / 9, 0.75, 2.2) * Math.min(1, camera.fov / 45);
      b.tag.scale.set(1.6 * size, 0.4 * size, 1);
      const h = (0.34 * size * perM) / dist;
      const w = (1.5 * size * perM) / dist / camera.aspect;
      let y = this.ndcA.y;
      for (let pass = 0; pass < 4; pass++) {
        const hit = slots.find((s) => Math.abs(s.x - this.ndcA.x) < w && Math.abs(s.y - y) < h);
        if (!hit) break;
        y = hit.y + h * 1.02;
      }
      slots.push({ x: this.ndcA.x, y });
      b.tag.position.y = base + ((y - this.ndcA.y) * dist) / perM;
    }
  }

  // ===== Partida compartida =====

  public indexOf(botId: string): number {
    return this.bots.findIndex((b) => b.id === botId);
  }

  public getBot(index: number): BotEntity | undefined {
    return this.bots[index];
  }

  /** Aplica la vida que manda el servidor. Devuelve true si el bot acaba de caer. */
  public setHp(index: number, hp: number): boolean {
    const b = this.bots[index];
    if (!b) return false;
    const fell = b.alive && hp <= 0;
    b.hp = hp;
    b.alive = hp > 0;
    b.rig.root.visible = b.alive;
    return fell;
  }

  public snapshot(): number[][] {
    const r = (n: number) => Math.round(n * 100) / 100;
    return this.bots.map((b) => {
      const yaw = b.rig.root.rotation.y;
      return [r(b.pos.x), r(b.pos.y), r(b.pos.z), r(Math.atan2(Math.sin(yaw), Math.cos(yaw)))];
    });
  }

  public applySnapshot(rows: number[][]): void {
    rows.forEach((row, i) => {
      const b = this.bots[i];
      if (!b) return;
      b.netPos.set(row[0], row[1], row[2]);
      b.netRot = row[3];
    });
  }

  /** Este celular no mueve a los bots: solo sigue las posiciones que llegan. */
  public follow(dt: number): void {
    const k = Math.min(1, dt * 9);
    for (const b of this.bots) {
      if (!b.alive) continue;
      const dist = b.pos.distanceTo(b.netPos);
      if (dist > 12) b.pos.copy(b.netPos);
      else b.pos.lerp(b.netPos, k);
      const speed = dist > 0.12 ? 4.6 : 0;
      const turn = b.netRot - b.rig.root.rotation.y;
      b.rig.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
      b.rig.root.position.copy(b.pos);
      b.rig.animate({
        dt,
        speed,
        grounded: true,
        crouching: false,
        prone: false,
        freefall: false,
        parachuting: false,
        aiming: false,
        shooting: false,
        leanStrafe: 0,
        leanForward: speed > 0 ? 1 : 0,
      });
    }
  }

  /** Asistencia de apuntado suave estilo Free Fire: busca enemigo cerca del centro de pantalla */
  public findAimAssistTarget(
    camera: THREE.PerspectiveCamera,
    maxAngle: number,
    colliders: BoxCollider[],
    isSmokeBlocked?: (a: THREE.Vector3, b: THREE.Vector3) => boolean,
  ): THREE.Vector3 | null {
    let found = false;
    let bestScore = maxAngle;
    const camPos = camera.position;
    const camDir = this.vCamDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const camYaw = Math.atan2(camDir.x, camDir.z);
    const camRise = Math.asin(THREE.MathUtils.clamp(camDir.y, -1, 1));
    const toBot = this.vToBot;

    for (const b of this.bots) {
      if (!b.alive || b.isAlly) continue;
      toBot.set(b.pos.x, b.pos.y + 1.05, b.pos.z).sub(camPos);
      const dist = toBot.length();
      if (dist > 68 || dist < 1.5) continue;
      toBot.divideScalar(dist);
      const side = Math.atan2(toBot.x, toBot.z) - camYaw;
      const rise = Math.asin(THREE.MathUtils.clamp(toBot.y, -1, 1)) - camRise;
      // De lado exige apuntar; de alto perdona más, que es lo difícil con el pulgar
      const angle = Math.hypot(Math.atan2(Math.sin(side), Math.cos(side)), rise / 2.4);
      // Nunca ayuda a apuntar a alguien que está detrás de pared o cortina de humo
      if (angle < bestScore && rayWorld(camPos, toBot, dist, colliders) >= dist - 0.5) {
        this.vAim.set(b.pos.x, b.pos.y + 1.05, b.pos.z);
        if (isSmokeBlocked && isSmokeBlocked(camPos, this.vAim)) continue;
        bestScore = angle;
        found = true;
      }
    }
    return found ? this.vAim : null;
  }

  public update(dt: number, w: BotWorld): BotFireEvent[] {
    const fires: BotFireEvent[] = [];
    this.throws.length = 0;
    this.lasers.length = 0;
    this.bombTimer -= dt;
    let turns = 0;
    for (const b of this.bots) if (b.alive && b.mind.turn > 0) turns++;

    for (let index = 0; index < this.bots.length; index++) {
      const b = this.bots[index];
      if (!b.alive) continue;
      const m = b.mind;
      const gun = BOT_GUNS[b.weaponId];
      b.moveTimer -= dt;
      b.fireCooldown -= dt;
      m.memoryAge += dt;
      m.reveal = Math.max(0, m.reveal - dt);
      m.blind = Math.max(0, m.blind - dt);
      m.cover = Math.max(0, m.cover - dt);

      // Si el aliado va atrás en la Tricimoto, viaja con el jugador y dispara en movimiento
      const riding = b.isAlly && b.passengerSeat >= 0 && w.vehicle !== null;
      if (riding) w.vehicles.getSeatWorldPosition(w.vehicle!, b.passengerSeat === 2 ? 'driver' : (b.passengerSeat as 0 | 1), b.pos);

      // ===== 1. ¿A quién? El más cercano que esté a la vista =====
      this.vEye.set(b.pos.x, b.pos.y + (m.crouch ? 1.1 : 1.45), b.pos.z);
      let target: THREE.Vector3 | null = null;
      let targetHeight = 1.15;
      let targetBot = -1;
      let targetId = '';
      let isPlayer = false;
      let best = this.cfg.view * (b.weaponId === 'awm_estero' ? 1.25 : 1);
      if (!b.isAlly) {
        const d = w.playerSafe ? Infinity : b.pos.distanceTo(w.playerPos);
        if (d < best) {
          best = d;
          target = w.playerPos;
          targetHeight = w.playerHeight;
          isPlayer = true;
        }
        for (const o of w.others) {
          const dd = b.pos.distanceTo(o.pos);
          if (dd < best) {
            best = dd;
            target = o.pos;
            targetHeight = o.height;
            targetId = o.id;
            isPlayer = true;
          }
        }
      }
      for (let k = 0; k < this.bots.length; k++) {
        const o = this.bots[k];
        if (!o.alive || o.isAlly === b.isAlly) continue;
        // Un rival prefiere al jugador salvo que tenga a un aliado claramente más cerca
        const d = b.pos.distanceTo(o.pos) * (isPlayer ? 1.5 : 1);
        if (d < best && d < 42) {
          best = d;
          target = o.pos;
          targetHeight = 1.15;
          targetBot = k;
          targetId = '';
          isPlayer = false;
        }
      }

      // ===== 2. ¿Lo ve? Paredes, Gloo y humo tapan; por la espalda no ve de lejos =====
      m.losTimer -= dt;
      if (target && m.losTimer <= 0) {
        m.losTimer = 0.14 + Math.random() * 0.06;
        this.vTgt.set(target.x, target.y + targetHeight, target.z);
        const yaw = Math.atan2(target.x - b.pos.x, target.z - b.pos.z) - b.rig.root.rotation.y;
        const front = Math.cos(yaw) > -0.1 || best < 9 || m.memoryAge < 4;
        const saw = m.sees;
        m.sees = m.blind <= 0 && front && !lineBlocked(this.vEye, this.vTgt, w.colliders) && !w.smoke(this.vEye, this.vTgt);
        if (m.sees && !saw) {
          // Si lo perdió hace nada, reacciona más rápido
          m.react = this.cfg.reaction * (m.memoryAge < 2.5 ? 0.55 : 1) * (0.85 + Math.random() * 0.4);
          m.track = 0;
        }
      }
      if (!target || m.blind > 0) m.sees = false;
      if (m.sees && target) {
        m.track += dt;
        m.memory.copy(target);
        m.memoryAge = 0;
      } else {
        m.track = 0;
        m.burstLeft = 0;
        m.charge = 0;
      }

      // ===== 3. Turnos: solo unos pocos rivales tiran a la vez al jugador =====
      if (m.turn > 0) {
        m.turn -= dt;
        if (!m.sees || !isPlayer) m.turn = 0;
        if (m.turn <= 0) {
          turns--;
          m.turn = 0;
          b.fireCooldown = Math.max(b.fireCooldown, 0.8);
        }
      }
      const atWheel = riding && b.passengerSeat === 2; // con las manos en el volante no dispara
      let mayFire = m.sees && m.track > m.react && !atWheel;
      if (mayFire && isPlayer && m.turn <= 0) {
        if (turns < this.cfg.shooters && b.fireCooldown <= 0) {
          m.turn = 4 + Math.random() * 2;
          turns++;
        } else mayFire = false;
      }

      // ===== 4. Moverse =====
      let speed = 0;
      if (!riding) {
        speed = this.move(b, dt, w, m.sees && target ? target : null, gun.prefer, best);
        const floor = groundAt(b.pos.x, b.pos.z, 0, w.surfaces);
        b.pos.y = floor <= 0.7 ? floor : 0;
      } else {
        b.rig.root.rotation.y = w.vehicle!.rotY;
      }
      const crouched = m.crouch && !riding;
      m.crouchBlend = THREE.MathUtils.damp(m.crouchBlend, crouched ? 1 : 0, 10, dt);
      b.headHitbox.position.y = 1.56 - 0.3 * m.crouchBlend;
      b.bodyHitbox.position.y = 0.75 - 0.18 * m.crouchBlend;

      // ===== 5. Girar hacia el objetivo, hacia donde lo vio por última vez, o hacia donde camina =====
      const face = m.sees && target ? target : m.memoryAge < 3 && m.blind <= 0 ? m.memory : null;
      if (atWheel) {
        // mira al camino
      } else if (m.blind > 0) {
        b.rig.root.rotation.y += Math.sin(m.blind * 7) * dt * 3;
      } else if (face || speed > 0.2) {
        const yaw = face ? Math.atan2(face.x - b.pos.x, face.z - b.pos.z) : Math.atan2(this.vDir.x, this.vDir.z);
        const turn = yaw - b.rig.root.rotation.y;
        b.rig.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 9);
      }

      // ===== 6. Disparar =====
      let shooting = false;
      if (mayFire && target && b.fireCooldown <= 0) {
        this.vTgt.set(target.x, target.y + targetHeight, target.z);
        if (b.weaponId === 'awm_estero' && m.charge < 1.15) {
          // El francotirador avisa con un láser: hay tiempo de cubrirse o de moverse
          m.charge += dt;
          this.lasers.push({ from: this.vEye.clone(), to: this.vTgt.clone(), urgent: m.charge > 0.75 });
        } else {
          if (m.burstLeft <= 0) m.burstLeft = gun.burst;
          m.burstLeft--;
          b.fireCooldown = m.burstLeft > 0 ? WEAPONS[b.weaponId].fireRate * 1.35 : gun.rest * (0.8 + Math.random() * 0.5);
          m.charge = 0;
          m.reveal = 2.5;
          shooting = true;
          fires.push(this.shoot(b, index, gun, best, isPlayer, targetBot, targetId, w));
        }
      }

      // ===== 7. Bombas: contra quien se queda escondido, nunca de seguido =====
      if (
        !b.isAlly && this.cfg.bombEvery > 0 && this.bombTimer <= 0 && m.blind <= 0 && m.memoryAge > 1.2 && m.memoryAge < 7 &&
        ((!w.playerSafe && m.memory.distanceToSquared(w.playerPos) < 100) ||
          w.others.some((o) => m.memory.distanceToSquared(o.pos) < 100))
      ) {
        const d = b.pos.distanceTo(m.memory);
        if (d > 9 && d < 25) {
          this.bombTimer = this.cfg.bombEvery * (0.8 + Math.random() * 0.5);
          m.reveal = 2.5;
          this.throws.push({
            kind: Math.random() < 0.78 ? 'granada' : 'humo',
            from: new THREE.Vector3(b.pos.x, b.pos.y + 1.7, b.pos.z),
            to: m.memory.clone(),
          });
        }
      }

      this.zoneDamageTo(b, index, dt, w.safeZone);
      if (!b.alive) continue;

      b.rig.root.position.copy(b.pos);
      b.rig.animate({
        dt,
        speed: riding ? 0 : speed,
        grounded: true,
        crouching: riding || crouched,
        prone: false,
        freefall: false,
        parachuting: false,
        aiming: !atWheel && (m.sees || m.memoryAge < 3),
        shooting,
        leanStrafe: 0,
        leanForward: !riding && speed > 3.5 ? 1 : 0,
      });
    }
    return fires;
  }

  private shoot(
    b: BotEntity, index: number, gun: BotGun, dist: number, isPlayer: boolean, targetBot: number, targetId: string, w: BotWorld,
  ): BotFireEvent {
    b.rig.weaponModel?.onShot();
    const settled = 0.4 + 0.6 * Math.min(1, (b.mind.track - b.mind.react) / this.cfg.settle);
    const range = THREE.MathUtils.clamp(1.25 - (dist / gun.reach) * 0.55, 0.25, 1);
    const evade = isPlayer && !targetId ? 1 - w.playerEvasion : 0.85;
    const accuracy = b.isAlly ? 0.42 : this.cfg.accuracy;
    const hit = Math.random() < accuracy * settled * range * evade;
    const to = this.vTgt.clone();
    if (!hit) {
      // Falla por poco y a un lado: se ve y se oye pasar
      const miss = 0.5 + Math.random() * (0.5 + dist * 0.03);
      const side = Math.random() < 0.5 ? -1 : 1;
      const acrossX = (b.pos.z - to.z) / Math.max(1, dist);
      const acrossZ = (to.x - b.pos.x) / Math.max(1, dist);
      to.x += acrossX * miss * side;
      to.z += acrossZ * miss * side;
      to.y += (Math.random() - 0.35) * miss;
      to.addScaledVector(this.vDir.subVectors(to, this.vEye).normalize(), 6);
    }
    if (targetBot >= 0 && hit) this.hurtBot(targetBot, gun.damage * BOT_VS_BOT * (b.isAlly ? 1 : this.cfg.damage), b);
    const from = new THREE.Vector3();
    if (b.rig.weaponModel) b.rig.weaponModel.muzzle.getWorldPosition(from);
    else from.copy(this.vEye);
    const falloff = THREE.MathUtils.clamp(1.5 - dist / gun.reach / 1.6, 0.55, 1);
    return {
      from, to, weaponId: b.weaponId, botName: b.name, botIndex: index,
      hitsPlayer: hit && isPlayer,
      head: hit && Math.random() < 0.14,
      damage: isPlayer ? Math.round(gun.damage * this.cfg.damage * falloff) : 0,
      targetId: isPlayer ? targetId : '',
    };
  }

  private hurtBot(index: number, damage: number, by: BotEntity): void {
    const t = this.bots[index];
    if (this.onSharedDamage) {
      this.onSharedDamage(index, damage);
      return;
    }
    t.hp -= damage;
    if (t.mind.memoryAge > 1) {
      t.mind.memory.copy(by.pos);
      t.mind.memoryAge = 0.5;
    }
    if (t.hp > 0) return;
    t.hp = 0;
    t.alive = false;
    t.rig.root.visible = false;
    this.onBotKill?.(by, t);
  }

  /** Devuelve la velocidad a la que caminó */
  private move(b: BotEntity, dt: number, w: BotWorld, seen: THREE.Vector3 | null, prefer: number, dist: number): number {
    const m = b.mind;
    const smart = b.isAlly ? 0.6 : this.cfg.tactics;
    let speed = b.isAlly ? 5.4 : 4.7;
    m.strafeTimer -= dt;

    if (m.blind > 0) {
      speed = 1.6; // tropieza sin ver
      m.crouch = false;
    } else if (m.cover > 0 && m.memoryAge < 6) {
      // Herido: se aparta de la línea de tiro hasta quedar tapado
      if (m.sees || b.moveTimer <= 0) {
        b.moveTimer = 0.7;
        const away = Math.atan2(b.pos.x - m.memory.x, b.pos.z - m.memory.z) + m.strafe * 0.9;
        b.targetPos.set(b.pos.x + Math.sin(away) * 9, 0, b.pos.z + Math.cos(away) * 9);
      }
      m.crouch = !m.sees;
      speed = 5.4;
    } else if (seen) {
      // En combate: lado a lado, a la distancia que le conviene a su arma
      if (m.strafeTimer <= 0) {
        m.strafeTimer = 0.7 + Math.random() * 1.1;
        if (Math.random() < 0.6) m.strafe = -m.strafe;
        m.crouch = b.weaponId !== 'm1887_20' && dist > 9 && Math.random() < 0.3 * smart;
      }
      const dx = (seen.x - b.pos.x) / Math.max(0.1, dist);
      const dz = (seen.z - b.pos.z) / Math.max(0.1, dist);
      const push = THREE.MathUtils.clamp((dist - prefer) / 6, -1, 1);
      const side = m.strafe * (0.35 + 0.65 * smart);
      b.targetPos.set(b.pos.x + (dx * push - dz * side) * 6, 0, b.pos.z + (dz * push + dx * side) * 6);
      speed = m.crouch || m.charge > 0 ? 0 : 2.6 + 0.9 * smart;
    } else if (b.moveTimer <= 0) {
      m.crouch = false;
      b.moveTimer = 1.8 + Math.random() * 2;
      const z = w.safeZone;
      const outside = Math.hypot(b.pos.x - z.centerX, b.pos.z - z.centerZ) > z.currentRadius * 0.85;
      if (outside) {
        const k = z.currentRadius * 0.6;
        b.targetPos.set(z.centerX + (Math.random() - 0.5) * k, 0, z.centerZ + (Math.random() - 0.5) * k);
      } else if (m.memoryAge < 12 && !b.isAlly) {
        // Va a buscarlo donde lo vio u oyó, entrando por un costado
        const a = Math.atan2(b.pos.x - m.memory.x, b.pos.z - m.memory.z) + m.strafe * smart * 0.9;
        const back = Math.min(prefer * 0.5, b.pos.distanceTo(m.memory) * 0.5);
        b.targetPos.set(m.memory.x + Math.sin(a) * back, 0, m.memory.z + Math.cos(a) * back);
      } else if (b.isAlly && !w.playerSafe) {
        // Formación abierta: cada aliado tiene su lugar alrededor del jugador y no se amontonan
        const a = (this.bots.indexOf(b) / 3) * Math.PI * 2 + 0.6 + (Math.random() - 0.5) * 0.7;
        const r = 5 + Math.random() * 3.5;
        b.targetPos.set(w.playerPos.x + Math.sin(a) * r, 0, w.playerPos.z + Math.cos(a) * r);
      } else {
        // Los rivales de La 19 avanzan a disputar la cuadra del medio
        const lim = MAP_HALF_SIZE - 8;
        const push = b.pos.x > 16 ? -10 : 0;
        b.targetPos.set(
          THREE.MathUtils.clamp(b.pos.x + push + (Math.random() - 0.5) * 22, -lim, lim),
          0,
          THREE.MathUtils.clamp(b.pos.z + (Math.random() - 0.5) * 24, -lim, lim),
        );
      }
    }

    this.vDir.subVectors(b.targetPos, b.pos);
    this.vDir.y = 0;
    const goal = this.vDir.length();
    if (goal < 1.2 || speed <= 0) return 0;
    this.vDir.divideScalar(goal);
    if (m.detour > 0) {
      // Rodeando un obstáculo: camina pegado a la pared un momento
      m.detour -= dt;
      const { x, z } = this.vDir;
      this.vDir.set(-z * m.detourSide * 0.95 + x * 0.3, 0, x * m.detourSide * 0.95 + z * 0.3).normalize();
    }
    const lim = MAP_HALF_SIZE - 5;
    const nx = THREE.MathUtils.clamp(b.pos.x + this.vDir.x * speed * dt, -lim, lim);
    const nz = THREE.MathUtils.clamp(b.pos.z + this.vDir.z * speed * dt, -lim, lim);
    // No suben escaleras: el pie de la escalera es un obstáculo, para que no se hundan en ella
    const steep = (x: number, z: number) => groundAt(x, z, 0, w.surfaces) > 0.7;
    const onStairs = steep(b.pos.x, b.pos.z);
    const freeX = !this.collides(nx, b.pos.z, w.colliders) && (onStairs || !steep(nx, b.pos.z));
    if (freeX) b.pos.x = nx;
    const freeZ = !this.collides(b.pos.x, nz, w.colliders) && (onStairs || !steep(b.pos.x, nz));
    if (freeZ) b.pos.z = nz;
    if (!freeX || !freeZ) {
      if (seen) m.strafe = -m.strafe;
      else if (m.detour <= 0) {
        m.detour = 0.9 + Math.random() * 0.8;
        m.detourSide = Math.random() < 0.5 ? -1 : 1;
      }
      if (!freeX && !freeZ) {
        b.moveTimer = 0;
        unstick(b.pos, 0.45, w.colliders, w.surfaces);
      }
    }
    return speed;
  }

  private zoneDamageTo(b: BotEntity, index: number, dt: number, z: SafeZoneState): void {
    if (Math.hypot(b.pos.x - z.centerX, b.pos.z - z.centerZ) <= z.currentRadius + 4) return;
    if (!this.onSharedDamage) {
      b.hp -= dt * 3.5;
      if (b.hp <= 0) {
        b.hp = 0;
        b.alive = false;
        b.rig.root.visible = false;
      }
      return;
    }
    b.zoneDamage += dt * 3.5;
    if (b.zoneDamage >= 7) {
      this.onSharedDamage(index, b.zoneDamage);
      b.zoneDamage = 0;
    }
  }

  private collides(x: number, z: number, colliders: BoxCollider[]): boolean {
    return blockedBy(x, z, 0, 0.45, colliders) !== null;
  }
}

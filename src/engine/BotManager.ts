import * as THREE from 'three';
import { BOT_PROFILES, MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, GameMode, SafeZoneState, WalkableSurface, WeaponId } from '../types/game';
import { AvatarRig, buildAvatar, createNameTagSprite } from './AvatarBuilder';
import { groundAt, rayWorld, unstick } from './groundSafety';
import { disposeTree } from './mergeStatic';
import type { DrivableVehicle, VehicleSystem } from './VehicleSystem';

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
  zoneDamage: number;
  netPos: THREE.Vector3;
  netRot: number;
  tag: THREE.Sprite;
  /** Asiento ocupado en la Tricimoto/Camioneta del jugador (-1 si va a pie) */
  passengerSeat: -1 | 0 | 1;
}

export interface BotFireEvent {
  from: THREE.Vector3;
  to: THREE.Vector3;
  hitsPlayer: boolean;
  damage: number;
  botName: string;
  botIndex: number;
  /** Jugador remoto al que va el tiro; vacío si es el jugador local u otro bot */
  targetId: string;
}

export interface RemoteTarget {
  id: string;
  pos: THREE.Vector3;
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

  public spawnBots(spawns: Array<{ x: number; z: number }>, mode: GameMode): void {
    this.clear();
    const allyCount = mode === 'squad' ? 3 : 0;
    const count = Math.min(BOT_PROFILES.length, spawns.length, 11);
    const botWeaponIds: WeaponId[] = ['m4_suburbio', 'mp40_barrio', 'ak_chambers', 'm1887_20', 'awm_estero'];
    const botWeapons = ['M4-Suburbio', 'MP40-Barrio', 'AK-Chambers', 'M1887-La20', 'AWM-Estero'];

    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < count; i++) {
      const profile = BOT_PROFILES[i];
      const sp = spawns[i];
      const isAlly = i < allyCount;
      const rig = buildAvatar(profile, false);
      rig.weaponModel?.setWeapon(botWeaponIds[i % botWeaponIds.length]);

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
        weaponName: botWeapons[i % botWeapons.length],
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

  /** Baja de forma segura a los aliados del vehículo al detenerse. */
  public disembarkAll(
    vehiclePos: THREE.Vector3,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
  ): void {
    let idx = 0;
    for (const b of this.bots) {
      if (b.passengerSeat < 0) continue;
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

  /** Los nombres de lejos no se leen y cuestan un dibujo cada uno */
  public hideFarTags(from: THREE.Vector3): void {
    for (const b of this.bots) b.tag.visible = b.pos.distanceToSquared(from) < 45 * 45;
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

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerAirDropping: boolean,
    safeZone: SafeZoneState,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[] = [],
    others: RemoteTarget[] = [],
    isSmokeBlocked?: (a: THREE.Vector3, b: THREE.Vector3) => boolean,
    activeVehicle?: DrivableVehicle | null,
    vehicleSystem?: VehicleSystem | null,
  ): BotFireEvent[] {
    const fireEvents: BotFireEvent[] = [];

    for (const b of this.bots) {
      if (!b.alive) continue;

      b.moveTimer -= dt;
      b.fireCooldown -= dt;

      // Si el aliado va subido atrás en la Tricimoto/Camioneta, viaja con el jugador y dispara en movimiento!
      const riding = b.isAlly && b.passengerSeat >= 0 && activeVehicle && vehicleSystem;
      if (riding) {
        vehicleSystem.getSeatWorldPosition(activeVehicle, b.passengerSeat as 0 | 1, b.pos);
      }

      // Decidir objetivo de movimiento (solo a pie)
      if (!riding && b.moveTimer <= 0) {
        b.moveTimer = 2.0 + Math.random() * 2.5;
        const distCenter = Math.hypot(b.pos.x - safeZone.centerX, b.pos.z - safeZone.centerZ);
        const patrolLim = MAP_HALF_SIZE - 8;
        if (distCenter > safeZone.currentRadius * 0.85) {
          b.targetPos.set(
            safeZone.centerX + (Math.random() - 0.5) * safeZone.currentRadius * 0.6,
            0,
            safeZone.centerZ + (Math.random() - 0.5) * safeZone.currentRadius * 0.6,
          );
        } else if (b.isAlly && !playerAirDropping) {
          b.targetPos.set(
            playerPos.x + (Math.random() - 0.5) * 10,
            0,
            playerPos.z + (Math.random() - 0.5) * 10,
          );
        } else {
          // Rivales de La 19 avanzan tácticamente a disputar La Cuadra del Medio (entre 19 y 20)
          const pushMid = b.pos.x > 16 ? -10 : 0;
          b.targetPos.set(
            THREE.MathUtils.clamp(b.pos.x + pushMid + (Math.random() - 0.5) * 20, -patrolLim, patrolLim),
            0,
            THREE.MathUtils.clamp(b.pos.z + (Math.random() - 0.5) * 22, -34, 34),
          );
        }
      }

      // Buscar objetivo de combate cercano
      let combatTarget: THREE.Vector3 | null = null;
      let targetIsPlayer = false;
      let targetEnemyBot: BotEntity | null = null;
      let targetId = '';

      if (!b.isAlly) {
        let bestP = 38;
        const dPlayer = playerAirDropping ? Infinity : b.pos.distanceTo(playerPos);
        if (dPlayer < bestP) {
          bestP = dPlayer;
          combatTarget = playerPos;
          targetIsPlayer = true;
        }
        // En partida compartida apunta al jugador más cercano, sea de este celular o de otro
        for (const o of others) {
          const d = b.pos.distanceTo(o.pos);
          if (d < bestP) {
            bestP = d;
            combatTarget = o.pos;
            targetIsPlayer = true;
            targetId = o.id;
          }
        }
      } else {
        // Aliado dispara al rival más cercano
        let bestD = 36;
        for (const other of this.bots) {
          if (!other.alive || other.isAlly) continue;
          const d = b.pos.distanceTo(other.pos);
          if (d < bestD) {
            bestD = d;
            combatTarget = other.pos;
            targetEnemyBot = other;
          }
        }
      }

      // Movimiento con evasión simple de colisiones (omitido si va sentado en la Tricimoto)
      let speed = 0;
      if (!riding) {
        this.vDir.subVectors(b.targetPos, b.pos);
        this.vDir.y = 0;
        const distGoal = this.vDir.length();

        if (distGoal > 1.4) {
          this.vDir.divideScalar(distGoal);
          speed = b.isAlly ? 5.2 : 4.2;
          const nx = THREE.MathUtils.clamp(b.pos.x + this.vDir.x * speed * dt, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);
          const nz = THREE.MathUtils.clamp(b.pos.z + this.vDir.z * speed * dt, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);

          if (!this.collides(nx, b.pos.z, colliders)) {
            b.pos.x = nx;
          } else {
            b.moveTimer = 0;
          }
          if (!this.collides(b.pos.x, nz, colliders)) {
            b.pos.z = nz;
          } else {
            b.moveTimer = 0;
          }
        }

        const floor = groundAt(b.pos.x, b.pos.z, 0, surfaces);
        b.pos.y = floor <= 0.7 ? floor : 0;
      } else if (activeVehicle) {
        b.rig.root.rotation.y = activeVehicle.rotY;
      }

      // Rotación y disparo táctico
      let isShooting = false;
      if (combatTarget) {
        const dx = combatTarget.x - b.pos.x;
        const dz = combatTarget.z - b.pos.z;
        b.rig.root.rotation.y = Math.atan2(dx, dz);

        if (b.fireCooldown <= 0) {
          b.fireCooldown = b.isAlly ? 1.1 + Math.random() * 0.6 : 1.35 + Math.random() * 0.9;
          isShooting = true;
          b.rig.weaponModel?.onShot();
          const from = new THREE.Vector3(b.pos.x, b.pos.y + 1.35, b.pos.z);
          const to = new THREE.Vector3(
            combatTarget.x + (Math.random() - 0.5) * 1.4,
            combatTarget.y + 1.2,
            combatTarget.z + (Math.random() - 0.5) * 1.4,
          );

          // Verificar si una Pared Gloo, edificio o nube de humo bloquea el tiro del bot
          const blocked = this.isLineBlocked(from, to, colliders) || Boolean(isSmokeBlocked && isSmokeBlocked(from, to));
          if (!blocked) {
            if (targetIsPlayer) {
              const hitsPlayer = Math.random() < 0.36; // equilibrado y divertido para niños del barrio
              fireEvents.push({ from, to, hitsPlayer, damage: 7, botName: b.name, botIndex: this.bots.indexOf(b), targetId });
            } else if (targetEnemyBot) {
              fireEvents.push({ from, to, hitsPlayer: false, damage: 0, botName: b.name, botIndex: this.bots.indexOf(b), targetId: '' });
              if (Math.random() < 0.45 && this.onSharedDamage) {
                this.onSharedDamage(this.bots.indexOf(targetEnemyBot), 14);
              } else if (!this.onSharedDamage && Math.random() < 0.45) {
                targetEnemyBot.hp -= 14;
                if (targetEnemyBot.hp <= 0) {
                  targetEnemyBot.alive = false;
                  targetEnemyBot.rig.root.visible = false;
                }
              }
            }
          }
        }
      } else if (speed > 0.2) {
        b.rig.root.rotation.y = Math.atan2(this.vDir.x, this.vDir.z);
      }

      // Daño leve a bots fuera de zona segura
      const distZ = Math.hypot(b.pos.x - safeZone.centerX, b.pos.z - safeZone.centerZ);
      if (distZ > safeZone.currentRadius + 4) {
        if (this.onSharedDamage) {
          b.zoneDamage += dt * 3.5;
          if (b.zoneDamage >= 7) {
            this.onSharedDamage(this.bots.indexOf(b), b.zoneDamage);
            b.zoneDamage = 0;
          }
        } else {
          b.hp -= dt * 3.5;
        }
        if (b.hp <= 0) {
          b.alive = false;
          b.rig.root.visible = false;
          continue;
        }
      }

      b.rig.root.position.copy(b.pos);
      b.rig.animate({
        dt,
        speed: riding ? 0 : speed,
        grounded: true,
        crouching: Boolean(riding),
        prone: false,
        freefall: false,
        parachuting: false,
        aiming: Boolean(combatTarget),
        shooting: isShooting,
        leanStrafe: 0,
        leanForward: !riding && speed > 0.2 ? 1 : 0,
      });
    }

    return fireEvents;
  }

  private collides(x: number, z: number, colliders: BoxCollider[]): boolean {
    const r = 0.45;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  private isLineBlocked(a: THREE.Vector3, b: THREE.Vector3, colliders: BoxCollider[]): boolean {
    const steps = 6;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y < c.maxY) {
          return true;
        }
      }
    }
    return false;
  }
}

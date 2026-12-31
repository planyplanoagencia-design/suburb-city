import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { MissionState, MissionTarget, PlayerInventory, PlayerVitals, SafeZoneState } from '../types/game';

interface TargetVisual {
  target: MissionTarget;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
}

/**
 * Fases de la zona, en segundos y metros. El barrio jugable mide 136 m de lado y se corre a unos 6 m/s:
 * el borde nunca avanza a más de 1,3 m/s, así que siempre da tiempo de salir caminando.
 */
const PHASES = [
  { r: 62, wait: 75, close: 45 },
  { r: 42, wait: 60, close: 40 },
  { r: 26, wait: 50, close: 35 },
  { r: 14, wait: 40, close: 30 },
] as const;
export const START_RADIUS = MAP_HALF_SIZE + 6;
/** Calles donde puede terminar la partida; nunca en el centro de la cuadra */
const FINALS: ReadonlyArray<readonly [number, number, string]> = [
  [-30, -36, 'la zona A'], [30, 36, 'la zona B'], [30, -36, 'La 19 con Chambers'], [-30, 36, 'La 20 con Jaime Puig'],
  [-30, 4, 'La 20'], [30, 4, 'La 19'], [0, -36, 'la calle Chambers'], [0, 36, 'Jaime Puig'],
];

const freshZone = (): SafeZoneState => ({
  phase: 1, centerX: 0, centerZ: 0, currentRadius: START_RADIUS,
  nextX: 0, nextZ: 0, targetRadius: PHASES[0].r, timeRemaining: PHASES[0].wait, shrinking: false,
});

export class MissionSafeZone {
  public readonly group = new THREE.Group();
  public safeZone = freshZone();
  /** Segundos de zona transcurridos y hacia dónde se cierra */
  private zoneTime = 0;
  private final = FINALS[0];

  public mission: MissionState = {
    step: 1,
    totalSteps: 4,
    title: 'Aterriza en la 20 y Chambers',
    detail: 'Dirige tu paracaídas y toca suelo en el Suburbio',
    completed: false,
    targetsCompleted: 0,
    targetsTotal: 4,
  };

  /** Avisa cuando este jugador completa un objetivo, para compartirlo con el equipo */
  public onTargetDone: ((index: number) => void) | null = null;

  private zoneWall: THREE.Mesh;
  private targetVisuals: TargetVisual[] = [];
  private landed = false;
  private lootedGear = false;
  private droneScanned = false;
  private time = 0;

  constructor() {
    const wallGeo = new THREE.CylinderGeometry(1, 1, 34, 32, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.zoneWall = new THREE.Mesh(wallGeo, wallMat);
    this.zoneWall.position.y = 17;
    this.group.add(this.zoneWall);
  }

  public reset(spots: Array<{ x: number; z: number; label: string }>): void {
    this.landed = false;
    this.lootedGear = false;
    this.droneScanned = false;
    this.syncZone(0, Math.floor(Math.random() * 1e6));

    // Limpiar objetivos previos
    for (const tv of this.targetVisuals) {
      this.group.remove(tv.group);
    }
    this.targetVisuals = [];

    spots.forEach((spot, idx) => {
      const target: MissionTarget = {
        id: `target_${idx}`,
        label: spot.label,
        x: spot.x,
        y: 2.3,
        z: spot.z,
        completed: false,
        kind: idx % 2 === 0 ? 'drone_target' : 'beacon',
      };

      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        new THREE.MeshLambertMaterial({ color: '#f97316', emissive: '#9a3412' }),
      );
      body.userData = { missionTargetId: target.id };
      g.add(body);

      // Haz de luz vertical suave para localizar el objetivo desde la calle
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.45, 16, 8, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#fb923c',
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      beam.position.y = 6;
      g.add(beam);

      g.position.set(target.x, target.y, target.z);
      this.group.add(g);
      this.targetVisuals.push({ target, group: g, hitMesh: body });
    });

    this.mission = {
      step: 1,
      totalSteps: 4,
      title: 'Aterriza en la 20 y Chambers',
      detail: 'Cae en paracaídas al barrio',
      completed: false,
      targetsCompleted: 0,
      targetsTotal: this.targetVisuals.length,
    };
  }

  public getHitMeshes(): THREE.Object3D[] {
    return this.targetVisuals.filter((t) => !t.target.completed).map((t) => t.hitMesh);
  }

  public getTargets(): MissionTarget[] {
    return this.targetVisuals.map((t) => t.target);
  }

  public markTargetCompleted(targetId: string, fromTeam = false): MissionTarget | null {
    const tv = this.targetVisuals.find((v) => v.target.id === targetId && !v.target.completed);
    if (!tv) return null;
    tv.target.completed = true;
    tv.group.visible = false;
    this.mission.targetsCompleted = this.targetVisuals.filter((v) => v.target.completed).length;
    if (!fromTeam) this.onTargetDone?.(this.targetVisuals.indexOf(tv));
    return tv.target;
  }

  public notifyLootCollected(): void {
    this.lootedGear = true;
  }

  public notifyDroneUsed(): void {
    this.droneScanned = true;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    isParachuting: boolean,
    inv: PlayerInventory,
    vitals: PlayerVitals,
  ): { outsideZone: boolean; justCompletedAll: boolean } {
    this.time += dt;

    // Animar objetivos
    for (const tv of this.targetVisuals) {
      if (tv.target.completed) continue;
      tv.group.rotation.y += dt * 2.2;
      tv.group.position.y = 2.3 + Math.sin(this.time * 3 + tv.target.x) * 0.25;
    }

    this.advanceZone(dt);

    this.zoneWall.position.x = this.safeZone.centerX;
    this.zoneWall.position.z = this.safeZone.centerZ;
    this.zoneWall.scale.set(this.safeZone.currentRadius, 1, this.safeZone.currentRadius);

    // Daño leve fuera de zona segura (recuperable con botiquín)
    const distToCenter = Math.hypot(
      playerPos.x - this.safeZone.centerX,
      playerPos.z - this.safeZone.centerZ,
    );
    const outsideZone = !isParachuting && distToCenter > this.safeZone.currentRadius;
    if (outsideZone) {
      const dmg = dt * 4.5;
      if (vitals.shield > 0) {
        vitals.shield = Math.max(0, vitals.shield - dmg);
      } else {
        vitals.hp = Math.max(5, vitals.hp - dmg);
      }
    }

    // Avance de misiones guiadas
    const prevCompleted = this.mission.completed;

    if (!this.landed && !isParachuting) {
      this.landed = true;
    }

    // También permite activar un objetivo acercándose si el jugador no quiere disparar
    for (const tv of this.targetVisuals) {
      if (tv.target.completed) continue;
      const d = Math.hypot(playerPos.x - tv.target.x, playerPos.z - tv.target.z);
      if (d < 2.2 && !isParachuting) {
        this.markTargetCompleted(tv.target.id);
      }
    }

    if (!this.landed) {
      this.mission.step = 1;
      this.mission.title = 'Aterriza en la 20 y Chambers';
      this.mission.detail = 'Cae en paracaídas al barrio';
    } else if (!this.lootedGear) {
      this.mission.step = 2;
      this.mission.title = 'Recoge suministros en la calle';
      this.mission.detail = 'Acércate a un brillo del suelo y presiona [E] / Recoger';
    } else if (this.mission.targetsCompleted < this.mission.targetsTotal) {
      this.mission.step = 3;
      this.mission.title = `Objetivos del Barrio (${this.mission.targetsCompleted}/${this.mission.targetsTotal})`;
      this.mission.detail = 'Marca o acércate a los cristales naranjas en la 20 y Chambers';
    } else if (!this.droneScanned) {
      this.mission.step = 4;
      this.mission.title = 'Reconocimiento con Dron (V / DRON)';
      this.mission.detail = 'Activa tu dron educativo sobre la 20 y Chambers para cerrar la misión';
    } else {
      this.mission.step = 4;
      this.mission.title = '¡Misión del Barrio Completada!';
      this.mission.detail = 'Dominaste el sector de la 20 y Chambers';
      this.mission.completed = true;
    }

    return {
      outsideZone,
      justCompletedAll: !prevCompleted && this.mission.completed,
    };
  }

  /** Pone la zona en el segundo exacto. La semilla decide el lado: en una sala es la misma para todos */
  public syncZone(elapsed: number, seed: number): void {
    this.final = FINALS[seed % FINALS.length];
    this.zoneTime = 0;
    this.safeZone = freshZone();
    this.advanceZone(Math.max(0, elapsed));
  }

  /** Nombre del lugar hacia donde se cierra */
  public get closesOn(): string {
    return this.final[2];
  }

  /** Cada círculo queda dentro del anterior y más cerca del punto final: se cierra hacia un lado */
  private advanceZone(dt: number): void {
    this.zoneTime += dt;
    const z = this.safeZone;
    const last = PHASES[PHASES.length - 1].r;
    const at = (r: number) => (START_RADIUS - r) / (START_RADIUS - last);
    let t = this.zoneTime;
    let from = START_RADIUS;
    for (let i = 0; i < PHASES.length; i++) {
      const p = PHASES[i];
      const end = t >= p.wait + p.close;
      if (end && i < PHASES.length - 1) {
        t -= p.wait + p.close;
        from = p.r;
        continue;
      }
      const k = Math.min(1, Math.max(0, (t - p.wait) / p.close));
      z.phase = i + 1;
      z.shrinking = k > 0 && k < 1;
      z.timeRemaining = end ? 0 : z.shrinking ? p.wait + p.close - t : p.wait - t;
      z.targetRadius = p.r;
      z.currentRadius = from + (p.r - from) * k;
      z.nextX = this.final[0] * at(p.r);
      z.nextZ = this.final[1] * at(p.r);
      z.centerX = this.final[0] * at(z.currentRadius);
      z.centerZ = this.final[1] * at(z.currentRadius);
      return;
    }
  }
}

import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { MissionState, MissionTarget, PlayerInventory, PlayerVitals, SafeZoneState } from '../types/game';

interface TargetVisual {
  target: MissionTarget;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
}

export class MissionSafeZone {
  public readonly group = new THREE.Group();
  public safeZone: SafeZoneState = {
    phase: 1,
    centerX: 0,
    centerZ: 0,
    currentRadius: MAP_HALF_SIZE + 8,
    targetRadius: 56,
    timeRemaining: 45,
    shrinking: false,
  };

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
    this.safeZone = {
      phase: 1,
      centerX: 0,
      centerZ: 0,
      currentRadius: MAP_HALF_SIZE + 6,
      targetRadius: 56,
      timeRemaining: 45,
      shrinking: false,
    };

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

  /** Pone la zona segura en el segundo exacto de la partida compartida */
  public syncZone(elapsed: number): void {
    this.safeZone = {
      phase: 1,
      centerX: 0,
      centerZ: 0,
      currentRadius: MAP_HALF_SIZE + 6,
      targetRadius: 56,
      timeRemaining: 45,
      shrinking: false,
    };
    for (let t = Math.min(elapsed, 1200); t > 0; t -= 0.05) this.advanceZone(Math.min(0.05, t));
  }

  /** Progreso de la Zona Segura (estilo Free Fire) */
  private advanceZone(dt: number): void {
    this.safeZone.timeRemaining -= dt;
    if (this.safeZone.timeRemaining <= 0) {
      if (!this.safeZone.shrinking) {
        this.safeZone.shrinking = true;
        this.safeZone.timeRemaining = 25;
      } else {
        this.safeZone.shrinking = false;
        this.safeZone.phase = Math.min(4, this.safeZone.phase + 1);
        this.safeZone.targetRadius = Math.max(14, this.safeZone.targetRadius - 14);
        this.safeZone.timeRemaining = 35;
      }
    }

    if (this.safeZone.shrinking && this.safeZone.currentRadius > this.safeZone.targetRadius) {
      this.safeZone.currentRadius = Math.max(
        this.safeZone.targetRadius,
        this.safeZone.currentRadius - dt * 1.4,
      );
    }
  }
}

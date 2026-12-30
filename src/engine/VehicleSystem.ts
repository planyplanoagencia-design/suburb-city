import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface } from '../types/game';
import { groundAt, unstick } from './groundSafety';
import { disposeTree, mergeStatic } from './mergeStatic';
import { InputState } from './PlayerController';

export interface DrivableVehicle {
  id: string;
  label: string;
  kind: 'pickup' | 'moto';
  mesh: THREE.Group;
  pos: THREE.Vector3;
  rotY: number;
  speed: number;
  maxSpeed: number;
  /** Id del jugador remoto que lo maneja; vacío si está libre */
  driver: string;
  netPos: THREE.Vector3;
  netRot: number;
}

export class VehicleSystem {
  public readonly group = new THREE.Group();
  private vehicles: DrivableVehicle[] = [];
  private activeVehicle: DrivableVehicle | null = null;
  private readonly vCamTarget = new THREE.Vector3();

  public spawnAll(spawns: Array<{ x: number; z: number; rotY: number; kind: 'pickup' | 'moto' }>): void {
    this.clear();
    spawns.forEach((sp, idx) => {
      const mesh = sp.kind === 'pickup' ? this.buildPickupMesh() : this.buildMotoMesh();
      mergeStatic(mesh, [], 'solid');
      mesh.position.set(sp.x, 0, sp.z);
      mesh.rotation.y = sp.rotY;
      this.group.add(mesh);
      this.vehicles.push({
        id: `veh_${idx}`,
        label: sp.kind === 'pickup' ? 'Camioneta del Barrio' : 'Moto Urbana 250',
        kind: sp.kind,
        mesh,
        pos: new THREE.Vector3(sp.x, 0, sp.z),
        rotY: sp.rotY,
        speed: 0,
        maxSpeed: sp.kind === 'pickup' ? 19 : 23,
        driver: '',
        netPos: new THREE.Vector3(sp.x, 0, sp.z),
        netRot: sp.rotY,
      });
    });
  }

  public clear(): void {
    disposeTree(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.vehicles = [];
    this.activeVehicle = null;
  }

  public getActiveVehicle(): DrivableVehicle | null {
    return this.activeVehicle;
  }

  public getNearestVehicle(x: number, z: number, maxDist = 4.2): DrivableVehicle | null {
    let best: DrivableVehicle | null = null;
    let bestD = maxDist * maxDist;
    for (const v of this.vehicles) {
      if (v.driver) continue;
      const dx = v.pos.x - x;
      const dz = v.pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  public indexOfActive(): number {
    return this.activeVehicle ? this.vehicles.indexOf(this.activeVehicle) : -1;
  }

  public get(index: number): DrivableVehicle | undefined {
    return this.vehicles[index];
  }

  public setRemote(index: number, x: number, y: number, z: number, rot: number, driver: string): void {
    const v = this.vehicles[index];
    if (!v || v === this.activeVehicle) return;
    v.driver = driver;
    v.netPos.set(x, y, z);
    v.netRot = rot;
  }

  /** Vehículo que maneja un jugador remoto, para dibujarlo encima */
  public drivenBy(id: string): DrivableVehicle | undefined {
    for (const v of this.vehicles) if (v.driver === id) return v;
    return undefined;
  }

  public releaseAll(): void {
    for (const v of this.vehicles) v.driver = '';
  }

  /** Mueve con suavidad los vehículos que manejan otros */
  public follow(dt: number): void {
    const k = Math.min(1, dt * 10);
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) {
        v.netPos.copy(v.pos);
        v.netRot = v.rotY;
        continue;
      }
      if (v.pos.distanceToSquared(v.netPos) > 400) v.pos.copy(v.netPos);
      else v.pos.lerp(v.netPos, k);
      const turn = v.netRot - v.rotY;
      v.rotY += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.y = v.rotY;
    }
  }

  public enterVehicle(v: DrivableVehicle): void {
    this.activeVehicle = v;
  }

  public exitVehicle(colliders: BoxCollider[] = [], surfaces: WalkableSurface[] = []): THREE.Vector3 | null {
    if (!this.activeVehicle) return null;
    const v = this.activeVehicle;
    v.speed = 0;
    v.netPos.copy(v.pos);
    v.netRot = v.rotY;
    const exitPos = new THREE.Vector3(
      v.pos.x + Math.cos(v.rotY) * 2.4,
      v.pos.y + 0.1,
      v.pos.z - Math.sin(v.rotY) * 2.4,
    );
    unstick(exitPos, 0.42, colliders, surfaces); // no bajar dentro de una pared
    this.activeVehicle = null;
    return exitPos;
  }

  public updateDriving(
    dt: number,
    input: InputState,
    colliders: BoxCollider[],
    camera: THREE.PerspectiveCamera,
    surfaces: WalkableSurface[] = [],
  ): THREE.Vector3 | null {
    if (!this.activeVehicle) return null;
    const v = this.activeVehicle;

    const accel = v.kind === 'moto' ? 24 : 18;
    if (Math.abs(input.moveZ) > 0.05) {
      v.speed = THREE.MathUtils.clamp(v.speed + input.moveZ * accel * dt, -8, v.maxSpeed);
    } else {
      v.speed = THREE.MathUtils.damp(v.speed, 0, 4.5, dt);
    }

    if (Math.abs(v.speed) > 0.5) {
      const steerDir = v.speed >= 0 ? 1 : -1;
      const turnRate = v.kind === 'moto' ? 2.5 : 1.85;
      v.rotY -= input.moveX * turnRate * steerDir * dt;
    }

    const fx = Math.sin(v.rotY);
    const fz = Math.cos(v.rotY);
    const nx = THREE.MathUtils.clamp(v.pos.x + fx * v.speed * dt, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);
    const nz = THREE.MathUtils.clamp(v.pos.z + fz * v.speed * dt, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);

    if (!this.collides(nx, nz, v.kind === 'moto' ? 0.85 : 1.55, colliders)) {
      v.pos.x = nx;
      v.pos.z = nz;
    } else {
      v.speed *= -0.25;
    }

    // Altura del puente; no sube por escaleras ni terrazas
    const floor = groundAt(v.pos.x, v.pos.z, 0, surfaces);
    v.pos.y = THREE.MathUtils.damp(v.pos.y, floor <= 0.7 ? floor : 0, 14, dt);

    v.mesh.position.copy(v.pos);
    v.mesh.rotation.y = v.rotY;

    // Cámara vehicular fluida detrás del vehículo
    this.vCamTarget.set(v.pos.x - fx * 7.8, v.pos.y + 3.8, v.pos.z - fz * 7.8);
    camera.position.lerp(this.vCamTarget, Math.min(1, dt * 8));
    camera.lookAt(v.pos.x + fx * 6, v.pos.y + 1.4, v.pos.z + fz * 6);

    return v.pos;
  }

  private collides(x: number, z: number, r: number, colliders: BoxCollider[]): boolean {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  private buildPickupMesh(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.9, 4.7),
      new THREE.MeshLambertMaterial({ color: '#f8fafc' }),
    );
    body.position.y = 0.78;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.85, 2.0),
      new THREE.MeshLambertMaterial({ color: '#0f172a' }),
    );
    cabin.position.set(0, 1.55, 0.55);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.18, 0.16, 4.72),
      new THREE.MeshBasicMaterial({ color: '#0284c7' }),
    );
    stripe.position.y = 0.82;
    g.add(body, cabin, stripe);

    const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: '#111827' });
    for (const [wx, wz] of [
      [-1.05, 1.45],
      [1.05, 1.45],
      [-1.05, -1.45],
      [1.05, -1.45],
    ]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.42, wz);
      g.add(w);
    }
    return g;
  }

  private buildMotoMesh(): THREE.Group {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.6, 1.95),
      new THREE.MeshLambertMaterial({ color: '#dc2626' }),
    );
    frame.position.y = 0.72;
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.18, 0.9),
      new THREE.MeshLambertMaterial({ color: '#111827' }),
    );
    seat.position.set(0, 1.05, -0.25);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.08, 0.08),
      new THREE.MeshLambertMaterial({ color: '#94a3b8' }),
    );
    handle.position.set(0, 1.2, 0.65);
    g.add(frame, seat, handle);

    const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.2, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: '#0f172a' });
    for (const wz of [-0.72, 0.72]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(0, 0.36, wz);
      g.add(w);
    }
    return g;
  }
}

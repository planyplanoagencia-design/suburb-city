import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface } from '../types/game';
import { groundAt, unstick } from './groundSafety';
import { disposeTree, mergeStatic } from './mergeStatic';
import { InputState } from './PlayerController';
import { getMotoTaxiDecalTexture } from './ProceduralTextures';

export type VehicleKind = 'tricimoto' | 'pickup' | 'moto';

export interface DrivableVehicle {
  id: string;
  label: string;
  kind: VehicleKind;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  rotY: number;
  speed: number;
  maxSpeed: number;
  /** Capacidad de pasajeros aliados que pueden subirse atrás para atacar el otro barrio */
  passengerCapacity: number;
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

  public spawnAll(spawns: Array<{ x: number; z: number; rotY: number; kind: VehicleKind }>): void {
    this.clear();
    spawns.forEach((sp, idx) => {
      const mesh =
        sp.kind === 'tricimoto'
          ? this.buildTricimotoMesh()
          : sp.kind === 'pickup'
          ? this.buildPickupMesh()
          : this.buildMotoMesh();
      // Preserva la calcomanía "MOTO TAXI" con textura al fusionar el chasis en 1 sola malla
      const decal = mesh.getObjectByName('moto_taxi_decal');
      mergeStatic(mesh, decal ? [decal] : [], 'solid');
      mesh.position.set(sp.x, 0, sp.z);
      mesh.rotation.y = sp.rotY;
      this.group.add(mesh);
      this.vehicles.push({
        id: `veh_${idx}`,
        label:
          sp.kind === 'tricimoto'
            ? 'Tricimoto Moto-Taxi'
            : sp.kind === 'pickup'
            ? 'Camioneta del Barrio'
            : 'Moto Urbana 250',
        kind: sp.kind,
        mesh,
        pos: new THREE.Vector3(sp.x, 0, sp.z),
        rotY: sp.rotY,
        speed: 0,
        maxSpeed: sp.kind === 'tricimoto' ? 18.5 : sp.kind === 'pickup' ? 19 : 22.5,
        passengerCapacity: sp.kind === 'tricimoto' ? 2 : sp.kind === 'pickup' ? 2 : 0,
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

  public getNearestVehicle(x: number, z: number, maxDist = 4.4): DrivableVehicle | null {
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

  /** Posición exacta en el mundo para el asiento del conductor (frente) o pasajero trasero (0 / 1). */
  public getSeatWorldPosition(v: DrivableVehicle, seat: 'driver' | 0 | 1, out: THREE.Vector3): THREE.Vector3 {
    const fx = Math.sin(v.rotY);
    const fz = Math.cos(v.rotY);
    const rx = Math.cos(v.rotY);
    const rz = -Math.sin(v.rotY);

    let localZ = 0.52;
    let localX = 0;
    let localY = 0.42;

    if (v.kind === 'tricimoto') {
      if (seat === 'driver') {
        localZ = 0.52;
        localX = 0;
        localY = 0.36;
      } else {
        localZ = -0.58;
        localX = seat === 0 ? -0.36 : 0.36;
        localY = 0.4;
      }
    } else if (v.kind === 'pickup') {
      if (seat === 'driver') {
        localZ = 0.45;
        localX = -0.45;
        localY = 0.6;
      } else {
        localZ = -1.15;
        localX = seat === 0 ? -0.52 : 0.52;
        localY = 0.72;
      }
    } else {
      localZ = -0.15;
      localX = 0;
      localY = 0.55;
    }

    out.set(
      v.pos.x + fx * localZ + rx * localX,
      v.pos.y + localY,
      v.pos.z + fz * localZ + rz * localX,
    );
    return out;
  }

  public setRemote(index: number, x: number, y: number, z: number, rot: number, driver: string): void {
    const v = this.vehicles[index];
    if (!v || v === this.activeVehicle) return;
    v.driver = driver;
    v.netPos.set(x, y, z);
    v.netRot = rot;
  }

  public drivenBy(id: string): DrivableVehicle | undefined {
    for (const v of this.vehicles) if (v.driver === id) return v;
    return undefined;
  }

  public releaseAll(): void {
    for (const v of this.vehicles) v.driver = '';
  }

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
      v.pos.x + Math.cos(v.rotY) * 2.0,
      v.pos.y + 0.1,
      v.pos.z - Math.sin(v.rotY) * 2.0,
    );
    unstick(exitPos, 0.42, colliders, surfaces);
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

    const accel = v.kind === 'moto' ? 24 : v.kind === 'tricimoto' ? 21 : 18;
    if (Math.abs(input.moveZ) > 0.05) {
      v.speed = THREE.MathUtils.clamp(v.speed + input.moveZ * accel * dt, -7.5, v.maxSpeed);
    } else {
      v.speed = THREE.MathUtils.damp(v.speed, 0, 5.2, dt);
    }

    if (Math.abs(v.speed) > 0.45) {
      const steerDir = v.speed >= 0 ? 1 : -1;
      const turnRate = v.kind === 'tricimoto' ? 2.45 : v.kind === 'moto' ? 2.5 : 1.85;
      v.rotY -= input.moveX * turnRate * steerDir * dt;
    }

    const fx = Math.sin(v.rotY);
    const fz = Math.cos(v.rotY);
    const nx = THREE.MathUtils.clamp(v.pos.x + fx * v.speed * dt, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
    const nz = THREE.MathUtils.clamp(v.pos.z + fz * v.speed * dt, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
    const colR = v.kind === 'moto' ? 0.8 : v.kind === 'tricimoto' ? 1.05 : 1.5;

    if (!this.collides(nx, nz, colR, colliders)) {
      v.pos.x = nx;
      v.pos.z = nz;
    } else {
      v.speed *= -0.25;
    }

    const floor = groundAt(v.pos.x, v.pos.z, 0, surfaces);
    v.pos.y = THREE.MathUtils.damp(v.pos.y, floor <= 0.7 ? floor : 0, 14, dt);

    v.mesh.position.copy(v.pos);
    v.mesh.rotation.y = v.rotY;

    // Cámara vehicular ágil (un poco más cercana en Tricimoto para ver a tu equipo atrás!)
    const camBack = v.kind === 'tricimoto' ? 6.2 : 7.6;
    const camUp = v.kind === 'tricimoto' ? 3.2 : 3.7;
    this.vCamTarget.set(v.pos.x - fx * camBack, v.pos.y + camUp, v.pos.z - fz * camBack);
    camera.position.lerp(this.vCamTarget, Math.min(1, dt * 8.5));
    camera.lookAt(v.pos.x + fx * 5.5, v.pos.y + 1.35, v.pos.z + fz * 5.5);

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

  /**
   * Tricimoto clásica de Guayaquil (estilo Moto-Taxi amarilla con carpa café, 3 ruedas y cabina trasera abierta).
   * Frente hacia +Z; fusionada con mergeStatic a 1 solo draw call.
   */
  private buildTricimotoMesh(): THREE.Group {
    const g = new THREE.Group();
    const yellowMat = new THREE.MeshLambertMaterial({ color: '#eab308' });
    const yellowDarkMat = new THREE.MeshLambertMaterial({ color: '#ca8a04' });
    const canopyMat = new THREE.MeshLambertMaterial({ color: '#78695a' }); // carpa café-topo real
    const blackMat = new THREE.MeshLambertMaterial({ color: '#18181b' });
    const glassMat = new THREE.MeshLambertMaterial({ color: '#93c5fd' });
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const seatMat = new THREE.MeshLambertMaterial({ color: '#334155' });
    const rimMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });

    // Plataforma / piso de cabina
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.16, 2.55), blackMat);
    floor.position.set(0, 0.34, -0.05);
    g.add(floor);

    // Trompa amarilla delantera + salpicadera de rueda frontal
    const noseLower = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.72, 0.65), yellowMat);
    noseLower.position.set(0, 0.76, 1.02);
    const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.52), yellowMat);
    frontFender.position.set(0, 0.52, 1.38);
    g.add(noseLower, frontFender);

    // Máscara negra frontal con doble faro redondo, emblema central y calcomanía "MOTO TAXI"
    const mask = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.34, 0.14), blackMat);
    mask.position.set(0, 0.84, 1.33);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.05), rimMat);
    badge.position.set(0, 0.84, 1.4);
    const lampGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10);
    lampGeo.rotateX(Math.PI / 2);
    const lampL = new THREE.Mesh(lampGeo, lampMat);
    lampL.position.set(-0.42, 0.85, 1.39);
    const lampR = new THREE.Mesh(lampGeo, lampMat);
    lampR.position.set(0.42, 0.85, 1.39);
    const decalMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.24, 0.24),
      new THREE.MeshBasicMaterial({ map: getMotoTaxiDecalTexture() }),
    );
    decalMesh.name = 'moto_taxi_decal';
    decalMesh.position.set(0, 1.07, 1.36);
    g.add(mask, badge, lampL, lampR, decalMesh);

    // Espejos retrovisores redondos en ambos lados del parabrisas (como la foto real!)
    const mirrorGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.04, 8);
    mirrorGeo.rotateX(Math.PI / 2);
    for (const sx of [-0.76, 0.76]) {
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), blackMat);
      stalk.position.set(sx * 0.9, 1.56, 1.18);
      const mir = new THREE.Mesh(mirrorGeo, blackMat);
      mir.position.set(sx, 1.6, 1.2);
      g.add(stalk, mir);
    }

    // Marco parabrisas amarillo + vidrio + limpiaparabrisas
    const windGlass = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.68, 0.06), glassMat);
    windGlass.position.set(0, 1.48, 1.18);
    windGlass.rotation.x = -0.14;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.12, 0.16), yellowMat);
    frameTop.position.set(0, 1.84, 1.12);
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.76, 0.12), yellowMat);
    pillarL.position.set(-0.63, 1.48, 1.16);
    const pillarR = pillarL.clone();
    pillarR.position.x = 0.63;
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.04), blackMat);
    wiper.position.set(0.05, 1.32, 1.24);
    wiper.rotation.z = 0.55;
    g.add(windGlass, frameTop, pillarL, pillarR, wiper);

    // Carrocería trasera amarilla + guardabarros traseros (laterales abiertos para subir y disparar!)
    const rearBody = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.78, 0.92), yellowMat);
    rearBody.position.set(0, 0.78, -0.88);
    const sideStepL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 1.1), yellowDarkMat);
    sideStepL.position.set(-0.66, 0.48, 0.1);
    const sideStepR = sideStepL.clone();
    sideStepR.position.x = 0.66;
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.12), blackMat);
    rearBumper.position.set(0, 0.46, -1.36);
    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.06), tailMat);
    tailL.position.set(-0.48, 0.72, -1.35);
    const tailR = tailL.clone();
    tailR.position.x = 0.48;
    g.add(rearBody, sideStepL, sideStepR, rearBumper, tailL, tailR);

    // Asiento delantero (conductor) + banco trasero acolchado (2 aliados del equipo!)
    const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.26, 0.48), seatMat);
    driverSeat.position.set(0, 0.62, 0.48);
    const driverBack = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.48, 0.12), seatMat);
    driverBack.position.set(0, 0.96, 0.24);
    const rearBench = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.28, 0.56), seatMat);
    rearBench.position.set(0, 0.66, -0.62);
    const rearBack = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.58, 0.14), seatMat);
    rearBack.position.set(0, 1.05, -0.92);
    g.add(driverSeat, driverBack, rearBench, rearBack);

    // Techo de carpa café-topo con cortina trasera enrollada arriba (para ver a tus 2 aliados disparando atrás!)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.14, 2.38), canopyMat);
    roof.position.set(0, 1.94, -0.02);
    const rolledRearCanvas = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.42, 8), canopyMat);
    rolledRearCanvas.rotation.z = Math.PI / 2;
    rolledRearCanvas.position.set(0, 1.82, -1.16);
    const postRearL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.12), canopyMat);
    postRearL.position.set(-0.67, 1.46, -1.12);
    const postRearR = postRearL.clone();
    postRearR.position.x = 0.67;
    g.add(roof, rolledRearCanvas, postRearL, postRearR);

    // 3 Ruedas reales (1 delantera central + 2 traseras con rines)
    const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.22, 8);
    rimGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [0, 1.32],
      [-0.72, -0.84],
      [0.72, -0.84],
    ]) {
      const w = new THREE.Mesh(wheelGeo, blackMat);
      w.position.set(wx, 0.28, wz);
      const r = new THREE.Mesh(rimGeo, rimMat);
      r.position.set(wx, 0.28, wz);
      g.add(w, r);
    }

    return g;
  }

  private buildPickupMesh(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.86, 4.5),
      new THREE.MeshLambertMaterial({ color: '#f8fafc' }),
    );
    body.position.y = 0.76;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.82, 1.95),
      new THREE.MeshLambertMaterial({ color: '#1e293b' }),
    );
    cabin.position.set(0, 1.52, 0.55);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.16, 4.52),
      new THREE.MeshBasicMaterial({ color: '#0284c7' }),
    );
    stripe.position.y = 0.82;
    g.add(body, cabin, stripe);

    const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: '#111827' });
    for (const [wx, wz] of [
      [-1.02, 1.4],
      [1.02, 1.4],
      [-1.02, -1.4],
      [1.02, -1.4],
    ]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.4, wz);
      g.add(w);
    }
    return g;
  }

  private buildMotoMesh(): THREE.Group {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.58, 1.92),
      new THREE.MeshLambertMaterial({ color: '#dc2626' }),
    );
    frame.position.y = 0.7;
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.18, 0.88),
      new THREE.MeshLambertMaterial({ color: '#111827' }),
    );
    seat.position.set(0, 1.02, -0.25);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 0.08, 0.08),
      new THREE.MeshLambertMaterial({ color: '#94a3b8' }),
    );
    handle.position.set(0, 1.18, 0.62);
    g.add(frame, seat, handle);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: '#0f172a' });
    for (const wz of [-0.7, 0.7]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(0, 0.34, wz);
      g.add(w);
    }
    return g;
  }
}

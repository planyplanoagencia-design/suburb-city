import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface } from '../types/game';
import { cameraReach, groundAt, unstick } from './groundSafety';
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
  /** Id del jugador que va atrás y dispara; vacío si el puesto está libre */
  co: string;
  /** El dueño va atrás y maneja un aliado */
  back: boolean;
  /** Lo llevan dos rivales: nadie más puede subir */
  rival: boolean;
  netPos: THREE.Vector3;
  netRot: number;
  /** Segundos que le quedan destruido; 0 = entero */
  wreck: number;
}

/** Lo que tarda un vehículo destruido en volver, entero, a su sitio */
export const WRECK_SECS = 40;
const BURNT = new THREE.MeshLambertMaterial({ color: 0x24262b });

/** Vuelta a la manzana que da el aliado cuando maneja él */
// La tercera esquina se dobla por dentro, en dos puntos: en medio de ese cruce está el monigote
const LOOP = [[-30, -36], [30, -36], [26.6, 31], [19, 35.6], [-30, 36]] as const;

/** Estado de quien maneja solo */
export interface Pilot {
  leg: number;
  stuck: number;
  reverse: number;
}

const HANDS_OFF = { moveX: 0, moveZ: 0, aimHeld: false } as InputState;

export class VehicleSystem {
  public readonly group = new THREE.Group();
  private vehicles: DrivableVehicle[] = [];
  private homes: Array<{ x: number; z: number; rotY: number }> = [];
  private activeVehicle: DrivableVehicle | null = null;
  /** Vehículo de otro jugador en el que voy de copiloto */
  public ridden: DrivableVehicle | null = null;
  private readonly ally: Pilot = { leg: 0, stuck: 0, reverse: 0 };
  private readonly vCamTarget = new THREE.Vector3();
  private readonly vCenter = new THREE.Vector3();
  private readonly vSeg = new THREE.Vector3();
  private readonly vHit = new THREE.Vector3();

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
        passengerCapacity: sp.kind === 'tricimoto' ? 2 : sp.kind === 'pickup' ? 2 : 1,
        driver: '',
        co: '',
        back: false,
        rival: false,
        netPos: new THREE.Vector3(sp.x, 0, sp.z),
        netRot: sp.rotY,
        wreck: 0,
      });
      this.homes.push({ x: sp.x, z: sp.z, rotY: sp.rotY });
    });
  }

  public clear(): void {
    disposeTree(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.vehicles = [];
    this.homes = [];
    this.activeVehicle = null;
    this.ridden = null;
  }

  /** El vehículo en el que va el jugador, maneje él o no */
  public get current(): DrivableVehicle | null {
    return this.activeVehicle ?? this.ridden;
  }

  /** Va en el asiento de atrás, con las manos libres para disparar */
  public get riding(): boolean {
    return this.ridden !== null || Boolean(this.activeVehicle?.back);
  }

  public getActiveVehicle(): DrivableVehicle | null {
    return this.activeVehicle;
  }

  public getNearestVehicle(x: number, z: number, skip: (driver: string) => boolean, maxDist = 4.4): DrivableVehicle | null {
    let best: DrivableVehicle | null = null;
    let bestD = maxDist * maxDist;
    for (const v of this.vehicles) {
      if (v.wreck > 0 || v.rival || (v.driver && (v.co || skip(v.driver)))) continue; // sin puesto libre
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
      localZ = seat === 'driver' ? 0.02 : -0.56;
      localX = 0;
      localY = seat === 'driver' ? 0.36 : 0.44;
    }

    out.set(
      v.pos.x + fx * localZ + rx * localX,
      v.pos.y + localY,
      v.pos.z + fz * localZ + rz * localX,
    );
    return out;
  }

  public setRemote(index: number, x: number, y: number, z: number, rot: number, driver: string, co = '', back = false): void {
    const v = this.vehicles[index];
    if (!v || v.wreck > 0) return;
    v.co = co;
    if (v === this.activeVehicle) return;
    v.back = back;
    v.driver = driver;
    v.rival = driver === 'rival';
    v.netPos.set(x, y, z);
    v.netRot = rot;
  }

  /** Queda quemado y vacío; quien iba a bordo ya tuvo que bajarse */
  public setWreck(index: number, secs: number): void {
    const v = this.vehicles[index];
    if (!v || secs <= 0) return;
    v.wreck = secs;
    v.speed = 0;
    v.driver = v.co = '';
    v.back = false;
    v.netPos.copy(v.pos);
    v.netRot = v.rotY;
    v.mesh.position.copy(v.pos);
    v.mesh.rotation.y = v.rotY;
    v.mesh.scale.y = 0.72;
    v.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.whole) return;
      m.userData.whole = m.material;
      m.material = BURNT;
    });
  }

  /** `smoke` se llama a ratos por cada vehículo destruido */
  public updateWrecks(dt: number, smoke: (p: THREE.Vector3) => void): void {
    this.vehicles.forEach((v, i) => {
      if (v.wreck <= 0) return;
      const before = Math.floor(v.wreck * 5);
      v.wreck = Math.max(0, v.wreck - dt);
      if (v.wreck > 0) {
        if (Math.floor(v.wreck * 5) !== before) smoke(v.pos);
        return;
      }
      const h = this.homes[i];
      v.pos.set(h.x, 0, h.z);
      v.netPos.copy(v.pos);
      v.rotY = v.netRot = h.rotY;
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.y = h.rotY;
      v.mesh.scale.y = 1;
      v.mesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.userData.whole) return;
        m.material = m.userData.whole;
        delete m.userData.whole;
      });
    });
  }

  /** Vehículo entero, que no sea de los míos, a menos de `radius` del tramo a-b; -1 si no hay */
  public hitBy(a: THREE.Vector3, b: THREE.Vector3, radius: number, spare: (v: DrivableVehicle) => boolean, out: THREE.Vector3): number {
    let best = -1;
    let bestD = Infinity;
    this.vehicles.forEach((v, i) => {
      if (v.wreck > 0 || spare(v)) return;
      this.vCenter.copy(v.pos);
      this.vCenter.y += 0.8;
      this.vSeg.subVectors(b, a);
      const len2 = this.vSeg.lengthSq();
      const k = len2 > 0 ? THREE.MathUtils.clamp(this.vHit.subVectors(this.vCenter, a).dot(this.vSeg) / len2, 0, 1) : 0;
      this.vHit.copy(a).addScaledVector(this.vSeg, k);
      const reach = radius + (v.kind === 'moto' ? 0 : 0.4);
      if (this.vHit.distanceToSquared(this.vCenter) > reach * reach) return;
      const d = this.vHit.distanceToSquared(a);
      if (d >= bestD) return;
      bestD = d;
      best = i;
      out.copy(this.vHit);
    });
    return best;
  }

  public drivenBy(id: string): DrivableVehicle | undefined {
    for (const v of this.vehicles) if (v.driver === id) return v;
    return undefined;
  }

  public withRider(id: string): DrivableVehicle | undefined {
    for (const v of this.vehicles) if (v.co === id) return v;
    return undefined;
  }

  public indexOf(v: DrivableVehicle): number {
    return this.vehicles.indexOf(v);
  }

  public releaseAll(): void {
    for (const v of this.vehicles) {
      v.driver = v.co = '';
      v.rival = false;
    }
  }

  public follow(dt: number): void {
    const k = Math.min(1, dt * 10);
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) {
        v.netPos.copy(v.pos);
        v.netRot = v.rotY;
        continue;
      }
      if (v.driver) v.speed = THREE.MathUtils.damp(v.speed, v.pos.distanceTo(v.netPos) * 10, 4, dt);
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
    v.back = false;
    v.co = '';
  }

  public exitVehicle(colliders: BoxCollider[] = [], surfaces: WalkableSurface[] = []): THREE.Vector3 | null {
    const v = this.current;
    if (!v) return null;
    if (v === this.activeVehicle) {
      v.speed = 0;
      v.netPos.copy(v.pos);
      v.netRot = v.rotY;
    }
    v.back = false;
    const exitPos = new THREE.Vector3(
      v.pos.x + Math.cos(v.rotY) * 2.0,
      v.pos.y + 0.1,
      v.pos.z - Math.sin(v.rotY) * 2.0,
    );
    unstick(exitPos, 0.42, colliders, surfaces);
    this.activeVehicle = this.ridden = null;
    return exitPos;
  }

  /** Cuando maneja, el aliado sigue la calle, frena en las curvas y rodea lo que estorba */
  public autopilot(dt: number, input: InputState, colliders: BoxCollider[], v = this.activeVehicle, me = this.ally): void {
    if (!v) return;
    const slow = input.aimHeld ? 0.55 : 1; // más despacio mientras apuntas
    let [tx, tz] = LOOP[me.leg];
    if (Math.hypot(tx - v.pos.x, tz - v.pos.z) < (me.leg === 2 ? 4 : 6)) {
      me.leg = (me.leg + 1) % LOOP.length;
      [tx, tz] = LOOP[me.leg];
    }
    const want = Math.atan2(tx - v.pos.x, tz - v.pos.z);
    let best = 0;
    let bestCost = Infinity;
    const r = v.kind === 'moto' ? 0.95 : 1.2;
    for (let i = -4; i <= 4; i++) {
      const a = v.rotY + i * 0.24;
      let free = 0;
      while (free < 11 && !this.collides(v.pos.x + Math.sin(a) * (free + 2), v.pos.z + Math.cos(a) * (free + 2), r, colliders)) free += 1.5;
      const off = Math.abs(Math.atan2(Math.sin(want - a), Math.cos(want - a)));
      const cost = off * 3 + (11 - free) * 0.9 + Math.abs(i) * 0.06;
      if (cost < bestCost) {
        bestCost = cost;
        best = i * 0.24;
      }
    }
    // Si el destino quedó atrás, gira hacia él aunque ninguna salida apunte allí
    const turn = Math.atan2(Math.sin(want - v.rotY), Math.cos(want - v.rotY));
    if (Math.abs(turn) > 1.3 && bestCost < 12) best = Math.sign(turn);
    me.stuck = Math.abs(v.speed) < 1.2 ? me.stuck + dt : 0;
    if (me.stuck > 0.9) {
      me.reverse = 0.9;
      me.stuck = 0;
    }
    me.reverse = Math.max(0, me.reverse - dt);
    const top = (Math.abs(best) > 0.4 ? 7 : 12.5) * slow;
    input.moveX = THREE.MathUtils.clamp(-best * 2.2, -1, 1);
    input.moveZ = me.reverse > 0 ? -1 : v.speed > top ? (v.speed > top + 2 ? -0.6 : 0) : 1;
  }

  /** El aliado toma el volante: arranca hacia la esquina que le queda de frente */
  public startAutopilot(): void {
    const v = this.activeVehicle!;
    v.back = true;
    this.ally.stuck = this.ally.reverse = 0;
    this.ally.leg = this.nearestLeg(v);
  }

  /** Esquina que le queda de frente, por su misma calle */
  public nearestLeg(v: DrivableVehicle): number {
    let leg = 0;
    let best = Infinity;
    LOOP.forEach(([x, z], i) => {
      const d = Math.hypot(x - v.pos.x, z - v.pos.z);
      const off = Math.atan2(x - v.pos.x, z - v.pos.z) - v.rotY;
      const cost = d * (1.6 - Math.cos(off));
      // Solo esquinas que comparten calle con el vehículo, para no cruzar la manzana
      const sameStreet = Math.min(Math.abs(x - v.pos.x), Math.abs(z - v.pos.z)) < 9;
      if (cost + (sameStreet ? 0 : 200) < best) {
        best = cost + (sameStreet ? 0 : 200);
        leg = i;
      }
    });
    return leg;
  }

  public driveRival(v: DrivableVehicle, pilot: Pilot, dt: number, colliders: BoxCollider[], surfaces: WalkableSurface[]): void {
    this.autopilot(dt, HANDS_OFF, colliders, v, pilot);
    this.updateDriving(dt, HANDS_OFF, colliders, null, surfaces, v);
    v.netPos.copy(v.pos);
    v.netRot = v.rotY;
  }

  public rivalVehicle(): DrivableVehicle | undefined {
    return this.vehicles.find((v) => v.rival);
  }

  /** Un vehículo sin nadie, con sitio para dos, sobre una de las calles de la vuelta */
  public freeFor(ok: (p: THREE.Vector3) => boolean): DrivableVehicle | undefined {
    const street = (v: DrivableVehicle) => LOOP.some(([x, z]) => Math.min(Math.abs(x - v.pos.x), Math.abs(z - v.pos.z)) < 5) && Math.abs(v.pos.x) < 36;
    return this.vehicles.find((v) => v !== this.current && !v.driver && !v.rival && v.wreck <= 0 && street(v) && ok(v.pos));
  }

  public updateDriving(
    dt: number,
    input: InputState,
    colliders: BoxCollider[],
    camera: THREE.PerspectiveCamera | null,
    surfaces: WalkableSurface[] = [],
    v = this.activeVehicle,
  ): THREE.Vector3 | null {
    if (!v) return null;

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

    if (!camera) return v.pos; // de copiloto manda la mira
    // Cámara vehicular ágil (un poco más cercana en Tricimoto para ver a tu equipo atrás!)
    const camBack = v.kind === 'tricimoto' ? 6.2 : 7.6;
    const camUp = v.kind === 'tricimoto' ? 3.2 : 3.7;
    this.vCamTarget.set(v.pos.x - fx * camBack, v.pos.y + camUp, v.pos.z - fz * camBack);
    camera.position.lerp(this.vCamTarget, Math.min(1, dt * 8.5));
    // Una casa entre el vehículo y la cámara: se adelanta en vez de meterse en ella
    this.vCenter.set(v.pos.x, v.pos.y + 1.9, v.pos.z);
    this.vSeg.subVectors(camera.position, this.vCenter);
    const far = this.vSeg.length();
    this.vSeg.divideScalar(Math.max(0.01, far));
    const reach = cameraReach(this.vCenter, this.vSeg.x, this.vSeg.y, this.vSeg.z, far, colliders);
    if (reach < far) camera.position.copy(this.vCenter).addScaledVector(this.vSeg, Math.max(1.2, reach));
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

  /** Moto de barrio con asiento largo para dos */
  private buildMotoMesh(): THREE.Group {
    const g = new THREE.Group();
    const mats = { red: '#dc2626', dark: '#111827', steel: '#94a3b8', lamp: '#fef9c3', tail: '#ef4444' };
    const mat = Object.fromEntries(Object.entries(mats).map(([k, color]) => [k, new THREE.MeshLambertMaterial({ color })])) as unknown as Record<keyof typeof mats, THREE.Material>;
    const box = (m: keyof typeof mats, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat[m]);
      b.position.set(x, y, z);
      b.rotation.x = rx;
      g.add(b);
    };
    box('dark', 0.3, 0.34, 0.5, 0, 0.5, 0.06); // motor
    box('steel', 0.36, 0.12, 0.3, 0, 0.55, 0.08);
    box('red', 0.34, 0.26, 0.52, 0, 0.82, 0.3, 0.12); // tanque
    box('dark', 0.34, 0.11, 0.98, 0, 0.8, -0.38, 0.04); // asiento para dos
    box('red', 0.26, 0.16, 0.5, 0, 0.7, -0.62, 0.16);
    box('tail', 0.18, 0.08, 0.05, 0, 0.8, -0.9);
    box('steel', 0.07, 0.07, 0.36, 0, 0.92, -0.92); // agarradera
    for (const s of [-1, 1]) {
      box('steel', 0.05, 0.78, 0.06, s * 0.13, 0.66, 0.7, -0.38); // horquilla
      box('dark', 0.24, 0.05, 0.06, s * 0.3, 1.1, 0.5); // manubrio
      box('dark', 0.16, 0.04, 0.09, s * 0.22, 0.42, -0.42); // estribos
      box('dark', 0.1, 0.07, 0.02, s * 0.36, 1.26, 0.5); // espejos
    }
    box('steel', 0.09, 0.1, 0.78, 0.2, 0.36, -0.48, 0.1); // escape
    box('red', 0.24, 0.05, 0.42, 0, 0.72, 0.86, 0.15); // guardafango
    box('lamp', 0.2, 0.18, 0.08, 0, 0.98, 0.68);
    const tire = new THREE.CylinderGeometry(0.34, 0.34, 0.15, 14).rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(0.2, 0.2, 0.17, 10).rotateZ(Math.PI / 2);
    for (const z of [-0.72, 0.86]) {
      for (const [geo, m] of [[tire, mat.dark], [rim, mat.steel]] as const) {
        const w = new THREE.Mesh(geo, m);
        w.position.set(0, 0.34, z);
        g.add(w);
      }
    }
    return g;
  }
}

import * as THREE from 'three';
import { BoxCollider } from '../types/game';
import { disposeTree } from './mergeStatic';

interface GlooWallEntry {
  id: string;
  mesh: THREE.Group;
  hitMesh: THREE.Mesh;
  collider: BoxCollider;
  hp: number;
  maxHp: number;
}

export class GlooWallSystem {
  public readonly group = new THREE.Group();
  private walls: GlooWallEntry[] = [];
  private seq = 1;

  public clear(mapColliders: BoxCollider[]): void {
    for (const w of this.walls) {
      this.group.remove(w.mesh);
      disposeTree(w.mesh);
      const idx = mapColliders.indexOf(w.collider);
      if (idx >= 0) mapColliders.splice(idx, 1);
    }
    this.walls = [];
  }

  public deploy(
    origin: THREE.Vector3,
    yaw: number,
    mapColliders: BoxCollider[],
    sharedId?: string,
  ): string {
    if (sharedId && this.walls.some((w) => w.id === sharedId)) return sharedId;
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const x = origin.x + forwardX * 3.2;
    const z = origin.z + forwardZ * 3.2;
    const y = origin.y;

    const id = sharedId ?? `gloo_${this.seq++}`;
    const g = new THREE.Group();

    const shieldMat = new THREE.MeshLambertMaterial({
      color: '#06b6d4',
      emissive: '#083344',
      transparent: true,
      opacity: 0.9,
    });
    const trimMat = new THREE.MeshBasicMaterial({ color: '#facc15' });

    // Panel central + 2 alas anguladas (forma clásica de Pared Gloo de Free Fire)
    const center = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.15, 0.32), shieldMat);
    center.position.y = 1.08;
    center.userData = { glooId: id };
    g.add(center);

    const wingGeo = new THREE.BoxGeometry(1.15, 2.0, 0.28);
    const leftWing = new THREE.Mesh(wingGeo, shieldMat);
    leftWing.position.set(-1.55, 1.0, 0.32);
    leftWing.rotation.y = 0.45;
    leftWing.userData = { glooId: id };
    const rightWing = new THREE.Mesh(wingGeo, shieldMat);
    rightWing.position.set(1.55, 1.0, 0.32);
    rightWing.rotation.y = -0.45;
    rightWing.userData = { glooId: id };
    g.add(leftWing, rightWing);

    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.1, 0.36), trimMat);
    topTrim.position.y = 2.16;
    g.add(topTrim);

    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);

    // Collider dinámico aproximado orientado según el eje principal
    const isZAligned = Math.abs(Math.sin(yaw)) > 0.7;
    const halfX = isZAligned ? 0.5 : 1.95;
    const halfZ = isZAligned ? 1.95 : 0.5;
    const collider: BoxCollider = {
      minX: x - halfX,
      maxX: x + halfX,
      minY: y,
      maxY: y + 2.2,
      minZ: z - halfZ,
      maxZ: z + halfZ,
      tag: 'gloo',
    };
    mapColliders.push(collider);

    this.walls.push({ id, mesh: g, hitMesh: center, collider, hp: 220, maxHp: 220 });
    return id;
  }

  /** Vida que manda el servidor en partida compartida */
  public setHp(glooId: string, hp: number, mapColliders: BoxCollider[]): void {
    const w = this.walls.find((x) => x.id === glooId);
    if (w) this.damageWall(glooId, w.hp - hp, mapColliders);
  }

  public nextShared(): number {
    return this.seq++;
  }

  public getHitObjects(): THREE.Object3D[] {
    return this.walls.map((w) => w.mesh);
  }

  /** Paredes dentro del alcance de una explosión */
  public wallsNear(x: number, z: number, radius: number): string[] {
    return this.walls.filter((w) => Math.hypot(w.mesh.position.x - x, w.mesh.position.z - z) < radius).map((w) => w.id);
  }

  public damageWall(glooId: string, amount: number, mapColliders: BoxCollider[]): boolean {
    const idx = this.walls.findIndex((w) => w.id === glooId);
    if (idx < 0) return false;
    const w = this.walls[idx];
    w.hp -= amount;
    if (w.hp <= 0) {
      this.group.remove(w.mesh);
      disposeTree(w.mesh);
      const ci = mapColliders.indexOf(w.collider);
      if (ci >= 0) mapColliders.splice(ci, 1);
      this.walls.splice(idx, 1);
      return true;
    }
    const mat = w.hitMesh.material as THREE.MeshLambertMaterial;
    mat.opacity = 0.45 + 0.45 * (w.hp / w.maxHp);
    return false;
  }
}

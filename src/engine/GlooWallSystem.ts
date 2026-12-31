import * as THREE from 'three';
import { BoxCollider } from '../types/game';
import { disposeTree } from './mergeStatic';
import { zincTexture } from './BarrioTextures';
import { soundFX } from './SoundFX';

const RUST = new THREE.Color('#a85c34');
/** Ancho de cada onda; la textura trae 16 */
const WAVE = 0.16;
let tinMap: THREE.Texture | undefined;

/** Plancha de zinc con ondas de verdad, no pintadas */
function sheet(w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, 0.03, Math.round((w / WAVE) * 4));
  const { position: p, uv } = geo.attributes;
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i) / WAVE;
    p.setZ(i, p.getZ(i) + Math.cos(k * Math.PI * 2) * 0.035);
    uv.setXY(i, (k + 0.19) / 16, p.getY(i) / 2.2);
  }
  geo.computeVertexNormals();
  return geo;
}

interface GlooWallEntry {
  id: string;
  mesh: THREE.Group;
  tin: THREE.MeshLambertMaterial;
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

    const tin = new THREE.MeshLambertMaterial({ map: (tinMap ??= zincTexture()) });
    const wood = new THREE.MeshLambertMaterial({ color: '#8a6240' });
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, turn = 0): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.rotation.y = turn;
      m.userData = { glooId: id };
      g.add(m);
    };
    // Plancha central y dos alas en ángulo, clavadas a una armazón de palos por el lado de quien se cubre
    put(sheet(2.4, 2.15), tin, 0, 1.08, 0);
    put(sheet(1.2, 2), tin, -1.55, 1, 0.3, 0.45);
    put(sheet(1.2, 1.9), tin, 1.55, 0.95, 0.3, -0.45);
    for (const px of [-0.95, 0.95]) put(new THREE.BoxGeometry(0.1, 2.3, 0.1), wood, px, 1.15, 0.12);
    for (const py of [0.5, 1.6]) put(new THREE.BoxGeometry(2.2, 0.12, 0.05), wood, 0, py, 0.19);

    g.position.set(x, y, z);
    g.rotation.set(0, yaw, 0, 'YXZ');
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

    this.walls.push({ id, mesh: g, tin, collider, hp: 220, maxHp: 220 });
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
      soundFX.playGlooWall(w.mesh.position);
      return true;
    }
    // Con los tiros se oxida, se oscurece y se va ladeando: se ve cuánto le queda
    const worn = 1 - w.hp / w.maxHp;
    w.tin.color.set('#ffffff').lerp(RUST, worn);
    w.mesh.rotation.x = worn * 0.2;
    return false;
  }
}

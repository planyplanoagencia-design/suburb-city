import * as THREE from 'three';
import type { BoxCollider } from '../types/game';
import { rayWorld } from './groundSafety';
import { createRocket } from './WeaponModels';

const SPEED = 46;
/** A esta distancia de un vehículo el cohete ya estalla: apuntar con el dedo no es tan fino */
const TOUCH = 1.6;

export interface Rocket {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  left: number;
  mine: boolean;
}

/** Cohetes del Rompelatas en vuelo. Atraviesan a las personas sin tocarlas: solo cuentan vehículos, paredes y lo que diga `hits`. */
export class RocketSystem {
  public readonly group = new THREE.Group();
  private readonly pool: Rocket[] = [];
  /** Otros blancos (zombis): distancia desde `from` al primero en ese tramo, o Infinity */
  public hits: ((from: THREE.Vector3, to: THREE.Vector3) => number) | null = null;
  private cursor = 0;
  private readonly next = new THREE.Vector3();

  public clear(): void {
    for (const r of this.pool) {
      r.left = 0;
      r.mesh.visible = false;
    }
  }

  public launch(from: THREE.Vector3, to: THREE.Vector3, range: number, mine: boolean, colliders: BoxCollider[]): void {
    let r = this.pool[this.cursor];
    if (!r) {
      r = { mesh: createRocket(), pos: new THREE.Vector3(), dir: new THREE.Vector3(), left: 0, mine };
      this.pool.push(r);
      this.group.add(r.mesh);
    }
    this.cursor = (this.cursor + 1) % 4;
    r.mine = mine;
    r.pos.copy(from);
    r.dir.subVectors(to, from).normalize();
    r.left = Math.max(0.05, rayWorld(from, r.dir, range, colliders) - 0.25);
    r.mesh.visible = true;
    r.mesh.position.copy(from);
    r.mesh.lookAt(this.next.copy(from).add(r.dir));
  }

  /** `touch` dice si en ese tramo hay un vehículo; `boom` recibe el cohete ya en el punto donde estalla */
  public update(
    dt: number,
    touch: (a: THREE.Vector3, b: THREE.Vector3, radius: number) => THREE.Vector3 | null,
    trail: (p: THREE.Vector3) => void,
    boom: (r: Rocket) => void,
  ): void {
    for (const r of this.pool) {
      if (r.left <= 0) continue;
      const step = Math.min(r.left, SPEED * dt);
      this.next.copy(r.pos).addScaledVector(r.dir, step);
      const other = this.hits?.(r.pos, this.next) ?? Infinity;
      const hit = touch(r.pos, this.next, TOUCH);
      r.left -= step;
      if (hit && hit.distanceTo(r.pos) <= other) r.pos.copy(hit);
      else r.pos.addScaledVector(r.dir, Math.min(step, other));
      if (hit || other < Infinity || r.left <= 0) {
        r.left = 0;
        r.mesh.visible = false;
        boom(r);
        continue;
      }
      r.mesh.position.copy(r.pos);
      r.mesh.rotateZ(dt * 9);
      trail(r.pos);
    }
  }
}

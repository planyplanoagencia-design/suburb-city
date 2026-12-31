import { MAP_HALF_SIZE } from '../config/constants';
import type { BoxCollider, WalkableSurface } from '../types/game';
import { groundAt } from './groundSafety';

const CELL = 1.4;
const HALF = MAP_HALF_SIZE - 4;
const N = Math.ceil((HALF * 2) / CELL);
const BODY = 0.5;

export interface Spot {
  x: number;
  z: number;
}

const toCell = (v: number): number => Math.max(0, Math.min(N - 1, Math.floor((v + HALF) / CELL)));
const toWorld = (c: number): number => (c + 0.5) * CELL - HALF;

/** Mapa de por dónde se puede caminar: con él los rivales rodean las casas en vez de chocar con ellas */
export class NavGrid {
  private readonly solid = new Uint8Array(N * N);
  private readonly cost = new Float32Array(N * N);
  private readonly from = new Int32Array(N * N);
  private readonly stamp = new Uint16Array(N * N);
  private turn = 0;

  constructor(colliders: BoxCollider[], surfaces: WalkableSurface[]) {
    for (const c of colliders) {
      if (c.minY > 1.7 || c.maxY <= 0.15 || c.tag === 'gloo') continue;
      const x1 = toCell(c.maxX + BODY);
      const z1 = toCell(c.maxZ + BODY);
      for (let x = toCell(c.minX - BODY); x <= x1; x++) {
        for (let z = toCell(c.minZ - BODY); z <= z1; z++) {
          const wx = toWorld(x);
          const wz = toWorld(z);
          if (wx > c.minX - BODY && wx < c.maxX + BODY && wz > c.minZ - BODY && wz < c.maxZ + BODY) this.solid[x * N + z] = 1;
        }
      }
    }
    // Las escaleras son para el jugador: los rivales pelean en la calle
    for (const s of surfaces) {
      for (let x = toCell(s.minX); x <= toCell(s.maxX); x++) {
        for (let z = toCell(s.minZ); z <= toCell(s.maxZ); z++) {
          if (groundAt(toWorld(x), toWorld(z), 0, surfaces) > 0.7) this.solid[x * N + z] = 1;
        }
      }
    }
  }

  public free(x: number, z: number): boolean {
    return Math.abs(x) < HALF && Math.abs(z) < HALF && this.solid[toCell(x) * N + toCell(z)] === 0;
  }

  /** ¿Se puede ir en línea recta? */
  private clear(a: Spot, b: Spot): boolean {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.6);
    for (let i = 1; i < steps; i++) if (!this.free(a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps)) return false;
    return true;
  }

  private nearestFree(x: number, z: number): number {
    const cx = toCell(x);
    const cz = toCell(z);
    for (let r = 0; r < 7; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx >= 0 && nz >= 0 && nx < N && nz < N && !this.solid[nx * N + nz]) return nx * N + nz;
        }
      }
    }
    return -1;
  }

  /** Camino corto entre dos puntos, ya sin las vueltas que sobran. Vacío si no hay paso. */
  public path(a: Spot, b: Spot): Spot[] {
    const start = this.nearestFree(a.x, a.z);
    const goal = this.nearestFree(b.x, b.z);
    if (start < 0 || goal < 0) return [];
    const turn = (this.turn = (this.turn % 65000) + 1);
    const gx = Math.floor(goal / N);
    const gz = goal % N;
    const left = (c: number) => {
      const dx = Math.abs(Math.floor(c / N) - gx);
      const dz = Math.abs((c % N) - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const heap: Array<[number, number]> = [[left(start), start]];
    this.stamp[start] = turn;
    this.cost[start] = 0;
    this.from[start] = -1;
    for (let tries = 0; heap.length > 0 && tries < 5000; tries++) {
      const cur = pop(heap)[1];
      if (cur === goal) return this.unwind(a, goal);
      const cx = Math.floor(cur / N);
      const cz = cur % N;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const nx = cx + dx;
          const nz = cz + dz;
          const next = nx * N + nz;
          if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= N || nz >= N || this.solid[next]) continue;
          if (dx && dz && (this.solid[cx * N + nz] || this.solid[nx * N + cz])) continue; // sin cortar esquinas
          const g = this.cost[cur] + (dx && dz ? 1.414 : 1);
          if (this.stamp[next] === turn && this.cost[next] <= g) continue;
          this.stamp[next] = turn;
          this.cost[next] = g;
          this.from[next] = cur;
          push(heap, [g + left(next), next]);
        }
      }
    }
    return [];
  }

  private unwind(a: Spot, goal: number): Spot[] {
    const all: Spot[] = [];
    for (let c = goal; c >= 0; c = this.from[c]) all.push({ x: toWorld(Math.floor(c / N)), z: toWorld(c % N) });
    all.reverse();
    const out: Spot[] = [];
    let at = a;
    for (let i = 0; i < all.length - 1; i++) {
      if (this.clear(at, all[i + 1])) continue;
      out.push((at = all[i]));
    }
    out.push(all[all.length - 1]);
    return out;
  }
}

function push(h: Array<[number, number]>, v: [number, number]): void {
  let i = h.push(v) - 1;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (h[up][0] <= v[0]) break;
    h[i] = h[up];
    i = up;
  }
  h[i] = v;
}

function pop(h: Array<[number, number]>): [number, number] {
  const top = h[0];
  const last = h.pop()!;
  if (h.length === 0) return top;
  let i = 0;
  for (;;) {
    let kid = i * 2 + 1;
    if (kid >= h.length) break;
    if (kid + 1 < h.length && h[kid + 1][0] < h[kid][0]) kid++;
    if (h[kid][0] >= last[0]) break;
    h[i] = h[kid];
    i = kid;
  }
  h[i] = last;
  return top;
}

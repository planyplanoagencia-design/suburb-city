import * as THREE from 'three';
import { BoxCollider, WalkableSurface } from '../types/game';
import {
  asphaltTexture, blockTexture, Cell, dirtTexture, FACADE, facadeAtlas, sidewalkTexture, SignDef, signAtlas,
  stuccoTexture, zincTexture,
} from './BarrioTextures';
import { MeshBatch } from './MeshBatch';

/** Hacia dónde mira la fachada: n = -Z (Estero), s = +Z, e = +X, w = -X */
export type Facing = 'n' | 's' | 'e' | 'w';
export const ANGLE: Record<Facing, number> = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

/**
 * Una casa del barrio, de línea de fábrica hacia adentro.
 * `g` y `u` son los huecos de la planta baja y de los pisos altos, de izquierda a derecha:
 * w ventana con reja, a arco, d puerta blanca, D puerta madera, g portón de zinc, s enrollable,
 * l óvalo angosto, B vidrio azul, O portón ornamental, k portón negro, - pared ciega.
 */
export interface House {
  /** Ancho de fachada */
  w: number;
  /** Pisos */
  f: number;
  /** Color de la fachada; 'block' = bloque visto */
  c: string;
  /** Color de los pisos altos, si es distinto */
  c2?: string;
  g: string;
  u?: string;
  /** Portal delantero: jaula de rejas, cerca con muro o cerca de madera */
  porch?: 'cage' | 'fence' | 'picket';
  pc?: string;
  /** Cerca con reja blanca en vez de negra */
  white?: boolean;
  /** Vuelo del piso alto sobre la vereda, en metros */
  over?: number;
  balcony?: boolean;
  /** Escalera exterior de verdad: se puede subir a la losa */
  stairs?: boolean;
  tank?: boolean;
  dish?: boolean;
  lattice?: boolean;
  sign?: string;
  awning?: string;
  /** Zócalo de color, o 'stone' */
  base?: string;
  roof?: 'zinc' | 'slab' | 'rebar' | 'tile' | 'none';
  /** Lado que da a otra calle: -1 izquierda, 1 derecha (vista desde dentro) */
  corner?: -1 | 1;
  d?: number;
}

export const FLOOR_H = 3.1;
const PORCH = 2.3;
const STAIR = 1.6;

const WALL_DECALS: Record<string, [Cell, number, number, number]> = {
  w: [FACADE.window, 1.5, 1.25, 1.65],
  a: [FACADE.arch, 1.25, 1.95, 1.5],
  d: [FACADE.doorWhite, 1.1, 2.2, 1.1],
  D: [FACADE.doorWood, 1.05, 2.15, 1.08],
  g: [FACADE.zincGate, 3, 2.5, 1.25],
  s: [FACADE.shutter, 2.7, 2.4, 1.2],
  l: [FACADE.slit, 0.62, 1.6, 1.55],
  B: [FACADE.blueGlass, 1.5, 1.35, 1.7],
  O: [FACADE.gateOrnate, 2.8, 2.4, 1.2],
  k: [FACADE.gateDark, 2.8, 2.4, 1.2],
};

export class BarrioKit {
  public readonly batch = new MeshBatch();
  public readonly colliders: BoxCollider[] = [];
  public readonly surfaces: WalkableSurface[] = [];
  public readonly minimap: Array<{ x: number; z: number; w: number; d: number; rot: number }> = [];
  public readonly roofLoot: Array<{ x: number; y: number; z: number }> = [];

  private readonly tinted = (map: THREE.Texture | null, extra: THREE.MeshLambertMaterialParameters = {}) => {
    const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, ...extra });
    m.color.setScalar(1.7); // compensa la luz del juego sin tocar las luces
    return m;
  };

  public readonly paint = this.tinted(stuccoTexture());
  public readonly block = this.tinted(blockTexture());
  public readonly zinc = this.tinted(zincTexture());
  public readonly asphalt = this.tinted(asphaltTexture());
  public readonly sidewalk = this.tinted(sidewalkTexture());
  public readonly dirt = this.tinted(dirtTexture());
  public readonly plain = this.tinted(null);
  /** Copas de los árboles: lo que queda pegado a la cámara se deshace en puntos y no tapa la vista */
  public readonly leaves = this.tinted(null);
  public readonly atlas = this.tinted(facadeAtlas(), { alphaTest: 0.45, side: THREE.DoubleSide });
  public readonly signs: THREE.MeshLambertMaterial;
  private readonly signCells: Map<string, Cell>;
  private ox = 0;
  private oz = 0;
  private rot = 0;

  constructor(signs: SignDef[]) {
    const s = signAtlas(signs);
    this.signs = this.tinted(s.texture);
    this.signCells = s.cells;
    this.leaves.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        'void main() {',
        'void main() {\nif (length(vViewPosition) < 4.2 + 2.4 * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))))) discard;',
      );
    };
  }

  public at(x: number, z: number, rot: number): void {
    this.ox = x;
    this.oz = z;
    this.rot = rot;
    this.batch.at(x, z, rot);
  }

  /** Rectángulo local (giros de 90°) en coordenadas del mundo */
  public rect(x0: number, x1: number, z0: number, z1: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    const ax = this.ox + x0 * c + z0 * s;
    const bx = this.ox + x1 * c + z1 * s;
    const az = this.oz - x0 * s + z0 * c;
    const bz = this.oz - x1 * s + z1 * c;
    return { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
  }

  /**
   * El motor solo choca con cajas alineadas a los ejes. Una pieza en diagonal (las casas del
   * callejón) se corta en franjas angostas, así la pared que se ve es la pared que frena.
   */
  private cells(x0: number, x1: number, z0: number, z1: number): Array<ReturnType<BarrioKit['rect']>> {
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    if (Math.abs(c * s) < 1e-3) return [this.rect(x0, x1, z0, z1)];
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [this.ox + x * c + z * s, this.oz - x * s + z * c]);
    const xs = pts.map((p) => p[0]);
    const min = Math.min(...xs);
    const n = Math.ceil((Math.max(...xs) - min) / 0.9);
    const step = (Math.max(...xs) - min) / n;
    return Array.from({ length: n }, (_, i) => {
      const x = min + step * (i + 0.5);
      const cut: number[] = [];
      pts.forEach((a, k) => {
        const b = pts[(k + 1) % 4];
        if ((a[0] <= x) !== (b[0] <= x)) cut.push(a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
      });
      return { minX: x - step / 2, maxX: x + step / 2, minZ: Math.min(...cut), maxZ: Math.max(...cut) };
    });
  }

  public solid(x0: number, x1: number, z0: number, z1: number, maxY: number, tag: string, minY = 0): void {
    for (const r of this.cells(x0, x1, z0, z1)) this.colliders.push({ ...r, minY, maxY, tag });
  }

  public walk(x0: number, x1: number, z0: number, z1: number, y: number): void {
    for (const r of this.cells(x0, x1, z0, z1)) this.surfaces.push({ ...r, y });
  }

  public sign(text: string, x: number, y: number, z: number, w: number, h: number, ry = 0, bothSides = false): void {
    const c = this.signCells.get(text)!;
    this.batch.decal(this.signs, c, x, y, z, w, h, ry);
    if (bothSides) this.batch.decal(this.signs, c, x, y, z, w, h, ry + Math.PI);
  }

  /** Anota una casa en el minimapa (x, z locales; w a lo largo de la fachada) */
  public mark(x: number, z: number, w: number, d: number): void {
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    this.minimap.push({ x: this.ox + x * c + z * s, z: this.oz - x * s + z * c, w, d, rot: this.rot });
  }

  /** Reparte los huecos de una pared entre x0 y x1 (locales a la cara) */
  private openings(pattern: string, w: number, y: number, put: (cell: Cell, lx: number, ly: number, dw: number, dh: number) => void): void {
    const slot = w / pattern.length;
    for (let i = 0; i < pattern.length; i++) {
      const d = WALL_DECALS[pattern[i]];
      if (d) put(d[0], -w / 2 + slot * (i + 0.5), y + d[3], Math.min(d[1], slot * 0.9), d[2]);
    }
  }

  /** (x, z) es el centro de la fachada sobre la línea de fábrica. */
  public house(h: House, x: number, z: number, face: Facing | number, lotDepth: number): void {
    const b = this.batch;
    this.at(x, z, typeof face === 'number' ? face : ANGLE[face]);
    const D = h.d ?? lotDepth;
    const w = h.w;
    const H = h.f * FLOOR_H;
    const front = h.stairs ? -STAIR : h.porch ? -PORCH : 0;
    const roofType = h.stairs ? 'slab' : h.roof ?? 'zinc';

    // Cuerpo: bloque visto en los costados y pintura solo donde se ve desde la calle
    for (let k = 0; k < h.f; k++) {
      const fz = front + (k > 0 ? h.over ?? 0 : 0);
      const color = k > 0 ? h.c2 ?? h.c : h.c;
      const y = k * FLOOR_H + FLOOR_H / 2;
      const depth = D + fz;
      b.box(this.block, '#ffffff', 0, y, fz - depth / 2, w, FLOOR_H, depth, { tile: 2.6, ao: k ? 1 : 0.72, shadow: true });
      if (color !== 'block') {
        b.box(this.paint, color, 0, y, fz + 0.01, w, FLOOR_H, 0.08, { tile: 3, ao: k ? 1 : 0.78 });
        if (h.corner) b.box(this.paint, color, h.corner * (w / 2), y, fz - depth / 2, 0.08, FLOOR_H, depth, { tile: 3, ao: k ? 1 : 0.78 });
      }
      // Losa a la vista entre pisos
      if (k > 0) b.box(this.plain, '#a39f95', 0, k * FLOOR_H, fz - depth / 2 + 0.05, w + 0.06, 0.2, depth + 0.1);
      const pattern = k ? h.u ?? 'ww' : h.g;
      this.openings(pattern, w, k * FLOOR_H, (c, lx, ly, dw, dh) => b.decal(this.atlas, c, lx, ly, fz + 0.1, dw, dh));
      if (h.corner && depth > 4) {
        const side = k ? 'w-w' : '-w-w';
        this.openings(side, depth, k * FLOOR_H, (c, lx, ly, dw, dh) =>
          b.decal(this.atlas, c, h.corner! * (w / 2 + 0.09), ly, fz - depth / 2 + lx, dw, dh, (h.corner! * Math.PI) / 2));
      }
      if (h.lattice && !k) b.decal(this.atlas, FACADE.lattice, 0, 2.82, fz + 0.1, w * 0.86, 0.36);
      if (k > 0 && h.balcony) {
        b.box(this.plain, '#c9c4b6', 0, k * FLOOR_H + 0.02, fz + 0.5, w * 0.94, 0.16, 1);
        b.decal(this.atlas, FACADE.balusters, -w * 0.235, k * FLOOR_H + 0.55, fz + 0.98, w * 0.47, 0.95);
        b.decal(this.atlas, FACADE.balusters, w * 0.235, k * FLOOR_H + 0.55, fz + 0.98, w * 0.47, 0.95);
      }
    }
    if (h.base === 'stone') {
      for (let i = 0; i < 4; i++) b.decal(this.atlas, FACADE.stone, w * (i / 4 - 0.375), 0.45, front + 0.075, w / 4, 0.9);
    } else if (h.base) {
      b.box(this.plain, h.base, 0, 0.35, front + 0.03, w, 0.7, 0.09);
    }

    this.solid(-w / 2, w / 2, -D, front, H, 'building');
    this.mark(0, (front - D) / 2, w, front + D);

    const topFront = front + (h.f > 1 ? h.over ?? 0 : 0);
    const topDepth = D + topFront;
    const cz = topFront - topDepth / 2;
    if (roofType === 'zinc' || roofType === 'tile') {
      const tint = roofType === 'tile' ? '#b4563c' : ['#ffffff', '#c3d0c6', '#c79c83', '#b9c2c6'][Math.round(Math.abs(x * 3 + z)) % 4];
      b.box(roofType === 'tile' ? this.plain : this.zinc, tint, 0, H + 0.2, cz + 0.35, w + 0.24, 0.1, topDepth + 0.9, { tile: 2.4, rx: -0.022, shadow: true });
      // El alero se ve desde la calle: necesita revés (las piezas no dibujan su cara de abajo)
      b.box(this.zinc, '#77797a', 0, H + 0.18, cz + 0.35, w + 0.24, 0.02, topDepth + 0.9, { tile: 2.4, rx: Math.PI - 0.022 });
      b.box(this.plain, '#5e5a52', 0, H + 0.02, cz, w, 0.12, topDepth);
      this.walk(-w / 2, w / 2, -D, front, H + 0.4);
    } else if (roofType === 'none') {
      // Solo un cerramiento: muro con puerta o portón y patio detrás
      b.box(this.plain, '#a8a398', 0, H - 0.02, cz, w, 0.12, topDepth);
      this.walk(-w / 2, w / 2, -D, front, H);
    } else {
      b.box(this.sidewalk, '#d6d2c8', 0, H + 0.06, cz, w + 0.1, 0.14, topDepth + 0.1, { tile: 2 });
      this.walk(-w / 2, w / 2, -D, front, H + 0.13);
    }

    if (roofType === 'rebar') {
      // Piso a medio construir: columnas con varillas esperando la siguiente losa
      for (const px of [-w / 2 + 0.2, 0, w / 2 - 0.2]) for (const pz of [topFront - 0.3, -D + 0.3]) {
        b.box(this.plain, '#a19c91', px, H + 0.85, pz, 0.28, 1.5, 0.28);
        for (const o of [-0.08, 0.08]) b.box(this.plain, '#6b3f28', px + o, H + 1.95, pz + o, 0.03, 0.75, 0.03);
      }
      b.box(this.block, '#ffffff', -w * 0.25, H + 0.55, -D + 0.15, w * 0.45, 0.9, 0.18, { tile: 2.6 });
      this.solid(-w / 2, w / 2, -D, -D + 0.3, H + 0.95, 'building', H);
    }

    if (h.porch) this.porch(h, w);
    if (h.stairs) this.stairs(h, w, D, H);

    if (h.tank) this.tank(-w * 0.27, H + 0.35, -D * 0.7);
    if (h.dish) {
      b.box(this.plain, '#4b4f52', w * 0.32, H + 0.6, topFront - 0.6, 0.06, 0.7, 0.06);
      b.geo(this.plain, '#8b8f92', DISH, w * 0.32, H + 1.05, topFront - 0.5, { rx: 1.1 });
    }
    if (h.sign) {
      const sw = Math.min(w * 0.8, 4.4);
      const sz = h.porch ? 0.1 : front + 0.16;
      this.sign(h.sign, 0, h.porch ? 2.55 : 2.88, sz + (h.awning ? 0.02 : 0), sw, sw * 0.17);
    }
    if (h.awning) b.box(this.zinc, h.awning, 0, 2.52, front + 0.65, w * 0.86, 0.07, 1.4, { tile: 2, rx: 0.16 });
    // Aire acondicionado y medidor, sin número de casa
    if (h.f > 1 && !h.balcony) b.box(this.plain, '#dedcd3', w * 0.36, FLOOR_H + 2.35, topFront + 0.2, 0.85, 0.55, 0.4);
  }

  private porch(h: House, w: number): void {
    const b = this.batch;
    const pc = h.pc ?? '#d9cdb8';
    const wall = pc === 'block' ? this.block : this.paint;
    const color = pc === 'block' ? '#ffffff' : pc;
    b.floor(this.sidewalk, '#cfc6b8', 0, 0.05, -PORCH / 2, w, PORCH, 1.2);
    if (h.porch === 'picket') {
      for (let i = 0; i < 3; i++) b.decal(this.atlas, FACADE.picket, w * ((i - 1) / 3), 0.6, 0, w / 3, 1.2);
      this.solid(-w / 2, w / 2, -0.15, 0.1, 1.15, 'cover');
      return;
    }
    const cage = h.porch === 'cage';
    const low = cage ? 0.95 : 0.8;
    const top = cage ? 2.7 : 2.1;
    b.box(wall, color, 0, low / 2, -0.08, w, low, 0.16, { tile: 2.6, ao: 0.75 });
    const n = Math.max(2, Math.round(w / 2.6));
    for (let i = 0; i < n; i++) {
      const lx = w * ((i + 0.5) / n - 0.5);
      b.decal(this.atlas, cage || h.white ? FACADE.cage : FACADE.gateDark, lx, (low + top) / 2, 0, w / n, top - low);
      if (!cage) b.box(wall, color, w * (i / n - 0.5) + 0.14, top / 2, -0.08, 0.28, top, 0.24, { tile: 2.6 });
    }
    for (const s of [-1, 1]) {
      const open = h.corner === s;
      b.box(wall, color, s * (w / 2 - 0.07), (open ? low : top) / 2, -PORCH / 2, 0.14, open ? low : top, PORCH, { tile: 2.6 });
      if (open && cage) b.decal(this.atlas, FACADE.cage, s * (w / 2), (low + top) / 2, -PORCH / 2, PORCH, top - low, Math.PI / 2);
    }
    if (cage) {
      b.box(h.roof === 'tile' ? this.plain : this.zinc, h.roof === 'tile' ? '#b4563c' : '#cfc3b4', 0, 2.86, -PORCH / 2 + 0.25, w + 0.1, 0.08, PORCH + 0.7, { tile: 2.4, rx: 0.07 });
      this.solid(-w / 2, w / 2, -PORCH, 0, 2.75, 'building');
      this.walk(-w / 2, w / 2, -PORCH, 0, 2.95);
    } else {
      this.solid(-w / 2, w / 2, -0.2, 0.05, 2.1, 'building');
      this.solid(-w / 2, w / 2, -PORCH, -0.2, 0.9, 'building');
    }
  }

  /** Escalera metálica pegada a la fachada: sube hacia la derecha hasta la losa. */
  private stairs(h: House, w: number, D: number, H: number): void {
    const b = this.batch;
    const top = H + 0.13;
    const x0 = -w / 2 + 0.25;
    const x1 = w / 2 - 1.5;
    const len = x1 - x0;
    const hyp = Math.hypot(len, top);
    const ang = Math.atan2(top, len);
    const mid = (x0 + x1) / 2;
    const steel = '#d8d5cb';
    for (const lz of [-1.42, -0.12]) {
      b.box(this.plain, steel, mid, top / 2 - 0.12, lz, hyp, 0.2, 0.07, { rz: ang });
    }
    b.box(this.plain, steel, mid, top / 2 + 0.85, -0.12, hyp, 0.06, 0.06, { rz: ang });
    const n = Math.round(top / 0.3);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      b.box(this.plain, '#8d8a81', x0 + len * (t - 0.5 / n), top * t - 0.04, -0.77, (len / n) * 1.25, 0.06, 1.3);
      if (i % 4 === 0) b.box(this.plain, steel, x0 + len * t, top * t + 0.42, -0.12, 0.05, 0.85, 0.05);
    }
    b.box(this.sidewalk, '#d6d2c8', w / 2 - 0.75, H + 0.06, -STAIR / 2, 1.5, 0.14, STAIR, { tile: 2 });
    b.box(this.plain, steel, w / 2 - 0.12, H / 2, -0.12, 0.12, H, 0.12);
    b.box(this.plain, steel, w / 2 - 0.75, top + 0.85, -0.12, 1.5, 0.06, 0.06);

    const c = Math.round(Math.cos(this.rot));
    this.surfaces.push({
      ...this.rect(x0, x1, -STAIR, 0),
      y: 0,
      rampAxis: c !== 0 ? 'x' : 'z',
      rampMinY: 0,
      rampMaxY: top,
      rampDir: (c !== 0 ? c : -Math.round(Math.sin(this.rot))) as 1 | -1,
    });
    this.walk(x1, w / 2, -STAIR, 0, top);

    // Antepecho de la terraza: cobertura a la altura del pecho, abierto donde llega la escalera
    const wall = (ax: number, bx: number, az: number, bz: number) => {
      b.box(h.c === 'block' ? this.block : this.paint, h.c === 'block' ? '#ffffff' : h.c2 && h.c2 !== 'block' ? h.c2 : h.c, (ax + bx) / 2, top + 0.42, (az + bz) / 2, bx - ax, 0.84, bz - az, { tile: 2.6 });
      this.solid(ax, bx, az, bz, top + 0.84, 'building', H);
    };
    wall(-w / 2, x1, -STAIR - 0.2, -STAIR);
    wall(-w / 2, w / 2, -D, -D + 0.2);
    wall(-w / 2, -w / 2 + 0.2, -D + 0.2, -STAIR - 0.2);
    wall(w / 2 - 0.2, w / 2, -D + 0.2, -STAIR);
    const r = this.rect(-1, 1, -D * 0.55 - 1, -D * 0.55 + 1);
    this.roofLoot.push({ x: (r.minX + r.maxX) / 2, y: top + 0.5, z: (r.minZ + r.maxZ) / 2 });
  }

  public tank(x: number, y: number, z: number): void {
    this.batch.box(this.plain, '#8d8a81', x, y + 0.05, z, 1.3, 0.5, 1.3);
    this.batch.geo(this.plain, '#2468b5', TANK, x, y + 0.95, z);
  }
}

const TANK = new THREE.CylinderGeometry(0.72, 0.58, 1.25, 10);
const DISH = new THREE.CylinderGeometry(0.5, 0.18, 0.16, 10);

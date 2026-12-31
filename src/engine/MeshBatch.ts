import * as THREE from 'three';

interface Bucket {
  mat: THREE.Material;
  shadow: boolean;
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

export interface BoxOpts {
  /** Metros que ocupa una repetición de la textura (0 = estirada a cada cara) */
  tile?: number;
  /** Giro propio de la pieza antes de colocarla (radianes) */
  rx?: number;
  ry?: number;
  rz?: number;
  /** Oscurece la base de la pieza: sombra de contacto sin costo */
  ao?: number;
  shadow?: boolean;
}

// Caras de un cubo: normal, eje U y eje V. La de abajo no se dibuja: nunca se ve.
const FACES = [
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
];

/**
 * Junta todas las piezas del barrio en una sola malla por material.
 * Un barrio de cien casas se dibuja así con una docena de órdenes a la GPU.
 */
export class MeshBatch {
  private readonly buckets = new Map<THREE.Material, Bucket>();
  private readonly color = new THREE.Color();
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly m = new THREE.Matrix4();
  private readonly place = new THREE.Matrix4();

  /** Desde aquí las piezas se dan en metros relativos a este punto y giro. */
  public at(x: number, z: number, rotY: number): void {
    this.place.makeRotationY(rotY).setPosition(x, 0, z);
  }

  private bucket(mat: THREE.Material, shadow: boolean): Bucket {
    let b = this.buckets.get(mat);
    if (!b) {
      b = { mat, shadow, pos: [], nor: [], uv: [], col: [], idx: [] };
      this.buckets.set(mat, b);
    }
    return b;
  }

  public box(
    mat: THREE.Material,
    color: string,
    x: number, y: number, z: number,
    w: number, h: number, d: number,
    o: BoxOpts = {},
  ): void {
    const b = this.bucket(mat, o.shadow ?? false);
    this.m.makeRotationFromEuler(this.e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)).setPosition(x, y, z).premultiply(this.place);
    this.color.set(color);
    for (const [n, u, t] of FACES) {
      const lu = Math.abs(u[0]) * w + Math.abs(u[2]) * d;
      const lv = Math.abs(t[1]) * h + Math.abs(t[2]) * d;
      const base = b.pos.length / 3;
      this.n.set(n[0], n[1], n[2]).transformDirection(this.m);
      for (let k = 0; k < 4; k++) {
        const su = k === 1 || k === 2 ? 0.5 : -0.5;
        const sv = k > 1 ? 0.5 : -0.5;
        this.v
          .set((n[0] / 2 + u[0] * su) * w, (n[1] / 2 + t[1] * sv) * h, (n[2] / 2 + u[2] * su + t[2] * sv) * d)
          .applyMatrix4(this.m);
        b.pos.push(this.v.x, this.v.y, this.v.z);
        b.nor.push(this.n.x, this.n.y, this.n.z);
        b.uv.push((su + 0.5) * (o.tile ? lu / o.tile : 1), (sv + 0.5) * (o.tile ? lv / o.tile : 1));
        const s = o.ao && n[1] === 0 && sv < 0 ? o.ao : 1;
        b.col.push(this.color.r * s, this.color.g * s, this.color.b * s);
      }
      b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  /** Lámina vertical que mira hacia +Z local, con una celda [u0,v0,u1,v1] del atlas. */
  public decal(
    mat: THREE.Material,
    cell: readonly [number, number, number, number],
    x: number, y: number, z: number,
    w: number, h: number,
    ry = 0,
    color = '#ffffff',
  ): void {
    this.m.makeRotationY(ry).setPosition(x, y, z).premultiply(this.place);
    this.quad(mat, cell, [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]], [0, 0, 1], color);
  }

  /** Lámina sobre el suelo; `tile` > 0 repite la textura cada tantos metros. */
  public floor(
    mat: THREE.Material,
    color: string,
    x: number, y: number, z: number,
    w: number, d: number,
    tile = 0,
    ry = 0,
  ): void {
    this.m.makeRotationY(ry).setPosition(x, y, z).premultiply(this.place);
    this.quad(
      mat,
      tile ? [0, 0, w / tile, d / tile] : [0, 0, 1, 1],
      [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2]],
      [0, 1, 0],
      color,
    );
  }

  private quad(
    mat: THREE.Material,
    c: readonly [number, number, number, number],
    pts: number[][],
    n: number[],
    color: string,
  ): void {
    const b = this.bucket(mat, false);
    const base = b.pos.length / 3;
    this.color.set(color);
    this.n.set(n[0], n[1], n[2]).transformDirection(this.m);
    pts.forEach((p, k) => {
      this.v.set(p[0], p[1], p[2]).applyMatrix4(this.m);
      b.pos.push(this.v.x, this.v.y, this.v.z);
      b.nor.push(this.n.x, this.n.y, this.n.z);
      b.uv.push(k === 1 || k === 2 ? c[2] : c[0], k > 1 ? c[3] : c[1]);
      b.col.push(this.color.r, this.color.g, this.color.b);
    });
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Añade una geometría cualquiera (troncos, copas, tanques). */
  public geo(mat: THREE.Material, color: string, g: THREE.BufferGeometry, x: number, y: number, z: number, o: BoxOpts = {}): void {
    const b = this.bucket(mat, o.shadow ?? false);
    this.m.makeRotationFromEuler(this.e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)).setPosition(x, y, z).premultiply(this.place);
    this.color.set(color);
    const base = b.pos.length / 3;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(this.m);
      this.n.fromBufferAttribute(n, i).transformDirection(this.m);
      b.pos.push(this.v.x, this.v.y, this.v.z);
      b.nor.push(this.n.x, this.n.y, this.n.z);
      b.uv.push(uv.getX(i), uv.getY(i));
      b.col.push(this.color.r, this.color.g, this.color.b);
    }
    const count = g.index ? g.index.count : p.count;
    for (let i = 0; i < count; i++) b.idx.push(base + (g.index ? g.index.getX(i) : i));
  }

  public addTo(group: THREE.Group): void {
    for (const b of this.buckets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.idx);
      const mesh = new THREE.Mesh(g, b.mat);
      mesh.castShadow = b.shadow;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

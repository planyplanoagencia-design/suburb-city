import * as THREE from 'three';
import type { BoxCollider } from '../types/game';

type V3 = readonly [number, number, number];

const FUR = '#a69e95';
const FUR2 = '#b8a998';
const RUST = '#b58c68';
const PALE = '#e8e0d2';
const PAW = '#a06a45';
const CLAW = '#34302c';
const WOOD = '#c08a4c';

/** Monigote gigante de Año Viejo: la ardilla de papel y engrudo en media calle. Mira hacia +Z y mide unos 9 m */
class Paper {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly c = new THREE.Color();

  public add(g: THREE.BufferGeometry, color: string, at: V3, size: V3, rot: V3 = [0, 0, 0], rough = 0): void {
    const flat = g.index ? g.toNonIndexed() : g;
    const p = flat.getAttribute('position');
    this.m.compose(new THREE.Vector3(...at), this.q.setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...size));
    this.c.set(color);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i);
      // Arrugas del papel: el mismo punto se mueve igual en todas las caras que lo comparten
      const n = Math.sin(this.v.x * 9.1 + at[0] * 5) * Math.sin(this.v.y * 11.3 + at[1] * 3) * Math.sin(this.v.z * 8.7);
      this.v.multiplyScalar(1 + n * rough).applyMatrix4(this.m);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      if (i % 3 === 0) this.shade = rough ? 0.84 + 0.2 * Math.abs(Math.sin(this.v.x * 7.3 + this.v.y * 2.1 + this.v.z * 5.9)) : 1;
      this.col.push(this.c.r * this.shade, this.c.g * this.shade, this.c.b * this.shade);
    }
  }

  private shade = 1;

  /** Bulto de papel */
  public lump(color: string, at: V3, size: V3, rot?: V3, detail = 2): void {
    this.add(new THREE.IcosahedronGeometry(1, detail), color, at, size, rot, 0.05);
  }

  /** Brazo, dedo o palo entre dos puntos */
  public limb(color: string, a: V3, b: V3, r0: number, r1: number, sides = 7): void {
    const from = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(from);
    const len = dir.length();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    from.addScaledVector(dir, len / 2);
    this.add(new THREE.CylinderGeometry(r1, r0, len, sides), color, [from.x, from.y, from.z], [1, 1, 1], [e.x, e.y, e.z], sides > 4 ? 0.02 : 0);
  }

  public mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1c1916' }));
  }
}

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 224;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b07f4e';
  x.fillRect(0, 0, 512, 224);
  x.strokeStyle = '#7d5732';
  x.lineWidth = 10;
  x.strokeRect(5, 5, 502, 214);
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.font = '900 72px Arial, sans-serif';
  x.fillText('CALIFORNIA', 256, 95, 470);
  x.font = '900 58px Arial, sans-serif';
  x.fillText('SIEMPRE FUISTE TÚ', 256, 178, 470);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildMonigote(group: THREE.Group, colliders: BoxCollider[], x: number, z: number, rotY: number): void {
  const p = new Paper();
  // Cuerpo sentado, pecho claro y cola
  p.lump(FUR, [0, 2.5, -0.1], [1.75, 2.45, 1.55]);
  p.lump(FUR2, [0, 4.35, 0.15], [1.4, 1.6, 1.2]);
  p.lump(PALE, [0, 3.3, 0.55], [1.12, 2.15, 1.15]);
  const tail: Array<[number, number, number, number]> = [
    [0.5, 0.9, -1.3, 0.6], [1, 2.2, -1.65, 0.85], [1.25, 3.6, -1.75, 0.98], [1.4, 5, -1.65, 1.02], [1.55, 6.3, -1.45, 1],
    [1.95, 7.2, -1.2, 0.85], [2.55, 7.2, -1.05, 0.6], [2.8, 6.6, -1, 0.38],
  ];
  tail.forEach(([x1, y1, z1, r], i) => {
    p.lump(i > 3 ? FUR : FUR2, [x1, y1, z1], [r, r, r * 0.95]);
    const n = tail[i + 1];
    if (n) p.limb(i > 3 ? FUR : FUR2, [x1, y1, z1], [n[0], n[1], n[2]], r * 0.98, n[3] * 0.98, 12);
  });
  // Cabeza
  p.lump(FUR, [0, 6.75, 0.65], [1.32, 1.3, 1.22]);
  p.lump(FUR2, [0, 7.35, 0.95], [0.85, 0.7, 0.85]);
  p.lump(PALE, [0, 6.1, 1.5], [0.78, 0.55, 0.62]);
  p.lump(RUST, [0, 6.62, 1.72], [0.42, 0.42, 0.48]);
  p.lump(PAW, [0, 6.6, 2.13], [0.25, 0.19, 0.17], undefined, 1);
  p.limb(CLAW, [0, 6.45, 2.13], [0, 6.1, 2.13], 0.03, 0.03, 4);
  p.limb(CLAW, [-0.3, 5.98, 2], [0, 6.06, 2.12], 0.035, 0.035, 4);
  p.limb(CLAW, [0.3, 5.98, 2], [0, 6.06, 2.12], 0.035, 0.035, 4);
  for (const s of [-1, 1]) {
    p.lump(FUR2, [s * 0.68, 6.25, 1.15], [0.6, 0.6, 0.6]);
    p.lump(PALE, [s * 0.82, 7, 1.42], [0.36, 0.42, 0.3], [0, s * 0.5, 0]);
    p.lump('#120e0c', [s * 0.88, 7, 1.56], [0.26, 0.32, 0.24]);
    p.lump('#ffffff', [s * 0.86, 7.13, 1.79], [0.07, 0.08, 0.05], undefined, 1);
    p.add(new THREE.ConeGeometry(0.42, 1.15, 6), FUR, [s * 0.82, 8.3, 0.45], [1, 1, 0.6], [0, 0, -s * 0.16], 0.03);
    p.add(new THREE.ConeGeometry(0.25, 0.8, 5), RUST, [s * 0.82, 8.22, 0.66], [1, 1, 0.4], [0, 0, -s * 0.16]);
    for (const dy of [0, 0.14]) p.limb(CLAW, [s * 0.4, 6.15 + dy, 1.95], [s * 1.15, 6.05 + dy * 2.4, 2], 0.015, 0.01, 3);
    // Patas de atrás
    p.lump(FUR2, [s * 1.3, 1.3, 0.2], [0.72, 1.25, 1.15]);
    p.lump(FUR, [s * 1.3, 0.26, 1.15], [0.48, 0.28, 0.85]);
    for (const k of [-1, 0, 1]) p.limb(PALE, [s * 1.3 + k * 0.26, 0.25, 1.85], [s * 1.3 + k * 0.3, 0.06, 2.25], 0.09, 0.02, 5);
  }
  // Brazo apoyado en el piso
  p.lump(FUR2, [1.15, 4.3, 0.6], [0.7, 0.85, 0.7]);
  p.limb(FUR2, [1.2, 4.3, 0.75], [1.05, 0.6, 1.75], 0.62, 0.4, 9);
  p.lump(RUST, [1.05, 0.35, 1.9], [0.52, 0.34, 0.5]);
  for (const k of [-1.5, -0.5, 0.5, 1.5]) {
    p.limb(RUST, [1.05 + k * 0.2, 0.32, 2.15], [1.05 + k * 0.3, 0.16, 2.6], 0.15, 0.11, 6);
    p.limb(PALE, [1.05 + k * 0.3, 0.17, 2.55], [1.05 + k * 0.33, 0.03, 2.92], 0.08, 0.015, 5);
  }
  // Brazo que saluda
  p.lump(FUR2, [-1.2, 4.5, 0.45], [0.72, 0.8, 0.7]);
  p.limb(FUR, [-1.2, 4.5, 0.5], [-2.55, 4.45, 0.95], 0.6, 0.48, 9);
  p.lump(FUR, [-2.55, 4.5, 0.95], [0.5, 0.5, 0.5]);
  p.limb(FUR, [-2.6, 4.5, 0.95], [-3, 6, 1.15], 0.46, 0.34, 9);
  p.lump(PAW, [-3.05, 6.4, 1.2], [0.55, 0.58, 0.28]);
  p.lump(RUST, [-3.05, 6.28, 1.42], [0.28, 0.24, 0.14], undefined, 1);
  for (const [dx, h] of [[-0.62, 0.55], [-0.28, 1.05], [0.18, 1.12], [0.62, 0.5]]) {
    const tip: V3 = [-3.05 + dx * 1.45, 6.6 + h, 1.25];
    p.limb(PAW, [-3.05 + dx * 0.7, 6.55, 1.22], tip, 0.17, 0.15, 6);
    p.lump(PAW, tip, [0.19, 0.19, 0.19], undefined, 1);
    p.limb(CLAW, tip, [tip[0] + dx * 0.15, tip[1] + 0.42, 1.27], 0.09, 0.015, 5);
  }
  // Andamio de caña y tablas
  const stick = (a: V3, b: V3) => p.limb(WOOD, a, b, 0.055, 0.055, 4);
  stick([-1.95, 0, 1.7], [-1.95, 4.3, 0.9]);
  stick([-3, 0, 1.6], [-1.95, 2.4, 1.3]);
  stick([-1.2, 0, 2.6], [-1.95, 2, 1.4]);
  stick([-3, 0.06, 1.6], [-1.2, 0.06, 2.6]);
  stick([1.95, 0, 1.4], [1.9, 3.2, 0.7]);
  stick([2.9, 0, 1.5], [1.95, 1.9, 1.1]);
  stick([-1.35, 1.9, 2.3], [0.55, 1.9, 2.3]);
  for (const sx of [-1.25, 0.45]) stick([sx, 0, 2.35], [sx, 1.95, 2.25]);
  stick([-1.25, 0.5, 2.35], [0.45, 1.8, 2.3]);

  const statue = p.mesh();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.1), new THREE.MeshLambertMaterial({ map: signTexture(), emissive: '#3a2c1c', side: THREE.DoubleSide }));
  sign.position.set(-0.45, 0.68, 2.46);
  statue.add(sign);
  statue.position.set(x, 0.06, z);
  statue.rotation.y = rotY;
  statue.updateMatrixWorld(true);
  statue.matrixAutoUpdate = sign.matrixAutoUpdate = false;
  group.add(statue);

  // Choques: cuerpo, cabeza y brazo en alto. Las balas pasan junto al cuello, no a través de él
  const c = Math.round(Math.cos(rotY));
  const s = Math.round(Math.sin(rotY));
  for (const [cx, cz, w, d, y0, y1] of [[0, 0.1, 3.7, 4.6, 0, 3.6], [0, 0, 2.9, 2.6, 3.6, 5.6], [0, 0.7, 2.7, 2.7, 5.6, 8], [-2.5, 1, 1.5, 1, 4, 7.6], [1.6, -1.6, 2, 1.8, 3.6, 7.8]]) {
    const wx = x + cx * c + cz * s;
    const wz = z - cx * s + cz * c;
    const hw = (c ? w : d) / 2;
    const hd = (c ? d : w) / 2;
    colliders.push({ minX: wx - hw, maxX: wx + hw, minY: y0, maxY: y1, minZ: wz - hd, maxZ: wz + hd, tag: 'monigote' });
  }
}

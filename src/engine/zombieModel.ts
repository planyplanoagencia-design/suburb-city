import * as THREE from 'three';

type Row = readonly [x: number, y: number, z: number, w: number, h: number, d: number, color: string, rz?: number, rx?: number, ry?: number];

const SKIN = '#5f8c33';
const DARK = '#3c5a1e';
const BONE = '#c9b88c';
const OLD = '#8f7d55';
const SHIRT = '#17a0a0';
const SHIRT2 = '#0f7477';
const PANTS = '#4e3aa8';
const PANTS2 = '#36277a';
const CAP = '#41443f';
const CAP2 = '#2b2d2a';
const VOID = '#0d0a07';
const SLIME = '#7fc02e';
const EYE = 'eye';

const mirror = (rows: Row[]): Row[] => rows.flatMap((r) => [r, [-r[0], r[1], r[2], r[3], r[4], r[5], r[6], -(r[7] ?? 0), r[8], -(r[9] ?? 0)] as Row]);

// Origen: la nuca. Mira hacia +Z
const HEAD: Row[] = [
  [0, 0.34, -0.02, 0.5, 0.32, 0.46, SKIN],
  [0, 0.12, -0.04, 0.4, 0.16, 0.36, DARK],
  [0, 0.4, 0.22, 0.46, 0.07, 0.07, SKIN, 0.03, 0.2],
  [0, 0.17, 0.195, 0.3, 0.17, 0.02, VOID],
  [0, 0.03, 0.15, 0.32, 0.08, 0.14, SKIN, 0.05],
  [0.02, 0.275, 0.215, 0.06, 0.09, 0.02, VOID, 0.1],
  ...mirror([
    [0.12, 0.34, 0.212, 0.15, 0.12, 0.02, VOID, 0.12],
    [0.12, 0.34, 0.224, 0.075, 0.05, 0.02, EYE, 0.1],
    [0.13, 0.41, 0.24, 0.17, 0.05, 0.05, DARK, 0.28],
    [0.19, 0.24, 0.19, 0.1, 0.07, 0.08, SKIN, -0.15],
    [0.2, 0.13, 0.13, 0.035, 0.2, 0.1, SKIN, 0.08],
    [0.215, 0.14, 0.05, 0.02, 0.14, 0.06, VOID],
    [0.03, 0.225, 0.21, 0.045, 0.07, 0.03, BONE],
    [0.09, 0.23, 0.205, 0.04, 0.055, 0.03, BONE, 0.08],
    [0.06, 0.095, 0.21, 0.045, 0.075, 0.03, BONE, -0.06],
    [0.12, 0.1, 0.2, 0.035, 0.05, 0.03, OLD],
    [0.16, -0.03, 0.17, 0.02, 0.09, 0.02, SLIME],
  ]),
  [0.06, -0.05, 0.21, 0.018, 0.14, 0.018, SLIME],
  // Gorra al revés, con el broche al frente
  [0, 0.53, -0.02, 0.54, 0.14, 0.5, CAP],
  [0, 0.62, -0.02, 0.42, 0.08, 0.4, CAP2],
  [0, 0.675, -0.02, 0.06, 0.04, 0.06, CAP2],
  [0, 0.505, 0.235, 0.2, 0.08, 0.02, DARK],
  [0, 0.47, 0.24, 0.3, 0.035, 0.03, CAP2],
  [0.03, 0.47, -0.36, 0.44, 0.035, 0.26, CAP2, 0.04, -0.12],
];

// Origen: la cadera
const TORSO: Row[] = [
  [0, 0.05, 0, 0.42, 0.15, 0.24, PANTS],
  [0, 0.25, -0.03, 0.07, 0.34, 0.07, BONE],
  ...[0.18, 0.26, 0.34].map((y): Row => [0, y, -0.03, 0.12, 0.03, 0.1, OLD]),
  [0, 0.42, -0.02, 0.26, 0.2, 0.12, VOID],
  [0, 0.62, -0.02, 0.5, 0.2, 0.26, SHIRT],
  [0, 0.5, -0.12, 0.48, 0.24, 0.05, SHIRT2],
  [0.1, 0.33, -0.12, 0.2, 0.12, 0.04, SHIRT2],
  [0, 0.75, 0.02, 0.15, 0.1, 0.15, DARK],
  [0, 0.69, 0.115, 0.16, 0.09, 0.02, DARK],
  // Tela rota: tiras de distinto largo
  [-0.21, 0.42, 0.1, 0.1, 0.26, 0.05, SHIRT, 0.04],
  [-0.12, 0.48, 0.11, 0.09, 0.15, 0.04, SHIRT2],
  [-0.03, 0.51, 0.11, 0.09, 0.08, 0.04, SHIRT],
  [0.06, 0.45, 0.11, 0.09, 0.22, 0.04, SHIRT],
  [0.14, 0.5, 0.11, 0.08, 0.11, 0.04, SHIRT2],
  [0.21, 0.44, 0.1, 0.09, 0.22, 0.05, SHIRT, -0.05],
  ...mirror([
    [0.13, 0.4, 0.07, 0.15, 0.03, 0.04, BONE, 0.2],
    [0.13, 0.34, 0.07, 0.14, 0.03, 0.04, BONE, 0.25],
    [0.12, 0.28, 0.06, 0.12, 0.028, 0.04, BONE, 0.32],
    [0.2, 0.36, 0, 0.03, 0.03, 0.14, OLD],
    [0.15, 0.14, 0.04, 0.12, 0.09, 0.13, BONE, 0.45],
    [0.18, 0.1, 0.12, 0.05, 0.06, 0.03, PANTS2],
  ]),
];

// Origen: el hombro. Cuelga hacia -Y
const ARM: Row[] = [
  [0, -0.04, 0, 0.2, 0.2, 0.22, SHIRT, 0.12],
  [0.03, -0.17, 0.03, 0.08, 0.12, 0.1, SHIRT2, 0.1],
  [-0.05, -0.15, -0.04, 0.07, 0.08, 0.1, SHIRT],
  [0, -0.22, 0, 0.09, 0.2, 0.09, SKIN],
  [0, -0.35, 0, 0.1, 0.08, 0.1, BONE],
  [0.03, -0.48, 0.02, 0.035, 0.24, 0.04, BONE, 0.05],
  [-0.03, -0.48, -0.01, 0.035, 0.24, 0.04, OLD, -0.05],
  [0, -0.65, 0.01, 0.15, 0.14, 0.1, SKIN],
  ...[-0.06, -0.02, 0.02, 0.06].flatMap((x): Row[] => [
    [x, -0.77, 0.03, 0.03, 0.12, 0.035, SKIN, x, -0.35],
    [x * 1.1, -0.87, 0.09, 0.022, 0.12, 0.025, BONE, x, -0.8],
  ]),
  [0.09, -0.68, 0.06, 0.03, 0.12, 0.035, SKIN, 0.5, -0.6],
];

// Origen: la cadera de ese lado
const LEG: Row[] = [
  [0, -0.14, 0, 0.19, 0.3, 0.21, PANTS],
  [0.05, -0.32, 0.03, 0.08, 0.1, 0.16, PANTS2, 0.08],
  [-0.05, -0.3, -0.03, 0.08, 0.08, 0.14, PANTS],
  [0, -0.38, 0.01, 0.1, 0.14, 0.11, BONE],
  [0, -0.4, 0.07, 0.08, 0.07, 0.05, OLD],
  [0.06, -0.52, -0.02, 0.07, 0.22, 0.17, PANTS2, 0.05],
  [-0.06, -0.55, 0, 0.06, 0.16, 0.17, PANTS, -0.05],
  [0, -0.56, 0, 0.06, 0.26, 0.07, BONE],
  [0, -0.71, 0, 0.12, 0.1, 0.13, SKIN],
  [0, -0.8, 0.06, 0.17, 0.08, 0.28, DARK],
  ...[-0.055, 0, 0.055].map((x): Row => [x, -0.81, 0.21, 0.04, 0.05, 0.05, SKIN]),
];

function build(rows: Row[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  const c = new THREE.Color();
  for (const [x, y, z, w, h, d, color, rz = 0, rx = 0, ry = 0] of rows) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.applyMatrix4(m.makeRotationFromEuler(e.set(rx, ry, rz)).setPosition(x, y, z));
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    // Los ojos pasan de 1 para que brillen aunque estén en sombra
    if (color === EYE) c.setRGB(9, 7.5, 5);
    else c.set(color);
    for (let i = 0; i < 36; i++) {
      const s = color === EYE ? 1 : 0.84 + 0.16 * Math.sin(i * 1.7 + x * 40 + y * 23);
      col.push(c.r * s, c.g * s, c.b * s);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export const zombieParts = (): THREE.BufferGeometry[] => [HEAD, TORSO, ARM, LEG].map(build);

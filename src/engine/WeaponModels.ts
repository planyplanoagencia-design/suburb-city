import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponId } from '../types/game';

interface WeaponSpec {
  muzzleY: number;
  muzzleZ: number;
  recoilZ: number;
  recoilPitch: number;
  recoilSpeed: number;
  cycleDelay: number;
  cycleDur: number;
  cycleKind: 'none' | 'lever' | 'bolt' | 'slash';
}

interface WeaponAsset {
  geometry: THREE.BufferGeometry;
  spec: WeaponSpec;
}

const spec = (
  muzzleY: number, muzzleZ: number, recoilZ: number, recoilPitch: number, recoilSpeed: number,
  cycleKind: WeaponSpec['cycleKind'] = 'none', cycleDelay = 0, cycleDur = 0,
): WeaponSpec => ({ muzzleY, muzzleZ, recoilZ, recoilPitch, recoilSpeed, cycleKind, cycleDelay, cycleDur });

const SPECS: Record<WeaponId, WeaponSpec> = {
  m4_suburbio: spec(0.085, 0.6, 0.048, 0.08, 32),
  ak_chambers: spec(0.085, 0.64, 0.068, 0.12, 28),
  mp40_barrio: spec(0.086, 0.44, 0.034, 0.055, 36),
  m1887_20: spec(0.112, 0.59, 0.092, 0.17, 24, 'lever', 0.11, 0.34),
  awm_estero: spec(0.098, 0.87, 0.1, 0.18, 22, 'bolt', 0.14, 0.46),
  rompelatas: spec(0.13, 0.86, 0.12, 0.2, 18),
  aguacero: spec(0.1, 0.79, 0.05, 0.06, 34),
  centella: spec(0.102, 0.31, 0.07, 0.3, 20),
  manglar: spec(0.092, 0.8, 0.075, 0.12, 24),
  cuchillo: spec(0.01, 0.44, 0, 0, 30, 'slash', 0, 0.3),
};

const assetCache = new Map<WeaponId, WeaponAsset>();
let sharedMaterial: THREE.MeshLambertMaterial | null = null;

function getSharedMaterial(): THREE.MeshLambertMaterial {
  if (!sharedMaterial) {
    // "glow" dice de qué está hecha cada pieza: 1 brilla sola, 0 mate, -1 metal que refleja cielo y suelo. Un solo dibujo por arma
    sharedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    sharedMaterial.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vColor * max(vGlow, 0.) * 1.1;
if (vGlow < 0.) {
  vec3 up = viewMatrix[1].xyz;
  vec3 r = reflect(-normalize(vViewPosition), normal);
  float sky = dot(r, up);
  totalEmissiveRadiance += (vColor * .8 + .1) * (smoothstep(-.05, .5, sky) * .32 + pow(max(dot(r, normalize(up + vec3(.35, 0., .45))), 0.), 22.) * .9);
}`);
    };
  }
  return sharedMaterial;
}

/** Se suma a un color: GLOW brilla con luz propia; METAL refleja el cielo, como acero (ver getSharedMaterial) */
const GLOW = 0x1000000;
const METAL = 0x2000000;

// Acabados reales: acero pavonado, polímero, madera barnizada, latón
const GUN = METAL + 0x4b535d;
const STEEL = METAL + 0x9aa3ad;
const BRASS = METAL + 0xc79a45;
const POLY = 0x3c4148;
const TAN = 0xa38c67;
const OLIVE = 0x68704f;
const WOOD = 0x92643d;
const LENS = METAL + 0x2f6fa8;

let parts: THREE.BufferGeometry[] = [];
const tint = new THREE.Color();

function push(geo: THREE.BufferGeometry, hex: number, edge?: number[]): void {
  const count = geo.attributes.position.count;
  const col = new Float32Array(count * 3);
  tint.setHex(hex & 0xffffff);
  for (let i = 0; i < count; i++) {
    const k = edge?.[i] ?? 1;
    col.set([tint.r * k, tint.g * k, tint.b * k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(hex >= METAL ? -1 : hex >= GLOW ? 1 : 0), 1));
  parts.push(geo);
}

/**
 * Pieza recortada de perfil: `line` son puntos z,y en milímetros de un contorno convexo, `half` la mitad de su grosor.
 * Las aristas van biseladas y algo más claras, como el metal gastado por el uso.
 */
function cut(hex: number, half: number, line: number[], x = 0, bevel = 5): void {
  const n = line.length / 2;
  let cz = 0;
  let cy = 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const k = ((i + 1) % n) * 2;
    cz += line[i * 2] / n;
    cy += line[i * 2 + 1] / n;
    area += line[i * 2] * line[k + 1] - line[k] * line[i * 2 + 1];
  }
  const pos: number[] = [];
  const edge: number[] = [];
  // side: a qué cara; inner: en el borde de adentro del bisel
  const at = (i: number, side: number, inner: boolean): number[] => {
    const j = (i % n) * 2;
    let z = line[j];
    let y = line[j + 1];
    if (inner) {
      const k = Math.min(0.5, bevel / Math.hypot(cz - z, cy - y));
      z += (cz - z) * k;
      y += (cy - y) * k;
    }
    return [x + side * (inner ? half : half - Math.min(bevel, half * 0.6)), y, z];
  };
  const tri = (a: number[], b: number[], c: number[], flip: boolean, k: number): void => {
    for (const v of flip ? [a, c, b] : [a, b, c]) pos.push(v[0] / 1000, v[1] / 1000, v[2] / 1000);
    edge.push(k, k, k);
  };
  for (const side of [1, -1]) {
    const flip = area > 0 === side > 0;
    for (let i = 0; i < n; i++) {
      if (i > 0 && i < n - 1) tri(at(0, side, true), at(i, side, true), at(i + 1, side, true), flip, 1);
      tri(at(i, side, true), at(i, side, false), at(i + 1, side, false), flip, 1.7);
      tri(at(i, side, true), at(i + 1, side, false), at(i + 1, side, true), flip, 1.7);
    }
  }
  for (let i = 0; i < n; i++) {
    const flip = area > 0;
    tri(at(i, 1, false), at(i, -1, false), at(i + 1, -1, false), flip, 1);
    tri(at(i, 1, false), at(i + 1, -1, false), at(i + 1, 1, false), flip, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  push(geo, hex, edge);
}

/** Bloque recto de z0 a z1 y de y0 a y1 */
const bar = (hex: number, half: number, z0: number, z1: number, y0: number, y1: number, x = 0): void =>
  cut(hex, half, [z0, y0, z1, y0, z1, y1, z0, y1], x, 3);

/** Tubo a lo largo del arma, de z0 a z1; r1 es el radio de adelante */
function tube(hex: number, r0: number, z0: number, z1: number, y: number, r1 = r0, x = 0, seg = 12): void {
  const g = new THREE.CylinderGeometry(r1 / 1000, r0 / 1000, (z1 - z0) / 1000, seg).toNonIndexed();
  g.deleteAttribute('uv');
  g.rotateX(Math.PI / 2).translate(x / 1000, y / 1000, (z0 + z1) / 2000);
  push(g, hex);
}
/** Cilindro de pie, de y0 a y1 */
function post(hex: number, r0: number, y0: number, y1: number, x: number, z: number, r1 = r0, seg = 10): void {
  tube(hex, r0, y0, y1, 0, r1, 0, seg);
  parts[parts.length - 1].rotateX(-Math.PI / 2).translate(x / 1000, 0, z / 1000);
}

/** Guardamonte con su gatillo */
function trigger(z: number, y: number): void {
  bar(GUN, 7, z, z + 66, y - 32, y - 26);
  bar(GUN, 7, z + 61, z + 67, y - 32, y);
  cut(STEEL, 4, [z + 26, y, z + 36, y, z + 32, y - 22, z + 25, y - 20], 0, 1);
}
/** Riel con muescas */
function rail(z0: number, z1: number, y: number): void {
  bar(POLY, 11, z0, z1, y, y + 6);
  for (let z = z0 + 8; z < z1 - 8; z += 24) bar(GUN, 12, z, z + 12, y + 5, y + 12);
}
/** Mira telescópica: tubo, campanas, torretas y lentes */
function scope(z0: number, z1: number, y: number, r: number): void {
  tube(GUN, r * 0.62, z0, z1, y);
  tube(GUN, r * 0.62, z1 - 75, z1 - 35, y, r);
  tube(GUN, r, z1 - 36, z1 + 26, y);
  tube(LENS, r * 0.86, z1 + 22, z1 + 28, y);
  tube(GUN, r * 0.86, z0 - 30, z0 + 26, y, r * 0.8);
  tube(LENS, r * 0.7, z0 - 32, z0 - 28, y);
  const m = (z0 + z1) / 2 - 12;
  post(GUN, 13, y, y + r + 10, 0, m);
  tube(STEEL, 11, m - 11, m + 11, y, 11, r * 0.8);
  for (const z of [z0 + 45, z1 - 95]) bar(POLY, 15, z, z + 24, y - r - 14, y - 8);
}
/** Cañón con su boca */
function barrel(z0: number, z1: number, y: number, r: number, tip: number): void {
  tube(GUN, r, z0, z1 - 10, y);
  tube(GUN, tip, z1 - 62, z1, y);
  for (const z of [z1 - 50, z1 - 30]) bar(POLY, tip + 1, z, z + 9, y - 6, y + 6);
  tube(POLY, tip * 0.6, z1, z1 + 1, y);
}

function rocketParts(y: number, z: number): void {
  tube(OLIVE, 46, z - 110, z + 60, y);
  tube(BRASS, 58, z + 58, z + 100, y);
  tube(OLIVE, 58, z + 100, z + 215, y, 10);
  tube(0xe0b52c, 59, z + 72, z + 84, y);
  bar(GUN, 90, z - 110, z - 50, y - 4, y + 4);
  bar(GUN, 4, z - 110, z - 50, y - 90, y + 90);
}

/** Junta lo armado en una sola pieza: un dibujo por objeto */
function finish(): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  parts = [];
  merged.computeBoundingSphere();
  return merged;
}

/** El cohete suelto, para verlo volar */
export function createRocket(): THREE.Mesh {
  rocketParts(0, 0);
  tube(GLOW + 0xffb02e, 15, -270, -110, 0, 45);
  const mesh = new THREE.Mesh(finish(), getSharedMaterial());
  mesh.scale.setScalar(1.7);
  mesh.frustumCulled = false;
  return mesh;
}

/** Cañón hacia +z, origen en la empuñadura */
const BUILD: Record<WeaponId, () => void> = {
  m4_suburbio() {
    cut(POLY, 21, [-26, 24, 24, 24, 6, -80, -46, -74]);
    trigger(22, 22);
    cut(GUN, 27, [-62, 34, -40, 20, 158, 20, 166, 76, -62, 76]);
    cut(GUN, 29, [-64, 74, 172, 74, 172, 114, 156, 126, -64, 126]);
    bar(STEEL, 31, 42, 104, 88, 106);
    tube(STEEL, 9, 14, 30, 92, 9, 28);
    cut(TAN, 34, [170, 54, 404, 60, 404, 116, 392, 124, 170, 124]);
    for (let i = 0; i < 4; i++) bar(POLY, 35, 188 + i * 54, 224 + i * 54, 82, 95);
    rail(-60, 400, 124);
    cut(POLY, 15, [286, 60, 318, 60, 314, -34, 290, -34]);
    barrel(400, 590, 85, 11, 18);
    cut(GUN, 7, [408, 90, 436, 90, 426, 158, 418, 158]);
    cut(POLY, 18, [92, 24, 148, 24, 157, -66, 101, -76]);
    cut(POLY, 18, [101, -74, 157, -64, 176, -138, 122, -156]);
    cut(GUN, 21, [120, -148, 178, -130, 178, -142, 120, -162]);
    tube(GUN, 17, -210, -60, 92);
    cut(TAN, 24, [-130, 108, -258, 114, -264, -22, -236, -24, -150, 66]);
    cut(POLY, 25, [-256, 116, -274, 116, -280, -26, -262, -26]);
    bar(POLY, 17, 14, 92, 134, 152);
    tube(GUN, 29, 4, 102, 178);
    tube(LENS, 23, 101, 104, 178);
    tube(LENS, 23, 1, 4, 178);
  },
  ak_chambers() {
    cut(WOOD, 20, [-26, 26, 22, 26, 2, -78, -44, -72]);
    trigger(20, 26);
    cut(GUN, 27, [-66, 30, 176, 26, 182, 96, -66, 96]);
    cut(GUN, 25, [-66, 94, 150, 94, 144, 124, 0, 130, -58, 122]);
    for (let i = 0; i < 5; i++) bar(GUN, 26.5, -20 + i * 32, -10 + i * 32, 98, 122);
    bar(STEEL, 28.5, 40, 118, 80, 92);
    tube(STEEL, 6, 100, 116, 90, 6, 34);
    cut(WOOD, 32, [180, 42, 300, 46, 396, 58, 396, 92, 180, 92]);
    cut(WOOD, 23, [186, 94, 384, 94, 380, 132, 190, 134]);
    tube(GUN, 13, 380, 470, 120);
    bar(GUN, 12, 150, 182, 124, 146);
    barrel(390, 630, 85, 12, 17);
    cut(GUN, 8, [524, 86, 558, 86, 548, 164, 534, 164]);
    cut(GUN, 21, [104, 28, 166, 28, 182, -46, 122, -62]);
    cut(GUN, 21, [122, -60, 182, -44, 214, -112, 160, -140]);
    cut(GUN, 21, [160, -138, 214, -110, 260, -164, 212, -204]);
    for (const z of [0, 15]) cut(STEEL, 22.5, [142 + z, 20, 147 + z, 20, 166 + z, -56, 161 + z, -57], 0, 1);
    cut(WOOD, 23, [-64, 92, -64, 40, -282, -30, -290, 66]);
    cut(STEEL, 24, [-282, -32, -290, 68, -298, 68, -291, -34]);
  },
  mp40_barrio() {
    cut(POLY, 19, [-24, 30, 24, 30, 8, -76, -38, -72]);
    trigger(20, 30);
    tube(GUN, 30, -80, 276, 86);
    cut(POLY, 25, [-60, 32, 250, 32, 250, 74, -60, 74]);
    for (let i = 0; i < 5; i++) bar(GUN, 26, 60 + i * 26, 72 + i * 26, 38, 66);
    bar(STEEL, 32, 60, 130, 82, 92);
    tube(STEEL, 7, 34, 48, 92, 7, 36);
    cut(GUN, 23, [196, 40, 250, 40, 248, -34, 200, -34]);
    cut(STEEL, 16, [204, -30, 244, -30, 252, -238, 212, -238]);
    bar(GUN, 19, 208, 256, -250, -236);
    barrel(270, 430, 86, 14, 20);
    cut(GUN, 7, [392, 100, 414, 100, 408, 140, 398, 140]);
    bar(GUN, 13, 20, 50, 112, 136);
    for (const x of [-25, 25]) tube(STEEL, 7, -262, -40, 48, 7, x);
    cut(STEEL, 31, [-262, 62, -276, 62, -282, -34, -268, -34]);
  },
  m1887_20() {
    cut(WOOD, 21, [-60, 78, 20, 66, 16, 14, -38, -20, -96, 4]);
    cut(WOOD, 23, [-84, 60, -60, 4, -270, -50, -286, 40]);
    cut(POLY, 24, [-270, -52, -288, 42, -300, 42, -284, -54]);
    cut(STEEL, 27, [-20, 46, 172, 46, 172, 128, 40, 134, -20, 104]);
    bar(BRASS, 28.5, 40, 118, 74, 104);
    for (const z of [0, 150]) tube(GUN, 7, z - 5, z + 5, 62, 7, 0);
    bar(STEEL, 8, 10, 140, -34, -24);
    bar(STEEL, 8, 132, 142, -34, 48);
    bar(STEEL, 8, 2, 12, -34, 30);
    cut(STEEL, 5, [48, 44, 60, 44, 54, 6, 46, 8], 0, 1);
    tube(GUN, 23, 170, 562, 112);
    tube(GUN, 18, 170, 540, 66);
    tube(BRASS, 20, 526, 544, 66);
    cut(WOOD, 32, [186, 44, 394, 48, 390, 96, 186, 98]);
    for (let i = 0; i < 6; i++) bar(0x6d4a2c, 33, 206 + i * 30, 214 + i * 30, 54, 88);
    tube(GUN, 27, 548, 580, 112);
    tube(POLY, 18, 580, 581, 112);
    post(BRASS, 5, 134, 150, 0, 552);
    for (let i = 0; i < 4; i++) tube(0xb3272b, 10, 40 + i * 27, 60 + i * 27, 100, 10, 33);
  },
  awm_estero() {
    cut(OLIVE, 22, [-30, 40, 24, 40, 6, -78, -48, -70]);
    trigger(24, 32);
    cut(OLIVE, 29, [-90, 34, 200, 30, 440, 56, 440, 88, -90, 92]);
    cut(OLIVE, 27, [-90, 92, -90, 40, -200, 12, -330, -28, -336, 96]);
    cut(POLY, 24, [-170, 96, -300, 98, -300, 126, -180, 124]);
    cut(POLY, 28, [-330, -30, -336, 100, -356, 100, -350, -32]);
    cut(GUN, 25, [-80, 88, 190, 88, 190, 118, -70, 118]);
    for (let i = 0; i < 4; i++) bar(POLY, 30, 232 + i * 48, 262 + i * 48, 62, 74);
    cut(POLY, 20, [92, 34, 176, 34, 172, -40, 98, -46]);
    tube(STEEL, 12, -110, -60, 104);
    tube(STEEL, 6, -48, -36, 96, 6, 44);
    post(STEEL, 13, 70, 96, 60, -44);
    tube(GUN, 19, 188, 560, 98, 15);
    barrel(550, 860, 98, 15, 27);
    rail(-60, 180, 116);
    scope(-20, 230, 182, 42);
    for (const x of [-26, 26]) {
      tube(GUN, 7, 250, 420, 44, 7, x);
      post(POLY, 9, 32, 56, x, 416);
    }
  },
  rompelatas() {
    cut(POLY, 20, [-24, 50, 24, 50, 10, -78, -38, -74]);
    trigger(22, 46);
    cut(POLY, 18, [280, 60, 318, 60, 312, -56, 286, -56]);
    bar(GUN, 24, -60, 330, 42, 70);
    tube(OLIVE, 68, -330, 520, 130);
    tube(WOOD, 73, -160, 40, 130);
    for (const z of [-330, 60, 250, 470]) tube(GUN, 73, z, z + 26, 130);
    tube(0xe0b52c, 70, 400, 424, 130);
    tube(GUN, 122, -520, -330, 130, 70);
    tube(POLY, 108, -522, -519, 130);
    bar(GUN, 9, 90, 200, 180, 236, -78);
    tube(GUN, 22, 90, 210, 238, 26, -78);
    tube(LENS, 21, 209, 212, 238, 21, -78);
    rocketParts(130, 600);
  },
  // Ametralladora: tambor grande, cañón con camisa ventilada y patas
  aguacero() {
    cut(POLY, 21, [-28, 26, 22, 26, 4, -80, -46, -74]);
    trigger(20, 24);
    cut(GUN, 34, [-84, 26, 214, 22, 220, 104, -84, 104]);
    cut(GUN, 31, [-70, 104, 200, 104, 188, 134, -56, 134]);
    bar(STEEL, 36, 60, 150, 72, 92);
    tube(STEEL, 8, 10, 28, 84, 8, 38);
    cut(OLIVE, 46, [76, 12, 200, 12, 210, -36, 192, -126, 84, -126, 66, -36], 0, 9);
    for (const z of [92, 128, 164]) bar(0x46502f, 47.5, z, z + 12, -112, 0);
    for (let i = 0; i < 6; i++) tube(BRASS, 6, 88 + i * 12, 118 + i * 12, 20 + i * 13, 4, 40 - i * 2, 8);
    cut(POLY, 33, [214, 34, 420, 44, 420, 74, 214, 78]);
    tube(GUN, 27, 214, 560, 100);
    for (let i = 0; i < 7; i++) bar(POLY, 28, 236 + i * 44, 258 + i * 44, 94, 106);
    barrel(550, 780, 100, 15, 25);
    cut(GUN, 7, [690, 108, 716, 108, 706, 166, 698, 166]);
    bar(GUN, 8, 130, 142, 130, 184);
    cut(POLY, 13, [120, 180, 240, 180, 236, 200, 124, 200]);
    for (const x of [-34, 34]) cut(GUN, 6, [520, 84, 536, 84, 610, -70, 592, -74], x, 2);
    cut(POLY, 27, [-84, 100, -84, 34, -300, -34, -312, 92]);
    cut(GUN, 28, [-300, -36, -312, 96, -326, 96, -314, -38]);
  },
  // Pistola pesada
  centella() {
    cut(WOOD, 21, [-44, 48, 22, 48, 4, -96, -60, -88]);
    cut(GUN, 17, [-50, 52, 28, 52, 10, -102, -68, -94]);
    trigger(22, 48);
    cut(STEEL, 22, [-56, 46, 262, 46, 262, 76, -56, 76]);
    cut(STEEL, 25, [-64, 74, 284, 74, 284, 116, 266, 132, -52, 132]);
    for (let i = 0; i < 6; i++) bar(GUN, 26, -48 + i * 13, -42 + i * 13, 80, 124);
    bar(GUN, 26.5, 72, 134, 96, 122);
    bar(GUN, 12, 150, 270, 130, 137);
    tube(GUN, 17, 280, 296, 102);
    tube(POLY, 11, 296, 297, 102);
    cut(GUN, 6, [258, 134, 280, 134, 276, 150, 266, 150], 0, 2);
    for (const x of [-10, 10]) bar(GUN, 5, -50, -34, 130, 148, x);
    cut(GUN, 8, [-62, 90, -76, 118, -84, 114, -72, 84], 0, 2);
  },
  // Rifle de tirador: culata de madera calada y cañón fino
  manglar() {
    cut(WOOD, 20, [-24, 32, 24, 32, 4, -80, -46, -76]);
    trigger(22, 28);
    cut(GUN, 26, [-80, 32, 196, 28, 200, 98, -80, 102]);
    cut(GUN, 24, [-80, 100, 180, 98, 172, 126, -60, 128]);
    bar(STEEL, 28, 40, 116, 82, 96);
    tube(STEEL, 7, 96, 112, 92, 7, 32);
    cut(WOOD, 22, [-80, 100, -80, 66, -320, 40, -326, 84]);
    cut(WOOD, 21, [-40, -76, -20, -52, -300, -10, -316, -46]);
    cut(WOOD, 22, [-280, 60, -272, -44, -322, -52, -328, 82]);
    cut(POLY, 23, [-318, -54, -326, 86, -344, 86, -336, -56]);
    cut(WOOD, 30, [198, 38, 420, 50, 424, 104, 400, 118, 198, 118]);
    for (let i = 0; i < 4; i++) bar(POLY, 31, 226 + i * 48, 256 + i * 48, 76, 90);
    cut(GUN, 19, [94, 30, 168, 30, 178, -56, 108, -70]);
    tube(GUN, 11, 420, 560, 118);
    barrel(415, 790, 92, 11, 17);
    cut(GUN, 7, [670, 96, 700, 96, 690, 152, 678, 152]);
    scope(-20, 190, 178, 32);
  },
  // Cuchillo de campaña
  cuchillo() {
    cut(POLY, 15, [-88, -16, 48, -13, 48, 19, -88, 14], 0, 7);
    for (let i = 0; i < 5; i++) bar(OLIVE, 16.5, -70 + i * 23, -60 + i * 23, -13, 14);
    bar(GUN, 13, -100, -86, -15, 14);
    cut(GUN, 14, [46, -30, 60, -30, 60, 36, 46, 36], 0, 3);
    cut(GUN, 5, [60, -6, 236, -2, 300, 14, 250, 28, 60, 28], 0, 2);
    cut(STEEL, 3.6, [60, -20, 220, -20, 268, -6, 316, 16, 236, 2, 60, -4], 0, 3);
    for (let i = 0; i < 5; i++) cut(GUN, 4, [72 + i * 15, 26, 84 + i * 15, 26, 78 + i * 15, 36], 0, 1);
    for (const g of parts) g.scale(1.45, 1.45, 1.45); // algo grande: debe reconocerse de lejos
  },
};

export type ItemKind = 'ammo' | 'medkit' | 'shield' | 'bag' | 'gloo' | 'helmet' | 'bombs';
const RANK = [0, 0x3b9fd8, 0x9357d6, 0xe8b62c];

/** Botín que no es arma: cada tipo con su silueta, para saber qué es sin leer */
const ITEMS: Record<ItemKind, (level: number) => void> = {
  // Lata militar abierta con balas grandes
  ammo() {
    cut(OLIVE, 130, [-230, -190, 230, -190, 230, 50, -230, 50], 0, 14);
    bar(0xe8b62c, 134, -232, 232, -110, -50);
    bar(OLIVE, 138, -240, 240, 40, 62);
    for (let i = 0; i < 5; i++) {
      const z = -160 + i * 80;
      post(BRASS, 32, 50, 190, 0, z);
      post(METAL + 0xb5652f, 30, 190, 280, 0, z, 5);
    }
  },
  // Maletín blanco con cruz verde
  medkit() {
    cut(0xf1f5f4, 130, [-240, -190, 240, -190, 240, 130, -240, 130], 0, 24);
    bar(0x1fa85a, 136, -45, 45, -130, 80);
    bar(0x1fa85a, 136, -105, 105, -70, 20);
    bar(0x1fa85a, 60, -238, 238, 124, 140);
    for (const z of [-80, 60]) bar(POLY, 20, z, z + 20, 130, 190);
    bar(POLY, 22, -80, 80, 180, 204);
  },
  // Chaleco: hombreras, placa del color del nivel y una raya por nivel
  shield(level) {
    cut(POLY, 95, [-240, -230, 240, -230, 250, 40, 170, 110, -170, 110, -250, 40], 0, 20);
    for (const z of [-165, 95]) bar(POLY, 80, z, z + 70, 100, 270);
    cut(RANK[level], 112, [-170, -60, 170, -60, 150, 90, -150, 90], 0, 14);
    for (let i = 0; i < 3; i++) bar(OLIVE, 125, -200 + i * 140, -80 + i * 140, -205, -90);
    for (let i = 0; i < level; i++) bar(0xffffff, 115, -90, 90, -36 + i * 38, -16 + i * 38);
  },
  helmet(level) {
    const dome = new THREE.SphereGeometry(0.25, 14, 7, 0, 7, 0, 1.65).toNonIndexed();
    dome.deleteAttribute('uv');
    push(dome.scale(0.92, 1, 1.12), OLIVE);
    post(RANK[level], 256, 0, 44, 0, 0, 252, 16);
    parts[parts.length - 1].scale(0.92, 1, 1.12);
    cut(OLIVE, 190, [190, -20, 350, -40, 350, -20, 220, 30]);
    for (const x of [-222, 222]) bar(POLY, 16, -90, 60, -130, 20, x);
    for (let i = 0; i < level; i++) bar(0xffffff, 40, 252, 284, 50 + i * 40, 70 + i * 40);
  },
  // Caja de madera con las tres bombas asomadas
  bombs() {
    for (const y of [-190, -100]) cut(WOOD, 150, [-270, y, 270, y, 270, y + 80, -270, y + 80], 0, 6);
    for (const z of [-250, 210]) bar(0x6d4a2c, 156, z, z + 40, -192, -16);
    const ball = new THREE.SphereGeometry(0.095, 10, 8).toNonIndexed();
    ball.deleteAttribute('uv');
    push(ball.scale(1, 1.2, 1).translate(0, 0.06, -0.17), 0x43602f);
    post(STEEL, 24, 160, 215, 0, -170);
    bar(STEEL, 10, -150, -120, 90, 215);
    for (const [z, hex] of [[0, 0xe9edf0], [170, 0x6f7a86]]) {
      post(hex, 66, -30, 180, 0, z);
      post(hex === 0x6f7a86 ? 0xe8b62c : 0x2f6fa8, 68, 60, 100, 0, z);
      post(STEEL, 26, 180, 225, 0, z);
    }
  },
  // Muro de zinc en miniatura
  gloo() {
    cut(METAL + 0xaab3b9, 20, [-290, -210, 290, -210, 290, 230, -290, 230]);
    for (let z = -290; z < 270; z += 90) bar(METAL + 0xd5dadd, 42, z, z + 40, -210, 230);
    for (const y of [-130, 110]) bar(WOOD, 16, -310, 310, y, y + 50, -50);
  },
  bag() {
    cut(0x7a5a38, 130, [-190, -210, 190, -210, 200, 120, 130, 230, -130, 230, -200, 120], 0, 34);
    cut(0x94714a, 175, [-130, -180, 130, -180, 130, 0, -130, 0], 0, 20);
    cut(0x5f4529, 142, [-204, 90, 204, 90, 134, 236, -134, 236], 0, 20);
    for (const z of [-120, 90]) bar(0xe8b62c, 146, z, z + 30, 20, 130);
    bar(POLY, 20, -50, 50, 226, 270);
  },
};

/** Botín listo para el suelo, con su aro de color: un solo dibujo. `level` importa en chalecos y cascos */
/** Silueta blanca del arma de perfil, para los botones: sale del mismo modelo 3D */
export function silhouette(id: WeaponId): string {
  BUILD[id]();
  const geo = finish();
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const c = document.createElement('canvas');
  c.width = 168;
  c.height = 48;
  const g = c.getContext('2d')!;
  const k = Math.min(164 / (max.z - min.z), 44 / (max.y - min.y));
  g.translate(84 - ((min.z + max.z) / 2) * k, 24 + ((min.y + max.y) / 2) * k);
  g.fillStyle = g.strokeStyle = '#fff';
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (i % 3 === 0) g.beginPath();
    g.lineTo(p.getZ(i) * k, -p.getY(i) * k);
    if (i % 3 === 2) {
      g.fill();
      g.stroke();
    }
  }
  geo.dispose();
  return c.toDataURL();
}

export function createLootModel(what: ItemKind | WeaponId, level: number, color: string): THREE.Mesh {
  if (what in ITEMS) {
    ITEMS[what as ItemKind](level);
    for (const g of parts) g.scale(1.25, 1.25, 1.25);
  } else {
    BUILD[what as WeaponId]();
    const k = what === 'centella' ? 1.9 : 1.3;
    for (const g of parts) g.scale(k, k, k).translate(0, 0.06, -0.18).rotateY(Math.PI / 2);
  }
  const ring = new THREE.RingGeometry(0.5, 0.58, 24).toNonIndexed();
  ring.deleteAttribute('uv');
  push(ring.rotateX(-Math.PI / 2).translate(0, -0.38, 0), GLOW + new THREE.Color(color).getHex());
  return new THREE.Mesh(finish(), getSharedMaterial());
}

function getWeaponAsset(id: WeaponId): WeaponAsset {
  let asset = assetCache.get(id);
  if (!asset) {
    asset = { geometry: (BUILD[id](), finish()), spec: SPECS[id] };
    assetCache.set(id, asset);
  }
  return asset;
}

/**
 * Controlador visual del arma equipada en la mano del personaje.
 * Ejes: cañón hacia +Z, arriba +Y, origen (0,0,0) en la empuñadura.
 * Cero allocaciones dentro de update().
 */
export class WeaponModel {
  public readonly root = new THREE.Group();
  public readonly muzzle = new THREE.Object3D();

  private readonly pivot = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private currentId: WeaponId = 'm4_suburbio';
  private spec: WeaponSpec = SPECS.m4_suburbio;

  // Estados de animación (escalares puros, cero allocaciones)
  private recoilAmt = 0;
  private reloadTime = 0;
  private reloadDur = 0;
  private swapTime = 0;
  private readonly swapDur = 0.25;
  private cycleTimer = 0;
  private cycleActive = false;

  constructor(initialId: WeaponId = 'm4_suburbio') {
    const asset = getWeaponAsset(initialId);
    this.currentId = initialId;
    this.spec = asset.spec;

    this.mesh = new THREE.Mesh(asset.geometry, getSharedMaterial());
    this.mesh.userData.sharedAsset = true;
    this.muzzle.position.set(0, asset.spec.muzzleY, asset.spec.muzzleZ);
    this.pivot.add(this.mesh, this.muzzle);
    this.root.add(this.pivot);
  }

  /** Dónde va la mano de apoyo; 0 en el cuchillo, que se lleva con una sola */
  public get gripZ(): number {
    return this.currentId === 'cuchillo' ? 0 : this.currentId === 'centella' ? 0.05 : this.currentId === 'mp40_barrio' ? 0.19 : 0.24;
  }

  public get reloading(): boolean {
    return this.reloadTime > 0;
  }

  public setWeapon(id: WeaponId): void {
    const asset = getWeaponAsset(id);
    this.currentId = id;
    this.spec = asset.spec;
    this.mesh.geometry = asset.geometry;
    this.muzzle.position.set(0, asset.spec.muzzleY, asset.spec.muzzleZ);
    this.recoilAmt = 0;
    this.reloadTime = 0;
    this.reloadDur = 0;
    this.cycleActive = false;
    this.cycleTimer = 0;
  }

  public onShot(): void {
    this.recoilAmt = 1;
    if (this.spec.cycleKind !== 'none') {
      this.cycleActive = true;
      this.cycleTimer = 0;
    }
  }

  public startReload(seconds: number): void {
    this.reloadDur = Math.max(0.2, seconds);
    this.reloadTime = this.reloadDur;
    this.cycleActive = false;
  }

  public startSwap(): void {
    this.swapTime = this.swapDur;
    this.reloadTime = 0;
    this.cycleActive = false;
  }

  public update(dt: number): void {
    let posY = 0;
    let posZ = 0;
    let rotX = 0;
    let rotY = 0;
    let rotZ = 0;

    // 1. Retroceso rápido (< 0.15 s en volver a reposo)
    if (this.recoilAmt > 0.001) {
      this.recoilAmt *= Math.exp(-this.spec.recoilSpeed * dt);
      if (this.recoilAmt < 0.002) this.recoilAmt = 0;
      posZ -= this.spec.recoilZ * this.recoilAmt;
      rotX -= this.spec.recoilPitch * this.recoilAmt;
    }

    // 2. Gesto propio tras cada tiro (palanca M1887 o cerrojo AWM)
    if (this.cycleActive) {
      this.cycleTimer += dt;
      const start = this.spec.cycleDelay;
      const dur = this.spec.cycleDur;
      if (this.cycleTimer >= start + dur) {
        this.cycleActive = false;
      } else if (this.cycleTimer > start && dur > 0) {
        const u = (this.cycleTimer - start) / dur;
        const pulse = Math.sin(u * Math.PI);
        if (this.spec.cycleKind === 'lever') {
          // Giro estilo escopeta de palanca
          rotX -= pulse * 0.55;
          rotZ += pulse * 0.28;
          posY += pulse * 0.04;
        } else if (this.spec.cycleKind === 'bolt') {
          // Inclinación y tirón de cerrojo de francotirador
          rotZ -= pulse * 0.34;
          rotY += pulse * 0.14;
          posZ -= Math.sin(u * Math.PI * 2) * 0.028;
        } else {
          // Tajo de derecha a izquierda, con el brazo adelante
          rotY = -1.5 * Math.cos(u * Math.PI) * Math.min(1, u * 6);
          rotZ = 0.9 * pulse;
          posZ += pulse * 0.16;
          posY += pulse * 0.16;
        }
      }
    }

    // 3. Animación de recarga (baja, gira y regresa)
    if (this.reloadTime > 0) {
      this.reloadTime = Math.max(0, this.reloadTime - dt);
      const t = 1 - this.reloadTime / this.reloadDur;
      const curve = Math.sin(t * Math.PI);
      posY -= curve * 0.18;
      posZ -= curve * 0.06;
      rotX += curve * 0.72;
      rotZ -= curve * 0.58;
      if (this.currentId === 'm1887_20') {
        rotZ -= Math.sin(t * Math.PI * 3) * 0.16 * curve;
      }
    }

    // 4. Cambio de arma (0.25 s desde abajo)
    if (this.swapTime > 0) {
      this.swapTime = Math.max(0, this.swapTime - dt);
      const s = this.swapTime / this.swapDur;
      const ease = s * s;
      posY -= ease * 0.26;
      rotX += ease * 0.85;
    }

    this.pivot.position.set(0, posY, posZ);
    this.pivot.rotation.set(rotX, rotY, rotZ);
  }

  public dispose(): void {
    // Las geometrías y el material son compartidos en caché entre todos los personajes.
    this.pivot.remove(this.mesh, this.muzzle);
    this.root.remove(this.pivot);
  }
}

/** Opcional: libera la caché global de geometrías y material al cerrar toda la escena. */
export function disposeWeaponModelCaches(): void {
  for (const a of assetCache.values()) a.geometry.dispose();
  assetCache.clear();
  if (sharedMaterial) {
    sharedMaterial.dispose();
    sharedMaterial = null;
  }
}

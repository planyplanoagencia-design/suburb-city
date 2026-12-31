import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterAppearance } from '../types/game';

/**
 * Trajes de militar y malandro. Todo sale de un solo dibujo de 512x512 por apariencia, y cada hueso
 * es una sola pieza: así un personaje completo cuesta 10 órdenes de dibujo, lleve lo que lleve.
 * El color propio (brazaletes, mochila y paracaídas) es lo que distingue a cada compañero.
 */
type Rect = [x: number, y: number, w: number, h: number];
const TORSO: Rect = [0, 0, 256, 256];
const FACE: Rect = [256, 0, 256, 128];
const LEG: Rect = [256, 128, 128, 128];
const THIGH: Rect = [256, 128, 128, 64];
const SHIN: Rect = [256, 192, 128, 64];
const UPPER: Rect = [384, 128, 128, 64];
const FORE: Rect = [384, 192, 128, 64];
const SKIN: Rect = [0, 256, 128, 128];
const CLOTH: Rect = [128, 256, 128, 128];
const GEAR: Rect = [256, 256, 128, 128];
const SHOE: Rect = [384, 256, 128, 128];
const HAIR: Rect = [0, 384, 128, 128];
const MASK: Rect = [128, 384, 128, 128];
const GOLD: Rect = [256, 384, 64, 64];
const CORD: Rect = [320, 384, 64, 64];
const GLASS: Rect = [256, 448, 64, 64];
const PAD: Rect = [320, 448, 64, 64];
const OWN: Rect = [384, 384, 128, 128];

/** Telas de cada traje: [base, mancha, mancha, mancha] */
const CAMO = [
  ['#66703f', '#3f4a2a', '#8c8a58', '#2b3020'],
  ['#b39b6d', '#8c7449', '#cdbb8f', '#6b5836'],
  ['#7d858b', '#585f66', '#a3aab0', '#3b4147'],
  ['#3d4a5c', '#2a3443', '#56657a', '#1b222d'],
];
const HOODIE = ['#262b40', '#25262a', '#5a606b', '#8a7a62'];

const MAX_ATLAS = 32;
const atlasCache = new Map<string, THREE.CanvasTexture>();

export function disposeAtlases(): void {
  for (const tex of atlasCache.values()) tex.dispose();
  atlasCache.clear();
}

export function avatarAtlas(a: CharacterAppearance): THREE.CanvasTexture {
  const hair = a.hairColor || '#18181b';
  const key = [a.outfit, a.tone, a.color, hair, a.face, a.skin, a.glasses].join('|');
  const cached = atlasCache.get(key);
  if (cached) {
    atlasCache.delete(key);
    atlasCache.set(key, cached);
    return cached;
  }
  const oldest = atlasCache.keys().next().value;
  if (atlasCache.size >= MAX_ATLAS && oldest !== undefined) {
    atlasCache.get(oldest)!.dispose();
    atlasCache.delete(oldest);
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  const army = a.outfit === 'militar';
  const camo = CAMO[a.tone] ?? CAMO[0];
  const cloth = HOODIE[a.tone] ?? HOODIE[0];
  const gear = army ? ['#474c36', '#6f6143', '#3f454b', '#252b35'][a.tone] ?? '#474c36' : '#202126';

  const on = (r: Rect, draw: () => void) => {
    c.save();
    c.beginPath();
    c.rect(...r);
    c.clip();
    c.translate(r[0], r[1]);
    draw();
    c.restore();
  };
  const box = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const line = (color: string, w: number, ...p: number[]) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.stroke();
  };
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
  };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Tela con textura: camuflaje de cuadritos, o felpa con desgaste */
  const fabric = (r: Rect, sx = 8, sy = 8) => {
    on(r, () => {
      box(army ? camo[0] : cloth, 0, 0, r[2], r[3]);
      const n = (r[2] * r[3]) / (sx * sy);
      for (let i = 0; i < n * (army ? 0.16 : 0.3); i++) {
        const x = Math.floor((rnd() * r[2]) / sx) * sx;
        const y = Math.floor((rnd() * r[3]) / sy) * sy;
        if (!army) box(rnd() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.09)', x, y, sx, sy);
        else {
          const color = camo[1 + (i % 3)];
          for (let k = 0; k < 5; k++) box(color, x + Math.floor(rnd() * 3) * sx, y + Math.floor(rnd() * 3) * sy, sx * (1 + (k & 1)), sy);
        }
      }
    });
  };
  const flag = (x: number, y: number, w: number, h: number) => {
    box('#1c1f18', x - 2, y - 2, w + 4, h + 4);
    box('#ffd100', x, y, w, h / 2);
    box('#0a4ea3', x, y + h / 2, w, h / 4);
    box('#d8202f', x, y + (h * 3) / 4, w, h / 4);
  };
  const shade = (r: Rect, k = 0.24) => {
    const g = c.createLinearGradient(0, r[1], 0, r[1] + r[3]);
    g.addColorStop(0, 'rgba(255,255,255,.09)');
    g.addColorStop(1, `rgba(0,0,0,${k})`);
    c.fillStyle = g;
    c.fillRect(...r);
  };
  const plain = (r: Rect, color: string, k?: number) => {
    on(r, () => box(color, 0, 0, r[2], r[3]));
    shade(r, k);
  };

  // Torso: el centro del dibujo es el pecho y los bordes, la espalda
  fabric(TORSO, 6, 12);
  on(TORSO, () => {
    if (army) {
      for (const [x, w] of [[74, 108], [-54, 108], [202, 108]]) {
        box(gear, x, 44, w, 144);
        for (let y = 100; y < 184; y += 20) {
          box('rgba(0,0,0,.3)', x, y, w, 9);
          for (let k = x + 8; k < x + w; k += 14) box('rgba(255,255,255,.1)', k, y, 2, 9);
        }
      }
      for (const x of [82, 156, 26, 212]) box(gear, x, 0, 18, 46);
      for (const y of [120, 150]) box('rgba(20,22,16,.8)', 0, y, 256, 9);
      flag(110, 56, 36, 34);
      box('#1d1e19', 0, 226, 256, 30);
      box('#8b8f86', 119, 230, 18, 22);
    } else {
      box('rgba(0,0,0,.28)', 0, 236, 256, 20);
      for (let x = 0; x < 256; x += 5) box('rgba(255,255,255,.06)', x, 236, 2, 20);
      c.fillStyle = 'rgba(0,0,0,.16)';
      c.beginPath();
      for (const [x, y] of [[104, 160], [152, 160], [170, 222], [86, 222]]) c.lineTo(x, y);
      c.fill();
      line('rgba(0,0,0,.45)', 2.5, 86, 222, 104, 160, 152, 160, 170, 222);
      for (const x of [118, 138]) {
        line('#d7dae0', 3, x, 14, x, 82);
        box('#8b8f98', x - 2.5, 80, 5, 10);
      }
      for (const x of [0, 256]) {
        line('#101114', 15, x + 80, 0, x + 176, 150);
        line('#101114', 15, x - 80, 150, x + 44, 0);
        line('rgba(255,255,255,.16)', 2, x + 74, 0, x + 170, 150);
      }
    }
  });
  shade(TORSO, 0.3);

  // Cara: cejas y ojos sencillos; de la nariz para abajo va cubierta
  const lens = { none: '', pink: 'rgba(249,140,200,.62)', dark: 'rgba(8,10,16,.9)', cyan: 'rgba(56,189,248,.6)' }[a.glasses] ?? '';
  on(FACE, () => {
    box(a.skin, 0, 0, 256, 128);
    const face = a.face ?? 'serio';
    // Sombras de cuencas, pómulos y puente de la nariz
    for (const s of [-1, 1]) {
      const x = 128 + s * 34;
      const g = c.createRadialGradient(x, 62, 6, x, 66, 40);
      g.addColorStop(0, 'rgba(60,25,15,.42)');
      g.addColorStop(1, 'rgba(60,25,15,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 256, 128);
      line('rgba(60,25,15,.25)', 5, 128 + s * 11, 58, 128 + s * 13, 104);
      if (face === 'guino' && s > 0) line('#1c1512', 5, x - 17, 67, x, 72, x + 17, 66);
      else {
        // Ojo almendrado: blanco, iris con brillo y párpado
        const h = face === 'estrella' ? 11 : 8;
        const eye = () => {
          c.beginPath();
          c.moveTo(x - 18, 69);
          c.quadraticCurveTo(x - s * 3, 66 - h * 1.7, x + 18, 67);
          c.quadraticCurveTo(x, 70 + h * 1.3, x - 18, 69);
        };
        c.save();
        eye();
        c.fillStyle = '#ece7e1';
        c.fill();
        c.clip();
        for (const [color, r] of [['#3a2114', 8.5], ['#0c0908', 4.5]] as Array<[string, number]>) {
          c.fillStyle = color;
          c.beginPath();
          c.arc(x, 67, r, 0, 7);
          c.fill();
        }
        box('#fff', x + 1, 62, 3, 3);
        c.restore();
        line('#1c1512', 4, x - 19, 69, x - 9, 66 - h * 0.62, x + 2, 65 - h * 0.8, x + 11, 66 - h * 0.5, x + 19, 67);
      }
      const drop = face === 'serio' ? 7 : face === 'guino' ? 3 : -2;
      line(hair, 7, x - s * 20, 47 + drop, x - s * 4, 43 + drop / 3, x + s * 21, 47 - drop / 3);
    }
    if (army) {
      // Gafas de protección: marco grueso y vidrio con reflejo
      c.fillStyle = lens || 'rgba(190,215,235,.2)';
      round(36, 10, 184, 106, 34);
      c.fill();
      c.strokeStyle = '#22251e';
      c.lineWidth = 13;
      c.stroke();
      line('rgba(255,255,255,.4)', 7, 64, 104, 92, 24);
      line('rgba(255,255,255,.22)', 3, 80, 104, 108, 24);
      for (const x of [0, 226]) box('#2d3027', x, 0, 30, 128);
    } else if (lens) {
      line('#111318', 6, 0, 58, 256, 58);
      for (const x of [62, 134]) {
        c.fillStyle = lens;
        round(x, 42, 60, 40, 11);
        c.fill();
        c.lineWidth = 5;
        c.stroke();
      }
    }
  });

  // Pantalón: arriba el muslo, abajo la canilla
  fabric(LEG);
  on(LEG, () => {
    for (const x of [32, 96]) {
      if (army) {
        box('rgba(0,0,0,.2)', x - 15, 26, 30, 32);
        box('rgba(0,0,0,.35)', x - 15, 26, 30, 7);
      } else for (const d of [-6, 1]) box('#e8eaee', x + d, 0, 4, 128);
    }
    box('rgba(0,0,0,.3)', 0, 118, 128, 10);
  });
  // Pliegues de la tela en rodillas, codos y cintura
  const folds = (r: Rect, n: number, y0: number, y1: number) => on(r, () => {
    for (let i = 0; i < n; i++) {
      const x = rnd() * r[2];
      const y = y0 + rnd() * (y1 - y0);
      const w = 12 + rnd() * 26;
      line('rgba(0,0,0,.2)', 2.5, x, y, x + w / 2, y + 4, x + w, y + 1);
      line('rgba(255,255,255,.08)', 1.5, x, y + 3, x + w / 2, y + 7, x + w, y + 4);
    }
  });
  folds(THIGH, 12, 40, 62);
  folds(SHIN, 14, 34, 60);
  shade(THIGH, 0.12);
  shade(SHIN, 0.26);

  // Mangas: arriba el brazo (con la bandera del militar), abajo el antebrazo con su puño
  fabric([384, 128, 128, 128]);
  if (army) on(UPPER, () => [32, 96].forEach((x) => flag(x - 11, 8, 22, 18)));
  on(FORE, () => box('rgba(0,0,0,.35)', 0, 48, 128, 16));
  folds(UPPER, 8, 36, 62);
  folds(FORE, 8, 2, 40);
  shade(UPPER, 0.1);
  shade(FORE);

  plain(SKIN, a.skin, 0.14);
  fabric(CLOTH, 10, 10);
  shade(CLOTH, 0.2);
  plain(GEAR, gear);
  on(GEAR, () => {
    line('rgba(0,0,0,.4)', 5, 10, 10, 118, 10, 118, 118, 10, 118, 10, 10);
    line('rgba(255,255,255,.2)', 3, 10, 48, 118, 48);
    box('rgba(0,0,0,.35)', 54, 40, 20, 20);
  });
  const shoe = army ? ['#3a3327', '#6d5a3c', '#26282b', '#15171b'][a.tone] ?? '#3a3327' : '#1b1c20';
  plain(SHOE, shoe, 0.1);
  on(SHOE, () => {
    for (let y = 14; y < 80; y += 15) line(army ? '#14130f' : '#f1f3f5', 5, 40, y, 88, y + 7);
    box(army ? '#14130f' : '#eceff2', 0, 92, 128, 36);
    if (!army) box('#20242c', 0, 104, 128, 4);
  });
  plain(HAIR, hair);
  on(HAIR, () => { for (let x = 0; x < 128; x += 11) box('rgba(255,255,255,.09)', x, 0, 3, 128); });
  plain(MASK, army ? '#33372b' : '#17181b');
  on(MASK, () => {
    if (army) for (let x = 0; x < 128; x += 8) box('rgba(0,0,0,.28)', x, 0, 3, 128);
    else {
      for (let y = 12; y < 128; y += 22) for (let x = (y % 4) * 4; x < 128; x += 16) box('#d9dce1', x, y, 5, 6);
      line('#d9dce1', 3, 0, 5, 128, 5);
    }
  });
  plain(GOLD, '#f2c230');
  plain(CORD, '#e2e8f0', 0.05);
  plain(GLASS, '#1c3f8f');
  plain(PAD, '#23262a');
  plain(OWN, a.color, 0.12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  atlasCache.set(key, tex);
  return tex;
}

/** Junta en una sola pieza todo lo que se mueve con el mismo hueso */
export class Part {
  private readonly list: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, r: Rect, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    geo.dispose();
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (r[0] + 2 + uv.getX(i) * (r[2] - 4)) / 512, 1 - (r[1] + 2 + (1 - uv.getY(i)) * (r[3] - 4)) / 512);
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    this.list.push(g.applyMatrix4(m));
    return this;
  }

  mesh(mat: THREE.Material): THREE.Mesh {
    const geo = mergeGeometries(this.list, false)!;
    for (const g of this.list) g.dispose();
    return new THREE.Mesh(geo, mat);
  }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tube = (a: number, b: number, h: number, n = 8, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
const ring = (r: number, t: number, n = 14, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 5, n, arc);
/** Trozo de esfera; `half` es cuánto abre hacia cada lado del frente (o de la espalda, con `back`) */
const shell = (r: number, half: number, top: number, bottom: number, n = 12, m = 5, back = false) =>
  new THREE.SphereGeometry(r, n, m, (back ? 1.5 : 0.5) * Math.PI - half, half * 2, top, bottom - top);
/** Perfil [radio, altura] girado, con el dibujo repartido por altura y el centro del dibujo al frente */
function spun(pts: Array<[number, number]>, n = 10): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n).rotateY(Math.PI);
  const { position: p, uv } = g.attributes;
  const y0 = pts[0][1];
  const y1 = pts[pts.length - 1][1];
  for (let i = 0; i < uv.count; i++) uv.setY(i, (p.getY(i) - y0) / (y1 - y0));
  return g;
}

export function torsoPart(a: CharacterAppearance): Part {
  const p = new Part();
  if (a.outfit === 'militar') {
    p.add(spun([[0.18, 0.72], [0.183, 0.82], [0.185, 0.9], [0.228, 0.92], [0.247, 1.1], [0.255, 1.27], [0.24, 1.345], [0.17, 1.395], [0.07, 1.44]], 14), TORSO, 0, 0, 0, 0, 0, 0, 1, 1, 0.68);
    for (const x of [-0.115, 0, 0.115]) p.add(box(0.1, 0.13, 0.06), GEAR, x, 1.0, 0.185);
    for (const s of [-1, 1]) p.add(tube(0.03, 0.03, 0.07, 6), PAD, s * 0.15, 1.2, 0.165).add(box(0.09, 0.12, 0.08), GEAR, s * 0.2, 0.8, 0.02);
    p.add(box(0.07, 0.13, 0.05), PAD, -0.15, 1.24, -0.19).add(tube(0.006, 0.009, 0.42, 4), PAD, -0.17, 1.5, -0.19);
  } else {
    p.add(spun([[0.175, 0.73], [0.195, 0.76], [0.212, 0.82], [0.215, 0.95], [0.24, 1.2], [0.238, 1.335], [0.17, 1.395], [0.08, 1.45]], 14), TORSO, 0, 0, 0, 0, 0, 0, 1, 1, 0.68);
    // Bolso cruzado y cadena
    p.add(box(0.25, 0.13, 0.08), GEAR, 0.07, 1.03, 0.19, 0, 0.12, -0.5).add(box(0.19, 0.015, 0.012), CORD, 0.085, 1.05, 0.236, 0, 0.12, -0.5);
    p.add(ring(0.15, 0.013, 18), GOLD, 0, 1.335, 0.055, 1.05, 0, 0, 1, 1.05, 1);
  }
  if (a.pack !== 'none') {
    const big = a.pack === 'tactical_bag';
    p.add(box(big ? 0.34 : 0.28, big ? 0.42 : 0.34, 0.15), GEAR, 0, 1.08, -0.245);
    p.add(box(big ? 0.35 : 0.29, 0.09, 0.155), OWN, 0, 1.17, -0.248);
    if (big) p.add(tube(0.055, 0.055, 0.36, 8), CLOTH, 0, 1.33, -0.25, 0, 0, Math.PI / 2);
  }
  return p;
}

export function headPart(a: CharacterAppearance): Part {
  const p = new Part();
  const army = a.outfit === 'militar';
  p.add(tube(0.07, 0.085, 0.14, 8, true), army ? MASK : SKIN, 0, -0.18, -0.01);
  p.add(new THREE.IcosahedronGeometry(0.168, 1), SKIN, 0, 0, 0, 0, 0, 0, 1, 1.1, 1);
  p.add(army ? shell(0.2, 1.12, 1.18, 1.88, 14, 3) : shell(0.176, 1.2, 0.85, 2.0), FACE, 0, 0, 0, 0, 0, 0, 1, 1.12, 1);
  p.add(shell(0.186, 1.9, 1.66, 2.75, 14, 4), MASK, 0, 0, 0, 0, 0, 0, 1, 1.12, 1);

  if (army) {
    // Casco con su franja, orejeras y visor nocturno levantado
    p.add(new THREE.SphereGeometry(0.212, 14, 6, 0, Math.PI * 2, 0, 1.2), CLOTH, 0, 0.012, -0.012, 0, 0, 0, 1, 1.1, 1.08);
    p.add(shell(0.211, 1.75, 1.18, 1.95, 12, 3, true), CLOTH, 0, 0.012, -0.012, 0, 0, 0, 1, 1.1, 1.08);
    p.add(tube(0.219, 0.223, 0.032, 14, true), OWN, 0, 0.09, -0.012, 0, 0, 0, 1, 1, 1.08);
    for (const s of [-1, 1]) {
      p.add(tube(0.058, 0.062, 0.05, 8), PAD, s * 0.205, -0.02, -0.01, 0, 0, Math.PI / 2);
      p.add(tube(0.026, 0.032, 0.09, 8), PAD, s * 0.038, 0.235, 0.215, 0.95);
      p.add(tube(0.022, 0.022, 0.008, 8), GLASS, s * 0.038, 0.263, 0.254, 0.95);
    }
    p.add(box(0.07, 0.08, 0.05), PAD, 0, 0.17, 0.2, -0.4);
  } else {
    // Pañoleta con su pico y capucha abierta al frente
    p.add(new THREE.ConeGeometry(0.15, 0.2, 8), MASK, 0, -0.2, 0.115, Math.PI - 0.5, 0, 0, 1, 1.15, 0.5);
    p.add(shell(0.222, 2.2, 0, 2.6, 16, 7, true), CLOTH, 0, 0.012, -0.03, 0, 0, 0, 1, 1.14, 1.05);
    p.add(ring(0.183, 0.034, 18), CLOTH, 0, 0.012, 0.085, -0.1, 0, 0, 1, 1.22, 1);
    p.add(shell(0.182, 1.2, 0.1, 0.98, 10, 3), HAIR, 0, 0.004, 0, 0, 0, 0, 1, 1.12, 1);
    if (a.hair === 'bangs' || a.hair === 'blonde') for (const x of [-0.075, -0.025, 0.025, 0.075]) p.add(new THREE.ConeGeometry(0.032, 0.085, 4), HAIR, x, 0.095, 0.15, Math.PI + 0.15, 0, x * 2);
    else if (a.hair === 'curly') for (const x of [-0.09, -0.045, 0, 0.045, 0.09]) p.add(new THREE.OctahedronGeometry(0.036, 1), HAIR, x, 0.125 - Math.abs(x) * 0.3, 0.15);
    else if (a.hair === 'cap') p.add(tube(0.15, 0.155, 0.022, 12), PAD, 0, 0.115, 0.15, 0.12, 0, 0, 0.95, 1, 0.8);
  }
  // El cabello largo siempre asoma, también con casco o capucha
  const lock = (x: number, z: number, len: number, r: number, tie: boolean) => {
    p.add(new THREE.CapsuleGeometry(r, len, 2, 6), HAIR, x, -0.17 - len / 2, z, z > 0 ? 0.06 : -0.12, 0, x * 0.35);
    if (tie) p.add(ring(r, 0.014, 7), OWN, x, -0.17, z, Math.PI / 2);
  };
  const z = army ? 0.02 : 0.13;
  if (a.hair === 'long_wavy') for (const s of [-1, 1]) lock(s * 0.145, z, 0.2, 0.05, false);
  else if (a.hair === 'pigtails') for (const s of [-1, 1]) lock(s * 0.16, z, 0.13, 0.04, true);
  else if (a.hair === 'ponytail') lock(army ? 0 : 0.14, army ? -0.2 : z, 0.24, 0.052, true);
  return p;
}

export function thighPart(a: CharacterAppearance, right: boolean): Part {
  const p = new Part().add(spun([[0.074, -0.37], [0.084, -0.3], [0.108, -0.08], [0.106, 0.03], [0.05, 0.07]]), THIGH);
  if (a.outfit === 'militar' && right) {
    p.add(tube(0.107, 0.104, 0.025, 10, true), PAD, 0, -0.12, 0).add(tube(0.1, 0.097, 0.025, 10, true), PAD, 0, -0.19, 0);
    p.add(box(0.05, 0.17, 0.09), GEAR, -0.12, -0.14, 0).add(box(0.035, 0.05, 0.05), PAD, -0.12, -0.05, -0.015);
  }
  return p;
}

export function shinPart(a: CharacterAppearance): Part {
  const army = a.outfit === 'militar';
  const p = new Part();
  p.add(spun(army ? [[0.07, -0.25], [0.078, -0.2], [0.09, -0.11], [0.08, 0], [0.045, 0.05]] : [[0.06, -0.29], [0.08, -0.25], [0.091, -0.12], [0.082, 0], [0.045, 0.05]]), SHIN);
  if (army) {
    p.add(new THREE.SphereGeometry(0.075, 8, 5), PAD, 0, -0.01, 0.05, 0, 0, 0, 0.9, 1.15, 0.7);
    p.add(tube(0.086, 0.089, 0.022, 10, true), PAD, 0, -0.045, 0);
    p.add(tube(0.078, 0.086, 0.13, 8, true), SHOE, 0, -0.27, 0.0);
  }
  // Zapato con la punta más baja que el empeine
  const shoe = new THREE.BoxGeometry(army ? 0.135 : 0.13, army ? 0.12 : 0.105, 0.28, 2, 1, 3);
  const v = shoe.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const toe = v.getZ(i) / 0.14;
    if (v.getY(i) > 0 && toe > 0) v.setY(i, v.getY(i) * (1 - 0.75 * toe));
    if (Math.abs(toe) > 0.9) v.setX(i, v.getX(i) * 0.72);
  }
  shoe.computeVertexNormals();
  return p.add(shoe, SHOE, 0, army ? -0.32 : -0.328, 0.045);
}

export function upperArmPart(a: CharacterAppearance): Part {
  // El brazalete va en los dos brazos: se ve de frente, de espaldas y de lado
  const k = a.outfit === 'militar' ? 1 : 1.06;
  return new Part()
    .add(spun([[0.052 * k, -0.29], [0.06 * k, -0.2], [0.076 * k, -0.06], [0.079 * k, 0], [0.068 * k, 0.04], [0.04 * k, 0.066], [0.001, 0.074]]), UPPER)
    .add(tube(0.074 * k, 0.07 * k, 0.05, 10, true), OWN, 0, -0.135, 0);
}

export function forearmPart(a: CharacterAppearance): Part {
  const army = a.outfit === 'militar';
  const hand = army ? PAD : SKIN;
  const p = new Part().add(spun(army ? [[0.036, -0.23], [0.045, -0.17], [0.058, -0.05], [0.052, 0.01], [0.025, 0.045]] : [[0.04, -0.23], [0.054, -0.2], [0.06, -0.06], [0.056, 0.01], [0.025, 0.045]]), FORE);
  if (army) p.add(new THREE.SphereGeometry(0.05, 7, 4), PAD, 0, 0, -0.024);
  else p.add(tube(0.044, 0.044, 0.035, 8), PAD, 0, -0.226, 0);
  // Mano que agarra: palma, dedos doblados y pulgar
  return p
    .add(box(0.04, 0.075, 0.07), hand, 0, -0.262, 0.002)
    .add(box(0.05, 0.05, 0.034), hand, 0, -0.293, 0.028, -0.5)
    .add(box(0.022, 0.055, 0.024), hand, 0.026, -0.265, 0.036, -0.5, 0, 0.3);
}

export function parachutePart(): Part {
  const p = new Part();
  // Campana de gajos con el color propio: en el aire ya se sabe quién es quién
  for (let i = 0; i < 5; i++) {
    const k = i - 2;
    p.add(box(0.56, 0.1, 1.25), i % 2 ? CORD : OWN, k * 0.53, 3.3 - k * k * 0.075, 0, 0, 0, -k * 0.15);
  }
  for (const s of [-1, 1]) for (const z of [-0.5, 0.5]) p.add(tube(0.012, 0.012, 1.95, 3, true), CORD, s * 0.55, 2.25, z / 2, z * 0.27, 0, -s * 0.42);
  return p;
}

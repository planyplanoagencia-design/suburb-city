import { buildMonigote } from './Monigote';
import * as THREE from 'three';
import { BoxCollider, PoiLabel, WalkableSurface, Zipline } from '../types/game';
import { esteroTexture, FACADE, seeded, SignDef } from './BarrioTextures';
import { ANGLE, BarrioKit, Facing, House } from './HouseBuilder';
import type { VehicleKind } from './VehicleSystem';

/*
 * LA CUADRA REAL: La 20, Chambers, La 19 y Jaime Puig Arosemena, Suburbio de Guayaquil.
 *
 * Trazado medido sobre la captura satelital del usuario y OpenStreetMap (© colaboradores de
 * OpenStreetMap, ODbL), a escala ~64 %. El origen es el centro de la cuadra; +X va al sureste
 * por Chambers y -Z al noreste, hacia el Estero Salado.
 *   Zona A: La 20 dobla y se vuelve Chambers   -> (-30, -36), con el Estero detrás
 *   La 19 (Samborondón) con Chambers           -> ( 30, -36)
 *   Zona B: La 19 con Jaime Puig Arosemena     -> ( 30,  36)
 *   La 20 con Jaime Puig Arosemena             -> (-30,  36)
 * El callejón Chambers sale en diagonal de la curva de la zona A, angosto y de tierra.
 *
 * Fachadas inspiradas en lo que se ve desde la calle. Nombres de negocios inventados.
 * Para jugar se añadieron: cuatro pasajes a los patios de la cuadra y dos hacia la orilla.
 */

export interface MinimapBase {
  roads: Array<{ x: number; z: number; w: number; d: number; rot?: number }>;
  /** Orilla del Estero: el agua queda hacia -Z */
  shore: Array<[number, number]>;
}

export interface MapBuildResult {
  group: THREE.Group;
  colliders: BoxCollider[];
  surfaces: WalkableSurface[];
  lootSpawns: Array<{ x: number; y: number; z: number }>;
  missionSpots: Array<{ x: number; z: number; label: string }>;
  botSpawns: Array<{ x: number; z: number }>;
  vehicleSpawns: Array<{ x: number; z: number; rotY: number; kind: VehicleKind }>;
  pois: PoiLabel[];
  buildingsForMinimap: Array<{ x: number; z: number; w: number; d: number; rot: number }>;
  minimapBase: MinimapBase;
  waterMesh: THREE.Mesh;
  /** El primero es el de regreso: sale de la torre de la zona A */
  ziplines: Zipline[];
}

const X20 = -30;
const X19 = 30;
const Z_CH = -36;
const Z_ARO = 36;
const HALF = 6.6; // del eje de la calle a la fachada
const ROAD = 8.4;
const FAR = 76; // hasta aquí llegan las casas; las calles se cierran en 68 y el callejón sigue hasta el fondo

/** Orilla del Estero: pasa detrás de las casas de la zona A y del callejón */
const SHORE: Array<[number, number]> = [
  [-137, 5], [-116, -12], [-94, -23], [-75, -30], [-59, -42], [-49, -48.5], [-37, -56], [-33.7, -61], [-24.7, -62],
  [-16.4, -62], [-12.5, -71], [-11.6, -83], [-7, -92], [-3.5, -104], [2, -118], [14, -115], [27, -107], [38, -100],
  [47, -88], [60, -79.5], [78, -78], [112, -60],
];

/** Eje del callejón: `t` metros hacia adentro desde la curva, unos 24° respecto a Chambers */
const TILT = Math.atan(0.44);
const AC = Math.cos(TILT);
const AS = Math.sin(TILT);
const ALLEY_HALF = 2.7;
/** Punto del callejón: t metros adentro y `off` hacia el sur del eje */
const inAlley = (t: number, off = 0): [number, number] => [-35.8 - t * AC + off * AS, -33.2 + t * AS + off * AC];

const SIGNS: SignDef[] = [
  { text: 'CALLE 20', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CALLE 19', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CHAMBERS', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'J. PUIG AROSEMENA', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CJON. CHAMBERS', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'TIENDA LA 20', bg: '#c8232c', fg: '#ffe96b' },
  { text: 'DESPENSA LA 19', bg: '#1746a2', fg: '#ffffff' },
  { text: 'BAZAR LA 19', bg: '#f2c230', fg: '#1d1d1d' },
  { text: 'TIENDA DEL CALLEJON', bg: '#23262b', fg: '#e6e04a' },
  { text: 'PELUQUERIA', bg: '#0f7f9c', fg: '#ffffff' },
  { text: 'CARAMELOS Y COLAS', bg: '#3f9a3a', fg: '#fff7c2' },
];

const PASTEL = ['#e9dcc0', '#dcb7c9', '#9fd0b4', '#e8c65f', '#e2946f', '#8fb9d8', '#cfcabd', '#5fb7ad', '#d98fa6', 'block', 'block', 'block'];
const ZINC = ['#f4f6f4', '#d5dad8', '#c1c8c9', '#b98d76', '#a87862', '#e4e2da', '#cdb8a8'];

type Row = Array<House | number>;

export function buildSuburbMap(): MapBuildResult {
  const group = new THREE.Group();
  const kit = new BarrioKit(SIGNS);
  const { batch: b, colliders, surfaces } = kit;
  const rnd = seeded(2019);
  const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)];
  const E = Math.PI / 2;

  // ===== 1. Suelo y Estero Salado =====
  kit.at(0, 0, 0);
  b.floor(kit.dirt, '#cdcec4', 0, 0, 0, 300, 300, 9);

  const water = new THREE.Shape();
  water.moveTo(SHORE[0][0], -SHORE[0][1]);
  for (const [x, z] of SHORE) water.lineTo(x, -z);
  water.lineTo(130, 150);
  water.lineTo(-130, 150);
  const waterMap = esteroTexture();
  waterMap.repeat.set(1 / 13, 1 / 13);
  const waterMesh = new THREE.Mesh(new THREE.ShapeGeometry(water), new THREE.MeshLambertMaterial({ map: waterMap }));
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = 0.05;
  group.add(waterMesh);

  const shoreAt = (x: number): number => {
    for (let i = 1; i < SHORE.length; i++) {
      const [x1, z1] = SHORE[i];
      const [x0, z0] = SHORE[i - 1];
      if (x <= x1) return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0);
    }
    return SHORE[SHORE.length - 1][1];
  };

  // El agua no se pisa
  for (let x = -96; x < 0; x += 3) {
    colliders.push({ minX: x, maxX: x + 3, minY: 0, maxY: 4, minZ: -150, maxZ: Math.min(shoreAt(x), shoreAt(x + 3)), tag: 'water' });
  }

  // Fango, piedras y vegetación de la orilla
  for (let i = 1; i < SHORE.length; i++) {
    const [x0, z0] = SHORE[i - 1];
    const [x1, z1] = SHORE[i];
    const len = Math.hypot(x1 - x0, z1 - z0);
    b.floor(kit.dirt, '#7d7565', (x0 + x1) / 2, 0.07, (z0 + z1) / 2, len + 1.5, 4.5, 5, -Math.atan2(z1 - z0, x1 - x0));
    for (let k = 0; k < len / 3; k++) {
      const t = rnd();
      b.geo(kit.plain, pick(['#8d897f', '#77736a', '#a09a8d']), ROCK, x0 + (x1 - x0) * t, 0.1, z0 + (z1 - z0) * t + rnd() * 1.6 - 0.8, { ry: rnd() * 6 });
    }
  }
  const mangrove = (x: number, z: number, s: number) => {
    for (const a of [0.4, 2.5, 4.6]) b.geo(kit.plain, '#5d4a35', ROOT, x + Math.cos(a) * 0.5 * s, 0.7 * s, z + Math.sin(a) * 0.5 * s, { rz: Math.cos(a) * 0.45, rx: -Math.sin(a) * 0.45 });
    b.geo(kit.leaves, pick(['#3f6b35', '#4c7a3c', '#35602f']), CROWN, x, 2.1 * s, z, { ry: rnd() * 6 });
    b.geo(kit.leaves, '#5a8a45', CROWN_S, x + 0.9 * s, 2.6 * s, z + 0.5, { ry: rnd() * 6 });
  };
  for (let x = -92; x < -14; x += 6.5) mangrove(x + rnd() * 3, shoreAt(x) - 0.9 - rnd() * 1.6, 0.8 + rnd() * 0.5);

  // Orilla de enfrente (La Chala): solo se ve de lejos
  b.floor(kit.dirt, '#8c8370', -52, 0.09, -96, 76, 40, 9, 0.12);
  for (const [x, z] of [[-92, -62], [-83, -66], [-74, -70], [-65, -74], [-56, -70], [-47.5, -69], [-39.5, -75], [-31, -80], [-23, -84]]) {
    const h = 3.1 * (1 + Math.floor(rnd() * 2.6));
    b.box(kit.block, '#ffffff', x, h / 2, z - 5, 8.2, h, 9, { tile: 2.6 });
    const c = pick(PASTEL);
    if (c !== 'block') b.box(kit.paint, c, x, h / 2, z - 0.46, 8.2, h, 0.1, { tile: 3 });
    b.box(kit.zinc, pick(ZINC), x, h + 0.2, z - 5, 8.5, 0.12, 9.8, { tile: 2.4, rx: -0.05 });
    for (const s of [-1.8, 1.8]) b.decal(kit.atlas, FACADE.window, x + s, h - 1.4, z - 0.38, 1.4, 1.2);
    b.box(kit.zinc, pick(ZINC), x + 1, 3.4, z - 14, 8.4, 0.12, 9, { tile: 2.4 });
  }

  // ===== 2. Calles =====
  const roads: MinimapBase['roads'] = [];
  const street = (x: number, z: number, w: number, d: number, y: number) => {
    const alongX = w > d;
    kit.at(0, 0, 0);
    b.floor(kit.sidewalk, '#ffffff', x, y - 0.012, z, w + (alongX ? 0 : HALF * 2 - ROAD), d + (alongX ? HALF * 2 - ROAD : 0), 1.6);
    b.floor(kit.asphalt, '#d2d2d2', x, y, z, w, d, 8);
    roads.push({ x, z, w, d });
  };
  street(35, Z_CH, 130 + ROAD, ROAD, 0.045); // Chambers
  street(X20, 24, ROAD, 120, 0.049); // La 20: dobla y se vuelve Chambers
  street(X19, -4, ROAD, 176, 0.053); // La 19 (Samborondón), llega hasta el Estero
  street(0, Z_ARO, 200, ROAD, 0.057); // Jaime Puig Arosemena
  street(0, 83, 200, ROAD, 0.061); // C. 34B, al fondo
  // Zona A: la esquina es una curva, no un cruce. Se redondea por dentro y se recorta por fuera
  kit.at(X20, Z_CH, 0);
  b.floor(kit.asphalt, '#d2d2d2', 4.2, 0.064, 4.2, 3.6, 3.6, 8, Math.PI / 4);
  b.floor(kit.asphalt, '#c6c4be', 0, 0.064, 0, 7, 7, 8, 0.5);
  b.floor(kit.sidewalk, '#f0ece2', -4.5, 0.066, -4.5, 5, 5, 1.6, Math.PI / 4);

  // El callejón Chambers: tierra gris y cascajo, con remiendos de cemento
  kit.at(...inAlley(26), TILT);
  b.floor(kit.dirt, '#b4bfca', 0, 0.04, 0, 52, ALLEY_HALF * 2 + 0.6, 6);
  b.floor(kit.dirt, '#b9b6ae', -17.5, 0.042, 0.9, 17, 7.6, 6); // al fondo el callejón se ensancha y es pura tierra
  b.floor(kit.dirt, '#a3acb5', 0, 0.044, 0.3, 52, 2.6, 4); // huella de las ruedas
  kit.at(-40.5, -30.5, 0);
  b.floor(kit.dirt, '#b8c1ca', 0, 0.038, 0, 11, 11, 6);
  for (const [t, off, w, d, a] of [[1, 0, 4.2, 4.6, 0.1], [5.5, 1, 3, 1.8, 0.5], [9, -1.2, 2.6, 1.6, 0], [15, -1.7, 5, 1.5, 0], [22, 1.4, 4.5, 1.7, 0], [29, -1.6, 4, 1.6, 0], [40, -1.5, 5, 2.6, 0]]) {
    kit.at(...inAlley(t, off), TILT);
    b.floor(kit.sidewalk, '#c2bdb1', 0, 0.052, 0, w, d, 2.2, a);
  }
  const [rx, rz] = inAlley(25);
  roads.push({ x: rx, z: rz, w: 50, d: 4.6, rot: TILT });

  // Bordillos (cortados en las esquinas) y tapas de alcantarilla
  const curb = (x0: number, x1: number, z0: number, z1: number) => {
    const alongX = x1 - x0 > z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(len / 6));
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (len * (i + 0.5)) / n;
      const c = rnd() < 0.12 ? '#5fa08a' : pick(['#c9c4b8', '#bab5a9', '#c2bdb0']);
      b.box(kit.plain, c, (x0 + x1) / 2 + (alongX ? t : 0), 0.07, (z0 + z1) / 2 + (alongX ? 0 : t), alongX ? len / n - 0.05 : 0.24, 0.14, alongX ? 0.24 : len / n - 0.05);
    }
  };
  const R = ROAD / 2 + 0.1;
  const W = X20 - R;
  kit.at(0, 0, 0);
  const N = Z_CH - R;
  curb(W + 3.4, X19 - R, N, N);
  curb(X19 + R, 98, N, N);
  curb(X20 + R + 2.4, X19 - R, Z_CH + R, Z_CH + R);
  curb(X19 + R, 98, Z_CH + R, Z_CH + R);
  curb(W, W, -27, Z_ARO - R);
  curb(X20 + R, X20 + R, Z_CH + R + 2.4, Z_ARO - R);
  for (const x of [X19 - R, X19 + R]) for (const [z0, z1] of [[-88, N], [Z_CH + R, Z_ARO - R]]) curb(x, x, z0, z1);
  for (const x of [W, X20 + R, X19 - R, X19 + R]) curb(x, x, Z_ARO + R, 78);
  for (const z of [Z_ARO - R, Z_ARO + R]) for (const [x0, x1] of [[-98, W], [X20 + R, X19 - R], [X19 + R, 98]]) curb(x0, x1, z, z);
  for (const [x, z] of [[-12, -37], [12, -34.5], [X19, -20], [X19 - 1, 14], [X20 + 1, -14], [X20, 18], [X19 + 1, 33], [2, 37]]) {
    b.box(kit.plain, '#8f8a80', x, 0.03, z, 1.3, 0.09, 1.3, { ry: 0.6 });
    b.geo(kit.plain, '#55524c', LID, x, 0.075, z);
  }
  // Señales en el piso: los pasos cebra están en Arosemena, no en Chambers
  const mark = (x: number, z: number, w: number, d: number, ry = 0) => b.floor(kit.plain, '#bdbdb7', x, 0.072, z, w, d, 0, ry);
  for (const cx of [X20, X19]) {
    for (const s of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        mark(cx + i * 1.15, Z_ARO + s * (R + 1.6), 0.55, 2.6);
        mark(cx + s * (R + 1.6), Z_ARO + i * 1.15, 2.6, 0.55);
      }
      // Línea de pare y flecha antes de cada paso
      mark(cx + s * -2.05, Z_ARO + s * (R + 3.8), 3.9, 0.35);
      mark(cx + s * (R + 3.8), Z_ARO + s * 2.05, 0.35, 3.9);
      mark(cx + s * -2.05, Z_ARO + s * 13, 0.22, 2.6);
      mark(cx + s * -2.05, Z_ARO + s * 11.6, 0.75, 0.75, Math.PI / 4);
      mark(cx + s * 13, Z_ARO + s * 2.05, 2.6, 0.22);
      mark(cx + s * 11.6, Z_ARO + s * 2.05, 0.75, 0.75, Math.PI / 4);
    }
  }

  // ===== 3. Casas =====
  // Las filas van en el orden real de la calle; un número es un pasaje para entrar al interior.
  // `corner` marca el extremo que da a otra calle: -1 al inicio de la fila, 1 al final.
  const row = (face: Facing, line: number, start: number, depth: number, items: Row) => {
    const alongX = face === 'n' || face === 's';
    const flip = face === 'n' || face === 'e' ? -1 : 1;
    let p = start;
    for (const it of items) {
      if (typeof it === 'number') {
        kit.at(alongX ? p + it / 2 : line, alongX ? line : p + it / 2, ANGLE[face]);
        b.floor(kit.sidewalk, '#c9c2b4', 0, 0.03, -depth / 2, it, depth, 1.6);
        p += it;
        continue;
      }
      const c = p + it.w / 2;
      const h = it.corner ? { ...it, corner: (it.corner * flip) as 1 | -1 } : it;
      kit.house(h, alongX ? c : line, alongX ? line : c, face, depth);
      p += it.w;
    }
  };
  /** Casas de relleno para las cuadras vecinas, con las mismas piezas */
  const filler = (from: number, to: number): Row => {
    const n = Math.round((to - from) / 6.4);
    const w = (to - from) / n;
    return Array.from({ length: n }, () => {
      const f = 1 + Math.floor(rnd() * 2.25);
      const porch = f < 3 && rnd() < 0.4 ? pick<House['porch']>(['cage', 'cage', 'fence']) : undefined;
      return {
        w, f, porch,
        c: pick(PASTEL),
        c2: rnd() < 0.5 ? 'block' : pick(PASTEL),
        pc: pick(['#e6b9a4', '#cfc6ae', '#8fcfc0', 'block', '#d8b25a']),
        g: pick(['wdw', 'gd', 'wDg', 'kdw', 'sdw', 'dww', 'gw']),
        u: pick(['ww', 'wdw', 'BB', 'aa', 'w-w']),
        over: porch ? 0 : rnd() < 0.5 ? 0.9 : 0,
        balcony: f > 1 && rnd() < 0.3,
        tank: rnd() < 0.35, dish: rnd() < 0.4, lattice: rnd() < 0.25,
        base: rnd() < 0.3 ? pick(['stone', '#7c5a48', '#4d6f7c']) : undefined,
        roof: pick<House['roof']>(['zinc', 'zinc', 'zinc', 'slab', 'rebar']),
      };
    });
  };
  /** Fondos de solar: techos largos y angostos de zinc, espalda con espalda, como en el satélite */
  const roofs = (x0: number, x1: number, z0: number, z1: number, alongX: boolean, playable = true) => {
    kit.at(0, 0, 0);
    const [a0, a1, d0, d1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    const n = Math.max(1, Math.round((a1 - a0) / 4.9));
    const w = (a1 - a0) / n;
    for (let i = 0; i < n; i++) {
      const parts = Math.max(1, Math.round((d1 - d0) / (9 + rnd() * 5)));
      const len = (d1 - d0) / parts;
      for (let k = 0; k < parts; k++) {
        const a = a0 + w * (i + 0.5);
        const d = d0 + len * (k + 0.5);
        const h = 2.9 + (rnd() < 0.3 ? 3.1 : 0) + rnd() * 0.5;
        const [x, z, sx, sz] = alongX ? [a, d, w, len] : [d, a, len, w];
        b.box(kit.block, '#ffffff', x, h / 2, z, sx, h, sz, { tile: 2.6, ao: 0.75, shadow: true });
        b.box(kit.zinc, pick(ZINC), x, h + 0.1, z, sx + 0.2, 0.1, sz + 0.2, { tile: 2.4, rx: alongX ? 0.02 : 0, rz: alongX ? 0 : 0.02, shadow: true });
        if (playable) {
          kit.solid(x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, h, 'building');
          kit.walk(x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, h + 0.15);
          kit.mark(x, z, sx - 0.3, sz - 0.3);
        }
        if (rnd() < 0.14) kit.tank(x, h + 0.2, z);
      }
    }
  };
  const IN = X19 - HALF; // 23.4: de fachada a centro de la cuadra
  const IZ = Z_ARO - HALF; // 29.4

  // --- ZONA A: Chambers, lado del Estero, desde la boca del callejón hasta la 19 ---
  row('s', Z_CH - HALF, X20 - 7, 9, [
    { w: 7, f: 2, c: '#1fa79a', c2: '#39b9ab', g: 'wd-', u: 'BB', lattice: true, dish: true, base: '#177a70' },
    { w: 2, f: 1, c: '#a7a49a', g: '-', roof: 'slab' },
    { w: 4.6, f: 1, c: '#c93b8c', g: 'dw', base: '#e39ac0' },
    { w: 4.6, f: 1, c: '#4a7cc4', g: 'wd', lattice: true, base: '#3a62a0' },
    3,
    { w: 8, f: 2, c: '#dccfb6', c2: '#e4d9c2', g: 'kaa', u: 'BBdB', stairs: true, dish: true },
    { w: 7, f: 1, c: '#d3b3cb', g: 'wDw', lattice: true },
    { w: 5, f: 2, c: '#e3d59f', c2: '#ebdfb0', g: 'kk', u: 'aw', balcony: true, roof: 'slab' },
    { w: 4, f: 1, c: '#8f979d', g: 'gk', roof: 'slab', base: '#2f6db0' },
    { w: 5.2, f: 3, c: '#e4dfcf', c2: '#ece8dc', g: 'wD', u: 'BB', over: 0.8, roof: 'slab', tank: true },
    { w: 5, f: 2, c: '#b9b6ae', c2: '#c9c5bb', g: 'wdw', u: 'lB', over: 0.9 },
    { w: 5, f: 1, c: '#d9a65a', g: 'wD', porch: 'cage', pc: '#d9a24c', corner: 1 },
  ]);
  // Casa naranja con escalera exterior, en la boca del callejón
  kit.house({ w: 7.4, f: 2, c: '#ea7a2c', c2: '#ee8c42', g: 'wD', u: 'wdw', stairs: true, corner: 1 }, -41, -36.6, 's', 7);

  // --- La cuadra, cara de Chambers: de la esquina de la zona A hasta la 19 ---
  row('n', -IZ, -IN, 11, [
    { w: 9.6, f: 3, c: '#e9d9ae', g: 'wDwg', u: 'BB', porch: 'fence', white: true, pc: '#d8c08a', balcony: true, over: 1.2, roof: 'slab', corner: -1 },
    { w: 5.6, f: 1, c: '#f0eee6', g: 'aO', base: 'stone' },
    { w: 6.8, f: 2, c: '#eceae2', c2: 'block', g: 'wgw', u: 'w-w', base: 'stone' },
    3,
    { w: 4.6, f: 1, c: '#a9603f', g: 'Dw', porch: 'picket', sign: 'PELUQUERIA' },
    { w: 5.4, f: 3, c: '#df9a8c', c2: '#e6c35c', g: 'dw', u: 'Ba', over: 0.8, tank: true },
    { w: 5.4, f: 2, c: '#cf6a40', c2: '#e8c25a', g: 'ks', u: 'aa', balcony: true, dish: true },
    { w: 6.4, f: 2, c: '#cdc8bb', c2: '#e6cf9c', g: '-d-', u: 'aa', roof: 'slab', base: '#8f8a7d', corner: 1 },
  ]);
  // Galería de vidrio azul en el último piso de la casa crema, por las dos caras
  kit.at(-IN + 4.8, -IZ, Math.PI);
  for (let i = 0; i < 5; i++) b.decal(kit.atlas, FACADE.blueGlass, -3.8 + i * 1.9, 8.15, -0.94, 1.9, 1.5);
  for (let i = 0; i < 5; i++) b.decal(kit.atlas, FACADE.blueGlass, 4.96, 8.15, -2.1 - i * 2, 2, 1.5, E);

  // --- La cuadra, cara de la 20: de la zona A hacia Arosemena ---
  row('w', -IN, -18.4, 10.5, [
    { w: 7, f: 2, c: '#cfc6b2', c2: 'block', g: 'k-d', u: 'ada', stairs: true },
    { w: 4.2, f: 1, c: '#b4b1a7', g: 'w-' },
    3,
    { w: 4.6, f: 1, c: '#e8bd86', g: 'wdw', roof: 'slab' },
    { w: 5, f: 1, c: '#c9b592', g: 'O', base: 'stone', roof: 'slab', tank: true },
    { w: 5.2, f: 2, c: '#dccfae', g: 'sdd', u: 'dw', balcony: true, base: '#c25a90', awning: '#c4c8c4' },
    { w: 4.8, f: 2, c: '#cdbf9c', g: 'wD', u: 'BB', base: 'stone', over: 0.6 },
    { w: 3, f: 1, c: '#e4dcc6', g: 'wd' },
  ]);
  // --- La cuadra, cara de la 19: de Chambers a la zona B ---
  row('e', IN, -18.4, 10.5, [
    { w: 6, f: 1, c: '#d8bf82', g: 'wdw', porch: 'cage', pc: '#c9a65c' },
    { w: 4.6, f: 2, c: 'block', g: 'g', u: '-w', roof: 'rebar', over: 0.6 },
    { w: 6.6, f: 2, c: '#e3d8ba', g: 'dOw', u: 'dB', stairs: true },
    { w: 4.4, f: 2, c: '#a7afb6', g: 'wd', u: 'wd', balcony: true, awning: '#c25b5b' },
    { w: 3.6, f: 1, c: '#35b3bd', g: 'wd' },
    3,
    { w: 5, f: 3, c: '#e2cf9c', c2: '#ecdcb6', g: 'as', u: 'ww', awning: '#d98a90', sign: 'DESPENSA LA 19', tank: true },
    { w: 3.6, f: 1, c: '#ddd3ba', g: 'wd', porch: 'cage', pc: '#d9cfb8' },
  ]);
  // --- La cuadra, cara de Arosemena: de la 20 a la ZONA B ---
  row('s', IZ, -IN, 11, [
    { w: 8, f: 2, c: '#ecebe4', g: 'gww', u: 'dw', balcony: true, over: 0.8, corner: -1 },
    { w: 5.5, f: 1, c: '#e9e4d2', g: 'gd', roof: 'tile' },
    { w: 7, f: 1, c: '#c98a4e', g: 'wdw', porch: 'cage', pc: '#8d8a80' },
    { w: 4.6, f: 1, c: '#ec7a45', g: 'dw', sign: 'TIENDA LA 20', awning: '#8a4634' },
    3,
    { w: 5.4, f: 1, c: '#e6e0cc', g: 'Dw', porch: 'picket' },
    { w: 5, f: 1, c: '#a9b9c9', g: 'wdw', base: '#7c93ab' },
    // Local azul de tres enrollables, con el segundo piso en bloque visto
    { w: 8.3, f: 2, c: '#2348b8', c2: 'block', g: 'sss', u: 'w-w', sign: 'BAZAR LA 19', corner: 1 },
  ]);

  // --- Las otras esquinas de la ZONA B ---
  row('s', IZ, IN + HALF * 2, 11, [
    // Celeste y rosado, con portal de rejas y alero de teja
    { w: 9, f: 1, c: '#4fbfba', g: 'wdaw', porch: 'cage', pc: '#7fd6d0', roof: 'tile', base: '#dd87a0', lattice: true, corner: -1 },
    ...filler(IN + HALF * 2 + 9, FAR),
  ]);
  row('n', Z_ARO + HALF, IN + HALF * 2, 11, [
    { w: 10, f: 1, c: '#45b9b4', g: 'wkw', porch: 'fence', pc: '#3fb3ae', corner: -1 },
    { w: 7, f: 2, c: '#efe8d6', g: 'gd', u: 'ww', roof: 'tile', over: 0.6 },
    ...filler(IN + HALF * 2 + 17, FAR),
  ]);
  row('n', Z_ARO + HALF, -IN, 11, [
    { w: 7.4, f: 2, c: '#d9cdb4', c2: 'block', g: 'gd', u: 'w-w', corner: -1 },
    { w: 4.4, f: 1, c: 'block', g: 'w-', roof: 'slab' },
    { w: 8, f: 2, c: '#2fae9f', g: 'kwd', u: 'wdw', stairs: true },
    { w: 5.6, f: 1, c: '#ebe7da', g: 'gd', roof: 'tile' },
    { w: 5.6, f: 1, c: '#d8d2c2', g: 'aD' },
    { w: 5.8, f: 1, c: 'block', g: 'wdw', base: '#3d6fae' },
    // Verde claro de tres pisos con balcones
    { w: 10, f: 3, c: '#b7dcb0', g: 'Odaa', u: 'ada', balcony: true, over: 0.7, roof: 'slab', corner: 1 },
  ]);

  // Molduras: rosadas en la casa celeste, rojo oscuro en el muro turquesa
  kit.at(IN + HALF * 2, IZ, 0);
  for (const y of [0.98, 2.66]) {
    b.box(kit.plain, '#e58aa6', 4.5, y, 0.02, 9.1, 0.12, 0.12);
    b.box(kit.plain, '#e58aa6', -0.02, y, -1.15, 0.12, 0.12, 2.3);
  }
  for (const x of [0, 2.25, 4.5, 6.75, 9]) b.box(kit.plain, '#e58aa6', x, 1.35, 0.02, 0.18, 2.7, 0.18);
  kit.at(IN + HALF * 2, Z_ARO + HALF, 0);
  for (const y of [0.84, 2.12]) b.box(kit.plain, '#7d2029', 5, y, -0.02, 10.1, 0.14, 0.14);

  // --- La 20, acera de enfrente: del callejón a Arosemena ---
  row('e', X20 - HALF, -23, 11, [
    { w: 6.4, f: 1, c: '#6fcfc6', g: 'wdw', porch: 'cage', pc: '#8fdcd3', corner: -1 },
    { w: 6, f: 2, c: '#e8606a', g: 'gd', u: 'ww', awning: '#cfd4d2' },
    { w: 5, f: 1, c: 'block', g: 'k', roof: 'slab' },
    { w: 5.6, f: 1, c: '#e6b48e', g: '-D', roof: 'slab' },
    { w: 7, f: 2, c: '#e3dac6', g: 'kww', u: 'daa', balcony: true, tank: true },
    { w: 5, f: 1, c: '#e8893c', g: 'wD', roof: 'tile' },
    { w: 6, f: 3, c: '#c4c0d2', c2: '#d6d3e0', g: 'dgg', u: 'BwB', base: 'stone', balcony: true, roof: 'slab' },
    { w: 5.4, f: 3, c: '#1f8f72', c2: '#3fae93', g: 'lOl', u: 'BwB', balcony: true, roof: 'slab' },
    { w: 6, f: 1, c: '#ee7b2d', g: 'lgl', corner: 1 },
  ]);
  row('s', IZ, -FAR, 11, filler(-FAR, X20 - HALF - 11));
  row('n', Z_ARO + HALF, -FAR, 11, filler(-FAR, X20 - HALF));

  // --- La 19, acera de enfrente ---
  row('w', X19 + HALF, -18.4, 11, [
    { w: 4.4, f: 1, c: '#a8a59c', g: 'llD', base: 'stone' },
    { w: 4.4, f: 2, c: '#7fbf7a', c2: '#97cf90', g: 'wdw', u: 'wdw', balcony: true },
    { w: 4.6, f: 2, c: '#c99a72', g: 'gd', u: 'aa', over: 0.6 },
    { w: 5, f: 1, c: '#d9d2be', g: 'wd', porch: 'cage', pc: '#8f8b84' },
    { w: 4.4, f: 1, c: '#a9cfe0', g: 'wdw' },
    { w: 5.2, f: 2, c: '#e8c3ba', g: 'wd', u: 'wB', porch: 'cage', pc: '#c8c4ba' },
    { w: 3.6, f: 1, c: '#e9e8e2', g: 'g', roof: 'slab' },
    { w: 5.2, f: 2, c: '#efeee8', g: 'Dww', u: 'BB' },
  ]);
  // --- Chambers pasando la 19 ---
  row('s', Z_CH - HALF, X19 + HALF, 11, [
    { w: 7, f: 1, c: '#6db7e2', g: '-w-', corner: -1 },
    { w: 8, f: 1, c: '#a8293f', g: 'adw', porch: 'fence', pc: '#b5b0a2', roof: 'tile' },
    { w: 6, f: 2, c: '#c9e39b', g: 'dw', u: 'ww', over: 0.7, dish: true },
    ...filler(X19 + HALF + 21, FAR),
  ]);
  row('n', -IZ, X19 + HALF, 11, [
    { w: 9, f: 1, c: '#c08a78', g: 'wkw', porch: 'cage', pc: '#e8bfa8', corner: -1 },
    { w: 6.4, f: 2, c: '#dba7a4', g: 'gd', u: 'BB', over: 0.9 },
    ...filler(X19 + HALF + 15.4, FAR),
  ]);
  row('e', IN, -FAR, 11, filler(-FAR, Z_CH - HALF - 9));
  row('w', X19 + HALF, -FAR, 11, filler(-FAR, Z_CH - HALF - 11));
  for (const x of [X20, X19]) {
    row('e', x - HALF, Z_ARO + HALF + 11, 11, filler(Z_ARO + HALF + 11, FAR));
    row('w', x + HALF, Z_ARO + HALF + 11, 11, filler(Z_ARO + HALF + 11, FAR));
  }

  // --- EL CALLEJÓN CHAMBERS: casas bajas en diagonal, a los dos lados ---
  const alley = (side: 1 | -1, start: number, depth: number, items: Row, half = ALLEY_HALF) => {
    let t = start;
    for (const it of items) {
      if (typeof it !== 'number') kit.house(it, ...inAlley(t + it.w / 2, side * half), TILT + (side > 0 ? Math.PI : 0), depth);
      t += typeof it === 'number' ? it : it.w;
    }
  };
  // Lado del Estero, en el orden del recorrido: de la casa naranja hasta el fondo
  alley(-1, 10.2, 7.5, [
    { w: 3.4, f: 1, c: '#85878a', g: 'wdw', corner: 1 },
    5.4, // pasaje a la orilla y cerca de zinc blanco
    { w: 3.4, f: 1, c: '#e8e2cc', g: 'k' },
    { w: 2.6, f: 1, c: '#e9a872', g: '-d' },
    { w: 3.6, f: 1, c: '#ecd766', g: 'wD' },
    { w: 4, f: 1, c: '#d8b4dc', g: 'wkw', base: 'stone' },
    { w: 3.4, f: 1, c: '#e3ad45', g: 'Dw' },
    { w: 2.6, f: 1, c: '#e9e8e4', g: 'kw' },
    { w: 4, f: 1, c: '#a9a8a2', g: 'gwD' },
  ]);
  // Lado de la 20: muro de bloque, muro gris calado, tienda turquesa, muro, portones y casa de bloque
  alley(1, 3, 2.4, [
    { w: 5.4, f: 1, c: 'block', g: '--', roof: 'none' },
    { w: 4.6, f: 1, c: '#a5a298', g: '--', lattice: true, roof: 'none' },
  ]);
  alley(1, 16.5, 8, [
    { w: 4.4, f: 1, c: '#38b6c0', g: 'wd', sign: 'TIENDA DEL CALLEJON' },
    { w: 4, f: 1, c: '#99968d', g: '--', roof: 'slab' },
    { w: 5.4, f: 1, c: '#8d8f90', g: 'kk', awning: '#d5dad8' },
    { w: 6.4, f: 2, c: '#b9b5aa', c2: 'block', g: 'kg', u: 'dw', balcony: true, base: 'stone', roof: 'slab' },
  ]);
  alley(1, 36.7, 7, [
    { w: 6.6, f: 1, c: '#d6b268', g: 'daa', porch: 'cage', pc: '#c79b55' },
    { w: 7.2, f: 1, c: '#a5a39c', g: 'wdg', porch: 'fence', pc: '#e4e2dc' },
  ], 4.2);

  // Cerca de zinc blanco con flores asomadas
  kit.at(...inAlley(17.3, -ALLEY_HALF), TILT);
  for (let i = 0; i < 5; i++) b.box(kit.zinc, '#f2f3f1', -1.2 + i * 0.6, 1.1 + (i % 2) * 0.06, 0, 0.58, 2.2, 0.06, { tile: 1.4, ao: 0.7 });
  b.geo(kit.plain, '#4c7a3c', WEED, 0.4, 2.2, -0.7, {});
  for (const k of [-0.2, 0.4, 0.9]) b.box(kit.plain, '#d8558f', k, 2.42, -0.35, 0.12, 0.12, 0.12);
  kit.solid(-1.5, 1.5, -0.15, 0.1, 2.2, 'building');

  // --- LA CASA DEL FONDO: enrollable entre dos puertas blancas y terraza de bloque con techo de zinc ---
  const HW = 5.6;
  const HD = 7.5;
  kit.at(...inAlley(45.4, -ALLEY_HALF), TILT);
  b.floor(kit.sidewalk, '#c6c1b6', 0, 0.07, 0.7, HW + 0.4, 1.4, 1.8);
  b.box(kit.paint, '#d3d1cc', 0, 1.55, -HD / 2, HW, 3.1, HD, { tile: 3, ao: 0.78, shadow: true });
  b.decal(kit.atlas, FACADE.shutter, 0, 1.25, 0.03, 3, 2.45);
  b.box(kit.plain, '#aeb0b2', 0, 2.72, 0.03, 3.1, 0.5, 0.08); // cajón de la enrollable
  for (const s of [-1, 1]) {
    // Puerta de chapa blanca con rombo repujado y reja arriba
    b.box(kit.plain, '#8c8d8c', s * 2.15, 1.5, 0.02, 1.14, 2.95, 0.06);
    b.decal(kit.atlas, FACADE.dark, s * 2.15, 2.4, 0.06, 0.98, 1.05);
    for (let k = 0; k < 6; k++) b.box(kit.plain, '#3a2f2a', s * 2.15 - 0.42 + k * 0.17, 2.4, 0.08, 0.035, 1.05, 0.03);
    b.box(kit.plain, '#f3f2ee', s * 2.15, 0.96, 0.06, 1, 1.78, 0.06);
    b.box(kit.plain, '#cfcdc6', s * 2.15, 1.0, 0.1, 0.03, 1.6, 0.02);
    for (const k of [-0.25, 0.25]) {
      b.box(kit.plain, '#c3beb2', s * 2.15 + k, 1.35, 0.1, 0.17, 0.17, 0.02, { rz: Math.PI / 4 });
      b.box(kit.plain, '#dddbd4', s * 2.15 + k, 0.5, 0.1, 0.34, 0.5, 0.02);
    }
  }
  // Losa, antepecho de bloque que vuela un poco y goterón de zinc
  b.box(kit.plain, '#8f8c85', 0, 3.16, -HD / 2 + 0.15, HW + 0.1, 0.14, HD + 0.4);
  b.box(kit.zinc, '#c8cbc9', 0, 3.27, 0.42, HW + 0.2, 0.05, 0.3, { tile: 1.4, rx: 0.25 });
  b.box(kit.block, '#ffffff', 0, 3.9, 0.24, HW, 1.25, 0.18, { tile: 2 });
  b.box(kit.block, '#ffffff', HW / 2 - 0.09, 3.9, -HD / 2 + 0.1, 0.18, 1.25, HD, { tile: 2 });
  b.box(kit.block, '#ffffff', -HW / 2 + 0.09, 3.9, -HD * 0.72, 0.18, 1.25, HD * 0.55, { tile: 2 });
  b.box(kit.block, '#e4e2dc', 0, 4.35, -HD + 0.1, HW, 2.2, 0.18, { tile: 2 });
  b.box(kit.plain, '#dcb98c', -HW / 2 + 0.62, 5.1, 0.2, 1.15, 1.2, 0.08); // plancha beige de la esquina
  for (const x of [-HW / 2 + 0.1, 0.35, HW / 2 - 0.1]) b.box(kit.plain, '#6b5138', x, 5.2, 0.2, 0.1, 1.7, 0.1);
  b.box(kit.zinc, '#a9aeb0', 0, 5.72, -HD / 2 + 0.35, HW + 0.7, 0.07, HD + 1.1, { tile: 2, rx: -0.05, shadow: true });
  b.box(kit.zinc, '#6d7274', 0, 5.7, -HD / 2 + 0.35, HW + 0.7, 0.03, HD + 1.1, { tile: 2, rx: Math.PI - 0.05 }); // revés del techo
  kit.solid(-HW / 2, HW / 2, -HD, 0, 3.1, 'building');
  kit.mark(0, -HD / 2, HW, HD);
  kit.walk(-HW / 2, HW / 2, -HD, 0.3, 3.24);
  kit.solid(-HW / 2, HW / 2, 0.12, 0.34, 4.5, 'building', 3.1);
  kit.solid(HW / 2 - 0.2, HW / 2, -HD, 0.2, 4.5, 'building', 3.1);
  kit.solid(-HW / 2, -HW / 2 + 0.2, -HD, -HD * 0.45, 4.5, 'building', 3.1);
  kit.solid(-HW / 2, HW / 2, -HD, -HD + 0.2, 5.4, 'building', 3.1);
  const terrace = kit.rect(-0.5, 0.5, -HD * 0.5 - 0.5, -HD * 0.5 + 0.5);
  kit.roofLoot.push({ x: (terrace.minX + terrace.maxX) / 2, y: 3.7, z: (terrace.minZ + terrace.maxZ) / 2 });
  // El perro blanco y negro de la puerta
  const dog = (x: number, z: number) => {
    b.box(kit.plain, '#f1efe9', x, 0.4, z, 0.2, 0.34, 0.3);
    b.box(kit.plain, '#1d1c1c', x, 0.44, z - 0.12, 0.22, 0.28, 0.16);
    b.box(kit.plain, '#1d1c1c', x, 0.68, z + 0.08, 0.2, 0.2, 0.2);
    b.box(kit.plain, '#f1efe9', x, 0.64, z + 0.2, 0.1, 0.1, 0.12);
    for (const k of [-0.07, 0.07]) b.box(kit.plain, '#1d1c1c', x + k, 0.82, z + 0.05, 0.05, 0.1, 0.05);
    for (const k of [-0.07, 0.07]) b.box(kit.plain, '#f1efe9', x + k, 0.14, z + 0.1, 0.06, 0.26, 0.07);
  };
  dog(-HW / 2 - 0.15, 0.55);

  // Casa vecina: marco rojo de la puerta y cortina rosada tras la reja
  kit.at(...inAlley(40.6, -ALLEY_HALF), TILT);
  for (const [x, y, w, h] of [[1.86, 1.1, 0.1, 2.25], [0.8, 1.1, 0.1, 2.25], [1.33, 2.24, 1.16, 0.12]]) b.box(kit.plain, '#b3302a', x, y, 0.12, w, h, 0.1);
  b.box(kit.plain, '#1f1c1f', 1.33, 1.08, 0.1, 0.96, 2.15, 0.04);
  b.box(kit.plain, '#e0508f', 0, 1.95, 0.12, 0.9, 0.45, 0.02);
  b.box(kit.sidewalk, '#bdb8ac', 0, 0.12, 0.4, 4, 0.24, 0.8, { tile: 1.6 });

  // Casita de caña y tablas con techo de zinc oxidado
  kit.at(...inAlley(49.5, -ALLEY_HALF), TILT);
  for (let i = 0; i < 9; i++) {
    b.box(kit.plain, ['#7d6a58', '#8f7b66', '#6d5c4d', '#9a8872'][i % 4], -1.16 + i * 0.29, 0.98 + (i % 3) * 0.03, 0.02 + (i % 2) * 0.03, 0.27, 1.96, 0.06, { rz: ((i % 3) - 1) * 0.02 });
  }
  b.box(kit.plain, '#5b4a3c', 0, 0.98, -2.6, 2.6, 1.96, 5.1, { shadow: true });
  b.decal(kit.atlas, FACADE.doorWood, 0.85, 0.92, 0.12, 0.8, 1.8);
  b.box(kit.zinc, '#a05a44', -0.1, 2.12, -2.4, 3, 0.07, 5.9, { tile: 1.8, rx: 0.05, shadow: true });
  kit.solid(-1.3, 1.3, -5.2, 0.08, 2, 'building');
  kit.walk(-1.3, 1.3, -5.2, 0.08, 2.1);

  // Cierre del fondo: cerca turquesa con reja blanca, planchas paradas y solar con bloques
  kit.at(...inAlley(51.2), TILT);
  b.box(kit.paint, '#5fb9bf', 0, 0.5, 2, 0.2, 1, 4.6, { tile: 3 });
  for (const z of [0.6, 2.9]) b.decal(kit.atlas, FACADE.cage, 0.02, 1.65, z, 2.3, 1.35, E);
  b.box(kit.zinc, '#c4b7aa', 0.2, 2.42, 2, 1.6, 0.06, 5, { tile: 2, rz: 0.08 });
  for (let i = 0; i < 5; i++) b.box(kit.zinc, i % 2 ? '#a99a8a' : '#c9c6bd', 0, 1.35 + (i % 2) * 0.2, -0.6 - i * 0.55, 0.06, 2.7 + (i % 2) * 0.4, 0.54, { tile: 1.4 });
  kit.solid(-5, 0.2, -9, 13, 3, 'building');

  // --- Patios de la cuadra: casas de fondo y corredores entre ellas ---
  kit.house({ w: 7.2, f: 1, c: 'block', g: 'wDw', stairs: true }, -5.6, -5.6, 's', 8.6);
  kit.house({ w: 7.2, f: 1, c: '#9fd0b4', g: 'dww', tank: true }, 5.6, -5.4, 's', 9.4);
  kit.house({ w: 8.2, f: 2, c: '#d9c7a2', c2: 'block', g: 'wgd', u: 'ww' }, -5.1, 4.2, 'n', 9.2);
  kit.house({ w: 6.4, f: 1, c: '#d98fa6', g: 'dw' }, 5.8, 4.2, 'n', 5.2);

  // --- PARKOUR: vuelta completa por los techos de la cuadra. Lo pintado de amarillo se puede usar ---
  kit.at(0, 0, 0);
  const YELLOW = '#f6c21c';
  /** Tablón entre techos: va de (x0,z0) a (x1,z1), recto en un eje, y sube si las alturas cambian */
  const plank = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, w = 1.3) => {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? x1 - x0 : z1 - z0;
    const L = Math.hypot(len, y1 - y0);
    const tilt = Math.atan2(y1 - y0, Math.abs(len)) * Math.sign(len);
    const [cx, cy, cz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const slope = alongX ? { rz: tilt } : { rx: -tilt };
    const bar = (off: number, dy: number, bw: number, bh: number, color: string) =>
      b.box(kit.plain, color, cx + (alongX ? 0 : off), cy + dy, cz + (alongX ? off : 0), alongX ? L : bw, bh, alongX ? bw : L, slope);
    bar(-w / 4, -0.05, w / 2 - 0.03, 0.08, '#a9804f');
    bar(w / 4, -0.05, w / 2 - 0.03, 0.08, '#96703f');
    for (const s of [-1, 1]) bar(s * (w / 2 - 0.05), -0.02, 0.1, 0.1, YELLOW);
    // Revés: se ve desde el patio y las cajas no dibujan su cara de abajo
    b.box(kit.plain, '#e8bd85', cx, cy - 0.08, cz, alongX ? L : w, 0.02, alongX ? w : L, alongX ? { rx: Math.PI, rz: -tilt } : { rx: Math.PI - tilt });
    const box = alongX
      ? { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: cz - w / 2, maxZ: cz + w / 2 }
      : { minX: cx - w / 2, maxX: cx + w / 2, minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) };
    surfaces.push({
      ...box, y: 0, rampAxis: alongX ? 'x' : 'z', rampMinY: Math.min(y0, y1), rampMaxY: Math.max(y0, y1),
      rampDir: (y1 - y0) * len >= 0 ? 1 : -1,
    });
  };
  /** Trampolín de llantas: `rise` es cuánto sube */
  const pad = (x: number, y: number, z: number, rise: number) => {
    b.geo(kit.plain, '#22242a', PAD, x, y + 0.17, z);
    b.geo(kit.plain, rise > 6 ? '#ff5a36' : '#25c2e8', PAD_TOP, x, y + 0.32, z);
    b.geo(kit.plain, YELLOW, PAD_DOT, x, y + 0.36, z);
    surfaces.push({ minX: x - 0.9, maxX: x + 0.9, minZ: z - 0.9, maxZ: z + 0.9, y: y + 0.34, launch: Math.sqrt(44 * rise) });
  };
  const cover = (x: number, y: number, z: number, w: number, d: number) => {
    b.box(kit.block, '#ffffff', x, y + 0.55, z, w, 1.1, d, { tile: 2 });
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + 1.1, minZ: z - d / 2, maxZ: z + d / 2, tag: 'cover' });
    surfaces.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, y: y + 1.1 });
  };
  // Techo a cuatro aguas de la esquina de la zona A: se camina por escalones que siguen la pendiente
  for (let i = 0; i < 6; i++) kit.walk(-18.6 - 5.2 + i * 0.85, -18.6 + 5.2 - i * 0.85, -24.8 - 5.2 + i * 0.85, -24.8 + 5.2 - i * 0.85, 9.6 + i * 0.36);

  // El tanque elevado: mirador en el centro de la cuadra, con cuatro rampas a los techos
  for (const x of [-2.4, 2.4]) for (const z of [-2.1, 1.5]) {
    b.box(kit.plain, '#8f9499', x, 2.15, z, 0.2, 4.3, 0.2, { shadow: true });
    colliders.push({ minX: x - 0.1, maxX: x + 0.1, minY: 0, maxY: 4.25, minZ: z - 0.1, maxZ: z + 0.1, tag: 'pole' });
    b.box(kit.plain, '#8f9499', x * 0.55, 6.2, z * 0.7 - 0.1, 0.14, 3.8, 0.14);
  }
  for (const z of [-2.1, 1.5]) b.box(kit.plain, '#777c81', 0, 2.1, z, 6.2, 0.1, 0.1, { rz: 0.72 });
  b.box(kit.plain, '#a9804f', 0, 4.33, -0.3, 5.2, 0.14, 4);
  for (const z of [-2.3, 1.7]) b.box(kit.plain, YELLOW, 0, 4.35, z, 5.3, 0.16, 0.1);
  b.box(kit.plain, '#e8bd85', 0, 4.25, -0.3, 5.2, 0.02, 4, { rx: Math.PI });
  kit.walk(-2.6, 2.6, -2.3, 1.7, 4.42);
  b.box(kit.plain, '#a9804f', 0, 8.13, -0.3, 3.6, 0.14, 3.6);
  for (const s of [-1, 1]) {
    b.box(kit.plain, YELLOW, 0, 8.15, -0.3 + s * 1.8, 3.7, 0.16, 0.1);
    b.box(kit.plain, YELLOW, s * 1.8, 8.15, -0.3, 0.1, 0.16, 3.7);
  }
  b.box(kit.plain, '#e8bd85', 0, 8.05, -0.3, 3.6, 0.02, 3.6, { rx: Math.PI });
  kit.walk(-1.8, 1.8, -2.1, 1.5, 8.22);
  b.geo(kit.plain, '#2468b5', BIG_TANK, 0, 9.35, -0.3);
  b.geo(kit.plain, YELLOW, TANK_BAND, 0, 9.5, -0.3);
  colliders.push({ minX: -0.75, maxX: 0.75, minY: 8.2, maxY: 10.5, minZ: -1.05, maxZ: 0.45, tag: 'building' });
  kit.walk(-0.8, 0.8, -1.1, 0.5, 10.52);
  plank(-2.4, -6.3, 3.23, -2.4, -2.2, 4.42);
  plank(2.6, -6.3, 3.5, 2.6, -2.2, 4.42);
  plank(2.6, 1.6, 4.42, 2.6, 5, 3.5);
  plank(-1.9, 0.4, 4.42, -1.9, 3.7, 6.6);
  plank(-1.9, 3.7, 6.6, -1.9, 5, 6.6);
  // Del patio a los techos de afuera (los que llegan a un antepecho pasan por encima)
  plank(-13.6, -9.3, 3.5, -8.9, -9.3, 4.1);
  plank(-2.3, -11, 4.1, 2.5, -11, 3.5);
  plank(4, -9.3, 3.5, 12.4, -9.3, 7.32);
  plank(12.4, -9.3, 7.32, 13.4, -9.3, 7.32);
  plank(-5.6, -13.8, 4.1, -5.6, -19, 6.6);
  plank(-13.4, 9, 6.6, -8.7, 9, 6.6);
  plank(8.5, 5.6, 3.5, 13.4, 5.6, 3.5);
  plank(-7.4, 12.9, 6.6, -7.4, 19, 3.5);
  // Sobre los cuatro pasajes
  plank(5.4, -25, 3.5, -1.9, -25, 6.6);
  plank(-18, -7.7, 3.5, -18, -3.7, 3.23);
  plank(18, 3.4, 3.5, 18, 9.3, 9.7, 1.5);
  plank(18, 9.3, 9.7, 18, 10.4, 9.7, 1.5);
  plank(1.2, 24, 3.5, 5.2, 24, 3.5);
  // Celestes: del suelo al primer techo. Rojos: de un techo bajo al más alto
  pad(-11, 0, -3.5, 5.4);
  pad(11, 0, 11.5, 5.4);
  pad(0.1, 0, -16.6, 5.4);
  pad(0.6, 0, 16.6, 5.4);
  pad(-10.9, 3.5, -21.5, 7.4);
  pad(4, 3.5, -20.4, 7.4);
  pad(13, 3.5, 21, 5);
  pad(-12.6, 3.5, 26, 5);
  for (const [x, y, z, w, d] of [
    [-20, 6.33, -14, 0.3, 2.4], [-16.5, 3.23, 2.5, 2.4, 0.3], [-16, 6.6, 11, 0.3, 2.6], [-19.5, 6.6, 22.5, 2.6, 0.3], [-5, 3.5, 21.5, 0.3, 2.4], [7.5, 3.5, 25.5, 2.4, 0.3],
    [19.5, 6.6, 25, 0.3, 2.6], [20, 6.6, 1, 2.4, 0.3], [19, 3.5, -15.5, 0.3, 2.4], [21.4, 6.33, -21.2, 2.6, 0.3], [-5, 6.6, -23.5, 2.4, 0.3], [-6.5, 6.6, 10.5, 2.4, 0.3], [5.6, 3.5, -12.8, 0.3, 2],
  ]) cover(x, y, z, w, d);
  for (const [x, y, z] of [[0, 10.9, -0.3], [-18.6, 11.8, -24.8], [9, 10.1, -21.5], [17.5, 10.1, 12.8], [-5, 7, 7], [-19, 7, 25.5], [20.5, 7, 21.5], [6.5, 3.95, 7.6]]) kit.roofLoot.push({ x, y, z });

  // Cables para deslizarse. El de regreso sale de una torre sobre la casa naranja (zona A)
  const ziplines: Zipline[] = [
    { a: [-40.5, 14, -40.5], b: [-1.4, 8.3, -1.6] },
    { a: [18.4, 14, 47], b: [1.4, 8.3, 1.2] }, // la torre rival, en la zona B
    { a: [9.6, 10.7, -26], b: [12, 3.6, 22] },
    { a: [17.4, 9.8, 14], b: [-18, 6.7, 23] },
    { a: [1.5, 8.3, -1.6], b: [21, 6.5, -26] },
    { a: [-21.5, 9.8, -21], b: [-19.5, 6.7, 14] },
  ];
  b.box(kit.plain, '#a9804f', 9.6, 10.15, -26, 1.8, 1, 1.8);
  kit.walk(8.7, 10.5, -26.9, -25.1, 10.7);
  for (const [i, { a, b: e }] of ziplines.entries()) {
    const [dx, dy, dz] = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
    const flat = Math.hypot(dx, dz);
    kit.at(a[0], a[2], Math.atan2(dx, dz));
    b.box(kit.plain, YELLOW, 0.12, a[1] + 2.3 + dy / 2, flat / 2, 0.07, 0.07, Math.hypot(flat, dy), { rx: -Math.atan2(dy, flat) });
    for (const s of [-1.2, 1.4]) b.box(kit.plain, YELLOW, s, a[1] + 1.2, -0.5, 0.12, 2.5, 0.12);
    b.box(kit.plain, YELLOW, 0.1, a[1] + 2.42, -0.5, 2.8, 0.14, 0.14);
    b.box(kit.plain, '#25c2e8', 0.1, a[1] + 0.03, 0, 1.3, 0.05, 0.8);
    b.box(kit.plain, YELLOW, 0.12, e[1] + 1.15, flat, 0.12, 2.3, 0.12);
    if (i > 1) continue;
    // Torre de andamio con los colores de cada zona
    const base = i ? 9.43 : 6.33;
    const team = i ? '#e5484d' : '#2f86d6';
    kit.at(a[0], a[2], 0);
    for (const x of [-1.3, 1.3]) for (const z of [-1.3, 1.3]) b.box(kit.plain, '#8f9499', x, (base + 13.9) / 2, z, 0.12, 13.9 - base, 0.12);
    for (let y = base + 1.6; y < 13; y += 1.9) for (const s of [-1.3, 1.3]) {
      b.box(kit.plain, team, 0, y, s, 2.7, 0.16, 0.08);
      b.box(kit.plain, team, s, y, 0, 0.08, 0.16, 2.7);
    }
    b.box(kit.plain, '#a9804f', 0, 13.92, 0, 3, 0.12, 3);
    b.box(kit.plain, '#e8bd85', 0, 13.85, 0, 3, 0.02, 3, { rx: Math.PI });
    kit.walk(-1.5, 1.5, -1.5, 1.5, 14);
    kit.at(0, 0, 0);
    pad(a[0] - 2.6, base, a[2], 8.6);
  }

  // --- Fondos de las cuadras vecinas ---
  roofs(-12, IN - 11, -FAR, Z_CH - HALF - 9, true);
  roofs(IN + HALF * 2 + 11, FAR, -FAR, Z_CH - HALF - 11, true);
  roofs(IN + HALF * 2 + 11, FAR, -18.4, 18.4, false);
  roofs(IN + HALF * 2 + 11, FAR, Z_ARO + HALF + 11, FAR, true);
  roofs(-IN + 11, IN - 11, Z_ARO + HALF + 11, FAR, true);
  roofs(-FAR, X20 - HALF - 11, Z_ARO + HALF + 11, FAR, true);
  roofs(-57, -47.6, -18, 18.4, false);
  roofs(-66.5, -57, -13, 18.4, false);
  roofs(-FAR, -66.5, -9.5, 18.4, false);

  // Manzanas de fondo: cierran la vista más allá del borde jugable
  for (const [x0, x1, z0, z1, along] of [
    [-3, IN, -100, -FAR, 1], [IN + HALF * 2, 48, -88, -FAR, 1],
    [FAR, 98, -74, Z_CH - HALF, 0], [FAR, 98, -IZ, IZ, 0], [FAR, 98, Z_ARO + HALF, 78, 0],
    [-98, -FAR, Z_ARO + HALF, 78, 0], [-98, -FAR, -2, IZ, 0], [-98, 98, 88, 102, 1],
    [98, 106, -41, -31, 0], [98, 106, 31, 41, 0], [-106, -98, 31, 41, 0], [-104, -88, -20, -4, 0],
  ]) roofs(x0, x1, z0, z1, along === 1, false);

  // Cierres: vallas de obra al final de cada calle; más allá nadie pasa
  for (const [x, z, alongX] of [[X20, 68, 1], [X19, 68, 1], [X19, -68, 1], [68, Z_CH, 0], [68, Z_ARO, 0], [-68, Z_ARO, 0]]) {
    kit.at(x, z, alongX ? 0 : E);
    for (let i = 0; i < 6; i++) b.box(kit.zinc, i % 2 ? '#e8762c' : '#eceae4', -5.5 + i * 2.2, 1.1, 0, 2.16, 2.2, 0.08, { tile: 1.4, ao: 0.7 });
  }
  for (const [x0, x1, z0, z1] of [
    [X20 - HALF, X20 + HALF, 67.9, 90], [X19 - HALF, X19 + HALF, 67.9, 90], [X19 - HALF, X19 + HALF, -90, -67.9],
    [67.9, 90, Z_CH - HALF, Z_CH + HALF], [67.9, 90, Z_ARO - HALF, Z_ARO + HALF], [-90, -67.9, Z_ARO - HALF, Z_ARO + HALF],
    [-90, 90, FAR, 90], [-13, 90, -90, -FAR], [FAR, 90, -90, 90], [-90, -FAR, -4, 90],
  ]) colliders.push({ minX: x0, maxX: x1, minY: 0, maxY: 4, minZ: z0, maxZ: z1, tag: 'water' });

  // ===== 4. Piezas sueltas =====
  const loose = (x: number, z: number, w: number, h: number, d: number, tag: string) => {
    kit.at(0, 0, 0);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: 0, maxY: h, minZ: z - d / 2, maxZ: z + d / 2, tag });
  };
  /** Barricada de sacos de arena, trabados como ladrillos: ocupa justo la caja que frena */
  const sandbags = (x: number, z: number, w: number, d: number, h: number) => {
    loose(x, z, w, h, d, 'sacos');
    const alongX = w > d;
    const [len, deep] = alongX ? [w, d] : [d, w];
    b.floor(kit.plain, '#4a463d', x, 0.078, z, w + 0.3, d + 0.3);
    const rows = Math.round(h / 0.26);
    const n = Math.round(len / 0.62);
    const L = len / n;
    for (let k = 0; k < rows; k++) {
      const odd = k % 2;
      for (let i = 0; i < n + odd; i++) {
        // Las hileras impares llevan medio saco en cada punta
        const half = odd && (i === 0 || i === n);
        const t = odd ? (i === 0 ? L / 4 : i === n ? len - L / 4 : i * L) : (i + 0.5) * L;
        const o = t - len / 2;
        const g = half ? SACK_HALF : SACK;
        const depth = deep * (1 - k * 0.05) + ((i * 7 + k * 3) % 5) * 0.012 - 0.03;
        b.geo(kit.dirt, SACKS[(i * 5 + k * 3 + Math.round(x)) & 3], g(L, depth, h / rows), x + (alongX ? o : 0), (k + 0.5) * (h / rows), z + (alongX ? 0 : o), {
          ry: (alongX ? 0 : E) + (((i * 3 + k) % 3) - 1) * 0.04,
        });
      }
    }
  };
  /** Jaba de madera: tablas claras con las rendijas a la vista */
  const crate = (x: number, z: number, w: number, h: number, d: number, color: string) => {
    loose(x, z, w, h, d, 'cover');
    b.box(kit.plain, '#4b3621', x, h / 2, z, w - 0.06, h - 0.04, d - 0.06, { ao: 0.7, shadow: true });
    for (let k = 0; k < 4; k++) b.box(kit.plain, color, x, (h * (k + 0.5)) / 4, z, w, h / 4 - 0.06, d, { ao: k ? 1 : 0.75 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(kit.plain, '#8a5f33', x + sx * (w / 2 - 0.05), h / 2, z + sz * (d / 2 - 0.05), 0.14, h, 0.14, { ao: 0.75 });
  };

  // Quiosco enrejado en la esquina de la casa naranja
  kit.at(-37.9, -34.9, 0);
  b.box(kit.plain, '#6d5a48', 0, 0.45, 0, 1.9, 0.9, 1.3, { ao: 0.7, shadow: true });
  for (const [c, x] of [['#d8402f', -0.6], ['#f2c230', -0.2], ['#3f9a3a', 0.2], ['#2f86d6', 0.6]] as Array<[string, number]>) b.box(kit.plain, c, x, 1.15, 0, 0.32, 0.5, 0.7);
  for (const [x, z, w, r] of [[0, 0.66, 1.9, 0], [0, -0.66, 1.9, 0], [0.96, 0, 1.3, E], [-0.96, 0, 1.3, E]]) b.decal(kit.atlas, FACADE.cage, x, 1.5, z, w, 1.2, r);
  b.box(kit.zinc, '#d9d3c6', 0, 2.2, 0.1, 2.5, 0.08, 2, { tile: 2, rx: 0.1 });
  kit.sign('CARAMELOS Y COLAS', 0, 1.95, 0.72, 1.8, 0.3);
  kit.solid(-0.95, 0.95, -0.65, 0.65, 2.2, 'building');

  // Autos genéricos, sin placas
  const car = (x: number, z: number, ry: number, color: string, kind: 'sedan' | 'van' | 'suv' = 'sedan') => {
    kit.at(x, z, ry);
    const L = kind === 'van' ? 4.6 : 4.2;
    const top = kind === 'van' ? 1.85 : kind === 'suv' ? 1.7 : 1.42;
    b.box(kit.plain, color, 0, 0.62, 0, 1.75, 0.6, L, { ao: 0.6, shadow: true });
    const cl = kind === 'van' ? 3.6 : kind === 'suv' ? 2.8 : 2.1;
    const cz = kind === 'sedan' ? -0.15 : -0.4;
    b.box(kit.plain, '#232b33', 0, (0.9 + top) / 2, cz, 1.58, top - 0.9, cl);
    b.box(kit.plain, color, 0, top, cz, 1.5, 0.08, cl - 0.35);
    for (const s of [-1, 1]) {
      b.box(kit.plain, '#f3ecc9', s * 0.6, 0.7, L / 2, 0.35, 0.16, 0.06);
      b.box(kit.plain, '#b3271f', s * 0.62, 0.74, -L / 2, 0.3, 0.16, 0.06);
      for (const wz of [-1.3, 1.3]) b.geo(kit.plain, '#1a1b1d', TYRE, s * 0.8, 0.32, wz, { rz: Math.PI / 2 });
    }
    kit.solid(-0.9, 0.9, -L / 2, L / 2, top, 'vehicle');
  };
  car(6, Z_CH + 3.1, E, '#c5262c');
  car(11.5, Z_CH + 3.1, E, '#d5d8da', 'suv');
  car(20, Z_CH + 3.1, -E, '#3f6f96');
  car(54, Z_CH - 3.1, E, '#5d6a58', 'van');
  car(X20 - 3.1, -21, 0, '#2f343a', 'suv');
  car(X20 + 3.1, 2, Math.PI, '#7a1f2a');
  car(X20 + 3.1, -12.5, Math.PI, '#eceae4', 'van');
  car(X20 - 3.1, 12, 0, '#d9b52f');
  car(X19 + 3.1, 4, 0, '#6d7f92');
  car(X19 - 3.1, -14, 0, '#353b42');
  car(X19 + 3.1, -60, 0, '#eceae4', 'van');
  car(-14, Z_ARO - 3.1, E, '#c9ccd0');
  car(10, Z_ARO + 3.1, -E, '#e0b62c');
  car(58, Z_ARO - 3.1, E, '#33383f');

  // Lo que da vida al callejón: camioneta con baranda, tubo de hormigón, sacos, moto, bloques y pérgola
  const put = (t: number, off: number, turn = 0) => kit.at(...inAlley(t, off), TILT + turn);
  const [sx, sz] = inAlley(9, 1.7);
  car(sx, sz, TILT + E, '#34383c', 'suv');
  const [cx, cz] = inAlley(28, 1.7);
  car(cx, cz, TILT + E, '#7a2026');
  for (const s of [-0.8, 0.8]) for (const y of [1.1, 1.35]) b.box(kit.plain, '#1d2024', s, y, -1.15, 0.05, 0.05, 1.8);
  put(22.8, 1.9);
  b.geo(kit.plain, '#a29f95', PIPE, 0, 0.5, 0, { rz: E });
  b.geo(kit.plain, '#b0ada3', PIPE_RIM, -1.1, 0.5, 0, { rz: E });
  kit.solid(-1.3, 1.3, -0.55, 0.55, 1.02, 'cover');
  put(49.2, -1.6);
  for (const [x, y] of [[-0.75, 0.2], [0, 0.2], [0.75, 0.2], [-0.38, 0.55], [0.38, 0.55]]) b.box(kit.plain, '#e5e2d8', x, y, 0, 0.7, 0.36, 0.48);
  kit.solid(-1.1, 1.1, -0.3, 0.3, 0.75, 'cover');
  put(35, -2, E);
  b.box(kit.plain, '#b3262b', 0, 0.66, 0.1, 0.32, 0.36, 0.8);
  b.box(kit.plain, '#1d2024', 0, 0.9, -0.25, 0.3, 0.12, 0.7);
  b.box(kit.plain, '#1d2024', 0, 1.05, 0.5, 0.7, 0.05, 0.05);
  for (const wz of [-0.6, 0.62]) b.geo(kit.plain, '#1a1b1d', TYRE, 0, 0.32, wz, { rz: E });
  put(48, 2.4);
  for (const [x, y, w] of [[0, 0.3, 1.9], [0.2, 0.75, 1.3]]) b.box(kit.block, '#ffffff', x, y, 0, w, 0.5, 0.8, { tile: 1.6, ao: 0.8 });
  kit.solid(-0.95, 0.95, -0.4, 0.4, 1, 'cover');
  put(37.4, -2.3);
  for (const [x, y] of [[-0.3, 0.2], [0.35, 0.2], [0, 0.5]]) b.box(kit.plain, '#dcdad3', x, y, 0, 0.6, 0.32, 0.42);
  put(33.5, ALLEY_HALF + 4);
  for (const x of [-2, 2]) for (const z of [-1.6, 1.6]) b.box(kit.plain, '#8a6b48', x, 7.4, z, 0.14, 2.3, 0.14);
  for (const x of [-2, -1, 0, 1, 2]) b.box(kit.plain, '#96754f', x, 8.6, 0, 0.12, 0.12, 3.8);
  for (const z of [-1.6, 1.6]) b.box(kit.plain, '#8a6b48', 0, 8.48, z, 4.4, 0.12, 0.12);

  // Árboles: almendros de copa ancha
  const tree = (x: number, z: number, s = 1) => {
    kit.at(x, z, rnd() * 6);
    b.geo(kit.plain, '#6b5540', TRUNK, 0, 1.6 * s, 0);
    const g = pick(['#4f7d3a', '#5b8a42', '#456f35']);
    b.geo(kit.leaves, g, CROWN, 0, 3.9 * s, 0, { shadow: false });
    b.geo(kit.leaves, '#6a9a4c', CROWN_S, 1.2, 4.4 * s, 0.5);
    b.geo(kit.leaves, '#3f6732', CROWN_S, -1.1, 3.6 * s, -0.7);
    colliders.push({ minX: x - 0.35, maxX: x + 0.35, minY: 0, maxY: 3.6, minZ: z - 0.35, maxZ: z + 0.35, tag: 'tree' });
  };
  // Los de la cuadra están donde se ven copas en el satélite
  for (const [x, z, s] of [
    [-24.9, -16.5, 1.35], [-10.9, -16.6, 1.1], [0, -16.4, 0.95], [-11.2, 1, 1.15], [8, 12.4, 1.3], [11, 16.4, 1.15], [3.6, 15.6, 1.05],
    [-39.5, -25.5, 0.9], [-26, -57, 1], [-46, -43.5, 0.95], [-10, 41, 1.15],
    [46, 41.2, 1.1], [-46, 30.8, 1.1], [24.8, -49.5, 1.1], // en la vereda
  ]) tree(x, z, s);
  // Esquina de la zona A: arbusto podado en cúpula tras la cerca y techo a cuatro aguas
  kit.at(-21.6, -27.9, 0);
  b.geo(kit.leaves, '#2d5a33', CROWN_S, 0, 1.3, 0, { ry: 0.4 });
  kit.at(-IN + 4.8, -IZ + 4.6, 0);
  b.geo(kit.plain, '#b9bdb8', HIP, 0, 10.6, 0, { ry: Math.PI / 4 });
  // Flores en el callejón y monte junto a la casa ocre
  for (const [t, off] of [[38, 3.3], [39.4, 3.2], [40.8, 3.4], [42.2, 3.2], [29, -2.2]]) {
    put(t, off);
    b.geo(kit.plain, '#4c7a3c', WEED, 0, 0.35, 0, { ry: t });
    for (const k of [-0.4, 0.1, 0.5]) b.box(kit.plain, '#d8558f', k, 0.62, 0.1, 0.12, 0.12, 0.12);
  }

  // Ropa tendida en los patios
  for (const [x, z, len, r] of [[-7, -1.4, 6, 0], [7, 1.2, 6, 0], [-11, 9, 5, E], [-28, -55.4, 6, 0]]) {
    kit.at(x, z, r);
    for (const s of [-1, 1]) b.box(kit.plain, '#7d6a50', (s * len) / 2, 1.05, 0, 0.08, 2.1, 0.08);
    b.box(kit.plain, '#3a3b3d', 0, 2.05, 0, len, 0.02, 0.02);
    for (let i = 0; i < 7; i++) b.box(kit.plain, pick(['#e8e8e8', '#d8558f', '#2f86d6', '#f2c230', '#3f9a3a', '#c5262c']), -len / 2 + 0.6 + i * (len - 1.2) / 6, 1.68, 0, 0.5, 0.7, 0.03);
  }

  // Coberturas: barricadas de sacos de arena en las calles, los patios y la orilla
  for (const [x, z, w, d] of [
    [X20 + 0.6, -24, 2.2, 0.7], [X20 - 1, 22, 2.2, 0.7], [X19 + 1, 20, 2.2, 0.7], [X19 - 1.4, -24, 2.2, 0.7],
    [-4, -36.5, 2.2, 0.7], [-2, Z_ARO, 2.2, 0.7], [44, Z_ARO + 1, 2.2, 0.7],
  ]) sandbags(x, z, w, d, 1.04);
  sandbags(-9, Z_CH + 3.1, 4.4, 0.7, 1.3); // donde estaba el remolque: Chambers no se queda sin cobertura
  for (const [x, z, w, d] of [[-3, -1, 0.5, 3], [10.6, -1.6, 3.6, 0.5], [-11, 13.5, 3, 0.5], [0.8, 11, 0.5, 3], [-22, -57.5, 4, 0.5], [-52, -40, 0.5, 3]]) sandbags(x, z, w, d, 1.3);
  for (const [x, z, w, h, d, c] of [
    [15, -40.9, 1.2, 1.1, 1.1, '#b9763d'], [24.8, -6, 1.1, 1.1, 1.1, '#b9763d'], [-24.8, 20, 1.1, 1.1, 1.1, '#a9804f'], [35.2, 16, 1.1, 1.1, 1.1, '#a9804f'],
    [4.5, -0.4, 1.4, 1.15, 1.4, '#b9763d'], [-31, -57, 1.4, 1, 1.4, '#a9804f'],
  ] as Array<[number, number, number, number, number, string]>) crate(x, z, w, h, d, c);
  // Monte bajo en la orilla y los patios
  kit.at(0, 0, 0);
  for (let i = 0; i < 160; i++) {
    const patio = i % 3 === 0;
    const x = patio ? rnd() * 24 - 12 : -68 + rnd() * 55;
    const z = patio ? rnd() * 35 - 17.5 : shoreAt(x) + 1 + rnd() * 8;
    if (colliders.some((c) => x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5)) continue;
    b.geo(kit.plain, pick(['#7d8f4e', '#65803f', '#93995c']), WEED, x, 0.08, z, { ry: rnd() * 6 });
  }

  // ===== 5. Postes y la maraña de cables =====
  const poles: Array<[number, number]> = [];
  const pole = (x: number, z: number, o: { lamp?: number; box?: boolean; wood?: boolean; paint?: string } = {}) => {
    kit.at(x, z, o.lamp ?? 0);
    b.geo(kit.plain, o.wood ? '#7d6a50' : '#a5a196', POLE, 0, 4.2, 0, { rz: o.wood ? 0.05 : 0 });
    if (!o.wood) b.geo(kit.plain, o.paint ?? '#5b8f86', POLE_BASE, 0, 0.8, 0);
    for (const y of [7.9, 7.2]) b.box(kit.plain, '#4a4741', 0, y, 0, 1.5, 0.09, 0.09);
    if (o.lamp !== undefined) {
      b.box(kit.plain, '#7f7c74', 0, 7.0, 0.9, 0.07, 0.07, 1.8, { rx: -0.16 });
      b.box(kit.plain, '#dcdcd2', 0, 7.18, 1.95, 0.28, 0.12, 0.6);
    }
    if (o.box) b.geo(kit.plain, '#8b9191', TRAFO, 0.42, 6.5, 0.1);
    colliders.push({ minX: x - 0.22, maxX: x + 0.22, minY: 0, maxY: 8, minZ: z - 0.22, maxZ: z + 0.22, tag: 'pole' });
    poles.push([x, z]);
  };
  const cable: number[] = [];
  const wire = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number) => {
    const n = 5;
    for (let i = 0; i < n; i++) {
      for (const t of [i / n, (i + 1) / n]) {
        cable.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), z0 + (z1 - z0) * t);
      }
    }
  };
  const line2 = (pts: Array<[number, number]>, lines = 7) => {
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1];
      const [x1, z1] = pts[i];
      for (let k = 0; k < lines; k++) {
        const y = 7.95 - k * 0.24;
        const off = (k % 3) * 0.35 - 0.35;
        const nx = Math.abs(z1 - z0) > Math.abs(x1 - x0) ? off : 0;
        const nz = nx ? 0 : off;
        wire(x0 + nx, y, z0 + nz, x1 + nx, y - rnd() * 0.15, z1 + nz, 0.25 + rnd() * 0.75);
      }
    }
  };
  const S = HALF - 1.9; // los postes van junto al bordillo
  const pA: [number, number] = [X20 - S, -28.4];
  const chPoles: Array<[number, number]> = [pA, [-19.8, Z_CH - S], [2, Z_CH - S], [X19 - S, Z_CH - S], [48, Z_CH - S], [68, Z_CH - S]];
  const p20: Array<[number, number]> = [[X20 - S, -7], [X20 - S, 14], [X20 - S, Z_ARO - S]];
  const p19: Array<[number, number]> = [[X19 - S, -17], [X19 - S, 3], [X19 - S, Z_ARO - S]];
  const p19n: Array<[number, number]> = [[X19 - S, -57], [X19 - S, -72]];
  const pAlley = ([[9.5, -2.3], [21.6, 2.3], [36.6, 3.3], [47, 3.5]] as Array<[number, number]>).map(([t, off]) => inAlley(t, off));
  const pAro: Array<[number, number]> = [[-70, Z_ARO - S], [-52, Z_ARO - S], [-6.5, Z_ARO - S], [14, Z_ARO - S], [52, Z_ARO - S], [70, Z_ARO - S]];
  chPoles.forEach(([x, z], i) => pole(x, z, { lamp: i ? 0 : E, box: i === 0 || i === 3, paint: i ? '#7fa7c4' : '#2f8a4e' }));
  p20.forEach(([x, z], i) => pole(x, z, { lamp: E, box: i === 2 }));
  p19.forEach(([x, z], i) => pole(x, z, { lamp: E, box: i === 2, paint: '#c9d3d6' }));
  p19n.forEach(([x, z]) => pole(x, z, { lamp: E }));
  pAlley.forEach(([x, z], i) => pole(x, z, { wood: i === 2, paint: '#e0b62c' }));
  pAro.forEach(([x, z]) => pole(x, z, { lamp: 0 }));
  // El poste de la zona A tiene pie de cemento en X; el de la boca del callejón, base amarilla y roja
  kit.at(...pA, 0);
  for (const r of [Math.PI / 4, -Math.PI / 4]) b.box(kit.plain, '#b8b4a8', 0, 0.12, 0, 1.5, 0.24, 0.28, { ry: r });
  kit.at(...pAlley[0], 0);
  b.geo(kit.plain, '#c5262c', POLE_BASE, 0, 0.1, 0);
  line2(chPoles, 9);
  line2([pA, ...p20], 7);
  line2([chPoles[3], ...p19], 8);
  line2([chPoles[3], ...p19n], 6);
  line2([pA, ...pAlley], 6);
  line2([pAro[0], pAro[1], p20[2], pAro[2], pAro[3], p19[2], pAro[4], pAro[5]], 8);
  // Acometidas: de cada poste salen cables a las casas de enfrente
  for (const [px, pz] of poles) {
    for (let k = 0; k < 5; k++) {
      const a = rnd() * Math.PI * 2;
      const len = 8 + rnd() * 5;
      wire(px, 7.4, pz, px + Math.cos(a) * len, 3.6 + rnd() * 2.6, pz + Math.sin(a) * len, 0.4);
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
  group.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: '#25262a' })));

  // Letreros verdes de calle, en los postes de cada esquina
  const corner = (x: number, z: number, y: number, alongX: string, alongZ: string) => {
    kit.at(x, z, 0);
    kit.sign(alongX, 0.95, y, 0, 1.8, 0.45, 0, true);
    kit.sign(alongZ, 0, y - 0.5, 0.95, 1.8, 0.45, E, true);
  };
  corner(...pA, 4.4, 'CHAMBERS', 'CALLE 20');
  corner(...chPoles[3], 4.4, 'CHAMBERS', 'CALLE 19');
  corner(...p20[2], 4.4, 'J. PUIG AROSEMENA', 'CALLE 20');
  corner(...p19[2], 4.4, 'J. PUIG AROSEMENA', 'CALLE 19');
  kit.at(...pAlley[0], TILT);
  kit.sign('CJON. CHAMBERS', 0.95, 3.4, 0.12, 1.9, 0.45, 0, true);

  // Nubes ligeras
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
  for (const [cx, cy, cz, sx] of [[-40, 68, -50, 16], [35, 72, -30, 22], [-10, 66, 48, 18], [60, 70, 35, 15]]) {
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(sx, 2.2, sx * 0.55), cloudMat);
    cloud.position.set(cx, cy, cz);
    group.add(cloud);
  }

  // El monigote de Año Viejo, en media calle: lejos del callejón y con paso a los dos lados
  buildMonigote(group, colliders, X19, Z_ARO, Math.PI);

  b.addTo(group);

  // ===== 6. Puntos de juego =====
  const lootSpawns = [...kit.roofLoot];
  const streetLoot: Array<[number, number]> = [
    inAlley(2), inAlley(8.5, -0.6), inAlley(16), inAlley(25.5, -1), inAlley(32, -1), inAlley(41, 0.5), inAlley(46.5, 0), [-41, -25.6], // el callejón
    [-27, -36], [-31, -31], [-15, -37], [-3, -34], [14, -37], [24, -40.8], [X19, -37], // zona A y Chambers
    [-17.3, -47], [-24, -56], [-40, -47], [-50, -42], // orilla del Estero
    [X20, -13], [X20 + 1, 7], [X20 - 1, 27], [X20, 38], [X20, 56], // la 20
    [X19, -50], [X19 + 1, -64], [X19, -9], [X19 - 1, 10], [X19, 25], [34, 30.5], [35, 41], [X19, 56], // la 19 y zona B
    [-10, 36], [9, 35], [18, 37], [48, 35], [62, 37], [-46, 36], [-62, 35], // Arosemena
    [0, -10], [-7, -2.8], [6, -2], [-11, 7], [2, 7.5], [11, 11], [-5, 16], [0.2, -24], [3.2, 24], [-17, -5.7], [17, 8.3], // patios y pasajes
    [46, -36], [62, -35],
  ];
  for (const [x, z] of streetLoot) lootSpawns.push({ x, y: 0.45, z });
  const spot = ([x, z]: [number, number]) => ({ x, z });

  return {
    group,
    colliders,
    surfaces,
    lootSpawns,
    // Los nombres deben coincidir con los de server/safety.mjs
    missionSpots: [
      { ...spot(inAlley(11)), label: 'Salida del Callejón Chambers' },
      { x: X20 + 1, z: Z_CH + 1, label: 'La 20 y Chambers' },
      { x: X19 - 7.5, z: Z_ARO, label: 'La 19 y Jaime Puig Arosemena' },
      { x: 0, z: 0, label: 'Patio de la Cuadra' },
    ],
    // Bando aliado: sale del callejón. Bando rival: viene de la zona B.
    botSpawns: [
      spot(inAlley(39)), spot(inAlley(43, 0.8)), spot(inAlley(33, -0.6)),
      { x: X19, z: 43 }, { x: 21, z: 36 }, { x: X19, z: 26 }, { x: 41, z: 36 }, { x: X19, z: 54 },
      { x: 50, z: 37 }, { x: 36, z: 34 }, { x: 12, z: 36 },
    ],
    vehicleSpawns: [
      { ...spot(inAlley(4, 0)), rotY: TILT + E, kind: 'tricimoto' },
      { x: X20, z: 16, rotY: Math.PI, kind: 'tricimoto' },
      { x: X19, z: -44, rotY: 0, kind: 'tricimoto' },
      { x: X19 + 3.2, z: 48, rotY: Math.PI, kind: 'moto' },
      // Una moto por zona: la A también sale rodando
      { x: X20 + 1, z: -16, rotY: 0, kind: 'moto' },
    ],
    pois: [
      { name: 'A', x: X20, z: Z_CH },
      { name: 'B', x: X19, z: Z_ARO },
      { name: 'CALLEJÓN', x: -60, z: -10 },
      { name: 'ESTERO', x: -46, z: -62 },
    ],
    buildingsForMinimap: kit.minimap,
    minimapBase: { roads, shore: SHORE },
    waterMesh,
    ziplines,
  };
}

/** Saco lleno: seis lados, barriga ancha y puntas cosidas (24 triángulos) */
const sack = (squeeze: number) => {
  const base = new THREE.SphereGeometry(0.5, 6, 3).rotateY(Math.PI / 6).rotateZ(Math.PI / 2);
  const p = base.attributes.position;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.45) p.setXYZ(i, Math.sign(p.getX(i)) * 0.36, p.getY(i) * 1.22, p.getZ(i) * 1.15);
  base.computeVertexNormals();
  const cache = new Map<string, THREE.BufferGeometry>();
  return (l: number, d: number, h: number) => {
    const key = `${l},${d.toFixed(2)},${h}`;
    let g = cache.get(key);
    if (!g) cache.set(key, (g = base.clone().scale(l * squeeze, h * 1.08, d)));
    return g;
  };
};
const SACK = sack(1.04);
const SACK_HALF = sack(0.52);
const SACKS = ['#efe6d2', '#e0d5bd', '#f6eedc', '#d3c7ae'];
const ROCK = new THREE.DodecahedronGeometry(0.42, 0);
const WEED = new THREE.IcosahedronGeometry(0.55, 0).scale(1.3, 0.45, 1);
const ROOT = new THREE.CylinderGeometry(0.06, 0.1, 1.8, 4);
const CROWN = new THREE.IcosahedronGeometry(1.9, 0).scale(1.1, 0.72, 1.1);
const CROWN_S = new THREE.IcosahedronGeometry(1.25, 0).scale(1.1, 0.75, 1.1);
const TRUNK = new THREE.CylinderGeometry(0.17, 0.28, 3.2, 6);
const LID = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 10);
const WHEEL = new THREE.CylinderGeometry(0.48, 0.48, 0.3, 10);
const PIPE = new THREE.CylinderGeometry(0.48, 0.48, 2.4, 12);
const PIPE_RIM = new THREE.CylinderGeometry(0.57, 0.57, 0.4, 12);
const TYRE = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 9);
const POLE = new THREE.CylinderGeometry(0.12, 0.19, 8.4, 6);
const POLE_BASE = new THREE.CylinderGeometry(0.2, 0.21, 1.6, 6);
const TRAFO = new THREE.CylinderGeometry(0.28, 0.28, 0.85, 8);
const HIP = new THREE.ConeGeometry(7.4, 2.2, 4);
const PAD = new THREE.CylinderGeometry(0.95, 1.05, 0.34, 14);
const PAD_TOP = new THREE.CylinderGeometry(0.72, 0.72, 0.06, 14);
const PAD_DOT = new THREE.CylinderGeometry(0.3, 0.3, 0.06, 10);
const BIG_TANK = new THREE.CylinderGeometry(0.95, 0.8, 2.3, 12);
const TANK_BAND = new THREE.CylinderGeometry(0.98, 0.95, 0.3, 12);

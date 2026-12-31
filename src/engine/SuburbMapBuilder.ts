import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, PoiLabel, WalkableSurface } from '../types/game';
import { esteroTexture, FACADE, seeded, SignDef } from './BarrioTextures';
import { ANGLE, BarrioKit, Facing, House } from './HouseBuilder';
import type { VehicleKind } from './VehicleSystem';

/*
 * SECTOR REAL: calles 19 y 20 con Chambers, Suburbio de Guayaquil.
 *
 * Trazado tomado de OpenStreetMap (© colaboradores de OpenStreetMap, ODbL), a escala ~72 %:
 *   Chambers x La 20  -2.21198, -79.91964   ->  (-34, 0)
 *   Chambers x La 19  -2.21254, -79.91902   ->  ( 34, 0)
 *   Jaime Puig Arosemena, la paralela       ->  z = 78
 * Giro: +X va al sureste por Chambers y -Z al noreste, hacia el Estero Salado.
 * La 20 termina en Chambers (T). La 19 la cruza y muere cerca del Estero.
 * Pasando la 20, Chambers se angosta, pierde el asfalto y se desvía: es el callejón.
 *
 * Fachadas inspiradas en lo que se ve desde la calle. Nombres de negocios inventados.
 * Para jugar se añadieron: pasajes entre casas, cancha en el patio central y muelle.
 */

export interface MinimapBase {
  roads: Array<{ x: number; z: number; w: number; d: number; rot?: number }>;
  /** Orilla del Estero: el agua queda hacia -Z */
  shore: Array<[number, number]>;
  court: { x: number; z: number; w: number; d: number };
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
  buildingsForMinimap: Array<{ x: number; z: number; w: number; d: number; color: string }>;
  minimapBase: MinimapBase;
  waterMesh: THREE.Mesh;
}

const X20 = -34;
const X19 = 34;
const Z_ARO = 78;
const HALF = 6.6; // del eje de la calle a la fachada
const ROAD = 8.4;
const N_LINE = -HALF;
const S_LINE = HALF;
const EDGE = MAP_HALF_SIZE;

/** Orilla del Estero: casi toca Chambers a la altura de la 20 y se aleja hacia la 19 */
const SHORE: Array<[number, number]> = [
  [-112, 4], [-96, 0], [-80, -7], [-62, -15], [-46, -23], [-34, -29], [-18, -36], [0, -45],
  [16, -57], [28, -68], [44, -74], [70, -78], [112, -84],
];

/** Eje del callejón: se desvía de Chambers unos 16° hacia adentro */
const alleyZ = (x: number): number => Math.max(0, (-44 - x) * 0.29);

const SIGNS: SignDef[] = [
  { text: 'CALLE 20', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CALLE 19', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CHAMBERS', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'J. PUIG AROSEMENA', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'CJON. CHAMBERS', bg: '#1f6b43', fg: '#ffffff' },
  { text: 'TIENDA LA 20', bg: '#c8232c', fg: '#ffe96b' },
  { text: 'DESPENSA LA 19', bg: '#1746a2', fg: '#ffffff' },
  { text: 'BAZAR CHAMBERS', bg: '#f2c230', fg: '#1d1d1d' },
  { text: 'PANADERIA', bg: '#8a4a1d', fg: '#ffe9c9' },
  { text: 'ENCEBOLLADOS', bg: '#0f7f9c', fg: '#ffffff' },
  { text: 'PELUQUERIA', bg: '#b0246c', fg: '#ffffff' },
  { text: 'FERRETERIA', bg: '#e0641b', fg: '#ffffff' },
  { text: 'CYBER LA 20', bg: '#26324f', fg: '#7be0ff' },
  { text: 'JUGOS Y BATIDOS', bg: '#3f9a3a', fg: '#fff7c2' },
  { text: 'TALLER DE MOTOS', bg: '#2c2c2c', fg: '#ffb020' },
  { text: 'BIENVENIDOS AL BARRIO', bg: '#2f8fd0', fg: '#ffffff' },
];

const PASTEL = ['#e9dcc0', '#dcb7c9', '#9fd0b4', '#e8c65f', '#e2946f', '#8fb9d8', '#cfcabd', '#5fb7ad', '#d98fa6', 'block', 'block', 'block'];

type Row = Array<House | number>;

export function buildSuburbMap(): MapBuildResult {
  const group = new THREE.Group();
  const kit = new BarrioKit(SIGNS);
  const { batch: b, colliders, surfaces } = kit;
  const rnd = seeded(2019);
  const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)];

  // ===== 1. Suelo y Estero Salado =====
  kit.at(0, 0, 0);
  b.floor(kit.dirt, '#cdcec4', 0, 0, 8, 260, 230, 9);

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

  // El agua no se pisa, salvo por el muelle
  const DOCK = { x0: 1, x1: 6, end: -66 };
  const waterBox = (x0: number, x1: number, maxZ: number) =>
    colliders.push({ minX: x0, maxX: x1, minY: 0, maxY: 4, minZ: -150, maxZ, tag: 'water' });
  for (let x = -99; x < 99; x += 5) {
    if (x === 1) {
      waterBox(x, x + 5, DOCK.end);
      continue;
    }
    waterBox(x, x + 5, Math.min(shoreAt(x), shoreAt(x + 5)));
  }

  waterBox(13, 27.2, -61.5); // rincón sin salida detrás de las casas de la 19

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
    b.geo(kit.plain, pick(['#3f6b35', '#4c7a3c', '#35602f']), CROWN, x, 2.1 * s, z, { ry: rnd() * 6 });
    b.geo(kit.plain, '#5a8a45', CROWN_S, x + 0.9 * s, 2.6 * s, z + 0.5, { ry: rnd() * 6 });
  };
  for (let x = -92; x < 94; x += 6.5) {
    if (x > -3 && x < 10) continue;
    mangrove(x + rnd() * 3, shoreAt(x) - 0.9 - rnd() * 1.6, 0.8 + rnd() * 0.5);
  }

  // Orilla de enfrente (La Chala): solo se ve de lejos
  for (let x = -104; x < 106; x += 8.4) {
    const z = -84 - (x + 104) * 0.17 - rnd() * 4;
    const h = 3.1 * (1 + Math.floor(rnd() * 2.6));
    b.box(kit.block, '#ffffff', x, h / 2, z - 5, 8.2, h, 8, { tile: 2.6 });
    const c = pick(PASTEL);
    if (c !== 'block') b.box(kit.paint, c, x, h / 2, z - 0.96, 8.2, h, 0.1, { tile: 3 });
    b.box(kit.zinc, '#c9cdca', x, h + 0.2, z - 5, 8.5, 0.12, 8.8, { tile: 2.4, rx: -0.05 });
    b.decal(kit.atlas, FACADE.window, x - 1.8, h - 1.4, z - 0.88, 1.4, 1.2);
    b.decal(kit.atlas, FACADE.window, x + 1.8, h - 1.4, z - 0.88, 1.4, 1.2);
    if (rnd() < 0.5) mangrove(x + 3, z + 2.2, 1.1);
  }
  b.floor(kit.dirt, '#8c8370', 0, 0.09, -122, 240, 46, 9, 0.17);

  // Muelle de madera
  const shoreDock = shoreAt(3.5) + 4;
  for (let z = shoreDock; z > DOCK.end; z -= 2.5) {
    b.box(kit.plain, z % 5 < 2.5 ? '#9b8463' : '#8a7455', 3.5, 0.42, z - 1.22, 4.8, 0.14, 2.42);
    for (const px of [1.2, 5.8]) b.box(kit.plain, '#5d4a35', px, 0.75, z - 1.2, 0.16, 1.5, 0.16);
  }
  surfaces.push({ minX: 1, maxX: 6, minZ: DOCK.end - 0.5, maxZ: shoreDock, y: 0.5 });
  colliders.push({ minX: 1, maxX: 6, minY: 0, maxY: 1.6, minZ: DOCK.end - 0.2, maxZ: DOCK.end + 0.2, tag: 'cover' });
  b.box(kit.plain, '#5d4a35', 3.5, 1.2, DOCK.end, 4.8, 0.12, 0.12);
  // Canoa amarrada
  b.box(kit.plain, '#2c74a8', 8.6, 0.35, -58, 1.3, 0.5, 5, { ry: 0.15 });
  b.box(kit.plain, '#e7dfc8', 8.6, 0.62, -58, 1.0, 0.06, 4.6, { ry: 0.15 });

  // ===== 2. Calles =====
  const roads: MinimapBase['roads'] = [];
  const street = (x: number, z: number, w: number, d: number, y: number) => {
    const alongX = w > d;
    kit.at(0, 0, 0);
    b.floor(kit.sidewalk, '#ffffff', x, y - 0.012, z, w + (alongX ? 0 : HALF * 2 - ROAD), d + (alongX ? HALF * 2 - ROAD : 0), 1.6);
    b.floor(kit.asphalt, '#d2d2d2', x, y, z, w, d, 8);
    roads.push({ x, z, w, d });
  };
  street(33, 0, 150, ROAD, 0.045); // Chambers
  street(X20, 48, ROAD, 104, 0.049); // La 20, desde Chambers
  street(X19, 22, ROAD, 156, 0.053); // La 19, cruza hacia el Estero
  street(0, Z_ARO, 224, ROAD, 0.057); // Jaime Puig Arosemena
  // El callejón: tierra y cascajo, con restos de asfalto
  const aLen = 70;
  const aRot = Math.atan(0.29);
  b.floor(kit.dirt, '#c9beaa', -44 - (aLen / 2) * Math.cos(aRot), 0.04, (aLen / 2) * Math.sin(aRot), aLen, 8, 6, aRot);
  for (const [x, z, w, d, a] of [[-43.4, 0.2, 3.6, 7.2, 0.12], [-46.6, 1.2, 2.6, 4.4, 0.5], [-49.4, 0.4, 2.2, 1.8, 0.9], [-52.6, 3.2, 1.6, 1.2, 0.3]]) {
    b.floor(kit.asphalt, '#b9b4a8', x, 0.05, z, w, d, 8, a);
  }
  roads.push({ x: -44 - (aLen / 2) * Math.cos(aRot), z: (aLen / 2) * Math.sin(aRot), w: aLen, d: 6, rot: aRot });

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
  const gapX = [[-42, X20 - R], [X20 + R, X19 - R], [X19 + R, 108]];
  curb(-42, X19 - R, -R, -R);
  curb(X19 + R, 108, -R, -R);
  for (const [x0, x1] of gapX) curb(x0, x1, R, R);
  for (const x of [X20 - R, X20 + R, X19 - R, X19 + R]) curb(x, x, R, Z_ARO - R);
  for (const x of [X19 - R, X19 + R]) curb(x, x, -56, -R);
  for (const z of [Z_ARO - R, Z_ARO + R]) for (const [x0, x1] of [[-108, X20 - R], [X20 + R, X19 - R], [X19 + R, 108]]) curb(x0, x1, z, z);
  for (const [x, z] of [[-20, 1], [8, -1.5], [X19, 14], [X19, -30], [X20 + 1, 30], [X20, 74], [X19 - 1, 76]]) {
    b.box(kit.plain, '#8f8a80', x, 0.03, z, 1.3, 0.09, 1.3, { ry: 0.6 });
    b.geo(kit.plain, '#55524c', LID, x, 0.075, z);
  }
  // Pasos cebra gastados: están en Arosemena, no en Chambers
  for (const cx of [X20, X19]) {
    for (let i = -3; i <= 3; i++) {
      for (const s of [-1, 1]) {
        b.floor(kit.plain, '#b9b9b4', cx + i * 1.15, 0.072, Z_ARO + s * (R + 1.6), 0.55, 2.6);
        b.floor(kit.plain, '#b9b9b4', cx + s * (R + 1.6), 0.072, Z_ARO + i * 1.15, 2.6, 0.55);
      }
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
  /** Casas de relleno, con las mismas piezas que las de las tres calles principales */
  const filler = (from: number, to: number, alleys: number[] = []): Row => {
    const n = Math.round((to - from - alleys.length * 3) / 8.2);
    const w = (to - from - alleys.length * 3) / n;
    const out: Row = [];
    for (let i = 0; i < n; i++) {
      if (alleys.includes(i)) out.push(3);
      const f = 1 + Math.floor(rnd() * 2.25);
      const porch = f < 3 && rnd() < 0.4 ? pick<House['porch']>(['cage', 'cage', 'fence']) : undefined;
      out.push({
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
      });
    }
    return out;
  };

  // --- Chambers, lado del Estero: frente a la 20 y hasta la 19 ---
  row('s', N_LINE, -49.5, 11, [
    { w: 5, f: 1, c: '#c93b8c', g: 'dw', roof: 'zinc', base: '#8e2a66' },
    { w: 6.5, f: 1, c: '#5b82b8', g: 'wd', lattice: true, base: '#46668f' },
    { w: 9, f: 2, c: '#d8cbb4', c2: 'block', g: 'kaa', u: 'BdB', stairs: true, dish: true },
    { w: 7.5, f: 1, c: '#d3b3cb', g: 'wdw', lattice: true, dish: true },
    { w: 8, f: 1, c: '#a7a498', g: 'gss', roof: 'slab' },
    { w: 7, f: 1, c: '#d98468', g: 'Dww', base: '#b8674e' },
    3,
    { w: 7.5, f: 3, c: 'block', c2: 'block', g: 'gd', u: 'w-w', over: 0.9, balcony: true, tank: true },
    { w: 7, f: 2, c: '#b8d98f', c2: '#cbe3a4', g: 'sd', u: 'ww', sign: 'BAZAR CHAMBERS', awning: '#e9c84f', over: 0.8 },
    { w: 7, f: 1, c: '#e6dfcf', g: 'dw', roof: 'zinc' },
    { w: 9.4, f: 1, c: '#d9a65a', g: 'wdw', porch: 'cage', pc: '#d9a24c', corner: 1 },
  ]);
  // --- Chambers, lado de Arosemena, entre la 20 y la 19 ---
  row('n', S_LINE, X20 + HALF, 12, [
    { w: 11, f: 3, c: '#e9d5a4', g: 'wDwg', u: 'w-w', porch: 'fence', pc: '#cdb48c', balcony: true, over: 1.2, corner: -1 },
    { w: 8, f: 1, c: '#f0eee6', g: 'ada', base: 'stone', roof: 'zinc' },
    { w: 9, f: 2, c: '#eceae2', c2: 'block', g: 'wgw', u: 'w-w', base: 'stone', roof: 'zinc' },
    3,
    { w: 7, f: 3, c: '#df9a8c', c2: '#e6c35c', g: 'dw', u: 'Ba', over: 0.8, tank: true },
    { w: 7, f: 2, c: '#cf6a40', c2: '#e8c25a', g: 'ks', u: 'aa', balcony: true, dish: true },
    { w: 9.8, f: 2, c: '#cdc8bb', c2: '#e6cf9c', g: '-d-', u: 'aa', roof: 'slab', dish: true, base: '#8f8a7d', corner: 1 },
  ]);
  // --- Chambers al este de la 19 ---
  row('s', N_LINE, X19 + HALF, 11, [
    { w: 8, f: 1, c: '#6db7e2', g: '-w-', corner: -1 },
    { w: 10, f: 1, c: '#a8293f', g: 'adw', porch: 'fence', pc: '#b5b0a2', roof: 'tile' },
    { w: 7, f: 2, c: '#c9e39b', g: 'dw', u: 'ww', over: 0.7, dish: true },
    { w: 8, f: 2, c: 'block', g: 'gd', u: 'ww', tank: true, roof: 'rebar' },
    3,
    { w: 7, f: 1, c: '#d9c7a2', g: 'wd', porch: 'cage', pc: '#b98a6c' },
    { w: 6, f: 2, c: '#e8ddc2', g: 'sd', u: 'BB', balcony: true },
    { w: 9.4, f: 1, c: '#8fcab0', g: 'wdg' },
  ]);
  row('n', S_LINE, X19 + HALF, 12, [
    { w: 11, f: 1, c: '#c08a78', g: 'wkw', porch: 'cage', pc: '#e8bfa8', corner: -1 },
    { w: 8, f: 2, c: '#dba7a4', g: 'gd', u: 'BB', over: 0.9 },
    { w: 8, f: 2, c: '#c9c2b2', c2: 'block', g: 'dg', u: 'w-', tank: true },
    3,
    { w: 8, f: 1, c: '#d8c9ad', g: 'wdw', lattice: true },
    { w: 9, f: 2, c: '#58b3ab', c2: '#e9e2cf', g: 'ksd', u: 'wdw', stairs: true },
    { w: 8.4, f: 1, c: '#ecca62', g: 'dww' },
  ]);

  // --- La 19 hacia el Estero ---
  row('e', X19 - HALF, -62, 11, [
    { w: 5.4, f: 2, c: 'block', g: 'dw', u: 'w', tank: true },
    { w: 6, f: 1, c: '#8f7bbd', g: 'wd' },
    { w: 8, f: 1, c: '#c9a98a', g: 'wdw', porch: 'cage', pc: '#a9785a' },
    { w: 10, f: 1, c: '#e8e2d2', g: 'wwdw', roof: 'slab' },
    { w: 14, f: 3, c: '#ecebe6', g: '-g-d', u: 'w--w', roof: 'zinc' },
  ]);
  row('w', X19 + HALF, -62, 11, [
    { w: 8, f: 1, c: '#e2d6ba', g: 'wd' },
    { w: 11.4, f: 2, c: 'block', g: 'g-d', u: 'ww-', roof: 'rebar' },
    3,
    { w: 12, f: 1, c: '#dcc06b', g: 'wDwD', porch: 'fence', pc: '#cfc9bb', roof: 'zinc', base: '#8a3f35' },
    { w: 9, f: 2, c: '#d6d1c4', c2: 'block', g: 'dg', u: 'w-w', dish: true },
  ]);
  row('s', -62, X19 - HALF, 6, [
    { w: 6, f: 2, c: '#c8c3b7', c2: 'block', g: 'dw', u: 'w', over: 0.7 },
    3,
    { w: 4.2, f: 1, c: '#b23b34', g: 'g', roof: 'slab' },
  ]);

  // --- La 19 entre Chambers y Arosemena ---
  row('e', X19 - HALF, S_LINE + 12, 11, [
    { w: 9, f: 2, c: '#8fd8a8', c2: '#a9e2bc', g: 'kwd', u: 'wdw', stairs: true },
    { w: 7.5, f: 2, c: '#c7c1b3', g: 'gw', u: 'ww', over: 0.8, sign: 'PELUQUERIA' },
    { w: 7.3, f: 1, c: 'block', g: 'wdw', porch: 'cage', pc: '#c9c2b0' },
    3,
    { w: 7, f: 2, c: '#eadcb8', g: 'sd', u: 'aa', balcony: true, sign: 'DESPENSA LA 19', awning: '#d9534a' },
    { w: 8, f: 3, c: '#b4b0a5', c2: 'block', g: 'gd', u: 'ww', roof: 'rebar' },
  ]);
  row('w', X19 + HALF, S_LINE + 12, 11, [
    { w: 9, f: 3, c: '#e9e4d6', c2: 'block', g: 'w-w', u: 'w-w', tank: true, dish: true },
    { w: 9, f: 1, c: '#dfcfaa', g: 'lOl', base: 'stone', roof: 'tile' },
    { w: 8, f: 2, c: '#e7b8ae', g: 'wdw', u: 'wB', porch: 'fence', pc: '#2f3338' },
    3,
    { w: 7, f: 1, c: '#b8b3a7', g: 'gs', sign: 'TALLER DE MOTOS', roof: 'slab' },
    { w: 9, f: 2, c: '#9fdac0', c2: '#d7efe2', g: 'dwk', u: 'wdw', stairs: true },
    { w: 7.8, f: 1, c: '#57bdb8', g: 'wdw', porch: 'cage', pc: '#7fd0ca', roof: 'tile', base: '#d8849a', corner: 1 },
  ]);

  // --- La 20 entre Chambers y Arosemena ---
  row('w', X20 + HALF, S_LINE + 12, 11, [
    { w: 8, f: 2, c: '#e2d5b6', g: 'gdw', u: 'ww', over: 0.9, tank: true },
    { w: 9, f: 1, c: '#cfa9b4', g: 'dwk', stairs: true },
    { w: 6, f: 2, c: '#e39aae', g: 'dw', u: 'ww', balcony: true },
    3,
    { w: 7.8, f: 1, c: '#6cc3bd', g: 'sdw', sign: 'PANADERIA', awning: '#f0e2c0' },
    { w: 8, f: 2, c: 'block', g: 'gd', u: 'w-w', dish: true },
  ]);
  row('e', X20 - HALF, 17, 11, [
    { w: 9, f: 1, c: 'block', g: '-w-', roof: 'slab' },
    { w: 8, f: 1, c: '#5fc4bd', g: 'wdw', sign: 'TIENDA LA 20', awning: '#3f9f98' },
    { w: 7.5, f: 2, c: '#e56a7e', g: 'dw', u: 'ww', over: 0.7 },
    3,
    { w: 9, f: 4, c: '#1f8f72', c2: '#3fae93', g: 'lOl', u: 'BwB', balcony: true, roof: 'slab', corner: 1 },
    { w: 8, f: 2, c: '#d8c3b0', c2: '#e8dcc4', g: 'kd', u: 'dw', stairs: true, tank: true },
    { w: 9.9, f: 2, c: '#ee7b2d', c2: '#dfd0ae', g: 'llg', u: 'w-w', corner: 1, roof: 'zinc' },
  ]);

  // --- Jaime Puig Arosemena ---
  row('s', Z_ARO - HALF, X20 + HALF, 11, [
    { w: 10, f: 2, c: '#ecebe4', g: 'gww', u: 'dw', balcony: true, over: 0.8, corner: -1 },
    { w: 7, f: 1, c: '#5fc0c4', g: 'wdw', roof: 'tile' },
    { w: 8, f: 2, c: '#c7c1b3', c2: 'block', g: 'sd', u: 'ww', sign: 'FERRETERIA' },
    3,
    { w: 8, f: 1, c: '#e8dcbc', g: 'wdg', porch: 'cage', pc: '#b9c9a0' },
    { w: 8, f: 2, c: '#dfa6b6', g: 'dww', u: 'wdw', stairs: true },
    { w: 10.8, f: 2, c: '#2443a8', c2: 'block', g: 'sks', u: 'B-B', sign: 'CYBER LA 20', corner: 1 },
  ]);
  row('s', Z_ARO - HALF, -EDGE - 8, 11, filler(-EDGE - 8, X20 - HALF - 11, [3]));
  row('s', Z_ARO - HALF, X19 + HALF + 11, 11, filler(X19 + HALF + 11, EDGE + 8, [2]));
  row('n', Z_ARO + HALF, -EDGE - 8, 11, filler(-EDGE - 8, X20 - HALF));
  row('n', Z_ARO + HALF, X20 + HALF, 11, filler(X20 + HALF, X19 - HALF));
  row('n', Z_ARO + HALF, X19 + HALF, 11, filler(X19 + HALF, EDGE + 8));

  // --- El callejón Chambers: casas bajas, cada una un poco corrida respecto a la otra ---
  const alley = (side: 1 | -1, start: number, depth: number, items: Row) => {
    let x = start;
    for (const it of items) {
      if (typeof it === 'number') {
        x -= it;
        continue;
      }
      const c = x - it.w / 2;
      kit.house(it, c, alleyZ(c) + side * 4.6, side > 0 ? 'n' : 's', depth);
      x -= it.w;
    }
  };
  alley(-1, -49.5, 8.5, [
    { w: 9, f: 2, c: '#ea7a2c', c2: '#e88b45', g: 'wd', u: 'wd', stairs: true },
    { w: 6, f: 2, c: '#9fd6ea', g: 'dw', u: 'B', balcony: true, tank: true },
    { w: 7, f: 1, c: '#e2a27a', g: 'Bd', roof: 'zinc' },
    { w: 7, f: 1, c: '#ead884', g: 'wD', roof: 'zinc' },
    { w: 7, f: 1, c: '#cbb0d6', g: 'wdw', base: 'stone' },
    { w: 7.5, f: 1, c: '#dcae45', g: 'dww' },
    { w: 8, f: 2, c: 'block', g: 'gd', u: 'w-', roof: 'rebar' },
  ]);
  alley(1, -57, 9, [
    { w: 8, f: 2, c: 'block', g: 'kw', u: 'dw', balcony: true, roof: 'slab' },
    { w: 7.5, f: 1, c: '#6fc3b4', g: 'wdw', porch: 'picket' },
    4.5,
    { w: 8, f: 1, c: '#de8f74', g: 'wd', lattice: true },
    { w: 8.5, f: 2, c: '#c9c3b5', c2: 'block', g: 'gd', u: 'ww', tank: true },
  ]);

  // Manzanas de fondo: cierran la vista más allá del borde jugable
  kit.at(0, 0, 0);
  const backdrop = (x: number, z: number, w: number, d: number) => {
    const h = 3.1 * (1 + Math.floor(rnd() * 2.5));
    const c = pick(PASTEL);
    b.box(c === 'block' ? kit.block : kit.paint, c === 'block' ? '#ffffff' : c, x, h / 2, z, w, h, d, { tile: 2.8 });
    b.box(kit.zinc, '#c4c9c8', x, h + 0.15, z, w + 0.5, 0.1, d + 0.5, { tile: 2.4, rx: 0.04 });
  };
  for (let z = -70; z < 116; z += 9) {
    if (Math.abs(z) > 10 && Math.abs(z - Z_ARO) > 10) backdrop(110, z, 11, 8.8);
    if (z > 34 && Math.abs(z - Z_ARO) > 10) backdrop(-110, z, 11, 8.8);
  }
  backdrop(-108, 22, 8, 12);
  for (let x = -100; x < 104; x += 9) if (Math.abs(x - X20) > 9 && Math.abs(x - X19) > 9) backdrop(x, 104, 8.8, 9);

  // ===== 4. Piezas sueltas =====
  const crate = (x: number, z: number, w: number, h: number, d: number, color: string, mat: THREE.Material = kit.plain) => {
    kit.at(0, 0, 0);
    b.box(mat, color, x, h / 2, z, w, h, d, { tile: 2.6, ao: 0.75, shadow: true });
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: 0, maxY: h, minZ: z - d / 2, maxZ: z + d / 2, tag: 'cover' });
  };

  // Remolque celeste y blanco de la esquina de la 20 y Chambers
  kit.at(-20.5, 2.55, 0);
  for (let i = 0; i < 5; i++) b.box(kit.plain, i % 2 ? '#eef2f4' : '#2f86d6', 0, 1.32 + i * 0.5, 0, 10.5, 0.5, 2.3, { shadow: i === 4 });
  b.box(kit.plain, '#4f565b', 0, 3.86, 0, 10.8, 0.12, 2.6);
  b.box(kit.plain, '#20242a', 0, 0.98, 0, 10.5, 0.2, 1.7);
  for (let i = 0; i < 5; i++) b.decal(kit.atlas, FACADE.star, -3 + i * 1.5, 2.32, -1.17, 0.42, 0.42, Math.PI);
  kit.sign('BIENVENIDOS AL BARRIO', 0, 2.82, -1.18, 4.2, 0.46, Math.PI);
  for (const wx of [-4, -3, 3.6]) for (const wz of [-0.9, 0.9]) b.geo(kit.plain, '#1b1c1e', WHEEL, wx, 0.48, wz, { rx: Math.PI / 2 });
  kit.solid(-5.25, 5.25, -1.15, 1.15, 3.9, 'vehicle');

  // Quiosco de la esquina de enfrente, con su patio de parqueo
  kit.at(-45, 9.5, 0);
  b.floor(kit.sidewalk, '#b9b2a4', -2.5, 0.05, 1.8, 14, 11.5, 1.6);
  b.box(kit.plain, '#5e4634', 0, 1.15, 0, 3.4, 2.3, 2.2, { ao: 0.7, shadow: true });
  b.decal(kit.atlas, FACADE.mural, 0, 1.2, -1.13, 2.6, 1.3, Math.PI);
  b.box(kit.zinc, '#e8dcc8', 0, 2.42, -0.5, 4.2, 0.08, 3.6, { tile: 2, rx: 0.08 });
  kit.sign('JUGOS Y BATIDOS', 0, 2.1, -1.2, 3, 0.5, Math.PI);
  kit.solid(-1.7, 1.7, -1.1, 1.1, 2.4, 'building');

  // Carretilla de comida en Chambers y mesas junto a la 19
  kit.at(23, -4.9, 0);
  b.box(kit.plain, '#e9e4d8', 0, 0.75, 0, 2, 0.9, 0.9);
  b.geo(kit.plain, '#e2483d', UMBRELLA, 0, 2.35, 0);
  b.box(kit.plain, '#8d8a81', 0, 1.5, 0, 0.06, 1.5, 0.06);
  kit.sign('ENCEBOLLADOS', 0, 0.78, 0.47, 1.8, 0.4);
  kit.solid(-1, 1, -0.45, 0.45, 1.2, 'cover');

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
  const E = Math.PI / 2;
  car(-3.5, 3.1, E, '#c5262c');
  car(2, 3.1, E, '#7c1f2b');
  car(-9.5, 3.1, -E, '#8d2230');
  car(60, -3.1, E, '#c23a35');
  car(72, 3.1, E, '#2f3a49');
  car(X19 - 3.1, -14, 0, '#eceae4', 'van');
  car(X19 - 3.1, -20.5, 0, '#28303c');
  car(X20 + 3.1, 22, Math.PI, '#c9ccd0', 'suv');
  car(X20 + 3.1, 28, Math.PI, '#33383f');
  car(X20 - 3.1, 55, 0, '#d9b52f');
  car(X19 + 3.1, 48, 0, '#a82a2a');
  car(X19 - 3.1, 40, 0, '#353b42');
  car(-20, Z_ARO - 3, E, '#b9ac8c', 'suv');
  car(14, Z_ARO + 3, -E, '#e0b62c');
  car(-49, 14.5, 0, '#4d555c', 'suv');

  // Lo que da vida al callejón: camioneta con baranda, tubo de hormigón, sacos, moto y pérgola en la terraza
  car(-62, alleyZ(-62) + 2.9, E, '#7a2026');
  for (const s of [-0.8, 0.8]) for (const y of [1.1, 1.35]) b.box(kit.plain, '#1d2024', s, y, -1.15, 0.05, 0.05, 1.8);
  kit.at(-53.5, 6, 0);
  b.geo(kit.plain, '#a29f95', PIPE, 0, 0.5, 0, { rz: E });
  b.geo(kit.plain, '#b0ada3', PIPE_RIM, -1.1, 0.5, 0, { rz: E });
  kit.solid(-1.3, 1.3, -0.55, 0.55, 1.02, 'cover');
  kit.at(-88.5, alleyZ(-89) - 3.9, 0);
  for (const [x, y] of [[-0.75, 0.2], [0, 0.2], [0.75, 0.2], [-0.38, 0.55], [0.38, 0.55]]) b.box(kit.plain, '#e5e2d8', x, y, 0, 0.7, 0.36, 0.48);
  kit.solid(-1.1, 1.1, -0.3, 0.3, 0.75, 'cover');
  kit.at(-84.8, alleyZ(-85) - 3.7, 0.5);
  b.box(kit.plain, '#b3262b', 0, 0.66, 0.1, 0.32, 0.36, 0.8);
  b.box(kit.plain, '#1d2024', 0, 0.9, -0.25, 0.3, 0.12, 0.7);
  b.box(kit.plain, '#1d2024', 0, 1.05, 0.5, 0.7, 0.05, 0.05);
  for (const wz of [-0.6, 0.62]) b.geo(kit.plain, '#1a1b1d', TYRE, 0, 0.32, wz, { rz: E });
  kit.at(-61, alleyZ(-61) + 8.2, 0);
  for (const x of [-2, 2]) for (const z of [-1.6, 1.6]) b.box(kit.plain, '#8a6b48', x, 7.4, z, 0.14, 2.3, 0.14);
  for (const x of [-2, -1, 0, 1, 2]) b.box(kit.plain, '#96754f', x, 8.6, 0, 0.12, 0.12, 3.8);
  for (const z of [-1.6, 1.6]) b.box(kit.plain, '#8a6b48', 0, 8.48, z, 4.4, 0.12, 0.12);

  // Árboles: almendros de copa ancha y un ciprés tras la cerca de la esquina
  const tree = (x: number, z: number, s = 1) => {
    kit.at(x, z, rnd() * 6);
    b.geo(kit.plain, '#6b5540', TRUNK, 0, 1.6 * s, 0);
    const g = pick(['#4f7d3a', '#5b8a42', '#456f35']);
    b.geo(kit.plain, g, CROWN, 0, 3.9 * s, 0, { shadow: false });
    b.geo(kit.plain, '#6a9a4c', CROWN_S, 1.2, 4.4 * s, 0.5);
    b.geo(kit.plain, '#3f6732', CROWN_S, -1.1, 3.6 * s, -0.7);
    colliders.push({ minX: x - 0.35, maxX: x + 0.35, minY: 0, maxY: 3.6, minZ: z - 0.35, maxZ: z + 0.35, tag: 'tree' });
  };
  for (const [x, z] of [
    [-14, 22], [14, 23], [-14, 57], [13, 57], [-62, 44], [-78, 52], [-88, 40], [-66, 57], [62, 30], [80, 34], [66, 52], [88, 50],
    [-12, -27], [12, -34], [-24, -24], [62, -34], [80, -40], [70, -58], [88, -28], [-73, 24], [-28, 14.6],
  ]) tree(x, z, 0.85 + rnd() * 0.35);
  kit.at(X20 + 8.2, 7.6, 0);
  b.geo(kit.plain, '#23472c', CYPRESS, 0, 1.6, 0);

  // ===== 5. Patio central con la cancha (añadida para jugar) =====
  const court = { x: 0, z: 40, w: 22, d: 14 };
  kit.at(court.x, court.z, 0);
  b.floor(kit.sidewalk, '#c2bcae', 0, 0.03, 0, 30, 24, 2);
  b.floor(kit.plain, '#3c7f63', 0, 0.045, 0, court.w, court.d);
  const line = (x: number, z: number, w: number, d: number) => b.floor(kit.plain, '#e8ebe4', x, 0.06, z, w, d);
  for (const s of [-1, 1]) {
    line(0, s * 6.7, 21.4, 0.12);
    line(s * 10.7, 0, 0.12, 13.4);
    line(s * 7.6, 0, 0.12, 7);
    line(s * 9.15, 3.5, 3.1, 0.12);
    line(s * 9.15, -3.5, 3.1, 0.12);
    for (const pz of [-1.8, 1.8]) b.box(kit.plain, '#f2f2ee', s * 10.7, 1.1, pz, 0.12, 2.2, 0.12);
    b.box(kit.plain, '#f2f2ee', s * 10.7, 2.2, 0, 0.12, 0.12, 3.7);
    b.decal(kit.atlas, FACADE.cage, s * 11.4, 1.1, 0, 3.6, 2.2, E);
  }
  line(0, 0, 0.12, 13.4);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    b.floor(kit.plain, '#e8ebe4', Math.cos(a) * 2, 0.06, Math.sin(a) * 2, 0.12, 1.05, 0, -a);
  }
  // Graderío bajo: dos escalones que sirven de cobertura
  b.box(kit.sidewalk, '#cfc9bc', 0, 0.3, -9.2, 13, 0.6, 1.6, { tile: 1.6 });
  b.box(kit.sidewalk, '#bdb7aa', 0, 0.6, -10.4, 13, 1.2, 1, { tile: 1.6 });
  kit.solid(-6.5, 6.5, -10.9, -9.9, 1.2, 'cover');
  kit.solid(-6.5, 6.5, -9.9, -8.4, 0.6, 'cover');
  kit.walk(-6.5, 6.5, -10.9, -9.9, 1.2);
  kit.walk(-6.5, 6.5, -9.9, -8.4, 0.6);

  // Coberturas: muros de bloque, arena, tanques y tablas, como en cualquier obra del barrio
  for (const [x, z, w, d] of [
    [-10, 53, 4, 0.3], [10, 53.5, 4, 0.3], [-13.5, 32, 0.3, 4], [13.5, 48, 0.3, 4],
    [-68, 48, 6, 0.3], [-82, 58, 0.3, 5], [-76, 38, 5, 0.3], [-60, 36, 0.3, 5],
    [60, 40, 6, 0.3], [74, 46, 0.3, 6], [84, 42, 5, 0.3], [70, 26, 5, 0.3], [62, 55, 5, 0.3],
    [58, -28, 5, 0.3], [74, -46, 6, 0.3], [64, -48, 0.3, 5], [84, -54, 5, 0.3], [84, -36, 0.3, 5],
    [4, -26, 5, 0.3], [-20, -25, 0.3, 4],
  ]) crate(x, z, w, 1.25, d, '#ffffff', kit.block);
  for (const [x, z, w, h, d, c] of [
    [12, -4.9, 1.3, 1.1, 1.1, '#b9763d'], [-41, -5.2, 1.2, 1, 1.2, '#b9763d'], [X19 + 5.2, 30, 1.2, 1.1, 1.2, '#b9763d'],
    [X20 - 5.2, 44, 1.2, 1.1, 1.2, '#8b6a45'], [X20 + 1, 64, 2.2, 1, 0.7, '#c9c4b8'], [X19 - 1, 62, 2.2, 1, 0.7, '#c9c4b8'],
    [48, -2.2, 2.2, 1, 0.7, '#c9c4b8'], [X19 + 1.2, -34, 2.2, 1, 0.7, '#c9c4b8'], [18, 1.6, 2.2, 1, 0.7, '#c9c4b8'],
    [0, 40, 1.6, 1.15, 1.6, '#b9763d'], [4.4, -58, 1.2, 1.45, 1.2, '#b9763d'], [-65, 6.6, 1.4, 1, 1.4, '#8b6a45'],
    [-80, 11.6, 1.6, 0.95, 1.2, '#9b968b'], [44, Z_ARO + 5.2, 1.2, 1.1, 1.2, '#8b6a45'], [-52, Z_ARO - 5.2, 1.2, 1.1, 1.2, '#b9763d'],
  ] as Array<[number, number, number, number, number, string]>) {
    crate(x, z, w, h, d, c);
    if (w === 2.2) b.box(kit.plain, '#e8762c', x, 0.72, z, w + 0.02, 0.24, d + 0.02); // valla de obra
  }
  // Monte bajo en los solares
  kit.at(0, 0, 0);
  for (let i = 0; i < 150; i++) {
    const x = rnd() * 186 - 93;
    const z = rnd() * 150 - 78;
    if (z < shoreAt(x) + 2 || Math.hypot(x, z - 40) < 17) continue;
    if (colliders.some((c) => x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5)) continue;
    if (Math.abs(z) < 7.5 || Math.abs(z - Z_ARO) < 7.5 || (Math.abs(x - X20) < 7.5 && z > 0) || Math.abs(x - X19) < 7.5) continue;
    if (x < -40 && Math.abs(z - alleyZ(x)) < 3.6) continue;
    b.geo(kit.plain, pick(['#7d8f4e', '#65803f', '#93995c']), WEED, x, 0.08, z, { ry: rnd() * 6 });
  }

  // ===== 6. Postes y la maraña de cables =====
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
  const chPoles: Array<[number, number]> = [[X20 - 6.4, S], [-13, S], [9, S], [X19 - S, S], [X19 + 18, S], [X19 + 40, S], [X19 + 60, S]];
  const p20: Array<[number, number]> = [[X20 - S, 20], [X20 - S, 40], [X20 - S, 58], [X20 - S, Z_ARO - S]];
  const p19: Array<[number, number]> = [[X19 - S, 26], [X19 + S, 46], [X19 - S, 58], [X19 + S, Z_ARO - S]];
  const p19n: Array<[number, number]> = [[X19 - S, -24], [X19 - S, -42], [X19 - S, -57]];
  const pAlley: Array<[number, number]> = [[-58, alleyZ(-58) - 3.4], [-74, alleyZ(-74) - 3.4], [-90, alleyZ(-90) - 3.4]];
  const pAro: Array<[number, number]> = [[-92, Z_ARO - S], [-66, Z_ARO - S], [-8, Z_ARO - S], [16, Z_ARO - S], [62, Z_ARO - S], [90, Z_ARO - S]];
  chPoles.forEach(([x, z], i) => pole(x, z, { lamp: Math.PI, box: i === 3 || i === 0, paint: i % 2 ? '#7fa7c4' : '#4f8f6d' }));
  p20.forEach(([x, z], i) => pole(x, z, { lamp: E, box: i === 1 || i === 3 }));
  p19.forEach(([x, z], i) => pole(x, z, { lamp: x < X19 ? E : -E, box: i === 3, paint: '#c9d3d6' }));
  p19n.forEach(([x, z], i) => pole(x, z, { lamp: E, box: i === 0 }));
  pAlley.forEach(([x, z]) => pole(x, z, { wood: true }));
  pAro.forEach(([x, z]) => pole(x, z, { lamp: Math.PI }));
  line2(chPoles, 9);
  line2([chPoles[0], ...p20], 7);
  line2([chPoles[3], ...p19], 8);
  line2([chPoles[3], ...p19n], 6);
  line2([chPoles[0], ...pAlley], 5);
  line2([pAro[0], pAro[1], p20[3], pAro[2], pAro[3], p19[3], pAro[4], pAro[5]], 7);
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

  // Zapatos colgados de los cables de la 19 y Arosemena
  kit.at(0, 0, 0);
  for (const [dx, y] of [[-3.4, 6.2], [-1.2, 5.9], [-0.4, 6.1], [2.4, 6]]) {
    const z = Z_ARO - S;
    b.box(kit.plain, '#c9c9c4', X19 + dx, y + 0.35, z, 0.02, 0.8, 0.02);
    for (const s of [0, 0.16]) b.box(kit.plain, pick(['#e8e8e8', '#2b2b2b', '#b33a3a']), X19 + dx + s, y - 0.1 - s, z, 0.12, 0.13, 0.32, { rx: 0.5 });
  }

  // Letreros verdes de calle, en los postes de cada esquina
  const corner = (x: number, z: number, y: number, alongX: string, alongZ: string) => {
    kit.at(x, z, 0);
    kit.sign(alongX, 0.95, y, 0, 1.8, 0.45, 0, true);
    kit.sign(alongZ, 0, y - 0.5, 0.95, 1.8, 0.45, E, true);
  };
  corner(X20 - 6.4, S, 4.4, 'CHAMBERS', 'CALLE 20');
  corner(X19 - S, S, 4.4, 'CHAMBERS', 'CALLE 19');
  corner(X20 - S, Z_ARO - S, 4.4, 'J. PUIG AROSEMENA', 'CALLE 20');
  corner(X19 + S, Z_ARO - S, 4.4, 'J. PUIG AROSEMENA', 'CALLE 19');
  kit.at(-58, alleyZ(-58) - 3.4, 0);
  kit.sign('CJON. CHAMBERS', 0.95, 3.6, 0.12, 1.9, 0.45, 0, true);

  // Nubes ligeras
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
  for (const [cx, cy, cz, sx] of [[-40, 68, -50, 16], [35, 72, -30, 22], [-10, 66, 48, 18], [60, 70, 35, 15]]) {
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(sx, 2.2, sx * 0.55), cloudMat);
    cloud.position.set(cx, cy, cz);
    group.add(cloud);
  }

  b.addTo(group);

  // ===== 7. Puntos de juego =====
  const lootSpawns = [...kit.roofLoot];
  const streetLoot: Array<[number, number]> = [
    [X20, -1], [X19, 0], [-12, -1], [6, -1.5], [-26, -5.4], [26, -3], [14, -5.4], // Chambers
    [-52, 2], [-66, 9], [-84, 12], // el callejón
    [X20, 14], [X20 + 1, 36], [X20 - 1, 52], [X20, 70], // la 20
    [X19, 16], [X19 + 1, 38], [X19, 54], [X19, 70], [X19, -12], [X19, -28], [X19 - 1, -52], // la 19
    [-6, 40], [8, 37], [0, 26], [-13, 50], // patio de la cancha
    [3.5, -52], [-10, -24], [10, -40], // Estero
    [46, 0], [66, 0], [86, 1], [-72, 44], [-86, 52], [68, 38], [82, 48], [70, -30], [80, -48],
    [-70, Z_ARO], [0, Z_ARO], [66, Z_ARO], [2.1, 12], [-5, -14],
  ];
  for (const [x, z] of streetLoot) lootSpawns.push({ x, y: x === 3.5 ? 0.95 : 0.45, z });

  return {
    group,
    colliders,
    surfaces,
    lootSpawns,
    missionSpots: [
      { x: -50, z: 1, label: 'Salida del Callejón Chambers' },
      { x: X20 + 1, z: -2, label: 'La 20 y Chambers' },
      { x: X19, z: -3, label: 'La 19 y Chambers' },
      { x: 5, z: 44, label: 'Cancha del Barrio' },
    ],
    // Bando aliado: sale del callejón. Bando rival: viene de la 19.
    botSpawns: [
      { x: -56, z: 3 }, { x: -61, z: 5 }, { x: -52, z: 1 },
      { x: X19, z: 1 }, { x: X19, z: -22 }, { x: X19, z: 16 }, { x: X19, z: 40 }, { x: X19, z: 68 },
      { x: 50, z: 1 }, { x: 22, z: 0 }, { x: 8, z: 45 },
    ],
    vehicleSpawns: [
      { x: -46, z: -1.2, rotY: Math.PI / 2, kind: 'tricimoto' },
      { x: X20 + 0.5, z: 24, rotY: 0, kind: 'tricimoto' },
      { x: X19, z: -28, rotY: 0, kind: 'tricimoto' },
      { x: X20 + 0.5, z: 62, rotY: Math.PI, kind: 'moto' },
    ],
    pois: [
      { name: 'LA 20', x: X20, z: 30 },
      { name: 'LA 19', x: X19, z: 30 },
      { name: 'CHAMBERS', x: 0, z: 2 },
      { name: 'CALLEJÓN', x: -74, z: 11 },
      { name: 'ESTERO', x: -52, z: -52 },
      { name: 'CANCHA', x: 0, z: 42 },
    ],
    buildingsForMinimap: kit.minimap,
    minimapBase: { roads, shore: SHORE, court },
    waterMesh,
  };
}

const ROCK = new THREE.DodecahedronGeometry(0.42, 0);
const WEED = new THREE.IcosahedronGeometry(0.55, 0).scale(1.3, 0.45, 1);
const ROOT = new THREE.CylinderGeometry(0.06, 0.1, 1.8, 4);
const CROWN = new THREE.IcosahedronGeometry(1.9, 0).scale(1.1, 0.72, 1.1);
const CROWN_S = new THREE.IcosahedronGeometry(1.25, 0).scale(1.1, 0.75, 1.1);
const TRUNK = new THREE.CylinderGeometry(0.17, 0.28, 3.2, 6);
const CYPRESS = new THREE.ConeGeometry(0.75, 3, 7);
const LID = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 10);
const WHEEL = new THREE.CylinderGeometry(0.48, 0.48, 0.3, 10);
const PIPE = new THREE.CylinderGeometry(0.48, 0.48, 2.4, 12);
const PIPE_RIM = new THREE.CylinderGeometry(0.57, 0.57, 0.4, 12);
const TYRE = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 9);
const UMBRELLA = new THREE.ConeGeometry(1.5, 0.6, 8);
const POLE = new THREE.CylinderGeometry(0.12, 0.19, 8.4, 6);
const POLE_BASE = new THREE.CylinderGeometry(0.2, 0.21, 1.6, 6);
const TRAFO = new THREE.CylinderGeometry(0.28, 0.28, 0.85, 8);

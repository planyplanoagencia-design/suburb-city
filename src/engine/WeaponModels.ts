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
  cycleKind: 'none' | 'lever' | 'bolt';
}

interface WeaponAsset {
  geometry: THREE.BufferGeometry;
  spec: WeaponSpec;
}

// Tonos comunes; cada arma trae además su propia piel y piezas que brillan
const DARK = 0x161d29;
const METAL = 0x475569;
const LIGHT = 0x64748b;

const SPECS: Record<WeaponId, WeaponSpec> = {
  m4_suburbio: {
    muzzleY: 0.085,
    muzzleZ: 0.59,
    recoilZ: 0.048,
    recoilPitch: 0.08,
    recoilSpeed: 32,
    cycleDelay: 0,
    cycleDur: 0,
    cycleKind: 'none',
  },
  ak_chambers: {
    muzzleY: 0.085,
    muzzleZ: 0.63,
    recoilZ: 0.068,
    recoilPitch: 0.12,
    recoilSpeed: 28,
    cycleDelay: 0,
    cycleDur: 0,
    cycleKind: 'none',
  },
  mp40_barrio: {
    muzzleY: 0.08,
    muzzleZ: 0.43,
    recoilZ: 0.034,
    recoilPitch: 0.055,
    recoilSpeed: 36,
    cycleDelay: 0,
    cycleDur: 0,
    cycleKind: 'none',
  },
  m1887_20: {
    muzzleY: 0.1,
    muzzleZ: 0.58,
    recoilZ: 0.092,
    recoilPitch: 0.17,
    recoilSpeed: 24,
    cycleDelay: 0.11,
    cycleDur: 0.34,
    cycleKind: 'lever',
  },
  awm_estero: {
    muzzleY: 0.09,
    muzzleZ: 0.86,
    recoilZ: 0.1,
    recoilPitch: 0.18,
    recoilSpeed: 22,
    cycleDelay: 0.14,
    cycleDur: 0.46,
    cycleKind: 'bolt',
  },
  rompelatas: {
    muzzleY: 0.13,
    muzzleZ: 0.86,
    recoilZ: 0.12,
    recoilPitch: 0.2,
    recoilSpeed: 18,
    cycleDelay: 0,
    cycleDur: 0,
    cycleKind: 'none',
  },
};

const assetCache = new Map<WeaponId, WeaponAsset>();
let sharedMaterial: THREE.MeshLambertMaterial | null = null;

function getSharedMaterial(): THREE.MeshLambertMaterial {
  if (!sharedMaterial) {
    // El atributo "glow" enciende cada pieza sin gastar un segundo dibujo por arma
    sharedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    sharedMaterial.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vGlow * 1.1;');
    };
  }
  return sharedMaterial;
}

const tmpColor = new THREE.Color();
const tmpMat = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3(1, 1, 1);

function pushPart(
  parts: THREE.BufferGeometry[],
  raw: THREE.BufferGeometry,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  if (geo.attributes.uv) geo.deleteAttribute('uv');

  tmpPos.set(x, y, z);
  tmpEuler.set(rx, ry, rz);
  tmpQuat.setFromEuler(tmpEuler);
  tmpMat.compose(tmpPos, tmpQuat, tmpScale);
  geo.applyMatrix4(tmpMat);
  geo.computeVertexNormals();

  const glows = hex >= GLOW;
  tmpColor.setHex(hex & 0xffffff);
  const count = geo.attributes.position.count;
  geo.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(glows ? 1 : 0), 1));
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  parts.push(geo);
}

function box(
  parts: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  pushPart(parts, new THREE.BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz);
}

function cyl(
  parts: THREE.BufferGeometry[],
  rTop: number,
  rBot: number,
  len: number,
  seg: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = Math.PI / 2,
  ry = 0,
  rz = 0,
): void {
  pushPart(parts, new THREE.CylinderGeometry(rTop, rBot, len, seg), hex, x, y, z, rx, ry, rz);
}

/** Sumado a un color, esa pieza brilla con luz propia (ver getSharedMaterial) */
const GLOW = 0x1000000;

/** Cohete de feria: cuerpo blanco, punta amarilla y aletas celestes */
function rocketParts(p: THREE.BufferGeometry[], y: number, z: number): void {
  cyl(p, 0.05, 0.05, 0.22, 8, 0xf4f6f8, 0, y, z);
  cyl(p, 0.012, 0.062, 0.15, 8, 0xffd21f, 0, y, z + 0.18);
  cyl(p, 0.063, 0.063, 0.02, 8, 0xff7a1a, 0, y, z + 0.1);
  for (let i = 0; i < 2; i++) box(p, 0.2, 0.012, 0.09, 0x35b6e8, 0, y, z - 0.07, 0, 0, i * Math.PI / 2);
}

/** El cohete suelto, para verlo volar */
export function createRocket(): THREE.Mesh {
  const p: THREE.BufferGeometry[] = [];
  rocketParts(p, 0, 0);
  cyl(p, 0.045, 0.015, 0.16, 6, GLOW + 0xffb02e, 0, 0, -0.19);
  const mesh = new THREE.Mesh(mergeGeometries(p, false), getSharedMaterial());
  mesh.scale.setScalar(1.7);
  mesh.frustumCulled = false;
  return mesh;
}

function buildWeaponGeometry(id: WeaponId): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];

  if (id === 'm4_suburbio') {
    // "Estero": blanca y celeste, con riel de luz
    const skin = 0xe8f1f8;
    const blue = 0x1583c7;
    const neon = GLOW + 0x2fd6ff;
    box(p, 0.05, 0.12, 0.052, DARK, 0, -0.02, -0.005, 0.24); // empuñadura en origen
    box(p, 0.066, 0.092, 0.23, skin, 0, 0.075, 0.055); // receptor
    box(p, 0.07, 0.034, 0.13, blue, 0, 0.06, 0.05);
    box(p, 0.05, 0.024, 0.42, DARK, 0, 0.128, 0.16); // riel superior
    // Mira holográfica con cristal
    box(p, 0.066, 0.018, 0.1, DARK, 0, 0.146, 0.05);
    for (const sx of [-1, 1]) box(p, 0.01, 0.07, 0.07, DARK, sx * 0.032, 0.185, 0.05);
    box(p, 0.066, 0.012, 0.07, DARK, 0, 0.222, 0.05);
    box(p, 0.052, 0.056, 0.006, neon, 0, 0.186, 0.07);
    // Culata
    cyl(p, 0.022, 0.022, 0.17, 6, METAL, 0, 0.085, -0.14);
    box(p, 0.056, 0.13, 0.1, skin, 0, 0.055, -0.215);
    box(p, 0.06, 0.05, 0.06, blue, 0, 0.08, -0.215);
    box(p, 0.06, 0.134, 0.02, DARK, 0, 0.055, -0.262);
    // Guardamano ventilado con luz a los lados
    box(p, 0.072, 0.076, 0.26, blue, 0, 0.082, 0.29);
    box(p, 0.076, 0.02, 0.23, neon, 0, 0.09, 0.29);
    for (let i = 0; i < 4; i++) box(p, 0.08, 0.034, 0.018, skin, 0, 0.066, 0.2 + i * 0.06);
    box(p, 0.03, 0.09, 0.036, DARK, 0, 0.005, 0.33, -0.12); // empuñadura delantera
    // Cargador
    box(p, 0.046, 0.15, 0.07, skin, 0, -0.032, 0.125, -0.18);
    box(p, 0.05, 0.02, 0.074, neon, 0, -0.075, 0.133, -0.18);
    box(p, 0.05, 0.026, 0.074, blue, 0, -0.108, 0.139, -0.18);
    cyl(p, 0.02, 0.02, 0.18, 8, METAL, 0, 0.085, 0.495);
    cyl(p, 0.031, 0.026, 0.07, 8, DARK, 0, 0.085, 0.56);
    cyl(p, 0.033, 0.033, 0.012, 8, neon, 0, 0.085, 0.53);
  } else if (id === 'ak_chambers') {
    // "Fogón": madera encendida, negro mate y cargador dorado
    const fire = GLOW + 0xff7a1a;
    const gold = 0xf2b632;
    const wood = 0xb4521e;
    box(p, 0.05, 0.12, 0.052, 0x7c3413, 0, -0.02, -0.006, 0.26); // empuñadura
    box(p, 0.068, 0.094, 0.26, 0x20242c, 0, 0.074, 0.075); // receptor robusto
    box(p, 0.056, 0.034, 0.24, 0x3a404c, 0, 0.128, 0.065); // tapa superior
    for (let i = 0; i < 4; i++) box(p, 0.06, 0.01, 0.02, fire, 0, 0.143, -0.02 + i * 0.05);
    // Culata de madera
    box(p, 0.056, 0.1, 0.24, wood, 0, 0.042, -0.155, -0.15);
    box(p, 0.06, 0.026, 0.16, gold, 0, 0.05, -0.16, -0.15);
    box(p, 0.058, 0.118, 0.026, DARK, 0, 0.022, -0.262);
    // Guardamano + tubo de gas
    box(p, 0.076, 0.074, 0.21, wood, 0, 0.074, 0.295);
    for (let i = 0; i < 3; i++) box(p, 0.08, 0.05, 0.018, fire, 0, 0.074, 0.235 + i * 0.06, 0.5);
    cyl(p, 0.019, 0.019, 0.2, 6, gold, 0, 0.122, 0.33);
    // Cargador banana muy curvo
    box(p, 0.048, 0.1, 0.07, gold, 0, -0.008, 0.145, -0.18);
    box(p, 0.05, 0.1, 0.068, 0x20242c, 0, -0.09, 0.172, -0.45);
    box(p, 0.048, 0.095, 0.066, gold, 0, -0.158, 0.222, -0.76);
    box(p, 0.053, 0.022, 0.07, fire, 0, -0.127, 0.196, -0.6);
    // Cañón con freno de boca
    cyl(p, 0.021, 0.021, 0.24, 8, METAL, 0, 0.085, 0.505);
    box(p, 0.026, 0.07, 0.03, DARK, 0, 0.12, 0.54);
    cyl(p, 0.036, 0.028, 0.07, 8, 0x20242c, 0, 0.085, 0.6);
    cyl(p, 0.038, 0.038, 0.014, 8, fire, 0, 0.085, 0.58);
  } else if (id === 'mp40_barrio') {
    // "Taxi": amarilla con cuadros negros, como los taxis de Guayaquil
    const taxi = 0xffc91f;
    const ink = 0x14171d;
    const lamp = GLOW + 0xfff06a;
    box(p, 0.048, 0.115, 0.048, ink, 0, -0.018, 0, 0.2); // empuñadura
    box(p, 0.07, 0.088, 0.33, taxi, 0, 0.078, 0.115); // cuerpo
    // Cuadros de taxi a ambos lados
    for (let i = 0; i < 8; i++) box(p, 0.074, 0.02, 0.036, ink, 0, i % 2 ? 0.088 : 0.068, -0.012 + i * 0.036);
    // Letrero de taxi encendido
    box(p, 0.044, 0.014, 0.13, ink, 0, 0.128, 0.09);
    box(p, 0.05, 0.036, 0.09, lamp, 0, 0.152, 0.09);
    // Culata plegable
    for (const sx of [-1, 1]) cyl(p, 0.011, 0.011, 0.16, 6, METAL, sx * 0.024, 0.074, -0.1);
    box(p, 0.062, 0.1, 0.022, ink, 0, 0.05, -0.18);
    // Cargador recto extra largo
    box(p, 0.046, 0.06, 0.056, ink, 0, 0.02, 0.22);
    box(p, 0.04, 0.28, 0.048, taxi, 0, -0.125, 0.22, -0.04);
    for (let i = 0; i < 3; i++) box(p, 0.044, 0.026, 0.052, ink, 0, -0.06 - i * 0.075, 0.22, -0.04);
    box(p, 0.046, 0.02, 0.054, lamp, 0, -0.262, 0.226, -0.04);
    // Cañón corto con silenciador
    cyl(p, 0.018, 0.018, 0.06, 8, METAL, 0, 0.08, 0.3);
    cyl(p, 0.032, 0.032, 0.12, 10, ink, 0, 0.08, 0.37);
    cyl(p, 0.034, 0.034, 0.014, 10, lamp, 0, 0.08, 0.325);
  } else if (id === 'm1887_20') {
    // "Diablada": roja y negra, doble cañón ancho que brilla por dentro
    const red = 0xc8171f;
    const ember = GLOW + 0xff3b2f;
    const gold = 0xf2b632;
    box(p, 0.058, 0.11, 0.058, 0x4a1410, 0, -0.012, -0.01, 0.36); // empuñadura curva
    box(p, 0.06, 0.092, 0.2, 0x6d1d14, 0, 0.026, -0.145, -0.22); // culata corta
    box(p, 0.064, 0.024, 0.13, gold, 0, 0.034, -0.145, -0.22);
    box(p, 0.062, 0.1, 0.024, DARK, 0, 0.004, -0.235);
    box(p, 0.086, 0.104, 0.19, red, 0, 0.076, 0.085); // receptor grueso
    box(p, 0.09, 0.03, 0.12, 0x1b1d22, 0, 0.07, 0.085);
    box(p, 0.092, 0.012, 0.1, ember, 0, 0.07, 0.085);
    // Cuernos: punto de mira trasero
    for (const sx of [-1, 1]) pushPart(p, new THREE.ConeGeometry(0.016, 0.075, 5), gold, sx * 0.036, 0.158, 0.02, -0.35, 0, sx * -0.35);
    // Palanca inferior
    box(p, 0.028, 0.018, 0.14, gold, 0, -0.052, 0.072);
    box(p, 0.028, 0.074, 0.02, gold, 0, -0.014, 0.137);
    box(p, 0.084, 0.066, 0.17, 0x6d1d14, 0, 0.052, 0.255); // guardamano
    for (let i = 0; i < 3; i++) box(p, 0.088, 0.07, 0.012, 0x1b1d22, 0, 0.052, 0.2 + i * 0.05);
    // Doble cañón lado a lado
    for (const sx of [-1, 1]) {
      cyl(p, 0.033, 0.033, 0.4, 9, 0x30343d, sx * 0.034, 0.1, 0.36);
      cyl(p, 0.039, 0.037, 0.05, 9, red, sx * 0.034, 0.1, 0.535);
      cyl(p, 0.026, 0.026, 0.006, 9, ember, sx * 0.034, 0.1, 0.562);
    }
    box(p, 0.02, 0.02, 0.36, gold, 0, 0.136, 0.35);
  } else if (id === 'rompelatas') {
    // Tubo naranja con franjas celestes, como una señal de obra: se reconoce de lejos
    const orange = 0xff7a1a;
    const sky = 0x35b6e8;
    box(p, 0.05, 0.13, 0.052, DARK, 0, -0.03, 0, 0.22); // empuñadura
    box(p, 0.045, 0.12, 0.045, DARK, 0, -0.01, 0.3, -0.1); // empuñadura delantera
    box(p, 0.06, 0.05, 0.4, DARK, 0, 0.045, 0.14);
    cyl(p, 0.075, 0.075, 0.95, 10, orange, 0, 0.13, 0.08);
    for (const z of [-0.26, 0.12, 0.42]) cyl(p, 0.079, 0.079, 0.07, 10, sky, 0, 0.13, z);
    cyl(p, 0.078, 0.13, 0.16, 10, METAL, 0, 0.13, -0.46); // campana trasera
    cyl(p, 0.09, 0.09, 0.05, 10, DARK, 0, 0.13, 0.54);
    box(p, 0.03, 0.1, 0.13, DARK, -0.09, 0.19, 0.12); // visor a un lado
    box(p, 0.036, 0.05, 0.02, GLOW + 0x7df9ff, -0.09, 0.22, 0.19);
    rocketParts(p, 0.13, 0.6);
  } else {
    // "Iguana": francotirador verde con mira enorme y cresta
    const green = 0x1f9d4d;
    const lime = GLOW + 0x7dff6a;
    const dark = 0x12211a;
    box(p, 0.05, 0.12, 0.052, dark, 0, -0.02, -0.005, 0.22); // empuñadura
    // Culata esquelética con apoyo
    box(p, 0.058, 0.05, 0.3, green, 0, 0.076, -0.185);
    box(p, 0.048, 0.028, 0.26, dark, 0, -0.012, -0.178, -0.08);
    box(p, 0.06, 0.14, 0.036, dark, 0, 0.035, -0.33);
    box(p, 0.062, 0.034, 0.13, 0x8ee34b, 0, 0.118, -0.195);
    // Chasis
    box(p, 0.07, 0.09, 0.44, green, 0, 0.072, 0.165);
    box(p, 0.074, 0.018, 0.4, lime, 0, 0.062, 0.175);
    box(p, 0.074, 0.03, 0.18, dark, 0, 0.098, 0.28);
    box(p, 0.05, 0.1, 0.09, dark, 0, -0.005, 0.115); // cargador
    // Cresta de iguana sobre el cañón
    for (let i = 0; i < 6; i++) pushPart(p, new THREE.ConeGeometry(0.017, 0.062 - i * 0.004, 4), 0x8ee34b, 0, 0.142, 0.42 + i * 0.052, -0.35);
    cyl(p, 0.013, 0.013, 0.08, 6, LIGHT, 0.055, 0.09, 0.03, 0, 0, Math.PI / 2); // cerrojo
    pushPart(p, new THREE.IcosahedronGeometry(0.02, 0), LIGHT, 0.096, 0.09, 0.03);
    // MIRA TELESCÓPICA
    for (const z of [0.03, 0.2]) box(p, 0.042, 0.06, 0.028, dark, 0, 0.14, z);
    cyl(p, 0.031, 0.031, 0.3, 10, dark, 0, 0.185, 0.12);
    cyl(p, 0.056, 0.033, 0.13, 10, green, 0, 0.185, 0.325);
    cyl(p, 0.06, 0.06, 0.02, 10, dark, 0, 0.185, 0.39);
    cyl(p, 0.05, 0.05, 0.006, 10, lime, 0, 0.185, 0.401);
    cyl(p, 0.044, 0.033, 0.075, 10, green, 0, 0.185, -0.055);
    cyl(p, 0.022, 0.022, 0.04, 8, 0x8ee34b, 0, 0.228, 0.12, 0); // torreta
    // Cañón largo + freno de boca
    cyl(p, 0.02, 0.025, 0.46, 8, METAL, 0, 0.09, 0.59);
    box(p, 0.064, 0.052, 0.09, dark, 0, 0.09, 0.82);
    box(p, 0.068, 0.018, 0.022, lime, 0, 0.09, 0.8);
    box(p, 0.068, 0.018, 0.022, lime, 0, 0.09, 0.84);
    for (const sx of [-1, 1]) box(p, 0.012, 0.15, 0.014, METAL, sx * 0.045, 0.0, 0.42, 0.25, 0, sx * 0.4); // bípode
  }

  const merged = mergeGeometries(p, false);
  for (let i = 0; i < p.length; i++) p[i].dispose();
  if (!merged) {
    throw new Error(`No se pudo unir la geometría del arma ${id}`);
  }
  merged.computeBoundingSphere();
  return merged;
}

function getWeaponAsset(id: WeaponId): WeaponAsset {
  let asset = assetCache.get(id);
  if (!asset) {
    asset = { geometry: buildWeaponGeometry(id), spec: SPECS[id] };
    assetCache.set(id, asset);
  }
  return asset;
}

/**
 * Modelo 3D compartido para el suelo/botín (1 solo draw call, mismo mesh y material).
 */
export function createWeaponPreview(id: WeaponId): THREE.Mesh {
  const asset = getWeaponAsset(id);
  const mesh = new THREE.Mesh(asset.geometry, getSharedMaterial());
  mesh.name = `weapon_preview_${id}`;
  mesh.userData.sharedAsset = true;
  return mesh;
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

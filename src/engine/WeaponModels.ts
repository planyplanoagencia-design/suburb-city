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

// Paleta compartida: tonos oscuros contrastados + madera estilizada; solo el acento es brillante
const DARK = 0x161d29;
const BODY = 0x263244;
const METAL = 0x475569;
const LIGHT = 0x64748b;
const WOOD = 0x9c6134;
const WOOD_DARK = 0x784722;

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
    muzzleY: 0.09,
    muzzleZ: 0.56,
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
};

const assetCache = new Map<WeaponId, WeaponAsset>();
let sharedMaterial: THREE.MeshLambertMaterial | null = null;

function getSharedMaterial(): THREE.MeshLambertMaterial {
  if (!sharedMaterial) {
    sharedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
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

  tmpColor.setHex(hex);
  const count = geo.attributes.position.count;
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

function buildWeaponGeometry(id: WeaponId): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];

  if (id === 'm4_suburbio') {
    const acc = 0x38bdf8;
    // Largo total: z = -0.26 a +0.59 (0.85 m)
    box(p, 0.044, 0.115, 0.048, DARK, 0, -0.02, -0.005, 0.24); // empuñadura en origen
    box(p, 0.056, 0.082, 0.22, BODY, 0, 0.075, 0.055); // receptor
    box(p, 0.048, 0.022, 0.18, DARK, 0, 0.122, 0.06); // riel superior
    // Mira holo corta exagerada (+15%)
    box(p, 0.058, 0.062, 0.095, DARK, 0, 0.158, 0.045);
    box(p, 0.062, 0.022, 0.075, acc, 0, 0.168, 0.045);
    // Culata táctica moderna
    cyl(p, 0.02, 0.02, 0.17, 6, METAL, 0, 0.085, -0.14);
    box(p, 0.05, 0.118, 0.085, BODY, 0, 0.055, -0.218);
    box(p, 0.054, 0.122, 0.018, DARK, 0, 0.055, -0.251);
    // Guardamano ventilado + acento celeste
    box(p, 0.062, 0.068, 0.25, METAL, 0, 0.082, 0.29);
    box(p, 0.068, 0.018, 0.21, acc, 0, 0.086, 0.29);
    // Cargador curvo suave
    box(p, 0.04, 0.145, 0.064, DARK, 0, -0.032, 0.125, -0.18);
    box(p, 0.044, 0.018, 0.068, acc, 0, -0.104, 0.138, -0.18);
    // Cañón + bocacha hasta +0.59
    cyl(p, 0.018, 0.018, 0.18, 8, METAL, 0, 0.085, 0.495);
    cyl(p, 0.026, 0.022, 0.04, 8, DARK, 0, 0.085, 0.57);
  } else if (id === 'ak_chambers') {
    const acc = 0xf97316;
    // Largo total: z = -0.27 a +0.63 (0.90 m)
    box(p, 0.044, 0.115, 0.048, WOOD_DARK, 0, -0.02, -0.006, 0.26); // empuñadura
    box(p, 0.058, 0.084, 0.25, BODY, 0, 0.074, 0.075); // receptor robusto
    box(p, 0.05, 0.024, 0.22, DARK, 0, 0.122, 0.065); // tapa superior
    // Culata de madera inclinada
    box(p, 0.048, 0.092, 0.23, WOOD, 0, 0.042, -0.155, -0.15);
    box(p, 0.05, 0.108, 0.022, DARK, 0, 0.024, -0.259);
    // Guardamano de madera + tubo de gas
    box(p, 0.064, 0.064, 0.2, WOOD, 0, 0.078, 0.295);
    box(p, 0.068, 0.018, 0.17, acc, 0, 0.085, 0.295);
    cyl(p, 0.016, 0.016, 0.16, 6, METAL, 0, 0.116, 0.35);
    // Cargador banana MUY curvo (+15% exagerado en 3 tramos)
    box(p, 0.042, 0.095, 0.066, DARK, 0, -0.008, 0.145, -0.18);
    box(p, 0.042, 0.095, 0.064, BODY, 0, -0.09, 0.172, -0.45);
    box(p, 0.044, 0.088, 0.062, DARK, 0, -0.155, 0.22, -0.76);
    box(p, 0.048, 0.024, 0.068, acc, 0, -0.122, 0.195, -0.6);
    // Cañón largo + mira delantera alta hasta +0.63
    cyl(p, 0.019, 0.019, 0.24, 8, METAL, 0, 0.085, 0.505);
    box(p, 0.022, 0.058, 0.028, DARK, 0, 0.118, 0.575);
    cyl(p, 0.025, 0.021, 0.036, 8, acc, 0, 0.085, 0.612);
  } else if (id === 'mp40_barrio') {
    const acc = 0xfacc15;
    // Largo total: z = -0.17 a +0.43 (0.60 m)
    box(p, 0.042, 0.11, 0.044, DARK, 0, -0.018, 0, 0.2); // empuñadura
    // Cuerpo tubular compacto
    cyl(p, 0.03, 0.03, 0.34, 8, BODY, 0, 0.08, 0.125);
    box(p, 0.054, 0.054, 0.19, DARK, 0, 0.052, 0.085);
    box(p, 0.058, 0.018, 0.17, acc, 0, 0.082, 0.16);
    // Culata plegable ligera
    cyl(p, 0.01, 0.01, 0.16, 6, METAL, -0.022, 0.072, -0.09);
    cyl(p, 0.01, 0.01, 0.16, 6, METAL, 0.022, 0.072, -0.09);
    box(p, 0.054, 0.095, 0.02, DARK, 0, 0.048, -0.16);
    // Cargador recto y EXTRA LARGO hacia abajo (+15%)
    box(p, 0.04, 0.05, 0.05, METAL, 0, 0.02, 0.22);
    box(p, 0.036, 0.275, 0.044, DARK, 0, -0.125, 0.22, -0.04);
    box(p, 0.042, 0.03, 0.05, acc, 0, -0.258, 0.225, -0.04);
    // Cañón corto + cubre-boca amarillo hasta +0.43
    cyl(p, 0.016, 0.016, 0.145, 8, METAL, 0, 0.08, 0.355);
    box(p, 0.024, 0.046, 0.032, acc, 0, 0.104, 0.405);
  } else if (id === 'm1887_20') {
    const acc = 0xef4444;
    // Largo total: z = -0.24 a +0.56 (0.80 m), SIN cargador
    box(p, 0.052, 0.105, 0.054, WOOD_DARK, 0, -0.012, -0.01, 0.36); // empuñadura curva
    box(p, 0.052, 0.082, 0.19, WOOD, 0, 0.026, -0.145, -0.22); // culata corta robusta
    box(p, 0.054, 0.092, 0.02, DARK, 0, 0.008, -0.23);
    // Receptor grueso sin cargador
    box(p, 0.072, 0.09, 0.18, BODY, 0, 0.076, 0.085);
    box(p, 0.076, 0.024, 0.13, acc, 0, 0.082, 0.085);
    // Palanca inferior visible y exagerada (+15%)
    box(p, 0.024, 0.016, 0.135, LIGHT, 0, -0.048, 0.072);
    box(p, 0.024, 0.068, 0.018, LIGHT, 0, -0.014, 0.135);
    box(p, 0.028, 0.022, 0.075, acc, 0, -0.05, 0.078);
    // Guardamano de madera
    box(p, 0.072, 0.058, 0.17, WOOD, 0, 0.058, 0.25);
    // Cañón DOBLE grueso superpuesto (+15%) hasta +0.56
    cyl(p, 0.027, 0.027, 0.4, 8, METAL, 0, 0.105, 0.36);
    cyl(p, 0.027, 0.027, 0.39, 8, DARK, 0, 0.058, 0.355);
    box(p, 0.062, 0.092, 0.04, acc, 0, 0.082, 0.49);
  } else {
    // awm_estero — Largo total: z = -0.34 a +0.86 (1.20 m)
    const acc = 0x22c55e;
    box(p, 0.044, 0.115, 0.048, DARK, 0, -0.02, -0.005, 0.22); // empuñadura
    // Culata larga esquelética con apoyo de mejilla
    box(p, 0.05, 0.044, 0.29, BODY, 0, 0.074, -0.185);
    box(p, 0.042, 0.024, 0.25, BODY, 0, -0.01, -0.175, -0.08);
    box(p, 0.052, 0.125, 0.032, DARK, 0, 0.035, -0.324);
    box(p, 0.054, 0.03, 0.11, acc, 0, 0.112, -0.195);
    // Chasis estilizado largo con acento verde
    box(p, 0.058, 0.078, 0.42, BODY, 0, 0.072, 0.165);
    box(p, 0.064, 0.022, 0.36, acc, 0, 0.072, 0.175);
    box(p, 0.04, 0.072, 0.078, DARK, 0, 0.005, 0.115); // cargador compacto
    // Cerrojo lateral
    cyl(p, 0.011, 0.011, 0.065, 6, LIGHT, 0.042, 0.09, 0.03, 0, 0, Math.PI / 2);
    // MIRA TELESCÓPICA GRANDE (+15% exagerada)
    box(p, 0.034, 0.048, 0.024, DARK, 0, 0.132, 0.045);
    box(p, 0.034, 0.048, 0.024, DARK, 0, 0.132, 0.185);
    cyl(p, 0.024, 0.024, 0.28, 8, DARK, 0, 0.168, 0.12);
    cyl(p, 0.042, 0.026, 0.11, 8, BODY, 0, 0.168, 0.305); // campana delantera grande
    cyl(p, 0.045, 0.045, 0.016, 8, acc, 0, 0.168, 0.356); // aro lente brillante
    cyl(p, 0.032, 0.024, 0.065, 8, BODY, 0, 0.168, -0.045); // ocular
    // Cañón largo y fino + freno de boca ancho hasta +0.86
    cyl(p, 0.017, 0.021, 0.44, 8, METAL, 0, 0.09, 0.59);
    box(p, 0.052, 0.044, 0.072, DARK, 0, 0.09, 0.824);
    box(p, 0.056, 0.016, 0.05, acc, 0, 0.09, 0.824);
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

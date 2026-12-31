import * as THREE from 'three';
import { CharacterAppearance, JerseyId } from '../types/game';
import { WeaponModel } from './WeaponModels';

export type AvatarEmoteId = 'none' | 'wave' | 'booyah' | 'tactical' | 'dance';

export interface AvatarAnimParams {
  dt: number;
  speed: number;
  grounded: boolean;
  crouching: boolean;
  prone: boolean;
  freefall: boolean;
  parachuting: boolean;
  aiming: boolean;
  shooting: boolean;
  leanStrafe: number;
  leanForward: number;
  velY?: number;
  jumpEdge?: boolean;
  yawDelta?: number;
  emote?: AvatarEmoteId;
  leanPeek?: number; // -1 izq, 0 centro, +1 der (asomar torso desde cobertura)
  dashing?: boolean;
  slamming?: boolean;
  doubleJumpEdge?: boolean;
}

export interface AvatarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  parachute: THREE.Group;
  cameraHeadOffset: number; // altura de la cámara sobre los ojos, en metros
  nameSprite?: THREE.Sprite;
  weaponModel?: WeaponModel;
  animate: (params: AvatarAnimParams) => void;
}

const MAX_ATLAS = 32;
// Caché LRU de texturas compartidas (atlas 512x512 por apariencia + gradiente radial 64x64)
const atlasCache = new Map<string, THREE.CanvasTexture>();
let fakeShadowTexture: THREE.CanvasTexture | null = null;

/** Libera todas las texturas en caché de avatares y sombra falsa. */
export function disposeAvatarCaches(): void {
  for (const tex of atlasCache.values()) tex.dispose();
  atlasCache.clear();
  if (fakeShadowTexture) {
    fakeShadowTexture.dispose();
    fakeShadowTexture = null;
  }
}

function getSleeveColor(jersey: JerseyId): string {
  switch (jersey) {
    case 'celeste10': return '#38bdf8';
    case 'azulgrana': return '#dc2626';
    case 'rojinegro': return '#b91c1c';
    case 'blanca': return '#f1f5f9';
    case 'marino': return '#1e3a8a';
    case 'amarillo_negro': return '#eab308';
    case 'mostaza_rayas': return '#ca8a04';
    case 'vino': return '#9f1239';
    case 'fucsia': return '#f8fafc';
    case 'lila': return '#a855f7';
    default: return '#a3e635';
  }
}

function getHairColor(hair: CharacterAppearance['hair']): string {
  if (hair === 'blonde') return '#d97706';
  if (hair === 'cap') return '#0f172a';
  if (hair === 'long_wavy') return '#241813';
  if (hair === 'pigtails') return '#331e14';
  return '#171717';
}

function getHairAccent(hair: CharacterAppearance['hair']): string {
  if (hair === 'cap') return '#38bdf8';
  if (hair === 'ponytail') return '#ec4899';
  if (hair === 'pigtails') return '#a855f7';
  return '#1f2937';
}

function getGlassesColor(glasses: CharacterAppearance['glasses']): string {
  if (glasses === 'pink') return '#f9a8d4';
  if (glasses === 'cyan') return '#38bdf8';
  return '#0f172a';
}

/**
 * Atlas 512x512 en cuadrícula 4x4 (16 celdas de 128x128) para un ÚNICO MeshStandardMaterial.
 * Fila 0 (arriba, y=0):   (0,0) Camiseta | (1,0) Mangas     | (2,0) Piel        | (3,0) Ojo
 * Fila 1 (y=128):         (0,1) Pantaloneta y muslo | (1,1) Zapatos    | (2,1) Cabello     | (3,1) Acento/Gorra
 * Fila 2 (y=256):         (0,2) Mochila  | (1,2) Dron/Cyan  | (2,2) Arma Metal  | (3,2) Lentes
 * Fila 3 (abajo, y=384):  (0,3) Paracaí. | (1,3) Franja Par | (2,3) Cuerdas     | (3,3) Pretina y media con rodilla
 */
function getAvatarAtlasTexture(appearance: CharacterAppearance): THREE.CanvasTexture {
  const face = appearance.face ?? 'sonrisa';
  const hairCol = appearance.hairColor || getHairColor(appearance.hair);
  const key = [
    appearance.jersey,
    appearance.hair,
    hairCol,
    face,
    appearance.skin,
    appearance.pants,
    appearance.shoes,
    appearance.glasses,
    appearance.pack,
  ].join('|');

  const cached = atlasCache.get(key);
  if (cached) {
    // Refresca orden LRU
    atlasCache.delete(key);
    atlasCache.set(key, cached);
    return cached;
  }

  if (atlasCache.size >= MAX_ATLAS) {
    const firstKey = atlasCache.keys().next().value;
    if (firstKey !== undefined) {
      atlasCache.get(firstKey)?.dispose();
      atlasCache.delete(firstKey);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const T = 128;

  const fillTile = (col: number, row: number, color: string, shadeBottom = true) => {
    const x = col * T;
    const y = row * T;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, T, T);
    if (shadeBottom) {
      const grad = ctx.createLinearGradient(x, y, x, y + T);
      grad.addColorStop(0, 'rgba(255,255,255,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0.16)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, T, T);
    }
  };

  // (0,0) Camiseta del barrio (128x128)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, T, T);
  ctx.clip();
  drawJerseyTile(ctx, appearance.jersey, T);
  ctx.restore();

  // (1,0) Mangas
  const sleeve = getSleeveColor(appearance.jersey);
  fillTile(1, 0, sleeve);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(T, 98, T, 8);

  // (2,0) Piel con leve sombreado suave
  fillTile(2, 0, appearance.skin);

  // (3,0) Ojo estilizado nítido con expresión según face
  {
    const ox = 3 * T;
    const oy = 0;
    ctx.fillStyle = appearance.skin;
    ctx.fillRect(ox, oy, T, T);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(ox + 64, oy + 72, 46, face === 'estrella' ? 40 : 35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = face === 'estrella' ? '#1d4ed8' : '#18181b';
    ctx.beginPath();
    ctx.arc(ox + 64, oy + 72, face === 'estrella' ? 27 : 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ox + 73, oy + 62, 9, 0, Math.PI * 2);
    ctx.fill();
    if (face === 'estrella') {
      ctx.beginPath();
      ctx.arc(ox + 52, oy + 82, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#111827';
    ctx.save();
    ctx.translate(ox + 64, oy + 26);
    if (face === 'serio') ctx.rotate(0.14);
    else if (face === 'estrella') ctx.translate(0, -6);
    ctx.fillRect(-50, -8, 100, face === 'serio' ? 18 : 15);
    ctx.restore();
  }

  // (0,1) Pantalón / Short
  // Pantaloneta deportiva con franja lateral; abajo asoma el muslo
  fillTile(0, 1, appearance.pants);
  ctx.fillStyle = '#f8fafc';
  for (const sx of [26, 90]) ctx.fillRect(sx, T, 9, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, T + 64, T, 32);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(0, T + 94, T, 34);

  // (1,1) Zapatos deportivos con suela blanca
  fillTile(1, 1, appearance.shoes);
  // Zapatilla de indoor: franjas claras y suela de goma color caramelo
  ctx.fillStyle = appearance.shoes === '#f8fafc' ? '#1d4ed8' : '#f8fafc';
  for (const k of [34, 74]) ctx.fillRect(T + k, T + 34, 16, 50);
  ctx.fillRect(T, T + 88, T, 8);
  ctx.fillStyle = '#c98b4a';
  ctx.fillRect(T, T + 96, T, 32);

  // (2,1) Cabello con color personalizable + sutil textura de mechones
  fillTile(2, 1, hairCol);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 12; i++) {
    ctx.fillRect(2 * T + i * 11, T, 3, T);
  }

  // (3,1) Acento de gorra / liga de cabello
  fillTile(3, 1, getHairAccent(appearance.hair));

  // (0,2) Mochila táctica / dron
  fillTile(0, 2, appearance.pack === 'drone_pack' ? '#1e293b' : '#4b5563');
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 2 * T + 18, T - 24, T - 36);

  // (1,2) Acento cyan dron / mira
  fillTile(1, 2, '#38bdf8', false);

  // (2,2) Boca / Expresión facial estilizada (sobre fondo piel)
  {
    const mx = 2 * T;
    const my = 2 * T;
    ctx.fillStyle = appearance.skin;
    ctx.fillRect(mx, my, T, T);
    ctx.strokeStyle = '#18181b';
    ctx.lineCap = 'round';
    ctx.lineWidth = 10;
    if (face === 'serio') {
      ctx.beginPath();
      ctx.moveTo(mx + 26, my + 68);
      ctx.quadraticCurveTo(mx + 68, my + 66, mx + 102, my + 56);
      ctx.stroke();
    } else if (face === 'estrella') {
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.arc(mx + 64, my + 54, 38, 0.08 * Math.PI, 0.92 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mx + 34, my + 54, 60, 14);
      ctx.stroke();
    } else if (face === 'guino') {
      ctx.beginPath();
      ctx.moveTo(mx + 28, my + 58);
      ctx.quadraticCurveTo(mx + 64, my + 92, mx + 102, my + 48);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(mx + 64, my + 52, 34, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // (3,2) Lentes (marco + brillo)
  const gCol = getGlassesColor(appearance.glasses);
  fillTile(3, 2, gCol, false);
  ctx.fillStyle = appearance.glasses === 'dark' ? '#020617' : 'rgba(255,255,255,0.45)';
  ctx.fillRect(3 * T + 18, 2 * T + 22, T - 36, T - 44);

  // (0,3) Paracaídas azul
  fillTile(0, 3, '#0284c7');
  // (1,3) Paracaídas franja amarilla
  fillTile(1, 3, '#facc15');
  // (2,3) Cuerdas claras
  fillTile(2, 3, '#e2e8f0', false);
  // (3,3) Cinturón oscuro
  fillTile(3, 3, appearance.pants);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(3 * T, 3 * T + 56, 64, 14);
  // Mitad derecha: rodilla arriba y media alta con dos franjas
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(3 * T + 64, 3 * T, 64, 64);
  ctx.fillStyle = sleeve;
  ctx.fillRect(3 * T + 64, 3 * T + 62, 64, 66);
  ctx.fillStyle = sleeve === '#f1f5f9' || sleeve === '#f8fafc' ? '#b91c1c' : '#f8fafc';
  ctx.fillRect(3 * T + 64, 3 * T + 68, 64, 7);
  ctx.fillRect(3 * T + 64, 3 * T + 80, 64, 7);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  atlasCache.set(key, tex);
  return tex;
}

const JERSEY_NUMBER: Partial<Record<JerseyId, string>> = {
  azulgrana: '9', rojinegro: '7', blanca: '20', marino: '5', amarillo_negro: '11', mostaza_rayas: '8', vino: '19', fucsia: '14', lila: '6', tactico: '1',
};

function drawJerseyTile(ctx: CanvasRenderingContext2D, jersey: JerseyId, s: number): void {
  if (jersey === 'celeste10') {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(42, 0, 44, s);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, s, 10);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('10', 64, 78);
  } else if (jersey === 'azulgrana') {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#1d4ed8';
      ctx.fillRect(i * 22, 0, 22, s);
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, s, 8);
  } else if (jersey === 'rojinegro') {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#111827';
      ctx.fillRect(0, i * 16, s, 16);
    }
  } else if (jersey === 'blanca') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, s, 14);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 14, s, 5);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(54, 42, 20, 24);
  } else if (jersey === 'marino') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(0, 88, s, 40);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(80, 34, 18, 22);
  } else if (jersey === 'amarillo_negro') {
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, s, 24);
    ctx.fillRect(0, 92, s, 36);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(86, 36, 18, 12);
  } else if (jersey === 'mostaza_rayas') {
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#854d0e';
    for (let y = 0; y < s; y += 12) ctx.fillRect(0, y, s, 4);
  } else if (jersey === 'vino') {
    ctx.fillStyle = '#9f1239';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#fda4af';
    ctx.fillRect(0, 96, s, 10);
  } else if (jersey === 'fucsia') {
    ctx.fillStyle = '#ec4899';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, s, 18);
    ctx.fillStyle = '#fbcfe8';
    ctx.fillRect(20, 56, 88, 12);
  } else if (jersey === 'lila') {
    ctx.fillStyle = '#a855f7';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#f5d0fe';
    ctx.fillRect(0, 100, s, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(54, 40, 20, 20);
  } else {
    // Arquero
    ctx.fillStyle = '#a3e635';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#14532d';
    for (let i = 0; i < 4; i++) ctx.fillRect(0, 84 + i * 12, s, 5);
  }
  // Uniforme de equipo: número al pecho, cuello en V y ribete a los lados
  const num = JERSEY_NUMBER[jersey];
  if (num) {
    ctx.font = '900 50px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    const light = jersey === 'blanca';
    ctx.strokeStyle = light ? '#f8fafc' : '#0f172a';
    ctx.fillStyle = light ? '#b91c1c' : '#ffffff';
    ctx.strokeText(num, 64, 84);
    ctx.fillText(num, 64, 84);
  }
  ctx.fillStyle = jersey === 'blanca' ? '#b91c1c' : '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(38, 0);
  ctx.lineTo(64, 24);
  ctx.lineTo(90, 0);
  ctx.fill();
  ctx.fillRect(0, 0, 5, s);
  ctx.fillRect(s - 5, 0, 5, s);
  // Sombreado sutil de volumen del pecho a la cintura
  const grad = ctx.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
}

/** Remapea los UVs de una geometría hacia la celda (col, row) del atlas 4x4 (512x512). */
function remapUV<T extends THREE.BufferGeometry>(geo: T, col: number, row: number, pad = 0.015, w = 1): T {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  const tile = 0.25;
  const u0 = col * tile + pad;
  const u1 = (col + w) * tile - pad;
  // En Three.js CanvasTexture flipY = true por defecto: row 0 queda en v=[0.75..1.0]
  const v1 = 1 - row * tile - pad;
  const v0 = 1 - (row + 1) * tile + pad;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geo;
}

/** Crea sombra falsa radial 64x64 de bajo costo (cero shadow maps). */
export function createFakeShadow(): THREE.Mesh {
  if (!fakeShadowTexture) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    fakeShadowTexture = new THREE.CanvasTexture(c);
    fakeShadowTexture.needsUpdate = true;
  }

  const geo = new THREE.PlaneGeometry(1.1, 1.1);
  const mat = new THREE.MeshBasicMaterial({
    map: fakeShadowTexture,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.02;
  return mesh;
}

/** `behindWalls`: solo los compañeros se ven a través de las paredes, nunca los rivales. */
export function createNameTagSprite(name: string, accent = '#22c55e', behindWalls = true): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 18, 28, 0.78)';
  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 44, 14);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 16), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: !behindWalls, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.6, 0.4, 1);
  return sprite;
}

/** Torso esculpido atlético: proporciones humanas más naturales con hombros suaves y cintura entallada. */
function buildSculptedTorsoGeo(): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(0.46, 0.64, 0.27, 2, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > 0.2) {
      // Hombros redondeados suaves (elimina esquinas de caja)
      pos.setXYZ(i, x * 0.96, y, z * 0.88);
    } else if (y < -0.1) {
      // Cintura inferior entallada
      pos.setXYZ(i, x * 0.8, y, z * 0.84);
    } else if (Math.abs(y) < 0.08) {
      pos.setXYZ(i, x * 0.88, y, z * 0.94);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return remapUV(geo, 0, 0);
}

export function buildAvatar(appearance: CharacterAppearance, showNameTag = false): AvatarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Material único MeshStandardMaterial con atlas 512x512 y polygonOffset anti z-fighting
  const atlasTex = getAvatarAtlasTexture(appearance);
  const mat = new THREE.MeshStandardMaterial({
    map: atlasTex,
    roughness: 0.78,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // === TORSO Y CINTURA ===
  const torso = new THREE.Mesh(buildSculptedTorsoGeo(), mat);
  torso.position.set(0, 1.07, 0);
  bodyGroup.add(torso);

  const belt = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.385, 0.09, 0.24), 3, 3, 0.015, 0.5), mat);
  belt.position.set(0, 0.74, 0);
  bodyGroup.add(belt);

  const neck = new THREE.Mesh(remapUV(new THREE.CylinderGeometry(0.06, 0.072, 0.1, 6, 1, true), 2, 0), mat);
  neck.position.set(0, 1.43, 0);
  bodyGroup.add(neck);

  // === CABEZA (IcosahedronGeometry(0.16, 1) escalada (1, 1.15, 0.95)) ===
  const head = new THREE.Mesh(remapUV(new THREE.IcosahedronGeometry(0.16, 1), 2, 0), mat);
  head.scale.set(1, 1.15, 0.95);
  head.position.set(0, 1.62, 0.01);
  bodyGroup.add(head);

  // Ojos y boca expresiva: hijos de la cabeza (z=0.156 evita z-fighting)
  const eyeGeo = remapUV(new THREE.PlaneGeometry(0.045, 0.035), 3, 0, 0.008);
  const eyeL = new THREE.Mesh(eyeGeo, mat);
  eyeL.position.set(-0.056, 0.015, 0.156);
  eyeL.rotation.y = -0.18;
  const eyeR = new THREE.Mesh(eyeGeo, mat);
  eyeR.position.set(0.056, 0.015, 0.156);
  eyeR.rotation.y = 0.18;
  if (appearance.face === 'guino') {
    eyeR.scale.y = 0.22;
  }
  const mouth = new THREE.Mesh(remapUV(new THREE.PlaneGeometry(0.068, 0.032), 2, 2, 0.01), mat);
  mouth.position.set(0, -0.052, 0.156);
  head.add(eyeL, eyeR, mouth);

  // Peinados / Gorra (estilizados, sin cubos pesados, usando el mismo atlas)
  attachHair(head, appearance.hair, mat);

  // Lentes opcionales (usando celda 3,2 del atlas)
  if (appearance.glasses && appearance.glasses !== 'none') {
    const lensGeo = remapUV(new THREE.BoxGeometry(0.062, 0.046, 0.018), 3, 2);
    const glL = new THREE.Mesh(lensGeo, mat);
    glL.position.set(-0.056, 0.016, 0.166);
    const glR = new THREE.Mesh(lensGeo, mat);
    glR.position.set(0.056, 0.016, 0.166);
    const bridge = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.038, 0.014, 0.016), 3, 2), mat);
    bridge.position.set(0, 0.022, 0.168);
    head.add(glL, glR, bridge);
  }

  // === PIERNAS ARTICULADAS (CapsuleGeometry capSegments=2, radialSegments=6 + kneeL/R) ===
  // Pantaloneta suelta sobre el muslo, y media alta con la rodilla al aire, cada una en una sola pieza
  const lathe = (pts: Array<[number, number]>) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 8);
  const thighGeo = remapUV(lathe([[0.066, -0.19], [0.076, -0.1], [0.122, -0.108], [0.112, 0.06], [0.07, 0.19]]), 0, 1);
  const shinGeo = remapUV(lathe([[0.05, -0.17], [0.07, 0.0], [0.068, 0.09], [0.072, 0.13], [0.03, 0.2]]), 3.5, 3, 0.015, 0.5);
  const shoeGeo = remapUV(new THREE.BoxGeometry(0.15, 0.1, 0.25), 1, 1);

  const buildLeg = (sideX: number) => {
    const hip = new THREE.Group();
    hip.position.set(sideX, 0.72, 0);

    const thigh = new THREE.Mesh(thighGeo, mat);
    thigh.position.set(0, -0.17, 0);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.34, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(shinGeo, mat);
    shin.position.set(0, -0.16, 0);
    knee.add(shin);

    const shoe = new THREE.Mesh(shoeGeo, mat);
    shoe.position.set(0, -0.33, 0.045);
    knee.add(shoe);

    bodyGroup.add(hip);
    return { hip, knee };
  };

  const legL = buildLeg(-0.115);
  const legR = buildLeg(0.115);
  const leftLeg = legL.hip;
  const rightLeg = legR.hip;
  const kneeL = legL.knee;
  const kneeR = legR.knee;

  // === BRAZOS ARTICULADOS (CapsuleGeometry capSegments=2, radialSegments=6 + elbowL/R) ===
  const upperArmGeo = remapUV(new THREE.CapsuleGeometry(0.064, 0.16, 2, 6), 1, 0);
  const forearmGeo = remapUV(new THREE.CapsuleGeometry(0.054, 0.16, 2, 6), 2, 0);
  const handGeo = remapUV(new THREE.OctahedronGeometry(0.054, 0), 2, 0);

  const buildArm = (sideX: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideX, 1.33, 0);

    const upper = new THREE.Mesh(upperArmGeo, mat);
    upper.position.set(0, -0.13, 0);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.26, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(forearmGeo, mat);
    forearm.position.set(0, -0.13, 0);
    elbow.add(forearm);

    const hand = new THREE.Mesh(handGeo, mat);
    hand.position.set(0, -0.26, 0.01);
    elbow.add(hand);

    bodyGroup.add(shoulder);
    return { shoulder, elbow };
  };

  const armL = buildArm(-0.285);
  const armR = buildArm(0.285);
  const leftArm = armL.shoulder;
  const rightArm = armR.shoulder;
  const elbowL = armL.elbow;
  const elbowR = armR.elbow;

  // Arma 3D estilizada en la mano derecha (origen en empuñadura, cañón +Z)
  const blasterGroup = new THREE.Group();
  blasterGroup.position.set(0, -0.26, 0.02);
  elbowR.add(blasterGroup);
  const weaponModel = new WeaponModel('m4_suburbio');
  weaponModel.root.scale.setScalar(1.18); // algo exagerada: el arma debe reconocerse de lejos
  blasterGroup.add(weaponModel.root);

  // Mochila / Dron en espalda (-Z)
  if (appearance.pack !== 'none') {
    const bag = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.33, 0.4, 0.15), 0, 2), mat);
    bag.position.set(0, 1.08, -0.21);
    bodyGroup.add(bag);
    if (appearance.pack === 'drone_pack') {
      const strip = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.22, 0.07, 0.04), 1, 2), mat);
      strip.position.set(0, 0.08, -0.085);
      bag.add(strip);
    }
  }

  // Paracaídas ligero (mismo atlas)
  const parachute = new THREE.Group();
  const canopyMain = new THREE.Mesh(remapUV(new THREE.BoxGeometry(2.6, 0.12, 1.25), 0, 3), mat);
  canopyMain.position.set(0, 3.25, 0);
  const canopyMid = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.68, 0.14, 1.28), 1, 3), mat);
  canopyMid.position.set(0, 3.26, 0);
  const cordGeo = remapUV(new THREE.CylinderGeometry(0.014, 0.014, 1.95, 4, 1, true), 2, 3);
  const cordL = new THREE.Mesh(cordGeo, mat);
  cordL.position.set(-0.5, 2.25, 0);
  cordL.rotation.z = 0.34;
  const cordR = new THREE.Mesh(cordGeo, mat);
  cordR.position.set(0.5, 2.25, 0);
  cordR.rotation.z = -0.34;
  parachute.add(canopyMain, canopyMid, cordL, cordR);
  parachute.visible = false;
  root.add(parachute);

  let nameSprite: THREE.Sprite | undefined;
  if (showNameTag) {
    nameSprite = createNameTagSprite(appearance.name);
    nameSprite.position.set(0, 2.15, 0);
    root.add(nameSprite);
  }

  // Escalado ligero por complexión/estatura (compact / normal / tall)
  const buildScaleX = appearance.build === 'tall' ? 1.12 : appearance.build === 'compact' ? 0.9 : 1.0;
  const buildScaleY = appearance.build === 'tall' ? 1.08 : appearance.build === 'compact' ? 0.89 : 1.0;
  bodyGroup.scale.set(buildScaleX, buildScaleY, buildScaleX);
  const cameraHeadOffset = 1.62 * buildScaleY; // 1.62 = altura de ojos en escala 1.0

  // Estado interno primitivo para animate() — cero allocaciones por frame
  let animTime = 0;
  let prevGrounded = true;
  let prevVelY = 0;
  let landCompress = 0;
  let crouchBlend = 0;
  let proneBlend = 0;
  let wasShooting = false;
  let recoilPulse = 0;
  let jumpAnticipTimer = 0;
  let flipProgress = 0;
  let flipping = false;

  return {
    root,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    kneeL,
    kneeR,
    elbowL,
    elbowR,
    parachute,
    cameraHeadOffset,
    nameSprite,
    weaponModel,
    animate(p: AvatarAnimParams) {
      const { dt, speed, grounded, crouching, prone, freefall, parachuting, aiming, shooting, leanStrafe, leanForward } = p;
      animTime += dt;
      parachute.visible = parachuting;

      // Compresión al aterrizar proporcional a velocidad de caída
      if (!prevGrounded && grounded) {
        const fallSpeed = Math.max(0, -(p.velY ?? prevVelY));
        landCompress = THREE.MathUtils.clamp(fallSpeed / 12, 0.25, 1);
      }
      if (p.jumpEdge || (prevGrounded && !grounded && (p.velY ?? 0) > 1)) {
        jumpAnticipTimer = 0.06;
      }
      if (p.doubleJumpEdge) {
        flipping = true;
        flipProgress = 0;
      }
      if (flipping) {
        flipProgress += dt / 0.42;
        if (flipProgress >= 1 || grounded) {
          flipping = false;
          flipProgress = 0;
        }
      }
      prevGrounded = grounded;
      prevVelY = p.velY ?? 0;
      if (landCompress > 0) landCompress = Math.max(0, landCompress - dt * 5);
      if (jumpAnticipTimer > 0) jumpAnticipTimer = Math.max(0, jumpAnticipTimer - dt);

      // Recoil edge-triggered (pulsos discretos por disparo, no seno continuo)
      const shootingEdge = shooting && !wasShooting;
      wasShooting = shooting;
      if (shootingEdge) recoilPulse = 1;
      recoilPulse = Math.max(0, recoilPulse - dt * 14);
      const recoil = recoilPulse * 0.06;

      crouchBlend = THREE.MathUtils.damp(crouchBlend, crouching && !prone ? 1 : 0, 10, dt);
      proneBlend = THREE.MathUtils.damp(proneBlend, prone ? 1 : 0, 10, dt);

      let bodyTargetY = 0;
      let bodyTargetPitch = recoilPulse * 0.03;
      let bodyTargetRoll = 0;

      if (crouchBlend > 0.001) {
        bodyTargetY -= 0.28 * crouchBlend;
        bodyTargetPitch += 0.16 * crouchBlend;
      }
      if (proneBlend > 0.001) {
        // Pivote de bodyGroup está en los pies (y=0); al inclinar +1.28 rad hacia adelante, elevar +0.24m mantiene el cuerpo sobre el suelo sin hundirse
        bodyTargetY += 0.24 * proneBlend;
        bodyTargetPitch += 1.28 * proneBlend;
        bodyTargetRoll += 0.04 * proneBlend;
      }

      if (freefall) {
        bodyTargetPitch += 0.55;
        bodyTargetY -= 0.1;
      } else if (parachuting) {
        bodyTargetPitch += 0.1 + Math.sin(animTime * 1.4) * 0.05;
        bodyTargetRoll += Math.sin(animTime * 1.1) * 0.09;
        bodyTargetY += 0.05;
      }

      if (grounded && !prone) {
        if (speed < 0.2) {
          // Respiración sutil en reposo
          bodyTargetY += Math.sin(animTime * 1.8) * 0.012;
        } else {
          const sp = Math.min(1, speed / 5.2);
          bodyTargetRoll += -leanStrafe * 0.13 * sp;
          bodyTargetPitch += leanForward * 0.09 * sp;
          if (speed > 0.4) {
            bodyTargetY += Math.abs(Math.sin(animTime * Math.max(2.6, speed * 1.55))) * 0.045 * sp;
          }
        }
      }
      if (speed > 6.2 && grounded && !prone) {
        const sprintAmt = Math.min(1, (speed - 6.2) / 2.6);
        bodyTargetPitch += 0.14 * sprintAmt;
      }
      if (landCompress > 0) {
        bodyTargetY -= 0.14 * landCompress;
        bodyTargetPitch += 0.08 * landCompress;
      }
      if (jumpAnticipTimer > 0) {
        bodyTargetY -= 0.08;
      }

      // Asomar torso Izq/Der (Q / E o botones ↖ / ↗) + poses dramáticas de Dash y Slam
      const peek = p.leanPeek ?? 0;
      if (Math.abs(peek) > 0.01 && !prone && !freefall && !parachuting) {
        bodyTargetRoll += -peek * 0.34;
      }
      if (p.dashing) {
        bodyTargetPitch += 0.38;
        bodyTargetY -= 0.08;
      } else if (p.slamming) {
        bodyTargetPitch += 0.45;
      }

      // === EMOTES EN LOBBY / CELEBRACIÓN (cero allocaciones) ===
      const emote = p.emote ?? 'none';
      if (emote === 'wave') {
        bodyTargetY += Math.sin(animTime * 4) * 0.025;
        bodyTargetRoll += Math.sin(animTime * 3) * 0.06;
      } else if (emote === 'booyah') {
        bodyTargetY += Math.abs(Math.sin(animTime * 6.5)) * 0.18;
        bodyTargetPitch -= 0.08;
      } else if (emote === 'tactical') {
        bodyTargetY -= 0.2;
        bodyTargetPitch += 0.12;
      } else if (emote === 'dance') {
        bodyTargetY += Math.abs(Math.sin(animTime * 7.2)) * 0.095;
        bodyTargetRoll += Math.sin(animTime * 3.6) * 0.14;
      }

      bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, bodyTargetY, 12, dt);
      if (flipping) {
        // Voltereta aérea acrobática 360° al hacer Doble Salto!
        bodyGroup.rotation.x = flipProgress * Math.PI * 2;
      } else {
        bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, bodyTargetPitch, 10, dt);
      }
      bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, bodyTargetRoll, 12, dt);
      // Head-look parcial del torso al girar cámara
      const lookYaw = THREE.MathUtils.clamp(-(p.yawDelta ?? 0) * 6, -0.25, 0.25);
      bodyGroup.rotation.y = THREE.MathUtils.damp(bodyGroup.rotation.y, lookYaw, 10, dt);

      // === PIERNAS + FLEXIÓN REAL DE RODILLAS (kneeL / kneeR) ===
      const strideFreq = Math.max(2.6, speed * 1.55);
      const strideAmp = Math.min(1, speed / 5.5) * 0.82;
      const phase = animTime * strideFreq;
      const strideL = Math.sin(phase) * strideAmp;
      const strideR = -strideL;

      let hipTargetL = 0;
      let hipTargetR = 0;
      let kneeTargetL = 0;
      let kneeTargetR = 0;

      if (prone) {
        const crawl = speed > 0.15 ? Math.sin(animTime * 6) * 0.16 : 0;
        hipTargetL = -0.14 + crawl;
        hipTargetR = -0.14 - crawl;
        kneeTargetL = 0.25 + Math.max(0, crawl);
        kneeTargetR = 0.25 + Math.max(0, -crawl);
      } else if (crouching) {
        const cStride = speed > 0.15 ? strideL * 0.45 : 0;
        hipTargetL = -0.78 + cStride;
        hipTargetR = -0.78 - cStride;
        kneeTargetL = 0.92 - cStride * 0.35;
        kneeTargetR = 0.92 + cStride * 0.35;
      } else if (freefall) {
        hipTargetL = -0.28;
        hipTargetR = -0.28;
        kneeTargetL = 0.55;
        kneeTargetR = 0.55;
      } else if (parachuting) {
        const sway = Math.sin(animTime * 2.0) * 0.1;
        hipTargetL = -0.14 + sway;
        hipTargetR = -0.14 - sway;
        kneeTargetL = 0.32;
        kneeTargetR = 0.32;
      } else if (!grounded) {
        hipTargetL = -0.45;
        hipTargetR = 0.22;
        kneeTargetL = 0.78;
        kneeTargetR = 0.42;
      } else if (speed > 0.15) {
        hipTargetL = strideL;
        hipTargetR = strideR;
        kneeTargetL = Math.max(0.08, (Math.cos(phase) * 0.5 + 0.5) * strideAmp * 1.15);
        kneeTargetR = Math.max(0.08, (-Math.cos(phase) * 0.5 + 0.5) * strideAmp * 1.15);
      } else if (emote === 'booyah') {
        const hop = Math.abs(Math.sin(animTime * 6.5));
        hipTargetL = -0.25 * hop;
        hipTargetR = 0.2 * hop;
        kneeTargetL = 0.45 * hop;
        kneeTargetR = 0.45 * hop;
      } else if (emote === 'tactical') {
        hipTargetL = -0.58;
        hipTargetR = -0.45;
        kneeTargetL = 0.72;
        kneeTargetR = 0.58;
      } else if (emote === 'dance') {
        const beat = Math.sin(animTime * 7.2);
        hipTargetL = beat * 0.35;
        hipTargetR = -beat * 0.35;
        kneeTargetL = Math.max(0.08, beat * 0.45 + 0.3);
        kneeTargetR = Math.max(0.08, -beat * 0.45 + 0.3);
      } else {
        kneeTargetL = 0.06;
        kneeTargetR = 0.06;
      }

      leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, hipTargetL, 18, dt);
      rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, hipTargetR, 18, dt);
      kneeL.rotation.x = THREE.MathUtils.damp(kneeL.rotation.x, kneeTargetL, 18, dt);
      kneeR.rotation.x = THREE.MathUtils.damp(kneeR.rotation.x, kneeTargetR, 18, dt);

      // === BRAZOS + FLEXIÓN REAL DE CODOS (elbowL / elbowR) ===
      let armLX = 0;
      let armLZ = 0;
      let armRX = -0.1;
      let armRZ = 0;
      let elbLX = -0.22;
      let elbRX = -0.28;

      if (aiming || shooting) {
        armRX = -1.18 + recoil;
        armRZ = -0.08;
        elbRX = -0.35 + recoil * 0.5;
        armLX = -0.92;
        armLZ = 0.42;
        elbLX = -0.95;
      } else if (prone) {
        armRX = -1.2;
        armLX = -1.2;
        elbRX = -0.55;
        elbLX = -0.55;
      } else if (freefall) {
        armRX = -0.55;
        armLX = -0.55;
        armRZ = 0.85;
        armLZ = -0.85;
        elbRX = -0.35;
        elbLX = -0.35;
      } else if (parachuting) {
        armRX = -2.45;
        armLX = -2.45;
        armRZ = 0.25;
        armLZ = -0.25;
        elbRX = -0.32;
        elbLX = -0.32;
      } else if (emote === 'wave') {
        armLX = -2.45;
        armLZ = -0.35 + Math.sin(animTime * 11) * 0.38;
        elbLX = -0.45 + Math.sin(animTime * 11) * 0.2;
        armRX = -0.32;
        elbRX = -0.55;
      } else if (emote === 'booyah') {
        const pump = Math.sin(animTime * 13) * 0.24;
        armLX = -2.65 + pump;
        armLZ = -0.32;
        elbLX = -0.3;
        armRX = -2.55 - pump;
        armRZ = 0.32;
        elbRX = -0.35;
      } else if (emote === 'tactical') {
        armRX = -1.18;
        armRZ = -0.08;
        elbRX = -0.35;
        armLX = -0.92;
        armLZ = 0.42;
        elbLX = -0.95;
      } else if (emote === 'dance') {
        const groove = Math.sin(animTime * 7.2);
        armLX = -0.95 + groove * 0.65;
        armLZ = -0.45 - Math.abs(groove) * 0.25;
        elbLX = -0.95;
        armRX = -0.95 - groove * 0.65;
        armRZ = 0.45 + Math.abs(groove) * 0.25;
        elbRX = -0.95;
      } else if (grounded && speed > 0.15) {
        const runBend = Math.min(1, speed / 7.5);
        armRX = strideL * 0.72;
        armLX = strideR * 0.72;
        elbRX = -0.42 - runBend * 0.55;
        elbLX = -0.42 - runBend * 0.55;
      }

      rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, armRX, 18, dt);
      rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, armRZ, 16, dt);
      leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, armLX, 18, dt);
      leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, armLZ, 16, dt);
      elbowR.rotation.x = THREE.MathUtils.damp(elbowR.rotation.x, elbRX, 18, dt);
      elbowL.rotation.x = THREE.MathUtils.damp(elbowL.rotation.x, elbLX, 18, dt);

      // Compensación de orientación del arma: apunta siempre al frente (incluyendo prone, peek y sprint lean)
      blasterGroup.rotation.x = -(bodyGroup.rotation.x + rightArm.rotation.x + elbowR.rotation.x);
      blasterGroup.rotation.z = -bodyGroup.rotation.z * 0.7;
      weaponModel.update(dt);
    },
  };
}

function attachHair(
  head: THREE.Mesh,
  hair: CharacterAppearance['hair'],
  mat: THREE.MeshStandardMaterial,
): void {
  // Casquete craneal redondeado base (80 tris, sigue la forma de la cabeza sin bloques)
  const cap = new THREE.Mesh(remapUV(new THREE.IcosahedronGeometry(0.168, 1), 2, 1), mat);
  cap.scale.set(1.02, 0.72, 1.02);
  cap.position.set(0, 0.068, -0.012);
  head.add(cap);

  if (hair === 'cap') {
    const brim = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.24, 0.025, 0.14), 3, 1), mat);
    brim.position.set(0, 0.085, 0.145);
    head.add(brim);
  } else if (hair === 'bangs' || hair === 'taper') {
    const front = new THREE.Mesh(remapUV(new THREE.BoxGeometry(0.22, 0.055, 0.06), 2, 1), mat);
    front.position.set(0, 0.095, 0.125);
    head.add(front);
  } else if (hair === 'curly') {
    cap.scale.set(1.1, 0.85, 1.08);
    cap.position.set(0, 0.085, -0.008);
  } else if (hair === 'long_wavy') {
    const back = new THREE.Mesh(remapUV(new THREE.CapsuleGeometry(0.12, 0.24, 2, 6), 2, 1), mat);
    back.scale.set(1.2, 1, 0.55);
    back.position.set(0, -0.1, -0.11);
    head.add(back);
  } else if (hair === 'ponytail') {
    const tie = new THREE.Mesh(remapUV(new THREE.OctahedronGeometry(0.04, 0), 3, 1), mat);
    tie.position.set(0, 0.06, -0.16);
    const tail = new THREE.Mesh(remapUV(new THREE.CapsuleGeometry(0.05, 0.22, 2, 6), 2, 1), mat);
    tail.position.set(0, -0.06, -0.2);
    tail.rotation.x = 0.22;
    head.add(tie, tail);
  } else if (hair === 'pigtails') {
    const tailGeo = remapUV(new THREE.CapsuleGeometry(0.042, 0.18, 2, 6), 2, 1);
    const tieGeo = remapUV(new THREE.OctahedronGeometry(0.032, 0), 3, 1);
    for (const sx of [-1, 1]) {
      const tie = new THREE.Mesh(tieGeo, mat);
      tie.position.set(sx * 0.155, 0.05, -0.04);
      const tail = new THREE.Mesh(tailGeo, mat);
      tail.position.set(sx * 0.185, -0.06, -0.05);
      tail.rotation.z = sx * -0.18;
      head.add(tie, tail);
    }
  }
}

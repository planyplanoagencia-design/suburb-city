import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, PoiLabel, WalkableSurface } from '../types/game';
import {
  getAlleyConcreteTexture,
  getAsphaltTexture,
  getAwningTexture,
  getBarredDoorTexture,
  getCourtTexture,
  getDatsunTailgateTexture,
  getDirtAlleyTexture,
  getEsteroWaterTexture,
  getHouseWallTexture,
  getIronGateTexture,
  getShopShutterTexture,
  getSidewalkTexture,
  getStoneWainscotWallTexture,
  getWindowGrilleTexture,
  getZincRoofTexture,
  makeSignTexture,
} from './ProceduralTextures';
import type { VehicleKind } from './VehicleSystem';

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
  waterMesh: THREE.Mesh;
}

interface HouseSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  floors: 1 | 2;
  color: string;
  isBlock?: boolean;
  stoneWainscot?: boolean;
  hasPergola?: boolean;
  blackGateFace?: 'n' | 's' | 'e' | 'w';
  shopSign?: string;
  shopFace?: 'n' | 's' | 'e' | 'w';
  awningAlt?: boolean;
  balconyFace?: 'n' | 's' | 'e' | 'w';
  zincOverhangFace?: 'n' | 's' | 'e' | 'w';
  climbableStairs?: 'east' | 'west';
  hasTank?: boolean;
  hasAntenna?: boolean;
}

/**
 * Mapa compacto y fiel al Suburbio real de Guayaquil (124×124 m, 2 barrios enfrentados):
 * - Norte (z=-62..-40): Estero Salado + Malecón sobre Chambers
 * - Calle Chambers (z=-31, E-O) y Jaime Puig Arosemena (z=+26, E-O)
 * - Barrio La 20 — Genaro Cucalón Jiménez (x=-24, N-S)
 * - Barrio La 19 — Samborondón (x=+24, N-S)
 * - Callejón de Chambers (pasaje peatonal cruzando la manzana central en z=-2 y x=0)
 */
export function buildSuburbMap(): MapBuildResult {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const surfaces: WalkableSurface[] = [];
  const buildingsForMinimap: Array<{ x: number; z: number; w: number; d: number; color: string }> = [];
  const lootSpawns: Array<{ x: number; y: number; z: number }> = [];

  // 1. Suelo urbano (aceras de hormigón)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF_SIZE * 2 + 30, MAP_HALF_SIZE * 2 + 30),
    new THREE.MeshLambertMaterial({ map: getSidewalkTexture(28, 28) }),
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  // Materiales compartidos (fusionados por mergeStatic en pocos draw calls)
  const zincMat = new THREE.MeshLambertMaterial({ map: getZincRoofTexture(false) });
  const zincRustMat = new THREE.MeshLambertMaterial({ map: getZincRoofTexture(true) });
  const doorMat = new THREE.MeshLambertMaterial({ map: getBarredDoorTexture() });
  const gateMat = new THREE.MeshLambertMaterial({ map: getIronGateTexture() });
  const slabMat = new THREE.MeshLambertMaterial({ color: '#94a3b8' });
  const winMat = new THREE.MeshLambertMaterial({ map: getWindowGrilleTexture() });
  const shutterMat = new THREE.MeshLambertMaterial({ map: getShopShutterTexture() });
  const darkMetalMat = new THREE.MeshLambertMaterial({ color: '#334155' });
  const steelStairMat = new THREE.MeshLambertMaterial({ color: '#475569' });
  const stairTreadMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const corniceMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });
  const frameMat = new THREE.MeshLambertMaterial({ color: '#e2e8f0' });
  const curbYellowMat = new THREE.MeshLambertMaterial({ color: '#eab308' });
  const curbGrayMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });
  const waterTankMat = new THREE.MeshLambertMaterial({ color: '#1d4ed8' });
  const blackTankMat = new THREE.MeshLambertMaterial({ color: '#1e293b' });
  const acMat = new THREE.MeshLambertMaterial({ color: '#f1f5f9' });
  const acFanMat = new THREE.MeshLambertMaterial({ color: '#334155' });
  const awningRedMat = new THREE.MeshLambertMaterial({ map: getAwningTexture('#dc2626', '#f8fafc') });
  const awningBlueMat = new THREE.MeshLambertMaterial({ map: getAwningTexture('#0284c7', '#fef08a') });
  const poleMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const cableMat = new THREE.LineBasicMaterial({ color: '#0f172a' });
  const stripeMat = new THREE.MeshBasicMaterial({
    color: '#facc15',
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const zebraMat = new THREE.MeshBasicMaterial({
    color: '#f1f5f9',
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  // 2. ESTERO SALADO en el borde NORTE junto a Chambers (z = -67 .. -41.5, dejando franja para las casas del Callejón!)
  const waterTex = getEsteroWaterTexture();
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF_SIZE * 2 + 28, 26),
    new THREE.MeshLambertMaterial({ map: waterTex }),
  );
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(0, 0.06, -54.5);
  group.add(waterMesh);

  // Muro bajo del Malecón sobre el Estero Salado
  const seawallMat = new THREE.MeshLambertMaterial({ map: getHouseWallTexture('#94a3b8', true) });
  const seawall = new THREE.Mesh(new THREE.BoxGeometry(MAP_HALF_SIZE * 2 + 20, 1.0, 0.9), seawallMat);
  seawall.position.set(0, 0.5, -41.8);
  group.add(seawall);
  colliders.push({
    minX: -MAP_HALF_SIZE - 8,
    maxX: MAP_HALF_SIZE + 8,
    minY: 0,
    maxY: 1.2,
    minZ: -42.3,
    maxZ: -41.3,
    tag: 'seawall',
  });
  colliders.push({
    minX: -MAP_HALF_SIZE - 8,
    maxX: MAP_HALF_SIZE + 8,
    minY: 0,
    maxY: 4,
    minZ: -MAP_HALF_SIZE - 10,
    maxZ: -42.3,
    tag: 'water',
  });

  // 3. RED VIAL COMPACTA Y REAL (Chambers, Genaro Cucalón/La 20, Samborondón/La 19, Jaime Puig Arosemena)
  const addRoad = (x: number, z: number, w: number, d: number, vertical: boolean, hasDashes = false) => {
    const roadMat = new THREE.MeshLambertMaterial({
      map: getAsphaltTexture(vertical ? 1 : 9, vertical ? 9 : 1),
      polygonOffset: true,
      polygonOffsetFactor: vertical ? -2 : -1,
      polygonOffsetUnits: vertical ? -2 : -1,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, vertical ? 0.036 : 0.024, z);
    group.add(road);

    // En Guayaquil solo la vía principal (Chambers) lleva rayado sutil; las calles residenciales son asfalto gris real
    if (!hasDashes) return;
    const len = vertical ? d : w;
    const count = Math.floor(len / 8.5);
    for (let i = 0; i < count; i++) {
      const offset = -len / 2 + 4 + i * 8.5;
      const worldCoord = (vertical ? z : x) + offset;
      if (vertical && (Math.abs(worldCoord + 31) < 6.5 || Math.abs(worldCoord - 26) < 6.5)) continue;
      if (!vertical && (Math.abs(worldCoord + 24) < 6.5 || Math.abs(worldCoord - 24) < 6.5)) continue;
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(vertical ? 0.18 : 2.6, vertical ? 2.6 : 0.18),
        stripeMat,
      );
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(vertical ? x : x + offset, 0.06, vertical ? z + offset : z);
      group.add(dash);
    }
  };

  // Calle Chambers pavimentada (E-O desde La 20 hacia La 19 y este, z = -31)
  addRoad(16.5, -31, 91, 10.6, false, true);
  // EL CALLEJÓN DE CHAMBERS (calle terrosa/lastrada real al oeste de La 20, base del Bando Aliado!)
  const dirtAlleyMat = new THREE.MeshLambertMaterial({
    map: getDirtAlleyTexture(4, 1),
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const dirtAlley = new THREE.Mesh(new THREE.PlaneGeometry(31, 10.2), dirtAlleyMat);
  dirtAlley.rotation.x = -Math.PI / 2;
  dirtAlley.position.set(-44.5, 0.028, -31);
  group.add(dirtAlley);

  // Calle Jaime Puig Arosemena (E-O paralela sur, z = +26)
  addRoad(0, 26, MAP_HALF_SIZE * 2, 9.8, false, false);
  // Calle 20 — Genaro Cucalón Jiménez (N-S, x = -24) — BORDE OESTE DE LA CUADRA
  addRoad(-24, 11, 10.2, 102, true, false);
  // Calle 19 — Samborondón (N-S, x = +24) — BASE BANDO RIVAL
  addRoad(24, 11, 10.2, 102, true, false);

  // 3B. CALLEJÓN DE CHAMBERS (pasaje peatonal en cruz cortando la manzana central entre La 20 y La 19!)
  const alleyEWMat = new THREE.MeshLambertMaterial({
    map: getAlleyConcreteTexture(9, 1),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const alleyEW = new THREE.Mesh(new THREE.PlaneGeometry(42, 4.4), alleyEWMat);
  alleyEW.rotation.x = -Math.PI / 2;
  alleyEW.position.set(0, 0.048, -2);
  group.add(alleyEW);

  const alleyNSMat = new THREE.MeshLambertMaterial({
    map: getAlleyConcreteTexture(1, 10),
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const alleyNS = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 52), alleyNSMat);
  alleyNS.rotation.x = -Math.PI / 2;
  alleyNS.position.set(0, 0.056, -2.5);
  group.add(alleyNS);

  // Pasos cebra + bordillos amarillos en las 4 esquinas principales (20 y Chambers, 19 y Chambers, 20 y Puig, 19 y Puig)
  for (const [ix, iz] of [
    [-24, -31],
    [24, -31],
    [-24, 26],
    [24, 26],
  ]) {
    for (let i = -3; i <= 3; i++) {
      const zS = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 2.4), zebraMat);
      zS.rotation.x = -Math.PI / 2;
      zS.position.set(ix + i * 1.35, 0.068, iz + 6.8);
      group.add(zS);
      const zE = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.7), zebraMat);
      zE.rotation.x = -Math.PI / 2;
      zE.position.set(ix + (ix < 0 ? 6.8 : -6.8), 0.068, iz + i * 1.35);
      group.add(zE);
    }
    for (const sx of [-5.8, 5.8]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.34), curbYellowMat);
      curb.position.set(ix + sx, 0.07, iz + 5.6);
      group.add(curb);
    }
  }

  // 4. CASAS REALES DEL SUBURBIO (paleta exacta de las fotos reales del Callejón de Chambers, La 20 y La 19!)
  const wallMats = new Map<string, THREE.MeshLambertMaterial>();
  const getWallMat = (hex: string, isBlock?: boolean, stoneWainscot?: boolean): THREE.MeshLambertMaterial => {
    const key = `${hex}_${isBlock ? 1 : 0}_${stoneWainscot ? 1 : 0}`;
    let m = wallMats.get(key);
    if (!m) {
      const tex = stoneWainscot ? getStoneWainscotWallTexture(hex) : getHouseWallTexture(hex, isBlock);
      m = new THREE.MeshLambertMaterial({ map: tex });
      wallMats.set(key, m);
    }
    return m;
  };

  const houses: HouseSpec[] = [
    // === CALLEJÓN DE CHAMBERS (BASE BANDO ALIADO — fiel a tu foto real de Chambers!) ===
    // Lado norte del Callejón (entre el callejón terroso y el Estero Salado):
    // Casa rosada con zócalo de piedra/ladrillo rústico y tanque azul detrás
    { x: -34.5, z: -38.8, w: 8.4, d: 4.4, floors: 1, color: '#eab8cb', stoneWainscot: true, hasTank: true },
    // Casa amarilla mostaza de 1 piso con alero oxidado (donde van los sacos blancos y la moto)
    { x: -43.5, z: -38.8, w: 8.4, d: 4.4, floors: 1, color: '#e2a83b', zincOverhangFace: 's' },
    // Casa celeste cerrando el fondo oeste del Callejón de Chambers
    { x: -55.2, z: -31, w: 5.4, d: 10.6, floors: 1, color: '#7ec8e3', zincOverhangFace: 'e' },
    // Lado sur del Callejón (izquierda de la foto: casa de 2 pisos bloque visto con pérgola en techo + garaje portón negro!)
    { x: -37.0, z: -20.5, w: 11.4, d: 9.4, floors: 2, color: '#c4c7cc', isBlock: true, balconyFace: 'n', hasPergola: true, climbableStairs: 'west', hasTank: true },
    { x: -49.6, z: -20.5, w: 8.6, d: 9.4, floors: 1, color: '#b5b8bd', isBlock: true, blackGateFace: 'n' },

    // === LADO OESTE DE LA 20 (GENARO CUCALÓN JIMÉNEZ — fiel al Street View de La 20!) ===
    // Casa coral-salmón de 2 pisos con alero de zinc sobre la vereda
    { x: -37, z: -8.6, w: 12, d: 10.6, floors: 2, color: '#e26b6b', shopSign: 'DESPENSA LA 20', shopFace: 'e', zincOverhangFace: 'e', hasTank: true },
    // Casa turquesa-menta de 1 piso pegada al lado
    { x: -37, z: 2.6, w: 12, d: 9.2, floors: 1, color: '#5cc4b8', zincOverhangFace: 'e', hasTank: true },
    // Casa crema/naranja con tienda hacia Jaime Puig Arosemena
    { x: -37, z: 14.0, w: 12, d: 10.6, floors: 2, color: '#e8c89e', shopSign: 'OMAR HAIR STYLE', shopFace: 'e', awningAlt: true, balconyFace: 's', climbableStairs: 'east', hasAntenna: true },
    // Esquina sur-oeste La 20 y Jaime Puig
    { x: -37, z: 39, w: 12, d: 12, floors: 2, color: '#d97757', shopSign: 'COMEDOR LA 20', shopFace: 'n', hasTank: true },

    // === LA CUADRA DEL MEDIO (ENTRE LA 19 Y LA 20 — ZONA DE COMBATE CENTRAL!) ===
    // NO Central (Esquina La 20 y Chambers — casa naranja de la foto real!)
    { x: -10.5, z: -14.5, w: 13, d: 15, floors: 2, color: '#e67e45', shopSign: 'BAZAR CHAMBERS', shopFace: 'n', balconyFace: 'w', climbableStairs: 'east', hasTank: true, hasAntenna: true },
    // NE Central (Esquina La 19 y Chambers — casa celeste porteña con tanque azul)
    { x: 10.5, z: -14.5, w: 13, d: 15, floors: 2, color: '#4fa8d6', shopSign: 'ENCEBOLLADO 19', shopFace: 'n', awningAlt: true, balconyFace: 'e', climbableStairs: 'west', hasTank: true },
    // SO Central (Entre Pasaje y Jaime Puig, lado La 20 — casa bloque cemento visto + escalera abierta!)
    { x: -10.5, z: 10.5, w: 13, d: 15, floors: 2, color: '#cbd5e1', isBlock: true, shopSign: 'CYBER BARRIO 20', shopFace: 's', balconyFace: 'w', climbableStairs: 'east', hasTank: true },
    // SE Central (Entre Pasaje y Jaime Puig, lado La 19 — casa rosa/fucsia + acento barrio)
    { x: 10.5, z: 10.5, w: 13, d: 15, floors: 2, color: '#d96b96', shopSign: 'FARMACIA 19', shopFace: 's', awningAlt: true, balconyFace: 'e', climbableStairs: 'west', hasTank: true, hasAntenna: true },

    // === LADO ESTE DE LA 19 (SAMBORONDÓN — BASE DEL BANDO RIVAL!) ===
    { x: 37.5, z: -16, w: 13, d: 14, floors: 2, color: '#e5d4b3', shopSign: 'ASADERO LA 19', shopFace: 'w', balconyFace: 'n', climbableStairs: 'east', hasTank: true },
    { x: 37.5, z: -2, w: 13, d: 10, floors: 1, color: '#86efac', zincOverhangFace: 'w', hasAntenna: true },
    { x: 37.5, z: 12, w: 13, d: 12, floors: 2, color: '#93c5fd', shopSign: 'PANADERIA 19', shopFace: 'w', awningAlt: true, balconyFace: 's', climbableStairs: 'west', hasTank: true },
    { x: 37.5, z: 39, w: 13, d: 12, floors: 2, color: '#cbd5e1', isBlock: true, shopSign: 'PARADA 19', shopFace: 'n', hasTank: true },

    // === SECTOR SUR DE JAIME PUIG AROSEMENA (flanqueando la Cancha de Indor central en x=0, z=43) ===
    { x: -15, z: 43, w: 9, d: 11, floors: 1, color: '#fde68a', shopSign: 'TIENDA PUIG', shopFace: 'n' },
    { x: 15, z: 43, w: 9, d: 11, floors: 2, color: '#e08e6d', balconyFace: 'n', hasTank: true },
  ];

  // Helper de ventanas con marco 3D en las 4 caras que miran a calle o callejón (adiós muros vacíos!)
  const addWindowWithFrame = (x: number, y: number, z: number, axis: 'z' | 'x') => {
    const isZ = axis === 'z';
    const wMesh = new THREE.Mesh(new THREE.BoxGeometry(isZ ? 1.55 : 0.08, 1.1, isZ ? 0.08 : 1.55), winMat);
    wMesh.position.set(x, y, z);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(isZ ? 1.75 : 0.18, 0.1, isZ ? 0.18 : 1.75), frameMat);
    sill.position.set(x, y - 0.58, z);
    group.add(wMesh, sill);
  };

  const woodPergolaMat = new THREE.MeshLambertMaterial({ color: '#8a6b48' });
  const rustRailMat = new THREE.MeshLambertMaterial({ color: '#7c3a2d' });
  const stoneAccentMat = new THREE.MeshLambertMaterial({ map: getStoneWainscotWallTexture('#b58963') });

  for (let idx = 0; idx < houses.length; idx++) {
    const h = houses[idx];
    const height = h.floors === 2 ? 6.2 : 3.5;
    const wallMat = getWallMat(h.color, h.isBlock, h.stoneWainscot);

    const body = new THREE.Mesh(new THREE.BoxGeometry(h.w, height, h.d), wallMat);
    body.position.set(h.x, height / 2, h.z);
    group.add(body);

    // Zócalo elevado + cornisa entre pisos
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.5, 0.18, h.d + 0.5), curbGrayMat);
    plinth.position.set(h.x, 0.09, h.z);
    group.add(plinth);
    if (h.floors === 2) {
      const midTrim = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.24, 0.18, h.d + 0.24), corniceMat);
      midTrim.position.set(h.x, 3.16, h.z);
      group.add(midTrim);
    }

    // Alero de zinc inclinado sobre la vereda (sello inconfundible de la foto de Genaro Cucalón!)
    if (h.zincOverhangFace) {
      const f = h.zincOverhangFace;
      const isNS = f === 'n' || f === 's';
      const dir = f === 's' || f === 'e' ? 1 : -1;
      const ov = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? h.w * 0.92 : 1.35, 0.12, isNS ? 1.35 : h.d * 0.92),
        zincMat,
      );
      ov.position.set(
        isNS ? h.x : h.x + dir * (h.w / 2 + 0.65),
        2.75,
        isNS ? h.z + dir * (h.d / 2 + 0.65) : h.z,
      );
      if (isNS) ov.rotation.x = dir * 0.24;
      else ov.rotation.z = -dir * 0.24;
      group.add(ov);
    }

    // Balcón abierto tubular en 2do piso
    if (h.floors === 2 && h.balconyFace) {
      const bf = h.balconyFace;
      const isNS = bf === 'n' || bf === 's';
      const dir = bf === 's' || bf === 'e' ? 1 : -1;
      const bw = isNS ? h.w * 0.68 : 1.05;
      const bd = isNS ? 1.05 : h.d * 0.68;
      const bx = isNS ? h.x : h.x + dir * (h.w / 2 + 0.52);
      const bz = isNS ? h.z + dir * (h.d / 2 + 0.52) : h.z;

      const balRailMat = h.hasPergola ? rustRailMat : steelStairMat;
      const balFloor = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.18, bd), slabMat);
      balFloor.position.set(bx, 3.22, bz);
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? bw : 0.07, 0.07, isNS ? 0.07 : bd),
        balRailMat,
      );
      topRail.position.set(isNS ? bx : bx + dir * 0.45, 4.1, isNS ? bz + dir * 0.45 : bz);
      const midRail = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? bw : 0.05, 0.05, isNS ? 0.05 : bd),
        balRailMat,
      );
      midRail.position.set(isNS ? bx : bx + dir * 0.45, 3.7, isNS ? bz + dir * 0.45 : bz);
      group.add(balFloor, topRail, midRail);

      const span = isNS ? bw : bd;
      for (let pi = 0; pi < 4; pi++) {
        const off = -span / 2 + 0.15 + (pi / 3) * (span - 0.3);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.86, 0.06), balRailMat);
        post.position.set(isNS ? bx + off : bx + dir * 0.45, 3.66, isNS ? bz + dir * 0.45 : bz + off);
        group.add(post);
      }
    }

    // Estructura de pérgola abierta en azotea + pilar revestido en piedra (casa hero de la foto del Callejón!)
    if (h.hasPergola) {
      const pBaseY = height + 0.25;
      const pw = 4.4;
      const pd = 3.6;
      const px0 = h.x - 1.2;
      const pz0 = h.z - h.d / 2 + 2.2;
      for (const sx of [-pw / 2, pw / 2]) {
        for (const sz of [-pd / 2, pd / 2]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.35, 0.14), woodPergolaMat);
          post.position.set(px0 + sx, pBaseY + 1.18, pz0 + sz);
          group.add(post);
        }
      }
      for (const sz of [-pd / 2, pd / 2]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.3, 0.12, 0.12), woodPergolaMat);
        beam.position.set(px0, pBaseY + 2.35, pz0 + sz);
        group.add(beam);
      }
      for (let bi = -2; bi <= 2; bi++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, pd + 0.3), woodPergolaMat);
        slat.position.set(px0 + bi * (pw / 4.4), pBaseY + 2.44, pz0);
        group.add(slat);
      }
      // Pilar de piedra rústica en la fachada norte (igual que la foto del Callejón junto a la Datsun!)
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.1, 0.16), stoneAccentMat);
      pillar.position.set(h.x + 1.8, 1.55, h.z - h.d / 2 - 0.06);
      group.add(pillar);
    }

    // Terraza caminable + escalera metálica exterior CALADA o techo de zinc
    if (h.climbableStairs) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.3, 0.25, h.d + 0.3), slabMat);
      slab.position.set(h.x, height + 0.12, h.z);
      group.add(slab);

      const parapetMat = getWallMat(h.color, true);
      const frontBackGeo = new THREE.BoxGeometry(h.w, 0.72, 0.28);
      const pN = new THREE.Mesh(frontBackGeo, parapetMat);
      pN.position.set(h.x, height + 0.54, h.z - h.d / 2 + 0.14);
      const pS = new THREE.Mesh(frontBackGeo, parapetMat);
      pS.position.set(h.x, height + 0.54, h.z + h.d / 2 - 0.14);
      group.add(pN, pS);

      surfaces.push({
        minX: h.x - h.w / 2 - 0.3,
        maxX: h.x + h.w / 2 + 0.3,
        minZ: h.z - h.d / 2 - 0.3,
        maxZ: h.z + h.d / 2 + 0.3,
        y: height + 0.25,
      });
      lootSpawns.push({ x: h.x, y: height + 0.75, z: h.z });

      const dirX = h.climbableStairs === 'east' ? 1 : -1;
      const stairX = h.x + dirX * (h.w / 2 + 0.85);
      const topY = height + 0.25;
      const stairLen = h.floors === 2 ? 8.2 : 5.2;
      const stairZStart = h.z + stairLen / 2;
      const stairZEnd = h.z - stairLen / 2;
      const hyp = Math.hypot(stairLen, topY);
      const slopeAngle = Math.atan2(topY, stairLen);

      for (const sideOff of [-0.7, 0.7]) {
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, hyp), steelStairMat);
        stringer.position.set(stairX + sideOff, topY / 2, h.z);
        stringer.rotation.x = slopeAngle;
        group.add(stringer);
      }
      const stepCount = h.floors === 2 ? 15 : 9;
      for (let si = 0; si < stepCount; si++) {
        const t = (si + 0.5) / stepCount;
        const tread = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.34), stairTreadMat);
        tread.position.set(stairX, t * topY, stairZStart - t * stairLen);
        group.add(tread);
      }
      const railX = stairX + dirX * 0.72;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, hyp), steelStairMat);
      topBar.position.set(railX, topY / 2 + 0.86, h.z);
      topBar.rotation.x = slopeAngle;
      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, hyp), steelStairMat);
      midBar.position.set(railX, topY / 2 + 0.46, h.z);
      midBar.rotation.x = slopeAngle;
      group.add(topBar, midBar);

      for (let pi = 0; pi <= 3; pi++) {
        const t = pi / 3;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.88, 0.05), steelStairMat);
        post.position.set(railX, t * topY + 0.44, stairZStart - t * stairLen);
        group.add(post);
      }
      const landing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 1.7), stairTreadMat);
      landing.position.set(stairX - dirX * 0.12, height + 0.18, stairZEnd);
      const supportCol = new THREE.Mesh(new THREE.BoxGeometry(0.1, topY, 0.1), steelStairMat);
      supportCol.position.set(stairX + dirX * 0.68, topY / 2, stairZEnd - 0.68);
      group.add(landing, supportCol);

      surfaces.push({
        minX: stairX - 0.9,
        maxX: stairX + 0.9,
        minZ: stairZEnd - 0.9,
        maxZ: stairZStart + 0.6,
        y: 0,
        rampAxis: 'z',
        rampMinY: 0,
        rampMaxY: topY,
        rampDir: -1,
      });
      surfaces.push({
        minX: Math.min(stairX - 0.9, h.x - h.w / 2),
        maxX: Math.max(stairX + 0.9, h.x + h.w / 2),
        minZ: stairZEnd - 1.0,
        maxZ: stairZEnd + 1.0,
        y: topY,
      });
    } else {
      // Techo inclinado de zinc corrugado (plateado u oxidado rojizo como en la foto satelital!) con aleros reales
      const roofMat = idx % 2 === 0 ? zincRustMat : zincMat;
      const roofL = new THREE.Mesh(new THREE.BoxGeometry(h.w * 0.56 + 0.5, 0.14, h.d + 0.9), roofMat);
      roofL.position.set(h.x - h.w * 0.25, height + 0.42, h.z);
      roofL.rotation.z = 0.2;
      const roofR = new THREE.Mesh(new THREE.BoxGeometry(h.w * 0.56 + 0.5, 0.14, h.d + 0.9), roofMat);
      roofR.position.set(h.x + h.w * 0.25, height + 0.42, h.z);
      roofR.rotation.z = -0.2;
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, h.d + 0.92), steelStairMat);
      ridge.position.set(h.x, height + 0.72, h.z);
      group.add(roofL, roofR, ridge);
      surfaces.push({
        minX: h.x - h.w / 2,
        maxX: h.x + h.w / 2,
        minZ: h.z - h.d / 2,
        maxZ: h.z + h.d / 2,
        y: height + 0.45,
      });
    }

    // Ventanas con rejas y marcos 3D + puertas de reja / portones negros en planta baja (como las fotos reales!)
    for (const dirZ of [-1, 1]) {
      const fz = h.z + dirZ * (h.d / 2 + 0.05);
      for (const wx of [-h.w * 0.27, h.w * 0.27]) {
        addWindowWithFrame(h.x + wx, 1.9, fz, 'z');
        if (h.floors === 2) addWindowWithFrame(h.x + wx, 4.7, fz, 'z');
      }
      // Puerta residencial con reja o portón negro corrugado si esta cara no tiene local comercial
      const isShopFace = h.shopSign && ((dirZ < 0 && h.shopFace === 'n') || (dirZ > 0 && h.shopFace === 's'));
      const forceBlackGate =
        (dirZ < 0 && h.blackGateFace === 'n') || (dirZ > 0 && h.blackGateFace === 's');
      if (!isShopFace) {
        const useGate = forceBlackGate || idx % 3 === 0;
        const door = new THREE.Mesh(
          new THREE.BoxGeometry(forceBlackGate ? 3.4 : useGate ? 2.4 : 1.15, forceBlackGate ? 2.45 : 2.2, 0.12),
          useGate ? gateMat : doorMat,
        );
        door.position.set(h.x, forceBlackGate ? 1.24 : 1.12, fz);
        group.add(door);
      }
    }
    for (const dirX of [-1, 1]) {
      const fx = h.x + dirX * (h.w / 2 + 0.05);
      for (const wz of [-h.d * 0.26, h.d * 0.26]) {
        if (h.floors === 2) addWindowWithFrame(fx, 4.7, h.z + wz, 'x');
        addWindowWithFrame(fx, 1.9, h.z + wz, 'x');
      }
      const isShopFace = h.shopSign && ((dirX > 0 && h.shopFace === 'e') || (dirX < 0 && h.shopFace === 'w'));
      if (!isShopFace) {
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 1.18), doorMat);
        door.position.set(fx, 1.12, h.z);
        group.add(door);
      }
    }

    // Aire acondicionado Split exterior con ventilador
    const acFaceDir = h.z > 0 ? -1 : 1;
    const acX = h.x + h.w * 0.32;
    const acZ = h.z + acFaceDir * (h.d / 2 + 0.22);
    const ac = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.56, 0.32), acMat);
    ac.position.set(acX, 3.1, acZ);
    const acFan = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 8), acFanMat);
    acFan.rotation.x = Math.PI / 2;
    acFan.position.set(acX - 0.14, 3.1, acZ + acFaceDir * 0.16);
    group.add(ac, acFan);

    if (h.hasTank) {
      const tankStand = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 1.15), darkMetalMat);
      tankStand.position.set(h.x - h.w * 0.26, height + 0.46, h.z - h.d * 0.22);
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 0.64, 1.2, 8),
        idx % 3 === 0 ? blackTankMat : waterTankMat,
      );
      tank.position.set(h.x - h.w * 0.26, height + 1.26, h.z - h.d * 0.22);
      group.add(tankStand, tank);
    }

    if (h.hasAntenna) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 2.1, 5), darkMetalMat);
      mast.position.set(h.x + h.w * 0.26, height + 1.15, h.z + h.d * 0.2);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.05, 0.05), darkMetalMat);
      cross.position.set(h.x + h.w * 0.26, height + 1.98, h.z + h.d * 0.2);
      group.add(mast, cross);
    }

    // Tienda de barrio (puerta enrollable + toldo a rayas + letrero)
    if (h.shopSign) {
      const face = h.shopFace ?? 'n';
      const isNS = face === 'n' || face === 's';
      const dir = face === 's' || face === 'e' ? 1 : -1;
      const sx = isNS ? h.x : h.x + dir * (h.w / 2 + 0.07);
      const sz = isNS ? h.z + dir * (h.d / 2 + 0.07) : h.z;

      const shutter = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 2.7 : 0.1, 2.2, isNS ? 0.1 : 2.7),
        shutterMat,
      );
      shutter.position.set(sx, 1.12, sz);
      group.add(shutter);

      const signTex = makeSignTexture(h.shopSign, h.awningAlt ? '#0369a1' : '#b91c1c', '#fef08a', '#ffffff');
      const signMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 1.0),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      signMesh.position.set(
        isNS ? h.x : h.x + dir * (h.w / 2 + 0.16),
        3.08,
        isNS ? h.z + dir * (h.d / 2 + 0.16) : h.z,
      );
      if (face === 'n') signMesh.rotation.y = Math.PI;
      else if (face === 'e') signMesh.rotation.y = Math.PI / 2;
      else if (face === 'w') signMesh.rotation.y = -Math.PI / 2;
      group.add(signMesh);

      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 4.2 : 1.3, 0.15, isNS ? 1.3 : 4.2),
        h.awningAlt ? awningBlueMat : awningRedMat,
      );
      awning.position.set(
        isNS ? h.x : h.x + dir * (h.w / 2 + 0.66),
        2.46,
        isNS ? h.z + dir * (h.d / 2 + 0.66) : h.z,
      );
      if (isNS) awning.rotation.x = dir * 0.2;
      else awning.rotation.z = -dir * 0.2;
      group.add(awning);
    }

    colliders.push({
      minX: h.x - h.w / 2,
      maxX: h.x + h.w / 2,
      minY: 0,
      maxY: height,
      minZ: h.z - h.d / 2,
      maxZ: h.z + h.d / 2,
      tag: 'building',
    });
    buildingsForMinimap.push({ x: h.x, z: h.z, w: h.w, d: h.d, color: h.color });
  }

  // 4B. CABLES BAJOS Y FOCOS COLGANTES EN EL CALLEJÓN DE CHAMBERS
  for (const [x1, z1, x2, z2, y] of [
    [-14, -4.5, -14, 0.5, 5.0],
    [-6, -4.5, -6, 0.5, 5.2],
    [6, -4.5, 6, 0.5, 5.0],
    [14, -4.5, 14, 0.5, 5.2],
    [-2.4, -14, 2.4, -14, 5.1],
    [-2.4, 10, 2.4, 10, 5.1],
  ] as Array<[number, number, number, number, number]>) {
    const pts = [
      new THREE.Vector3(x1, y, z1),
      new THREE.Vector3((x1 + x2) / 2, y - 0.38, (z1 + z2) / 2),
      new THREE.Vector3(x2, y, z2),
    ];
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.22), lampGlowMat);
    bulb.position.set((x1 + x2) / 2, y - 0.42, (z1 + z2) / 2);
    group.add(bulb);
  }

  // 5. CANCHA DE INDOR DEL BARRIO (Sur central: x=0, z=43, a pasos de Jaime Puig Arosemena!)
  const courtMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(17, 13),
    new THREE.MeshLambertMaterial({ map: getCourtTexture() }),
  );
  courtMesh.rotation.x = -Math.PI / 2;
  courtMesh.position.set(0, 0.05, 43);
  group.add(courtMesh);

  const goalMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' });
  for (const gx of [-7.6, 7.6]) {
    const postA = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), goalMat);
    postA.position.set(gx, 1.1, 40.9);
    const postB = postA.clone();
    postB.position.set(gx, 1.1, 45.1);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.3, 6), goalMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, 2.2, 43);
    group.add(postA, postB, bar);
  }

  // 6. Coberturas tácticas estilo CS2/Free Fire en esquinas, Callejón y Cancha
  const coverMat = new THREE.MeshLambertMaterial({ color: '#475569' });
  const crateMat = new THREE.MeshLambertMaterial({ color: '#b45309' });
  for (const [cx, cz, cw, ch, cd, isCrate] of [
    [-18.5, -27.5, 2.2, 1.1, 0.65, false],
    [18.5, -27.5, 2.2, 1.1, 0.65, false],
    [0, -2, 1.35, 1.1, 1.35, true], // cruce del Callejón de Chambers!
    [-10, -2, 1.15, 1.0, 0.9, true],
    [10, -2, 1.15, 1.0, 0.9, false],
    [-21, 21, 2.1, 1.1, 0.65, false],
    [21, 21, 2.1, 1.1, 0.65, false],
    [0, 43, 1.6, 1.1, 1.6, true],
  ] as Array<[number, number, number, number, number, boolean]>) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cd), isCrate ? crateMat : coverMat);
    m.position.set(cx, ch / 2, cz);
    group.add(m);
    colliders.push({
      minX: cx - cw / 2,
      maxX: cx + cw / 2,
      minY: 0,
      maxY: ch,
      minZ: cz - cd / 2,
      maxZ: cz + cd / 2,
      tag: 'cover',
    });
  }

  // 7. Postes de hormigón, cableado aéreo denso (incluyendo el Callejón!) y rótulos REALES
  const poleCoords: Array<[number, number]> = [
    [-47.0, -25.8], // poste dentro del Callejón de Chambers (foto real!)
    [-30.2, -25.8], // poste salida del Callejón hacia La 20
    [-18.5, -36.5],
    [18.5, -36.5],
    [29.5, -25.2],
    [-18.5, 20.5],
    [18.5, 20.5],
    [0, -36.5],
    [0, 20.5],
  ];
  for (const [px, pz] of poleCoords) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 7.6, 6), poleMat);
    pole.position.set(px, 3.8, pz);
    const crossArm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.12), darkMetalMat);
    crossArm.position.set(px, 6.75, pz);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.1), darkMetalMat);
    arm.position.set(px + (px > 0 ? -0.6 : 0.6), 7.25, pz);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.22), lampGlowMat);
    lamp.position.set(px + (px > 0 ? -1.12 : 1.12), 7.18, pz);
    group.add(pole, crossArm, arm, lamp);
    // Transformador eléctrico cilíndrico en los postes de la 20 y la 19 con Chambers (como foto 3!)
    if (Math.abs(px) === 18.5 && pz === -36.5) {
      const trans = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.72, 8), stairTreadMat);
      trans.position.set(px, 5.9, pz + 0.34);
      group.add(trans);
    }
    colliders.push({ minX: px - 0.24, maxX: px + 0.24, minY: 0, maxY: 7.6, minZ: pz - 0.24, maxZ: pz + 0.24, tag: 'pole' });
  }

  for (const [[x1, z1], [x2, z2]] of [
    [[-47.0, -25.8], [-30.2, -25.8]],
    [[-47.0, -25.8], [-44.0, -36.5]],
    [[-47.0, -25.8], [-34.5, -36.5]],
    [[-30.2, -25.8], [-34.5, -36.5]],
    [[-30.2, -25.8], [-18.5, -36.5]],
    [[-18.5, -36.5], [0, -36.5]],
    [[0, -36.5], [18.5, -36.5]],
    [[18.5, -36.5], [29.5, -25.2]],
    [[-18.5, -36.5], [-18.5, 20.5]],
    [[18.5, -36.5], [18.5, 20.5]],
    [[-18.5, 20.5], [0, 20.5]],
    [[0, 20.5], [18.5, 20.5]],
  ] as Array<[[number, number], [number, number]]>) {
    // Doble línea de cables aéreos como en Street View de Chambers y el Callejón
    for (const dy of [0, -0.35]) {
      const pts = [
        new THREE.Vector3(x1, 6.95 + dy, z1),
        new THREE.Vector3((x1 + x2) / 2, 6.25 + dy, (z1 + z2) / 2),
        new THREE.Vector3(x2, 6.95 + dy, z2),
      ];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
    }
  }

  const addStreetSign = (text: string, x: number, y: number, z: number, rotY = 0, bg = '#1d4ed8') => {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.7),
      new THREE.MeshBasicMaterial({ map: makeSignTexture(text, bg), side: THREE.DoubleSide }),
    );
    sign.position.set(x, y, z);
    sign.rotation.y = rotY;
    group.add(sign);
  };
  addStreetSign('CALLE 20 • GENARO C.', -30.2, 4.4, -24.4, 0);
  addStreetSign('CALLEJÓN CHAMBERS', -30.2, 4.0, -26.8, Math.PI / 2, '#0f766e');
  addStreetSign('CHAMBERS', -18.5, 4.4, -35.2, Math.PI / 2);
  addStreetSign('CALLE 19 • SAMBORONDÓN', 29.5, 4.4, -24.0, 0);
  addStreetSign('JAIME PUIG AROSEMENA', -18.5, 4.3, 21.8, 0);
  addStreetSign('LA CUADRA (19 Y 20)', 0, 4.3, -4.6, 0, '#0f766e');

  // 7B. PROPS ICÓNICOS REALES DEL CALLEJÓN DE CHAMBERS (de tu foto Street View!)
  // (a) Tubo gigante de hormigón en el suelo (cobertura táctica en la salida del Callejón)
  const pipeMat = new THREE.MeshLambertMaterial({ color: '#8f8d85' });
  const pipeGroup = new THREE.Group();
  const pipeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 2.35, 10), pipeMat);
  pipeTube.rotation.z = Math.PI / 2;
  const pipeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.42, 10), pipeMat);
  pipeBell.rotation.z = Math.PI / 2;
  pipeBell.position.x = -1.0;
  pipeGroup.add(pipeTube, pipeBell);
  pipeGroup.position.set(-33.4, 0.48, -27.2);
  pipeGroup.rotation.y = 0.22;
  group.add(pipeGroup);
  colliders.push({ minX: -34.7, maxX: -32.1, minY: 0, maxY: 1.02, minZ: -28.0, maxZ: -26.4, tag: 'cover' });

  // (b) Camioneta roja/vino clásica "DATSUN" con baranda negra metálica y lona oscura en la cabina!
  const datsunG = new THREE.Group();
  const maroonMat = new THREE.MeshLambertMaterial({ color: '#7c1d24' });
  const tarpMat = new THREE.MeshLambertMaterial({ color: '#272a30' });
  const tireMat = new THREE.MeshLambertMaterial({ color: '#18181b' });
  const rimGrayMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });
  // Balde trasero + cabina delantera (cabina hacia +Z, compuerta "DATSUN" hacia -Z)
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.52, 2.15), maroonMat);
  bedFloor.position.set(0, 0.62, -0.95);
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.62, 1.95), maroonMat);
  cabBody.position.set(0, 0.68, 1.05);
  const cabTarp = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.66, 1.55), tarpMat);
  cabTarp.position.set(0, 1.24, 0.85);
  const tailgate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.64, 0.54),
    new THREE.MeshBasicMaterial({ map: getDatsunTailgateTexture() }),
  );
  tailgate.position.set(0, 0.66, -2.04);
  tailgate.rotation.y = Math.PI;
  datsunG.add(bedFloor, cabBody, cabTarp, tailgate);
  // Baranda metálica negra sobre el balde + llanta de repuesto adentro
  for (const sx of [-0.82, 0.82]) {
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.0), tireMat);
    railTop.position.set(sx, 1.32, -0.95);
    const railMid = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 2.0), tireMat);
    railMid.position.set(sx, 1.08, -0.95);
    datsunG.add(railTop, railMid);
    for (const sz of [-1.85, -0.95, -0.05]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.05), tireMat);
      post.position.set(sx, 1.1, sz);
      datsunG.add(post);
    }
  }
  const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 8), tireMat);
  spareTire.position.set(-0.35, 1.0, -0.35);
  datsunG.add(spareTire);
  // 4 ruedas
  const dWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10);
  dWheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-0.86, 1.25], [0.86, 1.25], [-0.86, -1.15], [0.86, -1.15]]) {
    const w = new THREE.Mesh(dWheelGeo, tireMat);
    w.position.set(wx, 0.34, wz);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.16), rimGrayMat);
    hub.position.set(wx, 0.34, wz);
    datsunG.add(w, hub);
  }
  datsunG.position.set(-41.5, 0, -27.4);
  datsunG.rotation.y = Math.PI / 2; // apuntando hacia La 20 (+X), compuerta "DATSUN" visible desde el Callejón!
  group.add(datsunG);
  colliders.push({ minX: -43.7, maxX: -39.3, minY: 0, maxY: 1.65, minZ: -28.4, maxZ: -26.4, tag: 'vehicle' });

  // (c) Sacos blancos de arena/escombros apilados junto a la casa amarilla (lado derecho del Callejón)
  const sackMat = new THREE.MeshLambertMaterial({ color: '#e7e5de' });
  for (const [sx, sy, sz] of [
    [-42.2, 0.22, -35.8],
    [-42.9, 0.22, -35.75],
    [-43.6, 0.22, -35.8],
    [-42.55, 0.54, -35.85],
    [-43.25, 0.54, -35.85],
  ]) {
    const sack = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.38, 0.44), sackMat);
    sack.position.set(sx, sy, sz);
    group.add(sack);
  }
  colliders.push({ minX: -44.0, maxX: -41.8, minY: 0, maxY: 0.78, minZ: -36.2, maxZ: -35.4, tag: 'cover' });

  // (d) Moto estacionada junto a la casa amarilla del Callejón
  const pMotoG = new THREE.Group();
  const pMotoFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 1.35), frameMat);
  pMotoFrame.position.set(0, 0.62, 0);
  const pMotoSeat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.62), tireMat);
  pMotoSeat.position.set(0, 0.9, -0.12);
  const pMotoBar = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.06), tireMat);
  pMotoBar.position.set(0, 1.04, 0.48);
  const mWheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.14, 8);
  mWheelGeo.rotateZ(Math.PI / 2);
  const mwF = new THREE.Mesh(mWheelGeo, tireMat);
  mwF.position.set(0, 0.28, 0.58);
  const mwB = new THREE.Mesh(mWheelGeo, tireMat);
  mwB.position.set(0, 0.28, -0.58);
  pMotoG.add(pMotoFrame, pMotoSeat, pMotoBar, mwF, mwB);
  pMotoG.position.set(-39.4, 0, -35.6);
  pMotoG.rotation.y = 0.45;
  pMotoG.rotation.z = -0.12;
  group.add(pMotoG);
  colliders.push({ minX: -40.1, maxX: -38.7, minY: 0, maxY: 1.05, minZ: -36.1, maxZ: -35.0, tag: 'cover' });

  // 8. Autos estacionados realistas + Árboles tropicales frondosos (como el mango grande de la foto de La 20!)
  const addStaticCar = (x: number, z: number, rotY: number, color: string) => {
    const vg = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.72, 3.9), new THREE.MeshLambertMaterial({ color }));
    chassis.position.y = 0.62;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.66, 1.9), darkMetalMat);
    cabin.position.set(0, 1.26, -0.1);
    vg.add(chassis, cabin);
    vg.position.set(x, 0, z);
    vg.rotation.y = rotY;
    group.add(vg);
    const isRot = Math.abs(Math.sin(rotY)) > 0.7;
    colliders.push({
      minX: x - (isRot ? 2.05 : 1.0),
      maxX: x + (isRot ? 2.05 : 1.0),
      minY: 0,
      maxY: 1.75,
      minZ: z - (isRot ? 1.0 : 2.05),
      maxZ: z + (isRot ? 1.0 : 2.05),
      tag: 'vehicle',
    });
  };
  addStaticCar(-19.5, -6, 0, '#1f2937'); // auto oscuro estacionado en La 20 (como la foto real!)
  addStaticCar(8, -34.5, Math.PI / 2, '#facc15'); // taxi amarillo en Chambers

  const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b3e1b' });
  const leafDarkMat = new THREE.MeshLambertMaterial({ color: '#1e5631' });
  const leafLightMat = new THREE.MeshLambertMaterial({ color: '#2e7d32' });
  for (const [tx, tz] of [
    [-19, -22], // árbol frondoso en la esquina derecha de Genaro Cucalón (foto real!)
    [-19, 13],
    [19, -22],
    [19, 13],
    [-46, -24],
    [46, -24],
    [-10, -38.5],
    [10, -38.5],
  ]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 3.6, 6), trunkMat);
    trunk.position.set(tx, 1.8, tz);
    // Copa frondosa tropical de 3 volúmenes orgánicos (no 1 sola bola geométrica)
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 0), leafDarkMat);
    c1.position.set(tx, 4.3, tz);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55, 0), leafLightMat);
    c2.position.set(tx + 1.1, 4.0, tz + 0.6);
    const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 0), leafDarkMat);
    c3.position.set(tx - 1.0, 4.1, tz - 0.7);
    group.add(trunk, c1, c2, c3);
    colliders.push({ minX: tx - 0.42, maxX: tx + 0.42, minY: 0, maxY: 3.9, minZ: tz - 0.42, maxZ: tz + 0.42, tag: 'tree' });
  }

  // Nubes tropicales suaves
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
  for (const [cx, cy, cz, sx] of [
    [-30, 60, -35, 16],
    [28, 64, -22, 20],
    [-8, 58, 36, 17],
    [40, 62, 24, 15],
  ]) {
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(sx, 2.0, sx * 0.55), cloudMat);
    cloud.position.set(cx, cy, cz);
    group.add(cloud);
  }

  // Puntos de loot en La 20, La 19, Chambers, Callejón, Jaime Puig y Cancha
  for (const [lx, lz] of [
    [-24, -28],
    [-24, -12],
    [-24, 6],
    [-24, 24],
    [24, -28],
    [24, -12],
    [24, 6],
    [24, 24],
    [-12, -31],
    [12, -31],
    [0, -31],
    [-14, -2],
    [14, -2],
    [0, -14],
    [0, 12],
    [-10, 26],
    [10, 26],
    [0, 26],
    [-5, 43],
    [5, 43],
  ] as Array<[number, number]>) {
    lootSpawns.push({ x: lx, y: 0.45, z: lz });
  }

  const missionSpots = [
    { x: -32, z: -31.5, label: 'Salida Callejón de Chambers' },
    { x: 0, z: -5, label: 'La Cuadra (entre 19 y 20)' },
    { x: 24, z: -12, label: 'Base Rival — La 19' },
    { x: 0, z: 46, label: 'Cancha del Barrio' },
  ];

  // BANDO 1 (Aliados): salen del CALLEJÓN DE CHAMBERS (La 20)
  // BANDO 2 (Rivales): salen del otro lado por LA 19 (Samborondón), dejando en la mitad LA CUADRA entre la 19 y la 20!
  const botSpawns = [
    { x: -36.5, z: -31.8 }, // Aliado 1 — dentro del Callejón de Chambers
    { x: -41.5, z: -32.2 }, // Aliado 2 — junto a la Datsun en el Callejón
    { x: -33.5, z: -32.5 }, // Aliado 3 — salida del Callejón hacia La 20
    { x: 24, z: -31 },      // Rival 1 — 19 y Chambers
    { x: 24, z: -16 },      // Rival 2 — Samborondón norte (La 19)
    { x: 24, z: -2 },       // Rival 3 — salida este en La 19
    { x: 24, z: 12 },       // Rival 4 — Samborondón sur (La 19)
    { x: 24, z: 26 },       // Rival 5 — 19 y Jaime Puig
    { x: 30, z: -24 },      // Rival 6 — flanco este La 19
    { x: 18.5, z: -2 },     // Rival 7 — avanzando desde La 19 a La Cuadra
    { x: 14, z: 26 },       // Rival 8 — Jaime Puig lado 19
  ];

  // 3 TRICIMOTOS AMARILLAS REALES DE GUAYAQUIL listas para subir a tu escuadra + 1 Moto Urbana!
  const vehicleSpawns: Array<{ x: number; z: number; rotY: number; kind: VehicleKind }> = [
    { x: -29.5, z: -31.6, rotY: Math.PI / 2, kind: 'tricimoto' }, // ¡Tricimoto en el Callejón de Chambers mirando hacia La 19!
    { x: -24, z: -2, rotY: 0, kind: 'tricimoto' },                 // Tricimoto de refuerzo en Genaro Cucalón (La 20)
    { x: 24, z: -13, rotY: Math.PI, kind: 'tricimoto' },           // Tricimoto en La 19 (Base Rival)
    { x: -24, z: 16, rotY: 0, kind: 'moto' },                      // Moto Urbana en La 20 sur
  ];

  const pois: PoiLabel[] = [
    { name: 'ESTERO', x: 0, z: -51 },
    { name: 'CALLEJÓN', x: -42, z: -31 },
    { name: 'CHAMBERS', x: 4, z: -31 },
    { name: 'LA 20', x: -24, z: -4 },
    { name: 'LA CUADRA', x: 0, z: -2 },
    { name: 'LA 19', x: 24, z: -4 },
    { name: 'J. PUIG', x: 0, z: 26 },
    { name: 'CANCHA', x: 0, z: 43 },
  ];

  return {
    group,
    colliders,
    surfaces,
    lootSpawns,
    missionSpots,
    botSpawns,
    vehicleSpawns,
    pois,
    buildingsForMinimap,
    waterMesh,
  };
}

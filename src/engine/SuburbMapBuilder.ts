import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, PoiLabel, WalkableSurface } from '../types/game';
import {
  getAlleyConcreteTexture,
  getAsphaltTexture,
  getAwningTexture,
  getCourtTexture,
  getEsteroWaterTexture,
  getHouseWallTexture,
  getShopShutterTexture,
  getSidewalkTexture,
  getWindowGrilleTexture,
  getZincRoofTexture,
  makeSignTexture,
} from './ProceduralTextures';

export interface MapBuildResult {
  group: THREE.Group;
  colliders: BoxCollider[];
  surfaces: WalkableSurface[];
  lootSpawns: Array<{ x: number; y: number; z: number }>;
  missionSpots: Array<{ x: number; z: number; label: string }>;
  botSpawns: Array<{ x: number; z: number }>;
  vehicleSpawns: Array<{ x: number; z: number; rotY: number; kind: 'pickup' | 'moto' }>;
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
  colorIdx: number;
  isBlock?: boolean;
  shopSign?: string;
  shopFace?: 'n' | 's' | 'e' | 'w';
  awningAlt?: boolean;
  balconyFace?: 'n' | 's' | 'e' | 'w';
  climbableStairs?: 'east' | 'west';
  hasTank?: boolean;
  hasAntenna?: boolean;
}

export function buildSuburbMap(): MapBuildResult {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const surfaces: WalkableSurface[] = [];
  const buildingsForMinimap: Array<{ x: number; z: number; w: number; d: number; color: string }> = [];
  const lootSpawns: Array<{ x: number; y: number; z: number }> = [];

  // 1. Suelo urbano (aceras de hormigón del Suburbio)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF_SIZE * 2 + 40, MAP_HALF_SIZE * 2 + 40),
    new THREE.MeshLambertMaterial({ map: getSidewalkTexture(38, 38) }),
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  // Materiales compartidos (mergeStatic los fusiona en pocos draw calls)
  const zincMat = new THREE.MeshLambertMaterial({ map: getZincRoofTexture() });
  const slabMat = new THREE.MeshLambertMaterial({ color: '#94a3b8' });
  const winMat = new THREE.MeshLambertMaterial({ map: getWindowGrilleTexture() });
  const shutterMat = new THREE.MeshLambertMaterial({ map: getShopShutterTexture() });
  const darkMetalMat = new THREE.MeshLambertMaterial({ color: '#334155' });
  const steelStairMat = new THREE.MeshLambertMaterial({ color: '#475569' });
  const stairTreadMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const corniceMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });
  const curbYellowMat = new THREE.MeshLambertMaterial({ color: '#eab308' });
  const curbGrayMat = new THREE.MeshLambertMaterial({ color: '#cbd5e1' });
  const waterTankMat = new THREE.MeshLambertMaterial({ color: '#1d4ed8' });
  const blackTankMat = new THREE.MeshLambertMaterial({ color: '#1e293b' });
  const acMat = new THREE.MeshLambertMaterial({ color: '#f1f5f9' });
  const acFanMat = new THREE.MeshLambertMaterial({ color: '#334155' });
  const awningRedMat = new THREE.MeshLambertMaterial({ map: getAwningTexture('#dc2626', '#f8fafc') });
  const awningBlueMat = new THREE.MeshLambertMaterial({ map: getAwningTexture('#0284c7', '#fef08a') });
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
  const poleMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const cableMat = new THREE.LineBasicMaterial({ color: '#0f172a' });

  // 2. ESTERO SALADO (Sector Oeste: x = -94 .. -58) — junto a la Calle 19
  const waterTex = getEsteroWaterTexture();
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(36, MAP_HALF_SIZE * 2 + 30),
    new THREE.MeshLambertMaterial({ map: waterTex }),
  );
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(-76, 0.06, 0);
  group.add(waterMesh);

  const seawallMat = new THREE.MeshLambertMaterial({ map: getHouseWallTexture('#94a3b8', true) });
  const addSeawallSegment = (x: number, zCenter: number, len: number) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, len), seawallMat);
    wall.position.set(x, 0.5, zCenter);
    group.add(wall);
    colliders.push({
      minX: x - 0.5,
      maxX: x + 0.5,
      minY: 0,
      maxY: 1.05,
      minZ: zCenter - len / 2,
      maxZ: zCenter + len / 2,
      tag: 'seawall',
    });
  };
  addSeawallSegment(-57.5, -76, 48);
  addSeawallSegment(-57.5, -24, 34);
  addSeawallSegment(-57.5, 44, 76);

  // Puentes sobre el Estero Salado (Chambers z=0 y norte z=-46)
  const bridgeMat = new THREE.MeshLambertMaterial({ map: getAsphaltTexture(4, 1) });
  const addBridge = (zPos: number, width: number) => {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(38, 0.48, width), bridgeMat);
    deck.position.set(-76, 0.34, zPos);
    group.add(deck);
    for (const side of [-width / 2 + 0.22, width / 2 - 0.22]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(38, 1.05, 0.32), darkMetalMat);
      rail.position.set(-76, 1.05, zPos + side);
      group.add(rail);
      colliders.push({
        minX: -95,
        maxX: -57,
        minY: 0,
        maxY: 1.65,
        minZ: zPos + side - 0.22,
        maxZ: zPos + side + 0.22,
        tag: 'bridge_rail',
      });
    }
    surfaces.push({ minX: -95, maxX: -57, minZ: zPos - width / 2, maxZ: zPos + width / 2, y: 0.58 });
  };
  addBridge(0, 11.5);
  addBridge(-46, 8.5);

  colliders.push({ minX: -95, maxX: -58, minY: 0, maxY: 4, minZ: 6.5, maxZ: MAP_HALF_SIZE, tag: 'water' });
  colliders.push({ minX: -95, maxX: -58, minY: 0, maxY: 4, minZ: -41, maxZ: -6.5, tag: 'water' });
  colliders.push({ minX: -95, maxX: -58, minY: 0, maxY: 4, minZ: -MAP_HALF_SIZE, maxZ: -51, tag: 'water' });

  // 3. RED VIAL REAL DEL SUBURBIO: Calle 19 (x=-38), Calle 20 (x=0), Calle 21 (x=42), Chambers (z=0)
  const addRoad = (x: number, z: number, w: number, d: number, vertical: boolean) => {
    const roadMat = new THREE.MeshLambertMaterial({
      map: getAsphaltTexture(vertical ? 1 : 12, vertical ? 12 : 1),
      polygonOffset: true,
      polygonOffsetFactor: vertical ? -2 : -1,
      polygonOffsetUnits: vertical ? -2 : -1,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, vertical ? 0.036 : 0.024, z);
    group.add(road);

    const len = vertical ? d : w;
    const count = Math.floor(len / 8);
    for (let i = 0; i < count; i++) {
      const offset = -len / 2 + 4 + i * 8;
      if (Math.abs(offset) < 7.5 || Math.abs(offset + 46) < 6.5 || Math.abs(offset - 46) < 6.5) continue;
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(vertical ? 0.22 : 3.1, vertical ? 3.1 : 0.22),
        stripeMat,
      );
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(vertical ? x : x + offset, 0.06, vertical ? z + offset : z);
      group.add(dash);
    }
  };

  // Calle Chambers (E-O principal)
  addRoad(18, 0, 152, 11.2, false);
  // Calle 20 (N-S principal)
  addRoad(0, 0, 10.6, MAP_HALF_SIZE * 2, true);
  // Calle 19 (N-S paralela oeste, a una cuadra corta de La 20)
  addRoad(-38, 0, 9.6, MAP_HALF_SIZE * 2, true);
  // Calle 21 (N-S paralela este)
  addRoad(42, 0, 9.6, MAP_HALF_SIZE * 2, true);
  // Transversales Norte y Sur
  addRoad(18, -46, 152, 9.0, false);
  addRoad(18, 46, 152, 9.0, false);

  // 3B. CALLEJÓN DE CHAMBERS (pasaje peatonal angosto de hormigón con casas pegadas, sin z-fighting!)
  const alleyEWMat = new THREE.MeshLambertMaterial({
    map: getAlleyConcreteTexture(14, 1),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const alleyEW = new THREE.Mesh(new THREE.PlaneGeometry(76, 4.6), alleyEWMat);
  alleyEW.rotation.x = -Math.PI / 2;
  alleyEW.position.set(2, 0.048, -22);
  group.add(alleyEW);

  const alleyNSMat = new THREE.MeshLambertMaterial({
    map: getAlleyConcreteTexture(1, 8),
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const alleyNS = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 38), alleyNSMat);
  alleyNS.rotation.x = -Math.PI / 2;
  alleyNS.position.set(-19, 0.056, -22);
  group.add(alleyNS);

  const alleySouth = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 34), alleyNSMat);
  alleySouth.rotation.x = -Math.PI / 2;
  alleySouth.position.set(-19, 0.056, 24);
  group.add(alleySouth);

  // Pasos cebra + bordillos amarillos en LA 20 Y CHAMBERS y LA 19 Y CHAMBERS
  for (const ix of [0, -38]) {
    for (let i = -3; i <= 3; i++) {
      for (const side of [-7.6, 7.6]) {
        const z1 = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.6), zebraMat);
        z1.rotation.x = -Math.PI / 2;
        z1.position.set(ix + i * 1.4, 0.068, side);
        group.add(z1);

        const z2 = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.75), zebraMat);
        z2.rotation.x = -Math.PI / 2;
        z2.position.set(ix + side, 0.068, i * 1.4);
        group.add(z2);
      }
    }
    // Bordillos esquineros pintados de amarillo (sello urbano de Guayaquil)
    for (const sx of [-6.0, 6.0]) {
      for (const sz of [-6.2, 6.2]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.35), curbYellowMat);
        curb.position.set(ix + sx, 0.07, sz);
        group.add(curb);
      }
    }
  }

  // 4. CASAS DEL SUBURBIO (densas y pegadas formando el Callejón de Chambers + La 19 + La 20)
  const housePalette = [
    '#e8dcc4', // crema guayaco
    '#5fb3c4', // turquesa suburbio
    '#93c5fd', // celeste porteño
    '#e08e6d', // terracota
    '#fde68a', // amarillo suave
    '#cbd5e1', // bloque cemento visto
    '#86efac', // verde menta barrio
    '#f5d0c5', // salmón claro
  ];
  const wallMats = new Map<string, THREE.MeshLambertMaterial>();
  const getWallMat = (hex: string, isBlock?: boolean): THREE.MeshLambertMaterial => {
    const key = `${hex}_${isBlock ? 1 : 0}`;
    let m = wallMats.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ map: getHouseWallTexture(hex, isBlock) });
      wallMats.set(key, m);
    }
    return m;
  };

  const houses: HouseSpec[] = [
    // === MANZANA ENTRE CALLE 19 (-38) Y CALLE 20 (0), NORTE DE CHAMBERS (dividida por el Callejón en z=-22 y x=-19!) ===
    // Franja Sur del Callejón (frente a Chambers z=-13, espaldas al Callejón z=-22)
    { x: -11.5, z: -13, w: 9.5, d: 11, floors: 2, colorIdx: 0, shopSign: 'DESPENSA LA 20', shopFace: 's', balconyFace: 's', climbableStairs: 'east', hasTank: true, hasAntenna: true },
    { x: -27.5, z: -13, w: 10.5, d: 11, floors: 2, colorIdx: 3, shopSign: 'ENCEBOLLADO 19', shopFace: 's', awningAlt: true, balconyFace: 'w', hasTank: true },
    // Franja Norte del Callejón (z=-32, frente directo al Callejón de Chambers z=-22!)
    { x: -11.5, z: -32, w: 9.5, d: 12, floors: 2, colorIdx: 1, shopSign: 'OMAR HAIR STYLE', shopFace: 's', balconyFace: 's', climbableStairs: 'west', hasTank: true },
    { x: -27.5, z: -32, w: 10.5, d: 12, floors: 2, colorIdx: 5, isBlock: true, balconyFace: 's', hasTank: true, hasAntenna: true },

    // === MANZANA ESTE DE CALLE 20 (0) A CALLE 21 (+42), NORTE DE CHAMBERS (con Callejón en z=-22!) ===
    { x: 12.5, z: -13, w: 11, d: 11, floors: 2, colorIdx: 2, shopSign: 'BAZAR CHAMBERS', shopFace: 's', awningAlt: true, balconyFace: 's', climbableStairs: 'west', hasTank: true },
    { x: 26.5, z: -13, w: 11, d: 11, floors: 1, colorIdx: 4, shopSign: 'PANADERIA GYE', shopFace: 's', climbableStairs: 'east', hasAntenna: true },
    { x: 12.5, z: -32, w: 11, d: 12, floors: 2, colorIdx: 6, balconyFace: 's', hasTank: true },
    { x: 27.5, z: -32, w: 12, d: 12, floors: 2, colorIdx: 5, isBlock: true, shopSign: 'FERRETERIA 20', shopFace: 's', climbableStairs: 'west', hasTank: true },

    // === MANZANA SUR ENTRE CALLE 19 (-38) Y CALLE 20 (0), SUR DE CHAMBERS (con pasaje peatonal en x=-19!) ===
    { x: -11.5, z: 13.5, w: 9.5, d: 11, floors: 2, colorIdx: 1, shopSign: 'COMEDOR LA 20', shopFace: 'n', balconyFace: 'n', climbableStairs: 'east', hasTank: true },
    { x: -27.5, z: 13.5, w: 10.5, d: 11, floors: 2, colorIdx: 7, shopSign: 'FARMACIA 19', shopFace: 'n', awningAlt: true, balconyFace: 'w', hasTank: true },
    { x: -11.5, z: 31, w: 9.5, d: 12, floors: 2, colorIdx: 4, balconyFace: 'w', hasTank: true, hasAntenna: true },
    { x: -27.5, z: 31, w: 10.5, d: 12, floors: 1, colorIdx: 3, climbableStairs: 'west' },

    // === MANZANA SURESTE — CYBER BARRIO + CANCHA DE INDOR (x:18..36, z:16..34) ===
    { x: 11.5, z: 13.5, w: 9.5, d: 10.5, floors: 2, colorIdx: 5, isBlock: true, shopSign: 'CYBER BARRIO 20', shopFace: 'n', balconyFace: 'e', climbableStairs: 'west', hasTank: true },
    { x: 11.5, z: 32, w: 9.5, d: 10, floors: 1, colorIdx: 0, hasAntenna: true },

    // === SECTOR OESTE DE LA CALLE 19 (mirando hacia el Estero Salado) ===
    { x: -49.5, z: -15, w: 9.5, d: 12, floors: 2, colorIdx: 2, shopSign: 'TIENDA ESTERO', shopFace: 'e', balconyFace: 'e', hasTank: true },
    { x: -49.5, z: -31, w: 9.5, d: 11, floors: 1, colorIdx: 6, climbableStairs: 'east' },
    { x: -49.5, z: 16, w: 9.5, d: 12, floors: 2, colorIdx: 0, balconyFace: 'e', hasTank: true },
    { x: -49.5, z: 32, w: 9.5, d: 11, floors: 1, colorIdx: 3 },

    // === SECTOR ESTE DE LA CALLE 21 — PARADA CHAMBERS ===
    { x: 56, z: -16, w: 12, d: 12, floors: 2, colorIdx: 0, shopSign: 'ASADERO CHAMBERS', shopFace: 's', awningAlt: true, climbableStairs: 'west', hasTank: true },
    { x: 56, z: 16, w: 12, d: 12, floors: 2, colorIdx: 2, shopSign: 'MINIMARKET 21', shopFace: 'n', balconyFace: 'w', hasTank: true },
    { x: 56, z: -33, w: 12, d: 11, floors: 1, colorIdx: 4 },
    { x: 56, z: 33, w: 12, d: 11, floors: 2, colorIdx: 5, isBlock: true },

    // === CIERRE PERIMETRAL NORTE Y SUR (profundidad urbana) ===
    { x: -19, z: -60, w: 16, d: 11, floors: 2, colorIdx: 5, isBlock: true, hasTank: true },
    { x: 18, z: -60, w: 16, d: 11, floors: 2, colorIdx: 3, climbableStairs: 'east' },
    { x: -19, z: 60, w: 16, d: 11, floors: 2, colorIdx: 6, hasTank: true },
    { x: 18, z: 60, w: 16, d: 11, floors: 2, colorIdx: 1, climbableStairs: 'west' },
  ];

  for (let idx = 0; idx < houses.length; idx++) {
    const h = houses[idx];
    const height = h.floors === 2 ? 6.2 : 3.5;
    const color = housePalette[h.colorIdx % housePalette.length];
    const wallMat = getWallMat(color, h.isBlock);

    const body = new THREE.Mesh(new THREE.BoxGeometry(h.w, height, h.d), wallMat);
    body.position.set(h.x, height / 2, h.z);
    group.add(body);

    // Zócalo / acera elevada + cornisa arquitectónica entre pisos para romper el aspecto de cubo plano
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.55, 0.18, h.d + 0.55), curbGrayMat);
    plinth.position.set(h.x, 0.09, h.z);
    group.add(plinth);
    if (h.floors === 2) {
      const midTrim = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.24, 0.18, h.d + 0.24), corniceMat);
      midTrim.position.set(h.x, 3.16, h.z);
      group.add(midTrim);
    }

    // Balcón / volado clásico del Suburbio en 2do piso con baranda abierta tubular (no pared sólida!)
    if (h.floors === 2 && h.balconyFace) {
      const bf = h.balconyFace;
      const isNS = bf === 'n' || bf === 's';
      const dir = bf === 's' || bf === 'e' ? 1 : -1;
      const bw = isNS ? h.w * 0.72 : 1.05;
      const bd = isNS ? 1.05 : h.d * 0.72;
      const bx = isNS ? h.x : h.x + dir * (h.w / 2 + 0.52);
      const bz = isNS ? h.z + dir * (h.d / 2 + 0.52) : h.z;

      const balFloor = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.2, bd), slabMat);
      balFloor.position.set(bx, 3.22, bz);
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? bw : 0.07, 0.07, isNS ? 0.07 : bd),
        steelStairMat,
      );
      topRail.position.set(isNS ? bx : bx + dir * 0.45, 4.12, isNS ? bz + dir * 0.45 : bz);
      const midRail = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? bw : 0.05, 0.05, isNS ? 0.05 : bd),
        steelStairMat,
      );
      midRail.position.set(isNS ? bx : bx + dir * 0.45, 3.72, isNS ? bz + dir * 0.45 : bz);
      group.add(balFloor, topRail, midRail);

      const postCount = 4;
      const span = isNS ? bw : bd;
      for (let pi = 0; pi < postCount; pi++) {
        const off = -span / 2 + 0.15 + (pi / (postCount - 1)) * (span - 0.3);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.88, 0.06), steelStairMat);
        post.position.set(
          isNS ? bx + off : bx + dir * 0.45,
          3.68,
          isNS ? bz + dir * 0.45 : bz + off,
        );
        group.add(post);
      }
    }

    // Techo de zinc oxidado o terraza caminable con escalera metálica exterior SUBIBLE
    if (h.climbableStairs) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.3, 0.25, h.d + 0.3), slabMat);
      slab.position.set(h.x, height + 0.12, h.z);
      group.add(slab);

      const parapetMat = getWallMat(color, true);
      const frontBackGeo = new THREE.BoxGeometry(h.w, 0.75, 0.3);
      const pN = new THREE.Mesh(frontBackGeo, parapetMat);
      pN.position.set(h.x, height + 0.55, h.z - h.d / 2 + 0.15);
      const pS = new THREE.Mesh(frontBackGeo, parapetMat);
      pS.position.set(h.x, height + 0.55, h.z + h.d / 2 - 0.15);
      group.add(pN, pS);

      surfaces.push({
        minX: h.x - h.w / 2 - 0.3,
        maxX: h.x + h.w / 2 + 0.3,
        minZ: h.z - h.d / 2 - 0.3,
        maxZ: h.z + h.d / 2 + 0.3,
        y: height + 0.25,
      });
      lootSpawns.push({ x: h.x, y: height + 0.75, z: h.z });

      // Escalera metálica exterior CALADA con peldaños individuales, largueros finos y baranda abierta
      // (corrige por completo el artefacto de "triángulo/cuña negra sólida" en fachadas!)
      const dirX = h.climbableStairs === 'east' ? 1 : -1;
      const stairX = h.x + dirX * (h.w / 2 + 0.88);
      const topY = height + 0.25;
      const stairLen = h.floors === 2 ? 8.6 : 5.4;
      const stairZStart = h.z + stairLen / 2;
      const stairZEnd = h.z - stairLen / 2;
      const hyp = Math.hypot(stairLen, topY);
      const slopeAngle = Math.atan2(topY, stairLen);

      // 2 largueros laterales delgados de acero (abiertos entre sí)
      for (const sideOff of [-0.74, 0.74]) {
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, hyp), steelStairMat);
        stringer.position.set(stairX + sideOff, topY / 2, h.z);
        stringer.rotation.x = slopeAngle;
        group.add(stringer);
      }

      // Peldaños horizontales metálicos individuales (se ve la pared detrás entre escalón y escalón)
      const stepCount = h.floors === 2 ? 16 : 9;
      for (let si = 0; si < stepCount; si++) {
        const t = (si + 0.5) / stepCount;
        const tread = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.34), stairTreadMat);
        tread.position.set(stairX, t * topY, stairZStart - t * stairLen);
        group.add(tread);
      }

      // Baranda tubular abierta en el lado exterior (tubo superior + tubo medio + 4 postes)
      const railX = stairX + dirX * 0.76;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, hyp), steelStairMat);
      topBar.position.set(railX, topY / 2 + 0.88, h.z);
      topBar.rotation.x = slopeAngle;
      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, hyp), steelStairMat);
      midBar.position.set(railX, topY / 2 + 0.48, h.z);
      midBar.rotation.x = slopeAngle;
      group.add(topBar, midBar);

      for (let pi = 0; pi <= 3; pi++) {
        const t = pi / 3;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), steelStairMat);
        post.position.set(railX, t * topY + 0.45, stairZStart - t * stairLen);
        group.add(post);
      }

      // Descanso superior con columnas de apoyo
      const landing = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.14, 1.75), stairTreadMat);
      landing.position.set(stairX - dirX * 0.12, height + 0.18, stairZEnd);
      const supportCol = new THREE.Mesh(new THREE.BoxGeometry(0.1, topY, 0.1), steelStairMat);
      supportCol.position.set(stairX + dirX * 0.72, topY / 2, stairZEnd - 0.72);
      group.add(landing, supportCol);

      surfaces.push({
        minX: stairX - 0.95,
        maxX: stairX + 0.95,
        minZ: stairZEnd - 1.0,
        maxZ: stairZStart + 0.6,
        y: 0,
        rampAxis: 'z',
        rampMinY: 0,
        rampMaxY: height + 0.25,
        rampDir: -1,
      });
      surfaces.push({
        minX: Math.min(stairX - 0.95, h.x - h.w / 2),
        maxX: Math.max(stairX + 0.95, h.x + h.w / 2),
        minZ: stairZEnd - 1.1,
        maxZ: stairZEnd + 1.1,
        y: height + 0.25,
      });
    } else {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.6, 0.22, h.d + 0.6), zincMat);
      roof.position.set(h.x, height + 0.14, h.z);
      roof.rotation.z = idx % 2 === 0 ? 0.04 : -0.04;
      group.add(roof);
      surfaces.push({
        minX: h.x - h.w / 2,
        maxX: h.x + h.w / 2,
        minZ: h.z - h.d / 2,
        maxZ: h.z + h.d / 2,
        y: height + 0.25,
      });
    }

    // Ventanas con rejas metálicas + unidad Split de aire acondicionado con ventilador
    const faceZ = h.z > 0 ? h.z - h.d / 2 - 0.06 : h.z + h.d / 2 + 0.06;
    const faceDir = h.z > 0 ? -1 : 1;
    const winGeo = new THREE.BoxGeometry(1.65, 1.15, 0.08);
    for (const wx of [-h.w * 0.27, h.w * 0.27]) {
      const w1 = new THREE.Mesh(winGeo, winMat);
      w1.position.set(h.x + wx, 1.9, faceZ);
      group.add(w1);
      if (h.floors === 2) {
        const w2 = new THREE.Mesh(winGeo, winMat);
        w2.position.set(h.x + wx, 4.75, faceZ);
        group.add(w2);
      }
    }

    // Aire acondicionado Split exterior (caja blanca + rejilla oscura redonda)
    const acX = h.x + h.w * 0.34;
    const acZ = faceZ + faceDir * 0.18;
    const ac = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.58, 0.34), acMat);
    ac.position.set(acX, 3.15, acZ);
    const acFan = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 8), acFanMat);
    acFan.rotation.x = Math.PI / 2;
    acFan.position.set(acX - 0.14, 3.15, acZ + faceDir * 0.17);
    group.add(ac, acFan);

    // Tanque de agua elevado en el techo (azul o negro, clásico de Guayaquil)
    if (h.hasTank) {
      const tankStand = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.55, 1.2), darkMetalMat);
      tankStand.position.set(h.x - h.w * 0.28, height + 0.48, h.z - h.d * 0.22);
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.66, 1.25, 8),
        idx % 3 === 0 ? blackTankMat : waterTankMat,
      );
      tank.position.set(h.x - h.w * 0.28, height + 1.32, h.z - h.d * 0.22);
      group.add(tankStand, tank);
    }

    // Antena / mástil ligero en techo
    if (h.hasAntenna) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 2.2, 5), darkMetalMat);
      mast.position.set(h.x + h.w * 0.28, height + 1.2, h.z + h.d * 0.2);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.05), darkMetalMat);
      cross.position.set(h.x + h.w * 0.28, height + 2.05, h.z + h.d * 0.2);
      group.add(mast, cross);
    }

    // Tienda de barrio en planta baja (puerta enrollable + toldo a rayas + letrero)
    if (h.shopSign) {
      const face = h.shopFace ?? (h.z > 0 ? 'n' : 's');
      const isNS = face === 'n' || face === 's';
      const dir = face === 's' || face === 'e' ? 1 : -1;
      const sx = isNS ? h.x : h.x + dir * (h.w / 2 + 0.07);
      const sz = isNS ? h.z + dir * (h.d / 2 + 0.07) : h.z;

      const shutter = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 2.7 : 0.1, 2.25, isNS ? 0.1 : 2.7),
        shutterMat,
      );
      shutter.position.set(sx, 1.15, sz);
      group.add(shutter);

      const signTex = makeSignTexture(
        h.shopSign,
        h.awningAlt ? '#0369a1' : '#b91c1c',
        '#fef08a',
        '#ffffff',
      );
      const signMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(4.0, 1.05),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      signMesh.position.set(
        isNS ? h.x : h.x + dir * (h.w / 2 + 0.16),
        3.12,
        isNS ? h.z + dir * (h.d / 2 + 0.16) : h.z,
      );
      if (face === 'n') signMesh.rotation.y = Math.PI;
      else if (face === 'e') signMesh.rotation.y = Math.PI / 2;
      else if (face === 'w') signMesh.rotation.y = -Math.PI / 2;
      group.add(signMesh);

      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 4.4 : 1.35, 0.16, isNS ? 1.35 : 4.4),
        h.awningAlt ? awningBlueMat : awningRedMat,
      );
      awning.position.set(
        isNS ? h.x : h.x + dir * (h.w / 2 + 0.68),
        2.5,
        isNS ? h.z + dir * (h.d / 2 + 0.68) : h.z,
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
    buildingsForMinimap.push({ x: h.x, z: h.z, w: h.w, d: h.d, color });
  }

  // 4B. DETALLES DEL CALLEJÓN DE CHAMBERS (cables bajos cruzando de casa a casa, focos y tachos de barrio)
  const alleySpans: Array<[number, number, number, number, number]> = [
    [-33, -18.6, -33, -25.8, 5.1],
    [-25, -18.6, -25, -25.8, 5.3],
    [-13, -18.6, -13, -25.8, 5.0],
    [-7, -18.6, -7, -25.8, 5.2],
    [10, -18.6, 10, -25.8, 5.1],
    [22, -18.6, 22, -25.8, 5.3],
    [-16.4, -10, -21.8, -10, 4.9],
    [-16.4, -16, -21.8, -16, 5.1],
    [-16.4, 14, -21.8, 14, 5.0],
    [-16.4, 28, -21.8, 28, 5.2],
  ];
  for (const [x1, z1, x2, z2, y] of alleySpans) {
    const pts = [
      new THREE.Vector3(x1, y, z1),
      new THREE.Vector3((x1 + x2) / 2, y - 0.42, (z1 + z2) / 2),
      new THREE.Vector3(x2, y, z2),
    ];
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
    // Foco colgante de callejón
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.22), lampGlowMat);
    bulb.position.set((x1 + x2) / 2, y - 0.45, (z1 + z2) / 2);
    group.add(bulb);
  }

  // Carreta de Encebollado / Jugos en la esquina de la 19 y Chambers
  const cartBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.05, 1.15), new THREE.MeshLambertMaterial({ color: '#0284c7' }));
  cartBody.position.set(-32.2, 0.68, -6.7);
  const cartRoof = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 1.45), awningRedMat);
  cartRoof.position.set(-32.2, 2.25, -6.7);
  const cartPostL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 5), darkMetalMat);
  cartPostL.position.set(-33.1, 1.65, -6.7);
  const cartPostR = cartPostL.clone();
  cartPostR.position.set(-31.3, 1.65, -6.7);
  group.add(cartBody, cartRoof, cartPostL, cartPostR);
  colliders.push({ minX: -33.3, maxX: -31.1, minY: 0, maxY: 1.4, minZ: -7.35, maxZ: -6.05, tag: 'cover' });

  // 5. CANCHA DE INDOR DEL BARRIO (Sector Sureste: x=27, z=25 — pegada a La 20!)
  const courtMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 13.5),
    new THREE.MeshLambertMaterial({ map: getCourtTexture() }),
  );
  courtMesh.rotation.x = -Math.PI / 2;
  courtMesh.position.set(27, 0.05, 25);
  group.add(courtMesh);

  const goalMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' });
  for (const gx of [19.2, 34.8]) {
    const postA = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), goalMat);
    postA.position.set(gx, 1.1, 22.9);
    const postB = postA.clone();
    postB.position.set(gx, 1.1, 27.1);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.3, 6), goalMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, 2.2, 25);
    group.add(postA, postB, bar);
  }

  const bleacherMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const bleacher = new THREE.Mesh(new THREE.BoxGeometry(12.5, 1.25, 2.0), bleacherMat);
  bleacher.position.set(27, 0.62, 16.5);
  group.add(bleacher);
  colliders.push({ minX: 20.7, maxX: 33.3, minY: 0, maxY: 1.25, minZ: 15.5, maxZ: 17.5, tag: 'cover' });

  // 6. PARADA CHAMBERS (Sector Este: x=49, z=-7.5) — Paradero + Bus urbano de Guayaquil
  const stopRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.2, 2.8), new THREE.MeshLambertMaterial({ color: '#0284c7' }));
  stopRoof.position.set(49, 2.8, -7.5);
  group.add(stopRoof);
  for (const px of [46.0, 52.0]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 6), darkMetalMat);
    leg.position.set(px, 1.4, -8.6);
    group.add(leg);
  }
  const busBody = new THREE.Mesh(
    new THREE.BoxGeometry(8.2, 2.55, 2.6),
    new THREE.MeshLambertMaterial({ color: '#0ea5e9' }),
  );
  busBody.position.set(50, 1.62, -3.1);
  const busStripe = new THREE.Mesh(
    new THREE.BoxGeometry(8.25, 0.52, 2.65),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' }),
  );
  busStripe.position.set(50, 1.72, -3.1);
  group.add(busBody, busStripe);
  colliders.push({ minX: 45.8, maxX: 54.2, minY: 0, maxY: 2.95, minZ: -4.5, maxZ: -1.7, tag: 'vehicle' });

  // 7. Cobertura táctica urbana (muros bajos, cajas de madera y tachos azules en callejón y esquinas)
  const coverMat = new THREE.MeshLambertMaterial({ color: '#475569' });
  const crateMat = new THREE.MeshLambertMaterial({ color: '#b45309' });
  const coverSpots: Array<[number, number, number, number, number, boolean]> = [
    [-6.5, -2.6, 2.5, 1.12, 0.65, false],
    [6.8, 3.0, 2.5, 1.12, 0.65, false],
    [2.6, -14, 1.5, 1.2, 1.5, true],
    [-2.6, 14, 1.5, 1.2, 1.5, true],
    [-19, -22, 1.35, 1.1, 1.35, true], // cruce del Callejón de Chambers!
    [-10, -20.8, 1.1, 1.0, 0.85, true],
    [16, -23.1, 1.3, 1.05, 0.9, false],
    [-35, 3.2, 2.2, 1.12, 0.65, false], // esquina Calle 19 y Chambers
    [27, 25, 1.7, 1.12, 1.7, true], // centro de la Cancha
    [-60, 2.1, 2.1, 1.1, 0.65, false],
  ];
  for (const [cx, cz, cw, ch, cd, isCrate] of coverSpots) {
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

  // 8. Postes de hormigón, cables aéreos y letreros oficiales: CALLE 19, CALLE 20, CHAMBERS y CALLEJÓN CHAMBERS
  const poleCoords: Array<[number, number]> = [
    [-6.2, -6.5],
    [6.2, -6.5],
    [-6.2, 6.5],
    [6.2, 6.5],
    [-6.2, -25.2],
    [6.2, 26],
    [-32.5, -6.5],
    [-43.5, 6.5],
    [-55, -6.5],
    [36.5, 6.5],
    [47.5, -6.5],
  ];
  for (const [px, pz] of poleCoords) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 7.6, 6), poleMat);
    pole.position.set(px, 3.8, pz);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.1, 0.1), darkMetalMat);
    arm.position.set(px + (px > 0 ? -0.62 : 0.62), 7.25, pz);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.22), lampGlowMat);
    lamp.position.set(px + (px > 0 ? -1.18 : 1.18), 7.18, pz);
    group.add(pole, arm, lamp);
    colliders.push({ minX: px - 0.24, maxX: px + 0.24, minY: 0, maxY: 7.6, minZ: pz - 0.24, maxZ: pz + 0.24, tag: 'pole' });
  }

  const cablePairs: Array<[[number, number], [number, number]]> = [
    [[-6.2, -6.5], [6.2, -6.5]],
    [[-6.2, 6.5], [6.2, 6.5]],
    [[-6.2, -6.5], [-6.2, 6.5]],
    [[6.2, -6.5], [6.2, 6.5]],
    [[-6.2, -6.5], [-32.5, -6.5]],
    [[-32.5, -6.5], [-55, -6.5]],
    [[6.2, 6.5], [36.5, 6.5]],
    [[-6.2, -6.5], [-6.2, -25.2]],
    [[6.2, 6.5], [6.2, 26]],
  ];
  for (const [[x1, z1], [x2, z2]] of cablePairs) {
    const pts = [
      new THREE.Vector3(x1, 7.0, z1),
      new THREE.Vector3((x1 + x2) / 2, 6.35, (z1 + z2) / 2),
      new THREE.Vector3(x2, 7.0, z2),
    ];
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
  }

  // Letreros oficiales de calles del Suburbio
  const addStreetSign = (text: string, x: number, y: number, z: number, rotY = 0, bg = '#1d4ed8') => {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 0.7),
      new THREE.MeshBasicMaterial({ map: makeSignTexture(text, bg), side: THREE.DoubleSide }),
    );
    sign.position.set(x, y, z);
    sign.rotation.y = rotY;
    group.add(sign);
  };
  addStreetSign('CALLE 20', -6.2, 4.4, -5.2, 0);
  addStreetSign('CHAMBERS', -5.0, 3.75, -6.5, Math.PI / 2);
  addStreetSign('CALLE 19', -32.5, 4.4, -5.2, 0);
  addStreetSign('CHAMBERS', -31.3, 3.75, -6.5, Math.PI / 2);
  addStreetSign('CALLEJÓN CHAMBERS', -6.2, 4.1, -22.0, Math.PI / 2, '#0f766e');
  addStreetSign('CALLEJÓN CHAMBERS', -32.5, 4.1, -22.0, Math.PI / 2, '#0f766e');

  // 9. Taxis amarillos estacionados + árboles tropicales y manglares
  const taxiYellowMat = new THREE.MeshLambertMaterial({ color: '#facc15' });
  const addStaticTaxi = (x: number, z: number, rotY: number) => {
    const vg = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.78, 4.0), taxiYellowMat);
    chassis.position.y = 0.66;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 1.95), darkMetalMat);
    cabin.position.set(0, 1.35, -0.05);
    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.18, 0.22), lampGlowMat);
    roofSign.position.set(0, 1.78, 0);
    vg.add(chassis, cabin, roofSign);
    vg.position.set(x, 0, z);
    vg.rotation.y = rotY;
    group.add(vg);
    const isRot = Math.abs(Math.sin(rotY)) > 0.7;
    colliders.push({
      minX: x - (isRot ? 2.1 : 1.0),
      maxX: x + (isRot ? 2.1 : 1.0),
      minY: 0,
      maxY: 1.85,
      minZ: z - (isRot ? 1.0 : 2.1),
      maxZ: z + (isRot ? 1.0 : 2.1),
      tag: 'vehicle',
    });
  };
  addStaticTaxi(-14, -3.5, -Math.PI / 2);
  addStaticTaxi(-3.6, 25, Math.PI);
  addStaticTaxi(25, -3.6, Math.PI / 2);

  const trunkMat = new THREE.MeshLambertMaterial({ color: '#78350f' });
  const leafMat = new THREE.MeshLambertMaterial({ color: '#15803d' });
  for (const [tx, tz] of [
    [-55.5, -18],
    [-55.5, 16],
    [-55.5, 34],
    [-55.5, -34],
    [39, 34],
    [39, -34],
    [22, -7.2],
    [-22, 7.2],
  ]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 3.6, 6), trunkMat);
    trunk.position.set(tx, 1.8, tz);
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.0, 0), leafMat);
    crown.position.set(tx, 4.2, tz);
    group.add(trunk, crown);
    colliders.push({ minX: tx - 0.42, maxX: tx + 0.42, minY: 0, maxY: 3.9, minZ: tz - 0.42, maxZ: tz + 0.42, tag: 'tree' });
  }

  // Nubes tropicales suaves sobre Guayaquil
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
  for (const [cx, cy, cz, sx] of [
    [-38, 68, -48, 16],
    [34, 72, -28, 22],
    [-8, 66, 46, 18],
    [56, 70, 32, 15],
  ]) {
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(sx, 2.2, sx * 0.55), cloudMat);
    cloud.position.set(cx, cy, cz);
    group.add(cloud);
  }

  // Puntos de loot en Calle 19, Calle 20, Callejón de Chambers, Cancha y Puente (todos en espacio libre!)
  const streetLoot: Array<[number, number]> = [
    [-3.5, -3.5],
    [3.8, -3.5],
    [-3.8, 3.8],
    [3.8, 3.8],
    [-19, -12], // Callejón N-S
    [-19, -25.5], // Cruce Callejón de Chambers
    [-28, -22], // Callejón lado 19
    [-11, -22], // Callejón lado 20
    [13, -22], // Callejón hacia la 21
    [26, -22],
    [-19, 18], // Ramal sur
    [-38, -12], // Calle 19 norte
    [-38, 12], // Calle 19 sur
    [-38, -30],
    [0, -22], // Entrada Callejón en La 20
    [0, 22],
    [27, 29], // Cancha del Barrio
    [21, 25],
    [33, 25],
    [-70, 0], // Puente del Estero
    [42, -16], // Calle 21
    [42, 16],
    [49, -6.5], // Parada Chambers
    [0, -44],
    [0, 44],
  ];
  for (const [lx, lz] of streetLoot) {
    lootSpawns.push({ x: lx, y: 0.45, z: lz });
  }

  const missionSpots = [
    { x: -19, z: -20, label: 'Callejón de Chambers' },
    { x: -38, z: -4, label: 'Esquina Calle 19 y Chambers' },
    { x: 27, z: 27.4, label: 'Cancha del Barrio' },
    { x: -68, z: 0, label: 'Puente del Estero' },
  ];

  const botSpawns = [
    { x: -10, z: -3 },
    { x: 10, z: -3 },
    { x: -10, z: 3 },
    { x: -19, z: -15 },
    { x: -24, z: -22 },
    { x: 18, z: -22 },
    { x: -38, z: -16 },
    { x: -38, z: 16 },
    { x: 24, z: 23 },
    { x: 31, z: 28 },
    { x: 42, z: -12 },
    { x: 42, z: 14 },
    { x: -68, z: 2 },
    { x: 2, z: -42 },
  ];

  const vehicleSpawns: Array<{ x: number; z: number; rotY: number; kind: 'pickup' | 'moto' }> = [
    { x: 14, z: 3.2, rotY: Math.PI / 2, kind: 'pickup' },
    { x: -3.2, z: -15, rotY: 0, kind: 'moto' },
    { x: -38, z: 3.5, rotY: -Math.PI / 2, kind: 'pickup' },
    { x: 42, z: 22, rotY: Math.PI, kind: 'moto' },
  ];

  const pois: PoiLabel[] = [
    { name: 'LA 20', x: 2, z: -8 },
    { name: 'LA 19', x: -38, z: -8 },
    { name: 'CALLEJÓN', x: -18, z: -22 },
    { name: 'ESTERO', x: -72, z: -28 },
    { name: 'CANCHA', x: 27, z: 35 },
    { name: 'PARADA', x: 52, z: -12 },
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

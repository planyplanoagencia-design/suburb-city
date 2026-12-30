import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, PoiLabel, WalkableSurface } from '../types/game';
import {
  getAsphaltTexture,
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

export function buildSuburbMap(): MapBuildResult {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const surfaces: WalkableSurface[] = [];
  const buildingsForMinimap: Array<{ x: number; z: number; w: number; d: number; color: string }> = [];

  // 1. Suelo urbano con textura de acera/hormigón
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF_SIZE * 2 + 40, MAP_HALF_SIZE * 2 + 40),
    new THREE.MeshLambertMaterial({ map: getSidewalkTexture(34, 34) }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // 2. ESTERO SALADO (Sector Oeste: x = -94 .. -62) — ¡Sello inconfundible de Guayaquil!
  const waterTex = getEsteroWaterTexture();
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(34, MAP_HALF_SIZE * 2 + 30),
    new THREE.MeshLambertMaterial({ map: waterTex }),
  );
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(-78, 0.06, 0);
  group.add(waterMesh);

  // Malecón/borde del Estero con muros bajos (dejando abiertos los 2 puentes en z=0 y z=-52)
  const seawallMat = new THREE.MeshLambertMaterial({ map: getHouseWallTexture('#94a3b8', true) });
  const addSeawallSegment = (x: number, zCenter: number, len: number) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.05, len), seawallMat);
    wall.position.set(x, 0.52, zCenter);
    group.add(wall);
    colliders.push({
      minX: x - 0.55,
      maxX: x + 0.55,
      minY: 0,
      maxY: 1.1,
      minZ: zCenter - len / 2,
      maxZ: zCenter + len / 2,
      tag: 'seawall',
    });
  };
  addSeawallSegment(-61.2, -80, 42);
  addSeawallSegment(-61.2, -26, 36);
  addSeawallSegment(-61.2, 46, 76);

  // Dos Puentes sobre el Estero Salado (conectan el Malecón del Estero con la 20 y Chambers)
  const bridgeMat = new THREE.MeshLambertMaterial({ map: getAsphaltTexture(4, 1) });
  const railMat = new THREE.MeshLambertMaterial({ color: '#1e293b' });
  const addBridge = (zPos: number, width: number) => {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(36, 0.5, width), bridgeMat);
    deck.position.set(-78, 0.35, zPos);
    group.add(deck);

    // Barandas metálicas del puente
    for (const side of [-width / 2 + 0.25, width / 2 - 0.25]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(36, 1.1, 0.35), railMat);
      rail.position.set(-78, 1.1, zPos + side);
      group.add(rail);
      colliders.push({
        minX: -96,
        maxX: -60,
        minY: 0,
        maxY: 1.7,
        minZ: zPos + side - 0.25,
        maxZ: zPos + side + 0.25,
        tag: 'bridge_rail',
      });
    }
    surfaces.push({ minX: -96, maxX: -60, minZ: zPos - width / 2, maxZ: zPos + width / 2, y: 0.6 });
  };
  addBridge(0, 12);
  addBridge(-52, 9);

  // Bloquear caída directa al agua fuera de los puentes
  colliders.push({ minX: -96, maxX: -62, minY: 0, maxY: 4, minZ: 7, maxZ: MAP_HALF_SIZE, tag: 'water' });
  colliders.push({ minX: -96, maxX: -62, minY: 0, maxY: 4, minZ: -46, maxZ: -7, tag: 'water' });
  colliders.push({ minX: -96, maxX: -62, minY: 0, maxY: 4, minZ: -MAP_HALF_SIZE, maxZ: -58, tag: 'water' });

  // 3. Red Vial de Guayaquil (Calle Chambers E-O, Calle 20 N-S, Calle 19, Calle 21 y transversales)
  const stripeMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
  const zebraMat = new THREE.MeshBasicMaterial({ color: '#f1f5f9' });

  const addRoad = (x: number, z: number, w: number, d: number, vertical: boolean) => {
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshLambertMaterial({ map: getAsphaltTexture(vertical ? 1 : 12, vertical ? 12 : 1) }),
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, 0.03, z);
    road.receiveShadow = true;
    group.add(road);

    const len = vertical ? d : w;
    const count = Math.floor(len / 8.5);
    for (let i = 0; i < count; i++) {
      const offset = -len / 2 + 4 + i * 8.5;
      if (Math.abs(offset) < 8 || Math.abs(offset - 52) < 7 || Math.abs(offset + 52) < 7) continue;
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(vertical ? 0.24 : 3.4, vertical ? 3.4 : 0.24),
        stripeMat,
      );
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(vertical ? x : x + offset, 0.045, vertical ? z + offset : z);
      group.add(dash);
    }
  };

  // Calle Chambers (Este-Oeste principal, desde Puente del Estero hasta Parada Chambers)
  addRoad(18, 0, 158, 12.5, false);
  // Calle 20 (Norte-Sur principal)
  addRoad(0, 0, 11.5, MAP_HALF_SIZE * 2, true);
  // Calles paralelas del Suburbio (Calle 19, Calle 21 y transversales)
  addRoad(-48, 0, 9.5, MAP_HALF_SIZE * 2, true);
  addRoad(52, 0, 10, MAP_HALF_SIZE * 2, true);
  addRoad(18, -52, 158, 9.5, false);
  addRoad(18, 52, 158, 9.5, false);

  // Pasos cebra en la intersección icónica LA 20 Y CHAMBERS
  for (let i = -3; i <= 3; i++) {
    for (const side of [-8.8, 8.8]) {
      const z1 = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 3.0), zebraMat);
      z1.rotation.x = -Math.PI / 2;
      z1.position.set(i * 1.5, 0.05, side);
      group.add(z1);

      const z2 = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.8), zebraMat);
      z2.rotation.x = -Math.PI / 2;
      z2.position.set(side, 0.05, i * 1.5);
      group.add(z2);
    }
  }

  // 4. Casas reales del Suburbio con texturas PBR ligeras + Escaleras SUBIBLES y Terrazas CAMINABLES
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
  const zincMat = new THREE.MeshLambertMaterial({ map: getZincRoofTexture() });
  const winMat = new THREE.MeshLambertMaterial({ map: getWindowGrilleTexture() });
  const shutterMat = new THREE.MeshLambertMaterial({ map: getShopShutterTexture() });
  const darkMetalMat = new THREE.MeshLambertMaterial({ color: '#1e293b' });
  const waterTankMat = new THREE.MeshLambertMaterial({ color: '#1d4ed8' });
  const acMat = new THREE.MeshLambertMaterial({ color: '#f1f5f9' });

  const lootSpawns: Array<{ x: number; y: number; z: number }> = [];

  interface HouseSpec {
    x: number;
    z: number;
    w: number;
    d: number;
    floors: 1 | 2;
    colorIdx: number;
    isBlock?: boolean;
    shopSign?: string;
    climbableStairs?: 'east' | 'west';
    hasTank?: boolean;
  }

  const houses: HouseSpec[] = [
    // Cuadrante NO — LA 20 Y CHAMBERS (Esquina con escalera metálica SUBIBLE a terraza!)
    { x: -16, z: -16, w: 12, d: 11, floors: 2, colorIdx: 0, shopSign: 'TIENDA LA 20', climbableStairs: 'east', hasTank: true },
    { x: -32, z: -16, w: 12, d: 10, floors: 2, colorIdx: 1, shopSign: 'PANADERIA', hasTank: true },
    { x: -16, z: -33, w: 11, d: 11, floors: 1, colorIdx: 3, climbableStairs: 'west' },
    { x: -33, z: -33, w: 13, d: 12, floors: 2, colorIdx: 5, isBlock: true, hasTank: true },

    // Cuadrante NE — BAZAR CHAMBERS & FERRETERIA
    { x: 16, z: -16, w: 12, d: 11, floors: 2, colorIdx: 2, shopSign: 'BAZAR CHAMBERS', climbableStairs: 'west', hasTank: true },
    { x: 33, z: -16, w: 12, d: 10, floors: 1, colorIdx: 4, shopSign: 'FERRETERIA', climbableStairs: 'east' },
    { x: 16, z: -34, w: 11, d: 12, floors: 2, colorIdx: 6, hasTank: true },
    { x: 34, z: -34, w: 12, d: 11, floors: 2, colorIdx: 5, isBlock: true, hasTank: true },

    // Cuadrante SO — COMEDOR & CASAS SUBURBIO SUR
    { x: -16, z: 16, w: 12, d: 11, floors: 2, colorIdx: 1, shopSign: 'COMEDOR LA 20', climbableStairs: 'east', hasTank: true },
    { x: -33, z: 17, w: 11, d: 11, floors: 1, colorIdx: 7 },
    { x: -16, z: 34, w: 11, d: 12, floors: 2, colorIdx: 4, hasTank: true },
    { x: -33, z: 34, w: 12, d: 11, floors: 2, colorIdx: 3, climbableStairs: 'west', hasTank: false },

    // Cuadrante SE — Alrededor de la CANCHA DEL BARRIO (x:24..40, z:20..40)
    { x: 14, z: 15, w: 10, d: 10, floors: 2, colorIdx: 5, isBlock: true, shopSign: 'CYBER 20', climbableStairs: 'west', hasTank: true },
    { x: 14, z: 38, w: 10, d: 10, floors: 1, colorIdx: 0 },

    // Sector Este — PARADA CHAMBERS & AVENIDA
    { x: 70, z: -18, w: 13, d: 12, floors: 2, colorIdx: 0, shopSign: 'FARMACIA', climbableStairs: 'west', hasTank: true },
    { x: 70, z: 18, w: 13, d: 12, floors: 2, colorIdx: 2, shopSign: 'ASADERO GYE', hasTank: true },
    { x: 70, z: -36, w: 12, d: 10, floors: 1, colorIdx: 3 },
    { x: 70, z: 36, w: 12, d: 10, floors: 2, colorIdx: 5, isBlock: true },

    // Sector Norte & Sur (profundidad real de barrio)
    { x: -18, z: -70, w: 14, d: 11, floors: 2, colorIdx: 5, isBlock: true, hasTank: true },
    { x: 18, z: -70, w: 14, d: 11, floors: 2, colorIdx: 3, climbableStairs: 'east' },
    { x: -18, z: 70, w: 14, d: 11, floors: 2, colorIdx: 6, hasTank: true },
    { x: 18, z: 70, w: 14, d: 11, floors: 2, colorIdx: 1, climbableStairs: 'west' },
    { x: 46, z: -70, w: 12, d: 11, floors: 1, colorIdx: 4 },
    { x: 46, z: 70, w: 12, d: 11, floors: 2, colorIdx: 7 },
  ];

  for (const h of houses) {
    const height = h.floors === 2 ? 6.2 : 3.5;
    const color = housePalette[h.colorIdx % housePalette.length];
    const wallMat = new THREE.MeshLambertMaterial({ map: getHouseWallTexture(color, h.isBlock) });

    const body = new THREE.Mesh(new THREE.BoxGeometry(h.w, height, h.d), wallMat);
    body.position.set(h.x, height / 2, h.z);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Techo de zinc o terraza caminable con antepecho bajo (parapet)
    if (h.climbableStairs) {
      // Terraza de hormigón caminable con antepecho táctico (altura pecho/cobertura)
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(h.w + 0.3, 0.25, h.d + 0.3),
        new THREE.MeshLambertMaterial({ color: '#94a3b8' }),
      );
      slab.position.set(h.x, height + 0.12, h.z);
      group.add(slab);

      // Cobertura baja en los bordes de la terraza (dejando entrada libre donde llega la escalera)
      const parapetMat = new THREE.MeshLambertMaterial({ map: getHouseWallTexture(color, true) });
      const frontBackGeo = new THREE.BoxGeometry(h.w, 0.75, 0.32);
      const pN = new THREE.Mesh(frontBackGeo, parapetMat);
      pN.position.set(h.x, height + 0.55, h.z - h.d / 2 + 0.16);
      const pS = new THREE.Mesh(frontBackGeo, parapetMat);
      pS.position.set(h.x, height + 0.55, h.z + h.d / 2 - 0.16);
      group.add(pN, pS);

      // Registrar terraza como superficie caminable + añadir loot de alto nivel arriba!
      surfaces.push({
        minX: h.x - h.w / 2 - 0.3,
        maxX: h.x + h.w / 2 + 0.3,
        minZ: h.z - h.d / 2 - 0.3,
        maxZ: h.z + h.d / 2 + 0.3,
        y: height + 0.25,
      });
      lootSpawns.push({ x: h.x, y: height + 0.75, z: h.z });

      // ESCALERA METÁLICA EXTERIOR SUBIBLE DE VERDAD (rampa hacia la terraza)
      const dirX = h.climbableStairs === 'east' ? 1 : -1;
      const stairX = h.x + dirX * (h.w / 2 + 0.95);
      const stairLen = h.floors === 2 ? 9.4 : 6.2;
      const stairZStart = h.z + stairLen / 2;
      const stairZEnd = h.z - stairLen / 2;
      const hyp = Math.hypot(stairLen, height + 0.25);
      const slopeAngle = Math.atan2(height + 0.25, stairLen);

      const stairDeck = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, hyp), darkMetalMat);
      stairDeck.position.set(stairX, (height + 0.25) / 2, h.z);
      stairDeck.rotation.x = slopeAngle;
      group.add(stairDeck);

      // Pasamanos metálico lateral
      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, hyp), darkMetalMat);
      handrail.position.set(stairX + dirX * 0.82, (height + 0.25) / 2 + 0.45, h.z);
      handrail.rotation.x = slopeAngle;
      group.add(handrail);

      // Descanso superior conectando escalera con terraza
      const landing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 2.0), darkMetalMat);
      landing.position.set(stairX - dirX * 0.2, height + 0.16, stairZEnd);
      group.add(landing);

      surfaces.push({
        minX: stairX - 1.0,
        maxX: stairX + 1.0,
        minZ: stairZEnd - 1.0,
        maxZ: stairZStart + 0.6,
        y: 0,
        rampAxis: 'z',
        rampMinY: 0,
        rampMaxY: height + 0.25,
        rampDir: -1, // sube al caminar hacia -Z
      });
      surfaces.push({
        minX: Math.min(stairX - 1.0, h.x - h.w / 2),
        maxX: Math.max(stairX + 1.0, h.x + h.w / 2),
        minZ: stairZEnd - 1.2,
        maxZ: stairZEnd + 1.2,
        y: height + 0.25,
      });
    } else {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.6, 0.22, h.d + 0.6), zincMat);
      roof.position.set(h.x, height + 0.14, h.z);
      roof.rotation.z = 0.04;
      group.add(roof);
      surfaces.push({
        minX: h.x - h.w / 2,
        maxX: h.x + h.w / 2,
        minZ: h.z - h.d / 2,
        maxZ: h.z + h.d / 2,
        y: height + 0.25,
      });
    }

    // Ventanas con rejas reales + aire acondicionado exterior
    const faceZ = h.z > 0 ? h.z - h.d / 2 - 0.06 : h.z + h.d / 2 + 0.06;
    const winGeo = new THREE.BoxGeometry(1.75, 1.2, 0.08);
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

    const ac = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.36), acMat);
    ac.position.set(h.x + h.w * 0.33, 3.25, faceZ + (h.z > 0 ? -0.18 : 0.18));
    group.add(ac);

    if (h.hasTank) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.3, 8), waterTankMat);
      tank.position.set(h.x - h.w * 0.28, height + 0.9, h.z - h.d * 0.24);
      group.add(tank);
    }

    // Tienda de barrio en planta baja (puerta enrollable + toldo + letrero)
    if (h.shopSign) {
      const dirZ = h.z > 0 ? -1 : 1;
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.3, 0.1), shutterMat);
      shutter.position.set(h.x, 1.15, h.z + dirZ * (h.d / 2 + 0.06));
      group.add(shutter);

      const signTex = makeSignTexture(h.shopSign, '#b91c1c', '#fef08a', '#ffffff');
      const signMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 1.15),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      signMesh.position.set(h.x, 3.15, h.z + dirZ * (h.d / 2 + 0.14));
      if (dirZ < 0) signMesh.rotation.y = Math.PI;
      group.add(signMesh);

      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 0.18, 1.35),
        new THREE.MeshLambertMaterial({ color: '#0284c7' }),
      );
      awning.position.set(h.x, 2.55, h.z + dirZ * (h.d / 2 + 0.68));
      awning.rotation.x = dirZ * 0.2;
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

  // 5. CANCHA DEL BARRIO (Sector Sureste: x=33, z=29) — Zona de acción con arcos, gradas y reflectores
  const courtMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 15),
    new THREE.MeshLambertMaterial({ map: getCourtTexture() }),
  );
  courtMesh.rotation.x = -Math.PI / 2;
  courtMesh.position.set(33, 0.05, 29);
  group.add(courtMesh);

  // Arcos de indor
  const goalMat = new THREE.MeshLambertMaterial({ color: '#f8fafc' });
  for (const gx of [23.2, 42.8]) {
    const postA = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), goalMat);
    postA.position.set(gx, 1.1, 26.8);
    const postB = postA.clone();
    postB.position.set(gx, 1.1, 31.2);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.5, 6), goalMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, 2.2, 29);
    group.add(postA, postB, bar);
  }

  // Gradas de hormigón en el borde norte de la cancha (cobertura táctica)
  const bleacherMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const bleacher = new THREE.Mesh(new THREE.BoxGeometry(14, 1.3, 2.2), bleacherMat);
  bleacher.position.set(33, 0.65, 20);
  group.add(bleacher);
  colliders.push({ minX: 26, maxX: 40, minY: 0, maxY: 1.3, minZ: 18.9, maxZ: 21.1, tag: 'cover' });

  // 6. PARADA CHAMBERS (Sector Este: x=58, z=-8) — Paradero urbano + Bus de Guayaquil
  const stopRoof = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.2, 3.0), new THREE.MeshLambertMaterial({ color: '#0284c7' }));
  stopRoof.position.set(58, 2.8, -8);
  group.add(stopRoof);
  for (const px of [54.6, 61.4]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 6), darkMetalMat);
    leg.position.set(px, 1.4, -9.2);
    group.add(leg);
  }
  const busBody = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 2.6, 2.7),
    new THREE.MeshLambertMaterial({ color: '#0ea5e9' }),
  );
  busBody.position.set(59, 1.65, -3.2);
  const busStripe = new THREE.Mesh(
    new THREE.BoxGeometry(8.55, 0.55, 2.75),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' }),
  );
  busStripe.position.set(59, 1.75, -3.2);
  group.add(busBody, busStripe);
  colliders.push({ minX: 54.6, maxX: 63.4, minY: 0, maxY: 3.0, minZ: -4.7, maxZ: -1.7, tag: 'vehicle' });

  // 7. Cobertura táctica urbana estilo Free Fire (barriles, muros bajos, cajas militares/de barrio)
  const coverMat = new THREE.MeshLambertMaterial({ color: '#475569' });
  const crateMat = new THREE.MeshLambertMaterial({ color: '#b45309' });
  const coverSpots: Array<[number, number, number, number, number, boolean]> = [
    [-9.5, -2.5, 2.8, 1.15, 0.65, false],
    [9.5, 3.2, 2.8, 1.15, 0.65, false],
    [2.5, -15, 1.6, 1.25, 1.6, true],
    [-2.5, 15, 1.6, 1.25, 1.6, true],
    [33, 29, 1.8, 1.15, 1.8, true], // caja en centro de la cancha
    [-64, 2, 2.2, 1.15, 0.7, false],
    [45, -3.5, 2.4, 1.15, 0.7, false],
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

  // 8. Postes de hormigón, cables aéreos y letreros oficiales CALLE 20 y CHAMBERS
  const poleMat = new THREE.MeshLambertMaterial({ color: '#64748b' });
  const cableMat = new THREE.LineBasicMaterial({ color: '#111827' });
  const poleCoords: Array<[number, number]> = [
    [-8, -8],
    [8, -8],
    [-8, 8],
    [8, 8],
    [-8, -36],
    [8, 36],
    [-36, -8],
    [36, 8],
    [-58, -8],
    [58, 8],
  ];
  for (const [px, pz] of poleCoords) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 7.8, 6), poleMat);
    pole.position.set(px, 3.9, pz);
    group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), darkMetalMat);
    arm.position.set(px + (px > 0 ? -0.65 : 0.65), 7.45, pz);
    group.add(arm);
    colliders.push({ minX: px - 0.25, maxX: px + 0.25, minY: 0, maxY: 7.8, minZ: pz - 0.25, maxZ: pz + 0.25, tag: 'pole' });
  }

  const cablePairs: Array<[[number, number], [number, number]]> = [
    [[-8, -8], [8, -8]],
    [[-8, 8], [8, 8]],
    [[-8, -8], [-8, 8]],
    [[8, -8], [8, 8]],
    [[-8, -8], [-36, -8]],
    [[-36, -8], [-58, -8]],
    [[8, 8], [36, 8]],
    [[36, 8], [58, 8]],
    [[-8, -8], [-8, -36]],
    [[8, 8], [8, 36]],
  ];
  for (const [[x1, z1], [x2, z2]] of cablePairs) {
    const pts = [
      new THREE.Vector3(x1, 7.2, z1),
      new THREE.Vector3((x1 + x2) / 2, 6.55, (z1 + z2) / 2),
      new THREE.Vector3(x2, 7.2, z2),
    ];
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
  }

  // Letreros oficiales CALLE 20 y CHAMBERS
  const sign20 = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 0.72),
    new THREE.MeshBasicMaterial({ map: makeSignTexture('CALLE 20'), side: THREE.DoubleSide }),
  );
  sign20.position.set(-8, 4.5, -6.7);
  const signCh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.72),
    new THREE.MeshBasicMaterial({ map: makeSignTexture('CHAMBERS'), side: THREE.DoubleSide }),
  );
  signCh.position.set(-6.7, 3.85, -8);
  signCh.rotation.y = Math.PI / 2;
  group.add(sign20, signCh);

  // 9. Taxis amarillos estacionados + árboles tropicales y manglares en el Estero
  const addStaticTaxi = (x: number, z: number, rotY: number) => {
    const vg = new THREE.Group();
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.8, 4.1), new THREE.MeshLambertMaterial({ color: '#facc15' }));
    chassis.position.y = 0.68;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 2.0), new THREE.MeshLambertMaterial({ color: '#1e293b' }));
    cabin.position.set(0, 1.38, -0.05);
    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.2, 0.24), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
    roofSign.position.set(0, 1.82, 0);
    vg.add(chassis, cabin, roofSign);
    vg.position.set(x, 0, z);
    vg.rotation.y = rotY;
    group.add(vg);
    const isRot = Math.abs(Math.sin(rotY)) > 0.7;
    colliders.push({
      minX: x - (isRot ? 2.15 : 1.05),
      maxX: x + (isRot ? 2.15 : 1.05),
      minY: 0,
      maxY: 1.9,
      minZ: z - (isRot ? 1.05 : 2.15),
      maxZ: z + (isRot ? 1.05 : 2.15),
      tag: 'vehicle',
    });
  };
  addStaticTaxi(-20, -3.8, -Math.PI / 2);
  addStaticTaxi(-4.2, 27, Math.PI);
  addStaticTaxi(29, -4.0, Math.PI / 2);

  const trunkMat = new THREE.MeshLambertMaterial({ color: '#78350f' });
  const leafMat = new THREE.MeshLambertMaterial({ color: '#15803d' });
  for (const [tx, tz] of [
    [-10, -25],
    [10, 26],
    [25, -9],
    [-25, 10],
    [-60, -18],
    [-60, 18],
    [-60, 36],
    [-60, -36],
    [48, 30],
    [48, -28],
  ]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 3.6, 6), trunkMat);
    trunk.position.set(tx, 1.8, tz);
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 0), leafMat);
    crown.position.set(tx, 4.3, tz);
    group.add(trunk, crown);
    colliders.push({ minX: tx - 0.45, maxX: tx + 0.45, minY: 0, maxY: 4.0, minZ: tz - 0.45, maxZ: tz + 0.45, tag: 'tree' });
  }

  // Nubes tropicales flotantes muy ligeras sobre Guayaquil
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
  for (const [cx, cy, cz, sx] of [
    [-40, 68, -50, 16],
    [35, 72, -30, 22],
    [-10, 66, 48, 18],
    [60, 70, 35, 15],
  ]) {
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(sx, 2.2, sx * 0.55), cloudMat);
    cloud.position.set(cx, cy, cz);
    group.add(cloud);
  }

  // Puntos de loot en calles + terrazas (ya agregamos los de terrazas arriba)
  const streetLoot: Array<[number, number]> = [
    [-4, -4],
    [5, -5],
    [-6, 6],
    [6, 6],
    [-16, -8.5],
    [16, -8.5],
    [-16, 8.5],
    [16, 8.5],
    [33, 29], // centro de la Cancha del Barrio
    [25, 29],
    [41, 29],
    [-74, 0], // sobre Puente del Estero
    [-52, -16],
    [-52, 16],
    [58, -7.5], // Parada Chambers
    [52, 18],
    [0, -24],
    [0, 24],
    [-28, 0],
    [28, 0],
    [-24, -24],
    [24, -24],
    [-24, 24],
    [0, -48],
    [0, 48],
    [42, -44],
    [-42, 44],
  ];
  for (const [lx, lz] of streetLoot) {
    lootSpawns.push({ x: lx, y: 0.45, z: lz });
  }

  const missionSpots = [
    { x: -8.5, z: -9.5, label: 'Esquina Tienda La 20' },
    { x: 33, z: 29, label: 'Cancha del Barrio' },
    { x: -74, z: 0, label: 'Puente del Estero' },
    { x: 58, z: -7.5, label: 'Parada Chambers' },
  ];

  const botSpawns = [
    { x: -12, z: -6 },
    { x: 12, z: -6 },
    { x: -12, z: 6 },
    { x: 30, z: 26 },
    { x: 38, z: 33 },
    { x: -46, z: -12 },
    { x: -46, z: 14 },
    { x: -72, z: 2 },
    { x: 52, z: -14 },
    { x: 52, z: 16 },
    { x: 4, z: -42 },
    { x: -4, z: 42 },
    { x: 24, z: -48 },
    { x: -24, z: 48 },
  ];

  const vehicleSpawns: Array<{ x: number; z: number; rotY: number; kind: 'pickup' | 'moto' }> = [
    { x: 14, z: 3.5, rotY: Math.PI / 2, kind: 'pickup' },
    { x: -3.5, z: -19, rotY: 0, kind: 'moto' },
    { x: -48, z: 4, rotY: -Math.PI / 2, kind: 'pickup' },
    { x: 49, z: 22, rotY: Math.PI, kind: 'moto' },
  ];

  const pois: PoiLabel[] = [
    { name: 'LA 20', x: 2, z: -12 },
    { name: 'ESTERO', x: -72, z: -34 },
    { name: 'CANCHA', x: 35, z: 42 },
    { name: 'PARADA', x: 64, z: -24 },
    { name: 'NORTE', x: 2, z: -74 },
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

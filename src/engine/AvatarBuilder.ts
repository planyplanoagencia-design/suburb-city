import * as THREE from 'three';
import { mergeStatic } from './mergeStatic';
import { CharacterAppearance, JerseyId } from '../types/game';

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
}

export interface AvatarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  parachute: THREE.Group;
  nameSprite?: THREE.Sprite;
  animate: (params: AvatarAnimParams) => void;
}

const jerseyTextureCache = new Map<JerseyId, THREE.CanvasTexture>();

function getJerseyTexture(jersey: JerseyId): THREE.CanvasTexture {
  const cached = jerseyTextureCache.get(jersey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (jersey === 'celeste10') {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(42, 0, 44, 128);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 128, 10);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('10', 64, 78);
  } else if (jersey === 'azulgrana') {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#1d4ed8';
      ctx.fillRect(i * 22, 0, 22, 128);
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 128, 8);
  } else if (jersey === 'rojinegro') {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#111827';
      ctx.fillRect(0, i * 16, 128, 16);
    }
  } else if (jersey === 'blanca') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, 128, 14);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 14, 128, 5);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(54, 42, 20, 24);
  } else if (jersey === 'marino') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(0, 88, 128, 40);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(80, 34, 18, 22);
  } else if (jersey === 'amarillo_negro') {
    // Camiseta amarilla con hombros y base negra (clásico Guayaquil)
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 128, 24);
    ctx.fillRect(0, 92, 128, 36);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(86, 36, 18, 12);
  } else if (jersey === 'mostaza_rayas') {
    // Camiseta mostaza con rayas horizontales finas
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#854d0e';
    for (let y = 0; y < 128; y += 12) {
      ctx.fillRect(0, y, 128, 4);
    }
  } else if (jersey === 'vino') {
    ctx.fillStyle = '#9f1239';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#fda4af';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SUBURB', 64, 62);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(28, 72, 72, 4);
  } else if (jersey === 'fucsia') {
    ctx.fillStyle = '#ec4899';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 18);
    ctx.fillStyle = '#fbcfe8';
    ctx.fillRect(20, 56, 88, 12);
  } else if (jersey === 'lila') {
    ctx.fillStyle = '#a855f7';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f5d0fe';
    ctx.fillRect(0, 100, 128, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(54, 40, 20, 20);
  } else {
    // tactico
    ctx.fillStyle = '#3f5a36';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(18, 22, 92, 82);
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(26, 66, 22, 26);
    ctx.fillRect(53, 66, 22, 26);
    ctx.fillRect(80, 66, 22, 26);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  jerseyTextureCache.set(jersey, tex);
  return tex;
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

export function buildAvatar(appearance: CharacterAppearance, showNameTag = false): AvatarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinMat = new THREE.MeshLambertMaterial({ color: appearance.skin });
  const pantsMat = new THREE.MeshLambertMaterial({ color: appearance.pants });
  const shoesMat = new THREE.MeshLambertMaterial({ color: appearance.shoes });
  const jerseyMat = new THREE.MeshLambertMaterial({ map: getJerseyTexture(appearance.jersey) });
  const sleeveColor =
    appearance.jersey === 'celeste10'
      ? '#38bdf8'
      : appearance.jersey === 'azulgrana'
      ? '#dc2626'
      : appearance.jersey === 'rojinegro'
      ? '#b91c1c'
      : appearance.jersey === 'blanca'
      ? '#f1f5f9'
      : appearance.jersey === 'marino'
      ? '#1e3a8a'
      : appearance.jersey === 'amarillo_negro'
      ? '#eab308'
      : appearance.jersey === 'mostaza_rayas'
      ? '#ca8a04'
      : appearance.jersey === 'vino'
      ? '#9f1239'
      : appearance.jersey === 'fucsia'
      ? '#f8fafc'
      : appearance.jersey === 'lila'
      ? '#a855f7'
      : '#3f5a36';
  const sleeveMat = new THREE.MeshLambertMaterial({ color: sleeveColor });

  // Piernas (pivote en la cadera)
  const legGeo = new THREE.BoxGeometry(0.19, 0.56, 0.2);
  legGeo.translate(0, -0.28, 0);

  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.12, 0.68, 0);
  bodyGroup.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.12, 0.68, 0);
  bodyGroup.add(rightLeg);

  // Zapatos
  const shoeGeo = new THREE.BoxGeometry(0.21, 0.14, 0.3);
  const leftShoe = new THREE.Mesh(shoeGeo, shoesMat);
  leftShoe.position.set(0, -0.58, 0.04);
  leftLeg.add(leftShoe);

  const rightShoe = new THREE.Mesh(shoeGeo, shoesMat);
  rightShoe.position.set(0, -0.58, 0.04);
  rightLeg.add(rightShoe);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.58, 0.28), jerseyMat);
  torso.position.set(0, 0.98, 0);
  bodyGroup.add(torso);

  // Brazos
  const armGeo = new THREE.BoxGeometry(0.15, 0.52, 0.16);
  armGeo.translate(0, -0.22, 0);

  const leftArm = new THREE.Mesh(armGeo, sleeveMat);
  leftArm.position.set(-0.33, 1.22, 0);
  bodyGroup.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, sleeveMat);
  rightArm.position.set(0.33, 1.22, 0);
  bodyGroup.add(rightArm);

  const handGeo = new THREE.BoxGeometry(0.13, 0.14, 0.13);
  const leftHand = new THREE.Mesh(handGeo, skinMat);
  leftHand.position.set(0, -0.46, 0);
  leftArm.add(leftHand);

  const rightHand = new THREE.Mesh(handGeo, skinMat);
  rightHand.position.set(0, -0.46, 0);
  rightArm.add(rightHand);

  // Marcadora táctica 3D visible en la mano derecha
  const blasterGroup = new THREE.Group();
  const blasterBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.13, 0.44),
    new THREE.MeshLambertMaterial({ color: '#1e293b' }),
  );
  blasterBody.position.set(0, -0.44, 0.18);
  const blasterBarrel = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.05, 0.22),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' }),
  );
  blasterBarrel.position.set(0, -0.42, 0.44);
  blasterGroup.add(blasterBody, blasterBarrel);
  rightArm.add(blasterGroup);

  // Cabeza
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
  head.position.set(0, 1.48, 0);
  bodyGroup.add(head);

  // Ojos sencillos (orientados hacia +Z como frente del avatar)
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#111827' });
  const eyeGeo = new THREE.BoxGeometry(0.05, 0.05, 0.02);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.08, 0.02, 0.185);
  head.add(eyeL);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.08, 0.02, 0.185);
  head.add(eyeR);

  // Peinado / Gorra
  const hairColor =
    appearance.hair === 'blonde' ? '#d97706' : appearance.hair === 'cap' ? '#0f172a' : '#171717';
  const hairMat = new THREE.MeshLambertMaterial({ color: hairColor });

  if (appearance.hair === 'taper') {
    // Corte taper cuadrado bien marcado en la frente
    const taperTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.39), hairMat);
    taperTop.position.set(0, 0.17, 0);
    const frontLine = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.05, 0.04), hairMat);
    frontLine.position.set(0, 0.11, 0.185);
    head.add(taperTop, frontLine);
  } else if (appearance.hair === 'curly') {
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.16, 0.4), hairMat);
    hairTop.position.set(0, 0.18, -0.01);
    head.add(hairTop);
  } else if (appearance.hair === 'blonde') {
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.39), hairMat);
    hairTop.position.set(0, 0.17, 0);
    head.add(hairTop);
  } else if (appearance.hair === 'bangs') {
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.13, 0.4), hairMat);
    hairTop.position.set(0, 0.16, 0.01);
    head.add(hairTop);
    const bangs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.05), hairMat);
    bangs.position.set(0, 0.11, 0.19);
    head.add(bangs);
  } else if (appearance.hair === 'cap') {
    const capTop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.13, 0.4), hairMat);
    capTop.position.set(0, 0.17, 0);
    head.add(capTop);
    const brim = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.04, 0.2),
      new THREE.MeshLambertMaterial({ color: '#38bdf8' }),
    );
    brim.position.set(0, 0.11, 0.24);
    head.add(brim);
  } else if (appearance.hair === 'long_wavy') {
    // Cabello largo suelto (estilo niñas del barrio)
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.4), hairMat);
    hairTop.position.set(0, 0.16, 0);
    head.add(hairTop);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.12), hairMat);
    hairBack.position.set(0, -0.1, -0.16);
    head.add(hairBack);
    const sideGeo = new THREE.BoxGeometry(0.08, 0.48, 0.2);
    const sideL = new THREE.Mesh(sideGeo, hairMat);
    sideL.position.set(-0.2, -0.06, -0.01);
    const sideR = new THREE.Mesh(sideGeo, hairMat);
    sideR.position.set(0.2, -0.06, -0.01);
    head.add(sideL, sideR);
  } else if (appearance.hair === 'ponytail') {
    // Coleta deportiva alta
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.39), hairMat);
    hairTop.position.set(0, 0.16, 0);
    head.add(hairTop);
    const tie = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.11, 0.08),
      new THREE.MeshLambertMaterial({ color: '#ec4899' }),
    );
    tie.position.set(0, 0.1, -0.2);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.12), hairMat);
    tail.position.set(0, -0.08, -0.26);
    tail.rotation.x = 0.18;
    head.add(tie, tail);
  } else if (appearance.hair === 'pigtails') {
    // Dos coletas laterales
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.39), hairMat);
    hairTop.position.set(0, 0.16, 0);
    head.add(hairTop);
    const tailGeo = new THREE.BoxGeometry(0.11, 0.34, 0.12);
    const bandMat = new THREE.MeshLambertMaterial({ color: '#a855f7' });
    const bandGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
    for (const sx of [-1, 1]) {
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.position.set(sx * 0.21, 0.09, -0.05);
      const tail = new THREE.Mesh(tailGeo, hairMat);
      tail.position.set(sx * 0.25, -0.07, -0.07);
      tail.rotation.z = sx * -0.15;
      head.add(band, tail);
    }
  } else {
    // fade corto
    const fadeTop = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.09, 0.37), hairMat);
    fadeTop.position.set(0, 0.17, 0);
    head.add(fadeTop);
  }

  // Lentes opcionales (rosados, tácticos oscuros o celestes)
  if (appearance.glasses && appearance.glasses !== 'none') {
    const frameColor =
      appearance.glasses === 'pink'
        ? '#f9a8d4'
        : appearance.glasses === 'cyan'
        ? '#38bdf8'
        : '#0f172a';
    const frameMat = new THREE.MeshLambertMaterial({ color: frameColor });
    const lensMat = new THREE.MeshBasicMaterial({
      color: appearance.glasses === 'dark' ? '#111827' : '#ffffff',
      transparent: true,
      opacity: appearance.glasses === 'dark' ? 0.78 : 0.28,
    });
    const ringGeo = new THREE.BoxGeometry(0.13, 0.1, 0.03);
    const lensGeo = new THREE.BoxGeometry(0.09, 0.06, 0.035);
    for (const gx of [-0.085, 0.085]) {
      const frame = new THREE.Mesh(ringGeo, frameMat);
      frame.position.set(gx, 0.02, 0.195);
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(gx, 0.02, 0.197);
      head.add(frame, lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.03), frameMat);
    bridge.position.set(0, 0.03, 0.195);
    head.add(bridge);
  }

  // Mochila / Dron en espalda (-Z)
  if (appearance.pack !== 'none') {
    const packColor = appearance.pack === 'drone_pack' ? '#1e293b' : '#4b5563';
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.42, 0.16),
      new THREE.MeshLambertMaterial({ color: packColor }),
    );
    bag.position.set(0, 1.0, -0.2);
    bodyGroup.add(bag);

    if (appearance.pack === 'drone_pack') {
      const accent = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.05),
        new THREE.MeshBasicMaterial({ color: '#38bdf8' }),
      );
      accent.position.set(0, 0.08, -0.09);
      bag.add(accent);
    }
  }

  // Paracaídas ligero (visible solo al caer)
  const parachute = new THREE.Group();
  const canopyMat = new THREE.MeshLambertMaterial({ color: '#0284c7', side: THREE.DoubleSide });
  const canopyStripeMat = new THREE.MeshLambertMaterial({ color: '#facc15', side: THREE.DoubleSide });
  const canopyMain = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 1.3), canopyMat);
  canopyMain.position.set(0, 3.25, 0);
  parachute.add(canopyMain);

  const canopyMid = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 1.32), canopyStripeMat);
  canopyMid.position.set(0, 3.26, 0);
  parachute.add(canopyMid);

  const cordMat = new THREE.MeshBasicMaterial({ color: '#e2e8f0' });
  const cordGeo = new THREE.CylinderGeometry(0.015, 0.015, 2.0, 4);
  for (const sx of [-0.75, 0.75]) {
    const cord = new THREE.Mesh(cordGeo, cordMat);
    cord.position.set(sx * 0.65, 2.2, 0);
    cord.rotation.z = sx > 0 ? -0.35 : 0.35;
    parachute.add(cord);
  }
  mergeStatic(parachute, [], 'solid');
  parachute.visible = false;
  root.add(parachute);

  // Cada extremidad queda en una pieza y el resto del cuerpo en dos o tres (menos carga para el celular)
  for (const limb of [leftLeg, rightLeg, leftArm, rightArm]) mergeStatic(limb, [], 'solid');
  mergeStatic(bodyGroup, [leftLeg, rightLeg, leftArm, rightArm], 'lit');

  let nameSprite: THREE.Sprite | undefined;
  if (showNameTag) {
    nameSprite = createNameTagSprite(appearance.name);
    nameSprite.position.set(0, 2.08, 0);
    root.add(nameSprite);
  }

  // Escalado ligero por complexión/estatura (compact / normal / tall)
  const buildScaleX = appearance.build === 'tall' ? 1.15 : appearance.build === 'compact' ? 0.9 : 1.0;
  const buildScaleY = appearance.build === 'tall' ? 1.1 : appearance.build === 'compact' ? 0.88 : 1.0;
  bodyGroup.scale.set(buildScaleX, buildScaleY, buildScaleX);

  let animTime = 0;
  let prevGrounded = true;
  let landCompress = 0;
  let crouchBlend = 0;
  let proneBlend = 0;

  return {
    root,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    parachute,
    nameSprite,
    animate(p: AvatarAnimParams) {
      const { dt, speed, grounded, crouching, prone, freefall, parachuting, aiming, shooting, leanStrafe, leanForward } = p;
      animTime += dt;
      parachute.visible = parachuting;

      // Compresión suave al aterrizar
      if (!prevGrounded && grounded) landCompress = 1;
      prevGrounded = grounded;
      if (landCompress > 0) landCompress = Math.max(0, landCompress - dt * 5);

      // Blends suaves de postura (Free Fire)
      crouchBlend = THREE.MathUtils.damp(crouchBlend, crouching && !prone ? 1 : 0, 10, dt);
      proneBlend = THREE.MathUtils.damp(proneBlend, prone ? 1 : 0, 10, dt);

      let bodyTargetY = 0;
      let bodyTargetPitch = 0;
      let bodyTargetRoll = 0;

      if (crouchBlend > 0.001) {
        bodyTargetY -= 0.34 * crouchBlend;
        bodyTargetPitch += 0.14 * crouchBlend;
      }
      if (proneBlend > 0.001) {
        bodyTargetY -= 0.72 * proneBlend;
        bodyTargetPitch += 1.28 * proneBlend; // cuerpo a tierra hacia +Z
        bodyTargetRoll += 0.05 * proneBlend;
      }

      // Caída libre (inclinado hacia adelante) y paracaídas (balanceo suave)
      if (freefall) {
        bodyTargetPitch += 0.55;
        bodyTargetY -= 0.1;
      } else if (parachuting) {
        bodyTargetPitch += 0.1 + Math.sin(animTime * 1.4) * 0.05;
        bodyTargetRoll += Math.sin(animTime * 1.1) * 0.09;
        bodyTargetY += 0.05;
      }

      // Inclinación por movimiento / sprint (lean)
      if (grounded && !prone) {
        const sp = Math.min(1, speed / 5.2);
        bodyTargetRoll += -leanStrafe * 0.13 * sp;
        bodyTargetPitch += leanForward * 0.09 * sp;
      }
      if (speed > 6.2 && grounded && !prone) {
        const sprintAmt = Math.min(1, (speed - 6.2) / 2.6);
        bodyTargetPitch += 0.14 * sprintAmt;
      }
      if (landCompress > 0) {
        bodyTargetY -= 0.16 * landCompress;
        bodyTargetPitch += 0.08 * landCompress;
      }

      bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, bodyTargetY, 12, dt);
      bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, bodyTargetPitch, 10, dt);
      bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, bodyTargetRoll, 10, dt);

      // Piernas con zancada proporcional a velocidad
      const strideFreq = Math.max(2.6, speed * 1.55);
      const strideAmp = Math.min(1, speed / 5.5) * 0.88;
      const stride = Math.sin(animTime * strideFreq) * strideAmp;

      if (prone) {
        const crawl = speed > 0.15 ? Math.sin(animTime * 6) * 0.18 : 0;
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, -0.12 + crawl, 10, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -0.12 - crawl, 10, dt);
      } else if (crouching) {
        const cStride = speed > 0.15 ? stride * 0.5 : 0;
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, -0.52 + cStride, 12, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -0.52 - cStride, 12, dt);
      } else if (freefall) {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, -0.32, 8, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -0.32, 8, dt);
      } else if (parachuting) {
        const sway = Math.sin(animTime * 2.0) * 0.1;
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, -0.1 + sway, 6, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -0.1 - sway, 6, dt);
      } else if (grounded && speed > 0.15) {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, stride, 20, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, -stride, 20, dt);
      } else {
        leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, 0, 14, dt);
        rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, 0, 14, dt);
      }

      // Brazos (apuntado 2 manos, cuerpo a tierra, caída libre, paracaídas, caminar/correr)
      if (aiming || shooting) {
        const recoil = shooting ? Math.sin(animTime * 38) * 0.045 : 0;
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -1.38 + recoil, 18, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, -0.08, 18, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -1.24, 18, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, 0.36, 18, dt);
      } else if (prone) {
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -1.45, 10, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -1.45, 10, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0, 10, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, 0, 10, dt);
      } else if (freefall) {
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -0.6, 8, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -0.6, 8, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0.85, 8, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, -0.85, 8, dt);
      } else if (parachuting) {
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -2.55, 8, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -2.55, 8, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0.25, 8, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, -0.25, 8, dt);
      } else if (grounded && speed > 0.15) {
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, stride * 0.78, 18, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, -stride * 0.78, 18, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0, 14, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, 0, 14, dt);
      } else {
        rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, -0.12, 12, dt);
        leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, 0, 12, dt);
        rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0, 12, dt);
        leftArm.rotation.z = THREE.MathUtils.damp(leftArm.rotation.z, 0, 12, dt);
      }
    },
  };
}

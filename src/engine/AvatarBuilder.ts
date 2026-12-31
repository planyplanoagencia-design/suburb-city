import * as THREE from 'three';
import type { CharacterAppearance } from '../types/game';
import { avatarAtlas, disposeAtlases, forearmPart, headPart, parachutePart, Part, shinPart, thighPart, torsoPart, upperArmPart } from './AvatarModel';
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
  /** Hacia dónde apunta en vertical; positivo, abajo */
  pitch?: number;
  /** Colgado del cable: hacia dónde corre, visto desde el personaje */
  cable?: number;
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
  /** El servidor puede cambiar el color propio si otro ya lo tenía */
  setColor: (color: string) => void;
  weaponModel?: WeaponModel;
  animate: (params: AvatarAnimParams) => void;
}

let fakeShadowTexture: THREE.CanvasTexture | null = null;

/** Libera todas las texturas en caché de avatares y sombra falsa. */
export function disposeAvatarCaches(): void {
  disposeAtlases();
  fakeShadowTexture?.dispose();
  fakeShadowTexture = null;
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

/** Hombro a codo y codo a mano, en metros */
const ARM = 0.28;
const SHOULDER = 0.238;
/** Hombro a palma, con el brazo casi estirado */
const REACH = 0.55;
/** El cable, sobre la línea de los pies: alto y a un lado (ver ziplines en SuburbMapBuilder) */
const CABLE_Y = 2.3;
const CABLE_X = 0.12;
const DOWN = new THREE.Vector3(0, -1, 0);

const vHold = new THREE.Vector3();
const vReach = new THREE.Vector3();
const vRest = new THREE.Vector3();
const qAim = new THREE.Quaternion();
const qArm = new THREE.Quaternion();
const eAim = new THREE.Euler(0, 0, 0, 'YXZ');

export function buildAvatar(appearance: CharacterAppearance): AvatarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const mat = new THREE.MeshStandardMaterial({ map: avatarAtlas(appearance), roughness: 0.8, metalness: 0.06 });

  const joint = (parent: THREE.Object3D, part: Part, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.add(part.mesh(mat));
    parent.add(g);
    return g;
  };
  bodyGroup.add(torsoPart(appearance).mesh(mat));
  const head = joint(bodyGroup, headPart(appearance), 0, 1.615, 0.01);
  head.scale.setScalar(0.86); // proporción de adulto
  const leftLeg = joint(bodyGroup, thighPart(appearance, true), -0.105, 0.76);
  const rightLeg = joint(bodyGroup, thighPart(appearance, false), 0.105, 0.76);
  const kneeL = joint(leftLeg, shinPart(appearance), 0, -0.36);
  const kneeR = joint(rightLeg, shinPart(appearance), 0, -0.36);
  const leftArm = joint(bodyGroup, upperArmPart(appearance), SHOULDER, 1.305);
  const rightArm = joint(bodyGroup, upperArmPart(appearance), -SHOULDER, 1.305);
  const elbowL = joint(leftArm, forearmPart(appearance), 0, -ARM);
  const elbowR = joint(rightArm, forearmPart(appearance), 0, -ARM);

  // Mira hacia +z, así que su derecha es -x. Arma 3D en la mano derecha (origen en empuñadura, cañón +Z)
  const blasterGroup = new THREE.Group();
  blasterGroup.position.set(0, -ARM, 0.02);
  elbowR.add(blasterGroup);
  const weaponModel = new WeaponModel('m4_suburbio');
  weaponModel.root.scale.setScalar(1.18); // algo exagerada: el arma debe reconocerse de lejos
  blasterGroup.add(weaponModel.root);

  const parachute = joint(root, parachutePart(), 0, 0);
  parachute.visible = false;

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
  let gunPitch = 0;
  let gunYaw = 0;
  let hangY = 0;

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
    weaponModel,
    setColor(color: string) {
      mat.map = avatarAtlas({ ...appearance, color });
    },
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

      bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, p.cable === undefined ? bodyTargetY : hangY, 12, dt);
      if (flipping) {
        // Voltereta aérea acrobática 360° al hacer Doble Salto!
        bodyGroup.rotation.x = flipProgress * Math.PI * 2;
      } else {
        bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, bodyTargetPitch, 10, dt);
      }
      bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, bodyTargetRoll, 12, dt);
      // Head-look parcial del torso al girar cámara
      // Al apuntar adelanta el hombro izquierdo, como quien sabe usarla
      const up = aiming || shooting;
      const twoHands = weaponModel.gripZ > 0 && !freefall && !parachuting && (emote === 'none' || emote === 'tactical');
      const lookYaw = THREE.MathUtils.clamp(-(p.yawDelta ?? 0) * 6, -0.25, 0.25) - (twoHands && !prone ? (up ? 0.45 : 0.15) : 0);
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

      let pitch = 0;
      let yaw = 0;
      if (twoHands) {
        const run = grounded && speed > 0.15 ? strideL : 0;
        if (prone) {
          armRX = -2.1;
          elbRX = -0.95;
        } else if (up || emote === 'tactical') {
          pitch = THREE.MathUtils.clamp(p.pitch ?? 0, -0.7, 0.6);
          armRX = -0.3 + recoil + pitch * 0.55;
          elbRX = -1.95 + pitch * 0.3;
          armRZ = 0.24;
        } else {
          // Arma cruzada al pecho, lista: sube y baja con el paso
          armRX = 0.34 + run * 0.1;
          elbRX = -1.72 + run * 0.12;
          armRZ = 0.32;
          pitch = 0.2 + run * 0.1;
          yaw = 0.75;
        }
      } else if (up) {
        armRX = -1.18 + recoil;
        armRZ = 0.08;
        elbRX = -0.35 + recoil * 0.5;
        armLX = -0.5;
        elbLX = -1.1;
      } else if (prone) {
        armRX = -1.2;
        armLX = -1.2;
        elbRX = -0.55;
        elbLX = -0.55;
      } else if (freefall) {
        armRX = -0.55;
        armLX = -0.55;
        armRZ = -0.85;
        armLZ = 0.85;
        elbRX = -0.35;
        elbLX = -0.35;
      } else if (parachuting) {
        armRX = -2.45;
        armLX = -2.45;
        armRZ = -0.25;
        armLZ = 0.25;
        elbRX = -0.32;
        elbLX = -0.32;
      } else if (emote === 'wave') {
        armLX = -2.45;
        armLZ = 0.35 + Math.sin(animTime * 11) * 0.38;
        elbLX = -0.45 + Math.sin(animTime * 11) * 0.2;
        armRX = -0.32;
        elbRX = -0.55;
      } else if (emote === 'booyah') {
        const pump = Math.sin(animTime * 13) * 0.24;
        armLX = -2.65 + pump;
        armLZ = 0.32;
        elbLX = -0.3;
        armRX = -2.55 - pump;
        armRZ = -0.32;
        elbRX = -0.35;
      } else if (emote === 'dance') {
        const groove = Math.sin(animTime * 7.2);
        armLX = -0.95 + groove * 0.65;
        armLZ = 0.45 + Math.abs(groove) * 0.25;
        elbLX = -0.95;
        armRX = -0.95 - groove * 0.65;
        armRZ = -0.45 - Math.abs(groove) * 0.25;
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
      elbowR.rotation.x = THREE.MathUtils.damp(elbowR.rotation.x, elbRX, 18, dt);

      // La cabeza sigue mirando al frente aunque el torso gire o se incline
      head.rotation.y = -bodyGroup.rotation.y;
      head.rotation.x = flipping ? 0 : -bodyGroup.rotation.x * 0.75 + gunPitch * (up ? 0.5 : 0);

      // El arma apunta a donde se quiere, sin importar la postura
      gunPitch = THREE.MathUtils.damp(gunPitch, pitch, 16, dt);
      gunYaw = THREE.MathUtils.damp(gunYaw, yaw, 16, dt);
      blasterGroup.quaternion
        .copy(bodyGroup.quaternion).multiply(rightArm.quaternion).multiply(elbowR.quaternion).invert()
        .multiply(qAim.setFromEuler(eAim.set(gunPitch, gunYaw, 0)));

      const k = 1 - Math.exp(-18 * dt);
      if (p.cable !== undefined) {
        // La mano libre agarra el cable y el cuerpo cuelga de ella
        vRest.copy(leftArm.position).multiply(bodyGroup.scale).applyQuaternion(bodyGroup.quaternion);
        vReach.set(Math.cos(p.cable) * CABLE_X - vRest.x, 0, -Math.sin(p.cable) * CABLE_X - vRest.z);
        vReach.y = Math.sqrt(Math.max(0.01, (REACH * bodyGroup.scale.y) ** 2 - vReach.lengthSq()));
        hangY = CABLE_Y - vRest.y - vReach.y;
        vReach.applyQuaternion(qAim.copy(bodyGroup.quaternion).invert()).divide(bodyGroup.scale).normalize();
        leftArm.quaternion.slerp(qArm.setFromUnitVectors(DOWN, vReach), k);
        elbowL.rotation.x *= 1 - k;
      } else if (twoHands) {
        // Mano izquierda: se calcula dónde queda el guardamanos y el brazo llega hasta ahí; al recargar va al cargador
        vHold.set(0, 0.03, weaponModel.gripZ);
        if (weaponModel.reloading) vHold.set(0, -0.12 - Math.abs(Math.sin(animTime * 5)) * 0.08, 0.12);
        blasterGroup.updateMatrix();
        elbowR.updateMatrix();
        rightArm.updateMatrix();
        vHold.multiplyScalar(weaponModel.root.scale.x).applyMatrix4(blasterGroup.matrix).applyMatrix4(elbowR.matrix).applyMatrix4(rightArm.matrix);
        vReach.copy(vHold).sub(leftArm.position);
        const bend = 2 * Math.acos(Math.min(0.995, vReach.length() / (2 * ARM)));
        elbowL.rotation.x += (-bend - elbowL.rotation.x) * k;
        vRest.set(0, -1 - Math.cos(bend), Math.sin(bend)).normalize();
        qArm.setFromUnitVectors(vRest, vReach.normalize());
        leftArm.quaternion.slerp(qArm, k);
      } else {
        leftArm.rotation.set(
          THREE.MathUtils.damp(leftArm.rotation.x, armLX, 18, dt), leftArm.rotation.y * (1 - k), THREE.MathUtils.damp(leftArm.rotation.z, armLZ, 16, dt),
        );
        elbowL.rotation.x = THREE.MathUtils.damp(elbowL.rotation.x, elbLX, 18, dt);
      }
      weaponModel.update(dt);
    },
  };
}

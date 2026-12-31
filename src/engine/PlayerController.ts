import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface } from '../types/game';
import { AvatarRig } from './AvatarBuilder';
import { groundAt, unstick } from './groundSafety';
import { MovementFeel } from './MovementFeel';

export interface InputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1 (forward positive)
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
  crouch: boolean;
  prone: boolean;
  aimHeld: boolean;
  jumpPressed: boolean;
  fireHeld: boolean;
  interactPressed: boolean;
  reloadPressed: boolean;
  medkitPressed: boolean;
  glooPressed: boolean;
  swapWeaponPressed: boolean;
  droneTogglePressed: boolean;
  throwHeld?: boolean;
  throwRelease?: boolean;
  cycleThrowablePressed?: boolean;
  leanDir?: number; // -1 izquierda (Q / ↖), 0 centro, +1 derecha (E / ↗)
  dashPressed?: boolean;
  jumpEdge?: boolean;
}

/** Inclinación de la cámara con la que la mira queda a la altura del pecho de un rival */
const LEVEL_PITCH = 0.15;

export class PlayerController {
  public position = new THREE.Vector3(0, 56, 0);
  public velocityY = 0;
  public yaw = 0;
  public pitch = 0.28;
  public isGrounded = false;
  public isInPlane = true;
  public isFreefalling = false;
  public isParachuting = false;
  public isCrouching = false;
  public isProne = false;
  public isAiming = false;
  public isMoving = false;
  public isSprinting = false;
  public isSliding = false;
  public isDashing = false;
  public isSlamming = false;
  public droneMode = false;
  public leanAmount = 0; // -1..1 suavizado
  public dashCooldown = 0;
  public readonly dashCooldownMax = 5.0;
  public lastDoubleJumpEvent = false;
  public lastDashEvent = false;
  public lastSlamImpact = false;

  private velX = 0;
  private velZ = 0;
  private coyoteTimer = 0;
  private airJumpsLeft = 1;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = -1;
  private prevJumpHeld = false;
  private prevCrouchHeld = false;
  private recoilPitch = 0;
  private extRecoilPitch = 0;
  private extRecoilYaw = 0;
  private levelTimer = 0;
  private turnedInPlane = false;
  private currentFov = 65;
  private readonly movementFeel = new MovementFeel();
  private dronePosition = new THREE.Vector3();
  private readonly radius = 0.42;

  // Vectores pre-alocados (cero GC por frame)
  private readonly vForward = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vCamForward = new THREE.Vector3();
  private readonly vCamRight = new THREE.Vector3();
  private readonly vMoveDir = new THREE.Vector3();
  private readonly vFocus = new THREE.Vector3();
  private readonly vDesiredCam = new THREE.Vector3();
  private readonly vLookPoint = new THREE.Vector3();
  private readonly vDroneLook = new THREE.Vector3();

  constructor(private readonly rig: AvatarRig) {}

  public isAirDropping(): boolean {
    return this.isInPlane || this.isFreefalling || this.isParachuting;
  }

  public get isAirborne(): boolean {
    return !this.isGrounded || this.isAirDropping();
  }

  public startInPlane(planePos: THREE.Vector3): void {
    this.position.copy(planePos);
    this.velX = 0;
    this.velZ = 0;
    this.velocityY = 0;
    // Mirando hacia el cruce: empujar el joystick adelante lleva al centro del barrio
    this.yaw = Math.atan2(planePos.x, planePos.z);
    this.levelTimer = 0;
    this.turnedInPlane = false;
    this.pitch = 0.42;
    this.isGrounded = false;
    this.isInPlane = true;
    this.isFreefalling = false;
    this.isParachuting = false;
    this.isCrouching = false;
    this.isProne = false;
    this.isAiming = false;
    this.isSliding = false;
    this.isDashing = false;
    this.isSlamming = false;
    this.leanAmount = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.airJumpsLeft = 1;
    this.droneMode = false;
    this.recoilPitch = 0;
    this.extRecoilPitch = 0;
    this.extRecoilYaw = 0;
    this.movementFeel.reset();
    this.rig.root.visible = false;
  }

  public jumpFromPlane(planePos: THREE.Vector3): void {
    if (!this.isInPlane) return;
    this.isInPlane = false;
    this.isFreefalling = true;
    this.isParachuting = false;
    this.position.set(planePos.x, planePos.y - 3, planePos.z);
    this.velocityY = -13;
    // Si ya pasó el cruce y no eligió hacia dónde mirar, cae de cara al barrio y no al borde
    if (!this.turnedInPlane && Math.hypot(planePos.x, planePos.z) > 15) this.yaw = Math.atan2(planePos.x, planePos.z);
    this.rig.root.visible = true;
    this.rig.root.position.copy(this.position);
  }

  public addRecoil(amount = 0.022): void {
    this.recoilPitch = Math.min(0.16, this.recoilPitch + amount);
  }

  /** Offset temporal de WeaponHandling (en radianes) sin mover la mira base del jugador. */
  public setExternalRecoil(pitchRad: number, yawRad: number): void {
    this.extRecoilPitch = pitchRad;
    this.extRecoilYaw = yawRad;
  }

  public nudgeAim(yawDelta: number, pitchDelta: number): void {
    this.yaw += yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitchDelta, -0.42, 1.08);
  }

  public toggleDrone(): boolean {
    if (this.isAirDropping()) return false;
    this.droneMode = !this.droneMode;
    if (this.droneMode) {
      this.dronePosition.set(this.position.x, this.position.y + 18, this.position.z + 10);
    }
    return this.droneMode;
  }

  public getDroneAltitude(): number {
    return Math.round(this.dronePosition.y);
  }

  public updatePlaneCamera(
    dt: number,
    input: InputState,
    planePos: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
  ): void {
    this.position.copy(planePos);
    this.yaw -= input.lookDeltaX * 0.0038;
    if (Math.abs(input.lookDeltaX) > 1) this.turnedInPlane = true;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.lookDeltaY * 0.003, 0.25, 1.15);

    // Cámara detrás y arriba del avión mostrando TANTO el avión como toda la ciudad de Guayaquil abajo
    this.vForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.vDesiredCam.set(
      planePos.x - this.vForward.x * 26,
      planePos.y + 13 + Math.sin(this.pitch) * 5,
      planePos.z - this.vForward.z * 26,
    );
    camera.position.lerp(this.vDesiredCam, Math.min(1, dt * 8));
    camera.lookAt(planePos.x + this.vForward.x * 10, planePos.y - 16, planePos.z + this.vForward.z * 10);
  }

  public update(
    dt: number,
    input: InputState,
    colliders: BoxCollider[],
    surfaces: WalkableSurface[],
    camera: THREE.PerspectiveCamera,
    adsFov = 44,
  ): void {
    const sensMult = input.aimHeld ? (adsFov < 30 ? 0.35 : 0.56) : 1.0;
    const yawDelta = -input.lookDeltaX * 0.0046 * sensMult;
    this.yaw += yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.lookDeltaY * 0.0036 * sensMult, -0.45, 1.1);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 12, dt);
    // Al aterrizar la mira sube del piso al frente, salvo que el jugador ya la esté moviendo
    if (this.levelTimer > 0) {
      this.levelTimer = Math.abs(input.lookDeltaY) > 1 ? 0 : this.levelTimer - dt;
      this.pitch = THREE.MathUtils.damp(this.pitch, LEVEL_PITCH, 9, dt);
    }

    if (this.droneMode) {
      this.updateDroneCamera(dt, input, camera);
      this.rig.animate({
        dt,
        speed: 0,
        grounded: true,
        crouching: this.isCrouching,
        prone: this.isProne,
        freefall: false,
        parachuting: false,
        aiming: false,
        shooting: false,
        leanStrafe: 0,
        leanForward: 0,
      });
      return;
    }

    this.vForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.vRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.vMoveDir
      .set(0, 0, 0)
      .addScaledVector(this.vForward, input.moveZ)
      .addScaledVector(this.vRight, input.moveX);

    const stick = Math.min(1, this.vMoveDir.length());
    const hasMove = stick > 0.12; // zona muerta del pulgar
    // Poco empuje camina despacio; desde el 80 % va a velocidad completa
    const throttle = THREE.MathUtils.clamp((stick - 0.12) / 0.68, 0.25, 1);
    if (hasMove) this.vMoveDir.normalize();

    this.isAiming = !this.isAirDropping() && input.aimHeld;
    this.isProne = !this.isAirDropping() && input.prone;
    this.isCrouching = !this.isAirDropping() && !this.isProne && input.crouch;
    this.isSprinting =
      !this.isAirDropping() &&
      !this.isProne &&
      !this.isCrouching &&
      !this.isAiming &&
      !input.fireHeld &&
      input.sprint &&
      hasMove;

    let impactVelY = this.velocityY;
    let jumpEdge = false;
    let doubleJumpEdge = false;
    this.lastDoubleJumpEvent = false;
    this.lastDashEvent = false;
    this.lastSlamImpact = false;

    const jumpTrigger = Boolean(input.jumpEdge || (input.jumpPressed && !this.prevJumpHeld));
    this.prevJumpHeld = input.jumpPressed;
    const crouchTrigger = input.crouch && !this.prevCrouchHeld;
    this.prevCrouchHeld = input.crouch;

    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    const targetLean = !this.isAirDropping() && !this.isProne ? THREE.MathUtils.clamp(input.leanDir ?? 0, -1, 1) : 0;
    this.leanAmount = THREE.MathUtils.damp(this.leanAmount, targetLean, 14, dt);

    if (this.isFreefalling || this.isParachuting) {
      const floorY = this.getGroundHeightAt(this.position.x, this.position.z, this.position.y, surfaces);

      if (this.isFreefalling && (this.position.y - floorY <= 17.5 || input.jumpPressed)) {
        this.isFreefalling = false;
        this.isParachuting = true;
      }

      const glideSpeed = this.isFreefalling ? 16.5 : 11.5;
      const targetVx = hasMove ? this.vMoveDir.x * glideSpeed : 0;
      const targetVz = hasMove ? this.vMoveDir.z * glideSpeed : 0;
      this.velX = THREE.MathUtils.damp(this.velX, targetVx, 5, dt);
      this.velZ = THREE.MathUtils.damp(this.velZ, targetVz, 5, dt);

      this.position.x = THREE.MathUtils.clamp(this.position.x + this.velX * dt, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
      this.position.z = THREE.MathUtils.clamp(this.position.z + this.velZ * dt, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);

      const fallSpeed = this.isFreefalling ? -22.0 : -8.5;
      impactVelY = fallSpeed;
      this.position.y += fallSpeed * dt;

      if (hasMove) {
        const targetAngle = Math.atan2(this.vMoveDir.x, this.vMoveDir.z);
        this.rig.root.rotation.y = this.lerpAngle(this.rig.root.rotation.y, targetAngle, dt * 7);
      }

      if (this.position.y <= floorY + 0.05) {
        this.position.y = floorY;
        this.isFreefalling = false;
        this.isParachuting = false;
        this.isGrounded = true;
        this.velocityY = 0;
        if (this.pitch > LEVEL_PITCH) this.levelTimer = 0.8;
        unstick(this.position, this.radius, colliders, surfaces); // cayó en el agua o contra una pared
      }
    } else {
      const prevSpeed = Math.hypot(this.velX, this.velZ);
      const wasSprintingBeforeCrouch =
        !this.isProne && !this.isAiming && !input.fireHeld && input.sprint && hasMove && prevSpeed > 5.8;

      this.movementFeel.update(dt, {
        speed: prevSpeed,
        grounded: this.isGrounded,
        sprinting: this.isSprinting || wasSprintingBeforeCrouch,
        crouchPressed: input.crouch,
        strafe: input.moveX,
        velocityY: this.velocityY,
      });
      this.isSliding = this.movementFeel.out.sliding;
      if (this.isSliding) {
        this.isCrouching = true;
      }

      const baseSpeed = this.isSliding
        ? 9.0
        : this.isProne
        ? 1.9
        : this.isCrouching
        ? 3.4
        : this.isAiming
        ? 3.5
        : this.isSprinting
        ? 9.0
        : 5.6;
      const maxSpeed = baseSpeed * this.movementFeel.out.speedMultiplier;

      // ⚡ IMPULSO RELÁMPAGO (DASH dramático estilo Tatsuya / Apex)
      if (input.dashPressed && this.dashCooldown <= 0 && !this.isProne) {
        this.dashTimer = 0.25;
        this.dashCooldown = this.dashCooldownMax;
        this.isDashing = true;
        this.isSlamming = false;
        this.lastDashEvent = true;
        if (hasMove) {
          this.dashDirX = this.vMoveDir.x;
          this.dashDirZ = this.vMoveDir.z;
        } else {
          this.dashDirX = this.vForward.x;
          this.dashDirZ = this.vForward.z;
        }
        this.velX = this.dashDirX * 22.5;
        this.velZ = this.dashDirZ * 22.5;
        if (!this.isGrounded && this.velocityY < 1.5) this.velocityY = 1.5;
      }

      if (this.dashTimer > 0) {
        this.dashTimer = Math.max(0, this.dashTimer - dt);
        this.isDashing = this.dashTimer > 0;
        const dashSpd = 22.5 * (0.55 + 0.45 * (this.dashTimer / 0.25));
        this.velX = this.dashDirX * dashSpd;
        this.velZ = this.dashDirZ * dashSpd;
      } else {
        this.isDashing = false;
        const targetVx = hasMove ? this.vMoveDir.x * maxSpeed * throttle : 0;
        const targetVz = hasMove ? this.vMoveDir.z * maxSpeed * throttle : 0;
        this.velX = THREE.MathUtils.damp(this.velX, targetVx, hasMove ? 14 : 18, dt);
        this.velZ = THREE.MathUtils.damp(this.velZ, targetVz, hasMove ? 14 : 18, dt);
      }

      unstick(this.position, this.radius, colliders, surfaces); // roce al bajar de un techo

      const nextX = THREE.MathUtils.clamp(this.position.x + this.velX * dt, -MAP_HALF_SIZE + 2, MAP_HALF_SIZE - 2);
      const nextZ = THREE.MathUtils.clamp(this.position.z + this.velZ * dt, -MAP_HALF_SIZE + 2, MAP_HALF_SIZE - 2);

      if (!this.collidesAt(nextX, this.position.z, this.position.y, colliders)) {
        this.position.x = nextX;
      } else {
        this.velX = 0;
        this.dashTimer = 0;
        this.isDashing = false;
      }
      if (!this.collidesAt(this.position.x, nextZ, this.position.y, colliders)) {
        this.position.z = nextZ;
      } else {
        this.velZ = 0;
        this.dashTimer = 0;
        this.isDashing = false;
      }

      // Altura del suelo / escalera metálica / puente / terraza de Guayaquil
      const groundY = this.getGroundHeightAt(this.position.x, this.position.z, this.position.y, surfaces);

      if (this.isGrounded) {
        this.coyoteTimer = 0.1;
        this.airJumpsLeft = 1;
      } else {
        this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      }

      if (jumpTrigger && this.coyoteTimer > 0 && !this.isProne) {
        // Primer salto normal
        this.velocityY = 7.9;
        this.isGrounded = false;
        this.isSlamming = false;
        this.coyoteTimer = 0;
        jumpEdge = true;
      } else if (jumpTrigger && !this.isGrounded && this.airJumpsLeft > 0 && !this.isProne) {
        // 🚀 DOBLE SALTO AÉREO DRAMÁTICO (llega hasta balcones y techos con voltereta!)
        this.velocityY = 9.4;
        this.airJumpsLeft -= 1;
        this.isSlamming = false;
        doubleJumpEdge = true;
        this.lastDoubleJumpEvent = true;
        if (hasMove) {
          this.velX = this.vMoveDir.x * Math.max(7.2, Math.hypot(this.velX, this.velZ));
          this.velZ = this.vMoveDir.z * Math.max(7.2, Math.hypot(this.velX, this.velZ));
        }
      }

      // 💥 GOLPE AÉREO (GROUND SLAM): presionar Agacharse en el aire desde altura!
      if (!this.isGrounded && !this.isSlamming && crouchTrigger && this.position.y - groundY > 1.35) {
        this.isSlamming = true;
        this.dashTimer = 0;
        this.isDashing = false;
        this.velocityY = -24.0;
      }

      this.velocityY -= (this.isSlamming ? 34 : 22) * dt;
      impactVelY = this.velocityY;
      this.position.y += this.velocityY * dt;

      if (this.position.y <= groundY) {
        if (this.isSlamming) {
          this.lastSlamImpact = true;
          this.isSlamming = false;
        }
        this.position.y = groundY;
        this.velocityY = 0;
        this.isGrounded = true;
        this.airJumpsLeft = 1;
      } else if (this.isGrounded && this.position.y - groundY < 0.65 && this.velocityY <= 0) {
        // Pegado suave al bajar escaleras
        this.position.y = groundY;
        this.velocityY = 0;
      } else {
        this.isGrounded = false; // salió del borde
      }

      if (input.fireHeld || this.isAiming) {
        const aimAngle = Math.atan2(this.vForward.x, this.vForward.z);
        this.rig.root.rotation.y = this.lerpAngle(this.rig.root.rotation.y, aimAngle, dt * 18);
      } else if (hasMove) {
        const moveAngle = Math.atan2(this.vMoveDir.x, this.vMoveDir.z);
        this.rig.root.rotation.y = this.lerpAngle(this.rig.root.rotation.y, moveAngle, dt * 12);
      }
    }

    const horizSpeed = Math.hypot(this.velX, this.velZ);
    this.isMoving = horizSpeed > 0.2;

    this.rig.root.position.copy(this.position);
    this.rig.animate({
      dt,
      speed: horizSpeed,
      grounded: this.isGrounded,
      crouching: this.isCrouching,
      prone: this.isProne,
      freefall: this.isFreefalling,
      parachuting: this.isParachuting,
      aiming: this.isAiming,
      shooting: input.fireHeld,
      leanStrafe: input.moveX,
      leanForward: input.moveZ,
      velY: impactVelY,
      jumpEdge,
      yawDelta,
      leanPeek: this.leanAmount,
      dashing: this.isDashing,
      slamming: this.isSlamming,
      doubleJumpEdge,
    });

    const targetFov = this.isAiming
      ? adsFov
      : this.isDashing
      ? 80
      : this.isSliding
      ? 74
      : this.isSprinting
      ? 72
      : this.isFreefalling
      ? 75
      : 65;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 11, dt);
    if (Math.abs(camera.fov - this.currentFov) > 0.05) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }

    const effectiveYaw = this.yaw - this.extRecoilYaw;
    const effectivePitch = THREE.MathUtils.clamp(this.pitch - (this.recoilPitch + this.extRecoilPitch), -0.45, 1.1);
    this.vCamForward.set(-Math.sin(effectiveYaw), 0, -Math.cos(effectiveYaw));
    this.vCamRight.set(Math.cos(effectiveYaw), 0, -Math.sin(effectiveYaw));

    const camDist = this.isFreefalling || this.isParachuting ? 7.0 : this.isAiming ? 2.35 : input.fireHeld ? 4.3 : 5.2;
    const baseHead = this.rig.cameraHeadOffset ?? 1.72;
    const camHeight =
      this.isFreefalling || this.isParachuting
        ? 2.8
        : this.isProne
        ? 0.85
        : this.isCrouching
        ? 1.42
        : baseHead;
    const shoulderRight =
      (this.isFreefalling || this.isParachuting ? 0 : this.isAiming ? 0.6 : 0.72) + this.leanAmount * 0.56;
    const feelCamY = this.isAirDropping() ? 0 : this.movementFeel.out.cameraY;

    this.vFocus.set(
      this.position.x + this.vCamRight.x * shoulderRight,
      this.position.y + camHeight + feelCamY - Math.abs(this.leanAmount) * 0.08,
      this.position.z + this.vCamRight.z * shoulderRight,
    );

    const safeDist = this.resolveCameraDistance(this.vFocus, effectivePitch, camDist, colliders, this.vCamForward);

    this.vDesiredCam.set(
      this.vFocus.x - this.vCamForward.x * safeDist * Math.cos(effectivePitch),
      Math.max(0.55, this.vFocus.y + Math.sin(effectivePitch) * safeDist),
      this.vFocus.z - this.vCamForward.z * safeDist * Math.cos(effectivePitch),
    );

    camera.position.lerp(this.vDesiredCam, Math.min(1, dt * 18));
    this.vLookPoint.copy(this.vFocus).addScaledVector(this.vCamForward, 18);
    this.vLookPoint.y -= Math.sin(effectivePitch) * 9;
    camera.lookAt(this.vLookPoint);
    const totalRoll = (this.isAirDropping() ? 0 : this.movementFeel.out.cameraRoll) - this.leanAmount * 0.11;
    if (Math.abs(totalRoll) > 1e-4) {
      camera.rotateZ(totalRoll);
    }
  }

  private getGroundHeightAt(x: number, z: number, currentY: number, surfaces: WalkableSurface[]): number {
    return groundAt(x, z, currentY, surfaces);
  }

  private resolveCameraDistance(
    focus: THREE.Vector3,
    pitch: number,
    maxDist: number,
    colliders: BoxCollider[],
    forward: THREE.Vector3 = this.vForward,
  ): number {
    const steps = 6;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    for (let s = 1; s <= steps; s++) {
      const d = (maxDist * s) / steps;
      const cx = focus.x - forward.x * d * cosP;
      const cy = focus.y + sinP * d;
      const cz = focus.z - forward.z * d * cosP;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (
          cx > c.minX - 0.3 &&
          cx < c.maxX + 0.3 &&
          cz > c.minZ - 0.3 &&
          cz < c.maxZ + 0.3 &&
          cy > c.minY &&
          cy < c.maxY + 0.25
        ) {
          return Math.max(0.9, ((s - 1) / steps) * maxDist);
        }
      }
    }
    return maxDist;
  }

  private updateDroneCamera(dt: number, input: InputState, camera: THREE.PerspectiveCamera): void {
    this.vForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.vRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const speed = 18;

    this.dronePosition.addScaledVector(this.vForward, input.moveZ * speed * dt);
    this.dronePosition.addScaledVector(this.vRight, input.moveX * speed * dt);
    this.dronePosition.x = THREE.MathUtils.clamp(this.dronePosition.x, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);
    this.dronePosition.z = THREE.MathUtils.clamp(this.dronePosition.z, -MAP_HALF_SIZE + 5, MAP_HALF_SIZE - 5);
    this.dronePosition.y = 18;

    camera.position.lerp(this.dronePosition, Math.min(1, dt * 9));
    this.vDroneLook.set(
      this.dronePosition.x + this.vForward.x * 16,
      0,
      this.dronePosition.z + this.vForward.z * 16,
    );
    camera.lookAt(this.vDroneLook);
  }

  private collidesAt(x: number, z: number, y: number, colliders: BoxCollider[]): boolean {
    const r = this.radius;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      // Si el jugador está caminando sobre el techo/terraza (y >= c.maxY - 0.15), NO colisiona con ese edificio!
      if (y >= c.maxY - 0.15) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * Math.min(1, t);
  }
}

import * as THREE from 'three';
import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface, Zipline } from '../types/game';
import { AvatarRig } from './AvatarBuilder';
import { blockedBy, cameraReach, groundAt, launchAt, unstick } from './groundSafety';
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
  /** Tecla 1, 2 o 3: el espacio pedido; -1 si ninguno */
  slotPick: -1 | 0 | 1 | 2;
  droneTogglePressed: boolean;
  throwHeld?: boolean;
  throwRelease?: boolean;
  cycleThrowablePressed?: boolean;
  /** Paso de la rueda del mouse: +1 acerca la mira, -1 la aleja */
  zoomStep?: number;
  leanDir?: number; // -1 izquierda (Q / ↖), 0 centro, +1 derecha (E / ↗)
  dashPressed?: boolean;
  jumpEdge?: boolean;
}

/** Inclinación de la cámara con la que la mira queda a la altura del pecho de un rival */
const LEVEL_PITCH = 0.05;
export const zipYaw = ({ a, b }: Zipline): number => Math.atan2(b[0] - a[0], b[2] - a[2]);
/** `pitch` es el ángulo real de la mirada: positivo mira abajo. Alcanza terrazas y balcones cercanos. */
const PITCH_UP = -0.87;
const PITCH_DOWN = 0.9;
/** Saltos extra en el aire: con el del suelo suman tres */
const AIR_JUMPS = 2;
/** Segundos por salto en que apuntar o disparar en el aire frena la caída */
const AIR_AIM = 0.9;

export class PlayerController {
  public position = new THREE.Vector3(0, 56, 0);
  /** Segundos que un Hachero lo frena tras alcanzarlo */
  public grabbed = 0;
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
  private airJumpsLeft = AIR_JUMPS;
  private airAim = AIR_AIM;
  /** Cables del mapa y el que se está usando ahora */
  public ziplines: Zipline[] = [];
  private zip: Zipline | null = null;
  private zipT = 0;
  private zipSpeed = 0;
  private zipWait = 0;
  public lastZipEvent = false;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = -1;
  private prevJumpHeld = false;
  private prevCrouchHeld = false;
  private recoilPitch = 0;
  private extRecoilPitch = 0;
  private extRecoilYaw = 0;
  /** Mira telescópica: la cámara pasa al ojo del jugador */
  private scoped = false;
  /** Metros hasta lo que hay en el centro de la pantalla; lo mide el motor */
  public aimDistance = 80;
  private scopeYaw = 0;
  private scopePitch = 0;
  private swayTime = 0;
  private shake = 0;
  private levelTimer = 0;
  private turnedInPlane = false;
  private currentFov = 65;
  /** Puesto de copiloto: el vehículo lleva al jugador y él solo apunta */
  public seat: { pos: THREE.Vector3; rot: number } | null = null;
  private seatIdle = 0;
  private readonly movementFeel = new MovementFeel();
  private dronePosition = new THREE.Vector3();
  private readonly radius = 0.42;

  // Vectores pre-alocados (cero GC por frame)
  private readonly vForward = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vCamForward = new THREE.Vector3();
  private readonly vCamRight = new THREE.Vector3();
  /** Con el cuchillo en la mano se corre más */
  public lightness = 1;
  private readonly vMoveDir = new THREE.Vector3();
  private readonly vFocus = new THREE.Vector3();
  private readonly vDesiredCam = new THREE.Vector3();
  private camReach = 5.2;
  private camLift = 0;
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
    this.airJumpsLeft = AIR_JUMPS;
    this.zip = null;
    this.seat = null;
    this.droneMode = false;
    this.recoilPitch = 0;
    this.extRecoilPitch = 0;
    this.extRecoilYaw = 0;
    this.movementFeel.reset();
    this.scoped = false;
    this.shake = 0;
    this.rig.bodyGroup.visible = true;
    this.rig.root.visible = false;
  }

  public jumpFromPlane(planePos: THREE.Vector3): void {
    if (!this.isInPlane) return;
    this.isInPlane = false;
    this.isFreefalling = true;
    this.isParachuting = false;
    this.position.set(planePos.x, planePos.y - 3, planePos.z);
    this.velocityY = -13;
    this.pitch = Math.min(0.5, this.pitch * 0.5); // la cámara del avión usa otra escala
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

  /** Temblor de cámara por explosiones cercanas (0 a 1) */
  public addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** Cuánto cuesta darle a este jugador por cómo se mueve: 0 quieto, cerca de 1 en pleno impulso */
  public getEvasion(): number {
    if (this.isDashing) return 0.85;
    if (this.isSliding || !this.isGrounded) return 0.6;
    if (this.isSprinting) return 0.45;
    return this.isMoving ? 0.25 : 0;
  }

  /** Altura del pecho según la postura */
  public getBodyHeight(): number {
    return this.isProne ? 0.35 : this.isCrouching ? 0.85 : 1.2;
  }

  /** Altura del arma: desde ahí sale la bala, y a esa misma altura te buscan los rivales */
  public getGunHeight(): number {
    return this.scoped ? this.eyeHeight() - 0.22 : this.isProne ? 0.55 : this.isCrouching ? 1.05 : 1.38;
  }

  private eyeHeight(): number {
    return this.isProne ? 0.85 : this.isCrouching ? 1.42 : this.rig.cameraHeadOffset ?? 1.72;
  }

  /** Deja la mira telescópica sin esperar al siguiente cuadro a pie (vehículo o dron) */
  public leaveScope(camera: THREE.PerspectiveCamera): void {
    this.isAiming = false;
    if (!this.scoped) return;
    this.scoped = false;
    this.rig.bodyGroup.visible = true;
    this.yaw -= this.scopeYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch - this.scopePitch, PITCH_UP, PITCH_DOWN);
    camera.fov = this.currentFov = 65;
    camera.updateProjectionMatrix();
  }

  public nudgeAim(yawDelta: number, pitchDelta: number): void {
    this.yaw += yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitchDelta, PITCH_UP, PITCH_DOWN);
  }

  public toggleDrone(): boolean {
    if (this.isAirDropping() || (!this.droneMode && !this.isGrounded)) return false;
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
    scoped = false,
  ): void {
    // Con la mira telescópica la sensibilidad baja igual que el aumento: el pulgar mueve lo mismo en pantalla
    const sensMult = scoped ? (Math.tan((adsFov * Math.PI) / 360) / 0.637) * 1.15 : input.aimHeld ? 0.56 : 1.0;
    const yawDelta = -input.lookDeltaX * 0.0046 * sensMult;
    this.yaw += yawDelta;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.lookDeltaY * 0.0034 * sensMult, PITCH_UP, PITCH_DOWN);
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
    // Poco empuje camina despacio y sube parejo; desde el 80 % va a velocidad completa
    const throttle = Math.min(1, 0.1 + (0.9 * (stick - 0.12)) / 0.68);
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
    this.lastZipEvent = false;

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
    } else if (this.seat) {
      // La cámara viaja con el asiento: apuntar en movimiento no se atrasa
      this.vDesiredCam.subVectors(this.seat.pos, this.position);
      if (this.vDesiredCam.lengthSq() < 9) camera.position.add(this.vDesiredCam);
      this.position.copy(this.seat.pos);
      this.velX = this.velZ = this.velocityY = 0;
      this.isGrounded = true;
      // Sin tocar la mira un momento, la vista vuelve sola al frente del vehículo
      const busy = input.fireHeld || this.isAiming || input.lookDeltaX !== 0 || input.lookDeltaY !== 0;
      this.seatIdle = busy ? 0 : this.seatIdle + dt;
      if (this.seatIdle > 1.6) this.yaw = this.lerpAngle(this.yaw, this.seat.rot + Math.PI, dt * 2);
      const face = input.fireHeld || this.isAiming ? Math.atan2(this.vForward.x, this.vForward.z) : this.seat.rot;
      this.rig.root.rotation.y = this.lerpAngle(this.rig.root.rotation.y, face, dt * 18);
    } else if (this.zip) {
      this.updateZip(dt, jumpTrigger, hasMove, input);
      doubleJumpEdge = this.lastDoubleJumpEvent;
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
      this.grabbed = Math.max(0, this.grabbed - dt);
      const maxSpeed = baseSpeed * this.movementFeel.out.speedMultiplier * this.lightness * (this.grabbed > 0 ? 0.5 : 1);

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
        this.climbLedge(colliders, surfaces, hasMove);
        this.velX = 0;
        this.dashTimer = 0;
        this.isDashing = false;
      }
      if (!this.collidesAt(this.position.x, nextZ, this.position.y, colliders)) {
        this.position.z = nextZ;
      } else {
        this.climbLedge(colliders, surfaces, hasMove);
        this.velZ = 0;
        this.dashTimer = 0;
        this.isDashing = false;
      }

      // Altura del suelo / escalera metálica / puente / terraza de Guayaquil
      const groundY = this.getGroundHeightAt(this.position.x, this.position.z, this.position.y, surfaces);

      if (this.isGrounded) {
        this.coyoteTimer = 0.1;
        this.airJumpsLeft = AIR_JUMPS;
        this.airAim = AIR_AIM;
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
        this.velocityY = this.airJumpsLeft === AIR_JUMPS ? 9.4 : 8.6;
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

      // Apuntar o disparar cayendo da un instante de más para acertar en pleno salto
      const floating = !this.isGrounded && !this.isSlamming && this.velocityY < 1 && this.airAim > 0 && (this.isAiming || input.fireHeld);
      if (floating) this.airAim -= dt;
      this.velocityY -= (this.isSlamming ? 34 : floating ? 8 : 22) * dt;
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
        this.airJumpsLeft = AIR_JUMPS;
        const launch = launchAt(this.position.x, this.position.z, groundY, surfaces);
        if (launch) {
          this.velocityY = launch;
          this.isGrounded = false;
          this.coyoteTimer = 0;
          this.airAim = AIR_AIM;
          doubleJumpEdge = this.lastDoubleJumpEvent = true;
        }
      } else if (this.isGrounded && this.position.y - groundY < 0.65 && this.velocityY <= 0) {
        // Pegado suave al bajar escaleras
        this.position.y = groundY;
        this.velocityY = 0;
      } else {
        this.isGrounded = false; // salió del borde
      }
      this.catchZip(dt, hasMove);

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
      crouching: this.isCrouching || this.seat !== null,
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
      pitch: this.pitch,
      cable: this.zip ? zipYaw(this.zip) - this.rig.root.rotation.y : undefined,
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
    if (scoped !== this.scoped) {
      this.scoped = scoped;
      this.rig.bodyGroup.visible = !scoped;
      this.currentFov = scoped ? adsFov * 1.35 : 50;
      if (scoped) {
        // El ojo está más bajo y adelante que la cámara: se corrige para seguir viendo el mismo punto
        camera.getWorldDirection(this.vLookPoint).multiplyScalar(this.aimDistance).add(camera.position);
        const eye = this.position.y + this.eyeHeight();
        const dx = this.vLookPoint.x - this.position.x;
        const dz = this.vLookPoint.z - this.position.z;
        const slope = (this.vLookPoint.y - eye) / Math.max(1, Math.hypot(dx, dz));
        const turn = Math.atan2(-dx, -dz) - this.yaw;
        this.scopeYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -0.3, 0.3);
        this.scopePitch = THREE.MathUtils.clamp(-Math.atan(slope) - this.pitch, -0.5, 0.5);
        this.yaw += this.scopeYaw;
        this.pitch += this.scopePitch;
      } else {
        this.yaw -= this.scopeYaw;
        this.pitch -= this.scopePitch;
      }
    }
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, scoped ? 20 : 11, dt);
    if (Math.abs(camera.fov - this.currentFov) > 0.05) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }

    // Pulso del francotirador: agachado o en el suelo casi no tiembla; caminando, mucho
    this.swayTime += dt;
    const sway = scoped ? 0.0034 * (this.isProne ? 0.15 : this.isCrouching ? 0.4 : 1) * (this.isMoving ? 2.6 : 1) : 0;
    const effectiveYaw = this.yaw - this.extRecoilYaw + Math.sin(this.swayTime * 0.9) * sway;
    const effectivePitch = THREE.MathUtils.clamp(
      this.pitch - (this.recoilPitch + this.extRecoilPitch) * 0.5 + Math.sin(this.swayTime * 1.7) * sway * 0.5,
      PITCH_UP - 0.1, // margen para que el retroceso se note también mirando arriba
      PITCH_DOWN,
    );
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
        : baseHead + (scoped ? 0 : 0.12);
    let shoulderRight =
      (this.isFreefalling || this.isParachuting ? 0 : scoped ? 0.12 : this.isAiming ? 0.6 : 0.72) + this.leanAmount * 0.56;
    // Asomarse con la mira no debe meter la cámara dentro de una pared
    if (
      scoped &&
      blockedBy(
        this.position.x + this.vCamRight.x * shoulderRight,
        this.position.z + this.vCamRight.z * shoulderRight,
        this.position.y + 1.2,
        0.08,
        colliders,
      )
    ) {
      shoulderRight = 0;
    }
    // El hombro tampoco entra en la pared: en un pasaje angosto la cámara se centra sola
    if (!scoped && shoulderRight !== 0) {
      this.vFocus.set(this.position.x, this.position.y + camHeight, this.position.z);
      const s = Math.sign(shoulderRight);
      shoulderRight = s * cameraReach(this.vFocus, this.vCamRight.x * s, 0, this.vCamRight.z * s, Math.abs(shoulderRight), colliders);
    }
    const feelCamY = this.isAirDropping() ? 0 : this.movementFeel.out.cameraY;

    this.vFocus.set(
      this.position.x + this.vCamRight.x * shoulderRight,
      // Colgado del cable el cuerpo va más alto, y la mirada con él
      this.position.y + camHeight + (this.zip ? this.rig.bodyGroup.position.y : 0) + feelCamY - Math.abs(this.leanAmount) * 0.08,
      this.position.z + this.vCamRight.z * shoulderRight,
    );

    // La cámara queda sobre la línea de mira: la cruz pasa junto al hombro y sirve igual a 1 que a 50 metros
    const orbit = effectivePitch;
    const back = Math.cos(orbit);
    let safeDist = 0;
    let lift = 0;
    if (!scoped) {
      safeDist = Math.max(0.35, cameraReach(this.vFocus, -this.vCamForward.x * back, Math.sin(orbit), -this.vCamForward.z * back, camDist, colliders));
      // Se acerca de golpe para no atravesar la pared y se aleja con calma para no dar tirones
      this.camReach = safeDist < this.camReach ? safeDist : THREE.MathUtils.damp(this.camReach, safeDist, 7, dt);
      safeDist = this.camReach;
      // Muy cerca o sin sitio para el hombro, sube: el casco queda por debajo de la cruz en vez de taparla
      const close = Math.max(THREE.MathUtils.clamp(1 - safeDist / 2.4, 0, 1) * 0.62, Math.max(0, 0.62 - Math.abs(shoulderRight)) * 0.7);
      this.camLift = THREE.MathUtils.damp(this.camLift, this.isAirDropping() ? 0 : close, 12, dt);
      if (this.camLift > 0.01) lift = cameraReach(this.vFocus, 0, 1, 0, this.camLift, colliders);
    }
    this.rig.bodyGroup.visible = !scoped && safeDist > 0.8;

    this.vDesiredCam.set(
      this.vFocus.x - this.vCamForward.x * safeDist * Math.cos(orbit),
      Math.max(scoped ? 0.3 : 0.55, this.vFocus.y + Math.sin(orbit) * safeDist + lift),
      this.vFocus.z - this.vCamForward.z * safeDist * Math.cos(orbit),
    );

    if (scoped) camera.position.copy(this.vDesiredCam);
    else {
      camera.position.lerp(this.vDesiredCam, Math.min(1, dt * 18));
      if (safeDist < camDist - 0.05 && camera.position.distanceTo(this.vDesiredCam) > 0.25) camera.position.copy(this.vDesiredCam);
    }
    this.vLookPoint.copy(camera.position).addScaledVector(this.vCamForward, 18);
    this.vLookPoint.y -= Math.tan(effectivePitch) * 18;
    camera.lookAt(this.vLookPoint);
    const totalRoll = (this.isAirDropping() ? 0 : this.movementFeel.out.cameraRoll) - this.leanAmount * 0.11;
    if (Math.abs(totalRoll) > 1e-4) {
      camera.rotateZ(totalRoll);
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
      const k = this.shake * this.shake * 0.05 * (scoped ? 0.3 : 1);
      camera.rotateX(Math.sin(this.swayTime * 61) * k);
      camera.rotateY(Math.sin(this.swayTime * 47 + 1) * k);
      camera.rotateZ(Math.sin(this.swayTime * 53 + 2) * k * 0.7);
    }
  }

  /** Trepa solo el borde de un techo que quedó a la altura del pecho */
  private climbLedge(colliders: BoxCollider[], surfaces: WalkableSurface[], hasMove: boolean): void {
    if (this.isGrounded || !hasMove || this.isSlamming || this.velocityY > 5) return;
    const x = this.position.x + this.vMoveDir.x * 0.95;
    const z = this.position.z + this.vMoveDir.z * 0.95;
    const top = groundAt(x, z, this.position.y, surfaces);
    if (top < this.position.y + 0.1 || blockedBy(x, z, top, 0.3, colliders)) return;
    this.velocityY = Math.max(this.velocityY, Math.sqrt(44 * (top - this.position.y + 0.3)));
  }

  /** Se agarra solo al caminar hacia el cable desde su plataforma */
  private catchZip(dt: number, hasMove: boolean): void {
    if (this.zipWait > 0) this.zipWait -= dt;
    if (!hasMove || this.zipWait > 0 || this.isProne) return;
    for (const line of this.ziplines) {
      const [x, y, z] = line.a;
      if (Math.abs(y - this.position.y) > 1.6 || Math.hypot(x - this.position.x, z - this.position.z) > 1.2) continue;
      const dx = line.b[0] - x;
      const dz = line.b[2] - z;
      if (this.vMoveDir.x * dx + this.vMoveDir.z * dz > 0.5 * Math.hypot(dx, dz)) this.rideZip(line);
    }
  }

  public rideZip(line: Zipline): void {
    this.zip = line;
    this.zipT = 0;
    this.zipSpeed = 5;
    this.isGrounded = false;
    this.isSlamming = this.isDashing = false;
    this.dashTimer = 0;
    this.lastZipEvent = true;
  }

  public get onZip(): boolean {
    return this.zip !== null;
  }

  private updateZip(dt: number, jump: boolean, hasMove: boolean, input: InputState): void {
    const { a, b } = this.zip!;
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const dx = (b[0] - a[0]) / len;
    const dz = (b[2] - a[2]) / len;
    this.zipSpeed = Math.min(15, this.zipSpeed + 11 * dt);
    this.zipT = Math.min(1, this.zipT + (this.zipSpeed * dt) / len);
    const t = this.zipT;
    this.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    this.velX = dx * this.zipSpeed;
    this.velZ = dz * this.zipSpeed;
    this.velocityY = 0;
    this.airAim = AIR_AIM;
    const aiming = input.fireHeld || this.isAiming;
    const face = aiming ? Math.atan2(this.vForward.x, this.vForward.z) : Math.atan2(dx, dz);
    this.rig.root.rotation.y = this.lerpAngle(this.rig.root.rotation.y, face, dt * 14);
    if (!jump && t < 1) return;
    this.zip = null;
    this.zipWait = 1;
    this.airJumpsLeft = AIR_JUMPS;
    if (!jump) return;
    this.velocityY = 8.4;
    this.lastDoubleJumpEvent = true;
    if (hasMove) {
      this.velX = this.vMoveDir.x * 9;
      this.velZ = this.vMoveDir.z * 9;
    }
  }

  private getGroundHeightAt(x: number, z: number, currentY: number, surfaces: WalkableSurface[]): number {
    return groundAt(x, z, currentY, surfaces);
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
      if (y >= c.maxY - 0.15 || y + 1.7 < c.minY) continue;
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

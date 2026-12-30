export interface MovementFeelInput {
  speed: number;
  grounded: boolean;
  sprinting: boolean;
  crouchPressed: boolean;
  strafe: number;
  velocityY: number;
}

const SLIDE_DURATION = 0.55;
const SLIDE_BOOST = 1.35;
const SLIDE_COOLDOWN = 1.2;
const LAND_SINK_MAX = 0.18;
const ROLL_MAX_RAD = (1.5 * Math.PI) / 180;

/**
 * Sensación física del movimiento estilo Free Fire / shooter móvil:
 * - Deslizamiento (Slide) al agacharse corriendo: 1.35× decayendo en 0.55 s (1.2 s recarga).
 * - Hundimiento suave de cámara al aterrizar según velocidad vertical (máx. 0.18 m).
 * - Inclinación lateral sutil en strafe (máx. 1.5° en radianes, sin marear).
 */
export class MovementFeel {
  public readonly out = {
    speedMultiplier: 1,
    cameraY: 0,
    cameraRoll: 0,
    sliding: false,
  };

  private slideTime = 0;
  private slideCooldown = 0;
  private landSink = 0;
  private wasGrounded = true;
  private prevVelY = 0;
  private prevCrouch = false;
  private rollCurrent = 0;

  public update(dt: number, s: MovementFeelInput): void {
    // 1. Slide táctico al presionar agacharse mientras corre
    if (this.slideCooldown > 0) {
      this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    }

    const crouchEdge = s.crouchPressed && !this.prevCrouch;
    this.prevCrouch = s.crouchPressed;

    if (crouchEdge && s.sprinting && s.grounded && this.slideTime === 0 && this.slideCooldown === 0) {
      this.slideTime = SLIDE_DURATION;
      this.slideCooldown = SLIDE_COOLDOWN;
    }

    if (this.slideTime > 0) {
      if (!s.grounded) {
        // Saltar cancela el deslizamiento inmediatamente
        this.slideTime = 0;
      } else {
        this.slideTime = Math.max(0, this.slideTime - dt);
      }
    }

    if (this.slideTime > 0) {
      const t = this.slideTime / SLIDE_DURATION;
      this.out.speedMultiplier = 1 + (SLIDE_BOOST - 1) * t;
      this.out.sliding = true;
    } else {
      this.out.speedMultiplier = 1;
      this.out.sliding = false;
    }

    // 2. Hundimiento de cámara al aterrizar
    if (!this.wasGrounded && s.grounded) {
      const fallSpeed = Math.max(0, -this.prevVelY);
      if (fallSpeed > 2.2) {
        this.landSink = Math.min(LAND_SINK_MAX, fallSpeed * 0.014);
      }
    }
    this.wasGrounded = s.grounded;
    this.prevVelY = s.velocityY;

    if (this.landSink > 1e-4) {
      this.landSink *= Math.exp(-dt * 11);
    } else {
      this.landSink = 0;
    }
    this.out.cameraY = -this.landSink;

    // 3. Inclinación lateral sutil (máx. 1.5°, suavizada exponencialmente)
    const speedRatio = Math.min(1, s.speed / 9.0);
    const targetRoll = -s.strafe * ROLL_MAX_RAD * speedRatio;
    const smooth = 1 - Math.exp(-dt * 9);
    this.rollCurrent += (targetRoll - this.rollCurrent) * smooth;
    this.out.cameraRoll = this.rollCurrent;
  }

  public reset(): void {
    this.slideTime = 0;
    this.slideCooldown = 0;
    this.landSink = 0;
    this.wasGrounded = true;
    this.prevVelY = 0;
    this.prevCrouch = false;
    this.rollCurrent = 0;
    this.out.speedMultiplier = 1;
    this.out.cameraY = 0;
    this.out.cameraRoll = 0;
    this.out.sliding = false;
  }
}

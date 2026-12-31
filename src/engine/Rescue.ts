import type { Vector3 } from 'three';

/** Segundos junto al herido para levantarlo */
export const RESCUE_TIME = 4;
export const RESCUED_HP = 40;
const FIRST_WAIT = 20;
const REACH = 2.4;

export const closeEnough = (a: Vector3, b: Vector3): boolean => Math.hypot(a.x - b.x, a.z - b.z) < REACH && Math.abs(a.y - b.y) < 2;

/** Sin vida no sales enseguida: caes herido y un compañero te levanta con solo quedarse a tu lado */
export class Rescue {
  public down = false;
  /** Segundos que quedan para que alguien llegue; se detienen mientras te levantan */
  public left = 0;
  public total = FIRST_WAIT;
  public progress = 0;
  private falls = 0;
  private helpId = '';
  public helped = 0;

  public reset(): void {
    this.down = false;
    this.falls = this.helped = 0;
    this.helpId = '';
  }

  /** Cada caída da menos tiempo: no se puede vivir de rescates */
  public fall(): void {
    this.total = this.left = Math.max(8, FIRST_WAIT - 4 * this.falls++);
    this.progress = 0;
    this.down = true;
  }

  public update(dt: number, helped: boolean): 'up' | 'out' | null {
    if (helped) this.progress += dt;
    else {
      this.progress = Math.max(0, this.progress - dt * 2);
      this.left -= dt;
    }
    if (this.progress < RESCUE_TIME && this.left > 0) return null;
    this.down = false;
    return this.progress >= RESCUE_TIME ? 'up' : 'out';
  }

  /** Lado de quien levanta. Devuelve a quién dejó de atender (quizá lo terminó de levantar otro); el herido lleva su propia cuenta con lo que ve */
  public help(dt: number, id: string): string {
    const done = this.helpId !== id && this.helped > 1 ? this.helpId : '';
    this.helped = id && id === this.helpId ? this.helped + dt : 0;
    this.helpId = id;
    return done;
  }
}

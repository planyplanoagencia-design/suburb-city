import './practice.css';
import type { InputState } from '../engine/PlayerController';

interface Step {
  touch: string;
  pc: string;
  /** Mando que parpadea en el celular */
  spot: string;
  /** Cuánto suma este cuadro; el paso termina al llegar a 1 */
  gain: (i: InputState, dt: number) => number;
}

const STEPS: readonly Step[] = [
  { touch: 'Arrastra el círculo para caminar. Empújalo hasta arriba para correr', pc: 'Camina con W A S D. Corre con Shift', spot: '#touch-joystick-base', gain: (i, dt) => (Math.hypot(i.moveX, i.moveZ) > 0.3 ? dt / 1.2 : 0) },
  { touch: 'Desliza el dedo por la derecha para mirar', pc: 'Mira con el ratón', spot: '', gain: (i) => Math.abs(i.lookDeltaX) / 260 },
  { touch: 'Mantén este botón para disparar', pc: 'Dispara con el clic izquierdo', spot: '#tbtn-fire', gain: (i, dt) => (i.fireHeld ? dt / 0.5 : 0) },
  { touch: 'Salta. En el aire puedes saltar dos veces más', pc: 'Salta con Espacio. En el aire puedes saltar dos veces más', spot: '#tbtn-jump', gain: (i) => (i.jumpEdge ? 0.5 : 0) },
  { touch: 'Toca la mira para apuntar mejor', pc: 'Apunta con el clic derecho', spot: '#tbtn-aim', gain: (i, dt) => (i.aimHeld ? dt / 0.4 : 0) },
];
const LAST = 'Listo. Busca los cristales naranjas y cuida que no te saquen';
const MAX_SECONDS = 60;

/** Primera partida: un paso a la vez, sobre el mando de verdad. Mientras dura, nadie puede hacerte daño. */
export class Practice {
  private readonly el = document.createElement('div');
  private readonly text = document.createElement('p');
  private step = -1;
  private done = 0;
  private time = 0;
  private outro = 0;
  private spot: Element | null = null;
  private closed = false;

  constructor(private readonly isTouch: () => boolean, private readonly onClose: () => void) {
    this.el.className = 'practice';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Saltar práctica';
    for (const ev of ['touchstart', 'mousedown', 'click']) {
      skip.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      });
    }
    this.el.append(this.text, skip);
    document.body.appendChild(this.el);
    this.next();
  }

  public update(input: InputState, dt: number): void {
    if (this.closed) return;
    this.time += dt;
    if (this.time > MAX_SECONDS) return this.close();
    if (this.outro > 0) {
      this.outro -= dt;
      if (this.outro <= 0) this.close();
      return;
    }
    this.done += STEPS[this.step].gain(input, dt);
    this.el.style.setProperty('--p', String(Math.min(1, this.done)));
    if (this.done >= 1) this.next();
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.spot?.classList.remove('practice-spot');
    this.el.remove();
    this.onClose();
  }

  private next(): void {
    this.spot?.classList.remove('practice-spot');
    this.spot = null;
    this.step += 1;
    this.done = 0;
    this.el.style.setProperty('--p', '0');
    const s = STEPS[this.step];
    if (!s) {
      this.text.textContent = LAST;
      this.outro = 3;
      return;
    }
    const touch = this.isTouch();
    this.text.textContent = `${this.step + 1} de ${STEPS.length}. ${touch ? s.touch : s.pc}`;
    if (touch && s.spot) {
      this.spot = document.querySelector(s.spot);
      this.spot?.classList.add('practice-spot');
    }
  }
}

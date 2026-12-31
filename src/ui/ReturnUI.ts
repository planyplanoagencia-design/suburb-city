/** Regresos por partida: a la tercera eliminación ya no se vuelve */
export const RETURNS = 2;
const WAIT = 3.5;
const LAYER =
  'position:fixed;inset:0;z-index:60;display:none;flex-direction:column;align-items:center;justify-content:center;gap:6px;' +
  'pointer-events:none;color:#fff;text-align:center;text-shadow:0 2px 8px #000;font-weight:800;' +
  'background:radial-gradient(circle,rgba(8,20,38,.35),rgba(8,20,38,.82))';

/** Cuenta regresiva entre que te sacan y vuelves por el cable */
export class ReturnUI {
  public left = RETURNS;
  private timer = 0;
  private readonly el = document.createElement('div');

  constructor() {
    this.el.style.cssText = LAYER;
    document.body.appendChild(this.el);
  }

  public get waiting(): boolean {
    return this.timer > 0;
  }

  /** Segundos desde que te sacaron */
  public get elapsed(): number {
    return WAIT - this.timer;
  }

  public reset(): void {
    this.left = RETURNS;
    this.timer = 0;
    this.el.style.cssText = LAYER;
  }

  /** Sin más regresos, pero tu bando sigue en pie: miras la partida */
  public watch(): void {
    this.el.style.cssText += ';display:flex;justify-content:flex-start;padding-top:62px;background:none';
    this.el.innerHTML = '<div style="font-size:clamp(17px,5vh,28px)">ESTÁS FUERA</div><div>Tu bando sigue. Míralos jugar.</div>';
    this.el.dataset.n = '';
  }

  public start(): void {
    this.left -= 1;
    this.timer = WAIT;
    this.el.style.display = 'flex';
  }

  /** Devuelve true en el instante de volver */
  public update(dt: number): boolean {
    if (this.timer <= 0) return false;
    this.timer -= dt;
    const n = Math.max(1, Math.ceil(this.timer));
    if (this.el.dataset.n !== String(n)) {
      this.el.dataset.n = String(n);
      const note = this.left > 0 ? `Te queda ${this.left} regreso más` : 'Es tu última vida: cuídala';
      this.el.innerHTML =
        `<div style="font-size:clamp(18px,4.5vh,30px)">¡TE SACARON!</div><div style="font-size:clamp(44px,17vh,96px);line-height:1;color:#f6c21c">${n}</div>` +
        `<div style="font-size:clamp(14px,3.6vh,22px)">Vuelves por el cable desde la zona A</div><div style="font-size:clamp(12px,3vh,17px);opacity:.85">${note}</div>`;
    }
    if (this.timer > 0) return false;
    this.el.style.display = 'none';
    return true;
  }
}

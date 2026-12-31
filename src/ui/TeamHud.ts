import './team.css';
import { Vector3, type PerspectiveCamera } from 'three';
import type { RemotePlayerState } from '../types/game';
import { RESCUE_TIME, type Rescue } from '../engine/Rescue';

/** Lista fija: por la red solo viaja la posición en la lista. El servidor acepta 4 */
const CALLS = ['📍 ¡Aquí!', '🆘 ¡Ayuda!', '🏃 ¡Vamos!', '⚠️ ¡Cuidado!'];
const CALL_TIME = 5000;
const CALL_EVERY = 1200;

/** Herido, rescate y avisos rápidos: todo lo que se ve del equipo sobre la partida */
export class TeamHud {
  private readonly root = document.createElement('div');
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly note: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly calls: HTMLElement;
  private readonly sent: HTMLElement;
  private readonly marks = new Map<string, HTMLElement>();
  private readonly seen = new Set<string>();
  private readonly heard = new Map<string, { text: string; until: number }>();
  private readonly v = new Vector3();
  /** Dónde quedaron los letreros, para que los de los aliados de la computadora no se encimen */
  public readonly placed: Array<{ x: number; y: number }> = [];
  private lastCall = 0;

  constructor(private readonly onCall: (k: number) => void, onGiveUp: () => void) {
    this.root.className = 'team-hud';
    this.root.innerHTML = `
      <div class="team-panel" hidden><b></b><div class="team-bar"><i></i></div><span></span><button type="button"></button></div>
      <div class="team-calls" hidden><button type="button" class="team-open" aria-label="Avisos rápidos">📣</button>
        <div class="team-list">${CALLS.map((c) => `<button type="button">${c}</button>`).join('')}</div></div>
      <div class="team-sent"></div>`;
    document.getElementById('hud-layer')!.appendChild(this.root);
    const $ = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.panel = $('.team-panel');
    this.title = $('b');
    this.note = $('span');
    this.bar = $('i');
    this.back = $('.team-panel button');
    this.calls = $('.team-calls');
    this.sent = $('.team-sent');
    this.back.addEventListener('click', onGiveUp);
    $('.team-open').addEventListener('click', () => this.calls.classList.toggle('open'));
    this.root.querySelectorAll('.team-list button').forEach((b, k) => b.addEventListener('click', () => this.call(k)));
    window.addEventListener('keydown', (e) => {
      const k = ['Digit4', 'Digit5', 'Digit6', 'Digit7'].indexOf(e.code);
      // Con el ratón capturado por el juego no se puede tocar el botón
      if (e.code === 'Enter' && !e.repeat && !this.panel.hidden && !this.back.hidden) {
        e.preventDefault();
        onGiveUp();
      }
      if (k >= 0 && !e.repeat && !(e.target instanceof HTMLInputElement)) this.call(k);
    });
  }

  private call(k: number): void {
    const now = performance.now();
    this.calls.classList.remove('open');
    if (this.calls.hidden || now - this.lastCall < CALL_EVERY) return;
    this.lastCall = now;
    this.sent.textContent = `Avisaste: ${CALLS[k]}`;
    this.onCall(k);
  }

  /** Aviso de un compañero: se ve sobre su personaje, aunque esté detrás de una casa */
  public called(id: string, k: number): boolean {
    if (!CALLS[k]) return false;
    this.heard.set(id, { text: CALLS[k], until: performance.now() + CALL_TIME });
    return true;
  }

  /** Letrero de un compañero: nombre, vida y su color, también detrás de las casas. Fuera de la vista queda en el borde, con flecha */
  public mark(id: string, mate: RemotePlayerState, pos: Vector3, camera: PerspectiveCamera): void {
    let el = this.marks.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'team-mark';
      el.append(document.createElement('span'), document.createElement('i'));
      this.root.appendChild(el);
      this.marks.set(id, el);
    }
    if (!this.seen.size) this.placed.length = 0;
    this.seen.add(id);
    const said = this.heard.get(id);
    if (said && performance.now() > said.until) this.heard.delete(id);
    this.v.set(pos.x, pos.y + 2.2, pos.z).project(camera);
    let { x, y } = this.v;
    const behind = this.v.z > 1;
    if (behind) {
      x = x > 0 ? -1 : 1;
      y = 0;
    }
    const side = behind || Math.abs(x) > 0.94 ? Math.sign(x) : 0;
    x = Math.max(-0.8, Math.min(0.8, x));
    y = Math.max(side ? 0.2 : -0.3, Math.min(0.55, y)); // en el borde, por encima de los botones
    const meters = Math.round(pos.distanceTo(camera.position));
    const text = `${side < 0 ? '◀ ' : ''}${mate.down ? '🆘 ' : said ? `${said.text} ` : ''}${mate.name}${meters > 14 ? ` ${meters} m` : ''}${side > 0 ? ' ▶' : ''}`;
    const [label, life] = el.children as unknown as [HTMLElement, HTMLElement];
    if (label.textContent !== text) label.textContent = text; // textContent: el nombre lo escribe otro jugador
    const color = mate.appearance.color;
    if (el.dataset.color !== color) el.style.setProperty('--own', (el.dataset.color = color));
    life.style.transform = `scaleX(${mate.down ? 0 : Math.max(0, mate.hp) / 100})`;
    // Junto a la mira se aclara para no estorbar al apuntar
    const urgent = mate.down || said;
    el.classList.toggle('faint', !urgent && Math.abs(x) < 0.16 && Math.abs(y) < 0.2);
    el.classList.toggle('urgent', Boolean(urgent));
    this.placed.push({ x, y: y + 0.05 });
    el.style.transform = `translate(${((x + 1) / 2) * innerWidth}px,${((1 - y) / 2) * innerHeight}px) translate(-50%,-100%)`;
  }

  public update(online: boolean, r: Rescue, helper: string, patient: string, returns: number): void {
    for (const [id, el] of this.marks) {
      if (this.seen.has(id)) continue;
      el.remove();
      this.marks.delete(id);
    }
    this.seen.clear();
    if (this.calls.hidden === online) this.calls.hidden = !online;
    if (this.sent.textContent && performance.now() - this.lastCall > 1500) this.sent.textContent = '';

    const on = r.down || patient !== '';
    if (this.panel.hidden === on) this.panel.hidden = !on;
    this.root.parentElement!.classList.toggle('is-down', r.down);
    if (!on) return;
    const saving = !r.down || helper !== '';
    const part = !r.down ? r.helped / RESCUE_TIME : saving ? r.progress / RESCUE_TIME : r.left / r.total;
    this.bar.style.transform = `scaleX(${Math.min(1, part).toFixed(3)})`;
    this.panel.classList.toggle('saving', saving);
    this.panel.classList.toggle('help', !r.down);
    const set = (el: HTMLElement, t: string) => el.textContent !== t && (el.textContent = t);
    set(this.title, !r.down ? `Levantando a ${patient}` : helper ? `${helper} te está levantando` : `ESTÁS HERIDO · ${Math.ceil(r.left)}`);
    set(this.note, saving ? (r.down ? 'No te alejes' : 'Quédate a su lado') : 'Arrástrate hacia tu equipo');
    set(this.back, returns > 0 ? `${document.body.classList.contains('touch') ? '' : '[Enter] '}Volver ya por el cable (${returns})` : '');
    this.back.hidden = saving || returns <= 0;
  }

  public clear(): void {
    this.heard.clear();
    for (const el of this.marks.values()) el.remove();
    this.marks.clear();
    this.panel.hidden = this.calls.hidden = true;
    this.calls.classList.remove('open');
    this.root.parentElement!.classList.remove('is-down');
  }
}

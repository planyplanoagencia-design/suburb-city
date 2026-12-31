import './combat.css';
import { ARMOR, THROWABLE_ORDER, THROWABLES } from '../config/constants';
import { icon } from './HudUI';
import type { PlayerInventory, PlayerVitals, ThrowableType, WeaponDef } from '../types/game';

/** Marcas de la retícula: cada una equivale a más caída o más distancia lateral */
const ticks = (): string => {
  let out = '';
  for (let i = 1; i <= 5; i++) {
    const d = i * 6;
    const h = i % 2 ? 1.1 : 1.9;
    for (const s of [-1, 1]) out += `<line class="tick" x1="${50 + s * d}" y1="${50 - h}" x2="${50 + s * d}" y2="${50 + h}"/>`;
    out += `<line class="tick" x1="${50 - h}" y1="${50 + d}" x2="${50 + h}" y2="${50 + d}"/>`;
  }
  return out;
};

const SCOPE_SVG = `<svg viewBox="0 0 100 100"><circle class="ring" cx="50" cy="50" r="48.9"/>
<path class="fine" d="M16 50H48.4M51.6 50H84M50 16V48.4M50 51.6V84"/>
<path class="post" d="M2 50H16M84 50H98M50 84V98"/>${ticks()}
<path class="chev" d="M48.3 52.4L50 50.4L51.7 52.4"/><circle class="dot" cx="50" cy="50" r="0.45"/></svg>`;

const STREAKS = ['', '', '¡DOBLE!', '¡TRIPLE!', '¡CUÁDRUPLE!', '¡IMPARABLE!'];

/** Todo lo que se dibuja en pantalla durante el combate y no es el panel fijo */
export class CombatHud {
  private readonly root = document.createElement('div');
  private readonly crosshair = document.getElementById('crosshair')!;
  private readonly hitmarker = document.getElementById('hitmarker')!;
  private readonly shieldText = document.getElementById('hud-shield-text')!;
  private readonly shieldBar = this.shieldText.parentElement!;
  private readonly aimBtn = document.getElementById('tbtn-aim')!;
  private readonly tray = document.createElement('div');
  private readonly dirs: Array<{ el: HTMLElement; life: number; x: number; z: number }> = [];
  private dirCursor = 0;
  private trayTimer = 0;
  private bannerTimer = 0;
  private streak = 0;
  private streakTimer = 0;
  private flashLeft = 0;
  private flashTotal = 1;
  private flashPeak = 0;
  /** Último valor escrito en cada elemento: no se toca el DOM si no cambió */
  private readonly last = new Map<string, string>();

  constructor(private readonly onPickBomb: (k: ThrowableType) => void) {
    this.root.id = 'combat-hud';
    this.root.innerHTML = `
      <div id="smoke-veil"></div><div id="low-hp"></div>
      <div id="scope" class="hidden">${SCOPE_SVG}
        <div class="scope-read"><b id="scope-zoom"></b><br><span id="scope-dist"></span></div>
        <div class="scope-bolt"><i></i></div>
      </div>
      ${'<div class="dmg-dir"></div>'.repeat(4)}
      <div id="nade-warn" class="hidden"><span><em>${icon('bomb')}</em></span></div>
      <div id="reload-ring" class="hidden"></div><div id="reload-text" class="hidden">RECARGANDO</div>
      <div id="kill-banner" class="hidden"></div>
      <div id="flash-veil"></div>`;
    const hud = document.getElementById('hud-layer')!;
    hud.insertBefore(this.root, hud.firstChild);
    this.root.querySelectorAll<HTMLElement>('.dmg-dir').forEach((el) => this.dirs.push({ el, life: 0, x: 0, z: 0 }));

    this.tray.id = 'bomb-tray';
    this.tray.className = 'hidden';
    hud.appendChild(this.tray);
    for (const k of THROWABLE_ORDER) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.k = k;
      this.tap(b, () => {
        this.onPickBomb(k);
        this.trayTimer = 0.01;
      });
      this.tray.appendChild(b);
    }
    for (const id of ['btn-use-throw', 'tbtn-bomb-pick']) {
      this.tap(document.getElementById(id)!, () => (this.trayTimer = this.trayTimer > 0 ? 0.01 : 3.5));
    }
  }

  private tap(el: HTMLElement, fn: () => void): void {
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
  }

  private el(id: string): HTMLElement {
    return document.getElementById(id)!;
  }

  private once(key: string, value: string, apply: () => void): void {
    if (this.last.get(key) === value) return;
    this.last.set(key, value);
    apply();
  }

  private show(id: string, on: boolean): void {
    this.once(`v:${id}`, String(on), () => this.el(id).classList.toggle('hidden', !on));
  }

  private opacity(id: string, v: number): void {
    const t = v.toFixed(2);
    this.once(`o:${id}`, t, () => (this.el(id).style.opacity = t));
  }

  public setWeapon(def: WeaponDef): void {
    this.crosshair.dataset.kind = def.category;
    this.crosshair.style.setProperty('--ch-color', def.color);
  }

  /** zoom = 0 si no se está usando la mira telescópica */
  public setScope(zoom: number, distance: number | null, bolt: number): void {
    const on = zoom > 0;
    this.show('scope', on);
    this.once('scoped', String(on), () => {
      this.crosshair.classList.toggle('scoped', on);
      this.root.parentElement!.classList.toggle('scoping', on);
    });
    if (!on) return;
    const z = `${zoom.toFixed(0)}×`;
    this.once('zoom', z, () => (this.el('scope-zoom').textContent = z));
    const d = distance === null ? '--- m' : `${Math.round(distance)} m`;
    this.once('dist', d, () => (this.el('scope-dist').textContent = d));
    const w = `${Math.round(bolt * 100)}%`;
    this.once('bolt', w, () => (this.root.querySelector<HTMLElement>('.scope-bolt i')!.style.width = w));
  }

  public setAimLabel(text: string): void {
    this.once('aim', text, () => (this.aimBtn.dataset.n = text));
  }

  /** X en la cruz: hay algo entre el arma y el punto al que apuntas */
  public setBlocked(on: boolean): void {
    this.once('blocked', String(on), () => {
      this.crosshair.classList.toggle('blocked', on);
      this.el('scope').classList.toggle('blocked', on);
    });
  }

  public setOnEnemy(on: boolean): void {
    this.once('enemy', String(on), () => {
      this.crosshair.classList.toggle('on-enemy', on);
      this.el('scope').classList.toggle('on-enemy', on);
    });
  }

  /** progress 0 a 1; negativo = no está recargando */
  public setReload(progress: number): void {
    const on = progress >= 0;
    this.show('reload-ring', on);
    this.show('reload-text', on);
    if (on) this.el('reload-ring').style.setProperty('--p', (progress * 100).toFixed(0));
  }

  public kill(name: string, head: boolean): void {
    this.streak = this.streakTimer > 0 ? this.streak + 1 : 1;
    this.streakTimer = 6;
    const title = STREAKS[Math.min(this.streak, STREAKS.length - 1)] || (head ? '¡A LA CABEZA!' : 'ELIMINADO');
    const b = this.el('kill-banner');
    b.innerHTML = '<strong></strong><span></span>';
    b.children[0].textContent = title;
    b.children[1].textContent = name;
    b.classList.toggle('head', head);
    b.classList.remove('hidden');
    b.style.animation = 'none';
    void b.offsetWidth; // reinicia la animación
    b.style.animation = '';
    this.last.set('v:kill-banner', 'true');
    this.bannerTimer = 1.7;
    this.hitmarker.classList.add('kill');
  }

  public hit(): void {
    this.hitmarker.classList.remove('kill');
  }

  public hurtFrom(x: number, z: number): void {
    const d = this.dirs[this.dirCursor];
    this.dirCursor = (this.dirCursor + 1) % this.dirs.length;
    d.x = x;
    d.z = z;
    d.life = 1.4;
  }

  /** Destello único que se apaga despacio (sin parpadeo) */
  public blind(strength: number, seconds: number): void {
    this.flashPeak = Math.min(0.9, strength);
    this.flashLeft = this.flashTotal = seconds;
  }

  public update(
    dt: number, px: number, pz: number, yaw: number, vitals: PlayerVitals, smoke: number,
    nade: { x: number; z: number; dist: number } | null,
  ): void {
    // Ángulo en pantalla: 0 es al frente, positivo hacia la derecha
    const angle = (x: number, z: number) => Math.atan2(-(x - px), -(z - pz)) - yaw;
    for (const d of this.dirs) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.el.style.opacity = Math.max(0, Math.min(1, d.life)).toFixed(2);
      d.el.style.transform = `rotate(${(-angle(d.x, d.z)).toFixed(3)}rad)`;
    }
    this.show('nade-warn', nade !== null);
    if (nade) {
      const a = -angle(nade.x, nade.z);
      this.el('nade-warn').style.transform = `rotate(${a.toFixed(3)}rad)`;
      (this.el('nade-warn').querySelector('em') as HTMLElement).style.transform = `rotate(${(-a).toFixed(3)}rad)`;
    }
    this.opacity('smoke-veil', smoke * 0.93);
    this.opacity('low-hp', vitals.hp > 0 && vitals.hp < 35 ? 1 - vitals.hp / 50 : 0);

    this.flashLeft = Math.max(0, this.flashLeft - dt);
    const k = this.flashLeft / this.flashTotal;
    this.opacity('flash-veil', this.flashPeak * Math.min(1, k * 1.8));

    this.streakTimer = Math.max(0, this.streakTimer - dt);
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.show('kill-banner', false);
    }
    if (this.trayTimer > 0) this.trayTimer -= dt;
    this.once('tray', String(this.trayTimer > 0), () => this.tray.classList.toggle('hidden', this.trayTimer <= 0));
  }

  /** Lo que solo hace falta refrescar unas 15 veces por segundo */
  public updatePanel(vitals: PlayerVitals, inv: PlayerInventory): void {
    const lv = vitals.armorLevel;
    const text = `${lv > 0 ? `CHALECO ${ARMOR[lv].max === vitals.maxShield ? `Nv.${lv}` : ''} ` : 'SIN CHALECO '}${lv > 0 ? Math.round(vitals.shield) : ''}${vitals.helmetLevel ? ` • CASCO ${vitals.helmetLevel}` : ''}`;
    this.shieldText.textContent = text;
    this.once('lv', String(lv), () => (this.shieldBar.dataset.lv = String(lv)));
    if (this.trayTimer <= 0) return;
    for (const b of Array.from(this.tray.children) as HTMLButtonElement[]) {
      const k = b.dataset.k as ThrowableType;
      const n = inv.throwables[k];
      this.once(`t:${k}`, `${n}`, () => (b.innerHTML = `<b>${icon(THROWABLES[k].icon)} ${n}</b>${THROWABLES[k].name.replace(/^Bomba de (.)/, (_, c) => c.toUpperCase()).replace(/ de .*/, '')}`));
      b.classList.toggle('on', inv.activeThrowable === k);
      b.classList.toggle('empty', n === 0);
    }
  }

  public reset(): void {
    for (const d of this.dirs) {
      d.life = 0;
      d.el.style.opacity = '0';
    }
    this.flashLeft = this.trayTimer = this.bannerTimer = this.streakTimer = this.streak = 0;
    this.show('kill-banner', false);
    this.show('nade-warn', false);
    this.tray.classList.add('hidden');
    this.last.delete('tray');
    this.opacity('flash-veil', 0);
    this.opacity('smoke-veil', 0);
    this.opacity('low-hp', 0);
    this.setScope(0, null, 1);
    this.setReload(-1);
    this.setOnEnemy(false);
    this.setBlocked(false);
    this.setAimLabel('');
  }
}

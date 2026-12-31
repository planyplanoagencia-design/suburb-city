import { BotEntity } from '../engine/BotManager';
import { THROWABLES } from '../config/constants';
import { silhouette } from '../engine/WeaponModels';
import { PlaytestFeedback } from './PlaytestFeedback';
import {
  KillFeedEntry,
  LootItem,
  MissionState,
  PlayerInventory,
  PlayerVitals,
  RemotePlayerState,
  SafeZoneState,
  WeaponDef,
  WeaponId,
} from '../types/game';

/** Los nombres llegan de otros celulares: nunca se insertan como HTML. */
const esc = (t: string): string =>
  String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Cambia el HTML solo si es distinto: así el toque no pierde el botón a mitad de camino. */
const htmlCache = new WeakMap<HTMLElement, string>();
const setHtml = (el: HTMLElement, html: string): void => {
  if (htmlCache.get(el) === html) return;
  htmlCache.set(el, html);
  el.innerHTML = html;
};

export const icon = (id: string): string => `<svg class="ico"><use href="#i-${id}" /></svg>`;

const pics = new Map<WeaponId, string>();
const slotHtml = (s: { def: WeaponDef; magAmmo: number; spare?: number }, reserve: number): string => {
  const { id, name } = s.def;
  if (!pics.has(id)) pics.set(id, silhouette(id));
  return `<div class="weapon-name">${name}</div><img src="${pics.get(id)}" alt="${name}"><div class="ammo-count">${s.magAmmo}<small> / ${s.spare ?? reserve}</small></div>`;
};

/** Rumbo: arriba del mapa es el norte. Sobra tira a cada lado para dar la vuelta sin saltos */
const ROSE = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const TICK = 30;

/** Responde al primer toque aunque el otro pulgar siga en el joystick. */
const onTap = (el: HTMLElement, fn: () => void): void => {
  el.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    fn();
  });
};

export class HudUI {
  private readonly hudEl = document.getElementById('hud-layer')!;
  private readonly missionTextEl = document.getElementById('hud-mission-text')!;
  private readonly missionProgEl = document.getElementById('hud-mission-progress')!;
  private readonly zonePhaseEl = document.getElementById('hud-zone-phase')!;
  private readonly zoneTimerEl = document.getElementById('hud-zone-timer')!;
  private readonly zoneBannerEl = document.getElementById('hud-zone-banner')!;
  private readonly toastEl = document.getElementById('hud-toast')!;
  private readonly aliveEl = document.getElementById('hud-alive-count')!;
  private readonly killsEl = document.getElementById('hud-score-count')!;
  private readonly fpsEl = document.getElementById('hud-fps-count')!;
  private readonly squadListEl = document.getElementById('hud-squad-list')!;
  private readonly killFeedEl = document.getElementById('hud-kill-feed')!;
  private readonly damageLayerEl = document.getElementById('floating-damage-layer')!;
  private readonly hitmarkerEl = document.getElementById('hitmarker')!;
  private readonly damageFlashEl = document.getElementById('damage-flash')!;
  private readonly promptEl = document.getElementById('hud-action-prompt')!;
  private readonly promptTextEl = document.getElementById('hud-action-prompt-text')!;
  private readonly planeJumpBtn = document.getElementById('btn-plane-jump')!;
  private readonly shieldFillEl = document.getElementById('hud-shield-fill')!;
  private readonly hpFillEl = document.getElementById('hud-hp-fill')!;
  private readonly hpTextEl = document.getElementById('hud-hp-text')!;
  private readonly slot0El = document.getElementById('weapon-slot-0')!;
  private readonly slot1El = document.getElementById('weapon-slot-1')!;
  private readonly knifeEl = document.getElementById('weapon-slot-2')!;
  private readonly medkitCountEl = document.getElementById('hud-medkit-count')!;
  private readonly glooCountEl = document.getElementById('hud-gloo-count')!;
  private readonly tbtnHealEl = document.getElementById('tbtn-heal')!;
  private readonly tbtnGlooEl = document.getElementById('tbtn-gloo')!;
  private readonly throwIconEl = document.getElementById('hud-throw-icon')!;
  private readonly throwCountEl = document.getElementById('hud-throw-count')!;
  private readonly tbtnThrowEl = document.getElementById('tbtn-throw')!;
  private readonly dashTextEl = document.getElementById('hud-dash-cd')!;
  private readonly dashBtnEl = document.getElementById('btn-use-dash')!;
  private readonly tbtnDashEl = document.getElementById('tbtn-dash')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly compassEl = document.querySelector<HTMLElement>('#compass div')!;
  private readonly bagLevelEl = document.getElementById('hud-bag-level')!;
  private readonly droneOverlayEl = document.getElementById('drone-overlay')!;
  private readonly droneAltEl = document.getElementById('drone-alt')!;
  private readonly victoryModal = document.getElementById('victory-modal')!;
  private readonly victoryTitleEl = document.getElementById('victory-title')!;
  private readonly victorySubEl = document.getElementById('victory-subtitle')!;
  private readonly victoryStatsEl = document.getElementById('victory-stats')!;

  private toastTimer = 0;
  /** Puntaje del equipo en partida compartida; null si se juega en local */
  public teamScore: number | string | null = null;
  private hitmarkerTimer = 0;
  private damageFlashTimer = 0;
  private killFeed: KillFeedEntry[] = [];
  private feedSeq = 1;
  private readonly playtestFeedback = new PlaytestFeedback();

  constructor(
    onExitToLobby: () => void,
    onPlayAgain: () => void,
    onSelectSlot: (slot: 0 | 1 | 2) => void,
    onPlaneJump: () => void,
  ) {
    let rose = '';
    for (let d = -90; d <= 450; d += 15) {
      const a = (d + 360) % 360;
      rose += a % 45 ? `<span>${a}</span>` : `<b>${ROSE[a / 45]}</b>`;
    }
    this.compassEl.innerHTML = rose;
    document.getElementById('btn-exit-lobby')!.addEventListener('click', onExitToLobby);
    document.getElementById('btn-play-again')!.addEventListener('click', onPlayAgain);
    onTap(this.slot0El, () => onSelectSlot(0));
    onTap(this.slot1El, () => onSelectSlot(1));
    onTap(this.knifeEl, () => onSelectSlot(2));
    onTap(this.planeJumpBtn, onPlaneJump);
  }

  public show(): void {
    this.hudEl.classList.remove('hidden');
    this.victoryModal.classList.add('hidden');
    this.killFeed = [];
    this.killFeedEl.innerHTML = '';
    this.damageLayerEl.innerHTML = '';
  }

  public hide(): void {
    this.hudEl.classList.add('hidden');
    this.victoryModal.classList.add('hidden');
  }

  public showToast(msg: string, duration = 2.6): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = duration;
  }

  public triggerHitmarker(headshot: boolean): void {
    this.hitmarkerEl.classList.remove('hidden');
    this.hitmarkerEl.classList.toggle('headshot', headshot);
    this.hitmarkerTimer = headshot ? 0.24 : 0.14;
  }

  public triggerDamageFlash(): void {
    this.damageFlashEl.classList.add('active');
    this.damageFlashTimer = 0.22;
  }

  /** Abre/cierra dinámicamente las 4 líneas de la mira según WeaponHandling (0..1). */
  public setCrosshairGap(gap01: number): void {
    const px = (Math.max(0, Math.min(1, gap01)) * 12).toFixed(1);
    this.crosshairEl.style.setProperty('--ch-gap', `${px}px`);
  }

  /** Gira la brújula. En el barrio real, el -Z del mapa mira 44° al este del norte (La 20 y la 19 suben al noreste) */
  public setHeading(m: ArrayLike<number>): void {
    const deg = ((Math.atan2(-m[8], m[10]) * 180) / Math.PI + 404) % 360;
    this.compassEl.style.transform = `translateX(${-(((deg + 90) / 15 + 0.5) * TICK).toFixed(1)}px)`;
  }

  public setDashCooldown(sec: number): void {
    const ready = sec <= 0.05;
    const label = ready ? 'LISTO' : `${Math.ceil(sec)}s`;
    this.dashTextEl.textContent = label;
    this.dashBtnEl.classList.toggle('cooling', !ready);
    this.tbtnDashEl.dataset.n = ready ? '' : `${Math.ceil(sec)}s`;
    this.tbtnDashEl.classList.toggle('cooling', !ready);
  }

  public spawnDamageNumber(screenX: number, screenY: number, amount: number, headshot: boolean): void {
    const el = document.createElement('div');
    el.className = `dmg-num${headshot ? ' headshot' : ''}`;
    el.textContent = headshot ? `${amount}!` : `${amount}`;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.damageLayerEl.appendChild(el);
    setTimeout(() => el.remove(), 680);
  }

  public pushKillFeed(killer: string, victim: string, weapon: string, headshot: boolean): void {
    this.killFeed.unshift({
      id: this.feedSeq++,
      killer,
      victim,
      weapon,
      headshot,
      timeLeft: 5.5,
    });
    if (this.killFeed.length > 4) this.killFeed.pop();
    this.renderKillFeed();
  }

  public showMatchEnd(
    victory: boolean,
    playerName: string,
    roomCode: string,
    kills: number,
    headshots: number,
    damageDealt: number,
    targets: number,
    avgFps: number,
    glooUsed: number,
    droveVehicle: boolean,
    durationSec: number,
    title = '',
  ): void {
    this.victoryTitleEl.textContent = title || (victory ? '¡BOOYAH EN GUAYAQUIL!' : 'FIN DE LA RONDA');
    this.victorySubEl.textContent = title
      ? victory ? 'Tu bando quedó en pie.' : '¡Pidan la revancha!'
      : victory
      ? 'Dominaste La 20 y Chambers como un profesional.'
      : 'Buen intento en el Suburbio. ¡Lánzate de nuevo!';
    this.victoryStatsEl.innerHTML = `
      <div><span>Jugador</span><strong>${esc(playerName)}</strong></div>
      <div><span>FPS Promedio</span><strong>${Math.round(avgFps)} FPS</strong></div>
      <div><span>Eliminaciones</span><strong>${kills} (${headshots} ★)</strong></div>
      <div><span>Daño Total</span><strong>${Math.round(damageDealt)}</strong></div>
      <div><span>Objetivos</span><strong>${targets}/4</strong></div>
      <div><span>${roomCode ? 'Sala' : 'Modo'}</span><strong>${esc(roomCode || 'Con bots')}</strong></div>
    `;
    this.playtestFeedback.prepareForMatchEnd({
      victory,
      kills,
      headshots,
      damageDealt,
      avgFps,
      glooUsed,
      droveVehicle,
      durationSec,
      device: PlaytestFeedback.detectDeviceLabel(),
    });
    this.victoryModal.classList.remove('hidden');
  }

  public update(
    dt: number,
    vitals: PlayerVitals,
    inv: PlayerInventory,
    mission: MissionState,
    safeZone: SafeZoneState,
    outsideZone: boolean,
    nearestLoot: LootItem | null,
    vehiclePrompt: string | null,
    isInPlane: boolean,
    isFreefalling: boolean,
    isParachuting: boolean,
    droneMode: boolean,
    droneAlt: number,
    localName: string,
    kills: number,
    aliveCount: number,
    allyBots: BotEntity[],
    remotes: Map<string, RemotePlayerState>,
    fps: number,
  ): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.add('hidden');
    }
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerEl.classList.add('hidden');
    }
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      if (this.damageFlashTimer <= 0) this.damageFlashEl.classList.remove('active');
    }
    if (this.killFeed.length > 0) {
      let changed = false;
      for (let i = this.killFeed.length - 1; i >= 0; i--) {
        this.killFeed[i].timeLeft -= dt;
        if (this.killFeed[i].timeLeft <= 0) {
          this.killFeed.splice(i, 1);
          changed = true;
        }
      }
      if (changed) this.renderKillFeed();
    }

    // Barras HP y Chaleco
    const hpPct = Math.max(0, Math.min(100, (vitals.hp / vitals.maxHp) * 100));
    const shPct = vitals.maxShield > 0 ? Math.max(0, Math.min(100, (vitals.shield / vitals.maxShield) * 100)) : 0;
    this.hpFillEl.style.width = `${hpPct}%`;
    this.hpTextEl.textContent = `VIDA ${Math.round(vitals.hp)}`;
    this.shieldFillEl.style.width = `${shPct}%`;

    // 2 Slots de Armas estilo Free Fire
    const s0 = inv.slots[0];
    const s1 = inv.slots[1];
    this.slot0El.classList.toggle('active', inv.activeSlot === 0);
    setHtml(this.slot0El, slotHtml(s0, inv.reserveAmmo));
    this.slot1El.classList.toggle('active', inv.activeSlot === 1);
    setHtml(this.slot1El, s1 ? slotHtml(s1, inv.reserveAmmo) : '<div class="weapon-name">VACÍO</div><div class="ammo-count">—</div>');

    this.medkitCountEl.textContent = String(inv.medkits);
    this.medkitCountEl.parentElement!.classList.toggle('urgent', vitals.hp < 45 && inv.medkits > 0);
    this.tbtnHealEl.dataset.n = String(inv.medkits);
    this.tbtnHealEl.classList.toggle('urgent', vitals.hp < 45 && inv.medkits > 0);
    this.knifeEl.classList.toggle('active', inv.activeSlot === 2);
    this.glooCountEl.textContent = String(inv.glooWalls);
    this.tbtnGlooEl.dataset.n = String(inv.glooWalls);
    const tIcon = icon(THROWABLES[inv.activeThrowable].icon);
    const tCount = inv.throwables[inv.activeThrowable];
    setHtml(this.throwIconEl, tIcon);
    this.throwCountEl.textContent = String(tCount);
    setHtml(this.tbtnThrowEl, tIcon);
    this.tbtnThrowEl.dataset.n = String(tCount);
    this.bagLevelEl.textContent = `Nv.${inv.bagLevel}`;

    // Misión
    this.missionTextEl.textContent = mission.title;
    this.missionProgEl.textContent = `Paso ${mission.step}/${mission.totalSteps} • ${mission.detail}`;

    // Zona segura
    const mins = Math.floor(Math.max(0, safeZone.timeRemaining) / 60);
    const secs = Math.floor(Math.max(0, safeZone.timeRemaining) % 60);
    this.zonePhaseEl.textContent = outsideZone
      ? '¡FUERA DE ZONA SEGURA!'
      : safeZone.shrinking
      ? `CERRANDO FASE ${safeZone.phase}`
      : `ZONA SEGURA ${safeZone.phase}`;
    this.zoneTimerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.zoneBannerEl.classList.toggle('danger', outsideZone);

    // Contadores estilo Free Fire: VIVOS / BAJAS / FPS
    this.aliveEl.textContent = `VIVOS: ${aliveCount}`;
    this.killsEl.textContent =
      this.teamScore === null ? `BAJAS: ${kills}` : typeof this.teamScore === 'string' ? `BAJAS: ${kills} • ${this.teamScore}` : `BAJAS: ${kills} • EQUIPO: ${this.teamScore}`;
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;

    // Escuadra (jugador + humanos online + aliados del barrio)
    const squadItems = [
      `<div class="squad-row me"><span>${esc(localName)}</span><strong>${Math.round(vitals.hp)} HP</strong></div>`,
    ];
    for (const rp of remotes.values()) {
      squadItems.push(
        `<div class="squad-row online"><span><i class="own-dot" style="background:${rp.appearance.color}"></i>${esc(rp.name)}</span><strong>${rp.down ? 'HERIDO' : `${Math.round(rp.hp)} HP`}</strong></div>`,
      );
    }
    for (const ally of allyBots) {
      if (squadItems.length >= 4) break;
      squadItems.push(
        `<div class="squad-row"><span>${esc(ally.name)}</span><strong>${Math.round(ally.hp)} HP</strong></div>`,
      );
    }
    setHtml(this.squadListEl, squadItems.join(''));

    // Botón grande SALTAR DEL AVIÓN
    this.planeJumpBtn.classList.toggle('hidden', !isInPlane);

    // Prompt contextual
    if (isInPlane) {
      this.promptEl.classList.remove('hidden');
      this.prompt('Sobrevolando Guayaquil • Presiona [ESPACIO] o SALTAR DEL AVIÓN');
    } else if (isFreefalling) {
      this.promptEl.classList.remove('hidden');
      this.prompt('CAÍDA LIBRE • Dirige hacia el callejón, la zona A o la zona B');
    } else if (isParachuting) {
      this.promptEl.classList.remove('hidden');
      this.prompt('EN PARACAÍDAS • Aterriza en calle o terraza');
    } else if (vehiclePrompt) {
      this.promptEl.classList.remove('hidden');
      this.prompt(vehiclePrompt);
    } else if (nearestLoot) {
      this.promptEl.classList.remove('hidden');
      this.prompt(`[E] / RECOGER: ${nearestLoot.label}`);
    } else {
      this.promptEl.classList.add('hidden');
    }

    this.droneOverlayEl.classList.toggle('hidden', !droneMode);
    if (droneMode) {
      this.droneAltEl.textContent = `ALT: ${droneAlt}m`;
    }
  }

  /** En celular el aviso mismo es el botón; en PC dice qué tecla es */
  private prompt(text: string): void {
    const touch = document.body.classList.contains('touch');
    const t = touch
      ? text.replace('[E] / RECOGER:', '✋').replace('Presiona [ESPACIO] o SALTAR DEL AVIÓN', 'Toca SALTAR')
      : text.replace(' / RECOGER:', '');
    if (this.promptTextEl.textContent !== t) this.promptTextEl.textContent = t;
  }

  private renderKillFeed(): void {
    this.killFeedEl.innerHTML = this.killFeed
      .map(
        (k) =>
          `<div class="kf-row${k.headshot ? ' hs' : ''}"><strong>${esc(k.killer)}</strong> <span>${k.weapon ? `[${esc(k.weapon)}]` : '💥'}${k.headshot ? ' ★' : ''}</span> <em>${esc(k.victim)}</em></div>`,
      )
      .join('');
  }
}

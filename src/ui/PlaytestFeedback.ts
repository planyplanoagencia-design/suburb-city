export interface MatchTelemetry {
  victory: boolean;
  kills: number;
  headshots: number;
  damageDealt: number;
  avgFps: number;
  glooUsed: number;
  droveVehicle: boolean;
  durationSec: number;
  device: string;
  tags: string[];
  timestamp: number;
}

const STORAGE_KEY_PLAYTESTS = 'suburb_city_playtests_v1';

const FEEDBACK_TAGS = [
  '🔥 ¡Me encantó!',
  '🐢 Un poco lento',
  '🎯 Difícil apuntar',
  '🚗 Más motos/autos',
  '🗺️ Más calles GYE',
];

export class PlaytestFeedback {
  private selectedTags = new Set<string>();
  private currentReport: MatchTelemetry | null = null;
  private savedCurrent = false;

  private readonly chipsEl = document.getElementById('feedback-chips')!;
  private readonly statusEl = document.getElementById('feedback-status')!;
  private readonly waBtn = document.getElementById('btn-share-wa') as HTMLAnchorElement;
  private readonly statsModal = document.getElementById('playtest-stats-modal')!;
  private readonly statsBody = document.getElementById('playtest-stats-body')!;

  constructor() {
    this.forgetSavedNames();
    document.getElementById('btn-open-stats')?.addEventListener('click', () => this.openStatsModal());
    document.getElementById('btn-close-stats')?.addEventListener('click', () => {
      this.statsModal.classList.add('hidden');
    });
  }

  public static detectDeviceLabel(): string {
    const isTouch =
      window.matchMedia('(pointer: coarse)').matches ||
      ('ontouchstart' in window && navigator.maxTouchPoints > 0);
    if (!isTouch) return 'PC';
    return window.innerWidth >= window.innerHeight ? 'Celular Horizontal' : 'Celular Vertical';
  }

  public prepareForMatchEnd(telemetry: Omit<MatchTelemetry, 'tags' | 'timestamp'>): void {
    this.selectedTags.clear();
    this.savedCurrent = false;
    this.currentReport = {
      ...telemetry,
      tags: [],
      timestamp: Date.now(),
    };
    this.statusEl.textContent = 'Toca 1 o más opciones para decirnos qué mejorar:';
    this.renderChips();
    this.updateWhatsAppLink();
  }

  private renderChips(): void {
    this.chipsEl.innerHTML = '';
    for (const tag of FEEDBACK_TAGS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fb-chip${this.selectedTags.has(tag) ? ' selected' : ''}`;
      btn.textContent = tag;
      btn.addEventListener('click', () => {
        if (this.selectedTags.has(tag)) {
          this.selectedTags.delete(tag);
        } else {
          this.selectedTags.add(tag);
        }
        this.persistCurrent();
        this.renderChips();
        this.updateWhatsAppLink();
      });
      this.chipsEl.appendChild(btn);
    }
  }

  private persistCurrent(): void {
    if (!this.currentReport) return;
    this.currentReport.tags = Array.from(this.selectedTags);
    const history = this.loadHistory();
    if (this.savedCurrent && history.length > 0) {
      history[0] = this.currentReport;
    } else {
      history.unshift(this.currentReport);
      this.savedCurrent = true;
    }
    try {
      localStorage.setItem(STORAGE_KEY_PLAYTESTS, JSON.stringify(history.slice(0, 40)));
    } catch {
      // Ignorar si storage lleno
    }
    this.statusEl.textContent =
      this.currentReport.tags.length > 0
        ? '¡Opinión guardada! Puedes enviarla por WhatsApp en 1 toque:'
        : 'Toca 1 o más opciones para decirnos qué mejorar:';
  }

  private updateWhatsAppLink(): void {
    if (!this.currentReport) return;
    const r = this.currentReport;
    const opin = r.tags.length > 0 ? r.tags.join(', ') : 'Sin etiqueta';
    const text =
      `🎮 SUBURB CITY — Prueba del Barrio\n` +
      `Equipo: ${r.device}\n` +
      `Resultado: ${r.victory ? 'BOOYAH!' : 'Ronda'} • Bajas: ${r.kills} (Críticos: ${r.headshots})\n` +
      `FPS prom: ${Math.round(r.avgFps)} • Paredes Gloo: ${r.glooUsed} • Vehículo: ${r.droveVehicle ? 'Sí' : 'No'}\n` +
      `Opinión: ${opin}`;
    this.waBtn.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  private openStatsModal(): void {
    const list = this.loadHistory();
    if (list.length === 0) {
      this.statsBody.innerHTML =
        '<p class="stats-empty">Aún no hay partidas guardadas en este dispositivo. Juega una ronda y vota al final para ver tus métricas aquí.</p>';
    } else {
      const avgFps = Math.round(list.reduce((s, r) => s + r.avgFps, 0) / list.length);
      const totalKills = list.reduce((s, r) => s + r.kills, 0);
      const tagCounts = new Map<string, number>();
      for (const r of list) {
        for (const t of r.tags) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
      const topTags = Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([t, c]) => `<span class="stat-pill">${t} (${c})</span>`)
        .join('');

      this.statsBody.innerHTML = `
        <div class="victory-stats">
          <div><span>Partidas medidas</span><strong>${list.length}</strong></div>
          <div><span>FPS promedio</span><strong>${avgFps} FPS</strong></div>
          <div><span>Bajas totales</span><strong>${totalKills}</strong></div>
          <div><span>Último equipo</span><strong>${list[0].device}</strong></div>
        </div>
        <div class="stats-tags-title">Lo que más votaron en este equipo:</div>
        <div class="stats-tags-row">${topTags || '<span class="stat-pill">Sin votos aún</span>'}</div>
      `;
    }
    this.statsModal.classList.remove('hidden');
  }

  /** Las primeras versiones guardaban el nombre del jugador: se borra de lo ya guardado */
  private forgetSavedNames(): void {
    const list = this.loadHistory() as Array<MatchTelemetry & { playerName?: string }>;
    if (!list.some((r) => r.playerName !== undefined)) return;
    for (const r of list) delete r.playerName;
    try {
      localStorage.setItem(STORAGE_KEY_PLAYTESTS, JSON.stringify(list));
    } catch {
      // Ignorar si storage lleno
    }
  }

  private loadHistory(): MatchTelemetry[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PLAYTESTS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

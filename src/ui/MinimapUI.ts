import { MAP_HALF_SIZE } from '../config/constants';
import { BotEntity } from '../engine/BotManager';
import { LootItem, MissionTarget, PoiLabel, RemotePlayerState, SafeZoneState } from '../types/game';

export class MinimapUI {
  private readonly canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private buildings: Array<{ x: number; z: number; w: number; d: number; color: string }> = [];
  private pois: PoiLabel[] = [];

  public setMapData(
    buildings: Array<{ x: number; z: number; w: number; d: number; color: string }>,
    pois: PoiLabel[],
  ): void {
    this.buildings = buildings;
    this.pois = pois;
  }

  public render(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    safeZone: SafeZoneState,
    targets: MissionTarget[],
    loot: LootItem[],
    bots: BotEntity[],
    remotes: Map<string, RemotePlayerState>,
    planePos: { x: number; z: number } | null,
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scale = w / (MAP_HALF_SIZE * 2);

    const toX = (wx: number) => w / 2 + wx * scale;
    const toY = (wz: number) => h / 2 + wz * scale;

    // Fondo urbano
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, h);

    // Estero Salado (agua a la izquierda, sincronizado con SuburbMapBuilder x=-94..-58)
    ctx.fillStyle = '#0e7490';
    ctx.fillRect(toX(-95), 0, 37.5 * scale, h);

    // Calles reales sincronizadas: Chambers (z=0), Calle 20 (x=0), Calle 19 (x=-38), Calle 21 (x=42), Transversales (±46)
    ctx.fillStyle = '#334155';
    ctx.fillRect(toX(-5.3), 0, 10.6 * scale, h); // Calle 20
    ctx.fillRect(toX(-42.8), 0, 9.6 * scale, h); // Calle 19
    ctx.fillRect(toX(37.2), 0, 9.6 * scale, h); // Calle 21
    ctx.fillRect(toX(-95), toY(-5.6), 191 * scale, 11.2 * scale); // Chambers + Puente
    ctx.fillRect(toX(-95), toY(-50.5), 191 * scale, 9.0 * scale); // Transversal Norte
    ctx.fillRect(toX(-58), toY(41.5), 154 * scale, 9.0 * scale); // Transversal Sur

    // Callejón de Chambers (hormigón claro peatonal en z=-22 y ramal x=-19)
    ctx.fillStyle = '#64748b';
    ctx.fillRect(toX(-36), toY(-24.3), 76 * scale, 4.6 * scale);
    ctx.fillRect(toX(-21.2), toY(-41), 4.4 * scale, 38 * scale);
    ctx.fillRect(toX(-21.2), toY(7), 4.4 * scale, 34 * scale);

    // Cancha de Indor del Barrio (x=27, z=25, 18×13.5)
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(toX(18), toY(18.25), 18 * scale, 13.5 * scale);

    // Casas
    for (const b of this.buildings) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), b.w * scale, b.d * scale);
    }

    // Ruta del avión si sigue volando
    if (planePos) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(-92), toY(72));
      ctx.lineTo(toX(92), toY(-72));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Etiquetas nítidas de sectores de Guayaquil con borde oscuro para legibilidad
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillStyle = '#f8fafc';
    for (const poi of this.pois) {
      const px = Math.max(22, Math.min(w - 22, toX(poi.x)));
      const py = Math.max(12, Math.min(h - 8, toY(poi.z)));
      ctx.strokeText(poi.name, px, py);
      ctx.fillText(poi.name, px, py);
    }

    // Loot cercano
    ctx.fillStyle = '#facc15';
    for (const item of loot) {
      ctx.fillRect(toX(item.x) - 1, toY(item.z) - 1, 2, 2);
    }

    // Objetivos de misión
    for (const t of targets) {
      if (t.completed) continue;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(toX(t.x), toY(t.z), 3.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Zona segura actual + siguiente círculo
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(toX(safeZone.centerX), toY(safeZone.centerZ), safeZone.targetRadius * scale, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(safeZone.centerX), toY(safeZone.centerZ), safeZone.currentRadius * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Bots aliados (verde) y rivales cercanos (rojo)
    for (const b of bots) {
      if (!b.alive) continue;
      ctx.fillStyle = b.isAlly ? '#22c55e' : '#ef4444';
      ctx.beginPath();
      ctx.arc(toX(b.pos.x), toY(b.pos.z), b.isAlly ? 3.2 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Jugadores reales online (verde brillante con borde blanco)
    for (const rp of remotes.values()) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(toX(rp.x), toY(rp.z), 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Jugador local (flecha direccional)
    const px = toX(playerX);
    const py = toY(playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -6.2);
    ctx.lineTo(4.6, 5);
    ctx.lineTo(-4.6, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

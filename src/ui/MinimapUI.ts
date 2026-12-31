import { MAP_HALF_SIZE, PLANE_FROM, PLANE_TO } from '../config/constants';
import { BotEntity } from '../engine/BotManager';
import type { MinimapBase } from '../engine/SuburbMapBuilder';
import { Crowd, CROWD_COLORS, crowdLevel } from './DropView';
import { LootItem, MissionTarget, PoiLabel, RemotePlayerState, SafeZoneState } from '../types/game';

export class MinimapUI {
  private readonly canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  /** El barrio no cambia: se pinta una vez y luego solo se copia */
  private readonly base = document.createElement('canvas');
  private pois: PoiLabel[] = [];

  public setMapData(
    buildings: Array<{ x: number; z: number; w: number; d: number; rot: number }>,
    pois: PoiLabel[],
    map: MinimapBase,
  ): void {
    this.pois = pois;
    const w = (this.base.width = this.canvas.width);
    const h = (this.base.height = this.canvas.height);
    const c = this.base.getContext('2d')!;
    const scale = w / (MAP_HALF_SIZE * 2);
    c.fillStyle = '#2b3340';
    c.fillRect(0, 0, w, h);
    c.setTransform(scale, 0, 0, scale, w / 2, h / 2);

    c.fillStyle = '#1d7f86';
    c.beginPath();
    c.moveTo(-130, -130);
    for (const [x, z] of map.shore) c.lineTo(x, z);
    c.lineTo(130, -130);
    c.fill();

    for (const b of buildings) {
      c.fillStyle = '#5d6877';
      c.save();
      c.translate(b.x, b.z);
      c.rotate(-b.rot);
      c.fillRect(-b.w / 2, -b.d / 2, b.w, b.d);
      c.restore();
    }
    c.fillStyle = '#c3c9d1';
    for (const r of map.roads) {
      c.save();
      c.translate(r.x, r.z);
      c.rotate(-(r.rot ?? 0));
      c.fillRect(-r.w / 2, -r.d / 2, r.w, r.d);
      c.restore();
    }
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
    crowds: Crowd[] | null,
    myColor: string,
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scale = w / (MAP_HALF_SIZE * 2);

    const toX = (wx: number) => w / 2 + wx * scale;
    const toY = (wz: number) => h / 2 + wz * scale;

    ctx.drawImage(this.base, 0, 0);

    // Ruta del avión si sigue volando
    if (planePos) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(PLANE_FROM[0]), toY(PLANE_FROM[1]));
      ctx.lineTo(toX(PLANE_TO[0]), toY(PLANE_TO[1]));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Mientras se cae: dónde hay mucha gente y dónde poca
    for (const c of crowds ?? []) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = CROWD_COLORS[crowdLevel(c.n)];
      ctx.beginPath();
      ctx.arc(toX(c.x), toY(c.z), 9 + c.n * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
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
    ctx.arc(toX(safeZone.nextX), toY(safeZone.nextZ), safeZone.targetRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
    // Fuera del círculo que viene: una línea dice por dónde ir
    if (!crowds && Math.hypot(playerX - safeZone.nextX, playerZ - safeZone.nextZ) > safeZone.targetRadius) {
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(toX(playerX), toY(playerZ));
      ctx.lineTo(toX(safeZone.nextX), toY(safeZone.nextZ));
      ctx.stroke();
      ctx.setLineDash([]);
    }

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

    // Cada compañero con su color y borde oscuro
    ctx.strokeStyle = '#0b1220';
    ctx.lineWidth = 1.5;
    for (const rp of remotes.values()) {
      ctx.fillStyle = rp.appearance.color;
      ctx.beginPath();
      ctx.arc(toX(rp.x), toY(rp.z), 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
    }

    // Jugador local (flecha direccional)
    const px = toX(playerX);
    const py = toY(playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = myColor;
    ctx.beginPath();
    ctx.moveTo(0, -6.2);
    ctx.lineTo(4.6, 5);
    ctx.lineTo(-4.6, 5);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}

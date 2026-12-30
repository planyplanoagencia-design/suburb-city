import { getDeployStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
// @ts-ignore: módulo JS compartido con el servidor WebSocket
import { num, safeAppearance } from '../../server/safety.mjs';

interface StoredPlayer {
  id: string;
  name: string;
  mode: 'squad' | 'solo';
  appearance: Record<string, unknown>;
  x: number;
  y: number;
  z: number;
  rotY: number;
  parachuting: boolean;
  crouching: boolean;
  moving: boolean;
  hp: number;
  score: number;
  updatedAt: number;
}

const STALE_MS = 18_000;

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return Response.json({ ok: false, error: 'Use POST' }, { status: 405 });
  }

  let body: {
    action?: 'sync' | 'leave';
    roomCode?: string;
    player?: StoredPlayer;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const roomCode = String(body.roomCode || 'BARRIO-20')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12) || 'BARRIO-20';

  const player = body.player;
  if (!player || !player.id) {
    return Response.json({ ok: false, error: 'Missing player id' }, { status: 400 });
  }

  const safeId = String(player.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const store = getDeployStore({ name: 'suburb-city-rooms', consistency: 'strong' });
  const prefix = `rooms/${roomCode}/`;
  if (!safeId) {
    return Response.json({ ok: false, error: 'Bad player id' }, { status: 400 });
  }
  const key = `${prefix}${safeId}`;

  if (body.action === 'leave') {
    await store.delete(key);
    return Response.json({ ok: true, players: [] });
  }

  const now = Date.now();
  const appearance = safeAppearance(player.appearance ?? { name: player.name });
  const cleanRecord: StoredPlayer = {
    id: safeId,
    name: appearance.name,
    mode: player.mode === 'solo' ? 'solo' : 'squad',
    appearance,
    x: num(player.x, -100, 100),
    y: num(player.y, 0, 80),
    z: num(player.z, -100, 100),
    rotY: num(player.rotY, -100, 100),
    parachuting: Boolean(player.parachuting),
    crouching: Boolean(player.crouching),
    moving: Boolean(player.moving),
    hp: num(player.hp, 0, 100, 100),
    score: num(player.score, 0, 999),
    updatedAt: now,
  };

  // Cada jugador escribe únicamente su propia clave (cero conflictos de escritura)
  await store.setJSON(key, cleanRecord);

  const { blobs } = await store.list({ prefix });
  const peers: StoredPlayer[] = [];
  const staleKeys: string[] = [];

  await Promise.all(
    blobs.slice(0, 50).map(async (b) => {
      if (b.key === key) return;
      const item = (await store.get(b.key, { type: 'json' })) as StoredPlayer | null;
      if (!item) return;
      if (now - (item.updatedAt || 0) > STALE_MS) {
        staleKeys.push(b.key);
        return;
      }
      peers.push(item);
    }),
  );

  // Limpiar jugadores desconectados
  for (const sk of staleKeys) {
    store.delete(sk).catch(() => {});
  }

  return Response.json({ ok: true, roomCode, players: peers });
};

export const config: Config = {
  path: '/api/room',
  method: ['POST'],
};

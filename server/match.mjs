// Partida compartida: el servidor guarda la vida de los rivales, los objetivos y el puntaje del equipo.
// Todos los jugadores humanos son del mismo equipo: nadie puede hacer daño a otro niño.
import { num } from './safety.mjs';

const BOTS = 11;
const ALLIES = 3;
const OBJECTIVES = 4;
const WEAPONS = ['m4_suburbio', 'ak_chambers', 'mp40_barrio', 'm1887_20', 'awm_estero'];
const LOOT = 80;
const VEHICLES = 4;
const MAX_WALLS = 40;
const WALL_HP = 220;
const HOST_TIMEOUT_MS = 2500;

const int = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : -1);
const vec = (v) =>
  Array.isArray(v) && v.length === 3 ? [num(v[0], -200, 200), num(v[1], -5, 120), num(v[2], -200, 200)] : null;

export function newMatch() {
  return {
    startedAt: Date.now(),
    hp: Array(BOTS).fill(100),
    objectives: new Set(),
    score: 0,
    loot: new Set(),
    vehicles: Array(VEHICLES).fill(null),
    walls: new Map(),
    host: null,
    hostSeen: 0,
  };
}

const enemiesLeft = (m) => m.hp.some((hp, i) => i >= ALLIES && hp > 0);
export const matchOver = (m) => !enemiesLeft(m);

export const matchState = (m) => ({
  type: 'match',
  elapsed: (Date.now() - m.startedAt) / 1000,
  hp: m.hp.map((h) => Math.ceil(h)),
  objectives: [...m.objectives],
  score: m.score,
  host: m.host,
  loot: [...m.loot],
  vehicles: m.vehicles,
  walls: [...m.walls].map(([wid, w]) => ({ id: wid, p: w.p, yaw: w.yaw, hp: w.hp })),
});

/** Al salir un jugador, su vehículo queda libre donde lo dejó */
export function releaseVehicles(m, id) {
  const freed = [];
  m.vehicles.forEach((v, i) => {
    if (v?.by !== id) return;
    v.by = '';
    freed.push({ type: 'veh', i, ...v });
  });
  return freed;
}

/** El "host" es el celular que mueve a los rivales. Si se va o se congela, pasa a otro. */
export function pickHost(m, room) {
  const now = Date.now();
  if (m.host && room.has(m.host) && now - m.hostSeen < HOST_TIMEOUT_MS) return false;
  let best = null;
  let bestSeen = 0;
  for (const [id, e] of room) {
    if (id !== m.host && e.lastState > bestSeen && now - e.lastState < 1500) {
      best = id;
      bestSeen = e.lastState;
    }
  }
  if (!best && (!m.host || !room.has(m.host))) best = room.keys().next().value ?? null;
  if (!best || best === m.host) return false;
  m.host = best;
  m.hostSeen = now;
  return true;
}

/** Valida un mensaje de juego. Devuelve lo que se reenvía: { all } a todos, { others } al resto o { self } al que envió. */
export function handleMatch(m, msg, id, name) {
  const isHost = m.host === id;
  switch (msg.type) {
    case 'bots': {
      if (!isHost || !Array.isArray(msg.b) || msg.b.length > BOTS) return null;
      m.hostSeen = Date.now();
      const b = msg.b.map((r) => [num(r?.[0], -100, 100), num(r?.[1], 0, 20), num(r?.[2], -100, 100), num(r?.[3], -10, 10)]);
      return { others: { type: 'bots', b } };
    }
    case 'bot_shot': {
      const i = int(msg.i, BOTS);
      const f = vec(msg.f);
      const t = vec(msg.t);
      if (!isHost || i < 0 || !f || !t) return null;
      const to = typeof msg.to === 'string' ? msg.to.slice(0, 40) : '';
      return { others: { type: 'bot_shot', i, f, t, to, hit: Boolean(msg.hit) } };
    }
    case 'shot': {
      const f = vec(msg.f);
      const t = vec(msg.t);
      if (!f || !t || !WEAPONS.includes(msg.w)) return null;
      return { others: { type: 'shot', id, f, t, w: msg.w } };
    }
    case 'hit': {
      const i = int(msg.i, BOTS);
      if (i < 0 || m.hp[i] <= 0) return null;
      // Daño entre rivales o por la zona: solo lo informa el host y no da puntos
      const auto = Boolean(msg.auto);
      if (auto ? !isHost : i < ALLIES) return null;
      m.hp[i] = Math.max(0, m.hp[i] - num(msg.dmg, 0, 220));
      const down = m.hp[i] <= 0;
      if (down && !auto) m.score += 10;
      return {
        all: {
          type: 'bot_hp', i, hp: Math.ceil(m.hp[i]), score: m.score,
          by: auto ? '' : id, name: auto ? '' : name, head: Boolean(msg.head),
          w: WEAPONS.includes(msg.w) ? msg.w : '',
        },
      };
    }
    case 'objective': {
      const i = int(msg.i, OBJECTIVES);
      if (i < 0 || m.objectives.has(i)) return null;
      m.objectives.add(i);
      m.score += 25;
      return { all: { type: 'objective', i, score: m.score, by: id, name } };
    }
    case 'gloo': {
      const p = vec(msg.p);
      const n = int(msg.n, 1e6);
      if (!p || n < 0) return null;
      const wid = `${id}:${n}`;
      const yaw = num(msg.yaw, -1000, 1000);
      if (m.walls.size >= MAX_WALLS) m.walls.delete(m.walls.keys().next().value);
      m.walls.set(wid, { p, yaw, hp: WALL_HP });
      return { others: { type: 'gloo', id: wid, p, yaw, hp: WALL_HP } };
    }
    case 'gloo_hit': {
      const w = typeof msg.id === 'string' ? m.walls.get(msg.id) : null;
      if (!w) return null;
      w.hp -= num(msg.dmg, 0, 220);
      if (w.hp <= 0) m.walls.delete(msg.id);
      return { all: { type: 'gloo_hit', id: msg.id, hp: Math.max(0, w.hp) } };
    }
    case 'loot': {
      const i = int(msg.i, LOOT);
      if (i < 0 || m.loot.has(i)) return null;
      m.loot.add(i);
      return { others: { type: 'loot', i } };
    }
    case 'veh': {
      const i = int(msg.i, VEHICLES);
      if (i < 0) return null;
      const cur = m.vehicles[i];
      if (cur?.by && cur.by !== id) return { self: { type: 'veh_taken', i } };
      if (!msg.on && cur?.by !== id) return null;
      const v = {
        x: num(msg.x, -100, 100), y: num(msg.y, 0, 5), z: num(msg.z, -100, 100),
        r: num(msg.r, -1000, 1000), by: msg.on ? id : '',
      };
      m.vehicles[i] = v;
      return { others: { type: 'veh', i, ...v } };
    }
    default:
      return null;
  }
}

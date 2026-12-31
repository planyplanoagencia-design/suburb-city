// Partida compartida: el servidor guarda la vida de los rivales, los objetivos y el puntaje del equipo.
// Todos los jugadores humanos son del mismo equipo, salvo en las salas "contra amigos" (versus.mjs).
import { num, safeId } from './safety.mjs';
import { newVersus } from './versus.mjs';

const BOTS = 11;
const ALLIES = 3;
const OBJECTIVES = 4;
const LOOT = 80;
const VEHICLES = 5;
const ZOMBIES = 6;
/** Igual que WRECK_SECS en VehicleSystem.ts */
const WRECK_MS = 40_000;
const MAX_WALLS = 40;
const WALL_HP = 220;
const HOST_TIMEOUT_MS = 2500;

const int = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : -1);
const vec = (v) =>
  Array.isArray(v) && v.length === 3 ? [num(v[0], -200, 200), num(v[1], -5, 120), num(v[2], -200, 200)] : null;

const DIFFICULTIES = ['facil', 'dificil', 'leyenda'];

/** La dificultad la elige quien abre la partida; los que entran después juegan con esa */
export function newMatch(difficulty, versus = false) {
  return {
    vs: versus ? newVersus() : null,
    difficulty: DIFFICULTIES.includes(difficulty) ? difficulty : 'dificil',
    startedAt: Date.now(),
    /** Para que todos calculen lo mismo: hacia dónde cierra la zona y dónde caen los rivales */
    seed: Math.floor(Math.random() * 1e6),
    /** Contra amigos no hay rivales de la computadora */
    hp: Array(BOTS).fill(versus ? 0 : 100),
    objectives: new Set(),
    score: 0,
    loot: new Set(),
    vehicles: Array(VEHICLES).fill(null),
    wrecks: Array(VEHICLES).fill(0),
    walls: new Map(),
    host: null,
    hostSeen: 0,
  };
}

const enemiesLeft = (m) => m.hp.some((hp, i) => i >= ALLIES && hp > 0);
export const matchOver = (m) => (m.vs ? Boolean(m.vs.over) : !enemiesLeft(m));

const wrecked = (m, i) => i >= 0 && m.wrecks[i] > Date.now();

export const matchState = (m) => ({
  type: 'match',
  difficulty: m.difficulty,
  seed: m.seed,
  elapsed: (Date.now() - m.startedAt) / 1000,
  hp: m.hp.map((h) => Math.ceil(h)),
  objectives: [...m.objectives],
  score: m.score,
  host: m.host,
  loot: [...m.loot],
  vehicles: m.vehicles,
  wrecks: m.wrecks.map((t) => Math.max(0, (t - Date.now()) / 1000)),
  walls: [...m.walls].map(([wid, w]) => ({ id: wid, p: w.p, yaw: w.yaw, hp: w.hp })),
});

/** Al salir un jugador, su vehículo (o su puesto de copiloto) queda libre donde lo dejó */
export function releaseVehicles(m, id) {
  const freed = [];
  m.vehicles.forEach((v, i) => {
    if (v?.by !== id && v?.co !== id) return;
    if (v.by === id) v.by = '';
    v.co = '';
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
export function handleMatch(m, msg, id, name, isFoe = () => false) {
  const isHost = m.host === id;
  // A un vehículo destruido no se sube nadie hasta que vuelva
  if (wrecked(m, msg.i) && (msg.type === 'veh' || msg.type === 'seat')) return { self: { type: 'veh_taken', i: msg.i } };
  switch (msg.type) {
    case 'bots': {
      if (!isHost || !Array.isArray(msg.b) || msg.b.length > BOTS) return null;
      m.hostSeen = Date.now();
      const l = (Array.isArray(msg.l) ? msg.l : []).slice(0, 4).map((r) => [...Array(7)].map((_, i) => num(r?.[i], -200, 200)));
      const b = msg.b.map((r) => [num(r?.[0], -100, 100), num(r?.[1], 0, 20), num(r?.[2], -100, 100), num(r?.[3], -10, 10)]);
      return { others: l.length ? { type: 'bots', b, l } : { type: 'bots', b } };
    }
    case 'bot_shot': {
      const i = int(msg.i, BOTS);
      const f = vec(msg.f);
      const t = vec(msg.t);
      if (!isHost || i < 0 || !f || !t) return null;
      const to = typeof msg.to === 'string' ? msg.to.slice(0, 40) : '';
      return { others: { type: 'bot_shot', i, f, t, to, hit: Boolean(msg.hit), d: Math.round(num(msg.d, 0, 60, 7)), h: Boolean(msg.h) } };
    }
    case 'shot': {
      const f = vec(msg.f);
      const t = vec(msg.t);
      if (!f || !t || !safeId(msg.w)) return null;
      return { others: { type: 'shot', id, f, t, w: msg.w } };
    }
    case 'throw': {
      const p = vec(msg.p);
      const k = safeId(msg.k);
      const bot = Boolean(msg.bot);
      const t = vec(msg.t);
      if (!p || !k || (bot && (!isHost || !t))) return null;
      if (bot) return { others: { type: 'throw', id: '', bot, k, p, t } };
      return { others: { type: 'throw', id, k, p, yaw: num(msg.yaw, -1000, 1000), pitch: num(msg.pitch, -2, 2) } };
    }
    // Hacheros: cada celular mueve los que persiguen a su jugador; los demás solo los ven
    case 'zomb': {
      if (!Array.isArray(msg.z) || msg.z.length > ZOMBIES) return null;
      const z = msg.z.map((r) => (Array.isArray(r) ? [num(r[0], -100, 100), num(r[1], 0, 20), num(r[2], -100, 100), num(r[3], -10, 10)] : 0));
      return { others: { type: 'zomb', id, z } };
    }
    case 'zhit': {
      const i = int(msg.i, ZOMBIES);
      if (i < 0 || typeof msg.to !== 'string') return null;
      return { others: { type: 'zhit', to: msg.to.slice(0, 40), i, d: num(msg.d, 0, 999) } };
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
          w: safeId(msg.w),
        },
      };
    }
    case 'objective': {
      const i = int(msg.i, OBJECTIVES);
      if (i < 0 || m.vs || m.objectives.has(i)) return null;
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
      if (msg.rv && !isHost) return null;
      const who = msg.rv ? 'rival' : id; // a los rivales los lleva el celular que mueve los bots
      if (cur?.by && cur.by !== who) return msg.rv ? null : { self: { type: 'veh_taken', i } };
      if (!msg.on && cur?.by !== who) return null;
      const v = {
        x: num(msg.x, -100, 100), y: num(msg.y, 0, 5), z: num(msg.z, -100, 100),
        r: num(msg.r, -1000, 1000), by: msg.on ? who : '',
        co: msg.on ? cur?.co ?? '' : '', // si el chofer se baja, el copiloto también
        bk: msg.on && msg.bk ? 1 : 0,
      };
      m.vehicles[i] = v;
      return { others: { type: 'veh', i, ...v } };
    }
    case 'seat': {
      // Puesto de atrás: uno por vehículo, y solo mientras alguien lo maneja
      const i = int(msg.i, VEHICLES);
      const v = i < 0 ? null : m.vehicles[i];
      if (!v) return null;
      if (msg.on ? !v.by || v.by === id || v.by === 'rival' || v.co || isFoe(v.by) : v.co !== id) return null;
      v.co = msg.on ? id : '';
      return { all: { type: 'veh', i, ...v } };
    }
    case 'wreck': {
      // Cohete: nunca contra un vehículo que lleva a un compañero
      const i = int(msg.i, VEHICLES);
      if (i < 0 || wrecked(m, i)) return null;
      const by = m.vehicles[i]?.by;
      if (by && by !== 'rival' && !isFoe(by)) return null;
      m.vehicles[i] = null; // volverá a su sitio de salida
      m.wrecks[i] = Date.now() + WRECK_MS;
      return { all: { type: 'wreck', i, by: id } };
    }
    default:
      return null;
  }
}

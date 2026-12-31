// Salas del juego. No sabe por dónde viajan los mensajes: lo usan index.mjs (Wi-Fi local) y worker.mjs (internet).
import { num, safeAppearance, safeEvent, safeId, safeName } from './safety.mjs';
import { handleMatch, matchOver, matchState, newMatch, pickHost, releaseVehicles } from './match.mjs';

/** Más de 8 personajes con ropa propia traban un Android básico: el resto va a la sala siguiente */
export const MAX_PLAYERS_PER_ROOM = 8;
const MAX_CONNECTIONS = 300;
const MAX_TEXT = 4096;
const MAX_BATCH = 24;
const MAX_MSGS_PER_SECOND = 80;
const SILENT_MS = 20000;
export const FLUSH_MS = 100;

/** Sin vocales (no salen palabras) ni letras que se confundan: 26^6 = 309 millones de códigos */
const CODE_CHARS = 'BCDFGHJKMNPQRTVWXYZ2346789';
const CODE_LENGTH = 6;
const MAX_PRIVATE = 500;
/** Una sala privada se borra tras 12 horas sin que nadie entre */
const PRIVATE_TTL_MS = 12 * 3600e3;
const MAX_WRONG_CODES = 8;
const WRONG_WINDOW_MS = 60000;

function newCode() {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0];
    if (n < 234) code += CODE_CHARS[n % 26]; // 234 = 26 * 9: todas las letras salen por igual
  }
  return code;
}

const version = (msg) => Math.round(num(msg.v, 0, 9999));
const r2 = (n) => Math.round(n * 100) / 100;

export class Hub {
  /** code -> { match, players: Map<id, entry> } */
  rooms = new Map();
  /** código -> { v, difficulty, used, wait } Solo entra quien tiene el código; no hay lista pública */
  privates = new Map();
  /** Lo pone worker.mjs para que los códigos sobrevivan a un reinicio del servidor */
  onPrivatesChanged = () => {};
  connections = 0;
  seq = 1;
  lastCheck = 0;

  get playing() {
    let n = 0;
    for (const room of this.rooms.values()) n += room.players.size;
    return n;
  }

  /** @param {(text: string) => void} send Devuelve null si ya no entra nadie más */
  connect(send) {
    if (this.connections >= MAX_CONNECTIONS) return null;
    this.connections += 1;
    const conn = { id: `p${Date.now().toString(36)}${(this.seq++).toString(36)}`, send, code: null, count: 0, since: 0, wrong: 0, wrongSince: 0, created: 0, waiting: null };
    send(JSON.stringify({ type: 'welcome', id: conn.id, playing: this.playing }));
    return conn;
  }

  disconnect(conn) {
    if (conn.closed) return;
    conn.closed = true;
    this.connections -= 1;
    this.stopWaiting(conn);
    this.leave(conn);
  }

  /** Un texto trae un mensaje o una lista de mensajes */
  receive(conn, text) {
    if (typeof text !== 'string' || text.length > MAX_TEXT) return;
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    const now = Date.now();
    if (now - conn.since > 1000) {
      conn.since = now;
      conn.count = 0;
    }
    for (const msg of Array.isArray(data) ? data.slice(0, MAX_BATCH) : [data]) {
      if (++conn.count > MAX_MSGS_PER_SECOND) return;
      if (msg && typeof msg === 'object') this.handle(conn, msg);
    }
  }

  /** Llamar cada FLUSH_MS mientras haya jugadores: junta los movimientos en un solo envío */
  tick() {
    const now = Date.now();
    const slow = now - this.lastCheck >= 1000;
    if (slow) this.lastCheck = now;
    for (const room of this.rooms.values()) {
      const moved = [...room.players.values()].filter((e) => e.dirty);
      for (const e of moved) e.dirty = false;
      for (const e of moved.length ? room.players.values() : []) {
        const p = moved.filter((o) => o !== e && o.match === e.match).map((o) => o.row);
        if (p.length) e.conn.send(JSON.stringify({ type: 'ps', p }));
      }
      if (!slow) continue;
      // Celular apagado o sin señal: no dejar un personaje congelado en la calle
      for (const e of [...room.players.values()]) if (now - e.lastState > SILENT_MS) this.leave(e.conn);
      this.checkHost(room);
    }
  }

  /** Solo entre quienes están en la misma partida */
  broadcast(room, match, payload, exceptId = null) {
    const text = JSON.stringify(payload);
    for (const [id, e] of room.players) if (id !== exceptId && e.match === match) e.conn.send(text);
  }

  peers(room) {
    return new Map([...room.players].filter(([, e]) => e.match === room.match));
  }

  checkHost(room) {
    if (pickHost(room.match, this.peers(room))) this.broadcast(room, room.match, { type: 'host', id: room.match.host });
  }

  leave(conn) {
    const room = this.rooms.get(conn.code);
    const entry = room?.players.get(conn.id);
    const code = conn.code;
    conn.code = null;
    if (!entry) return;
    room.players.delete(conn.id);
    if (!room.players.size) this.rooms.delete(code);
    if (code.startsWith('#')) this.tellWaiting(code.slice(1));
    if (!room.players.size) {
      return;
    }
    this.broadcast(room, entry.match, { type: 'leave', id: conn.id });
    for (const v of releaseVehicles(entry.match, conn.id)) this.broadcast(room, entry.match, v);
    this.checkHost(room);
  }

  createPrivate(conn, msg) {
    const now = Date.now();
    for (const [code, p] of this.privates) {
      if (now - p.used > PRIVATE_TTL_MS && !p.wait.size && !this.rooms.has(`#${code}`)) this.privates.delete(code);
    }
    if (conn.created >= 10 || this.privates.size >= MAX_PRIVATE) return this.roomError(conn, 'busy');
    conn.created += 1;
    let code = newCode();
    while (this.privates.has(code)) code = newCode();
    this.privates.set(code, { v: version(msg), difficulty: msg.difficulty, used: now, wait: new Map() });
    this.onPrivatesChanged();
    conn.send(JSON.stringify({ type: 'room_created', code }));
    this.startWaiting(conn, code, msg.name);
  }

  /** Devuelve el código si se puede entrar; si no, avisa por qué y devuelve null */
  findPrivate(conn, raw, msg) {
    const now = Date.now();
    if (now - conn.wrongSince > WRONG_WINDOW_MS) {
      conn.wrongSince = now;
      conn.wrong = 0;
    }
    if (conn.wrong >= MAX_WRONG_CODES) return this.roomError(conn, 'wait'); // nadie adivina a punta de intentos
    const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
    const p = this.privates.get(code);
    if (!p) {
      conn.wrong += 1;
      return this.roomError(conn, 'missing');
    }
    if (p.v !== version(msg)) return this.roomError(conn, 'version');
    const others = [...p.wait.keys(), ...(this.rooms.get(`#${code}`)?.players.keys() ?? [])].filter((id) => id !== conn.id);
    if (others.length >= MAX_PLAYERS_PER_ROOM) return this.roomError(conn, 'full');
    return code;
  }

  roomError(conn, reason) {
    conn.send(JSON.stringify({ type: 'room_error', reason }));
    return null;
  }

  checkPrivate(conn, msg) {
    const code = this.findPrivate(conn, msg.code, msg);
    if (!code) return this.stopWaiting(conn);
    conn.send(JSON.stringify({ type: 'room_ok', code }));
    this.startWaiting(conn, code, msg.name);
  }

  /** Antes de empezar: todos ven quién está. Empieza el primero de la lista (quien creó la sala, si sigue ahí) */
  startWaiting(conn, code, name) {
    // Si solo cambió su apodo conserva el puesto: quien creó la sala sigue siendo quien empieza
    if (conn.waiting !== code) this.stopWaiting(conn);
    conn.waiting = code;
    this.privates.get(code).wait.set(conn.id, { conn, name: safeName(name) });
    this.tellWaiting(code);
  }

  stopWaiting(conn) {
    const code = conn.waiting;
    conn.waiting = null;
    if (this.privates.get(code)?.wait.delete(conn.id)) this.tellWaiting(code);
  }

  tellWaiting(code) {
    const wait = this.privates.get(code)?.wait;
    if (!wait?.size) return;
    const playing = this.rooms.get(`#${code}`)?.players.size ?? 0;
    const text = JSON.stringify({ type: 'room_wait', code, playing, boss: wait.keys().next().value, names: [...wait.values()].map((w) => w.name) });
    for (const w of wait.values()) w.conn.send(text);
  }

  startPrivate(conn, msg) {
    const p = this.privates.get(conn.waiting);
    if (!p || p.wait.keys().next().value !== conn.id) return;
    p.difficulty = msg.difficulty;
    for (const w of p.wait.values()) w.conn.send('{"type":"room_start"}');
  }

  /** "#CÓDIGO" es una sala privada: si no se puede entrar, no manda a otra */
  privateRoomFor(conn, msg) {
    const code = this.findPrivate(conn, msg.roomCode, msg);
    if (!code) return null;
    const p = this.privates.get(code);
    const now = Date.now();
    const stale = now - p.used > 3600e3;
    p.used = now;
    if (stale) this.onPrivatesChanged();
    const key = `#${code}`;
    let room = this.rooms.get(key);
    if (!room) this.rooms.set(key, (room = { code: key, match: newMatch(p.difficulty), players: new Map(), owned: p }));
    return [key, room];
  }

  /** Sala pedida o, si está llena, la siguiente: BARRIO-20, BARRIO-20-2, BARRIO-20-3... */
  roomFor(raw, difficulty, version) {
    const base = String(raw || '').toUpperCase().replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 12) || 'BARRIO-20';
    for (let n = 1; ; n++) {
      const code = n === 1 ? base : `${base}-${n}`;
      // Versiones distintas del juego no se mezclan: tienen otro botín y otras armas
      const key = `${version}|${code}`;
      const room = this.rooms.get(key);
      if (!room) {
        const fresh = { code, match: newMatch(difficulty), players: new Map() };
        this.rooms.set(key, fresh);
        return [key, fresh];
      }
      if (room.players.size < MAX_PLAYERS_PER_ROOM) return [key, room];
    }
  }

  join(conn, msg) {
    this.leave(conn);
    const isPrivate = String(msg.roomCode || '').startsWith('#');
    const found = isPrivate ? this.privateRoomFor(conn, msg) : this.roomFor(msg.roomCode, msg.difficulty, version(msg));
    if (!found) return;
    const [key, room] = found;
    const difficulty = room.owned?.difficulty ?? msg.difficulty;
    const alive = [...this.peers(room).values()].some((e) => e.player.hp > 0);
    // Ganaron, o ya cayeron todos: quien entra empieza una partida nueva
    if (room.players.size && (matchOver(room.match) || !alive)) room.match = newMatch(difficulty);

    const appearance = safeAppearance(msg.appearance);
    const player = {
      id: conn.id, name: appearance.name, mode: 'squad', appearance,
      x: 0, y: 40, z: 0, rotY: 0, parachuting: true, crouching: false, moving: false, hp: 100, score: 0, arm: 0, w: '',
    };
    const players = [...this.peers(room).values()].map((e) => e.player);
    room.players.set(conn.id, { conn, player, match: room.match, lastState: Date.now(), dirty: false, row: null });
    conn.code = key;
    conn.send(JSON.stringify({ type: 'room_snapshot', roomCode: room.code, players }));
    pickHost(room.match, this.peers(room));
    this.broadcast(room, room.match, matchState(room.match));
    this.broadcast(room, room.match, { type: 'player_joined', player }, conn.id);
    this.stopWaiting(conn);
    if (isPrivate) this.tellWaiting(room.code.slice(1));
  }

  handle(conn, msg) {
    if (msg.type === 'join') return this.join(conn, msg);
    if (msg.type === 'leave') return this.leave(conn);
    if (msg.type === 'create_room') return this.createPrivate(conn, msg);
    if (msg.type === 'check_room') return this.checkPrivate(conn, msg);
    if (msg.type === 'start_room') return this.startPrivate(conn, msg);
    if (msg.type === 'leave_room') return this.stopWaiting(conn);
    const room = this.rooms.get(conn.code);
    const entry = room?.players.get(conn.id);
    if (!entry) {
      // Volvió después de un rato sin señal: que pida entrar otra vez
      if (msg.type === 'state') conn.send('{"type":"rejoin"}');
      return;
    }

    if (msg.type === 'state') {
      const p = entry.player;
      p.x = r2(num(msg.x, -100, 100));
      p.y = r2(num(msg.y, 0, 80));
      p.z = r2(num(msg.z, -100, 100));
      p.rotY = r2(num(msg.rotY, -100, 100));
      p.parachuting = Boolean(msg.parachuting);
      p.crouching = Boolean(msg.crouching);
      p.moving = Boolean(msg.moving);
      p.hp = Math.ceil(num(msg.hp, 0, 100, 100));
      p.score = Math.round(num(msg.score, 0, 999));
      p.arm = Math.round(num(msg.arm, 0, 3));
      p.w = safeId(msg.w);
      entry.lastState = Date.now();
      entry.dirty = true;
      const flags = (p.parachuting ? 1 : 0) | (p.crouching ? 2 : 0) | (p.moving ? 4 : 0);
      entry.row = [conn.id, p.x, p.y, p.z, p.rotY, flags, p.hp, p.score, p.arm, p.w];
      return;
    }

    if (msg.type === 'mission_event') {
      const text = safeEvent(msg.text);
      if (text) this.broadcast(room, entry.match, { type: 'mission_event', id: conn.id, name: entry.player.name, text }, conn.id);
      return;
    }

    const out = handleMatch(entry.match, msg, conn.id, entry.player.name);
    if (out?.self) conn.send(JSON.stringify(out.self));
    else if (out) this.broadcast(room, entry.match, out.all ?? out.others, out.all ? null : conn.id);
  }
}

// Salas del juego. No sabe por dónde viajan los mensajes: lo usan index.mjs (Wi-Fi local) y worker.mjs (internet).
import { COLORS, num, safeAppearance, safeEvent, safeId, safeName } from './safety.mjs';
import { handleMatch, matchOver, matchState, newMatch, pickHost, releaseVehicles } from './match.mjs';
import { sideOf, versusEnd, versusFell, versusHit } from './versus.mjs';

/** Más de 8 personajes con ropa propia traban un Android básico: el resto va a la sala siguiente */
export const MAX_PLAYERS_PER_ROOM = 8;
const MAX_CONNECTIONS = 300;
const MAX_TEXT = 4096;
const MAX_BATCH = 24;
const MAX_MSGS_PER_SECOND = 80;
const SILENT_MS = 20000;
export const FLUSH_MS = 100;

/** Cuatro números: un niño los dicta y los recuerda. Son solo 10.000, así que la sala dura poco y se permiten pocos fallos */
const CODE_LENGTH = 4;
/** Desde esta versión: 4 números, sala que se cierra al empezar y pase. La web anterior usa 6 y no conoce el pase */
const PASS_VERSION = 7;
const OLD_CODE_LENGTH = 6;
const MAX_PRIVATE = 200;
/** Vacía más de 30 minutos, la sala deja de existir: menos códigos vivos que alguien pueda acertar */
const PRIVATE_TTL_MS = 1800e3;
/** Códigos errados cada 10 minutos desde una misma red: reconectar no reinicia la cuenta */
const MAX_WRONG = 10;
const WRONG_MS = 600e3;
/** Entre todos, por minuto: freno para quien usa muchas redes a la vez */
const MAX_WRONG_TOTAL = 30;
/** Entre un aviso rápido y el siguiente */
const CALL_MS = 1200;
const CALLS = 4;

function newCode(length) {
  let code = '';
  while (code.length < length) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0];
    if (n < 250) code += n % 10; // así todos los números salen por igual
  }
  return code;
}

/** Pase de quien estaba al empezar: con él vuelve a entrar aunque se le corte la señal */
const newPass = () => [...crypto.getRandomValues(new Uint8Array(9))].map((n) => n.toString(36)).join('');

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
  wrong = 0;
  wrongSince = 0;
  /** red -> { n, since }. Solo en memoria: nunca se guarda ni se muestra */
  wrongBy = new Map();

  get playing() {
    let n = 0;
    for (const room of this.rooms.values()) n += room.players.size;
    return n;
  }

  /** @param {(text: string) => void} send Devuelve null si ya no entra nadie más */
  connect(send, net = '') {
    if (this.connections >= MAX_CONNECTIONS) return null;
    this.connections += 1;
    const conn = { id: `p${Date.now().toString(36)}${(this.seq++).toString(36)}`, send, code: null, count: 0, since: 0, net: '', created: 0, waiting: null, pass: '' };
    conn.net = net || conn.id;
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

  foes(a, b) {
    return Boolean(a && b.match.vs && sideOf(a) !== sideOf(b));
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
    if (code.startsWith('#')) {
      this.touch(code.slice(1));
      this.tellWaiting(code.slice(1));
    }
    if (!room.players.size) {
      return;
    }
    this.broadcast(room, entry.match, { type: 'leave', id: conn.id });
    for (const v of releaseVehicles(entry.match, conn.id)) this.broadcast(room, entry.match, v);
    if (entry.match.vs) {
      this.markOut(entry);
      this.checkVersus(room, entry.match);
    }
    this.checkHost(room);
  }

  markOut({ conn, match }) {
    match.vs.out.add(conn.id);
    match.vs.gone.add(conn.pass);
  }

  checkVersus(room, match) {
    const end = versusEnd(match.vs, [...room.players.values()].filter((e) => e.match === match));
    if (end) this.broadcast(room, match, end);
  }

  expired(code, p, now) {
    return now - p.used > PRIVATE_TTL_MS && !p.wait.size && !this.rooms.has(`#${code}`);
  }

  /** La media hora cuenta desde que se fue el último */
  touch(code) {
    const p = this.privates.get(code);
    if (p) p.used = Date.now();
  }

  createPrivate(conn, msg) {
    const now = Date.now();
    for (const [code, p] of this.privates) {
      if (this.expired(code, p, now)) this.privates.delete(code);
    }
    if (conn.created >= 10 || this.privates.size >= MAX_PRIVATE) return this.roomError(conn, 'busy');
    conn.created += 1;
    const code = this.freeCode(version(msg));
    this.privates.set(code, { v: version(msg), difficulty: msg.difficulty, vs: Boolean(msg.vs), used: now, wait: new Map(), passes: new Set(), owner: conn.id });
    this.onPrivatesChanged();
    conn.send(JSON.stringify({ type: 'room_created', code }));
    this.startWaiting(conn, code, msg);
  }

  freeCode(v) {
    const length = v < PASS_VERSION ? OLD_CODE_LENGTH : CODE_LENGTH;
    let code = newCode(length);
    while (this.privates.has(code)) code = newCode(length);
    return code;
  }

  /** Quien creó la sala; si no está, el primero de la lista */
  bossOf(p) {
    return p.wait.has(p.owner) ? p.owner : p.wait.keys().next().value;
  }

  /** Quien creó la sala saca a alguien antes de empezar. La sala cambia de código: el anterior ya no le sirve para volver */
  kick(conn, msg) {
    const old = conn.waiting;
    const p = this.privates.get(old);
    const target = p?.wait.get(msg.id);
    if (!target || msg.id === conn.id || this.bossOf(p) !== conn.id || this.rooms.has(`#${old}`)) return;
    p.wait.delete(msg.id);
    p.passes.delete(target.conn.pass);
    target.conn.waiting = null;
    this.roomError(target.conn, 'kicked');
    const code = this.freeCode(p.v);
    this.privates.delete(old);
    this.privates.set(code, p);
    this.onPrivatesChanged();
    for (const w of p.wait.values()) {
      w.conn.waiting = code;
      w.conn.send(JSON.stringify({ type: 'room_moved', code }));
    }
    this.tellWaiting(code);
  }

  /** Devuelve el código si se puede entrar; si no, avisa por qué y devuelve null */
  findPrivate(conn, raw, msg, entering = false) {
    const now = Date.now();
    if (now - this.wrongSince > 60000) {
      this.wrongSince = now;
      this.wrong = 0;
    }
    for (const [k, w] of this.wrongBy) if (now - w.since > WRONG_MS) this.wrongBy.delete(k);
    const tries = this.wrongBy.get(conn.net);
    if (tries?.n >= MAX_WRONG || this.wrong >= MAX_WRONG_TOTAL) return this.roomError(conn, 'wait'); // nadie adivina a punta de intentos
    const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const p = this.privates.get(code);
    if (!p || this.expired(code, p, now)) {
      if (tries) tries.n += 1;
      else this.wrongBy.set(conn.net, { n: 1, since: now });
      this.wrong += 1;
      return this.roomError(conn, 'missing');
    }
    if (p.v !== version(msg)) return this.roomError(conn, 'version');
    // Al empezar la sala se cierra: solo vuelve quien ya estaba. Y a la partida nunca se entra sin pasar por la espera
    const member = p.v < PASS_VERSION || p.passes.has(msg.pass);
    if (!member && (entering || this.rooms.has(`#${code}`))) return this.roomError(conn, 'closed');
    conn.pass = p.passes.has(msg.pass) ? msg.pass : '';
    // Contra amigos, a quien ya sacaron le toca esperar la siguiente partida
    const vs = this.rooms.get(`#${code}`)?.match.vs;
    if (vs && !vs.over && vs.gone.has(conn.pass)) return this.roomError(conn, 'out');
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
    this.startWaiting(conn, code, msg);
  }

  /** Antes de empezar: todos ven quién está. Empieza quien creó la sala */
  startWaiting(conn, code, msg) {
    // Si solo cambió su apodo o su bando conserva el puesto: quien creó la sala sigue siendo quien empieza
    if (conn.waiting !== code) this.stopWaiting(conn);
    conn.waiting = code;
    this.privates.get(code).wait.set(conn.id, { conn, name: safeName(msg.name), side: msg.side === 'malandro' ? 'malandro' : 'militar' });
    this.tellWaiting(code);
  }

  stopWaiting(conn) {
    const code = conn.waiting;
    conn.waiting = null;
    if (!this.privates.get(code)?.wait.delete(conn.id)) return;
    this.touch(code);
    this.tellWaiting(code);
  }

  tellWaiting(code) {
    const p = this.privates.get(code);
    if (!p?.wait.size) return;
    const { wait, vs } = p;
    const playing = this.rooms.get(`#${code}`)?.players.size ?? 0;
    const text = JSON.stringify({ type: 'room_wait', code, playing, boss: this.bossOf(p), vs, ids: [...wait.keys()], names: [...wait.values()].map((w) => w.name), sides: [...wait.values()].map((w) => w.side) });
    for (const w of wait.values()) w.conn.send(text);
  }

  /** Quien creó la sala cambia entre contra amigos y juntos */
  setVersus(conn, msg) {
    const p = this.privates.get(conn.waiting);
    if (!p || this.bossOf(p) !== conn.id || this.rooms.has(`#${conn.waiting}`)) return;
    p.vs = Boolean(msg.vs);
    this.onPrivatesChanged();
    this.tellWaiting(conn.waiting);
  }

  startPrivate(conn, msg) {
    const p = this.privates.get(conn.waiting);
    if (!p || this.bossOf(p) !== conn.id) return;
    if (p.vs && new Set([...p.wait.values()].map((w) => w.side)).size < 2) return;
    p.difficulty = msg.difficulty;
    // Los de la partida anterior que no están en la espera ya no entran a esta
    if (!this.rooms.has(`#${conn.waiting}`)) p.passes.clear();
    for (const { conn: c } of p.wait.values()) {
      if (!p.passes.has(c.pass)) p.passes.add((c.pass = newPass()));
      c.send(JSON.stringify({ type: 'room_start', pass: c.pass }));
    }
    this.onPrivatesChanged();
  }

  /** "#CÓDIGO" es una sala privada: si no se puede entrar, no manda a otra */
  privateRoomFor(conn, msg) {
    const code = this.findPrivate(conn, msg.roomCode, msg, true);
    if (!code) return null;
    const p = this.privates.get(code);
    const now = Date.now();
    const stale = now - p.used > 600e3;
    p.used = now;
    if (stale) this.onPrivatesChanged();
    const key = `#${code}`;
    let room = this.rooms.get(key);
    if (!room) this.rooms.set(key, (room = { code: key, match: newMatch(p.difficulty, p.vs), players: new Map(), owned: p }));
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
    if (room.players.size && (matchOver(room.match) || !alive)) room.match = newMatch(difficulty, room.owned?.vs);

    const appearance = safeAppearance(msg.appearance);
    // Dos compañeros nunca llevan el mismo color: el que llega después recibe uno libre
    const taken = [...this.peers(room).values()].map((e) => e.player.appearance.color);
    if (taken.includes(appearance.color)) appearance.color = COLORS.find((c) => !taken.includes(c)) ?? appearance.color;
    const player = {
      id: conn.id, name: appearance.name, mode: 'squad', appearance,
      x: 0, y: 40, z: 0, rotY: 0, parachuting: true, crouching: false, moving: false, hp: 100, score: 0, arm: 0, w: '',
    };
    const players = [...this.peers(room).values()].map((e) => e.player);
    room.players.set(conn.id, { conn, player, match: room.match, lastState: Date.now(), dirty: false, row: null });
    conn.code = key;
    conn.send(JSON.stringify({ type: 'room_snapshot', roomCode: room.code, color: appearance.color, vs: Boolean(room.match.vs), players }));
    pickHost(room.match, this.peers(room));
    this.broadcast(room, room.match, matchState(room.match));
    this.broadcast(room, room.match, { type: 'player_joined', player }, conn.id);
    if (room.match.vs) this.checkVersus(room, room.match);
    this.stopWaiting(conn);
    if (isPrivate) this.tellWaiting(room.code.slice(1));
  }

  handle(conn, msg) {
    if (msg.type === 'join') return this.join(conn, msg);
    if (msg.type === 'leave') return this.leave(conn);
    if (msg.type === 'create_room') return this.createPrivate(conn, msg);
    if (msg.type === 'check_room') return this.checkPrivate(conn, msg);
    if (msg.type === 'start_room') return this.startPrivate(conn, msg);
    if (msg.type === 'set_room') return this.setVersus(conn, msg);
    if (msg.type === 'kick') return this.kick(conn, msg);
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
      const vs = entry.match.vs;
      const stood = p.hp > 1;
      p.x = r2(num(msg.x, -100, 100));
      p.y = r2(num(msg.y, 0, 80));
      p.z = r2(num(msg.z, -100, 100));
      p.rotY = r2(num(msg.rotY, -100, 100));
      p.parachuting = Boolean(msg.parachuting);
      p.crouching = Boolean(msg.crouching);
      p.moving = Boolean(msg.moving);
      p.down = Boolean(msg.down);
      p.aiming = Boolean(msg.aiming);
      p.zip = Boolean(msg.zip);
      p.pitch = r2(num(msg.pitch, -1, 1));
      p.hp = Math.ceil(num(msg.hp, 0, 100, 100));
      p.score = Math.round(num(msg.score, 0, 999));
      p.arm = Math.round(num(msg.arm, 0, 3));
      p.w = safeId(msg.w);
      entry.lastState = Date.now();
      entry.dirty = true;
      const flags = (p.parachuting ? 1 : 0) | (p.crouching ? 2 : 0) | (p.moving ? 4 : 0) | (p.down ? 8 : 0) | (p.aiming ? 16 : 0) | (p.zip ? 32 : 0);
      entry.row = [conn.id, p.x, p.y, p.z, p.rotY, flags, p.hp, p.score, p.arm, p.w, p.pitch]; // lo nuevo va al final: la web anterior no lo lee
      if (!vs) return;
      if (vs.out.has(conn.id)) p.hp = entry.row[6] = 0;
      if (stood && p.hp <= 1 && !vs.over) this.broadcast(room, entry.match, versusFell(vs, entry));
      if (p.hp <= 0 && !vs.out.has(conn.id)) {
        this.markOut(entry);
        this.checkVersus(room, entry.match);
      }
      return;
    }

    if (msg.type === 'mission_event') {
      const text = safeEvent(msg.text);
      if (text) this.broadcast(room, entry.match, { type: 'mission_event', id: conn.id, name: entry.player.name, text }, conn.id);
      return;
    }

    if (msg.type === 'call') {
      // Aviso rápido: viaja un número de una lista fija, nunca texto
      const now = Date.now();
      if (!Number.isInteger(msg.k) || msg.k < 0 || msg.k >= CALLS || now - (entry.called ?? 0) < CALL_MS) return;
      entry.called = now;
      const text = JSON.stringify({ type: 'call', id: conn.id, k: msg.k });
      for (const e of room.players.values()) if (e !== entry && e.match === entry.match && !this.foes(e, entry)) e.conn.send(text);
      return;
    }

    if (msg.type === 'vs_hit') {
      const foe = room.players.get(msg.to);
      if (!entry.match.vs || foe?.match !== entry.match) return;
      const hit = versusHit(entry.match.vs, entry, foe, msg);
      if (hit) foe.conn.send(JSON.stringify(hit));
      return;
    }

    const out = handleMatch(entry.match, msg, conn.id, entry.player.name, (id) => this.foes(room.players.get(id), entry));
    if (out?.self) conn.send(JSON.stringify(out.self));
    else if (out) this.broadcast(room, entry.match, out.all ?? out.others, out.all ? null : conn.id);
  }
}

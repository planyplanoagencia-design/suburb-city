import { WebSocketServer } from 'ws';
import os from 'node:os';
import { num, safeAppearance, safeEvent } from './safety.mjs';
import { handleMatch, matchOver, matchState, newMatch, pickHost, releaseVehicles } from './match.mjs';

const PORT = Number(process.env.PORT || 8080);
const MAX_PLAYERS_PER_ROOM = 50;

/** @type {Map<string, Map<string, { ws: import('ws').WebSocket, player: any }>>} */
const rooms = new Map();

/** @type {Map<string, any>} Partida compartida de cada sala */
const matches = new Map();

const wss = new WebSocketServer({ port: PORT, maxPayload: 2048 });

function getRoom(code) {
  const clean = String(code || 'BARRIO-20').trim().toUpperCase().slice(0, 12) || 'BARRIO-20';
  if (!rooms.has(clean)) {
    rooms.set(clean, new Map());
  }
  return { code: clean, map: rooms.get(clean) };
}

function broadcast(roomMap, payload, excludeId = null) {
  const text = JSON.stringify(payload);
  for (const [id, entry] of roomMap.entries()) {
    if (id === excludeId) continue;
    if (entry.ws.readyState === 1) {
      entry.ws.send(text);
    }
  }
}

/** Saca a un jugador; si la sala queda vacía, la partida se borra */
function leaveRoom(code, playerId) {
  const roomMap = rooms.get(code);
  if (!roomMap || !roomMap.delete(playerId)) return;
  broadcast(roomMap, { type: 'leave', id: playerId });
  if (roomMap.size === 0) {
    rooms.delete(code);
    matches.delete(code);
  } else {
    const m = matches.get(code);
    if (m) for (const v of releaseVehicles(m, playerId)) broadcast(roomMap, v);
    checkHost(code);
  }
}

function checkHost(code) {
  const m = matches.get(code);
  const roomMap = rooms.get(code);
  if (m && roomMap && pickHost(m, roomMap)) broadcast(roomMap, { type: 'host', id: m.host });
}

setInterval(() => {
  for (const code of rooms.keys()) checkHost(code);
}, 1000);

let seq = 1;

wss.on('connection', (ws) => {
  const playerId = `p_${Date.now().toString(36)}_${seq++}`;
  let currentRoomCode = null;

  ws.send(JSON.stringify({ type: 'welcome', id: playerId }));

  // Máximo 60 mensajes por segundo por jugador
  let msgCount = 0;
  let windowStart = Date.now();

  ws.on('message', (raw) => {
    const t = Date.now();
    if (t - windowStart > 1000) {
      windowStart = t;
      msgCount = 0;
    }
    if (++msgCount > 60) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      // Salir de sala anterior si existía
      if (currentRoomCode) leaveRoom(currentRoomCode, playerId);
      currentRoomCode = null;

      const { code, map } = getRoom(msg.roomCode);
      if (map.size >= MAX_PLAYERS_PER_ROOM) {
        ws.send(JSON.stringify({ type: 'error', message: 'La sala alcanzó el límite de 50 jugadores.' }));
        return;
      }

      currentRoomCode = code;
      const appearance = safeAppearance(msg.appearance);
      const safeName = appearance.name;
      const playerState = {
        id: playerId,
        name: safeName,
        mode: msg.mode === 'solo' ? 'solo' : 'squad',
        appearance,
        x: 0,
        y: 40,
        z: 0,
        rotY: 0,
        parachuting: true,
        crouching: false,
        moving: false,
        hp: 100,
        score: 0,
      };

      map.set(playerId, { ws, player: playerState, lastState: Date.now() });

      // Enviar snapshot de jugadores ya presentes en la sala
      const snapshot = [];
      for (const [otherId, entry] of map.entries()) {
        if (otherId !== playerId) snapshot.push(entry.player);
      }
      ws.send(JSON.stringify({ type: 'room_snapshot', roomCode: code, players: snapshot }));

      // Entrar a la partida en curso, o empezar una si no hay o ya terminó
      let match = matches.get(code);
      if (!match || matchOver(match)) {
        match = newMatch();
        matches.set(code, match);
      }
      pickHost(match, map);
      broadcast(map, matchState(match));

      // Avisar al resto
      broadcast(map, { type: 'player_joined', player: playerState }, playerId);
      console.log(`[SUBURB CITY] ${safeName} (${playerId}) entró a sala ${code} (${map.size}/${MAX_PLAYERS_PER_ROOM})`);
      return;
    }

    if (!currentRoomCode || !rooms.has(currentRoomCode)) return;
    const roomMap = rooms.get(currentRoomCode);
    const entry = roomMap.get(playerId);
    if (!entry) return;

    if (msg.type === 'leave') {
      leaveRoom(currentRoomCode, playerId);
      currentRoomCode = null;
      return;
    }

    if (msg.type === 'state') {
      entry.lastState = Date.now();
      entry.player.x = num(msg.x, -100, 100);
      entry.player.y = num(msg.y, 0, 80);
      entry.player.z = num(msg.z, -100, 100);
      entry.player.rotY = num(msg.rotY, -100, 100);
      entry.player.parachuting = Boolean(msg.parachuting);
      entry.player.crouching = Boolean(msg.crouching);
      entry.player.moving = Boolean(msg.moving);
      entry.player.hp = num(msg.hp, 0, 100, 100);
      entry.player.score = num(msg.score, 0, 999);

      broadcast(
        roomMap,
        {
          type: 'player_state',
          id: playerId,
          x: entry.player.x,
          y: entry.player.y,
          z: entry.player.z,
          rotY: entry.player.rotY,
          parachuting: entry.player.parachuting,
          crouching: entry.player.crouching,
          moving: entry.player.moving,
          hp: entry.player.hp,
          score: entry.player.score,
        },
        playerId,
      );
      return;
    }

    const match = matches.get(currentRoomCode);
    const out = match && handleMatch(match, msg, playerId, entry.player.name);
    if (out?.self) {
      ws.send(JSON.stringify(out.self));
      return;
    }
    if (out) {
      broadcast(roomMap, out.all ?? out.others, out.all ? null : playerId);
      return;
    }

    if (msg.type === 'mission_event' && safeEvent(msg.text)) {
      broadcast(
        roomMap,
        {
          type: 'mission_event',
          id: playerId,
          name: entry.player.name,
          text: safeEvent(msg.text),
        },
        playerId,
      );
    }
  });

  ws.on('close', () => {
    if (currentRoomCode) leaveRoom(currentRoomCode, playerId);
  });
});

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

console.log(`=====================================================`);
console.log(`  SUBURB CITY — Servidor Multijugador WebSocket`);
console.log(`  Puerto: ${PORT} | Capacidad: ${MAX_PLAYERS_PER_ROOM} jugadores/sala`);
for (const ip of getLocalIPs()) {
  console.log(`  Red local (Wi-Fi del barrio): ws://${ip}:${PORT}`);
}
console.log(`=====================================================`);

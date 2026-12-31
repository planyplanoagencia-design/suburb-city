// Servidor para jugar en el mismo Wi-Fi (npm run server). El de internet es worker.mjs.
import { WebSocketServer } from 'ws';
import os from 'node:os';
import { FLUSH_MS, Hub, MAX_PLAYERS_PER_ROOM } from './rooms.mjs';

const PORT = Number(process.env.PORT || 8080);
const hub = new Hub();
const wss = new WebSocketServer({ port: PORT, maxPayload: 4096 });

wss.on('connection', (ws, req) => {
  const conn = hub.connect((text) => {
    if (ws.readyState === 1) ws.send(text);
  }, req.socket.remoteAddress);
  if (!conn) return ws.close();
  ws.on('message', (raw) => hub.receive(conn, raw.toString()));
  ws.on('close', () => hub.disconnect(conn));
  ws.on('error', () => hub.disconnect(conn));
});
setInterval(() => hub.tick(), FLUSH_MS);

console.log(`SUBURB CITY — Servidor local en el puerto ${PORT} (${MAX_PLAYERS_PER_ROOM} jugadores por sala)`);
for (const nets of Object.values(os.networkInterfaces())) {
  for (const net of nets || []) {
    if (net.family === 'IPv4' && !net.internal) console.log(`  Red local: ws://${net.address}:${PORT}`);
  }
}

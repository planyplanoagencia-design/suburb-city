// Servidor de internet (Cloudflare Workers + un Durable Object). Publicar: npm run publicar-servidor
import { DurableObject } from 'cloudflare:workers';
import { FLUSH_MS, Hub } from './rooms.mjs';

/** Páginas que pueden usar el servidor: la web del juego y las pruebas en casa */
const ALLOWED = [
  /^https:\/\/planyplanoagencia-design\.github\.io$/,
  /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/,
];

export class Barrio extends DurableObject {
  hub = new Hub();
  timer = null;

  constructor(ctx, env) {
    super(ctx, env);
    // Solo se guardan los códigos de sala y los pases al azar para volver a entrar; nunca nombres ni datos de los jugadores
    ctx.blockConcurrencyWhile(async () => {
      for (const [code, p] of (await ctx.storage.get('privadas')) ?? []) this.hub.privates.set(code, { ...p, wait: new Map(), passes: new Set(p.passes) });
    });
    this.hub.onPrivatesChanged = () => ctx.storage.put('privadas', [...this.hub.privates].map(([code, { v, difficulty, vs, used, passes }]) => [code, { v, difficulty, vs, used, passes: [...passes] }]));
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return Response.json({ ok: true, jugando: this.hub.playing });
    }
    const { 0: client, 1: ws } = new WebSocketPair();
    ws.accept();
    const conn = this.hub.connect((text) => {
      try {
        ws.send(text);
      } catch {
        // Se cerró a mitad del envío: el evento 'close' lo saca de la sala
      }
    }, request.headers.get('CF-Connecting-IP') ?? '');
    if (!conn) {
      ws.close(1013, 'lleno');
      return new Response(null, { status: 101, webSocket: client });
    }
    const bye = () => {
      this.hub.disconnect(conn);
      if (!this.hub.connections) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
    ws.addEventListener('message', (e) => this.hub.receive(conn, e.data));
    ws.addEventListener('close', () => {
      bye();
      try {
        ws.close();
      } catch {
        // ya cerrado
      }
    });
    ws.addEventListener('error', bye);
    this.timer ??= setInterval(() => this.hub.tick(), FLUSH_MS);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    if (request.headers.get('Upgrade') === 'websocket') {
      const origin = request.headers.get('Origin') || '';
      if (!ALLOWED.some((re) => re.test(origin))) return new Response('Origen no permitido', { status: 403 });
    }
    // Un solo objeto con todas las salas: encendido 24 h cabe en el plan gratis (10.800 de 13.000 GB-s al día)
    const id = env.BARRIO.idFromName('guayaquil');
    return env.BARRIO.get(id, { locationHint: 'enam' }).fetch(request);
  },
};

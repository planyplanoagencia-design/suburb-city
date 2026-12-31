// Contra amigos: militares contra malandros. El servidor decide si el tiro vale, quién sacó a quién y qué bando gana.
import { num } from './safety.mjs';

/** Tope de daño por tiro, espera entre tiros (ms) y alcance (m). Igual que WEAPONS y las bombas del juego */
const HITS = {
  m4_suburbio: [54, 130, 78],
  ak_chambers: [72, 160, 82],
  mp40_barrio: [40, 85, 52],
  m1887_20: [160, 580, 34],
  awm_estero: [190, 1250, 170],
  aguacero: [44, 100, 80],
  centella: [104, 340, 46],
  manglar: [112, 380, 140],
  cuchillo: [80, 550, 3],
  granada: [115, 300, 75],
  globo: [35, 300, 75],
  pintura: [60, 300, 75],
  slam: [52, 600, 6],
};
/** Lo que pudo moverse alguien mientras viajaba el mensaje */
const LAG_METERS = 6;
/** Tiros juntos que se aceptan después de un corte de señal */
const LAG_MS = 900;
const CREDIT_MS = 8000;

export const sideOf = (e) => e.player.appearance.outfit;
export const newVersus = () => ({ kills: { militar: 0, malandro: 0 }, seen: new Set(), out: new Set(), gone: new Set(), credit: new Map() });
/** Un tiro de `me` a `foe`. Devuelve lo que se le avisa al herido, o null si no vale */
export function versusHit(vs, me, foe, msg, now = Date.now()) {
  const gun = Object.hasOwn(HITS, msg.w) ? HITS[msg.w] : null;
  if (!gun || vs.over || !foe || foe === me || sideOf(foe) === sideOf(me)) return null;
  const a = me.player;
  const b = foe.player;
  // Ni desde el suelo o el paracaídas, ni a quien ya cayó
  if (a.hp <= 1 || b.hp <= 1 || a.parachuting || b.parachuting) return null;
  if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > gun[2] + LAG_METERS) return null;
  const key = `${a.id}>${b.id}>${msg.w}`;
  const last = vs.credit.get(key) ?? { ms: LAG_MS + gun[1], at: now };
  const ms = Math.min(LAG_MS + gun[1], last.ms + now - last.at);
  if (ms < gun[1]) return null;
  vs.credit.set(key, { ms: ms - gun[1], at: now });
  const dmg = Math.round(num(msg.dmg, 0, gun[0]));
  if (!dmg) return null;
  const head = Boolean(msg.head);
  foe.lastHit = { by: a.id, name: a.name, side: sideOf(me), w: msg.w, head, at: now };
  return { type: 'vs_hit', by: a.id, dmg, head, f: [a.x, a.y + 1.3, a.z] };
}

/** Cayó: la baja es de quien le dio hace poco */
export function versusFell(vs, e, now = Date.now()) {
  const h = e.lastHit && now - e.lastHit.at < CREDIT_MS ? e.lastHit : null;
  e.lastHit = null;
  if (h) vs.kills[h.side] += 1;
  return { type: 'vs_down', id: e.player.id, name: e.player.name, by: h?.by ?? '', byName: h?.name ?? '', w: h?.w ?? '', head: Boolean(h?.head), kills: vs.kills };
}

/** `entries`: quienes siguen conectados a esta partida. Devuelve el aviso final cuando un bando se queda sin nadie */
export function versusEnd(vs, entries) {
  if (vs.over) return null;
  const left = new Set();
  for (const e of entries) {
    vs.seen.add(sideOf(e));
    if (!vs.out.has(e.player.id)) left.add(sideOf(e));
  }
  // Antes de que llegue el otro bando nadie ha ganado
  if (left.size > 1 || (left.size === 1 && vs.seen.size < 2)) return null;
  vs.over = true;
  return { type: 'vs_end', win: [...left][0] ?? '', kills: vs.kills };
}

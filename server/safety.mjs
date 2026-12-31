// Reglas para que el online sea apto para niños. Sirve igual en WebSocket y en Netlify Functions.
const JERSEYS = ['celeste10', 'rojinegro', 'azulgrana', 'blanca', 'marino', 'amarillo_negro', 'mostaza_rayas', 'tactico', 'vino', 'fucsia', 'lila'];
/** Los mismos de TEAM_COLORS en src/config/constants.ts */
export const COLORS = ['#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a855f7', '#f8fafc', '#3b6cff', '#b08968'];
const HAIRS = ['fade', 'taper', 'curly', 'blonde', 'bangs', 'cap', 'long_wavy', 'ponytail', 'pigtails'];
const BLOCKED = ['puta', 'puto', 'verga', 'mierda', 'marica', 'maricon', 'pendej', 'cabron', 'culo', 'pene', 'vagina', 'sexo', 'porno', 'nazi', 'fuck', 'shit', 'bitch', 'dick', 'concha', 'chucha', 'hijueput', 'malpari'];

/** Id de arma o bomba: el celular que no lo conoce lo ignora */
export const safeId = (v) => (typeof v === 'string' && /^[a-z][a-z0-9_]{1,23}$/.test(v) && !(v in {}) ? v : '');

const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const hex = (v, def) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : def);
export const num = (v, min, max, def = 0) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : def);

/** Solo letras, números y _ ; sin teléfonos ni groserías */
export function safeName(raw) {
  const name = String(raw ?? '').normalize('NFC').replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const flat = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/[^a-z]/g, '')
    .replace(/vergara|penelope/g, ''); // apellido y nombre reales que chocan con la lista
  const digits = name.replace(/\D/g, '').length;
  if (!name || digits > 5 || BLOCKED.some((w) => flat.includes(w))) return 'Jugador';
  return name;
}

export function safeAppearance(a) {
  return {
    name: safeName(a?.name),
    outfit: oneOf(a?.outfit, ['militar', 'malandro'], 'militar'),
    tone: Math.round(num(a?.tone, 0, 3)),
    color: oneOf(a?.color, COLORS, COLORS[0]),
    face: oneOf(a?.face, ['sonrisa', 'serio', 'estrella', 'guino'], 'serio'),
    hairColor: hex(a?.hairColor, '#18181b'),
    // Ropa de la versión anterior: la web publicada la sigue pidiendo mientras se cambia
    jersey: oneOf(a?.jersey, JERSEYS, 'azulgrana'),
    hair: oneOf(a?.hair, HAIRS, 'fade'),
    build: oneOf(a?.build, ['compact', 'normal', 'tall'], 'normal'),
    glasses: oneOf(a?.glasses, ['none', 'pink', 'dark', 'cyan'], 'none'),
    skin: hex(a?.skin, '#d6a17c'),
    pants: hex(a?.pants, '#1e293b'),
    shoes: hex(a?.shoes, '#ef4444'),
    pack: oneOf(a?.pack, ['none', 'drone_pack', 'tactical_bag'], 'none'),
  };
}

const LABELS = [
  'Salida del Callejón Chambers', 'La 20 y Chambers', 'La 19 y Jaime Puig Arosemena', 'Patio de la Cuadra',
  'La 19 y Chambers', 'Cancha del Barrio', // mapa anterior: así el mismo servidor atiende las dos versiones
];
const EVENTS = new Set(['desplegó su dron educativo', 'completó todas las misiones del barrio', ...LABELS.map((l) => `completó ${l}`)]);
/** Solo pasan los avisos que genera el propio juego; nunca texto escrito por alguien. */
export const safeEvent = (t) => (EVENTS.has(t) ? t : null);

import {
  BodyBuildId,
  CharacterAppearance,
  FaceStyleId,
  GlassesStyleId,
  HairStyleId,
  OutfitId,
  PackStyleId,
  ThrowableType,
  WeaponDef,
  WeaponId,
} from '../types/game';

export const MAP_HALF_SIZE = 86;
/** Ruta del avión [x, z]: pasa sobre el callejón y la zona A, la de tu equipo */
export const PLANE_FROM: [number, number] = [-84, -14];
export const PLANE_TO: [number, number] = [60, -50];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  m4_suburbio: {
    id: 'm4_suburbio',
    name: 'M4-Suburbio',
    category: 'AR',
    damage: 24,
    headshotDamage: 54,
    fireRate: 0.13,
    magSize: 30,
    pellets: 1,
    spread: 0.014,
    range: 78,
    adsFov: 44,
    reloadTime: 1.7,
    falloff: 38,
    recoil: 0.018,
    color: '#38bdf8',
  },
  ak_chambers: {
    id: 'ak_chambers',
    name: 'AK-Chambers',
    category: 'AR',
    damage: 31,
    headshotDamage: 72,
    fireRate: 0.16,
    magSize: 30,
    pellets: 1,
    spread: 0.022,
    range: 82,
    adsFov: 44,
    reloadTime: 2.1,
    falloff: 42,
    recoil: 0.028,
    color: '#f97316',
  },
  mp40_barrio: {
    id: 'mp40_barrio',
    name: 'MP40-Barrio',
    category: 'SMG',
    damage: 18,
    headshotDamage: 40,
    fireRate: 0.085,
    magSize: 32,
    pellets: 1,
    spread: 0.026,
    range: 52,
    adsFov: 50,
    reloadTime: 1.5,
    falloff: 16,
    recoil: 0.014,
    color: '#facc15',
  },
  m1887_20: {
    id: 'm1887_20',
    name: 'M1887-La20',
    category: 'SG',
    damage: 19,
    headshotDamage: 32,
    fireRate: 0.58,
    magSize: 6,
    pellets: 5,
    spread: 0.088,
    range: 34,
    adsFov: 54,
    reloadTime: 2.3,
    falloff: 9,
    recoil: 0.045,
    color: '#ef4444',
  },
  awm_estero: {
    id: 'awm_estero',
    name: 'AWM-Estero',
    category: 'SR',
    damage: 88,
    headshotDamage: 190,
    fireRate: 1.25,
    magSize: 5,
    pellets: 1,
    spread: 0.075,
    range: 170,
    adsFov: 40,
    scopeFovs: [18.1, 9.1],
    reloadTime: 2.6,
    falloff: 170,
    recoil: 0.055,
    color: '#22c55e',
  },
  rompelatas: {
    id: 'rompelatas',
    name: 'Rompelatas',
    category: 'RL',
    damage: 0, // nunca lastima a una persona
    headshotDamage: 0,
    fireRate: 0.8,
    magSize: 1,
    pellets: 0,
    spread: 0,
    range: 110,
    adsFov: 42,
    reloadTime: 2.4,
    falloff: 110,
    recoil: 0.05,
    color: '#ff8a1f',
  },
  // Muchas balas y poca puntería: para cubrir a tu equipo
  aguacero: {
    id: 'aguacero', name: 'Aguacero', category: 'LMG', damage: 22, headshotDamage: 44, fireRate: 0.1, magSize: 75, pellets: 1,
    spread: 0.032, range: 80, adsFov: 46, reloadTime: 4.2, falloff: 40, recoil: 0.022, color: '#84a34b',
  },
  // Pocas balas, pega duro de cerca y recarga rápido
  centella: {
    id: 'centella', name: 'Centella', category: 'HG', damage: 46, headshotDamage: 104, fireRate: 0.34, magSize: 7, pellets: 1,
    spread: 0.016, range: 46, adsFov: 48, reloadTime: 1.4, falloff: 18, recoil: 0.04, color: '#cbd5e1',
  },
  // Entre rifle y francotirador: mira de 4×, tiro a tiro
  manglar: {
    id: 'manglar', name: 'Manglar', category: 'DMR', damage: 48, headshotDamage: 112, fireRate: 0.38, magSize: 10, pellets: 1,
    spread: 0.05, range: 140, adsFov: 40, scopeFovs: [18.1], reloadTime: 2.2, falloff: 90, recoil: 0.035, color: '#b9793f',
  },
  // Siempre contigo: no gasta balas y con él en la mano corres más
  cuchillo: {
    id: 'cuchillo', name: 'Cuchillo', category: 'ME', damage: 55, headshotDamage: 80, fireRate: 0.55, magSize: 1, pellets: 1,
    spread: 0, range: 2.6, adsFov: 55, reloadTime: 0.1, falloff: 2.6, recoil: 0, color: '#e2e8f0',
  },
};

export const THROWABLES: Record<ThrowableType, { icon: string; name: string; max: number }> = {
  granada: { icon: 'bomb', name: 'Granada', max: 4 },
  cegadora: { icon: 'flash', name: 'Cegadora', max: 3 },
  humo: { icon: 'smoke', name: 'Humo', max: 4 },
  globo: { icon: 'drop', name: 'Globo de agua', max: 6 },
  pintura: { icon: 'paint', name: 'Bomba de pintura', max: 4 },
};
export const THROWABLE_ORDER: readonly ThrowableType[] = ['granada', 'cegadora', 'humo', 'globo', 'pintura'];

/** Chalecos por nivel: resistencia y parte del daño que absorben */
export const ARMOR = [
  { name: 'Sin chaleco', max: 0, absorb: 0, color: '#64748b' },
  { name: 'Chaleco Nv.1', max: 50, absorb: 0.45, color: '#38bdf8' },
  { name: 'Chaleco Nv.2', max: 75, absorb: 0.58, color: '#a855f7' },
  { name: 'Chaleco Nv.3', max: 100, absorb: 0.7, color: '#facc15' },
] as const;

/** Colores propios de los chicos. Ni rojo ni verde: esos dicen quién es rival y quién aliado de la computadora */
export const TEAM_COLORS = ['#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a855f7', '#f8fafc', '#3b6cff', '#b08968'];
export const ALLY_COLOR = '#22c55e';
export const RIVAL_COLOR = '#ef4444';

export const BOT_PROFILES: CharacterAppearance[] = [
  { name: 'Santi_20', outfit: 'militar', tone: 0, color: RIVAL_COLOR, hair: 'fade', build: 'normal', glasses: 'none', skin: '#d6a17c', pack: 'drone_pack' },
  { name: 'Camila_GYE', outfit: 'malandro', tone: 1, color: RIVAL_COLOR, hair: 'long_wavy', build: 'compact', glasses: 'pink', skin: '#d6a17c', pack: 'drone_pack' },
  { name: 'Mateo_EC', outfit: 'militar', tone: 2, color: RIVAL_COLOR, hair: 'taper', build: 'tall', glasses: 'none', skin: '#bc835a', pack: 'tactical_bag' },
  { name: 'Leo_Chambers', outfit: 'malandro', tone: 0, color: RIVAL_COLOR, hair: 'blonde', build: 'compact', glasses: 'none', skin: '#e8be9e', pack: 'drone_pack' },
  { name: 'Vale_Suburbio', outfit: 'militar', tone: 3, color: RIVAL_COLOR, hair: 'ponytail', build: 'normal', glasses: 'cyan', skin: '#bc835a', pack: 'drone_pack' },
  { name: 'Dilan_19', outfit: 'malandro', tone: 2, color: RIVAL_COLOR, hair: 'curly', build: 'normal', glasses: 'none', skin: '#99633e', pack: 'tactical_bag' },
  { name: 'Sofi_Estero', outfit: 'militar', tone: 1, color: RIVAL_COLOR, hair: 'pigtails', build: 'compact', glasses: 'pink', skin: '#e8be9e', pack: 'drone_pack' },
  { name: 'Cris_GYE', outfit: 'malandro', tone: 0, color: RIVAL_COLOR, hair: 'fade', build: 'normal', glasses: 'dark', skin: '#bc835a', pack: 'tactical_bag' },
  { name: 'Kevin_La20', outfit: 'militar', tone: 0, color: RIVAL_COLOR, hair: 'bangs', build: 'normal', glasses: 'none', skin: '#d6a17c', pack: 'drone_pack' },
  { name: 'Jostin_Sur', outfit: 'malandro', tone: 3, color: RIVAL_COLOR, hair: 'cap', build: 'compact', glasses: 'none', skin: '#99633e', pack: 'tactical_bag' },
  { name: 'Majo_20', outfit: 'militar', tone: 2, color: RIVAL_COLOR, hair: 'long_wavy', build: 'normal', glasses: 'none', skin: '#d6a17c', pack: 'drone_pack' },
];

export interface SwatchOption<T extends string> {
  id: T;
  label: string;
  color: string;
  accent?: string;
}

export const TONE_OPTIONS: Record<OutfitId, SwatchOption<string>[]> = {
  militar: [
    { id: '0', label: 'Selva', color: '#66703f', accent: '#3f4a2a' },
    { id: '1', label: 'Desierto', color: '#b39b6d', accent: '#8c7449' },
    { id: '2', label: 'Ciudad', color: '#7d858b', accent: '#585f66' },
    { id: '3', label: 'Noche', color: '#3d4a5c', accent: '#1b222d' },
  ],
  malandro: [
    { id: '0', label: 'Azul noche', color: '#262b40' },
    { id: '1', label: 'Negro', color: '#25262a' },
    { id: '2', label: 'Gris', color: '#5a606b' },
    { id: '3', label: 'Arena', color: '#8a7a62' },
  ],
};

export const COLOR_OPTIONS: SwatchOption<string>[] = ['Amarillo', 'Celeste', 'Rosado', 'Naranja', 'Morado', 'Blanco', 'Azul', 'Café'].map((label, i) => ({
  id: TEAM_COLORS[i], label, color: TEAM_COLORS[i],
}));

export const HAIR_OPTIONS: SwatchOption<HairStyleId>[] = [
  { id: 'fade', label: 'Corto', color: '#1a1a1a' },
  { id: 'curly', label: 'Rizado', color: '#1f1916' },
  { id: 'bangs', label: 'Lacio Fleco', color: '#111827' },
  { id: 'cap', label: 'Gorra', color: '#0f172a', accent: '#38bdf8' },
  { id: 'long_wavy', label: 'Largo Suelto', color: '#291d18', accent: '#ec4899' },
  { id: 'ponytail', label: 'Coleta Alta', color: '#1c1917', accent: '#f43f5e' },
  { id: 'pigtails', label: 'Dos Coletas', color: '#3b2418', accent: '#a855f7' },
];

export const BUILD_OPTIONS: SwatchOption<BodyBuildId>[] = [
  { id: 'compact', label: 'Ágil / Pequeño', color: '#38bdf8' },
  { id: 'normal', label: 'Estándar', color: '#22c55e' },
  { id: 'tall', label: 'Alto / Fuerte', color: '#eab308' },
];

export const GLASSES_OPTIONS: SwatchOption<GlassesStyleId>[] = [
  { id: 'none', label: 'Sin Lentes', color: '#334155' },
  { id: 'pink', label: 'Lentes Rosados', color: '#f9a8d4', accent: '#fce7f3' },
  { id: 'dark', label: 'Lentes Tácticos', color: '#0f172a', accent: '#475569' },
  { id: 'cyan', label: 'Lentes Celestes', color: '#38bdf8', accent: '#e0f2fe' },
];

export const SKIN_OPTIONS: SwatchOption<string>[] = [
  { id: '#e8be9e', label: 'Claro', color: '#e8be9e' },
  { id: '#d6a17c', label: 'Trigueño', color: '#d6a17c' },
  { id: '#bc835a', label: 'Canela', color: '#bc835a' },
  { id: '#99633e', label: 'Moreno', color: '#99633e' },
  { id: '#6f4528', label: 'Oscuro', color: '#6f4528' },
];

export const PACK_OPTIONS: SwatchOption<PackStyleId>[] = [
  { id: 'drone_pack', label: 'Mochila Pequeña', color: '#38bdf8' },
  { id: 'tactical_bag', label: 'Mochila Grande', color: '#4b5563' },
  { id: 'none', label: 'Sin Mochila', color: '#94a3b8' },
];

export const FACE_OPTIONS: SwatchOption<FaceStyleId>[] = [
  { id: 'sonrisa', label: '😄 Sonrisa Barrio', color: '#facc15' },
  { id: 'serio', label: '😎 Pro Táctico', color: '#38bdf8' },
  { id: 'estrella', label: '🤩 Súper Hype', color: '#f472b6' },
  { id: 'guino', label: '😉 Guiño Crack', color: '#22c55e' },
];

export const HAIR_COLOR_OPTIONS: SwatchOption<string>[] = [
  { id: '#18181b', label: 'Negro', color: '#18181b' },
  { id: '#452617', label: 'Castaño', color: '#452617' },
  { id: '#d97706', label: 'Rubio Dorado', color: '#d97706' },
  { id: '#dc2626', label: 'Rojo Fuego', color: '#dc2626' },
  { id: '#0284c7', label: 'Azul Eléctrico', color: '#0284c7' },
  { id: '#db2777', label: 'Fucsia Neón', color: '#db2777' },
  { id: '#e2e8f0', label: 'Plateado', color: '#e2e8f0' },
];

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  /** Un número por celular: quien no cambia su apodo también se distingue en la sala */
  name: `Jugador_${1000 + Math.floor(Math.random() * 9000)}`,
  outfit: 'militar',
  tone: 0,
  color: TEAM_COLORS[Math.floor(Math.random() * TEAM_COLORS.length)],
  hair: 'bangs',
  hairColor: '#18181b',
  face: 'serio',
  build: 'normal',
  glasses: 'none',
  skin: '#d6a17c',
  pack: 'drone_pack',
};

export const STORAGE_KEY_APPEARANCE = 'suburb_city_appearance_v1';
export const STORAGE_KEY_WARDROBE = 'suburb_city_wardrobe_v1';
export const STORAGE_KEY_DIFFICULTY = 'suburb_city_difficulty_v1';

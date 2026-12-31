import {
  BodyBuildId,
  CharacterAppearance,
  FaceStyleId,
  GlassesStyleId,
  HairStyleId,
  JerseyId,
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
};

export const THROWABLES: Record<ThrowableType, { icon: string; name: string; max: number }> = {
  granada: { icon: '💣', name: 'Granada', max: 4 },
  cegadora: { icon: '🔆', name: 'Cegadora', max: 3 },
  humo: { icon: '💨', name: 'Humo', max: 4 },
  globo: { icon: '🎈', name: 'Globo de agua', max: 6 },
  pintura: { icon: '🎨', name: 'Bomba de pintura', max: 4 },
};
export const THROWABLE_ORDER: readonly ThrowableType[] = ['granada', 'cegadora', 'humo', 'globo', 'pintura'];

/** Chalecos por nivel: resistencia y parte del daño que absorben */
export const ARMOR = [
  { name: 'Sin chaleco', max: 0, absorb: 0, color: '#64748b' },
  { name: 'Chaleco Nv.1', max: 50, absorb: 0.45, color: '#38bdf8' },
  { name: 'Chaleco Nv.2', max: 75, absorb: 0.58, color: '#a855f7' },
  { name: 'Chaleco Nv.3', max: 100, absorb: 0.7, color: '#facc15' },
] as const;

export const BOT_PROFILES: CharacterAppearance[] = [
  { name: 'Santi_20', jersey: 'celeste10', hair: 'fade', build: 'normal', glasses: 'none', skin: '#d6a17c', pants: '#eab308', shoes: '#111827', pack: 'drone_pack' },
  { name: 'Camila_GYE', jersey: 'vino', hair: 'long_wavy', build: 'compact', glasses: 'pink', skin: '#d6a17c', pants: '#1d4ed8', shoes: '#f472b6', pack: 'drone_pack' },
  { name: 'Mateo_EC', jersey: 'amarillo_negro', hair: 'taper', build: 'tall', glasses: 'none', skin: '#bc835a', pants: '#1e293b', shoes: '#111827', pack: 'tactical_bag' },
  { name: 'Leo_Chambers', jersey: 'rojinegro', hair: 'blonde', build: 'compact', glasses: 'none', skin: '#e8be9e', pants: '#1e293b', shoes: '#ef4444', pack: 'drone_pack' },
  { name: 'Vale_Suburbio', jersey: 'fucsia', hair: 'ponytail', build: 'normal', glasses: 'cyan', skin: '#bc835a', pants: '#1e293b', shoes: '#f8fafc', pack: 'drone_pack' },
  { name: 'Dilan_19', jersey: 'marino', hair: 'curly', build: 'normal', glasses: 'none', skin: '#99633e', pants: '#365314', shoes: '#111827', pack: 'tactical_bag' },
  { name: 'Sofi_Estero', jersey: 'lila', hair: 'pigtails', build: 'compact', glasses: 'pink', skin: '#e8be9e', pants: '#be185d', shoes: '#f8fafc', pack: 'drone_pack' },
  { name: 'Cris_GYE', jersey: 'blanca', hair: 'fade', build: 'normal', glasses: 'dark', skin: '#bc835a', pants: '#365314', shoes: '#facc15', pack: 'tactical_bag' },
  { name: 'Kevin_La20', jersey: 'azulgrana', hair: 'bangs', build: 'normal', glasses: 'none', skin: '#d6a17c', pants: '#1e293b', shoes: '#ef4444', pack: 'drone_pack' },
  { name: 'Jostin_Sur', jersey: 'mostaza_rayas', hair: 'cap', build: 'compact', glasses: 'none', skin: '#99633e', pants: '#78716c', shoes: '#111827', pack: 'tactical_bag' },
  { name: 'Majo_20', jersey: 'celeste10', hair: 'long_wavy', build: 'normal', glasses: 'none', skin: '#d6a17c', pants: '#1e293b', shoes: '#f472b6', pack: 'drone_pack' },
];

export interface SwatchOption<T extends string> {
  id: T;
  label: string;
  color: string;
  accent?: string;
}

export const JERSEY_OPTIONS: SwatchOption<JerseyId>[] = [
  { id: 'celeste10', label: 'Celeste #10', color: '#38bdf8', accent: '#ffffff' },
  { id: 'azulgrana', label: 'Azul y Rojo', color: '#dc2626', accent: '#1d4ed8' },
  { id: 'rojinegro', label: 'Rayas Rojo/Negro', color: '#ef4444', accent: '#111827' },
  { id: 'blanca', label: 'Blanca Barrio', color: '#f8fafc', accent: '#b91c1c' },
  { id: 'marino', label: 'Azul Marino', color: '#1e3a8a', accent: '#7f1d1d' },
  { id: 'amarillo_negro', label: 'Amarillo y Negro', color: '#eab308', accent: '#111827' },
  { id: 'mostaza_rayas', label: 'Mostaza Rayas', color: '#ca8a04', accent: '#854d0e' },
  { id: 'vino', label: 'Vino Urbana', color: '#9f1239', accent: '#fda4af' },
  { id: 'fucsia', label: 'Fucsia Deportiva', color: '#ec4899', accent: '#f8fafc' },
  { id: 'lila', label: 'Lila Barrio', color: '#a855f7', accent: '#f5d0fe' },
  { id: 'tactico', label: 'Arquero', color: '#a3e635', accent: '#14532d' },
];

export const HAIR_OPTIONS: SwatchOption<HairStyleId>[] = [
  { id: 'fade', label: 'Fade Corto', color: '#1a1a1a' },
  { id: 'taper', label: 'Corte Taper Cuadrado', color: '#0f172a', accent: '#475569' },
  { id: 'curly', label: 'Rizado', color: '#1f1916' },
  { id: 'blonde', label: 'Rubio Dorado', color: '#d97706' },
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

export const PANTS_OPTIONS: SwatchOption<string>[] = [
  { id: '#365314', label: 'Oliva', color: '#365314' },
  { id: '#1e293b', label: 'Negro', color: '#1e293b' },
  { id: '#eab308', label: 'Amarillo', color: '#eab308' },
  { id: '#1d4ed8', label: 'Azul', color: '#1d4ed8' },
  { id: '#be185d', label: 'Rosado', color: '#be185d' },
  { id: '#78716c', label: 'Gris', color: '#78716c' },
];

export const SHOES_OPTIONS: SwatchOption<string>[] = [
  { id: '#ef4444', label: 'Rojo', color: '#ef4444' },
  { id: '#111827', label: 'Negro', color: '#111827' },
  { id: '#f8fafc', label: 'Blanco', color: '#f8fafc' },
  { id: '#f472b6', label: 'Rosado', color: '#f472b6' },
  { id: '#facc15', label: 'Amarillo', color: '#facc15' },
];

export const PACK_OPTIONS: SwatchOption<PackStyleId>[] = [
  { id: 'drone_pack', label: 'Mochila Dron', color: '#38bdf8' },
  { id: 'tactical_bag', label: 'Mochila Táctica', color: '#4b5563' },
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

export interface CharacterPreset {
  id: string;
  label: string;
  tag: string;
  data: Omit<CharacterAppearance, 'name'>;
}

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  /** Un número por celular: quien no cambia su apodo también se distingue en la sala */
  name: `Jugador_${1000 + Math.floor(Math.random() * 9000)}`,
  jersey: 'azulgrana',
  hair: 'bangs',
  hairColor: '#18181b',
  face: 'sonrisa',
  build: 'normal',
  glasses: 'none',
  skin: '#d6a17c',
  pants: '#1e293b',
  shoes: '#ef4444',
  pack: 'drone_pack',
};

export const PRESET_BOY: Omit<CharacterAppearance, 'name'> = {
  jersey: 'amarillo_negro',
  hair: 'taper',
  hairColor: '#18181b',
  face: 'serio',
  build: 'tall',
  glasses: 'none',
  skin: '#bc835a',
  pants: '#1e293b',
  shoes: '#111827',
  pack: 'drone_pack',
};

export const PRESET_GIRL: Omit<CharacterAppearance, 'name'> = {
  jersey: 'vino',
  hair: 'long_wavy',
  hairColor: '#452617',
  face: 'sonrisa',
  build: 'compact',
  glasses: 'pink',
  skin: '#d6a17c',
  pants: '#1d4ed8',
  shoes: '#f472b6',
  pack: 'drone_pack',
};

export const BARRIO_PRESETS: CharacterPreset[] = [
  { id: 'boy', label: 'Chico 20', tag: 'BARRIO', data: PRESET_BOY },
  { id: 'girl', label: 'Chica GYE', tag: 'BARRIO', data: PRESET_GIRL },
  {
    id: 'el10',
    label: 'El 10',
    tag: 'CRACK',
    data: {
      jersey: 'celeste10',
      hair: 'fade',
      hairColor: '#d97706',
      face: 'estrella',
      build: 'normal',
      glasses: 'cyan',
      skin: '#d6a17c',
      pants: '#eab308',
      shoes: '#f8fafc',
      pack: 'drone_pack',
    },
  },
  {
    id: 'tactico',
    label: 'Pro Chambers',
    tag: 'ÉLITE',
    data: {
      jersey: 'tactico',
      hair: 'cap',
      hairColor: '#18181b',
      face: 'serio',
      build: 'tall',
      glasses: 'dark',
      skin: '#99633e',
      pants: '#365314',
      shoes: '#111827',
      pack: 'tactical_bag',
    },
  },
  {
    id: 'neon',
    label: 'Estrella Neón',
    tag: 'PRO',
    data: {
      jersey: 'fucsia',
      hair: 'ponytail',
      hairColor: '#db2777',
      face: 'guino',
      build: 'normal',
      glasses: 'pink',
      skin: '#e8be9e',
      pants: '#1e293b',
      shoes: '#facc15',
      pack: 'drone_pack',
    },
  },
  {
    id: 'callejon',
    label: 'Leyenda 19',
    tag: 'URBANO',
    data: {
      jersey: 'rojinegro',
      hair: 'curly',
      hairColor: '#dc2626',
      face: 'guino',
      build: 'compact',
      glasses: 'dark',
      skin: '#bc835a',
      pants: '#1e293b',
      shoes: '#ef4444',
      pack: 'tactical_bag',
    },
  },
];

export const STORAGE_KEY_APPEARANCE = 'suburb_city_appearance_v1';
export const STORAGE_KEY_WARDROBE = 'suburb_city_wardrobe_v1';
export const STORAGE_KEY_DIFFICULTY = 'suburb_city_difficulty_v1';

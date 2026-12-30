import {
  BodyBuildId,
  CharacterAppearance,
  GlassesStyleId,
  HairStyleId,
  JerseyId,
  PackStyleId,
  WeaponDef,
  WeaponId,
} from '../types/game';

export const MAP_HALF_SIZE = 96;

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
    recoil: 0.014,
    color: '#facc15',
  },
  m1887_20: {
    id: 'm1887_20',
    name: 'M1887-La20',
    category: 'SG',
    damage: 17,
    headshotDamage: 32,
    fireRate: 0.58,
    magSize: 6,
    pellets: 5,
    spread: 0.068,
    range: 34,
    adsFov: 54,
    recoil: 0.045,
    color: '#ef4444',
  },
  awm_estero: {
    id: 'awm_estero',
    name: 'AWM-Estero',
    category: 'SR',
    damage: 78,
    headshotDamage: 150,
    fireRate: 0.95,
    magSize: 5,
    pellets: 1,
    spread: 0.002,
    range: 130,
    adsFov: 24,
    recoil: 0.055,
    color: '#22c55e',
  },
};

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
  { id: 'tactico', label: 'Chaleco Táctico', color: '#3f5a36', accent: '#1f2937' },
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

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  name: 'Jugador_20',
  jersey: 'azulgrana',
  hair: 'bangs',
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
  build: 'compact',
  glasses: 'pink',
  skin: '#d6a17c',
  pants: '#1d4ed8',
  shoes: '#f472b6',
  pack: 'drone_pack',
};

export const STORAGE_KEY_APPEARANCE = 'suburb_city_appearance_v1';

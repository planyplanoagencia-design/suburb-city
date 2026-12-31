export type GameMode = 'squad' | 'solo';
export type QualityPreset = 'low' | 'medium' | 'high';
export type Difficulty = 'facil' | 'dificil' | 'leyenda';

/** Los dos tipos de jugador. Solo cambia el traje: todos los chicos van en el mismo equipo */
export type OutfitId = 'militar' | 'malandro';

export type HairStyleId =
  | 'fade'
  | 'taper'
  | 'curly'
  | 'blonde'
  | 'bangs'
  | 'cap'
  | 'long_wavy'
  | 'ponytail'
  | 'pigtails';

export type BodyBuildId = 'compact' | 'normal' | 'tall';
export type GlassesStyleId = 'none' | 'pink' | 'dark' | 'cyan';
export type PackStyleId = 'none' | 'drone_pack' | 'tactical_bag';
export type FaceStyleId = 'sonrisa' | 'serio' | 'estrella' | 'guino';

export interface CharacterAppearance {
  name: string;
  outfit: OutfitId;
  /** Tela del traje, de 0 a 3 */
  tone: number;
  /** Color propio: brazaletes, mochila, paracaídas, nombre y punto en el mapa */
  color: string;
  hair: HairStyleId;
  hairColor?: string;
  face?: FaceStyleId;
  build: BodyBuildId;
  glasses: GlassesStyleId;
  skin: string;
  pack: PackStyleId;
}

export interface MatchSettings {
  mode: GameMode;
  roomCode: string;
  quality: QualityPreset;
  /** Sin valor se juega en 'dificil' */
  difficulty?: Difficulty;
  appearance: CharacterAppearance;
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag?: string;
}

/** Superficie caminable elevada: techos, terrazas, puentes o rampas de escalera */
export interface WalkableSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Altura fija si no es rampa */
  y: number;
  /** Si es escalera/rampa, interpola entre yMin y yMax a lo largo del eje */
  rampAxis?: 'x' | 'z';
  rampMinY?: number;
  rampMaxY?: number;
  /** Dirección positiva (+1) o negativa (-1) en que sube la rampa */
  rampDir?: 1 | -1;
  /** Trampolín: velocidad con la que lanza hacia arriba al pisarlo */
  launch?: number;
}

/** Cable para deslizarse; las alturas son las de los pies al agarrarse y al llegar */
export interface Zipline {
  a: [number, number, number];
  b: [number, number, number];
}

export type WeaponId = 'm4_suburbio' | 'ak_chambers' | 'mp40_barrio' | 'm1887_20' | 'awm_estero' | 'rompelatas' | 'aguacero' | 'centella' | 'manglar' | 'cuchillo';
/** Las que disparan balas (el Rompelatas solo rompe vehículos; el cuchillo es de cerca) */
export type GunId = Exclude<WeaponId, 'rompelatas' | 'cuchillo'>;

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: 'AR' | 'SMG' | 'SG' | 'SR' | 'RL' | 'LMG' | 'HG' | 'DMR' | 'ME';
  damage: number;
  headshotDamage: number;
  fireRate: number; // segundos entre disparos
  magSize: number;
  pellets: number;
  spread: number;
  range: number;
  adsFov: number;
  /** Aumentos de la mira telescópica (campo de visión en grados); solo francotirador */
  scopeFovs?: readonly number[];
  /** Segundos que tarda en recargar */
  reloadTime: number;
  /** Desde esta distancia (m) el daño baja hasta la mitad al llegar a `range` */
  falloff: number;
  recoil: number;
  color: string;
}

export interface WeaponSlot {
  def: WeaponDef;
  magAmmo: number;
  /** Munición propia que no sale de la reserva común (cohetes) */
  spare?: number;
}

export type LootType = 'weapon' | 'ammo' | 'medkit' | 'shield' | 'bag' | 'gloo' | 'helmet' | 'bombs';

export interface LootItem {
  id: string;
  type: LootType;
  label: string;
  amount: number;
  weaponId?: WeaponId;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export type ThrowableType = 'granada' | 'cegadora' | 'humo' | 'globo' | 'pintura';

export interface PlayerInventory {
  /** Dos armas y el cuchillo, que siempre va contigo */
  slots: [WeaponSlot, WeaponSlot | null, WeaponSlot];
  activeSlot: 0 | 1 | 2;
  reserveAmmo: number;
  medkits: number;
  glooWalls: number;
  bagLevel: number;
  maxAmmoCapacity: number;
  throwables: Record<ThrowableType, number>;
  activeThrowable: ThrowableType;
}

export interface PlayerVitals {
  hp: number;
  maxHp: number;
  /** Resistencia que le queda al chaleco */
  shield: number;
  maxShield: number;
  /** 0 sin chaleco, 1 azul, 2 morado, 3 dorado */
  armorLevel: number;
  /** 0 sin casco, 1 o 2 */
  helmetLevel: number;
}

export interface SafeZoneState {
  phase: number;
  centerX: number;
  centerZ: number;
  currentRadius: number;
  /** Centro del círculo siguiente */
  nextX: number;
  nextZ: number;
  targetRadius: number;
  timeRemaining: number;
  shrinking: boolean;
}

export interface MissionTarget {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  completed: boolean;
  kind: 'beacon' | 'drone_target';
}

export interface MissionState {
  step: number;
  totalSteps: number;
  title: string;
  detail: string;
  completed: boolean;
  targetsCompleted: number;
  targetsTotal: number;
}

export interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  timeLeft: number;
}

export interface PoiLabel {
  name: string;
  x: number;
  z: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  mode: GameMode;
  appearance: CharacterAppearance;
  x: number;
  y: number;
  z: number;
  rotY: number;
  parachuting: boolean;
  crouching: boolean;
  moving: boolean;
  /** Herido en el suelo, esperando que lo levanten */
  down?: boolean;
  aiming?: boolean;
  /** Colgado del cable */
  zip?: boolean;
  /** Hacia dónde apunta en vertical, en radianes; positivo, abajo */
  pitch?: number;
  /** 0 terminó, 1 fuera de juego por ahora (herido o volviendo por el cable) */
  hp: number;
  score: number;
  /** Nivel de armadura 0-3 y arma en mano, para dibujarlas en los demás celulares */
  arm?: number;
  w?: string;
  lastSeen: number;
}

export interface NetJoinMessage {
  type: 'join';
  roomCode: string;
  mode: GameMode;
  appearance: CharacterAppearance;
  difficulty?: string;
}

export interface NetStateMessage {
  type: 'state';
  x: number;
  y: number;
  z: number;
  rotY: number;
  parachuting: boolean;
  crouching: boolean;
  moving: boolean;
  down: boolean;
  aiming: boolean;
  zip: boolean;
  pitch: number;
  hp: number;
  score: number;
  arm?: number;
  w?: string;
}

export interface NetPingMessage {
  type: 'mission_event';
  text: string;
}

export type ClientToServerMessage = NetJoinMessage | NetStateMessage | NetPingMessage;

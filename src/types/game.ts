export type GameMode = 'squad' | 'solo';
export type QualityPreset = 'low' | 'medium' | 'high';

export type JerseyId =
  | 'celeste10'
  | 'rojinegro'
  | 'azulgrana'
  | 'blanca'
  | 'marino'
  | 'amarillo_negro'
  | 'mostaza_rayas'
  | 'tactico'
  | 'vino'
  | 'fucsia'
  | 'lila';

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
  jersey: JerseyId;
  hair: HairStyleId;
  hairColor?: string;
  face?: FaceStyleId;
  build: BodyBuildId;
  glasses: GlassesStyleId;
  skin: string;
  pants: string;
  shoes: string;
  pack: PackStyleId;
}

export interface MatchSettings {
  mode: GameMode;
  roomCode: string;
  quality: QualityPreset;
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
}

export type WeaponId = 'm4_suburbio' | 'ak_chambers' | 'mp40_barrio' | 'm1887_20' | 'awm_estero';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: 'AR' | 'SMG' | 'SG' | 'SR';
  damage: number;
  headshotDamage: number;
  fireRate: number; // segundos entre disparos
  magSize: number;
  pellets: number;
  spread: number;
  range: number;
  adsFov: number;
  recoil: number;
  color: string;
}

export interface WeaponSlot {
  def: WeaponDef;
  magAmmo: number;
}

export type LootType = 'weapon' | 'ammo' | 'medkit' | 'shield' | 'bag' | 'gloo';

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

export type ThrowableType = 'globo' | 'pintura' | 'humo';

export interface PlayerInventory {
  slots: [WeaponSlot, WeaponSlot | null];
  activeSlot: 0 | 1;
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
  shield: number;
  maxShield: number;
}

export interface SafeZoneState {
  phase: number;
  centerX: number;
  centerZ: number;
  currentRadius: number;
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
  hp: number;
  score: number;
  lastSeen: number;
}

export interface NetJoinMessage {
  type: 'join';
  roomCode: string;
  mode: GameMode;
  appearance: CharacterAppearance;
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
  hp: number;
  score: number;
}

export interface NetPingMessage {
  type: 'mission_event';
  text: string;
}

export type ClientToServerMessage = NetJoinMessage | NetStateMessage | NetPingMessage;

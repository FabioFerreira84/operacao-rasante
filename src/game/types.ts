export const GAME_WIDTH = 400;
export const GAME_HEIGHT = 720;

export const PLANE_WIDTH = 28;
export const PLANE_HEIGHT = 32;
export const MIN_CORRIDOR_FACTOR = 2.8;
export const MIN_CORRIDOR_WIDTH = PLANE_WIDTH * MIN_CORRIDOR_FACTOR; // 78.4px
export const MIN_BRANCH_WIDTH = PLANE_WIDTH * 2.2; // 61.6px per side of an island

export const BRIDGE_INTERVAL = 2200; // px between sector bridges
export const FIXED_DT = 1 / 60;

export type GameMode = 'normal' | 'daily';
export type GamePhase = 'menu' | 'playing' | 'paused' | 'gameover';

export interface GhostPoint {
  x: number;
  y: number; // world Y
}

export interface CloudPuff {
  x: number;
  y: number; // screen-relative wrapping offset
  rx: number;
  ry: number;
  speed: number;
}

export interface BiomePalette {
  id: number;
  name: string;
  water: string;
  waterDeep: string;
  current: string;
  foam: string;
  sand: string;
  ground: string;
  treeDark: string;
  treeMid: string;
  treeLight: string;
  bridgeDeck: string;
  bridgeRail: string;
  isStorm?: boolean;
  isNight?: boolean;
}

export const BIOMES: readonly BiomePalette[] = [
  {
    id: 0,
    name: 'Manhã',
    water: '#1ea8a8',
    waterDeep: '#13828a',
    current: 'rgba(255, 255, 255, 0.22)',
    foam: 'rgba(235, 255, 252, 0.72)',
    sand: '#e6cf95',
    ground: '#227a46',
    treeDark: '#134e2e',
    treeMid: '#1f7a3f',
    treeLight: '#58b347',
    bridgeDeck: '#8c6d46',
    bridgeRail: '#e2c99b',
  },
  {
    id: 1,
    name: 'Entardecer',
    water: '#195f75',
    waterDeep: '#104456',
    current: 'rgba(255, 204, 130, 0.22)',
    foam: 'rgba(255, 224, 178, 0.6)',
    sand: '#c98e4b',
    ground: '#556129',
    treeDark: '#333b18',
    treeMid: '#5c6b27',
    treeLight: '#d18f34',
    bridgeDeck: '#6e523a',
    bridgeRail: '#f2b866',
  },
  {
    id: 2,
    name: 'Tempestade',
    water: '#365066',
    waterDeep: '#25394b',
    current: 'rgba(186, 214, 235, 0.24)',
    foam: 'rgba(210, 228, 240, 0.55)',
    sand: '#5b676e',
    ground: '#1d3a2f',
    treeDark: '#10241d',
    treeMid: '#1c3d30',
    treeLight: '#335c49',
    bridgeDeck: '#4b555e',
    bridgeRail: '#98a6b0',
    isStorm: true,
  },
  {
    id: 3,
    name: 'Noturno',
    water: '#0c2340',
    waterDeep: '#07172b',
    current: 'rgba(120, 170, 230, 0.16)',
    foam: 'rgba(155, 200, 245, 0.38)',
    sand: '#2d3f4f',
    ground: '#0d221c',
    treeDark: '#061410',
    treeMid: '#0d261f',
    treeLight: '#173b31',
    bridgeDeck: '#27303b',
    bridgeRail: '#e0a943',
    isNight: true,
  },
] as const;

export interface TreeDeco {
  offsetX: number; // relative to left edge (negative) or right edge (positive)
  radius: number;
  shade: 0 | 1 | 2;
}

export interface RiverSlice {
  y: number; // world Y (increases as plane advances upward)
  leftBank: number;
  rightBank: number;
  islandLeft?: number;
  islandRight?: number;
  treesLeft: TreeDeco[];
  treesRight: TreeDeco[];
}

export type EnemyKind = 'boat' | 'heli' | 'jet';

export interface Entity {
  id: number;
  kind: 'fuel' | 'bridge' | 'log' | EnemyKind;
  x: number;
  y: number; // world Y
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  grazed: boolean;
  phase: number;
  warnTimer?: number;
  fireTimer?: number;
  sectorIndex?: number;
  armored?: boolean;
}

export interface EnemyBullet {
  x: number;
  y: number; // world Y
  vx: number;
  vy: number;
  radius: number;
  alive: boolean;
  grazed: boolean;
}

export interface ShockwaveRing {
  x: number;
  y: number; // world Y
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface Bullet {
  x: number;
  y: number; // world Y
  vy: number;
  alive: boolean;
}

export interface Particle {
  x: number;
  y: number; // world Y
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface FloatingText {
  x: number;
  y: number; // world Y
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface PlayerState {
  x: number;
  y: number; // world Y
  screenY: number;
  vx: number;
  speed: number;
  minSpeed: number;
  maxSpeed: number;
  fuel: number; // 0..100
  fireCooldown: number;
  invulnTimer: number;
  bankAngle: number; // -1..1 for visual tilt
  grazeMultiplier: number; // 1..5
  grazeTimer: number; // seconds left before multiplier decays
  grazeSparkSide: -1 | 0 | 1;
  grazeSparkTimer: number;
  isRefueling: boolean;
  alive: boolean;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  fire: boolean;
  pointerActive: boolean;
  pointerTargetX: number | null;
  pointerSpeedMod: number; // -1..1
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  score: number;
  highScore: number;
  sector: number;
  biomeName: string;
  fuel: number;
  multiplier: number;
  speedPct: number;
  muted: boolean;
  seedLabel: string;
  deathReason: string;
  maxMultiplier: number;
  ghostAvailable: boolean;
  distanceMeters: number;
}

export interface GameState {
  phase: GamePhase;
  mode: GameMode;
  seed: number;
  seedLabel: string;
  cameraY: number; // world Y at bottom of screen
  distance: number;
  score: number;
  highScore: number;
  initialHighScore: number;
  sector: number; // 1-based
  deathReason: string;
  player: PlayerState;
  bullets: Bullet[];
  enemyBullets: EnemyBullet[];
  entities: Entity[];
  particles: Particle[];
  shockwaves: ShockwaveRing[];
  floatingTexts: FloatingText[];
  screenShake: number;
  bridgeFlash: number;
  hitstopTimer: number;
  prevBiomeIndex: number;
  biomeBlend: number; // 0..1 crossfade from prevBiomeIndex to current sector biome
  lowFuelSmokeTimer: number;
  touchOrigin: { x: number; y: number } | null;
  touchCurrent: { x: number; y: number } | null;
  maxMultiplier: number;
  ghostRecord: GhostPoint[]; // best run of the day (daily mode)
  ghostSamples: GhostPoint[]; // current run samples
  ghostSampleTimer: number;
  lightningFlash: number;
  lightningCooldown: number;
  clouds: CloudPuff[];
  time: number;
  lowFuelBeepTimer: number;
  grazeSoundCooldown: number;
  bankGrazeCooldown: number;
  overdriveCharge: number; // 0..100
  overdriveTimer: number; // 0..5 seconds
  nextEntityId: number;
  lastSpawnedWorldY: number;
  lastFuelWorldY: number;
  nextBridgeWorldY: number;
}

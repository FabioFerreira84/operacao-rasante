import {
  BASE_MAX_SPEED,
  BASE_MIN_SPEED,
  INITIAL_SPEED,
  START_SCREEN_BOTTOM_OFFSET,
  makeInitialClouds,
} from './constants';
import { readDailyGhost, readHighScore } from './storage';
import {
  BIOMES,
  BRIDGE_INTERVAL,
  GAME_HEIGHT,
  GAME_WIDTH,
  type GameMode,
  type GameState,
  type HudSnapshot,
} from './types';

export function createInitialState(
  mode: GameMode,
  seed: number,
  seedLabel: string,
  phase: GameState['phase'],
): GameState {
  const startScreenY = GAME_HEIGHT - START_SCREEN_BOTTOM_OFFSET;
  const startWorldY = GAME_HEIGHT - startScreenY;
  const highScore = typeof window !== 'undefined' ? readHighScore(mode) : 0;

  return {
    phase,
    mode,
    seed,
    seedLabel,
    cameraY: 0,
    distance: 0,
    score: 0,
    highScore,
    initialHighScore: highScore,
    sector: 1,
    deathReason: '',
    player: {
      x: GAME_WIDTH / 2,
      y: startWorldY,
      screenY: startScreenY,
      vx: 0,
      speed: INITIAL_SPEED,
      minSpeed: BASE_MIN_SPEED,
      maxSpeed: BASE_MAX_SPEED,
      fuel: 100,
      fireCooldown: 0,
      invulnTimer: 0,
      bankAngle: 0,
      grazeMultiplier: 1,
      grazeTimer: 0,
      grazeSparkSide: 0,
      grazeSparkTimer: 0,
      isRefueling: false,
      alive: true,
    },
    bullets: [],
    enemyBullets: [],
    entities: [],
    particles: [],
    shockwaves: [],
    floatingTexts: [],
    screenShake: 0,
    bridgeFlash: 0,
    hitstopTimer: 0,
    prevBiomeIndex: 0,
    biomeBlend: 1,
    lowFuelSmokeTimer: 0,
    touchOrigin: null,
    touchCurrent: null,
    maxMultiplier: 1,
    ghostRecord:
      mode === 'daily' && typeof window !== 'undefined'
        ? readDailyGhost(seedLabel)
        : [],
    ghostSamples: [],
    ghostSampleTimer: 0,
    lightningFlash: 0,
    lightningCooldown: 8,
    clouds: makeInitialClouds(),
    time: 0,
    lowFuelBeepTimer: 0,
    grazeSoundCooldown: 0,
    bankGrazeCooldown: 0,
    overdriveCharge: 0,
    overdriveTimer: 0,
    nextEntityId: 1,
    lastSpawnedWorldY: 0,
    lastFuelWorldY: 0,
    nextBridgeWorldY: BRIDGE_INTERVAL,
  };
}

export function buildHudSnapshot(s: GameState, muted: boolean): HudSnapshot {
  const biome = BIOMES[(s.sector - 1) % BIOMES.length];
  const speedPct =
    (s.player.speed - s.player.minSpeed) /
    Math.max(1, s.player.maxSpeed - s.player.minSpeed);
  return {
    phase: s.phase,
    mode: s.mode,
    score: Math.floor(s.score),
    highScore: Math.floor(s.highScore),
    sector: s.sector,
    biomeName: biome.name,
    fuel: Math.max(0, Math.min(100, s.player.fuel)),
    multiplier: s.player.grazeMultiplier,
    speedPct: Math.max(0, Math.min(1, speedPct)),
    muted,
    seedLabel: s.seedLabel,
    deathReason: s.deathReason,
    maxMultiplier: s.maxMultiplier,
    ghostAvailable: s.ghostRecord.length >= 2,
    distanceMeters: Math.floor(s.distance / 10),
  };
}

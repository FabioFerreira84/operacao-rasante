import type { CloudPuff } from './types';

export const STORAGE_PREFIX = 'operacao-rasante:highscore:';
export const GHOST_PREFIX = 'operacao-rasante:ghost:';
export const SAVE_VERSION = 1;
export const MAX_GHOST_SAMPLES = 600; // 600 samples * 0.4s = 240s (4 minutes)
export const GHOST_SAMPLE_INTERVAL = 0.4;

export const BASE_MIN_SPEED = 108;
export const BASE_MAX_SPEED = 285;
export const INITIAL_SPEED = 175;
export const START_SCREEN_BOTTOM_OFFSET = 132;
export const MAX_LAT_SPEED = 235;

export const CORE_HITBOX_SCALE = 0.65;
export const FUEL_HITBOX_SCALE = 1.15;
export const FUEL_AUTOPROTECT_RANGE = 90;

export const HUD_EMIT_INTERVAL = 0.06;
export const FUEL_SOUND_COOLDOWN = 0.16;

export function makeInitialClouds(): CloudPuff[] {
  return [
    { x: 64, y: 110, rx: 46, ry: 22, speed: 18 },
    { x: 290, y: 260, rx: 58, ry: 26, speed: 14 },
    { x: 145, y: 450, rx: 52, ry: 24, speed: 20 },
    { x: 335, y: 610, rx: 42, ry: 19, speed: 16 },
  ];
}

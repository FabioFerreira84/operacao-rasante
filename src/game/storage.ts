import {
  GHOST_PREFIX,
  MAX_GHOST_SAMPLES,
  SAVE_VERSION,
  STORAGE_PREFIX,
} from './constants';
import type { GameMode, GhostPoint } from './types';

function isValidGhostPoint(pt: unknown): pt is GhostPoint {
  return (
    typeof pt === 'object' &&
    pt !== null &&
    typeof (pt as GhostPoint).x === 'number' &&
    typeof (pt as GhostPoint).y === 'number' &&
    Number.isFinite((pt as GhostPoint).x) &&
    Number.isFinite((pt as GhostPoint).y)
  );
}

export function readDailyGhost(seedLabel: string): GhostPoint[] {
  try {
    const raw = window.localStorage.getItem(`${GHOST_PREFIX}${seedLabel}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidGhostPoint);
    }
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as { points?: unknown }).points)
    ) {
      return (parsed as { points: unknown[] }).points.filter(isValidGhostPoint);
    }
    return [];
  } catch (err) {
    console.warn('[Save] Failed to read daily ghost:', err);
    return [];
  }
}

export function writeDailyGhost(seedLabel: string, points: GhostPoint[]): void {
  try {
    const trimmed = points.slice(0, MAX_GHOST_SAMPLES).map((pt) => ({
      x: Math.round(pt.x),
      y: Math.round(pt.y),
    }));
    window.localStorage.setItem(
      `${GHOST_PREFIX}${seedLabel}`,
      JSON.stringify({ saveVersion: SAVE_VERSION, points: trimmed }),
    );
  } catch (err) {
    console.warn('[Save] Failed to write daily ghost:', err);
  }
}

export function readHighScore(mode: GameMode): number {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${mode}`);
    if (!raw) return 0;
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      const parsed: unknown = JSON.parse(trimmed);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof (parsed as { highScore?: unknown }).highScore === 'number' &&
        Number.isFinite((parsed as { highScore: number }).highScore)
      ) {
        const val = Math.floor((parsed as { highScore: number }).highScore);
        return val > 0 ? val : 0;
      }
      return 0;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch (err) {
    console.warn('[Save] Failed to read high score:', err);
    return 0;
  }
}

export function writeHighScore(mode: GameMode, value: number): void {
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${mode}`,
      JSON.stringify({ saveVersion: SAVE_VERSION, highScore: Math.floor(value) }),
    );
  } catch (err) {
    console.warn('[Save] Failed to write high score:', err);
  }
}

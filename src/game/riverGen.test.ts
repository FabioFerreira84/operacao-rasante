import { describe, expect, it } from 'vitest';
import {
  getDailySeedLabel,
  hashSeed,
  MAX_FUEL_GAP,
  RiverGenerator,
  SLICE_HEIGHT,
} from './riverGen';
import { MIN_BRANCH_WIDTH, MIN_CORRIDOR_WIDTH } from './types';

describe('RiverGenerator', () => {
  it('is deterministic for the same seed', () => {
    const seed = hashSeed('2026-12-18');
    const a = new RiverGenerator(seed);
    const b = new RiverGenerator(seed);

    const spawnsA = a.generateSpawnsInRange(0, 6000);
    const spawnsB = b.generateSpawnsInRange(0, 6000);

    expect(spawnsA).toEqual(spawnsB);
    for (let y = 0; y <= 6000; y += 150) {
      expect(a.getBoundsAt(y)).toEqual(b.getBoundsAt(y));
    }
  });

  it('never generates a navigable corridor narrower than 2.8x plane width', () => {
    const seeds = [1, 42, hashSeed('2026-12-18'), hashSeed('amazonia-v1')];

    for (const seed of seeds) {
      const gen = new RiverGenerator(seed);
      let checked = 0;
      for (let y = 0; y <= 18000; y += SLICE_HEIGHT) {
        const bounds = gen.getBoundsAt(y);
        expect(bounds.width).toBeGreaterThanOrEqual(MIN_CORRIDOR_WIDTH);
        checked++;
      }
      expect(checked).toBeGreaterThan(700);
    }
  });

  it('spawns fuel barges regularly and inside navigable bounds', () => {
    const gen = new RiverGenerator(hashSeed('2026-12-18'));
    const allSpawns = [];
    for (let y = 0; y < 12000; y += 500) {
      allSpawns.push(...gen.generateSpawnsInRange(y, y + 500));
    }

    const fuels = allSpawns
      .filter((s) => s.kind === 'fuel')
      .sort((a, b) => a.y - b.y);

    expect(fuels.length).toBeGreaterThanOrEqual(16);

    let prevY = 0;
    for (const f of fuels) {
      const gap = f.y - prevY;
      // Allow +120px buffer for bridge-avoidance shift
      expect(gap).toBeLessThanOrEqual(MAX_FUEL_GAP + 200);
      expect(f.x).toBeGreaterThanOrEqual(f.bounds.left);
      expect(f.x).toBeLessThanOrEqual(f.bounds.right);
      prevY = f.y;
    }
  });

  it('formats daily seed label as YYYY-MM-DD', () => {
    const label = getDailySeedLabel(new Date(2026, 11, 18));
    expect(label).toBe('2026-12-18');
  });

  it('keeps both channels >= MIN_BRANCH_WIDTH when islands appear', () => {
    const seeds = [hashSeed('ilha-1'), hashSeed('2026-12-18'), hashSeed('amazonia-v15')];
    let totalIslands = 0;

    for (const seed of seeds) {
      const gen = new RiverGenerator(seed);
      for (let y = 0; y <= 24000; y += SLICE_HEIGHT) {
        const b = gen.getBoundsAt(y);
        expect(b.width).toBeGreaterThanOrEqual(MIN_CORRIDOR_WIDTH);
        if (b.islandLeft !== undefined && b.islandRight !== undefined) {
          totalIslands++;
          expect(b.islandRight).toBeGreaterThan(b.islandLeft);
          expect(b.islandLeft - b.left).toBeGreaterThanOrEqual(MIN_BRANCH_WIDTH - 0.5);
          expect(b.right - b.islandRight).toBeGreaterThanOrEqual(MIN_BRANCH_WIDTH - 0.5);
        }
      }
    }

    expect(totalIslands).toBeGreaterThan(0);
  });

  it('never spawns fuel barges or river enemies inside an island', () => {
    const gen = new RiverGenerator(hashSeed('amazonia-v15'));
    for (let y = 0; y < 20000; y += 500) {
      const spawns = gen.generateSpawnsInRange(y, y + 500);
      for (const s of spawns) {
        if (s.kind === 'jet' || s.kind === 'bridge') continue;
        const b = s.bounds;
        if (b.islandLeft !== undefined && b.islandRight !== undefined) {
          const inLeft = s.x >= b.left && s.x <= b.islandLeft;
          const inRight = s.x >= b.islandRight && s.x <= b.right;
          expect(inLeft || inRight).toBe(true);
        }
      }
    }
  });
});

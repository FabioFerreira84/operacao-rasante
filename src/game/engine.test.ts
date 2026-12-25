import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEngine, readDailyGhost, readHighScore, writeHighScore } from './engine';
import { triggerGraze } from './effects';
import { hashSeed, RiverGenerator } from './riverGen';
import { spawnAhead } from './spawner';
import { BRIDGE_INTERVAL, FIXED_DT, GAME_HEIGHT, type Entity } from './types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('GameEngine regression tests', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: createMemoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('RiverGenerator.nextRandom() produces identical sequences for the same seed', () => {
    const seed = hashSeed('2026-12-25');
    const a = new RiverGenerator(seed);
    const b = new RiverGenerator(seed);

    const seqA = Array.from({ length: 12 }, () => a.nextRandom());
    const seqB = Array.from({ length: 12 }, () => b.nextRandom());

    expect(seqA).toEqual(seqB);
  });

  it('does not overwrite high score or daily ghost on tie or fractional float noise', () => {
    const engine = new GameEngine();
    engine.startGame('daily');
    const seedLabel = engine.state.seedLabel;

    // Seed an existing daily ghost and high score of 100
    writeHighScore('daily', 100);
    const existingGhost = [
      { x: 180, y: 100 },
      { x: 200, y: 200 },
    ];
    window.localStorage.setItem(
      `operacao-rasante:ghost:${seedLabel}`,
      JSON.stringify({ saveVersion: 1, points: existingGhost }),
    );

    engine.startGame('daily');
    expect(engine.state.initialHighScore).toBe(100);
    expect(engine.state.highScore).toBe(100);

    // Score is 100.2 -> even after 1 frame of distance score (~0.23), floors to 100 (tie, must NOT overwrite)
    engine.state.score = 100.2;
    engine.state.ghostSamples = [
      { x: 99, y: 100 },
      { x: 99, y: 200 },
    ];
    engine.state.player.fuel = 0;
    engine.step(FIXED_DT);

    expect(engine.state.phase).toBe('gameover');
    expect(readHighScore('daily')).toBe(100);
    expect(readDailyGhost(seedLabel)).toEqual(existingGhost);
  });

  it('does not overwrite daily ghost on 0 === 0 tie', () => {
    const engine = new GameEngine();
    engine.startGame('daily');
    const seedLabel = engine.state.seedLabel;

    const existingGhost = [
      { x: 150, y: 120 },
      { x: 160, y: 240 },
    ];
    window.localStorage.setItem(
      `operacao-rasante:ghost:${seedLabel}`,
      JSON.stringify({ saveVersion: 1, points: existingGhost }),
    );

    engine.startGame('daily');
    engine.state.score = 0;
    engine.state.ghostSamples = [
      { x: 250, y: 120 },
      { x: 250, y: 240 },
    ];
    engine.state.player.fuel = 0;
    engine.step(FIXED_DT);

    expect(engine.state.phase).toBe('gameover');
    expect(readDailyGhost(seedLabel)).toEqual(existingGhost);
  });

  it('overwrites high score and daily ghost when floored score is strictly higher', () => {
    const engine = new GameEngine();
    writeHighScore('daily', 100);

    engine.startGame('daily');
    const seedLabel = engine.state.seedLabel;
    engine.state.score = 101.2;
    engine.state.ghostSampleTimer = 1;
    engine.state.ghostSamples = [
      { x: 190, y: 100 },
      { x: 210, y: 260 },
    ];
    engine.state.player.fuel = 0;
    engine.step(FIXED_DT);

    expect(engine.state.phase).toBe('gameover');
    expect(readHighScore('daily')).toBe(101);
    expect(readDailyGhost(seedLabel)).toEqual([
      { x: 190, y: 100 },
      { x: 210, y: 260 },
    ]);
  });

  it('reads legacy plain numeric high scores and raw ghost arrays', () => {
    window.localStorage.setItem('operacao-rasante:highscore:normal', '4567');
    window.localStorage.setItem(
      'operacao-rasante:ghost:2026-12-25',
      JSON.stringify([
        { x: 120, y: 300 },
        { x: 140, y: 400 },
      ]),
    );

    expect(readHighScore('normal')).toBe(4567);
    expect(readDailyGhost('2026-12-25')).toEqual([
      { x: 120, y: 300 },
      { x: 140, y: 400 },
    ]);
  });

  it('does not destroy a fuel barge with bullets while refueling or overlapping', () => {
    const engine = new GameEngine();
    engine.startGame('normal');

    const p = engine.state.player;
    const bounds = engine.river.getBoundsAt(p.y);
    p.x = bounds.center;
    p.fuel = 50;

    const barge: Entity = {
      id: 9999,
      kind: 'fuel',
      x: p.x,
      y: p.y + 4,
      w: 36,
      h: 48,
      vx: 0,
      vy: 0,
      hp: 1,
      maxHp: 1,
      alive: true,
      grazed: false,
      phase: 0,
    };
    engine.state.entities = [barge];
    engine.state.bullets = [{ x: barge.x, y: barge.y - 2, vy: 600, alive: true }];
    engine.input.pointerActive = true;
    engine.input.pointerTargetX = p.x;

    engine.step(FIXED_DT);

    expect(barge.alive).toBe(true);
    expect(engine.state.player.isRefueling).toBe(true);
  });

  it('clears all keyboard and pointer inputs on clearInputs()', () => {
    const engine = new GameEngine();
    engine.startGame('normal');

    engine.input.left = true;
    engine.input.right = true;
    engine.input.up = true;
    engine.input.down = true;
    engine.input.fire = true;
    engine.input.pointerActive = true;
    engine.input.pointerTargetX = 200;
    engine.input.pointerSpeedMod = 0.8;
    engine.state.touchOrigin = { x: 100, y: GAME_HEIGHT - 100 };
    engine.state.touchCurrent = { x: 120, y: GAME_HEIGHT - 140 };

    engine.clearInputs();

    expect(engine.input.left).toBe(false);
    expect(engine.input.right).toBe(false);
    expect(engine.input.up).toBe(false);
    expect(engine.input.down).toBe(false);
    expect(engine.input.fire).toBe(false);
    expect(engine.input.pointerActive).toBe(false);
    expect(engine.input.pointerTargetX).toBeNull();
    expect(engine.input.pointerSpeedMod).toBe(0);
    expect(engine.state.touchOrigin).toBeNull();
    expect(engine.state.touchCurrent).toBeNull();
  });

  it('fills overdriveCharge to 100 via graze, activates 5s OVERDRIVE, and fires twin shots', () => {
    const engine = new GameEngine();
    engine.startGame('normal');
    const onGraze = vi.fn();
    const onOverdrive = vi.fn();

    for (let i = 0; i < 4; i++) {
      triggerGraze(engine.state, 1, onGraze, undefined, onOverdrive);
    }
    expect(engine.state.overdriveCharge).toBe(80);
    expect(engine.state.overdriveTimer).toBe(0);
    expect(onOverdrive).not.toHaveBeenCalled();

    triggerGraze(engine.state, -1, onGraze, undefined, onOverdrive);
    expect(engine.state.overdriveCharge).toBe(0);
    expect(engine.state.overdriveTimer).toBe(5);
    expect(onOverdrive).toHaveBeenCalledTimes(1);
    expect(
      engine.state.floatingTexts.some((ft) => ft.text === 'OVERDRIVE!'),
    ).toBe(true);

    // Firing during OVERDRIVE produces twin parallel bullets
    engine.state.bullets = [];
    engine.state.player.fireCooldown = 0;
    engine.input.fire = true;
    engine.step(FIXED_DT);
    expect(engine.state.bullets.length).toBe(2);
    expect(engine.state.bullets[0].x).toBeLessThan(engine.state.bullets[1].x);
    expect(engine.state.overdriveTimer).toBeCloseTo(5 - FIXED_DT, 4);
  });

  it('deterministically spawns an Armored Bridge every 3rd bridge', () => {
    const seed = hashSeed('2026-12-25');
    const engineA = new GameEngine();
    const engineB = new GameEngine();
    engineA.river = new RiverGenerator(seed);
    engineB.river = new RiverGenerator(seed);
    engineA.state = { ...engineA.state, seed, seedLabel: '2026-12-25' };
    engineB.state = { ...engineB.state, seed, seedLabel: '2026-12-25' };

    const targetY = BRIDGE_INTERVAL * 6 + 100;
    spawnAhead(engineA.state, engineA.river, targetY);
    spawnAhead(engineB.state, engineB.river, targetY);

    const bridgesA = engineA.state.entities.filter((e) => e.kind === 'bridge');
    const bridgesB = engineB.state.entities.filter((e) => e.kind === 'bridge');

    expect(bridgesA.length).toBe(6);
    expect(bridgesA.map((b) => ({ sectorIndex: b.sectorIndex, armored: b.armored, hp: b.hp, fireTimer: b.fireTimer }))).toEqual(
      bridgesB.map((b) => ({ sectorIndex: b.sectorIndex, armored: b.armored, hp: b.hp, fireTimer: b.fireTimer })),
    );

    expect(bridgesA.filter((b) => b.armored).map((b) => b.sectorIndex)).toEqual([3, 6]);
    for (const b of bridgesA) {
      expect(b.hp).toBe(b.armored ? 4 : 2);
      if (b.armored) expect(typeof b.fireTimer).toBe('number');
    }
  });
});

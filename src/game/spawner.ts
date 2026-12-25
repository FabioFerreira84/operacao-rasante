import type { RiverGenerator } from './riverGen';
import { BRIDGE_INTERVAL, GAME_WIDTH, type GameState } from './types';

export function spawnAhead(
  s: GameState,
  river: RiverGenerator,
  targetWorldY: number,
): void {
  if (targetWorldY <= s.lastSpawnedWorldY) return;

  const fromY = Math.max(0, s.lastSpawnedWorldY);
  const generated = river.generateSpawnsInRange(fromY, targetWorldY);

  for (const item of generated) {
    if (item.kind === 'fuel') {
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'fuel',
        x: item.x,
        y: item.y,
        w: 36,
        h: 48,
        vx: 0,
        vy: 0,
        hp: 1,
        maxHp: 1,
        alive: true,
        grazed: false,
        phase: river.nextRandom() * Math.PI * 2,
        sectorIndex: item.sectorIndex,
      });
      s.lastFuelWorldY = item.y;
    } else if (item.kind === 'boat') {
      const dir = river.nextRandom() < 0.5 ? -1 : 1;
      const speed = 34 + item.sectorIndex * 7;
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'boat',
        x: item.x,
        y: item.y,
        w: 32,
        h: 16,
        vx: dir * speed,
        vy: 0,
        hp: 1,
        maxHp: 1,
        alive: true,
        grazed: false,
        phase: river.nextRandom() * Math.PI * 2,
        fireTimer: 1.2 + river.nextRandom() * 1.1,
        sectorIndex: item.sectorIndex,
      });
    } else if (item.kind === 'heli') {
      const dir = river.nextRandom() < 0.5 ? -1 : 1;
      const speed = 64 + item.sectorIndex * 9;
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'heli',
        x: item.x,
        y: item.y,
        w: 30,
        h: 24,
        vx: dir * speed,
        vy: 0,
        hp: 1,
        maxHp: 1,
        alive: true,
        grazed: false,
        phase: river.nextRandom() * Math.PI * 2,
        fireTimer: 0.9 + river.nextRandom() * 0.9,
        sectorIndex: item.sectorIndex,
      });
    } else if (item.kind === 'log') {
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'log',
        x: item.x,
        y: item.y,
        w: 34,
        h: 14,
        vx: 0,
        vy: 0,
        hp: 2,
        maxHp: 2,
        alive: true,
        grazed: false,
        phase: (river.nextRandom() - 0.5) * 0.25,
        sectorIndex: item.sectorIndex,
      });
    } else if (item.kind === 'jet') {
      const fromLeft = river.nextRandom() < 0.5;
      const speed = 158 + item.sectorIndex * 18;
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'jet',
        x: fromLeft ? -34 : GAME_WIDTH + 34,
        y: item.y,
        w: 32,
        h: 18,
        vx: fromLeft ? speed : -speed,
        vy: -22,
        hp: 1,
        maxHp: 1,
        alive: true,
        grazed: false,
        phase: 0,
        warnTimer: 0.72,
        sectorIndex: item.sectorIndex,
      });
    }
  }

  // Spawn sector bridges strictly every BRIDGE_INTERVAL
  while (s.nextBridgeWorldY <= targetWorldY) {
    const by = s.nextBridgeWorldY;
    const bounds = river.getBoundsAt(by);
    const sectorIndex = Math.round(by / BRIDGE_INTERVAL);
    const armored = sectorIndex > 0 && sectorIndex % 3 === 0;
    s.entities.push({
      id: s.nextEntityId++,
      kind: 'bridge',
      x: bounds.center,
      y: by,
      w: bounds.width + 16,
      h: armored ? 40 : 34,
      vx: 0,
      vy: 0,
      hp: armored ? 4 : 2,
      maxHp: armored ? 4 : 2,
      alive: true,
      grazed: false,
      phase: 0,
      fireTimer: armored ? 1.0 + river.nextRandom() * 0.6 : undefined,
      sectorIndex,
      armored,
    });
    s.nextBridgeWorldY += BRIDGE_INTERVAL;
  }

  s.lastSpawnedWorldY = targetWorldY;
}

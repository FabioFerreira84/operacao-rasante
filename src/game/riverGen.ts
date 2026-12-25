import {
  BRIDGE_INTERVAL,
  GAME_WIDTH,
  MIN_BRANCH_WIDTH,
  MIN_CORRIDOR_WIDTH,
  type RiverSlice,
  type TreeDeco,
} from './types';

export const SLICE_HEIGHT = 24;
export const BANK_MARGIN_MIN = 22;
export const MAX_FUEL_GAP = 560; // Guarantees fuel barge well before tank empties
export const MIN_FUEL_GAP = 360;

/** Mulberry32 deterministic 32-bit PRNG */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic string -> uint32 seed hash (FNV-1a 32-bit) */
export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function getDailySeedLabel(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface RiverBounds {
  left: number;
  right: number;
  width: number;
  center: number;
  islandLeft?: number;
  islandRight?: number;
}

export interface GeneratedSpawn {
  kind: 'fuel' | 'boat' | 'heli' | 'jet' | 'bridge' | 'log';
  x: number;
  y: number;
  sectorIndex: number;
  bounds: RiverBounds;
}

/**
 * Deterministic procedural generator for Operação Rasante.
 * Uses a chunked approach indexed by slice index so any world Y can be queried
 * consistently without storing infinite history.
 */
export class RiverGenerator {
  readonly seed: number;
  private readonly rng: () => number;
  private readonly slices: Map<number, RiverSlice> = new Map();
  private lastSliceIndex = -1;

  private center = GAME_WIDTH / 2;
  private targetCenter = GAME_WIDTH / 2;
  private halfWidth = 112;
  private targetHalfWidth = 112;
  private changeCountdown = 0;

  private lastFuelY = 180;
  private nextFuelGap = 440;
  private lastEnemyY = 260;
  private lastLogY = 480;

  private islandActiveSlices = 0;
  private islandTotalSlices = 0;
  private islandCooldown = 18;
  private islandCenterRatio = 0.5;
  private islandMaxHalf = 26;

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    // Pre-generate safe starting corridor
    this.ensureUpTo(1200);
  }

  nextRandom(): number {
    return this.rng();
  }

  private randRange(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  private makeTrees(side: 'left' | 'right', bankEdge: number): TreeDeco[] {
    const trees: TreeDeco[] = [];
    const available = side === 'left' ? bankEdge : GAME_WIDTH - bankEdge;
    if (available < 16) return trees;

    const count = Math.max(1, Math.min(4, Math.floor(available / 28)));
    for (let i = 0; i < count; i++) {
      const dist = 16 + i * 26 + this.randRange(0, 14);
      if (dist > available + 10) break;
      const shadeRoll = this.rng();
      const shade: 0 | 1 | 2 = shadeRoll < 0.35 ? 0 : shadeRoll < 0.72 ? 1 : 2;
      trees.push({
        offsetX: side === 'left' ? -dist : dist,
        radius: this.randRange(11, 19),
        shade,
      });
    }
    return trees;
  }

  private generateNextSlice(): RiverSlice {
    const idx = this.lastSliceIndex + 1;
    const y = idx * SLICE_HEIGHT;

    const sectorIndex = Math.floor(y / BRIDGE_INTERVAL);
    const difficulty = Math.min(1, sectorIndex * 0.14);

    // Check distance to nearest bridge so banks frame bridges cleanly
    const nextBridge = Math.ceil(Math.max(1, y) / BRIDGE_INTERVAL) * BRIDGE_INTERVAL;
    const prevBridge = Math.floor(y / BRIDGE_INTERVAL) * BRIDGE_INTERVAL;
    const distToBridge = Math.min(
      Math.abs(y - nextBridge),
      prevBridge > 0 ? Math.abs(y - prevBridge) : Infinity,
    );

    const safeMinHalf = Math.ceil(MIN_CORRIDOR_WIDTH / 2) + 8; // 48px -> min 96px wide
    const safeMaxHalf = GAME_WIDTH / 2 - BANK_MARGIN_MIN; // 178px -> max 356px wide

    if (idx < 14) {
      // Generous straight opening channel
      this.targetCenter = GAME_WIDTH / 2;
      this.targetHalfWidth = 118;
    } else if (distToBridge < 140) {
      // Narrow slightly at bridge crossing while preserving minimum corridor
      this.targetHalfWidth = Math.max(safeMinHalf + 18, 76);
      this.targetCenter = GAME_WIDTH / 2 + Math.sin(nextBridge * 0.002) * 34;
    } else {
      if (this.changeCountdown <= 0) {
        this.changeCountdown = Math.floor(this.randRange(6, 15));
        const maxHalf = Math.max(safeMinHalf + 26, safeMaxHalf - 16 - difficulty * 22);
        const minHalf = Math.max(safeMinHalf, 60 - difficulty * 8);
        this.targetHalfWidth = this.randRange(minHalf, maxHalf);

        const minCenter = BANK_MARGIN_MIN + this.targetHalfWidth;
        const maxCenter = GAME_WIDTH - BANK_MARGIN_MIN - this.targetHalfWidth;
        if (maxCenter > minCenter) {
          this.targetCenter = this.randRange(minCenter, maxCenter);
        } else {
          this.targetCenter = GAME_WIDTH / 2;
        }
      }
      this.changeCountdown--;
    }

    // Smooth bank interpolation
    const lerpRate = 0.22 + difficulty * 0.06;
    this.center += (this.targetCenter - this.center) * lerpRate;
    this.halfWidth += (this.targetHalfWidth - this.halfWidth) * lerpRate;

    // Subtle organic wave
    const wobble = idx < 10 ? 0 : Math.sin(idx * 0.42 + this.seed * 0.01) * 5;
    let leftBank = this.center - this.halfWidth + wobble;
    let rightBank = this.center + this.halfWidth + wobble;

    // Clamp to screen margins
    leftBank = Math.max(BANK_MARGIN_MIN, Math.min(GAME_WIDTH - BANK_MARGIN_MIN - MIN_CORRIDOR_WIDTH, leftBank));
    rightBank = Math.min(GAME_WIDTH - BANK_MARGIN_MIN, Math.max(leftBank + MIN_CORRIDOR_WIDTH, rightBank));

    // Final invariant guard: never narrower than MIN_CORRIDOR_WIDTH
    if (rightBank - leftBank < MIN_CORRIDOR_WIDTH) {
      const mid = (leftBank + rightBank) / 2;
      leftBank = Math.max(BANK_MARGIN_MIN, mid - MIN_CORRIDOR_WIDTH / 2);
      rightBank = leftBank + MIN_CORRIDOR_WIDTH;
    }

    // Optional central island/bifurcation starting at Sector 2 (sectorIndex >= 1)
    let islandLeft: number | undefined;
    let islandRight: number | undefined;
    const riverW = rightBank - leftBank;
    const canHostIsland =
      sectorIndex >= 1 &&
      distToBridge >= 220 &&
      riverW >= MIN_BRANCH_WIDTH * 2 + 44;

    if (this.islandActiveSlices > 0) {
      if (!canHostIsland) {
        this.islandActiveSlices = 0;
      } else {
        const progress = (this.islandTotalSlices - this.islandActiveSlices + 0.5) / Math.max(1, this.islandTotalSlices);
        // Taper smoothly at both tips so the player never hits a flat wall
        const taper = Math.sin(progress * Math.PI);
        const maxPossibleHalf = (riverW - MIN_BRANCH_WIDTH * 2) / 2;
        const half = Math.max(2, Math.min(this.islandMaxHalf * taper, maxPossibleHalf));
        const minCenter = leftBank + MIN_BRANCH_WIDTH + half;
        const maxCenter = rightBank - MIN_BRANCH_WIDTH - half;
        if (maxCenter >= minCenter) {
          const desired = leftBank + riverW * this.islandCenterRatio;
          const ic = Math.max(minCenter, Math.min(maxCenter, desired));
          islandLeft = ic - half;
          islandRight = ic + half;
        }
        this.islandActiveSlices--;
        if (this.islandActiveSlices === 0) {
          this.islandCooldown = Math.floor(this.randRange(16, 30));
        }
      }
    } else {
      if (this.islandCooldown > 0) this.islandCooldown--;
      if (canHostIsland && this.islandCooldown <= 0 && this.rng() < 0.24) {
        this.islandTotalSlices = Math.floor(this.randRange(9, 15));
        this.islandActiveSlices = this.islandTotalSlices;
        this.islandCenterRatio = this.randRange(0.42, 0.58);
        this.islandMaxHalf = this.randRange(20, 32);
      }
    }

    const slice: RiverSlice = {
      y,
      leftBank,
      rightBank,
      islandLeft,
      islandRight,
      treesLeft: this.makeTrees('left', leftBank),
      treesRight: this.makeTrees('right', rightBank),
    };

    this.slices.set(idx, slice);
    this.lastSliceIndex = idx;

    // Keep memory bounded while retaining plenty of behind-camera history
    const pruneBefore = idx - 90;
    if (pruneBefore > 0 && idx % 30 === 0) {
      for (const k of this.slices.keys()) {
        if (k < pruneBefore) this.slices.delete(k);
      }
    }

    return slice;
  }

  ensureUpTo(worldY: number): void {
    const neededIdx = Math.ceil(worldY / SLICE_HEIGHT) + 4;
    while (this.lastSliceIndex < neededIdx) {
      this.generateNextSlice();
    }
  }

  getSlice(index: number): RiverSlice {
    if (index < 0) {
      return (
        this.slices.get(0) ?? {
          y: 0,
          leftBank: 60,
          rightBank: GAME_WIDTH - 60,
          treesLeft: [],
          treesRight: [],
        }
      );
    }
    if (index > this.lastSliceIndex) {
      this.ensureUpTo(index * SLICE_HEIGHT);
    }
    return this.slices.get(index) ?? this.slices.get(this.lastSliceIndex)!;
  }

  /** Interpolated bank bounds at any world Y */
  getBoundsAt(worldY: number): RiverBounds {
    const clampedY = Math.max(0, worldY);
    this.ensureUpTo(clampedY + SLICE_HEIGHT);
    const exact = clampedY / SLICE_HEIGHT;
    const i0 = Math.floor(exact);
    const t = exact - i0;
    const s0 = this.getSlice(i0);
    const s1 = this.getSlice(i0 + 1);
    const left = s0.leftBank + (s1.leftBank - s0.leftBank) * t;
    const right = s0.rightBank + (s1.rightBank - s0.rightBank) * t;

    let islandLeft: number | undefined;
    let islandRight: number | undefined;
    if (
      s0.islandLeft !== undefined &&
      s0.islandRight !== undefined &&
      s1.islandLeft !== undefined &&
      s1.islandRight !== undefined
    ) {
      islandLeft = s0.islandLeft + (s1.islandLeft - s0.islandLeft) * t;
      islandRight = s0.islandRight + (s1.islandRight - s0.islandRight) * t;
    } else if (s0.islandLeft !== undefined && s0.islandRight !== undefined && t < 0.5) {
      islandLeft = s0.islandLeft;
      islandRight = s0.islandRight;
    } else if (s1.islandLeft !== undefined && s1.islandRight !== undefined && t >= 0.5) {
      islandLeft = s1.islandLeft;
      islandRight = s1.islandRight;
    }

    return {
      left,
      right,
      width: right - left,
      center: (left + right) / 2,
      islandLeft,
      islandRight,
    };
  }

  /** Picks a safe X strictly inside one of the navigable river channels. */
  private pickChannelX(bounds: RiverBounds, entityMargin: number): number {
    if (bounds.islandLeft !== undefined && bounds.islandRight !== undefined) {
      const leftSpan = bounds.islandLeft - bounds.left;
      const rightSpan = bounds.right - bounds.islandRight;
      const chooseLeft = this.rng() < leftSpan / (leftSpan + rightSpan);
      if (chooseLeft) {
        const m = Math.min(entityMargin, leftSpan * 0.35);
        return this.randRange(bounds.left + m, bounds.islandLeft - m);
      }
      const m = Math.min(entityMargin, rightSpan * 0.35);
      return this.randRange(bounds.islandRight + m, bounds.right - m);
    }
    const m = Math.min(entityMargin, bounds.width * 0.24);
    return this.randRange(bounds.left + m, bounds.right - m);
  }

  /**
   * Produces deterministic spawns for entities inside [fromY, toY].
   * Guarantees regular fuel barges before the tank can run dry.
   */
  generateSpawnsInRange(fromY: number, toY: number): GeneratedSpawn[] {
    this.ensureUpTo(toY + 120);
    const spawns: GeneratedSpawn[] = [];

    // 1. Check guaranteed fuel barge schedule
    while (this.lastFuelY + this.nextFuelGap <= toY) {
      const fy = Math.max(fromY, this.lastFuelY + this.nextFuelGap);
      const sectorIndex = Math.floor(fy / BRIDGE_INTERVAL);

      // Don't drop a fuel barge directly on top of a bridge
      const bridgeDist = Math.abs(fy - Math.round(fy / BRIDGE_INTERVAL) * BRIDGE_INTERVAL);
      const safeY = fy >= 400 && bridgeDist < 95 ? fy + 115 : fy;
      const safeBounds = this.getBoundsAt(safeY);
      const x = this.pickChannelX(safeBounds, 24);

      spawns.push({
        kind: 'fuel',
        x,
        y: safeY,
        sectorIndex,
        bounds: safeBounds,
      });

      this.lastFuelY = safeY;
      this.nextFuelGap = this.randRange(MIN_FUEL_GAP, MAX_FUEL_GAP);
    }

    // 2. Enemy spawns scaled by sector difficulty
    const cursorStep = 135;
    let ey = Math.max(this.lastEnemyY + cursorStep, fromY);
    while (ey <= toY) {
      this.lastEnemyY = ey;
      if (ey < 340) {
        ey += cursorStep;
        continue;
      }

      const nearestBridge = Math.round(ey / BRIDGE_INTERVAL) * BRIDGE_INTERVAL;
      if (nearestBridge > 0 && Math.abs(ey - nearestBridge) < 120) {
        ey += cursorStep;
        continue;
      }

      const sectorIndex = Math.floor(ey / BRIDGE_INTERVAL);
      const bounds = this.getBoundsAt(ey);
      const spawnChance = Math.min(0.86, 0.46 + sectorIndex * 0.08);

      if (this.rng() < spawnChance) {
        const roll = this.rng();
        let kind: 'boat' | 'heli' | 'jet' = 'boat';
        if (sectorIndex === 0) {
          kind = roll < 0.62 ? 'boat' : roll < 0.9 ? 'heli' : 'jet';
        } else {
          kind = roll < 0.42 ? 'boat' : roll < 0.78 ? 'heli' : 'jet';
        }

        const x =
          kind === 'jet'
            ? this.randRange(60, GAME_WIDTH - 60)
            : this.pickChannelX(bounds, 24);

        spawns.push({
          kind,
          x,
          y: ey,
          sectorIndex,
          bounds,
        });
      }

      const densityStep = Math.max(82, cursorStep - sectorIndex * 10);
      ey += this.randRange(densityStep * 0.78, densityStep * 1.18);
    }

    // 3. Occasional floating logs (static obstacle breaking straight lines)
    let ly = Math.max(this.lastLogY + 420, fromY);
    while (ly <= toY) {
      this.lastLogY = ly;
      const nearestBridge = Math.round(ly / BRIDGE_INTERVAL) * BRIDGE_INTERVAL;
      if (ly >= 520 && (nearestBridge === 0 || Math.abs(ly - nearestBridge) >= 160)) {
        const bounds = this.getBoundsAt(ly);
        const hasIsland = bounds.islandLeft !== undefined && bounds.islandRight !== undefined;
        if (!hasIsland && bounds.width >= MIN_CORRIDOR_WIDTH + 60 && this.rng() < 0.55) {
          const leftSide = this.rng() < 0.5;
          const x = leftSide
            ? this.randRange(bounds.left + 26, bounds.center - 28)
            : this.randRange(bounds.center + 28, bounds.right - 26);
          spawns.push({
            kind: 'log',
            x,
            y: ly,
            sectorIndex: Math.floor(ly / BRIDGE_INTERVAL),
            bounds,
          });
        }
      }
      ly += this.randRange(420, 680);
    }

    return spawns;
  }

  /** Helper used by tests and HUD to inspect all generated slices so far. */
  getGeneratedSlices(): RiverSlice[] {
    return Array.from(this.slices.values()).sort((a, b) => a.y - b.y);
  }
}

import { GameAudio } from './audio';
import { getDailySeedLabel, hashSeed, RiverGenerator } from './riverGen';
import {
  BIOMES,
  BRIDGE_INTERVAL,
  FIXED_DT,
  GAME_HEIGHT,
  GAME_WIDTH,
  PLANE_HEIGHT,
  PLANE_WIDTH,
  type GameMode,
  type GameState,
  type GhostPoint,
  type HudSnapshot,
  type InputState,
} from './types';

const STORAGE_PREFIX = 'operacao-rasante:highscore:';
const GHOST_PREFIX = 'operacao-rasante:ghost:';
const MAX_GHOST_SAMPLES = 220;

function readDailyGhost(seedLabel: string): GhostPoint[] {
  try {
    const raw = window.localStorage.getItem(`${GHOST_PREFIX}${seedLabel}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (pt): pt is GhostPoint =>
        pt && typeof pt.x === 'number' && typeof pt.y === 'number' && Number.isFinite(pt.x) && Number.isFinite(pt.y),
    );
  } catch {
    return [];
  }
}

function writeDailyGhost(seedLabel: string, points: GhostPoint[]): void {
  try {
    const trimmed = points.slice(0, MAX_GHOST_SAMPLES).map((pt) => ({
      x: Math.round(pt.x),
      y: Math.round(pt.y),
    }));
    window.localStorage.setItem(`${GHOST_PREFIX}${seedLabel}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota/privacy failures
  }
}

function makeInitialClouds() {
  return [
    { x: 64, y: 110, rx: 46, ry: 22, speed: 18 },
    { x: 290, y: 260, rx: 58, ry: 26, speed: 14 },
    { x: 145, y: 450, rx: 52, ry: 24, speed: 20 },
    { x: 335, y: 610, rx: 42, ry: 19, speed: 16 },
  ];
}

function readHighScore(mode: GameMode): number {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${mode}`);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeHighScore(mode: GameMode, value: number): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${mode}`, String(Math.floor(value)));
  } catch {
    // Ignore storage quota/privacy failures
  }
}

function aabbOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return (
    Math.abs(ax - bx) * 2 < aw + bw &&
    Math.abs(ay - by) * 2 < ah + bh
  );
}

export class GameEngine {
  state: GameState;
  river: RiverGenerator;
  readonly input: InputState;
  readonly audio: GameAudio;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private onRender?: (state: GameState, river: RiverGenerator) => void;
  private onHud?: (hud: HudSnapshot) => void;
  private hudEmitTimer = 0;
  private fuelSoundCooldown = 0;

  constructor(
    onRender?: (state: GameState, river: RiverGenerator) => void,
    onHud?: (hud: HudSnapshot) => void,
  ) {
    this.onRender = onRender;
    this.onHud = onHud;
    this.audio = new GameAudio();
    this.input = {
      left: false,
      right: false,
      up: false,
      down: false,
      fire: false,
      pointerActive: false,
      pointerTargetX: null,
      pointerSpeedMod: 0,
    };

    const initialSeed = hashSeed(getDailySeedLabel());
    this.river = new RiverGenerator(initialSeed);
    this.state = this.createInitialState('normal', initialSeed, 'MENU', 'menu');
  }

  private createInitialState(
    mode: GameMode,
    seed: number,
    seedLabel: string,
    phase: GameState['phase'],
  ): GameState {
    const startScreenY = GAME_HEIGHT - 132;
    const startWorldY = GAME_HEIGHT - startScreenY;

    return {
      phase,
      mode,
      seed,
      seedLabel,
      cameraY: 0,
      distance: 0,
      score: 0,
      highScore: typeof window !== 'undefined' ? readHighScore(mode) : 0,
      sector: 1,
      deathReason: '',
      player: {
        x: GAME_WIDTH / 2,
        y: startWorldY,
        screenY: startScreenY,
        vx: 0,
        speed: 175,
        minSpeed: 108,
        maxSpeed: 285,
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
      ghostRecord: mode === 'daily' && typeof window !== 'undefined' ? readDailyGhost(seedLabel) : [],
      ghostSamples: [],
      ghostSampleTimer: 0,
      lightningFlash: 0,
      lightningCooldown: 8,
      clouds: makeInitialClouds(),
      time: 0,
      lowFuelBeepTimer: 0,
      grazeSoundCooldown: 0,
      bankGrazeCooldown: 0,
      nextEntityId: 1,
      lastSpawnedWorldY: 0,
      lastFuelWorldY: 0,
      nextBridgeWorldY: BRIDGE_INTERVAL,
    };
  }

  startGame(mode: GameMode): void {
    let seed: number;
    let seedLabel: string;
    if (mode === 'daily') {
      seedLabel = getDailySeedLabel();
      seed = hashSeed(seedLabel);
    } else {
      seed = (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
      seedLabel = `#${seed.toString(16).slice(0, 6).toUpperCase()}`;
    }

    this.river = new RiverGenerator(seed);
    this.state = this.createInitialState(mode, seed, seedLabel, 'playing');
    this.input.pointerActive = false;
    this.input.pointerTargetX = null;
    this.input.pointerSpeedMod = 0;
    this.state.touchOrigin = null;
    this.state.touchCurrent = null;

    // Seed initial spawns visible ahead
    this.spawnAhead(GAME_HEIGHT + 420);

    this.audio.startEngine();
    this.emitHud(true);
  }

  returnToMenu(): void {
    this.audio.stopEngine();
    this.state.phase = 'menu';
    this.emitHud(true);
  }

  pauseGame(): void {
    if (this.state.phase !== 'playing') return;
    this.state.phase = 'paused';
    this.input.pointerActive = false;
    this.state.touchOrigin = null;
    this.state.touchCurrent = null;
    this.audio.updateEngine(0, false);
    this.emitHud(true);
  }

  resumeGame(): void {
    if (this.state.phase !== 'paused') return;
    this.state.phase = 'playing';
    this.lastTimestamp = performance.now();
    this.audio.startEngine();
    this.emitHud(true);
  }

  togglePause(): void {
    if (this.state.phase === 'playing') this.pauseGame();
    else if (this.state.phase === 'paused') this.resumeGame();
  }

  toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.emitHud(true);
    return muted;
  }

  attachLoop(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const frameDt = Math.min(0.05, Math.max(0, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;
      this.accumulator += frameDt;

      while (this.accumulator >= FIXED_DT) {
        this.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }

      this.onRender?.(this.state, this.river);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  detachLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.audio.stopEngine();
  }

  getHudSnapshot(): HudSnapshot {
    const s = this.state;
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
      muted: this.audio.isMuted(),
      seedLabel: s.seedLabel,
      deathReason: s.deathReason,
      maxMultiplier: s.maxMultiplier,
      ghostAvailable: s.ghostRecord.length >= 2,
      distanceMeters: Math.floor(s.distance / 10),
    };
  }

  private emitHud(force = false): void {
    if (!this.onHud) return;
    if (force || this.hudEmitTimer <= 0) {
      this.hudEmitTimer = 0.06;
      this.onHud(this.getHudSnapshot());
    }
  }

  private addScore(points: number): void {
    const s = this.state;
    s.score += points * s.player.grazeMultiplier;
    if (s.score > s.highScore) {
      s.highScore = Math.floor(s.score);
    }
  }

  private addFloatingText(x: number, y: number, text: string, color: string): void {
    this.state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  private spawnExplosion(x: number, y: number, color: string, count: number, speed = 130): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const mag = speed * (0.35 + Math.random() * 0.75);
      this.state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag,
        life: 0.28 + Math.random() * 0.34,
        maxLife: 0.62,
        size: 2.2 + Math.random() * 3.8,
        color: i % 3 === 0 ? '#fff6d1' : color,
      });
    }
  }

  private spawnGrazeSparks(side: -1 | 1): void {
    const p = this.state.player;
    const wx = p.x + side * (PLANE_WIDTH * 0.55);
    const wy = p.y - 2;
    for (let i = 0; i < 4; i++) {
      this.state.particles.push({
        x: wx,
        y: wy,
        vx: side * (35 + Math.random() * 55),
        vy: -30 - Math.random() * 65,
        life: 0.16 + Math.random() * 0.14,
        maxLife: 0.3,
        size: 2 + Math.random() * 2,
        color: i % 2 === 0 ? '#ffe066' : '#ffae2b',
      });
    }
  }

  private triggerGraze(side: -1 | 1, label?: string): void {
    const s = this.state;
    const p = s.player;
    p.grazeTimer = 3.2;
    p.grazeMultiplier = Math.min(5, p.grazeMultiplier + 1);
    if (p.grazeMultiplier > s.maxMultiplier) {
      s.maxMultiplier = p.grazeMultiplier;
    }
    p.grazeSparkSide = side;
    p.grazeSparkTimer = 0.26;
    p.fuel = Math.min(100, p.fuel + 2.5);
    this.addScore(35);
    this.spawnGrazeSparks(side);

    if (s.grazeSoundCooldown <= 0) {
      this.audio.playGraze(p.grazeMultiplier);
      s.grazeSoundCooldown = 0.12;
    }

    if (label) {
      this.addFloatingText(p.x + side * 18, p.y + 18, label, '#ffe066');
    } else {
      this.addFloatingText(p.x + side * 18, p.y + 18, `RASANTE ×${p.grazeMultiplier}`, '#ffe066');
    }
  }

  private spawnAhead(targetWorldY: number): void {
    const s = this.state;
    if (targetWorldY <= s.lastSpawnedWorldY) return;

    const fromY = Math.max(0, s.lastSpawnedWorldY);
    const generated = this.river.generateSpawnsInRange(fromY, targetWorldY);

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
          phase: Math.random() * Math.PI * 2,
          sectorIndex: item.sectorIndex,
        });
        s.lastFuelWorldY = item.y;
      } else if (item.kind === 'boat') {
        const dir = Math.random() < 0.5 ? -1 : 1;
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
          phase: Math.random() * Math.PI * 2,
          fireTimer: 1.2 + Math.random() * 1.1,
          sectorIndex: item.sectorIndex,
        });
      } else if (item.kind === 'heli') {
        const dir = Math.random() < 0.5 ? -1 : 1;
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
          phase: Math.random() * Math.PI * 2,
          fireTimer: 0.9 + Math.random() * 0.9,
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
          phase: (Math.random() - 0.5) * 0.25,
          sectorIndex: item.sectorIndex,
        });
      } else if (item.kind === 'jet') {
        const fromLeft = Math.random() < 0.5;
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
      const bounds = this.river.getBoundsAt(by);
      s.entities.push({
        id: s.nextEntityId++,
        kind: 'bridge',
        x: bounds.center,
        y: by,
        w: bounds.width + 16,
        h: 34,
        vx: 0,
        vy: 0,
        hp: 2,
        maxHp: 2,
        alive: true,
        grazed: false,
        phase: 0,
        sectorIndex: Math.round(by / BRIDGE_INTERVAL),
      });
      s.nextBridgeWorldY += BRIDGE_INTERVAL;
    }

    s.lastSpawnedWorldY = targetWorldY;
  }

  private advanceSector(destroyedBridge: boolean): void {
    const s = this.state;
    s.prevBiomeIndex = (s.sector - 1) % BIOMES.length;
    s.biomeBlend = 0;
    s.sector += 1;
    s.bridgeFlash = destroyedBridge ? 0.55 : 0.35;
    s.screenShake = Math.max(s.screenShake, destroyedBridge ? 8 : 4);
    const biome = BIOMES[(s.sector - 1) % BIOMES.length];

    if (destroyedBridge) {
      s.player.fuel = Math.min(100, s.player.fuel + 25);
      s.enemyBullets = [];
      s.hitstopTimer = Math.max(s.hitstopTimer, 0.05);
      this.addFloatingText(
        GAME_WIDTH / 2,
        s.player.y + 82,
        `SETOR ${s.sector} · ${biome.name.toUpperCase()} · +25% FUEL`,
        '#fff6d1',
      );
    } else {
      this.addFloatingText(
        GAME_WIDTH / 2,
        s.player.y + 82,
        `SETOR ${s.sector} · ${biome.name.toUpperCase()}`,
        '#fff6d1',
      );
    }

    this.audio.playSectorClear();

    // Ramp up min/max cruise speed gently on each sector (loops after sector 4 accelerating)
    const speedBump = Math.min(95, (s.sector - 1) * 14);
    s.player.minSpeed = 108 + speedBump * 0.55;
    s.player.maxSpeed = 285 + speedBump;
  }

  private triggerFuelChainBlast(x: number, y: number): void {
    const s = this.state;
    const radius = 125;
    s.shockwaves.push({
      x,
      y,
      radius: 10,
      maxRadius: radius,
      life: 0.34,
      maxLife: 0.34,
      color: '#ff922b',
    });
    s.hitstopTimer = Math.max(s.hitstopTimer, 0.035);

    // Clear nearby enemy bullets
    for (let i = s.enemyBullets.length - 1; i >= 0; i--) {
      const eb = s.enemyBullets[i];
      if (Math.hypot(eb.x - x, eb.y - y) <= radius) {
        s.enemyBullets.splice(i, 1);
      }
    }

    // Destroy nearby enemies in chain reaction
    for (const other of s.entities) {
      if (!other.alive) continue;
      if (other.kind === 'fuel' || other.kind === 'bridge' || other.kind === 'log') continue;
      if (Math.hypot(other.x - x, other.y - y) <= radius) {
        other.alive = false;
        const pts = other.kind === 'boat' ? 60 : other.kind === 'heli' ? 100 : 180;
        this.addScore(pts);
        this.spawnExplosion(other.x, other.y, '#ffa94d', 12, 125);
        this.addFloatingText(other.x, other.y + 8, `+${pts * s.player.grazeMultiplier}`, '#ffe066');
      }
    }
  }

  private killPlayer(reason: string): void {
    const s = this.state;
    if (!s.player.alive) return;
    s.player.alive = false;
    s.phase = 'gameover';
    s.deathReason = reason;
    s.screenShake = 14;
    this.spawnExplosion(s.player.x, s.player.y, '#ff6b35', 28, 185);
    this.audio.playExplosion(true);
    this.audio.updateEngine(0, false);

    if (s.score >= s.highScore) {
      s.highScore = Math.floor(s.score);
      writeHighScore(s.mode, s.highScore);
      if (s.mode === 'daily' && s.ghostSamples.length >= 2) {
        writeDailyGhost(s.seedLabel, s.ghostSamples);
        s.ghostRecord = s.ghostSamples.slice();
      }
    }

    this.emitHud(true);
  }

  step(dt: number): void {
    const s = this.state;
    if (s.phase === 'paused') return;

    s.time += dt;
    this.hudEmitTimer -= dt;
    this.fuelSoundCooldown -= dt;
    s.grazeSoundCooldown -= dt;
    s.bankGrazeCooldown -= dt;

    if (s.screenShake > 0) s.screenShake = Math.max(0, s.screenShake - dt * 28);
    if (s.bridgeFlash > 0) s.bridgeFlash = Math.max(0, s.bridgeFlash - dt * 1.8);
    if (s.lightningFlash > 0) s.lightningFlash = Math.max(0, s.lightningFlash - dt * 4.5);
    if (s.biomeBlend < 1) s.biomeBlend = Math.min(1, s.biomeBlend + dt / 1.5);

    // Update particles, shockwaves & floating texts even during hitstop/gameover
    for (let i = s.particles.length - 1; i >= 0; i--) {
      const pt = s.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) s.particles.splice(i, 1);
    }
    for (let i = s.shockwaves.length - 1; i >= 0; i--) {
      const sw = s.shockwaves[i];
      sw.life -= dt;
      const t = 1 - Math.max(0, sw.life / sw.maxLife);
      sw.radius = 10 + (sw.maxRadius - 10) * t;
      if (sw.life <= 0) s.shockwaves.splice(i, 1);
    }
    for (let i = s.floatingTexts.length - 1; i >= 0; i--) {
      const ft = s.floatingTexts[i];
      ft.y += 38 * dt;
      ft.life -= dt;
      if (ft.life <= 0) s.floatingTexts.splice(i, 1);
    }

    if (s.hitstopTimer > 0) {
      s.hitstopTimer = Math.max(0, s.hitstopTimer - dt);
      return;
    }

    if (s.phase === 'menu') {
      // Gentle flyover preview on menu screen
      s.cameraY += 72 * dt;
      this.river.ensureUpTo(s.cameraY + GAME_HEIGHT + 160);
      const b = this.river.getBoundsAt(s.cameraY + 132);
      s.player.x += (b.center - s.player.x) * 0.06;
      s.player.y = s.cameraY + (GAME_HEIGHT - s.player.screenY);
      return;
    }

    if (s.phase !== 'playing') {
      return;
    }

    const p = s.player;
    const baseCruise = p.minSpeed + (p.maxSpeed - p.minSpeed) * 0.42;

    // Speed control (keyboard or touch relative drag)
    let targetSpeed = baseCruise;
    if (this.input.up) targetSpeed = p.maxSpeed;
    else if (this.input.down) targetSpeed = p.minSpeed;
    else if (this.input.pointerActive) {
      if (this.input.pointerSpeedMod > 0) {
        targetSpeed = baseCruise + (p.maxSpeed - baseCruise) * this.input.pointerSpeedMod;
      } else {
        targetSpeed = baseCruise + (baseCruise - p.minSpeed) * this.input.pointerSpeedMod;
      }
    }
    p.speed += (targetSpeed - p.speed) * Math.min(1, dt * 8);

    // Horizontal steering
    let steer = 0;
    if (this.input.pointerActive && this.input.pointerTargetX !== null) {
      const dx = this.input.pointerTargetX - p.x;
      steer = Math.max(-1, Math.min(1, dx / 36));
    } else {
      if (this.input.left) steer -= 1;
      if (this.input.right) steer += 1;
    }
    const maxLatSpeed = 235;
    p.vx += (steer * maxLatSpeed - p.vx) * Math.min(1, dt * 15);
    p.x += p.vx * dt;
    p.bankAngle += (steer - p.bankAngle) * Math.min(1, dt * 12);

    // Advance camera and player with subtle thrust anticipation on screenY
    const speedRatio = (p.speed - p.minSpeed) / Math.max(1, p.maxSpeed - p.minSpeed);
    const targetScreenY = GAME_HEIGHT - 132 - (speedRatio - 0.42) * 24;
    p.screenY += (targetScreenY - p.screenY) * Math.min(1, dt * 7);

    s.cameraY += p.speed * dt;
    p.y = s.cameraY + (GAME_HEIGHT - p.screenY);
    s.distance += p.speed * dt;

    // Update engine sound pitch
    this.audio.updateEngine(speedRatio, true);

    // Sample daily ghost trajectory every 0.4s
    if (s.mode === 'daily' && s.ghostSamples.length < MAX_GHOST_SAMPLES) {
      s.ghostSampleTimer -= dt;
      if (s.ghostSampleTimer <= 0) {
        s.ghostSampleTimer = 0.4;
        s.ghostSamples.push({ x: p.x, y: p.y });
      }
    }

    // Parallax clouds drift down gently
    for (const c of s.clouds) {
      c.y += (c.speed + p.speed * 0.16) * dt;
      if (c.y - c.ry > GAME_HEIGHT + 40) {
        c.y = -c.ry - 30;
        c.x = (c.x + 117) % GAME_WIDTH;
      }
    }

    // Storm lightning atmosphere
    const currentBiome = BIOMES[(s.sector - 1) % BIOMES.length];
    if (currentBiome.isStorm) {
      s.lightningCooldown -= dt;
      if (s.lightningCooldown <= 0) {
        s.lightningCooldown = 9 + Math.random() * 6;
        s.lightningFlash = 0.85;
        this.audio.playThunder();
      }
    } else {
      s.lightningCooldown = 6;
    }

    // Ensure river & spawns ahead
    this.spawnAhead(s.cameraY + GAME_HEIGHT + 360);

    // Fuel consumption (accelerating burns more)
    const fuelDrain = 4.6 + speedRatio * 3.8;
    p.fuel -= fuelDrain * dt;
    p.isRefueling = false;

    // Graze decay
    if (p.grazeTimer > 0) {
      p.grazeTimer -= dt;
      if (p.grazeTimer <= 0 && p.grazeMultiplier > 1) {
        p.grazeMultiplier = 1;
      }
    }
    if (p.grazeSparkTimer > 0) {
      p.grazeSparkTimer -= dt;
      if (p.grazeSparkTimer <= 0) p.grazeSparkSide = 0;
    }

    // Firing (auto-fire during active touch drag on mobile)
    p.fireCooldown -= dt;
    if ((this.input.fire || this.input.pointerActive) && p.fireCooldown <= 0) {
      p.fireCooldown = 0.14;
      s.bullets.push({
        x: p.x,
        y: p.y + 16,
        vy: p.speed + 490,
        alive: true,
      });
      this.audio.playShot();
    }

    // Update bullets
    for (let i = s.bullets.length - 1; i >= 0; i--) {
      const b = s.bullets[i];
      b.y += b.vy * dt;
      if (b.y > s.cameraY + GAME_HEIGHT + 60) {
        s.bullets.splice(i, 1);
      }
    }

    // River bank collision (65% core hitbox) & bank graze
    const coreW = PLANE_WIDTH * 0.65;
    const coreH = PLANE_HEIGHT * 0.65;
    const fuelHitW = PLANE_WIDTH * 1.15;
    const fuelHitH = PLANE_HEIGHT * 1.15;

    const bounds = this.river.getBoundsAt(p.y);
    const distLeft = p.x - coreW / 2 - bounds.left;
    const distRight = bounds.right - (p.x + coreW / 2);

    if (distLeft <= 0 || distRight <= 0) {
      this.killPlayer('Colidiu na margem');
      return;
    }

    // Island shoreline collision & graze
    if (bounds.islandLeft !== undefined && bounds.islandRight !== undefined) {
      const inIslandX =
        p.x + coreW / 2 > bounds.islandLeft &&
        p.x - coreW / 2 < bounds.islandRight;
      if (inIslandX) {
        this.killPlayer('Colidiu na ilha');
        return;
      }
      if (s.bankGrazeCooldown <= 0) {
        const dIslandL = bounds.islandLeft - (p.x + coreW / 2);
        const dIslandR = p.x - coreW / 2 - bounds.islandRight;
        if (dIslandL > 0 && dIslandL < 15) {
          this.triggerGraze(1);
          s.bankGrazeCooldown = 0.55;
        } else if (dIslandR > 0 && dIslandR < 15) {
          this.triggerGraze(-1);
          s.bankGrazeCooldown = 0.55;
        }
      }
    }

    // Bank rasante (passing within 16px of shore without crashing)
    if (s.bankGrazeCooldown <= 0) {
      if (distLeft < 16) {
        this.triggerGraze(-1);
        s.bankGrazeCooldown = 0.55;
      } else if (distRight < 16) {
        this.triggerGraze(1);
        s.bankGrazeCooldown = 0.55;
      }
    }

    // Update enemy bullets (collision + graze)
    for (let i = s.enemyBullets.length - 1; i >= 0; i--) {
      const eb = s.enemyBullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;

      if (
        eb.y < s.cameraY - 50 ||
        eb.y > s.cameraY + GAME_HEIGHT + 50 ||
        eb.x < -30 ||
        eb.x > GAME_WIDTH + 30
      ) {
        s.enemyBullets.splice(i, 1);
        continue;
      }

      if (aabbOverlap(p.x, p.y, coreW, coreH, eb.x, eb.y, eb.radius * 2, eb.radius * 2)) {
        s.enemyBullets.splice(i, 1);
        this.killPlayer('Atingido por disparo inimigo');
        return;
      }

      if (!eb.grazed && aabbOverlap(p.x, p.y, PLANE_WIDTH + 24, PLANE_HEIGHT + 20, eb.x, eb.y, eb.radius * 2, eb.radius * 2)) {
        eb.grazed = true;
        const side: -1 | 1 = eb.x < p.x ? -1 : 1;
        this.triggerGraze(side, `RASANTE ×${Math.min(5, p.grazeMultiplier + 1)}`);
      }
    }

    // Update entities & collisions
    for (let i = s.entities.length - 1; i >= 0; i--) {
      const e = s.entities[i];

      // Cull well behind camera
      if (e.y < s.cameraY - 120) {
        s.entities.splice(i, 1);
        continue;
      }

      if (!e.alive) continue;

      // Movement by kind
      if (e.kind === 'boat' || e.kind === 'heli') {
        const eb = this.river.getBoundsAt(e.y);
        e.x += e.vx * dt;
        const margin = e.w * 0.55;
        if (e.x < eb.left + margin) {
          e.x = eb.left + margin;
          e.vx = Math.abs(e.vx);
        } else if (e.x > eb.right - margin) {
          e.x = eb.right - margin;
          e.vx = -Math.abs(e.vx);
        }
        // Keep river enemies bouncing off island edges too
        if (eb.islandLeft !== undefined && eb.islandRight !== undefined) {
          if (e.x + margin > eb.islandLeft && e.x - margin < eb.islandRight) {
            if (Math.abs(e.x - eb.islandLeft) < Math.abs(e.x - eb.islandRight)) {
              e.x = eb.islandLeft - margin;
              e.vx = -Math.abs(e.vx);
            } else {
              e.x = eb.islandRight + margin;
              e.vx = Math.abs(e.vx);
            }
          }
        }
        e.phase += dt * (e.kind === 'heli' ? 28 : 6);

        // Sector 2+: enemies fire readable, slow projectiles for active bullet-grazing
        if (
          s.sector >= 2 &&
          s.enemyBullets.length < 14 &&
          e.y > p.y + 80 &&
          e.y < s.cameraY + GAME_HEIGHT - 20
        ) {
          e.fireTimer = (e.fireTimer ?? 1.8) - dt;
          if (e.fireTimer <= 0) {
            const dx = p.x - e.x;
            const dy = p.y - e.y;
            const len = Math.max(1, Math.hypot(dx, dy));
            const bSpeed = e.kind === 'heli' ? 185 : 155;
            s.enemyBullets.push({
              x: e.x,
              y: e.y - 8,
              vx: (dx / len) * bSpeed * 0.55,
              vy: Math.min(-60, (dy / len) * bSpeed * 0.45),
              radius: 4,
              alive: true,
              grazed: false,
            });
            e.fireTimer = e.kind === 'heli' ? 2.0 + Math.random() * 0.8 : 2.4 + Math.random() * 0.9;
            this.audio.playEnemyShot();
          }
        }
      } else if (e.kind === 'jet') {
        if (e.warnTimer && e.warnTimer > 0) {
          e.warnTimer -= dt;
        } else {
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          if (e.x < -70 || e.x > GAME_WIDTH + 70) {
            e.alive = false;
            continue;
          }
        }
      }

      // Check bullets vs entity
      for (let j = s.bullets.length - 1; j >= 0; j--) {
        const b = s.bullets[j];
        if (!b.alive) continue;
        if (e.kind === 'jet' && e.warnTimer && e.warnTimer > 0) continue;

        if (aabbOverlap(b.x, b.y, 5, 14, e.x, e.y, e.w, e.h)) {
          b.alive = false;
          s.bullets.splice(j, 1);
          e.hp -= 1;
          if (e.hp <= 0) {
            e.alive = false;
            if (e.kind === 'fuel') {
              this.addScore(150);
              this.spawnExplosion(e.x, e.y, '#ff5938', 22, 165);
              this.addFloatingText(e.x, e.y + 10, `+${150 * p.grazeMultiplier}`, '#ff9f43');
              this.audio.playExplosion(true);
              s.screenShake = Math.max(s.screenShake, 7);
              this.triggerFuelChainBlast(e.x, e.y);
            } else if (e.kind === 'bridge') {
              this.addScore(500);
              this.spawnExplosion(e.x - 24, e.y, '#ff8f3f', 16, 160);
              this.spawnExplosion(e.x + 24, e.y, '#ffd166', 16, 160);
              this.audio.playExplosion(true);
              this.advanceSector(true);
            } else if (e.kind === 'log') {
              this.addScore(30);
              this.spawnExplosion(e.x, e.y, '#8d6e63', 8, 95);
              this.audio.playExplosion(false);
            } else {
              const pts = e.kind === 'boat' ? 60 : e.kind === 'heli' ? 100 : 180;
              this.addScore(pts);
              this.spawnExplosion(e.x, e.y, '#ff7b3b', 14, 130);
              this.addFloatingText(e.x, e.y + 10, `+${pts * p.grazeMultiplier}`, '#ffffff');
              this.audio.playExplosion(false);
              s.screenShake = Math.max(s.screenShake, 3);
            }
            break;
          } else {
            this.spawnExplosion(b.x, b.y, '#ffe066', 4, 70);
          }
        }
      }

      if (!e.alive) continue;

      // Player vs entity
      if (e.kind === 'fuel') {
        if (aabbOverlap(p.x, p.y, fuelHitW, fuelHitH, e.x, e.y, e.w, e.h)) {
          p.fuel = Math.min(100, p.fuel + 42 * dt);
          p.isRefueling = true;
          this.addScore(20 * dt);
          if (this.fuelSoundCooldown <= 0) {
            this.audio.playFuel();
            this.fuelSoundCooldown = 0.16;
          }
        }
      } else if (e.kind === 'bridge') {
        // Crossing an intact bridge still opens the next sector (lower reward than destroying it)
        if (p.y > e.y + e.h * 0.5) {
          e.alive = false;
          this.addScore(150);
          this.advanceSector(false);
        }
      } else {
        if (e.kind === 'jet' && e.warnTimer && e.warnTimer > 0) continue;

        if (aabbOverlap(p.x, p.y, coreW, coreH, e.x, e.y, e.w * 0.85, e.h * 0.85)) {
          const reason =
            e.kind === 'boat'
              ? 'Abatido por barco-patrulha'
              : e.kind === 'heli'
                ? 'Colidiu com helicóptero'
                : e.kind === 'log'
                  ? 'Bateu em tronco flutuante'
                  : 'Interceptado por caça';
          this.killPlayer(reason);
          return;
        }

        // Enemy rasante (graze)
        if (!e.grazed && aabbOverlap(p.x, p.y, PLANE_WIDTH + 34, PLANE_HEIGHT + 28, e.x, e.y, e.w, e.h)) {
          e.grazed = true;
          const side: -1 | 1 = e.x < p.x ? -1 : 1;
          this.triggerGraze(side, `RASANTE ×${Math.min(5, p.grazeMultiplier + 1)}`);
        }
      }
    }

    // Distance score
    s.score += p.speed * dt * 0.08 * p.grazeMultiplier;
    if (s.score > s.highScore) s.highScore = Math.floor(s.score);

    // Low fuel warning beep & tail smoke
    if (p.fuel <= 25 && p.fuel > 0) {
      s.lowFuelBeepTimer -= dt;
      if (s.lowFuelBeepTimer <= 0) {
        s.lowFuelBeepTimer = p.fuel <= 12 ? 0.28 : 0.58;
        this.audio.playLowFuel();
      }
      s.lowFuelSmokeTimer -= dt;
      if (s.lowFuelSmokeTimer <= 0) {
        s.lowFuelSmokeTimer = p.fuel <= 12 ? 0.05 : 0.1;
        s.particles.push({
          x: p.x + (Math.random() - 0.5) * 4,
          y: p.y - 16,
          vx: (Math.random() - 0.5) * 18,
          vy: -28 - Math.random() * 20,
          life: 0.35 + Math.random() * 0.2,
          maxLife: 0.55,
          size: 3 + Math.random() * 3.5,
          color: p.fuel <= 12 ? '#495057' : '#adb5bd',
        });
      }
    }

    if (p.fuel <= 0) {
      p.fuel = 0;
      this.killPlayer('Sem combustível');
      return;
    }

    this.emitHud(false);
  }
}

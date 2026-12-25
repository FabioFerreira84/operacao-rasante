import { GameAudio } from './audio';
import { resolveWorldAndEntities } from './collisions';
import {
  BASE_MAX_SPEED,
  BASE_MIN_SPEED,
  FUEL_SOUND_COOLDOWN,
  GHOST_SAMPLE_INTERVAL,
  HUD_EMIT_INTERVAL,
  MAX_GHOST_SAMPLES,
  MAX_LAT_SPEED,
  START_SCREEN_BOTTOM_OFFSET,
} from './constants';
import {
  addFloatingText,
  spawnExplosion,
  updateTransientEffects,
} from './effects';
import { getDailySeedLabel, hashSeed, RiverGenerator } from './riverGen';
import { spawnAhead } from './spawner';
import { buildHudSnapshot, createInitialState } from './state';
import {
  readDailyGhost,
  readHighScore,
  writeDailyGhost,
  writeHighScore,
} from './storage';
import { trackEvent } from './telemetry';
import {
  BIOMES,
  FIXED_DT,
  GAME_HEIGHT,
  GAME_WIDTH,
  type GameMode,
  type GameState,
  type HudSnapshot,
  type InputState,
} from './types';

export { readDailyGhost, writeDailyGhost, readHighScore, writeHighScore };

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
  private firstActionSent = false;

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
    this.state = createInitialState('normal', initialSeed, 'MENU', 'menu');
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
    this.state = createInitialState(mode, seed, seedLabel, 'playing');
    this.accumulator = 0;
    this.fuelSoundCooldown = 0;
    this.clearInputs();

    // Seed initial spawns visible ahead
    spawnAhead(this.state, this.river, GAME_HEIGHT + 420);

    this.audio.startEngine();
    if (!this.firstActionSent) {
      this.firstActionSent = true;
      trackEvent('first_action', { mode: mode === 'daily' ? 'daily' : 'classic' });
    }
    this.emitHud(true);
  }

  clearInputs(): void {
    this.input.left = false;
    this.input.right = false;
    this.input.up = false;
    this.input.down = false;
    this.input.fire = false;
    this.input.pointerActive = false;
    this.input.pointerTargetX = null;
    this.input.pointerSpeedMod = 0;
    this.state.touchOrigin = null;
    this.state.touchCurrent = null;
  }

  returnToMenu(): void {
    this.audio.stopEngine();
    this.clearInputs();
    this.state.phase = 'menu';
    this.emitHud(true);
  }

  pauseGame(): void {
    if (this.state.phase !== 'playing') return;
    this.state.phase = 'paused';
    this.clearInputs();
    this.audio.updateEngine(0, false);
    this.emitHud(true);
  }

  resumeGame(): void {
    if (this.state.phase !== 'paused') return;
    this.state.phase = 'playing';
    this.accumulator = 0;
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
    return buildHudSnapshot(this.state, this.audio.isMuted());
  }

  private emitHud(force = false): void {
    if (!this.onHud) return;
    if (force || this.hudEmitTimer <= 0) {
      this.hudEmitTimer = HUD_EMIT_INTERVAL;
      this.onHud(this.getHudSnapshot());
    }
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
      addFloatingText(
        s,
        GAME_WIDTH / 2,
        s.player.y + 82,
        `SETOR ${s.sector} · ${biome.name.toUpperCase()} · +25% FUEL`,
        '#fff6d1',
      );
    } else {
      addFloatingText(
        s,
        GAME_WIDTH / 2,
        s.player.y + 82,
        `SETOR ${s.sector} · ${biome.name.toUpperCase()}`,
        '#fff6d1',
      );
    }

    this.audio.playSectorClear();

    // Ramp up min/max cruise speed gently on each sector (loops after sector 4 accelerating)
    const speedBump = Math.min(95, (s.sector - 1) * 14);
    s.player.minSpeed = BASE_MIN_SPEED + speedBump * 0.55;
    s.player.maxSpeed = BASE_MAX_SPEED + speedBump;
  }

  private killPlayer(reason: string): void {
    const s = this.state;
    if (!s.player.alive) return;
    s.player.alive = false;
    s.phase = 'gameover';
    s.deathReason = reason;
    s.screenShake = 14;
    spawnExplosion(s, s.player.x, s.player.y, '#ff6b35', 28, 185);
    this.audio.playExplosion(true);
    this.audio.updateEngine(0, false);

    const finalScore = Math.floor(s.score);
    if (finalScore > s.initialHighScore) {
      s.highScore = finalScore;
      writeHighScore(s.mode, s.highScore);
      if (s.mode === 'daily' && s.ghostSamples.length >= 2) {
        writeDailyGhost(s.seedLabel, s.ghostSamples);
        s.ghostRecord = s.ghostSamples.slice();
      }
    }

    trackEvent('run_end', { mode: s.mode === 'daily' ? 'daily' : 'classic', score: finalScore, sector: s.sector, durationSec: Math.round(s.time * 10) / 10 });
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

    updateTransientEffects(s, dt);

    if (s.hitstopTimer > 0) {
      s.hitstopTimer = Math.max(0, s.hitstopTimer - dt);
      return;
    }

    if (s.phase === 'menu') {
      // Gentle flyover preview on menu screen
      s.cameraY += 72 * dt;
      this.river.ensureUpTo(s.cameraY + GAME_HEIGHT + 160);
      const b = this.river.getBoundsAt(s.cameraY + START_SCREEN_BOTTOM_OFFSET);
      s.player.x += (b.center - s.player.x) * 0.06;
      s.player.y = s.cameraY + (GAME_HEIGHT - s.player.screenY);
      return;
    }

    if (s.phase !== 'playing') return;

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
    p.vx += (steer * MAX_LAT_SPEED - p.vx) * Math.min(1, dt * 15);
    p.x += p.vx * dt;
    p.bankAngle += (steer - p.bankAngle) * Math.min(1, dt * 12);

    // Advance camera and player with subtle thrust anticipation on screenY
    const speedRatio = (p.speed - p.minSpeed) / Math.max(1, p.maxSpeed - p.minSpeed);
    const targetScreenY = GAME_HEIGHT - START_SCREEN_BOTTOM_OFFSET - (speedRatio - 0.42) * 24;
    p.screenY += (targetScreenY - p.screenY) * Math.min(1, dt * 7);

    s.cameraY += p.speed * dt;
    p.y = s.cameraY + (GAME_HEIGHT - p.screenY);
    s.distance += p.speed * dt;
    this.audio.updateEngine(speedRatio, true);

    // Sample daily ghost trajectory every 0.4s
    if (s.mode === 'daily' && s.ghostSamples.length < MAX_GHOST_SAMPLES) {
      s.ghostSampleTimer -= dt;
      if (s.ghostSampleTimer <= 0) {
        s.ghostSampleTimer = GHOST_SAMPLE_INTERVAL;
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
    spawnAhead(s, this.river, s.cameraY + GAME_HEIGHT + 360);

    // Fuel consumption & graze decay
    p.fuel -= (4.6 + speedRatio * 3.8) * dt;
    p.isRefueling = false;
    if (p.grazeTimer > 0) {
      p.grazeTimer -= dt;
      if (p.grazeTimer <= 0 && p.grazeMultiplier > 1) p.grazeMultiplier = 1;
    }
    if (p.grazeSparkTimer > 0) {
      p.grazeSparkTimer -= dt;
      if (p.grazeSparkTimer <= 0) p.grazeSparkSide = 0;
    }
    if (s.overdriveTimer > 0) s.overdriveTimer = Math.max(0, s.overdriveTimer - dt);

    // Firing (auto-fire during active touch drag on mobile) & bullet advance
    p.fireCooldown -= dt;
    if ((this.input.fire || this.input.pointerActive) && p.fireCooldown <= 0) {
      p.fireCooldown = 0.14;
      const by = p.y + 16;
      const bvy = p.speed + 490;
      if (s.overdriveTimer > 0) {
        s.bullets.push({ x: p.x - 8, y: by, vy: bvy, alive: true }, { x: p.x + 8, y: by, vy: bvy, alive: true });
      } else {
        s.bullets.push({ x: p.x, y: by, vy: bvy, alive: true });
      }
      this.audio.playShot();
    }
    for (let i = s.bullets.length - 1; i >= 0; i--) {
      const b = s.bullets[i];
      b.y += b.vy * dt;
      if (b.y > s.cameraY + GAME_HEIGHT + 60) s.bullets.splice(i, 1);
    }

    // World bounds, enemy bullets, entities & collisions
    const died = resolveWorldAndEntities(s, this.river, this.input, dt, {
      killPlayer: (reason) => this.killPlayer(reason),
      advanceSector: (destroyedBridge) => this.advanceSector(destroyedBridge),
      onPlayGraze: (mult) => this.audio.playGraze(mult),
      onPlayOverdrive: () => { this.audio.playOverdrive(); trackEvent('overdrive_triggered', { sector: s.sector }); },
      onArmoredBridgeDestroyed: () => trackEvent('armored_bridge_destroyed', { sector: s.sector }),
      onPlayEnemyShot: () => this.audio.playEnemyShot(),
      onPlayExplosion: (large) => this.audio.playExplosion(large),
      onTryPlayFuel: () => {
        if (this.fuelSoundCooldown <= 0) {
          this.audio.playFuel();
          this.fuelSoundCooldown = FUEL_SOUND_COOLDOWN;
        }
      },
    });
    if (died) return;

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

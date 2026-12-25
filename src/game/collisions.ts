import {
  CORE_HITBOX_SCALE,
  FUEL_AUTOPROTECT_RANGE,
  FUEL_HITBOX_SCALE,
} from './constants';
import {
  addFloatingText,
  addScore,
  spawnExplosion,
  triggerFuelChainBlast,
  triggerGraze,
} from './effects';
import type { RiverGenerator } from './riverGen';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  PLANE_HEIGHT,
  PLANE_WIDTH,
  type GameState,
  type InputState,
} from './types';

export interface CollisionCallbacks {
  killPlayer: (reason: string) => void;
  advanceSector: (destroyedBridge: boolean) => void;
  onPlayGraze: (multiplier: number) => void;
  onPlayOverdrive?: () => void;
  onArmoredBridgeDestroyed?: () => void;
  onPlayEnemyShot: () => void;
  onPlayExplosion: (large: boolean) => void;
  onTryPlayFuel: () => void;
}

export function aabbOverlap(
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

/**
 * Resolves river bank/island hazards, enemy bullets, entity movement,
 * bullet-vs-entity hits (with mobile auto-fire fuel protection), and
 * player-vs-entity collisions. Returns true if the player died this tick.
 */
export function resolveWorldAndEntities(
  s: GameState,
  river: RiverGenerator,
  input: InputState,
  dt: number,
  cb: CollisionCallbacks,
): boolean {
  const p = s.player;
  const coreW = PLANE_WIDTH * CORE_HITBOX_SCALE;
  const coreH = PLANE_HEIGHT * CORE_HITBOX_SCALE;
  const fuelHitW = PLANE_WIDTH * FUEL_HITBOX_SCALE;
  const fuelHitH = PLANE_HEIGHT * FUEL_HITBOX_SCALE;

  // River bank collision (65% core hitbox) & bank graze
  const bounds = river.getBoundsAt(p.y);
  const distLeft = p.x - coreW / 2 - bounds.left;
  const distRight = bounds.right - (p.x + coreW / 2);

  if (distLeft <= 0 || distRight <= 0) {
    cb.killPlayer('Colidiu na margem');
    return true;
  }

  // Island shoreline collision & graze
  if (bounds.islandLeft !== undefined && bounds.islandRight !== undefined) {
    const inIslandX =
      p.x + coreW / 2 > bounds.islandLeft &&
      p.x - coreW / 2 < bounds.islandRight;
    if (inIslandX) {
      cb.killPlayer('Colidiu na ilha');
      return true;
    }
    if (s.bankGrazeCooldown <= 0) {
      const dIslandL = bounds.islandLeft - (p.x + coreW / 2);
      const dIslandR = p.x - coreW / 2 - bounds.islandRight;
      if (dIslandL > 0 && dIslandL < 15) {
        triggerGraze(s, 1, cb.onPlayGraze, undefined, cb.onPlayOverdrive);
        s.bankGrazeCooldown = 0.55;
      } else if (dIslandR > 0 && dIslandR < 15) {
        triggerGraze(s, -1, cb.onPlayGraze, undefined, cb.onPlayOverdrive);
        s.bankGrazeCooldown = 0.55;
      }
    }
  }

  // Bank rasante (passing within 16px of shore without crashing)
  if (s.bankGrazeCooldown <= 0) {
    if (distLeft < 16) {
      triggerGraze(s, -1, cb.onPlayGraze, undefined, cb.onPlayOverdrive);
      s.bankGrazeCooldown = 0.55;
    } else if (distRight < 16) {
      triggerGraze(s, 1, cb.onPlayGraze, undefined, cb.onPlayOverdrive);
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
      cb.killPlayer('Atingido por disparo inimigo');
      return true;
    }

    if (
      !eb.grazed &&
      aabbOverlap(p.x, p.y, PLANE_WIDTH + 24, PLANE_HEIGHT + 20, eb.x, eb.y, eb.radius * 2, eb.radius * 2)
    ) {
      eb.grazed = true;
      const side: -1 | 1 = eb.x < p.x ? -1 : 1;
      triggerGraze(
        s,
        side,
        cb.onPlayGraze,
        `RASANTE ×${Math.min(5, p.grazeMultiplier + 1)}`,
        cb.onPlayOverdrive,
      );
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
      const eb = river.getBoundsAt(e.y);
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
        // Re-clamp against outer river banks after island push-out
        if (e.x < eb.left + margin) {
          e.x = eb.left + margin;
          e.vx = Math.abs(e.vx);
        } else if (e.x > eb.right - margin) {
          e.x = eb.right - margin;
          e.vx = -Math.abs(e.vx);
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
          e.fireTimer =
            e.kind === 'heli'
              ? 2.0 + river.nextRandom() * 0.8
              : 2.4 + river.nextRandom() * 0.9;
          cb.onPlayEnemyShot();
        }
      }
    } else if (e.kind === 'bridge' && e.armored) {
      e.phase += dt * 4;
      if (
        s.enemyBullets.length < 16 &&
        e.y > p.y + 70 &&
        e.y < s.cameraY + GAME_HEIGHT - 16
      ) {
        e.fireTimer = (e.fireTimer ?? 1.4) - dt;
        if (e.fireTimer <= 0) {
          const shots = river.nextRandom() < 0.5 ? 1 : 2;
          const offsets = shots === 1 ? [0] : [-e.w * 0.28, e.w * 0.28];
          for (const ox of offsets) {
            const spread = (river.nextRandom() - 0.5) * 44;
            s.enemyBullets.push({
              x: e.x + ox,
              y: e.y - e.h * 0.45,
              vx: spread,
              vy: -(165 + river.nextRandom() * 25),
              radius: 4.5,
              alive: true,
              grazed: false,
            });
          }
          e.fireTimer = 1.65 + river.nextRandom() * 0.75;
          cb.onPlayEnemyShot();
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
    const isFuelProtected =
      e.kind === 'fuel' &&
      (p.isRefueling ||
        aabbOverlap(p.x, p.y, fuelHitW, fuelHitH, e.x, e.y, e.w, e.h) ||
        (input.pointerActive &&
          Math.abs(p.x - e.x) < e.w * 0.65 + PLANE_WIDTH * 0.35 &&
          e.y >= p.y &&
          e.y - p.y < FUEL_AUTOPROTECT_RANGE));

    if (!isFuelProtected) {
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
              addScore(s, 150);
              spawnExplosion(s, e.x, e.y, '#ff5938', 22, 165);
              addFloatingText(s, e.x, e.y + 10, `+${150 * p.grazeMultiplier}`, '#ff9f43');
              cb.onPlayExplosion(true);
              s.screenShake = Math.max(s.screenShake, 7);
              triggerFuelChainBlast(s, e.x, e.y);
            } else if (e.kind === 'bridge') {
              if (e.armored) {
                addScore(s, 1000);
                spawnExplosion(s, e.x - 36, e.y, '#ff5938', 18, 175);
                spawnExplosion(s, e.x, e.y, '#22d3ee', 20, 185);
                spawnExplosion(s, e.x + 36, e.y, '#ffd166', 18, 175);
                s.shockwaves.push({
                  x: e.x,
                  y: e.y,
                  radius: 14,
                  maxRadius: 120,
                  life: 0.42,
                  maxLife: 0.42,
                  color: '#ff922b',
                });
                addFloatingText(s, e.x, e.y + 18, 'PONTE BLINDADA +500!', '#ffd43b');
                s.screenShake = Math.max(s.screenShake, 12);
                cb.onArmoredBridgeDestroyed?.();
              } else {
                addScore(s, 500);
                spawnExplosion(s, e.x - 24, e.y, '#ff8f3f', 16, 160);
                spawnExplosion(s, e.x + 24, e.y, '#ffd166', 16, 160);
              }
              cb.onPlayExplosion(true);
              cb.advanceSector(true);
            } else if (e.kind === 'log') {
              addScore(s, 30);
              spawnExplosion(s, e.x, e.y, '#8d6e63', 8, 95);
              cb.onPlayExplosion(false);
            } else {
              const pts = e.kind === 'boat' ? 60 : e.kind === 'heli' ? 100 : 180;
              addScore(s, pts);
              spawnExplosion(s, e.x, e.y, '#ff7b3b', 14, 130);
              addFloatingText(s, e.x, e.y + 10, `+${pts * p.grazeMultiplier}`, '#ffffff');
              cb.onPlayExplosion(false);
              s.screenShake = Math.max(s.screenShake, 3);
            }
            break;
          } else {
            spawnExplosion(s, b.x, b.y, '#ffe066', 4, 70);
          }
        }
      }
    }

    if (!e.alive) continue;

    // Player vs entity
    if (e.kind === 'fuel') {
      if (aabbOverlap(p.x, p.y, fuelHitW, fuelHitH, e.x, e.y, e.w, e.h)) {
        p.fuel = Math.min(100, p.fuel + 42 * dt);
        p.isRefueling = true;
        addScore(s, 20 * dt);
        cb.onTryPlayFuel();
      }
    } else if (e.kind === 'bridge') {
      // Crossing an intact bridge still opens the next sector (lower reward than destroying it)
      if (p.y > e.y + e.h * 0.5) {
        e.alive = false;
        addScore(s, 150);
        cb.advanceSector(false);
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
        cb.killPlayer(reason);
        return true;
      }

      // Enemy rasante (graze)
      if (
        !e.grazed &&
        aabbOverlap(p.x, p.y, PLANE_WIDTH + 34, PLANE_HEIGHT + 28, e.x, e.y, e.w, e.h)
      ) {
        e.grazed = true;
        const side: -1 | 1 = e.x < p.x ? -1 : 1;
        triggerGraze(
          s,
          side,
          cb.onPlayGraze,
          `RASANTE ×${Math.min(5, p.grazeMultiplier + 1)}`,
          cb.onPlayOverdrive,
        );
      }
    }
  }

  return false;
}

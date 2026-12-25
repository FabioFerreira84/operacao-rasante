import { PLANE_WIDTH, type GameState } from './types';

export function addScore(s: GameState, points: number): void {
  s.score += points * s.player.grazeMultiplier;
  if (s.score > s.highScore) {
    s.highScore = Math.floor(s.score);
  }
}

export function addFloatingText(
  s: GameState,
  x: number,
  y: number,
  text: string,
  color: string,
): void {
  s.floatingTexts.push({
    x,
    y,
    text,
    color,
    life: 0.75,
    maxLife: 0.75,
  });
}

export function spawnExplosion(
  s: GameState,
  x: number,
  y: number,
  color: string,
  count: number,
  speed = 130,
): void {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const mag = speed * (0.35 + Math.random() * 0.75);
    s.particles.push({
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

export function spawnGrazeSparks(s: GameState, side: -1 | 1): void {
  const p = s.player;
  const wx = p.x + side * (PLANE_WIDTH * 0.55);
  const wy = p.y - 2;
  for (let i = 0; i < 4; i++) {
    s.particles.push({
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

export function triggerGraze(
  s: GameState,
  side: -1 | 1,
  onPlayGraze: (multiplier: number) => void,
  label?: string,
  onPlayOverdrive?: () => void,
): void {
  const p = s.player;
  p.grazeTimer = 3.2;
  p.grazeMultiplier = Math.min(5, p.grazeMultiplier + 1);
  if (p.grazeMultiplier > s.maxMultiplier) {
    s.maxMultiplier = p.grazeMultiplier;
  }
  p.grazeSparkSide = side;
  p.grazeSparkTimer = 0.26;
  p.fuel = Math.min(100, p.fuel + 2.5);
  addScore(s, 35);
  spawnGrazeSparks(s, side);

  if (s.grazeSoundCooldown <= 0) {
    onPlayGraze(p.grazeMultiplier);
    s.grazeSoundCooldown = 0.12;
  }

  if (label) {
    addFloatingText(s, p.x + side * 18, p.y + 18, label, '#ffe066');
  } else {
    addFloatingText(
      s,
      p.x + side * 18,
      p.y + 18,
      `RASANTE ×${p.grazeMultiplier}`,
      '#ffe066',
    );
  }

  if (s.overdriveTimer <= 0) {
    s.overdriveCharge = Math.min(100, s.overdriveCharge + 20);
    if (s.overdriveCharge >= 100) {
      s.overdriveCharge = 0;
      s.overdriveTimer = 5;
      addScore(s, 50);
      addFloatingText(s, p.x, p.y + 38, 'OVERDRIVE!', '#22d3ee');
      s.shockwaves.push({
        x: p.x,
        y: p.y,
        radius: 10,
        maxRadius: 68,
        life: 0.3,
        maxLife: 0.3,
        color: '#22d3ee',
      });
      onPlayOverdrive?.();
    }
  }
}

export function triggerFuelChainBlast(s: GameState, x: number, y: number): void {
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
      addScore(s, pts);
      spawnExplosion(s, other.x, other.y, '#ffa94d', 12, 125);
      addFloatingText(
        s,
        other.x,
        other.y + 8,
        `+${pts * s.player.grazeMultiplier}`,
        '#ffe066',
      );
    }
  }
}

export function updateTransientEffects(s: GameState, dt: number): void {
  if (s.screenShake > 0) s.screenShake = Math.max(0, s.screenShake - dt * 28);
  if (s.bridgeFlash > 0) s.bridgeFlash = Math.max(0, s.bridgeFlash - dt * 1.8);
  if (s.lightningFlash > 0) s.lightningFlash = Math.max(0, s.lightningFlash - dt * 4.5);
  if (s.biomeBlend < 1) s.biomeBlend = Math.min(1, s.biomeBlend + dt / 1.5);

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
}

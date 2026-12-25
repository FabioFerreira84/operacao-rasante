import { RiverGenerator, SLICE_HEIGHT } from './riverGen';
import {
  BIOMES,
  GAME_HEIGHT,
  GAME_WIDTH,
  PLANE_HEIGHT,
  PLANE_WIDTH,
  type BiomePalette,
  type Entity,
  type GameState,
} from './types';

function lerpHex(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) + (((pb >> 16) & 255) - ((pa >> 16) & 255)) * t);
  const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * t);
  const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * t);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

function getBlendedBiome(state: GameState): {
  palette: BiomePalette;
  stormAlpha: number;
  nightAlpha: number;
} {
  const curr = BIOMES[(state.sector - 1) % BIOMES.length];
  const prev = BIOMES[state.prevBiomeIndex % BIOMES.length];
  const t = state.biomeBlend;
  if (t >= 1 || prev.id === curr.id) {
    return {
      palette: curr,
      stormAlpha: curr.isStorm ? 1 : 0,
      nightAlpha: curr.isNight ? 1 : 0,
    };
  }
  return {
    palette: {
      ...curr,
      water: lerpHex(prev.water, curr.water, t),
      waterDeep: lerpHex(prev.waterDeep, curr.waterDeep, t),
      sand: lerpHex(prev.sand, curr.sand, t),
      ground: lerpHex(prev.ground, curr.ground, t),
      treeDark: lerpHex(prev.treeDark, curr.treeDark, t),
      treeMid: lerpHex(prev.treeMid, curr.treeMid, t),
      treeLight: lerpHex(prev.treeLight, curr.treeLight, t),
      bridgeDeck: lerpHex(prev.bridgeDeck, curr.bridgeDeck, t),
      bridgeRail: lerpHex(prev.bridgeRail, curr.bridgeRail, t),
    },
    stormAlpha: (prev.isStorm ? 1 : 0) + ((curr.isStorm ? 1 : 0) - (prev.isStorm ? 1 : 0)) * t,
    nightAlpha: (prev.isNight ? 1 : 0) + ((curr.isNight ? 1 : 0) - (prev.isNight ? 1 : 0)) * t,
  };
}

function worldToScreenY(worldY: number, cameraY: number): number {
  return GAME_HEIGHT - (worldY - cameraY);
}

function drawWaterCurrent(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  biome: BiomePalette,
): void {
  ctx.fillStyle = biome.water;
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Subtle vertical deep channel band
  ctx.fillStyle = biome.waterDeep;
  ctx.fillRect(GAME_WIDTH * 0.28, 0, GAME_WIDTH * 0.44, GAME_HEIGHT);

  // Animated current streaks scrolling with camera
  ctx.strokeStyle = biome.current;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const offset = (state.cameraY + state.time * 42) % 90;
  for (let i = 0; i < 11; i++) {
    const x = 32 + ((i * 37) % (GAME_WIDTH - 64));
    const yStart = ((i * 73 + offset) % (GAME_HEIGHT + 90)) - 45;
    ctx.beginPath();
    ctx.moveTo(x, yStart);
    ctx.lineTo(x, yStart + 26 + (i % 3) * 8);
    ctx.stroke();
  }
}

function drawBanksAndForest(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  river: RiverGenerator,
  biome: BiomePalette,
): void {
  const startIdx = Math.max(0, Math.floor(state.cameraY / SLICE_HEIGHT) - 1);
  const endIdx = Math.ceil((state.cameraY + GAME_HEIGHT) / SLICE_HEIGHT) + 2;
  river.ensureUpTo(endIdx * SLICE_HEIGHT);

  const leftPts: Array<[number, number]> = [];
  const rightPts: Array<[number, number]> = [];

  for (let i = startIdx; i <= endIdx; i++) {
    const s = river.getSlice(i);
    const sy = worldToScreenY(s.y, state.cameraY);
    leftPts.push([s.leftBank, sy]);
    rightPts.push([s.rightBank, sy]);
  }

  const drawSide = (pts: Array<[number, number]>, isLeft: boolean) => {
    if (pts.length < 2) return;

    // Shoreline foam halo
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + (isLeft ? 5 : -5), pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] + (isLeft ? 5 : -5), pts[i][1]);
    }
    ctx.strokeStyle = biome.foam;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Sand strip
    ctx.beginPath();
    ctx.moveTo(isLeft ? -10 : GAME_WIDTH + 10, pts[0][1] + 24);
    for (let i = 0; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.lineTo(isLeft ? -10 : GAME_WIDTH + 10, pts[pts.length - 1][1] - 24);
    ctx.closePath();
    ctx.fillStyle = biome.sand;
    ctx.fill();

    // Jungle ground inset
    const inset = isLeft ? -12 : 12;
    ctx.beginPath();
    ctx.moveTo(isLeft ? -10 : GAME_WIDTH + 10, pts[0][1] + 24);
    for (let i = 0; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] + inset, pts[i][1]);
    }
    ctx.lineTo(isLeft ? -10 : GAME_WIDTH + 10, pts[pts.length - 1][1] - 24);
    ctx.closePath();
    ctx.fillStyle = biome.ground;
    ctx.fill();
  };

  drawSide(leftPts, true);
  drawSide(rightPts, false);

  // Draw central islands / bifurcations as contiguous spans
  let run: Array<{ left: number; right: number; sy: number }> = [];
  const flushIsland = () => {
    if (run.length === 0) return;
    if (run.length === 1) {
      const seg = run[0];
      const cx = (seg.left + seg.right) / 2;
      const rx = Math.max(2, (seg.right - seg.left) / 2);
      const ry = SLICE_HEIGHT * 0.55;
      ctx.beginPath();
      ctx.ellipse(cx, seg.sy, rx + 3, ry + 3, 0, 0, Math.PI * 2);
      ctx.strokeStyle = biome.foam;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, seg.sy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = biome.sand;
      ctx.fill();
      run = [];
      return;
    }
    // Foam halo
    ctx.beginPath();
    ctx.moveTo(run[0].left - 3, run[0].sy);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].left - 3, run[k].sy);
    for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k].right + 3, run[k].sy);
    ctx.closePath();
    ctx.strokeStyle = biome.foam;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Sand body
    ctx.beginPath();
    ctx.moveTo(run[0].left, run[0].sy);
    for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].left, run[k].sy);
    for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k].right, run[k].sy);
    ctx.closePath();
    ctx.fillStyle = biome.sand;
    ctx.fill();

    // Green jungle core + tree dots
    ctx.fillStyle = biome.ground;
    for (const seg of run) {
      const w = seg.right - seg.left;
      if (w > 18) {
        ctx.beginPath();
        ctx.ellipse((seg.left + seg.right) / 2, seg.sy, (w - 10) / 2, SLICE_HEIGHT * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let k = 1; k < run.length - 1; k += 2) {
      const seg = run[k];
      const w = seg.right - seg.left;
      if (w > 22) {
        const cx = (seg.left + seg.right) / 2;
        const r = Math.min(13, w * 0.28);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.arc(cx + 2, seg.sy + 3, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = k % 4 === 1 ? biome.treeMid : biome.treeLight;
        ctx.beginPath();
        ctx.arc(cx, seg.sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    run = [];
  };

  for (let i = startIdx; i <= endIdx; i++) {
    const s = river.getSlice(i);
    if (s.islandLeft !== undefined && s.islandRight !== undefined) {
      run.push({
        left: s.islandLeft,
        right: s.islandRight,
        sy: worldToScreenY(s.y, state.cameraY),
      });
    } else {
      flushIsland();
    }
  }
  flushIsland();

  // Geometric layered tree canopies
  const shades = [biome.treeDark, biome.treeMid, biome.treeLight];
  for (let i = startIdx; i <= endIdx; i++) {
    const s = river.getSlice(i);
    const sy = worldToScreenY(s.y, state.cameraY);

    for (const t of s.treesLeft) {
      const tx = s.leftBank + t.offsetX;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.arc(tx + 3, sy + 4, t.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = shades[t.shade];
      ctx.beginPath();
      ctx.arc(tx, sy, t.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = biome.treeLight;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(tx - t.radius * 0.25, sy - t.radius * 0.25, t.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    for (const t of s.treesRight) {
      const tx = s.rightBank + t.offsetX;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.arc(tx + 3, sy + 4, t.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = shades[t.shade];
      ctx.beginPath();
      ctx.arc(tx, sy, t.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = biome.treeLight;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(tx - t.radius * 0.25, sy - t.radius * 0.25, t.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

function drawFuelBarge(
  ctx: CanvasRenderingContext2D,
  e: Entity,
  sy: number,
  isNight: boolean,
  time: number,
): void {
  const hw = e.w / 2;
  const hh = e.h / 2;

  ctx.save();
  ctx.translate(e.x, sy);

  // Subtle flat shadow
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  ctx.fillRect(-hw + 4, -hh + 5, e.w, e.h);

  // Water ripple outline
  const pulse = Math.sin(time * 4 + e.phase) * 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-hw - 2 - pulse * 0.4, -hh - 2 - pulse * 0.4, e.w + 4 + pulse * 0.8, e.h + 4 + pulse * 0.8);

  // Hull (red & yellow striped barge)
  ctx.fillStyle = '#c92a2a';
  ctx.fillRect(-hw, -hh, e.w, e.h);

  ctx.fillStyle = '#ffd43b';
  ctx.fillRect(-hw + 2, -hh + 3, e.w - 4, 8);
  ctx.fillRect(-hw + 2, hh - 11, e.w - 4, 8);

  // Center deck
  ctx.fillStyle = '#e03131';
  ctx.fillRect(-hw + 4, -10, e.w - 8, 20);

  // Vertical crisp label "FUEL"
  ctx.save();
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 10px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FUEL', 0, 0.5);
  ctx.restore();

  // Night beacon lights
  if (isNight) {
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 42);
    glow.addColorStop(0, 'rgba(255, 212, 59, 0.5)');
    glow.addColorStop(1, 'rgba(255, 212, 59, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff3bf';
    ctx.beginPath();
    ctx.arc(-hw + 3, -hh + 3, 2.5, 0, Math.PI * 2);
    ctx.arc(hw - 3, hh - 3, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBridge(
  ctx: CanvasRenderingContext2D,
  e: Entity,
  sy: number,
  biome: BiomePalette,
  time: number,
): void {
  const hw = e.w / 2;
  const hh = e.h / 2;

  ctx.save();
  ctx.translate(e.x, sy);

  // Shadow on water
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.fillRect(-hw, -hh + 8, e.w, e.h);

  // Main deck (steel-plated for Armored Bridge mini-boss)
  ctx.fillStyle = e.armored ? '#343a40' : biome.bridgeDeck;
  ctx.fillRect(-hw, -hh, e.w, e.h);

  // Truss cross pattern
  ctx.strokeStyle = e.armored ? 'rgba(255, 193, 7, 0.25)' : 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  for (let x = -hw + 12; x < hw - 8; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, -hh + 4);
    ctx.lineTo(x + 14, hh - 4);
    ctx.moveTo(x + 14, -hh + 4);
    ctx.lineTo(x, hh - 4);
    ctx.stroke();
  }

  // Rails
  ctx.fillStyle = e.armored ? '#ff922b' : biome.bridgeRail;
  ctx.fillRect(-hw, -hh, e.w, 4);
  ctx.fillRect(-hw, hh - 4, e.w, 4);

  // Armored turret mounts & pulsing armor bar
  if (e.armored) {
    const pulse = 0.65 + Math.sin(time * 9) * 0.35;
    for (const tx of [-e.w * 0.28, e.w * 0.28]) {
      ctx.fillStyle = '#212529';
      ctx.beginPath();
      ctx.arc(tx, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 77, 109, ${pulse})`;
      ctx.beginPath();
      ctx.arc(tx, 3, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const barW = Math.min(96, e.w * 0.6);
    const barH = 5;
    const hpPct = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect(-barW / 2 - 1, -hh - 11, barW + 2, barH + 2);
    ctx.fillStyle = `rgba(255, 146, 43, ${0.7 + pulse * 0.3})`;
    ctx.fillRect(-barW / 2, -hh - 10, barW * hpPct, barH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-barW / 2, -hh - 10, barW, barH);
  }

  // Night bridge warning lamps
  if (biome.isNight) {
    ctx.fillStyle = '#ffd43b';
    for (let x = -hw + 10; x <= hw - 10; x += 36) {
      ctx.beginPath();
      ctx.arc(x, -hh + 2, 2.4, 0, Math.PI * 2);
      ctx.arc(x, hh - 2, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Damage cracks if hit once
  if (e.hp < e.maxHp) {
    ctx.strokeStyle = '#ff6b35';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-10, -hh);
    ctx.lineTo(2, 0);
    ctx.lineTo(-6, hh);
    ctx.stroke();
  }

  ctx.restore();
}

function drawLog(ctx: CanvasRenderingContext2D, e: Entity, sy: number): void {
  const hw = e.w / 2;
  const hh = e.h / 2;
  ctx.save();
  ctx.translate(e.x, sy);
  ctx.rotate(e.phase);

  // Subtle ripple
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(-hw - 2, -hh - 2, e.w + 4, e.h + 4);

  // Flat shadow
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  ctx.fillRect(-hw + 3, -hh + 4, e.w, e.h);

  // Timber log
  ctx.fillStyle = '#6c4a2e';
  ctx.fillRect(-hw, -hh, e.w, e.h);
  ctx.fillStyle = '#8b623f';
  ctx.fillRect(-hw + 2, -hh + 2, e.w - 4, 4);
  ctx.fillStyle = '#c49a6c';
  ctx.fillRect(hw - 3, -hh + 2, 3, e.h - 4);

  ctx.restore();
}

function drawBoat(ctx: CanvasRenderingContext2D, e: Entity, sy: number): void {
  const dir = e.vx >= 0 ? 1 : -1;
  ctx.save();
  ctx.translate(e.x, sy);
  ctx.scale(dir, 1);

  // V-shaped wake behind boat
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(-34, -12);
  ctx.moveTo(-12, 0);
  ctx.lineTo(-34, 12);
  ctx.stroke();

  // Flat shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.moveTo(19, 4);
  ctx.lineTo(-13, 11);
  ctx.lineTo(-13, -3);
  ctx.closePath();
  ctx.fill();

  // Patrol hull
  ctx.fillStyle = '#2b3a42';
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(6, -8);
  ctx.lineTo(-16, -7);
  ctx.lineTo(-16, 7);
  ctx.lineTo(6, 8);
  ctx.closePath();
  ctx.fill();

  // Cabin & red stripe
  ctx.fillStyle = '#d9480f';
  ctx.fillRect(-6, -4, 10, 8);
  ctx.fillStyle = '#e9ecef';
  ctx.fillRect(0, -3, 5, 6);

  ctx.restore();
}

function drawHeli(ctx: CanvasRenderingContext2D, e: Entity, sy: number): void {
  const dir = e.vx >= 0 ? 1 : -1;
  ctx.save();
  ctx.translate(e.x, sy);
  ctx.scale(dir, 1);

  // Projected flat shadow
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  ctx.beginPath();
  ctx.ellipse(8, 12, 13, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tail boom
  ctx.fillStyle = '#3c4a3e';
  ctx.fillRect(-18, -2.5, 16, 5);
  ctx.fillStyle = '#e8590c';
  ctx.fillRect(-19, -6, 3, 12);

  // Fuselage
  ctx.fillStyle = '#4f6252';
  ctx.beginPath();
  ctx.ellipse(2, 0, 12, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cockpit glass
  ctx.fillStyle = '#74c0fc';
  ctx.beginPath();
  ctx.ellipse(8, 0, 5, 5, 0, -Math.PI / 2, Math.PI / 2);
  ctx.fill();

  // Translucent spinning main rotor
  ctx.save();
  ctx.rotate(e.phase);
  ctx.strokeStyle = 'rgba(240, 244, 248, 0.72)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-20, 0);
  ctx.lineTo(20, 0);
  ctx.moveTo(0, -20);
  ctx.lineTo(0, 20);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 19, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Hub
  ctx.fillStyle = '#212529';
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawJet(ctx: CanvasRenderingContext2D, e: Entity, sy: number, time: number): void {
  const fromLeft = e.vx >= 0;

  if (e.warnTimer && e.warnTimer > 0) {
    // Brief edge warning marker before jet darts across
    const edgeX = fromLeft ? 20 : GAME_WIDTH - 20;
    const blink = Math.floor(time * 16) % 2 === 0;
    if (blink) {
      ctx.save();
      ctx.translate(edgeX, sy);
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath();
      ctx.moveTo(fromLeft ? -10 : 10, -9);
      ctx.lineTo(fromLeft ? 12 : -12, 0);
      ctx.lineTo(fromLeft ? -10 : 10, 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff5f5';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', fromLeft ? -3 : 3, 0.5);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.translate(e.x, sy);
  ctx.scale(fromLeft ? 1 : -1, 1);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.moveTo(22, 10);
  ctx.lineTo(-10, 2);
  ctx.lineTo(-10, 18);
  ctx.closePath();
  ctx.fill();

  // Afterburner flame
  ctx.fillStyle = '#ffa94d';
  ctx.beginPath();
  ctx.moveTo(-14, -3);
  ctx.lineTo(-26 - Math.sin(time * 40) * 4, 0);
  ctx.lineTo(-14, 3);
  ctx.closePath();
  ctx.fill();

  // Delta body
  ctx.fillStyle = '#dee2e6';
  ctx.beginPath();
  ctx.moveTo(19, 0);
  ctx.lineTo(-13, -12);
  ctx.lineTo(-9, 0);
  ctx.lineTo(-13, 12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#c92a2a';
  ctx.fillRect(-5, -3, 12, 6);

  ctx.restore();
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  nightAlpha: number,
): void {
  const p = state.player;
  if (!p.alive) return;

  const sy = worldToScreenY(p.y, state.cameraY);
  const bankScaleX = 1 - Math.abs(p.bankAngle) * 0.16;
  const speedRatio = (p.speed - p.minSpeed) / Math.max(1, p.maxSpeed - p.minSpeed);

  // Night conical headlight beam ahead of plane
  if (nightAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = nightAlpha;
    ctx.translate(p.x, sy - 10);
    const beam = ctx.createLinearGradient(0, 0, 0, -240);
    beam.addColorStop(0, 'rgba(255, 248, 200, 0.34)');
    beam.addColorStop(0.65, 'rgba(255, 240, 175, 0.11)');
    beam.addColorStop(1, 'rgba(255, 240, 175, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(-78, -240);
    ctx.lineTo(78, -240);
    ctx.lineTo(7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Wake trail behind floats scales with speed
  const wakeLen = 22 + speedRatio * 34;
  ctx.strokeStyle = `rgba(255,255,255,${0.26 + speedRatio * 0.24})`;
  ctx.lineWidth = 1.8 + speedRatio * 0.8;
  ctx.beginPath();
  ctx.moveTo(p.x - 9, sy + 14);
  ctx.lineTo(p.x - 12 - speedRatio * 3, sy + 14 + wakeLen);
  ctx.moveTo(p.x + 9, sy + 14);
  ctx.lineTo(p.x + 12 + speedRatio * 3, sy + 14 + wakeLen);
  ctx.stroke();

  // Projected shadow on water
  ctx.save();
  ctx.translate(p.x + 9, sy + 13);
  ctx.scale(bankScaleX, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(PLANE_WIDTH * 0.52, 4);
  ctx.lineTo(4, 5);
  ctx.lineTo(5, 14);
  ctx.lineTo(-5, 14);
  ctx.lineTo(-4, 5);
  ctx.lineTo(-PLANE_WIDTH * 0.52, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Hydroplane body (white & orange twin-float)
  ctx.save();
  ctx.translate(p.x, sy);
  ctx.scale(bankScaleX, 1);

  // Glowing cyan/gold aircraft aura during OVERDRIVE
  if (state.overdriveTimer > 0) {
    const pulse = 0.78 + Math.sin(state.time * 18) * 0.22;
    const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, 30 * pulse);
    aura.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
    aura.addColorStop(0.55, 'rgba(255, 224, 102, 0.28)');
    aura.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 30 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  // Twin floats
  ctx.fillStyle = '#e9ecef';
  ctx.fillRect(-11, -5, 4.5, 18);
  ctx.fillRect(6.5, -5, 4.5, 18);
  ctx.fillStyle = '#f76707';
  ctx.fillRect(-11, -5, 4.5, 4);
  ctx.fillRect(6.5, -5, 4.5, 4);

  // Main wing
  ctx.fillStyle = '#f8f9fa';
  ctx.beginPath();
  ctx.moveTo(-PLANE_WIDTH * 0.55, 0);
  ctx.lineTo(PLANE_WIDTH * 0.55, 0);
  ctx.lineTo(PLANE_WIDTH * 0.48, 6);
  ctx.lineTo(-PLANE_WIDTH * 0.48, 6);
  ctx.closePath();
  ctx.fill();

  // Orange wingtip stripes
  ctx.fillStyle = '#f76707';
  ctx.fillRect(-PLANE_WIDTH * 0.55, 0, 5, 6);
  ctx.fillRect(PLANE_WIDTH * 0.55 - 5, 0, 5, 6);

  // Tailplane
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(-7, 10, 14, 4);

  // Fuselage
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -PLANE_HEIGHT * 0.5);
  ctx.lineTo(4.5, -4);
  ctx.lineTo(3.5, 15);
  ctx.lineTo(-3.5, 15);
  ctx.lineTo(-4.5, -4);
  ctx.closePath();
  ctx.fill();

  // Orange nose stripe
  ctx.fillStyle = '#f76707';
  ctx.fillRect(-2.5, -13, 5, 5);

  // Canopy
  ctx.fillStyle = '#1c7ed6';
  ctx.beginPath();
  ctx.ellipse(0, -3, 2.6, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Spinning nose propeller
  const propW = 7 + Math.sin(state.time * 70) * 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-propW, -PLANE_HEIGHT * 0.5 - 1);
  ctx.lineTo(propW, -PLANE_HEIGHT * 0.5 - 1);
  ctx.stroke();

  // Golden wingtip spark highlight during graze
  if (p.grazeSparkTimer > 0 && p.grazeSparkSide !== 0) {
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(p.grazeSparkSide * (PLANE_WIDTH * 0.56), 2, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Diegetic low-fuel warning pulsing right below the hydroplane
  if (state.phase === 'playing' && p.fuel <= 25 && Math.floor(state.time * (p.fuel <= 12 ? 12 : 6)) % 2 === 0) {
    ctx.save();
    ctx.translate(p.x, sy + 30);
    ctx.fillStyle = p.fuel <= 12 ? '#ff4d4d' : '#ffd43b';
    ctx.font = '900 9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FUEL!', 0, 0);
    ctx.restore();
  }
}

function drawTouchIndicator(ctx: CanvasRenderingContext2D, state: GameState): void {
  if (!state.touchOrigin || !state.touchCurrent || state.phase !== 'playing') return;
  const o = state.touchOrigin;
  const c = state.touchCurrent;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.5;

  // Origin ring & vertical throttle axis
  ctx.beginPath();
  ctx.arc(o.x, o.y, 16, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(o.x, o.y - 26);
  ctx.lineTo(o.x, o.y + 26);
  ctx.stroke();

  // Drag line to current finger position
  ctx.strokeStyle = 'rgba(99, 230, 190, 0.45)';
  ctx.beginPath();
  ctx.moveTo(o.x, o.y);
  ctx.lineTo(c.x, c.y);
  ctx.stroke();

  ctx.fillStyle = 'rgba(99, 230, 190, 0.65)';
  ctx.beginPath();
  ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStormRain(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.strokeStyle = 'rgba(210, 232, 250, 0.32)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  const count = 42;
  for (let i = 0; i < count; i++) {
    const x = ((i * 53 + time * 190) % (GAME_WIDTH + 60)) - 30;
    const y = ((i * 89 + time * 640) % (GAME_HEIGHT + 60)) - 30;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 10, y + 26);
  }
  ctx.stroke();
}

function drawClouds(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  nightAlpha: number,
  stormAlpha: number,
): void {
  const visibility = Math.max(0, 1 - nightAlpha * 0.95);
  if (visibility <= 0.05) return;

  ctx.save();
  const baseAlpha = stormAlpha > 0.5 ? 0.14 : 0.18;
  ctx.fillStyle = stormAlpha > 0.5 ? '#c2d1de' : '#ffffff';
  ctx.globalAlpha = baseAlpha * visibility;
  for (const c of state.clouds) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x - c.rx * 0.45, c.y + 4, c.rx * 0.55, c.ry * 0.72, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + c.rx * 0.42, c.y + 6, c.rx * 0.5, c.ry * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDailyGhost(ctx: CanvasRenderingContext2D, state: GameState): void {
  if (state.mode !== 'daily' || state.ghostRecord.length < 2) return;
  if (state.phase !== 'playing' && state.phase !== 'paused') return;

  const targetY = state.player.y;
  const pts = state.ghostRecord;
  // Find segment bracketing targetY
  let gx: number | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (targetY >= a.y && targetY <= b.y) {
      const span = Math.max(1, b.y - a.y);
      const t = (targetY - a.y) / span;
      gx = a.x + (b.x - a.x) * t;
      break;
    }
  }
  if (gx === null) return;

  const sy = worldToScreenY(targetY, state.cameraY);
  ctx.save();
  ctx.translate(gx, sy);
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = '#63e6be';
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(13, 2);
  ctx.lineTo(4, 3);
  ctx.lineTo(4, 13);
  ctx.lineTo(-4, 13);
  ctx.lineTo(-4, 3);
  ctx.lineTo(-13, 2);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.72;
  ctx.font = '800 8px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('GHOST', 0, -20);
  ctx.restore();
}

function drawMinimalHud(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  biome: BiomePalette,
): void {
  if (state.phase !== 'playing' && state.phase !== 'paused') return;

  // Top translucent bar
  ctx.fillStyle = 'rgba(8, 16, 18, 0.48)';
  ctx.fillRect(0, 0, GAME_WIDTH, 44);

  // Score
  const scoreText = String(Math.floor(state.score)).padStart(6, '0');
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(scoreText, 12, 22);

  // Multiplier badge (golden when > 1), positioned dynamically after score text
  if (state.player.grazeMultiplier > 1) {
    const scoreWidth = ctx.measureText(scoreText).width;
    ctx.fillStyle = '#ffe066';
    ctx.font = '900 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`×${state.player.grazeMultiplier}`, 12 + scoreWidth + 10, 22);
  }

  // Sector & biome name (shifted left to leave room for Pause + Mute buttons)
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`S${state.sector} · ${biome.name.toUpperCase()}`, GAME_WIDTH - 80, 22);

  // Subtle upcoming bridge distance badge when bridge is approaching
  const bridgeAhead = state.entities.find(
    (e) => e.alive && e.kind === 'bridge' && e.y > state.player.y && e.y - state.player.y < 600,
  );
  if (bridgeAhead) {
    const meters = Math.max(1, Math.round((bridgeAhead.y - state.player.y) / 10));
    const isArmored = Boolean(bridgeAhead.armored);
    ctx.save();
    ctx.fillStyle = isArmored ? 'rgba(255, 107, 53, 0.25)' : 'rgba(255, 212, 59, 0.2)';
    ctx.fillRect(GAME_WIDTH / 2 - 50, 50, 100, 18);
    ctx.strokeStyle = isArmored ? 'rgba(255, 146, 43, 0.8)' : 'rgba(255, 212, 59, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(GAME_WIDTH / 2 - 50, 50, 100, 18);
    ctx.fillStyle = isArmored ? '#ffa94d' : '#ffd43b';
    ctx.font = '800 9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isArmored ? `BLINDADA ${meters}m` : `PONTE ${meters}m`, GAME_WIDTH / 2, 59);
    ctx.restore();
  }

  // Fuel gauge bar (bottom-center minimal)
  const barW = 148;
  const barH = 10;
  const barX = (GAME_WIDTH - barW) / 2;
  const barY = GAME_HEIGHT - 26;
  const pct = Math.max(0, Math.min(1, state.player.fuel / 100));

  // Compact OVERDRIVE charge bar directly above fuel gauge (safe from top HUD overlap)
  const odH = 5;
  const odY = barY - 13;
  const odActive = state.overdriveTimer > 0;
  const odPct = odActive
    ? Math.max(0, Math.min(1, state.overdriveTimer / 5))
    : Math.max(0, Math.min(1, state.overdriveCharge / 100));
  ctx.fillStyle = 'rgba(8, 16, 18, 0.62)';
  ctx.fillRect(barX - 4, odY - 2, barW + 8, odH + 4);
  if (odPct > 0) {
    ctx.fillStyle = odActive ? '#ffe066' : '#22d3ee';
    ctx.fillRect(barX, odY, barW * odPct, odH);
  }
  ctx.strokeStyle = odActive ? 'rgba(255, 224, 102, 0.9)' : 'rgba(34, 211, 238, 0.5)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(barX, odY, barW, odH);
  ctx.fillStyle = odActive ? '#ffe066' : '#99e9f2';
  ctx.font = '800 7px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(odActive ? 'OVERDRIVE!' : 'OVERDRIVE', GAME_WIDTH / 2, odY - 3);

  ctx.fillStyle = 'rgba(8, 16, 18, 0.65)';
  ctx.fillRect(barX - 4, barY - 4, barW + 8, barH + 8);

  ctx.fillStyle = pct > 0.3 ? '#38d9a9' : pct > 0.16 ? '#ffd43b' : '#ff4d4d';
  if (state.player.isRefueling) ctx.fillStyle = '#a9e34b';
  ctx.fillRect(barX, barY, barW * pct, barH);

  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 9px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('E', barX - 10, barY + 5);
  ctx.fillText('F', barX + barW + 10, barY + 5);
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  river: RiverGenerator,
): void {
  const { palette: biome, stormAlpha, nightAlpha } = getBlendedBiome(state);

  ctx.save();
  if (state.screenShake > 0) {
    const sx = (Math.random() - 0.5) * state.screenShake * 1.4;
    const sy = (Math.random() - 0.5) * state.screenShake * 1.4;
    ctx.translate(sx, sy);
  }

  drawWaterCurrent(ctx, state, biome);
  drawBanksAndForest(ctx, state, river, biome);

  // Shockwave rings (fuel chain blasts)
  for (const sw of state.shockwaves) {
    const sy = worldToScreenY(sw.y, state.cameraY);
    const alpha = Math.max(0, sw.life / sw.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = sw.color;
    ctx.lineWidth = 4 * alpha + 1.5;
    ctx.beginPath();
    ctx.arc(sw.x, sy, sw.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Entities
  for (const e of state.entities) {
    if (!e.alive) continue;
    const sy = worldToScreenY(e.y, state.cameraY);
    if (sy < -60 || sy > GAME_HEIGHT + 60) continue;

    if (e.kind === 'fuel') drawFuelBarge(ctx, e, sy, nightAlpha > 0.35, state.time);
    else if (e.kind === 'bridge') drawBridge(ctx, e, sy, biome, state.time);
    else if (e.kind === 'log') drawLog(ctx, e, sy);
    else if (e.kind === 'boat') drawBoat(ctx, e, sy);
    else if (e.kind === 'heli') drawHeli(ctx, e, sy);
    else if (e.kind === 'jet') drawJet(ctx, e, sy, state.time);
  }

  // Enemy bullets (high-contrast bright core)
  for (const eb of state.enemyBullets) {
    const sy = worldToScreenY(eb.y, state.cameraY);
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.arc(eb.x, sy, eb.radius + 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0f3';
    ctx.beginPath();
    ctx.arc(eb.x, sy, eb.radius * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player bullets
  ctx.fillStyle = state.overdriveTimer > 0 ? '#22d3ee' : '#fff3bf';
  for (const b of state.bullets) {
    const sy = worldToScreenY(b.y, state.cameraY);
    ctx.fillRect(b.x - 1.8, sy - 7, 3.6, 13);
  }

  // Daily ghost silhouette (behind player)
  drawDailyGhost(ctx, state);

  // Player plane
  drawPlayer(ctx, state, nightAlpha);

  // Parallax clouds floating above the river
  drawClouds(ctx, state, nightAlpha, stormAlpha);

  // Particles
  for (const pt of state.particles) {
    const sy = worldToScreenY(pt.y, state.cameraY);
    const alpha = Math.max(0, pt.life / pt.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, sy, pt.size * alpha + 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floating score / rasante callouts
  for (const ft of state.floatingTexts) {
    const sy = worldToScreenY(ft.y, state.cameraY);
    ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
    ctx.fillStyle = ft.color;
    ctx.font = '900 12px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ft.text, ft.x, sy);
  }
  ctx.globalAlpha = 1;

  // Storm rain overlay (blends smoothly)
  if (stormAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = stormAlpha;
    drawStormRain(ctx, state.time);
    ctx.restore();
  }

  // Subtle night ambient tint (blends smoothly)
  if (nightAlpha > 0.02) {
    ctx.fillStyle = `rgba(4, 12, 28, ${0.24 * nightAlpha})`;
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  }

  // Storm lightning flash
  if (state.lightningFlash > 0) {
    ctx.fillStyle = `rgba(235, 246, 255, ${state.lightningFlash * 0.55})`;
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  }

  // Bridge clear flash
  if (state.bridgeFlash > 0) {
    ctx.fillStyle = `rgba(255, 245, 200, ${state.bridgeFlash * 0.45})`;
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  }

  drawTouchIndicator(ctx, state);
  drawMinimalHud(ctx, state, biome);
  ctx.restore();
}

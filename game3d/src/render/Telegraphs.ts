// Every attack shows on the ground first. This file draws those warnings from simulation state,
// the same shapes and alphas the 2D game drew with Phaser graphics (Enemy.ts / Boss.ts `tele`),
// as flat ember decals plus a faint vertical glow so they read at a shallow angle (first-person).
// It also draws the blob shadows: dark under the heroes, ember glow under cursed things.

import { COLOR, m, TUNE } from "../config";
import { Boss } from "../sim/Boss";
import { Enemy } from "../sim/Enemy";
import type { Arena } from "../world/Arena";
import { ARROW_SHAFT, type Decals, type Walls } from "./Decals";

const EMBER = COLOR.ember;
const B = TUNE.boss;
const _angles: number[] = [];

/** Lines are drawn wider than the 2D pixel widths so they survive perspective. */
const LINE = 3;

/** Shadow shrink with height, as the 2D sprites did: 1 / (1 + lift / 140 px). */
const shrink = (y: number) => 1 / (1 + y / m(140));

export function drawShadows(arena: Arena, decals: Decals, alpha: number) {
  const p = arena.player;
  const c = arena.cub;
  let k = shrink(p.renderY(alpha));
  decals.blob(p.renderX(alpha), p.renderZ(alpha), p.r * 1.35 * k, COLOR.night, 0.42 * k);
  k = shrink(c.renderY(alpha));
  decals.blob(c.renderX(alpha), c.renderZ(alpha), c.r * 1.35 * k, COLOR.night, 0.42 * k);

  for (const e of arena.enemies) {
    const x = e.renderX(alpha);
    const z = e.renderZ(alpha);
    if (e instanceof Boss) {
      if (e.bs === "leap" && (e.leap === "air" || e.leap === "fall")) {
        // The hunting shadow.
        decals.blob(x, z, Boss.LEAP_RADIUS * 0.72, COLOR.night, 0.5, 0.55);
        continue;
      }
      const grow = e.bs === "intro" ? Math.min(1, e.t / 0.8) : 1;
      decals.blob(x, z, e.r * 2.1 * grow, EMBER, 0.55 * grow, 0.25);
      continue;
    }
    // Cursed things glow ember from underneath, so they read against the snow.
    const s = e.state === "spawn" ? e.sy : e.state === "dying" ? e.sx : 1;
    decals.blob(x, z, e.r * 1.7 * s * shrink(e.renderY(alpha)), EMBER, 0.5 * s, 0.25);
  }
}

export function drawTelegraphs(arena: Arena, decals: Decals, walls: Walls, time: number, alpha: number) {
  const pulse = 0.86 + 0.14 * Math.sin(time * 17);

  for (const e of arena.enemies) {
    if (e instanceof Boss) {
      drawBoss(e, decals, walls, pulse, alpha);
      continue;
    }
    if (e.state !== "windup") continue;
    const x = e.renderX(alpha);
    const z = e.renderZ(alpha);
    if (e.kind === "imp") {
      // Lunge line (3D addition asked for by the spec): where the imp is about to dart.
      const I = TUNE.enemy.imp;
      const k = Math.min(1, e.t / I.windup);
      const a = Math.atan2(e.lockDir.z, e.lockDir.x);
      // The lunge hits anything within r + 8 px of its path: the shaft is that corridor.
      const reach = e.r + m(8);
      const len = I.lungeSpeed * I.lungeTime + reach;
      decals.arrow(x, z, a, len, (2 * reach) / ARROW_SHAFT, EMBER, (0.16 + 0.26 * k) * pulse, 0.5 + 0.4 * k);
      walls.line(x, z, a, len * 0.8, 0.55, EMBER, 0.12 + 0.3 * k);
    } else if (e.kind === "archer") {
      const A = TUNE.enemy.archer;
      const k = Math.min(1, e.t / A.windup);
      const d = e.aimDir();
      const a = Math.atan2(d.z, d.x);
      const len = m(900);
      decals.strip(x, z, a, len, m(2 + k * 6) * LINE + 0.1, EMBER, (0.2 + 0.4 * k) * pulse, 0.25 + 0.6 * k, 0.12);
      walls.line(x, z, a, len, 0.75, EMBER, 0.1 + 0.32 * k);
    } else if (e.kind === "brute") {
      const R = Enemy.SLAM_RADIUS;
      const k = Math.min(1, e.t / TUNE.enemy.brute.windup);
      decals.disc(x, z, R, EMBER, k, (0.12 + 0.18 * k) * pulse, 0.8, m(4) * LINE);
      walls.circle(x, z, R, 0.7, EMBER, 0.16 + 0.3 * k);
    }
  }
}

function drawBoss(b: Boss, decals: Decals, walls: Walls, pulse: number, alpha: number) {
  // Pending ice spikes: a circle fills, then the spike erupts.
  const S = B.spikes;
  for (const s of b.spikes) {
    if (s.t >= 0 || s.t <= -S.warn) continue;
    const k = 1 + s.t / S.warn;
    decals.disc(s.x, s.z, S.radius, EMBER, 0.4 + 0.6 * k, (0.15 + 0.35 * k) * pulse, 0.8, m(3) * LINE);
    walls.circle(s.x, s.z, S.radius, 0.5, EMBER, 0.14 + 0.3 * k);
  }

  const x = b.renderX(alpha);
  const z = b.renderZ(alpha);
  switch (b.bs) {
    case "swipe": {
      const wind = b.swipeWind;
      if (b.t >= wind) break;
      const k = b.t / wind;
      const a = Math.atan2(b.aim.z, b.aim.x);
      const R = B.swipe.reach;
      decals.sector(x, z, R, a, B.swipe.arc, EMBER, 0.3 + 0.7 * k, (0.1 + 0.25 * k) * pulse, 0.85, m(4) * LINE);
      walls.circle(x, z, R, 1.1, EMBER, 0.2 + 0.32 * k, a, B.swipe.arc);
      break;
    }
    case "fan": {
      if (b.t >= B.fan.windup) break;
      const k = b.t / B.fan.windup;
      for (const a of b.fanAngles(_angles)) {
        decals.strip(x, z, a, Boss.FAN_LENGTH, m(2 + k * 4) * LINE + 0.1, EMBER, (0.16 + 0.34 * k) * pulse, 0.2 + 0.5 * k, 0.2);
        walls.line(x, z, a, Boss.FAN_LENGTH, 0.6, EMBER, 0.08 + 0.24 * k);
      }
      break;
    }
    case "leap": {
      if (b.leap !== "air" && b.leap !== "fall") break;
      const track = b.leapTrack;
      const locked = b.leap === "fall" || b.t >= track;
      const k = b.leap === "fall" ? 1 : Math.min(1, b.t / track);
      const R = Boss.LEAP_RADIUS;
      decals.disc(x, z, R, EMBER, k, locked ? 0.35 : (0.12 + 0.12 * k) * pulse, locked ? 1 : 0.7, m(locked ? 6 : 4) * LINE);
      walls.circle(x, z, R, locked ? 1.7 : 0.9, EMBER, locked ? 0.55 : 0.2 + 0.1 * k);
      break;
    }
    case "ring": {
      if (b.t >= B.ring.windup) break;
      const k = b.t / B.ring.windup;
      const R = Boss.RING_WARN * k;
      decals.ring(x, z, R, m(4) * LINE, EMBER, (0.3 + 0.5 * k) * pulse);
      if (R > 0.2) walls.circle(x, z, R, 0.55, EMBER, 0.14 + 0.26 * k);
      break;
    }
    default:
      break;
  }
}

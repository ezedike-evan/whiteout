// Every attack shows on the ground first. This file draws those warnings from simulation state,
// the same shapes and alphas the 2D game drew with Phaser graphics (Enemy.ts / Boss.ts `tele`),
// as flat ember decals plus a faint vertical glow so they read at a shallow angle (first-person).
// It also draws the blob shadows: dark under the heroes, ember glow under cursed things.

import { COLOR, m, TUNE } from "../config";
import { Boss } from "../sim/Boss";
import { Enemy } from "../sim/Enemy";
import { Arena, ICEFALL } from "../world/Arena";
import { VOLLEY } from "../sim/Bowmen";
import { ARROW_SHAFT, type Decals, type Walls } from "./Decals";

const EMBER = COLOR.ember;
const B = TUNE.boss;
const _angles: number[] = [];

/** Lines are drawn wider than the 2D pixel widths so they survive perspective. */
const LINE = 3;

/** Shadow shrink with height, as the 2D sprites did: 1 / (1 + lift / 140 px). */
const shrink = (y: number) => 1 / (1 + y / m(140));

/** Where the archers' arrows will land (meter full), and where they are landing (volley called). */
export function drawVolleyRing(arena: Arena, decals: Decals, time: number, alpha: number) {
  // A gold streak behind every arrow in the air.
  for (const a of arena.bowmen.arrows) {
    if (a.state !== "fly") continue;
    const x = a.px + (a.x - a.px) * alpha;
    const y = a.py + (a.y - a.py) * alpha;
    const z = a.pz + (a.z - a.pz) * alpha;
    for (let i = 1; i <= 4; i++) {
      const k = i * 0.035;
      decals.orb(x - a.vx * k, y - a.vy * k, z - a.vz * k, 0.2 - i * 0.03, COLOR.gold, 0.6 - i * 0.12);
    }
  }
  const falling = arena.bowmen.area;
  if (!falling && (!arena.volleyReady || arena.player.dead || (arena.state !== "fight" && arena.state !== "between"))) return;
  const at = falling ?? arena.volleyAim();
  const pulse = 0.5 + 0.5 * Math.sin(time * 6);
  decals.disc(at.x, at.z, VOLLEY.radius, COLOR.gold, 1, falling ? 0.16 : 0.05 + 0.04 * pulse, 0);
  decals.ring(at.x, at.z, VOLLEY.radius, 0.14, COLOR.gold, falling ? 0.95 : 0.45 + 0.3 * pulse, 0.05);
}

export function drawShadows(arena: Arena, decals: Decals, alpha: number) {
  const c = arena.cub;
  let k = 1;
  for (const p of arena.players) {
    k = shrink(p.renderY(alpha));
    const x = p.renderX(alpha);
    const z = p.renderZ(alpha);
    decals.blob(x, z, p.r * 1.35 * k, COLOR.night, 0.42 * k);
    if (!arena.coop) continue;
    // 2 players: a ring in each player's color under their feet, so you always know which one is you.
    const color = p.index === 1 ? COLOR.lofiPink : COLOR.lofiBlue;
    if (!p.dead) decals.ring(x, z, p.r * 1.6, 0.07, color, 0.75 * k);
    else {
      // Fallen: the revive circle, filling as the partner stands in it.
      decals.ring(x, z, Arena.REVIVE_RANGE, 0.06, color, 0.45);
      if (p.reviveK > 0) decals.disc(x, z, Arena.REVIVE_RANGE, COLOR.gold, p.reviveK, 0.25, 0);
    }
  }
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
  // Falling icicles: a shadow that darkens and a ring that closes in as it comes down.
  for (const ic of arena.icicles) {
    const k = Math.min(1, ic.t / ic.dur);
    const R = ICEFALL.radius;
    decals.blob(ic.x, ic.z, R * (0.5 + 0.6 * k), COLOR.night, 0.25 + 0.4 * k, 0.5);
    decals.ring(ic.x, ic.z, R * (1.8 - 0.8 * k), 0.07, COLOR.ice, 0.35 + 0.5 * k);
    if (k > 0.7) decals.disc(ic.x, ic.z, R, COLOR.ice, 1, 0.12 * pulse, 0.7, m(4) * LINE);
  }

  // The Cub's healing circle: a faint mint pool with a low glow at its edge, fading out at the end.
  for (const h of arena.heals) {
    const left = TUNE.heal.time - h.t;
    const fade = Math.min(1, h.t / 0.25, left / 0.8);
    const glow = 0.85 + 0.15 * Math.sin(time * 5);
    decals.disc(h.x, h.z, h.r, COLOR.heal, 1, 0.07 * fade * glow, 0.42 * fade, m(4) * LINE);
    decals.ring(h.x, h.z, h.r * (0.25 + 0.7 * ((time * 0.5) % 1)), 0.07, COLOR.heal, 0.22 * fade);
    walls.circle(h.x, h.z, h.r, 0.5, COLOR.heal, 0.15 * fade);
  }

  for (const e of arena.enemies) {
    if (e instanceof Boss) {
      drawBoss(e, decals, walls, pulse, alpha);
      continue;
    }
    if (e.kind === "bomber" && e.state !== "spawn" && e.state !== "dying") {
      // Once a Cinder's fuse is lit, a ring fills out to the reach of the blast.
      const lit = e.state === "windup";
      const beat = 0.5 + 0.5 * Math.sin(e.t * 34);
      const x = e.renderX(alpha);
      const z = e.renderZ(alpha);
      if (lit) {
        const R = Enemy.BLAST_RADIUS;
        const k = Math.min(1, e.t / (e.primed ? TUNE.enemy.bomber.shortFuse : TUNE.enemy.bomber.fuse));
        decals.disc(x, z, R, EMBER, k, 0.14 + 0.18 * beat, 0.85, m(4) * LINE);
        walls.circle(x, z, R, 0.6, EMBER, 0.14 + 0.3 * k);
      }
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

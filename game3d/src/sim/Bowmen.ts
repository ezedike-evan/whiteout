// The soldiers of the convoy, as archers on the ledges above a cave fight. Pure simulation: no
// three.js, no clock, no Math.random, so the same fight plays out the same way every time.
//
// In a fight the archers hold their fire (`held`) until Lofi calls a volley: then every archer looses at a ring on the
// ground, the targeter picking who inside it gets shot and the rest of the arrows raining around them. With `held` off
// (the tests of the plain rules) each archer waits out a cooldown, draws and looses on its own. The arrow flies on an arc, aimed ahead of a moving target, and hurts the first
// enemy it reaches near the ground; if it misses it sticks in the snow for a moment. The targeter is
// a plain function so Jarvis (M8) can take the seat: the default here is "closest to Lofi".

import type { Vec } from "../core/math";
import { ARCHER_SLOTS, LEDGE, type ArcherSlot } from "../world/layout";

/**
 * A called volley: the ring it falls on, how many arrows each archer looses, what each is worth of a single arrow, and
 * the share (one in `split` of all the arrows) that any one enemy in the ring can draw. So a bigger army puts more
 * arrows into each enemy, and the rest rain around them.
 */
export const VOLLEY = { radius: 5.5, waves: 2, draw: 0.3, gap: 0.25, speed: 36, damageMul: 0.75, split: 8 } as const;

export const BOWMEN = {
  /** Seconds between one archer's shots. */
  cooldown: 10,
  /** Seconds an archer draws before it looses (the target is re-checked at the release). */
  draw: 0.65,
  /** Seconds the bow stays swung after a shot. */
  recover: 0.4,
  /** Arrow speed along its path (m/s) and gravity (m/s²). */
  speed: 24,
  gravity: 9.8,
  /** Damage of one arrow at one soldier per archer; knockback in the same units as Lofi's hits. */
  damage: 14,
  kb: 2.3,
  /** An arrow can hit anything whose body is below this height (m), within the body radius plus `pad`. */
  hitHeight: 1.6,
  pad: 0.3,
  /** Height of the chest an archer aims at (m). */
  chest: 0.7,
  /** Seconds a missed arrow stays stuck in the ground. */
  linger: 1.6,
  /** Farthest target an archer will take (m). */
  range: 60,
  /** Most arrows in the air or stuck at once. */
  maxArrows: 96,
} as const;

/** What an arrow can hurt. The arena's enemies fit this. */
export interface BowTarget {
  x: number;
  z: number;
  vx: number;
  vz: number;
  r: number;
  hp: number;
  targetable: boolean;
}

export interface BowWorld<T extends BowTarget> {
  targets(): readonly T[];
  /** Where Lofi is (the default targeter protects Lofi), or null. */
  focus(): Vec | null;
  /** An arrow reached `t`. `dir` is the arrow's flat direction. */
  hit(t: T, dmg: number, dir: Vec, kb: number): void;
}

export type BowState = "ready" | "draw" | "recover";

export interface Bowman<T extends BowTarget = BowTarget> {
  readonly id: number;
  readonly slot: ArcherSlot;
  state: BowState;
  /** Seconds until the next shot may begin (counts down in every state, so shots come exactly one cooldown apart). */
  cd: number;
  /** Seconds in the current state. */
  t: number;
  target: T | null;
  /** Why it picked that target, and the score the chooser gave it. */
  reason: string;
  score: number;
  /** The last enemy it loosed at, and why (kept after the shot so the debug overlay can show it). */
  last: T | null;
  lastReason: string;
  /** Ground direction it faces: toward the target while drawing, else out over the arena. */
  heading: number;
  shots: number;
  /** Arrows still to loose in the volley that was called. */
  left: number;
}

export interface Arrow {
  id: number;
  from: number;
  x: number;
  y: number;
  z: number;
  /** Position at the previous step, for render interpolation. */
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  dmg: number;
  /** Who it was loosed at (damage on its way to them counts toward not overkilling). */
  target: BowTarget | null;
  state: "fly" | "stuck";
  /** Seconds since it left the bow (fly) or since it stuck. */
  t: number;
}

/** Who an archer shoots at, and why (the reason and score are for the debug overlay). */
export interface Choice<T extends BowTarget> {
  target: T;
  reason: string;
  score: number;
}

/** Picks who `b` shoots at. Return null for no shot. `bm` lets it ask what damage is already on its way (see Bowmen.pending). */
export type Targeter<T extends BowTarget> = (b: Bowman<T>, targets: readonly T[], focus: Vec | null, bm: Bowmen<T>) => Choice<T> | null;

/** The plain chooser: of those in range, the one closest to Lofi; ties go to the earlier in the list. */
export function closestToFocus<T extends BowTarget>(b: Bowman<T>, targets: readonly T[], focus: Vec | null): Choice<T> | null {
  const fx = focus?.x ?? b.slot.x;
  const fz = focus?.z ?? b.slot.z;
  let best: T | null = null;
  let bd = Infinity;
  for (const t of targets) {
    if (!t.targetable || t.hp <= 0) continue;
    if (Math.hypot(t.x - b.slot.x, t.z - b.slot.z) > BOWMEN.range) continue;
    const d = Math.hypot(t.x - fx, t.z - fz);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best ? { target: best, reason: "closest", score: -bd } : null;
}

/**
 * Launch velocity for an arrow from (sx, sy, sz) that meets a target walking at (vx, vz) from (tx, tz),
 * chest high. Flight time comes from the arrow's speed; the target is led by that time (a few passes settle it).
 */
export function aim(sx: number, sy: number, sz: number, t: BowTarget, speed: number = BOWMEN.speed): { vx: number; vy: number; vz: number; time: number } {
  let time = Math.hypot(t.x - sx, t.z - sz) / speed;
  for (let i = 0; i < 4; i++) {
    const px = t.x + t.vx * time;
    const pz = t.z + t.vz * time;
    time = Math.max(0.12, Math.hypot(px - sx, BOWMEN.chest - sy, pz - sz) / speed);
  }
  const px = t.x + t.vx * time;
  const pz = t.z + t.vz * time;
  return {
    vx: (px - sx) / time,
    vz: (pz - sz) / time,
    vy: (BOWMEN.chest - sy + 0.5 * BOWMEN.gravity * time * time) / time,
    time,
  };
}

/** Distance from point (px, pz) to the segment (ax, az)-(bx, bz), on the ground. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const k = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * k), pz - (az + dz * k));
}

export class Bowmen<T extends BowTarget = BowTarget> {
  readonly men: Bowman<T>[] = [];
  arrows: Arrow[] = [];
  /** Seconds between one archer's shots. Tunable (`?cooldown=`). */
  cooldown: number = BOWMEN.cooldown;
  /** Damage of one arrow. With more soldiers than places, each archer stands for a squad and hits harder. */
  damage: number = BOWMEN.damage;
  /** Soldiers this group stands for. */
  soldiers = 0;
  /** Arrows loosed so far, and arrows that hurt something. */
  shots = 0;
  hits = 0;
  /** Seconds the group has been running (the sim's own clock). */
  clock = 0;
  choose: Targeter<T> = closestToFocus;
  /** Hold fire until a volley is called. */
  held = false;
  /** Where the volley being loosed falls, or null between volleys. */
  area: Vec | null = null;
  /** Arrows of the volley in progress already sent at each enemy. */
  private sent = new Map<T, number>();
  private nextArrow = 1;

  constructor(readonly world: BowWorld<T>) {}

  /** Most archers that fit on the ledges. */
  static get places() {
    return ARCHER_SLOTS.length;
  }

  /**
   * Put `soldiers` soldiers on the ledges. Up to `places` stand on their own; beyond that every archer
   * stands for a squad and its arrows hit that much harder. `damageMul` is the archers' level.
   */
  set(soldiers: number, cooldown: number = this.cooldown, damageMul = 1) {
    this.men.length = 0;
    this.arrows = [];
    this.shots = this.hits = 0;
    this.clock = 0;
    this.nextArrow = 1;
    this.area = null;
    this.cooldown = cooldown;
    this.soldiers = Math.max(0, Math.floor(soldiers));
    const n = Math.min(this.soldiers, ARCHER_SLOTS.length);
    const per = n > 0 ? this.soldiers / n : 1;
    this.damage = BOWMEN.damage * per * damageMul;
    for (let i = 0; i < n; i++) {
      const slot = ARCHER_SLOTS[i];
      // Spread the first shots over one cooldown, so the volleys never come all at once.
      this.men.push({ id: i, slot, state: "ready", cd: (i / n) * cooldown, t: 0, target: null, reason: "", score: 0, last: null, lastReason: "", heading: slot.heading, shots: 0, left: 0 });
    }
  }

  get count() {
    return this.men.length;
  }

  /** Every archer draws and looses on the ring around `at`. */
  volley(at: Vec) {
    this.area = { x: at.x, z: at.z };
    this.sent.clear();
    this.men.forEach((b, i) => {
      b.state = "draw";
      // Not quite together, so it reads as a volley and not as one thick arrow.
      b.t = -(i % 8) * 0.035;
      b.target = null;
      b.reason = "volley";
      b.left = VOLLEY.waves;
    });
  }

  private stepVolley(dt: number, targets: readonly T[]) {
    const at = this.area;
    if (!at) return;
    const inside = targets.filter((t) => t.targetable && t.hp > 0 && Math.hypot(t.x - at.x, t.z - at.z) <= VOLLEY.radius + t.r);
    const share = Math.max(2, Math.ceil((this.men.length * VOLLEY.waves) / VOLLEY.split));
    let busy = false;
    for (const b of this.men) {
      b.t += dt;
      if (b.state === "recover") {
        if (b.t < VOLLEY.gap) {
          busy = true;
          continue;
        }
        b.state = b.left > 0 ? "draw" : "ready";
        b.t = 0;
        b.target = null;
        if (b.state === "ready") b.heading = b.slot.heading;
      }
      if (b.state !== "draw") continue;
      busy = true;
      b.heading = Math.atan2(at.z - b.slot.z, at.x - b.slot.x);
      // While drawing they sight on the middle of the ring (the bow tilts to it, with an arrow on the string).
      b.target = { x: at.x, z: at.z, vx: 0, vz: 0, r: 0, hp: 1, targetable: true } as T;
      if (b.t < (b.left === VOLLEY.waves ? VOLLEY.draw : VOLLEY.gap)) continue;
      const open = inside.filter((t) => (this.sent.get(t) ?? 0) < share);
      const c = open.length ? this.choose(b, open, at, this) : null;
      if (c) {
        b.score = c.score;
        b.reason = c.reason;
        this.loose(b, c.target, VOLLEY.damageMul);
        b.target = c.target;
        this.sent.set(c.target, (this.sent.get(c.target) ?? 0) + 1);
      } else {
        // Nobody left to aim at: rain on the ring (an even spread that needs no dice).
        const n = b.id * VOLLEY.waves + b.left;
        const r = VOLLEY.radius * Math.sqrt(((n * 7) % 31) / 31);
        const a = n * 2.39996;
        // An arrow with nobody to shoot says so, rather than repeating the last shot's reason.
        b.reason = "volley";
        this.loose(b, { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r, vx: 0, vz: 0, r: 0, hp: 1, targetable: true } as T, VOLLEY.damageMul);
        b.last = null;
      }
      b.left--;
    }
    if (!busy) this.area = null;
  }

  /** One step of `dt` seconds. */
  step(dt: number) {
    this.clock += dt;
    const targets = this.world.targets();
    const focus = this.world.focus();
    if (this.held) {
      this.stepVolley(dt, targets);
      this.stepArrows(dt, targets);
      return;
    }
    for (const b of this.men) {
      b.t += dt;
      b.cd = Math.max(0, b.cd - dt);
      if (b.state === "ready") {
        if (b.cd > 0) continue;
        const c = this.choose(b, targets, focus, this);
        if (!c) continue;
        b.state = "draw";
        b.t = 0;
        b.target = c.target;
        b.reason = c.reason;
        b.score = c.score;
      }
      if (b.state === "draw") {
        const t = b.target;
        if (t && t.targetable && t.hp > 0) b.heading = Math.atan2(t.z - b.slot.z, t.x - b.slot.x);
        if (b.t >= BOWMEN.draw) {
          // Release: the target may have died while the bow was drawn.
          let aimAt = b.target && b.target.targetable && b.target.hp > 0 ? b.target : null;
          if (!aimAt) {
            const c = this.choose(b, targets, focus, this);
            if (c) {
              aimAt = c.target;
              b.reason = c.reason;
              b.score = c.score;
            }
          }
          if (aimAt) this.loose(b, aimAt);
          else {
            b.state = "ready";
            b.t = 0;
            b.target = null;
          }
        }
      } else if (b.state === "recover" && b.t >= BOWMEN.recover) {
        b.state = "ready";
        b.t = 0;
        b.target = null;
        b.heading = b.slot.heading;
      }
    }
    this.stepArrows(dt, targets);
  }

  /** Damage already on its way to `t`: arrows in the air at it, and archers drawing a bow at it. */
  pending(t: BowTarget): number {
    // A called volley has its own limit (the share per enemy), so its arrows do not call each other off.
    if (this.area) return 0;
    let d = 0;
    for (const a of this.arrows) if (a.state === "fly" && a.target === t) d += a.dmg;
    for (const m of this.men) if (m.state === "draw" && m.target === t) d += this.damage * (this.held ? VOLLEY.damageMul : 1);
    return d;
  }

  private loose(b: Bowman<T>, t: T, damageMul = 1) {
    const sx = b.slot.x;
    const sy = b.slot.y + LEDGE.eye;
    const sz = b.slot.z;
    // Volley arrows fly harder, so the ring is hit soon after the call.
    const a = aim(sx, sy, sz, t, this.held ? VOLLEY.speed : BOWMEN.speed);
    b.heading = Math.atan2(t.z + t.vz * a.time - sz, t.x + t.vx * a.time - sx);
    if (this.arrows.length >= BOWMEN.maxArrows) this.arrows.shift();
    this.arrows.push({ id: this.nextArrow++, from: b.id, x: sx, y: sy, z: sz, px: sx, py: sy, pz: sz, vx: a.vx, vy: a.vy, vz: a.vz, dmg: this.damage * damageMul, target: t, state: "fly", t: 0 });
    b.last = t;
    b.lastReason = b.reason;
    b.state = "recover";
    b.t = 0;
    // The next draw starts early enough that the next release is one full cooldown after this one.
    b.cd = Math.max(BOWMEN.recover, this.cooldown - BOWMEN.draw);
    b.shots++;
    this.shots++;
  }

  private stepArrows(dt: number, targets: readonly T[]) {
    const keep: Arrow[] = [];
    for (const a of this.arrows) {
      a.px = a.x;
      a.py = a.y;
      a.pz = a.z;
      a.t += dt;
      if (a.state === "stuck") {
        if (a.t < BOWMEN.linger) keep.push(a);
        continue;
      }
      a.vy -= BOWMEN.gravity * dt;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.z += a.vz * dt;
      let hit: T | null = null;
      if (a.y <= BOWMEN.hitHeight && a.vy < 0) {
        let bd = Infinity;
        for (const t of targets) {
          if (!t.targetable || t.hp <= 0) continue;
          const d = segDist(t.x, t.z, a.px, a.pz, a.x, a.z);
          if (d <= t.r + BOWMEN.pad && d < bd) {
            bd = d;
            hit = t;
          }
        }
      }
      if (hit) {
        const l = Math.hypot(a.vx, a.vz) || 1;
        this.hits++;
        this.world.hit(hit, a.dmg, { x: a.vx / l, z: a.vz / l }, BOWMEN.kb);
        continue;
      }
      if (a.y <= 0) {
        a.y = 0;
        a.state = "stuck";
        a.t = 0;
      }
      keep.push(a);
    }
    this.arrows = keep;
  }
}

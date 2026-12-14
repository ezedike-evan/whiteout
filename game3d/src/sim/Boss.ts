// Port of game/src/entities/Boss.ts. Every move, phase and timing is the 2D game's; distances are meters.
// Telegraphs are not drawn here: src/render/Telegraphs.ts reads bs / t / aim / leap / spikes.

import { ARENA, COLOR, CSS, ELLIPSE_TO_CIRCLE, HIT_FLASH, m, TUNE } from "../config";
import { angleDiff, clamp, dist, norm, type Vec, simRand, simRandom } from "../core/math";
import { sfx } from "../core/Sfx";
import { BOUNDS } from "../world/layout";
import type { Actor } from "./Actor";
import { Enemy } from "./Enemy";
import type { Player } from "./Player";
import type { BossState, BossView, LeapPhase } from "./views";
import type { HitSource, World } from "./World";

const B = TUNE.boss;

type Attack = "swipe" | "fan" | "leap" | "spikes" | "ring";

export interface Spike {
  x: number;
  z: number;
  /** Counts up; erupts at 0, so negative means still warning / waiting. */
  t: number;
  done: boolean;
}

export const BOSS_NAME = "RIMEJAW";
export const BOSS_TITLE = "Keeper of the Frozen Pass";

/** RIMEJAW is about 4.5 m tall in 3D (3.3 m in the 2D art): effect heights are scaled to match. */
const TALL = 4.5 / 3.3;
/** Turn rate (radians per second). 3D only. */
const TURN = 5;

/**
 * RIMEJAW: the Chapter 1 boss. Every attack is telegraphed on the ground and dodgeable.
 * Heavy hits, Yeti Toss slams and parried shards fill its break meter; when it breaks,
 * it falls over stunned and takes bonus damage. That is the reward loop.
 */
export class Boss extends Enemy implements BossView {
  bs: BossState = "intro";
  phase = 1;
  breakMeter = 0;
  private sinceHit = 99;
  private lastAttack: Attack | null = null;
  leap: LeapPhase = "crouch";
  aim: Vec = { x: 0, z: 1 };
  fired = 0;
  swipesLeft = 0;
  private pendingPhase = 0;
  /** Pending ice spikes (warning circles, then eruptions). Read by the telegraph renderer. */
  spikes: Spike[] = [];
  private starT = 0;
  private dyingFx = 0;

  /** Landing circle of the leap (a true circle in 3D; see ELLIPSE_TO_CIRCLE). */
  static readonly LEAP_RADIUS = B.leap.radius * ELLIPSE_TO_CIRCLE;
  /** How far the fan's warning lines reach (2D: 700 px). */
  static readonly FAN_LENGTH = m(700);
  /** The shard ring's warning ring grows to this radius (2D: a 600 x 360 px ellipse). */
  static readonly RING_WARN = m(300);

  constructor(world: World, x: number, z: number) {
    super(world, "boss", x, z);
    this.poise = true;
    this.state = "chase";
    // It rises facing the pass (south), toward Lofi.
    this.heading = this.pHeading = Math.PI / 2;
  }

  get targetable() {
    if (this.dead || this.bs === "intro" || this.bs === "dying" || this.bs === "roar") return false;
    return !(this.bs === "leap" && (this.leap === "air" || this.leap === "fall"));
  }

  /** HUD shows the bar once the roar starts. */
  get revealed() {
    return this.bs !== "intro" || this.t > 1.2;
  }

  get broken() {
    return this.bs === "broken";
  }

  get hpFrac() {
    return this.hp / this.maxHp;
  }

  get swipeWind() {
    return B.swipe.windup * (this.phase === 3 ? 0.8 : 1);
  }

  /** How long the leap's shadow hunts before it locks. */
  get leapTrack() {
    return B.leap.track * (this.phase === 3 ? 0.75 : 1);
  }

  // ------------------------------------------------------------ damage

  onHit(dmg: number, dir: Vec, kb: number, source: HitSource) {
    if (!this.targetable) return;
    const broken = this.bs === "broken";
    const real = broken ? dmg * B.stunDmgMul : dmg;
    this.hp -= real;
    this.flash = HIT_FLASH;
    this.sinceHit = 0;
    // Poised: barely moves unless broken.
    const k = broken ? 0.4 : 0.06;
    this.vx += (dir.x * kb * k) / this.mass;
    this.vz += (dir.z * kb * k) / this.mass;
    // The arena shows the base number; show the stun bonus on top.
    // (2D: 190 px up, 29 px above the base number at r * 2.6. Kept as a pair.)
    if (real > dmg) this.world.fx.number({ x: this.x + simRand(-m(30), m(30)), y: this.r * 2.6 + m(29), z: this.z }, real - dmg, false, CSS.gold);

    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
      return;
    }
    const f = this.hpFrac;
    const want = f <= B.phase3 ? 3 : f <= B.phase2 ? 2 : 1;
    if (want > this.phase && want > this.pendingPhase) this.pendingPhase = want;

    if (!broken) {
      this.breakMeter = Math.min(B.breakMax, this.breakMeter + B.breakGain[source]);
      if (this.breakMeter >= B.breakMax && this.bs !== "leap") this.breakDown();
    }
  }

  private breakDown() {
    this.enter("broken");
    this.breakMeter = B.breakMax;
    this.warn = null;
    this.y = 0;
    const fx = this.world.fx;
    fx.freeze(0.12);
    fx.slowmo(0.35, 0.6);
    fx.shake(260, 0.016);
    fx.ice(this.x, this.z, 26, m(90) * TALL);
    fx.ring(this.x, this.z, m(200), COLOR.gold, 420, 14);
    fx.say({ x: this.x, y: m(200) * TALL, z: this.z }, "BROKEN!", CSS.gold, 1600, 44);
    this.world.controls.rumble(260, 0.8, 1);
    this.world.cub.bark("broken", true);
    sfx.breakBoss();
  }

  private die() {
    this.enter("dying");
    this.state = "dying";
    this.warn = null;
    this.spikes = [];
    const fx = this.world.fx;
    fx.freeze(0.2);
    fx.slowmo(0.15, 2.4);
    fx.shake(600, 0.02);
    this.world.controls.rumble(600, 1, 1);
    sfx.roar(true);
  }

  // ------------------------------------------------------------ loop

  update(dt: number) {
    this.t += dt;
    this.cd = Math.max(0, this.cd - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.sinceHit += dt;
    this.bob = 0;
    if (this.bs !== "broken" && this.sinceHit > 2) this.breakMeter = Math.max(0, this.breakMeter - B.breakDecay * dt);

    this.updateSpikes(dt);

    switch (this.bs) {
      case "intro":
        this.updateIntro();
        break;
      case "idle":
        this.updateIdle(dt);
        break;
      case "swipe":
        this.updateSwipe(dt);
        break;
      case "fan":
        this.updateFan(dt);
        break;
      case "leap":
        this.updateLeap(dt);
        break;
      case "spikes":
        this.updateSpikeCast(dt);
        break;
      case "ring":
        this.updateRing(dt);
        break;
      case "roar":
        this.updateRoar(dt);
        break;
      case "broken":
        this.updateBroken(dt);
        break;
      case "dying":
        this.updateDying(dt);
        return;
    }
    this.integrate(dt);
  }

  /** Public so tests and demos can force a move (the 2D test driver did the same). */
  enter(s: BossState) {
    this.bs = s;
    this.t = 0;
    this.fired = 0;
    this.dealt = false;
  }

  /** The Lofi the current fan / leap / spike move goes after (picked when the move starts). */
  private prey: Player | null = null;

  private get target(): Actor {
    const p = this.world.nearestPlayer(this);
    const c = this.world.cub;
    if (p.dead && !c.down) return c;
    if (!c.down && dist(this, c) < dist(this, p) * 0.4) return c;
    return p;
  }

  private faceTo(a: Vec, dt: number, rate = TURN) {
    if (Math.hypot(a.x - this.x, a.z - this.z) > m(8)) this.faceToward({ x: a.x - this.x, z: a.z - this.z }, dt, rate);
  }

  private updateIntro() {
    // Rises out of the ice, then roars.
    this.sy = clamp(this.t / 0.8, 0.01, 1);
    this.sx = 1.25 - 0.25 * this.sy;
    if (this.t > 0.2 && this.t < 0.8 && simRandom() < 0.4) this.world.fx.snow(this.x + simRand(-m(60), m(60)) * TALL, this.z + simRand(-m(40), m(40)), 3);
    if (this.t >= 1.3 && this.fired === 0) {
      this.fired = 1;
      this.roarBlast(false);
    }
    if (this.t >= 2.2) {
      this.solid = true;
      this.sx = this.sy = 1;
      this.enter("idle");
      this.cd = 0.6;
    }
  }

  private updateIdle(dt: number) {
    this.warn = null;
    this.sx = this.sy = 1;
    if (this.pendingPhase > this.phase) {
      this.phase = this.pendingPhase;
      this.enter("roar");
      return;
    }
    const tg = this.target;
    const d = dist(this, tg);
    if (d > m(190)) this.chaseTo(tg.x, tg.z, TUNE.enemy.boss.speed * (this.phase === 3 ? 1.35 : 1), dt, TURN);
    else {
      this.friction(dt, m(1400));
      this.faceTo(tg, dt);
    }
    this.bob = Math.abs(Math.sin(this.t * 6)) * m(6);
    if (this.cd > 0 || this.world.allDown) return;

    // Choose an attack by range and phase. Never the same one twice in a row.
    const opts: [Attack, number][] =
      d < m(260)
        ? [
            ["swipe", 6],
            ["leap", 1.5],
            ["fan", 1.5],
            ["spikes", this.phase >= 2 ? 1.5 : 0],
            ["ring", this.phase >= 3 ? 2 : 0],
          ]
        : [
            ["fan", 3],
            ["leap", 3],
            ["spikes", this.phase >= 2 ? 3 : 0],
            ["ring", this.phase >= 3 ? 2 : 0],
            ["swipe", 0],
          ];
    const pool = opts.filter(([a, w]) => w > 0 && a !== this.lastAttack);
    const total = pool.reduce((s, [, w]) => s + w, 0);
    let r = simRandom() * total;
    let choice: Attack = pool[0][0];
    for (const [a, w] of pool) {
      r -= w;
      if (r <= 0) {
        choice = a;
        break;
      }
    }
    this.lastAttack = choice;
    this.startAttack(choice);
    sfx.telegraph();
  }

  /** Begin a move. Public so tests and demos can force one. */
  startAttack(choice: Attack) {
    this.enter(choice);
    this.prey = this.world.nearestPlayer(this);
    const tg = this.target;
    this.aim = norm(tg.x - this.x, tg.z - this.z);
    if (!this.aim.x && !this.aim.z) this.aim = { x: Math.cos(this.heading), z: Math.sin(this.heading) };
    if (choice === "leap") this.leap = "crouch";
    if (choice === "swipe") this.swipesLeft = this.phase === 3 ? 2 : 1;
  }

  private finish(rest = 1) {
    this.warn = null;
    this.y = 0;
    this.sx = this.sy = 1;
    this.solid = true;
    this.enter("idle");
    this.cd = B.rest[this.phase - 1] * rest;
  }

  // ------------------------------------------------------------ attacks

  private hitsCone(a: Actor, dir: Vec, reach: number, arc: number) {
    const d = dist(this, a);
    if (d > reach + a.r) return false;
    return Math.abs(angleDiff(Math.atan2(dir.z, dir.x), Math.atan2(a.z - this.z, a.x - this.x))) <= arc / 2;
  }

  /**
   * 2D tested an ellipse (r + a.r wide, 0.6 of that deep). The 3D ground is real, so it is the
   * circle with the same area.
   */
  private hitsCircle(a: Actor, cx: number, cz: number, r: number) {
    return Math.hypot(a.x - cx, a.z - cz) <= (r + a.r) * ELLIPSE_TO_CIRCLE;
  }

  private damage(test: (a: Actor) => boolean, dmg: number, kb: number, from: Vec = this) {
    const c = this.world.cub;
    for (const p of this.world.players) if (!p.dead && test(p)) this.world.hurtPlayer(p, dmg, from, kb);
    if (!c.down && test(c)) this.world.hurtCub(dmg, from, kb);
  }

  /** Wide claw sweep in front. Lock-on stops at 70% of the wind-up, so a late dodge always works. */
  private updateSwipe(dt: number) {
    const S = B.swipe;
    const wind = this.swipeWind;
    const tg = this.target;
    if (this.t < wind) {
      this.friction(dt, m(1800));
      if (this.t < wind * 0.7) {
        this.aim = norm(tg.x - this.x, tg.z - this.z);
        this.faceToward(this.aim, dt, TURN * 2.4);
      } else this.faceToward(this.aim, dt, TURN * 4);
      const k = this.t / wind;
      this.sx = 1 + 0.12 * k;
      this.sy = 1 - 0.08 * k;
      this.warn = k > 0.55 ? this.flicker() : null;
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      this.faceNow(this.aim);
      this.vx = this.aim.x * m(380);
      this.vz = this.aim.z * m(380);
      this.sx = 0.9;
      this.sy = 1.1;
      const fx = this.world.fx;
      const ang = Math.atan2(this.aim.z, this.aim.x);
      // Only the height is scaled for the taller model: the slash must stay inside the cone's reach.
      fx.slash(this.x + this.aim.x * m(90), m(60) * TALL, this.z + this.aim.z * m(90), ang, 2.3, this.swipesLeft === 1 && this.phase === 3);
      fx.shake(160, 0.01);
      fx.snow(this.x + this.aim.x * m(160), this.z + this.aim.z * m(160), 14);
      sfx.swing(true);
      this.damage((a) => this.hitsCone(a, this.aim, S.reach, S.arc), S.dmg, S.kb);
      this.swipesLeft--;
    }
    this.friction(dt, m(1600));
    // Phase 3: a quick second swipe that re-aims.
    if (this.swipesLeft > 0 && this.t > wind + 0.32) {
      this.fired = 0;
      this.t = wind * 0.45;
      return;
    }
    if (this.t > wind + S.recover) this.finish();
  }

  /** Spray of cursed shards. They can be parried back with a well-timed swing. */
  private updateFan(dt: number) {
    const F = B.fan;
    const volleys = this.phase === 3 ? 2 : 1;
    this.friction(dt, m(1800));
    const p = this.prey ?? this.world.nearestPlayer(this);
    if (this.t < F.windup) {
      if (this.t < F.windup * 0.75) {
        this.aim = norm(p.x - this.x, p.z - this.z);
        this.faceToward(this.aim, dt, TURN * 2.4);
      } else this.faceToward(this.aim, dt, TURN * 4);
      const k = this.t / F.windup;
      this.warn = k > 0.5 ? this.flicker() : null;
      this.sy = 1 + 0.1 * k;
      return;
    }
    const gap = 0.32;
    for (let v = this.fired; v < volleys && this.t >= F.windup + v * gap; v++) {
      this.fired = v + 1;
      this.warn = null;
      this.sy = 0.9;
      const base = Math.atan2(this.aim.z, this.aim.x) + (v % 2 ? F.spread / (F.count - 1) / 2 : 0);
      for (let i = 0; i < F.count; i++) {
        const a = base + (i / (F.count - 1) - 0.5) * F.spread;
        this.world.fireShard(this.x + Math.cos(a) * m(50), this.z + Math.sin(a) * m(50), { x: Math.cos(a), z: Math.sin(a) });
      }
      this.world.fx.ember(this.x + this.aim.x * m(50), this.z + this.aim.z * m(50), 8, m(40) * TALL);
    }
    if (this.t > F.windup + (volleys - 1) * gap + F.recover) this.finish();
  }

  /** The fan's warning lines: the angles shards will fly along. */
  fanAngles(out: number[]): number[] {
    const F = B.fan;
    const base = Math.atan2(this.aim.z, this.aim.x);
    out.length = 0;
    for (let i = 0; i < F.count; i++) out.push(base + (i / (F.count - 1) - 0.5) * F.spread);
    return out;
  }

  /** Jumps off screen, its shadow hunts you, then it crashes down. Big punish window after landing. */
  private updateLeap(dt: number) {
    const L = B.leap;
    const p = this.prey ?? this.world.nearestPlayer(this);
    const fx = this.world.fx;
    const R = Boss.LEAP_RADIUS;
    switch (this.leap) {
      case "crouch": {
        this.friction(dt, m(2000));
        const k = this.t / L.crouch;
        this.sx = 1 + 0.18 * k;
        this.sy = 1 - 0.2 * k;
        this.warn = this.flicker();
        if (this.t >= L.crouch) {
          this.leap = "air";
          this.t = 0;
          this.solid = false;
          this.warn = null;
          this.sx = 0.85;
          this.sy = 1.2;
          fx.snow(this.x, this.z, 24);
          fx.ring(this.x, this.z, m(140), COLOR.snow, 300, 10);
          sfx.leap();
        }
        break;
      }
      case "air": {
        const track = this.leapTrack;
        this.y = L.height * Math.min(1, this.t / 0.22);
        // The shadow chases Lofi, then locks.
        if (this.t < track) {
          const tx = clamp(p.x, BOUNDS.minX + m(40), BOUNDS.maxX - m(40));
          const tz = clamp(p.z, ARENA.margin + m(80), BOUNDS.maxZ);
          const d = norm(tx - this.x, tz - this.z);
          const step = Math.min(dist(this, { x: tx, z: tz }), m(1300) * dt);
          this.x += d.x * step;
          this.z += d.z * step;
          this.faceTo(p, dt, TURN * 3);
        }
        this.vx = this.vz = 0;
        if (this.t >= track + 0.12) {
          this.leap = "fall";
          this.t = 0;
        }
        break;
      }
      case "fall": {
        const k = Math.min(1, this.t / L.fall);
        this.y = L.height * (1 - k * k);
        if (k >= 1) {
          this.y = 0;
          this.leap = "recover";
          this.t = 0;
          this.solid = true;
          this.sx = 1.35;
          this.sy = 0.7;
          fx.ring(this.x, this.z, R, COLOR.ember, 380, 16);
          fx.ring(this.x, this.z, R * 1.5, COLOR.snow, 520, 8);
          fx.snow(this.x, this.z, 40);
          fx.ice(this.x, this.z, 20);
          fx.shake(320, 0.022);
          fx.freeze(0.06);
          this.world.controls.rumble(300, 1, 1);
          sfx.slam();
          this.damage((a) => this.hitsCircle(a, this.x, this.z, L.radius), L.dmg, L.kb);
        }
        break;
      }
      case "recover": {
        // Stuck in the ice for a moment: this is the opening.
        this.friction(dt, m(3000));
        const k = Math.min(1, this.t / 0.25);
        this.sx = 1.35 - 0.35 * k;
        this.sy = 0.7 + 0.3 * k;
        if (this.t >= L.recover * (this.phase === 3 ? 0.75 : 1)) this.finish(0.6);
        break;
      }
    }
  }

  /** Lines of ice spikes that erupt along the ground toward Lofi. */
  private updateSpikeCast(dt: number) {
    const S = B.spikes;
    const p = this.prey ?? this.world.nearestPlayer(this);
    this.friction(dt, m(2000));
    if (this.t < S.windup) {
      this.aim = norm(p.x - this.x, p.z - this.z);
      this.faceToward(this.aim, dt, TURN * 3);
      const k = this.t / S.windup;
      this.sx = 1 - 0.1 * k;
      this.sy = 1 + 0.14 * k;
      this.y = m(20) * k;
      this.warn = k > 0.5 ? this.flicker() : null;
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      this.y = 0;
      this.sx = 1.2;
      this.sy = 0.82;
      this.world.fx.shake(140, 0.01);
      this.world.fx.ring(this.x, this.z, m(120), COLOR.ice, 260, 10);
      sfx.slam();
      const lines = this.phase >= 3 ? [-0.45, 0, 0.45] : [0];
      const base = Math.atan2(this.aim.z, this.aim.x);
      for (const off of lines) {
        const a = base + off;
        for (let i = 1; i <= S.count; i++) {
          // (2D squashed the line's y by 0.85 for its camera angle; the 3D ground is not squashed.)
          const x = this.x + Math.cos(a) * (m(60) + i * S.gap);
          const z = this.z + Math.sin(a) * (m(60) + i * S.gap);
          if (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ) break;
          this.spikes.push({ x, z, t: -(S.warn + i * S.step), done: false });
        }
      }
    }
    if (this.t > S.windup + 0.7) this.finish();
  }

  private updateSpikes(dt: number) {
    if (!this.spikes.length) return;
    for (const s of this.spikes) {
      s.t += dt;
      if (s.t < 0) continue;
      if (!s.done) {
        s.done = true;
        this.erupt(s);
      }
    }
    this.spikes = this.spikes.filter((s) => !s.done);
  }

  private erupt(s: Spike) {
    const S = B.spikes;
    this.world.fx.spike(s.x, s.z);
    this.world.fx.ice(s.x, s.z, 6, m(30) + 0.3);
    this.world.fx.snow(s.x, s.z, 5);
    sfx.spike();
    this.damage((a) => dist(a, s) < S.radius + a.r * 0.6, S.dmg, m(380), { x: s.x, z: s.z + m(1) });
  }

  /** Phase 3: a full ring of shards with gaps. Dodge through, or parry one back. */
  private updateRing(dt: number) {
    const R = B.ring;
    this.friction(dt, m(2000));
    if (this.t < R.windup) {
      const k = this.t / R.windup;
      this.warn = this.flicker();
      this.sx = this.sy = 1 + 0.12 * Math.sin(k * Math.PI);
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      const off = simRand(0, Math.PI * 2);
      for (let i = 0; i < R.count; i++) {
        if (i % 4 === 0) continue; // gaps to slip through
        const a = off + (i / R.count) * Math.PI * 2;
        this.world.fireShard(this.x + Math.cos(a) * m(60), this.z + Math.sin(a) * m(60), { x: Math.cos(a), z: Math.sin(a) });
      }
      this.world.fx.ring(this.x, this.z, m(260), COLOR.ember, 360, 12);
      this.world.fx.shake(180, 0.012);
    }
    if (this.t > R.windup + R.recover) this.finish();
  }

  /** Phase change: shove everyone back, call in imps. */
  private updateRoar(dt: number) {
    this.friction(dt, m(2400));
    this.y = 0;
    this.solid = true;
    if (this.fired === 0 && this.t > 0.25) {
      this.fired = 1;
      this.roarBlast(true);
      this.world.banner(this.phase === 3 ? "IT'S FURIOUS" : "IT'S ANGRY", this.phase === 3 ? "Faster attacks. Stay moving." : "Watch the ground.", false);
      const n = this.phase === 2 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + simRand(-0.3, 0.3);
        const x = clamp(this.x + Math.cos(a) * m(280), BOUNDS.minX + m(60), BOUNDS.maxX - m(60));
        const z = clamp(this.z + Math.sin(a) * m(200), ARENA.margin + m(100), BOUNDS.maxZ - m(40));
        this.world.summon("imp", x, z);
      }
    }
    this.warn = this.t < 1 ? this.flicker() : null;
    this.sx = 1 + 0.1 * Math.sin(this.t * 40) * Math.max(0, 1 - this.t);
    if (this.t >= B.roar.time) this.finish(0.5);
  }

  private roarBlast(push: boolean) {
    const fx = this.world.fx;
    fx.ring(this.x, this.z, m(320), COLOR.ember, 500, 14);
    fx.ring(this.x, this.z, m(520), COLOR.snow, 700, 6);
    fx.shake(500, 0.016);
    fx.snow(this.x, this.z, 30, m(80) * TALL);
    this.world.controls.rumble(450, 0.6, 1);
    sfx.roar(false);
    if (!push) return;
    for (const a of [...this.world.players, this.world.cub] as Actor[]) {
      const d = dist(this, a);
      if (d > m(420)) continue;
      const n = norm(a.x - this.x, a.z - this.z);
      const k = B.roar.push * (1 - d / m(520));
      a.vx += n.x * k;
      a.vz += n.z * k;
    }
  }

  private updateBroken(dt: number) {
    this.friction(dt, m(2400));
    const k = Math.min(1, this.t / 0.2);
    this.sx = 1.1;
    this.sy = 1 - 0.18 * k;
    this.breakMeter = B.breakMax * Math.max(0, 1 - this.t / B.stun);
    // Dizzy stars.
    this.starT -= dt;
    if (this.starT <= 0) {
      this.starT = 0.18;
      // Not scaled by TALL: the collapsed model's head hangs at about this height.
      this.world.fx.ice(this.x + simRand(-m(50), m(50)), this.z + simRand(-m(30), m(30)), 2, m(170));
    }
    if (this.t >= B.stun) {
      this.breakMeter = 0;
      this.finish(0.4);
    }
  }

  private updateDying(dt: number) {
    const fx = this.world.fx;
    this.friction(dt, m(3000));
    this.integrate(dt);
    this.dyingFx -= dt;
    this.warn = Math.floor(this.t * 12) % 2 === 0 ? COLOR.ember : null;
    if (this.dyingFx <= 0) {
      this.dyingFx = 0.12;
      fx.ember(this.x + simRand(-m(70), m(70)), this.z + simRand(-m(40), m(40)), 8, simRand(m(30), m(170)) * TALL);
      fx.ice(this.x + simRand(-m(70), m(70)), this.z + simRand(-m(40), m(40)), 4, simRand(m(30), m(170)) * TALL);
      sfx.shatter();
    }
    if (this.t >= 1.8 && !this.dead) {
      this.dead = true;
      fx.ember(this.x, this.z, 70, m(90) * TALL);
      fx.ice(this.x, this.z, 50, m(90) * TALL);
      fx.snow(this.x, this.z, 60, m(60) * TALL);
      fx.chunks(this.x, this.z, 60, m(110) * TALL);
      fx.ring(this.x, this.z, m(400), COLOR.ember, 700, 18);
      fx.ring(this.x, this.z, m(700), COLOR.snow, 1000, 8);
      fx.shake(700, 0.025);
      sfx.roar(true);
      sfx.clear();
    }
  }
}

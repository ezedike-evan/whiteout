import Phaser from "phaser";
import { ARENA, COLOR, CSS, TUNE } from "../config";
import { angleDiff, clamp, dist, norm, rand, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import type { Actor, HitSource, World } from "./Actor";
import { Enemy } from "./Enemy";

const B = TUNE.boss;

type BState = "intro" | "idle" | "swipe" | "fan" | "leap" | "spikes" | "ring" | "roar" | "broken" | "dying";
type Attack = "swipe" | "fan" | "leap" | "spikes" | "ring";
type LeapPhase = "crouch" | "air" | "fall" | "recover";

interface Spike {
  x: number;
  y: number;
  /** Counts up; erupts at 0, so negative means still warning / waiting. */
  t: number;
  done: boolean;
}

export const BOSS_NAME = "RIMEJAW";
export const BOSS_TITLE = "Keeper of the Frozen Pass";

/**
 * RIMEJAW: the Chapter 1 boss. Every attack is telegraphed on the ground and dodgeable.
 * Heavy hits, Yeti Toss slams and parried shards fill its break meter; when it breaks,
 * it falls over stunned and takes bonus damage. That is the reward loop.
 */
export class Boss extends Enemy {
  bs: BState = "intro";
  phase = 1;
  breakMeter = 0;
  private sinceHit = 99;
  private lastAttack: Attack | null = null;
  private leap: LeapPhase = "crouch";
  private aim: Vec = { x: 0, y: 1 };
  private fired = 0;
  private swipesLeft = 0;
  private pendingPhase = 0;
  private spikes: Spike[] = [];
  private spikeArt: Phaser.GameObjects.Image[] = [];
  private starT = 0;
  private dyingFx = 0;

  constructor(world: World, x: number, y: number) {
    super(world, "boss", x, y);
    this.poise = true;
    this.state = "chase";
    this.tele.setDepth(-4000);
    this.shadow.setFillStyle(COLOR.ember, 0.55);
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

  // ------------------------------------------------------------ damage

  onHit(dmg: number, dir: Vec, kb: number, source: HitSource) {
    if (!this.targetable) return;
    const broken = this.bs === "broken";
    const real = broken ? dmg * B.stunDmgMul : dmg;
    this.hp -= real;
    this.flash = 0.09;
    this.sinceHit = 0;
    // Poised: barely moves unless broken.
    const k = broken ? 0.4 : 0.06;
    this.vx += (dir.x * kb * k) / this.mass;
    this.vy += (dir.y * kb * k) / this.mass;
    // The arena shows the base number; show the stun bonus on top.
    if (real > dmg) this.world.fx.number(this.x + rand(-30, 30), this.y - 190, real - dmg, false, CSS.gold);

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
    this.tele.clear();
    this.warn = null;
    this.z = 0;
    const fx = this.world.fx;
    fx.freeze(0.12);
    fx.slowmo(0.35, 0.6);
    fx.shake(260, 0.016);
    fx.ice(this.x, this.y - 90, 26);
    fx.ring(this.x, this.y, 200, COLOR.gold, 420, 14);
    fx.say(this.x, this.y - 200, "BROKEN!", CSS.gold, 1600).setFontSize(44);
    this.world.controls.rumble(260, 0.8, 1);
    this.world.cub.bark("broken", true);
    sfx.breakBoss();
  }

  private die() {
    this.enter("dying");
    this.state = "dying";
    this.tele.clear();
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

    this.tele.clear();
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

  private enter(s: BState) {
    this.bs = s;
    this.t = 0;
    this.fired = 0;
    this.dealt = false;
  }

  private get target(): Actor {
    const p = this.world.player;
    const c = this.world.cub;
    if (p.dead && !c.down) return c;
    if (!c.down && dist(this, c) < dist(this, p) * 0.4) return c;
    return p;
  }

  private faceTo(x: number) {
    if (Math.abs(x - this.x) > 8) this.facing = x < this.x ? -1 : 1;
  }

  private updateIntro() {
    // Rises out of the ice, then roars.
    this.sy = clamp(this.t / 0.8, 0.01, 1);
    this.sx = 1.25 - 0.25 * this.sy;
    if (this.t > 0.2 && this.t < 0.8 && Math.random() < 0.4) this.world.fx.snow(this.x + rand(-60, 60), this.y, 3);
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
    this.rot = 0;
    if (this.pendingPhase > this.phase) {
      this.phase = this.pendingPhase;
      this.enter("roar");
      return;
    }
    const tg = this.target;
    const d = dist(this, tg);
    if (d > 190) this.chaseTo(tg.x, tg.y, TUNE.enemy.boss.speed * (this.phase === 3 ? 1.35 : 1), dt);
    else this.friction(dt, 1400);
    this.faceTo(tg.x);
    this.bob = Math.abs(Math.sin(this.t * 6)) * 6;
    if (this.cd > 0 || this.world.player.dead) return;

    // Choose an attack by range and phase. Never the same one twice in a row.
    const opts: [Attack, number][] =
      d < 260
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
    let r = Math.random() * total;
    let choice: Attack = pool[0][0];
    for (const [a, w] of pool) {
      r -= w;
      if (r <= 0) {
        choice = a;
        break;
      }
    }
    this.lastAttack = choice;
    this.enter(choice);
    if (choice === "leap") this.leap = "crouch";
    if (choice === "swipe") this.swipesLeft = this.phase === 3 ? 2 : 1;
    sfx.telegraph();
  }

  private finish(rest = 1) {
    this.warn = null;
    this.z = 0;
    this.sx = this.sy = 1;
    this.solid = true;
    this.enter("idle");
    this.cd = B.rest[this.phase - 1] * rest;
  }

  // ------------------------------------------------------------ attacks

  private hitsCone(a: Actor, dir: Vec, reach: number, arc: number) {
    const d = dist(this, a);
    if (d > reach + a.r) return false;
    return Math.abs(angleDiff(Math.atan2(dir.y, dir.x), Math.atan2(a.y - this.y, a.x - this.x))) <= arc / 2;
  }

  private hitsEllipse(a: Actor, cx: number, cy: number, r: number) {
    const dx = (a.x - cx) / (r + a.r);
    const dy = (a.y - cy) / ((r + a.r) * 0.6);
    return dx * dx + dy * dy <= 1;
  }

  private damage(test: (a: Actor) => boolean, dmg: number, kb: number, from: Vec = this) {
    const p = this.world.player;
    const c = this.world.cub;
    if (!p.dead && test(p)) this.world.hurtPlayer(dmg, from, kb);
    if (!c.down && test(c)) this.world.hurtCub(dmg, from, kb);
  }

  /** Wide claw sweep in front. Lock-on stops at 70% of the wind-up, so a late dodge always works. */
  private updateSwipe(dt: number) {
    const S = B.swipe;
    const wind = S.windup * (this.phase === 3 ? 0.8 : 1);
    const tg = this.target;
    if (this.t < wind) {
      this.friction(dt, 1800);
      if (this.t < wind * 0.7) {
        this.aim = norm(tg.x - this.x, tg.y - this.y);
        this.faceTo(tg.x);
      }
      const k = this.t / wind;
      this.sx = 1 + 0.12 * k;
      this.sy = 1 - 0.08 * k;
      this.warn = k > 0.55 ? this.flicker() : null;
      this.drawCone(this.aim, S.reach, S.arc, k);
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      this.vx = this.aim.x * 380;
      this.vy = this.aim.y * 380;
      this.sx = 0.9;
      this.sy = 1.1;
      const fx = this.world.fx;
      const ang = Math.atan2(this.aim.y, this.aim.x);
      fx.slash(this.x + this.aim.x * 90, this.y - 60 + this.aim.y * 60, ang, 2.3, this.facing < 0);
      fx.shake(160, 0.01);
      fx.snow(this.x + this.aim.x * 160, this.y + this.aim.y * 100, 14);
      sfx.swing(true);
      this.damage((a) => this.hitsCone(a, this.aim, S.reach, S.arc), S.dmg, S.kb);
      this.swipesLeft--;
    }
    this.friction(dt, 1600);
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
    this.friction(dt, 1800);
    const p = this.world.player;
    const fromY = this.y - 40;
    if (this.t < F.windup) {
      if (this.t < F.windup * 0.75) {
        this.aim = norm(p.x - this.x, p.y - this.y);
        this.faceTo(p.x);
      }
      const k = this.t / F.windup;
      this.warn = k > 0.5 ? this.flicker() : null;
      this.sy = 1 + 0.1 * k;
      const base = Math.atan2(this.aim.y, this.aim.x);
      this.tele.lineStyle(2 + k * 4, COLOR.ember, 0.2 + 0.5 * k);
      for (let i = 0; i < F.count; i++) {
        const a = base + (i / (F.count - 1) - 0.5) * F.spread;
        this.tele.lineBetween(this.x, this.y, this.x + Math.cos(a) * 700, this.y + Math.sin(a) * 700);
      }
      return;
    }
    const gap = 0.32;
    for (let v = this.fired; v < volleys && this.t >= F.windup + v * gap; v++) {
      this.fired = v + 1;
      this.warn = null;
      this.sy = 0.9;
      const base = Math.atan2(this.aim.y, this.aim.x) + (v % 2 ? F.spread / (F.count - 1) / 2 : 0);
      for (let i = 0; i < F.count; i++) {
        const a = base + (i / (F.count - 1) - 0.5) * F.spread;
        this.world.fireShard(this.x + Math.cos(a) * 50, fromY + Math.sin(a) * 30, { x: Math.cos(a), y: Math.sin(a) });
      }
      this.world.fx.ember(this.x, fromY, 8);
    }
    if (this.t > F.windup + (volleys - 1) * gap + F.recover) this.finish();
  }

  /** Jumps off screen, its shadow hunts you, then it crashes down. Big punish window after landing. */
  private updateLeap(dt: number) {
    const L = B.leap;
    const p = this.world.player;
    const fx = this.world.fx;
    switch (this.leap) {
      case "crouch": {
        this.friction(dt, 2000);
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
          fx.snow(this.x, this.y, 24);
          fx.ring(this.x, this.y, 140, COLOR.snow, 300, 10);
          sfx.leap();
        }
        break;
      }
      case "air": {
        const track = L.track * (this.phase === 3 ? 0.75 : 1);
        this.z = L.height * Math.min(1, this.t / 0.22);
        // The shadow chases Lofi, then locks.
        if (this.t < track) {
          const tx = clamp(p.x, ARENA.margin + 40, ARENA.w - ARENA.margin - 40);
          const ty = clamp(p.y, ARENA.margin + 80, ARENA.h - ARENA.margin);
          const d = norm(tx - this.x, ty - this.y);
          const step = Math.min(dist(this, { x: tx, y: ty }), 1300 * dt);
          this.x += d.x * step;
          this.y += d.y * step;
        }
        this.vx = this.vy = 0;
        this.drawLandMarker(Math.min(1, this.t / track), this.t >= track);
        if (this.t >= track + 0.12) {
          this.leap = "fall";
          this.t = 0;
        }
        break;
      }
      case "fall": {
        const k = Math.min(1, this.t / L.fall);
        this.z = L.height * (1 - k * k);
        this.drawLandMarker(1, true);
        if (k >= 1) {
          this.z = 0;
          this.leap = "recover";
          this.t = 0;
          this.solid = true;
          this.sx = 1.35;
          this.sy = 0.7;
          fx.ring(this.x, this.y, L.radius, COLOR.ember, 380, 16);
          fx.ring(this.x, this.y, L.radius * 1.5, COLOR.snow, 520, 8);
          fx.snow(this.x, this.y, 40);
          fx.ice(this.x, this.y, 20);
          fx.shake(320, 0.022);
          fx.freeze(0.06);
          this.world.controls.rumble(300, 1, 1);
          sfx.slam();
          this.damage((a) => this.hitsEllipse(a, this.x, this.y, L.radius), L.dmg, L.kb);
        }
        break;
      }
      case "recover": {
        // Stuck in the ice for a moment: this is the opening.
        this.friction(dt, 3000);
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
    const p = this.world.player;
    this.friction(dt, 2000);
    if (this.t < S.windup) {
      this.aim = norm(p.x - this.x, p.y - this.y);
      this.faceTo(p.x);
      const k = this.t / S.windup;
      this.sx = 1 - 0.1 * k;
      this.sy = 1 + 0.14 * k;
      this.z = 20 * k;
      this.warn = k > 0.5 ? this.flicker() : null;
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      this.z = 0;
      this.sx = 1.2;
      this.sy = 0.82;
      this.world.fx.shake(140, 0.01);
      this.world.fx.ring(this.x, this.y, 120, COLOR.ice, 260, 10);
      sfx.slam();
      const lines = this.phase >= 3 ? [-0.45, 0, 0.45] : [0];
      const base = Math.atan2(this.aim.y, this.aim.x);
      for (const off of lines) {
        const a = base + off;
        for (let i = 1; i <= S.count; i++) {
          const x = this.x + Math.cos(a) * (60 + i * S.gap);
          const y = this.y + Math.sin(a) * (60 + i * S.gap) * 0.85;
          if (x < ARENA.margin || x > ARENA.w - ARENA.margin || y < ARENA.margin + 40 || y > ARENA.h - ARENA.margin) break;
          this.spikes.push({ x, y, t: -(S.warn + i * S.step), done: false });
        }
      }
    }
    if (this.t > S.windup + 0.7) this.finish();
  }

  private updateSpikes(dt: number) {
    const S = B.spikes;
    const g = this.tele;
    for (const s of this.spikes) {
      s.t += dt;
      if (s.t < 0) {
        if (s.t > -S.warn) {
          const k = 1 + s.t / S.warn;
          g.fillStyle(COLOR.ember, 0.15 + 0.35 * k);
          g.fillEllipse(s.x, s.y, S.radius * 2 * (0.4 + 0.6 * k), S.radius * 1.2 * (0.4 + 0.6 * k));
          g.lineStyle(3, COLOR.ember, 0.8);
          g.strokeEllipse(s.x, s.y, S.radius * 2, S.radius * 1.2);
        }
        continue;
      }
      if (!s.done) {
        s.done = true;
        this.erupt(s);
      }
    }
    this.spikes = this.spikes.filter((s) => !s.done);
  }

  private erupt(s: Spike) {
    const S = B.spikes;
    const scene = this.world.stage;
    const img = scene.add.image(s.x, s.y + 10, "spike").setOrigin(0.5, 1).setScale(0.9, 0.05).setDepth(s.y + 5);
    this.spikeArt.push(img);
    scene.tweens.add({ targets: img, scaleY: 0.9, duration: 90, ease: "Back.easeOut" });
    scene.tweens.add({
      targets: img,
      alpha: 0,
      scaleY: 0.3,
      delay: 600,
      duration: 260,
      onComplete: () => {
        img.destroy();
        this.spikeArt = this.spikeArt.filter((i) => i !== img);
      },
    });
    this.world.fx.ice(s.x, s.y - 30, 6);
    this.world.fx.snow(s.x, s.y, 5);
    sfx.spike();
    this.damage((a) => dist(a, s) < S.radius + a.r * 0.6, S.dmg, 380, { x: s.x, y: s.y + 1 });
  }

  /** Phase 3: a full ring of shards with gaps. Dodge through, or parry one back. */
  private updateRing(dt: number) {
    const R = B.ring;
    this.friction(dt, 2000);
    if (this.t < R.windup) {
      const k = this.t / R.windup;
      this.warn = this.flicker();
      this.sx = this.sy = 1 + 0.12 * Math.sin(k * Math.PI);
      this.tele.lineStyle(4, COLOR.ember, 0.3 + 0.5 * k);
      this.tele.strokeEllipse(this.x, this.y, 600 * k, 360 * k);
      return;
    }
    if (this.fired === 0) {
      this.fired = 1;
      this.warn = null;
      const off = rand(0, Math.PI * 2);
      for (let i = 0; i < R.count; i++) {
        if (i % 4 === 0) continue; // gaps to slip through
        const a = off + (i / R.count) * Math.PI * 2;
        this.world.fireShard(this.x + Math.cos(a) * 60, this.y - 40 + Math.sin(a) * 40, { x: Math.cos(a), y: Math.sin(a) });
      }
      this.world.fx.ring(this.x, this.y, 260, COLOR.ember, 360, 12);
      this.world.fx.shake(180, 0.012);
    }
    if (this.t > R.windup + R.recover) this.finish();
  }

  /** Phase change: shove everyone back, call in imps. */
  private updateRoar(dt: number) {
    this.friction(dt, 2400);
    this.rot = 0;
    this.z = 0;
    this.solid = true;
    if (this.fired === 0 && this.t > 0.25) {
      this.fired = 1;
      this.roarBlast(true);
      const st = this.world.stage;
      st.events.emit("banner", this.phase === 3 ? "IT'S FURIOUS" : "IT'S ANGRY", this.phase === 3 ? "Faster attacks. Stay moving." : "Watch the ground.");
      const n = this.phase === 2 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        const x = clamp(this.x + Math.cos(a) * 280, ARENA.margin + 60, ARENA.w - ARENA.margin - 60);
        const y = clamp(this.y + Math.sin(a) * 200, ARENA.margin + 100, ARENA.h - ARENA.margin - 40);
        this.world.summon("imp", x, y);
      }
    }
    this.warn = this.t < 1 ? this.flicker() : null;
    this.sx = 1 + 0.1 * Math.sin(this.t * 40) * Math.max(0, 1 - this.t);
    if (this.t >= B.roar.time) this.finish(0.5);
  }

  private roarBlast(push: boolean) {
    const fx = this.world.fx;
    fx.ring(this.x, this.y, 320, COLOR.ember, 500, 14);
    fx.ring(this.x, this.y, 520, COLOR.snow, 700, 6);
    fx.shake(500, 0.016);
    fx.snow(this.x, this.y - 80, 30);
    this.world.controls.rumble(450, 0.6, 1);
    sfx.roar(false);
    if (!push) return;
    for (const a of [this.world.player, this.world.cub] as Actor[]) {
      const d = dist(this, a);
      if (d > 420) continue;
      const n = norm(a.x - this.x, a.y - this.y);
      const k = B.roar.push * (1 - d / 520);
      a.vx += n.x * k;
      a.vy += n.y * k;
    }
  }

  private updateBroken(dt: number) {
    this.friction(dt, 2400);
    const k = Math.min(1, this.t / 0.2);
    this.rot = -0.35 * this.facing * k;
    this.sx = 1.1;
    this.sy = 1 - 0.18 * k;
    this.breakMeter = B.breakMax * Math.max(0, 1 - this.t / B.stun);
    // Dizzy stars.
    this.starT -= dt;
    if (this.starT <= 0) {
      this.starT = 0.18;
      this.world.fx.ice(this.x + rand(-50, 50), this.y - 170, 2);
    }
    if (this.t >= B.stun) {
      this.breakMeter = 0;
      this.rot = 0;
      this.finish(0.4);
    }
  }

  private updateDying(dt: number) {
    const fx = this.world.fx;
    this.friction(dt, 3000);
    this.integrate(dt);
    this.dyingFx -= dt;
    this.rot = Math.sin(this.t * 50) * 0.04;
    this.warn = Math.floor(this.t * 12) % 2 === 0 ? COLOR.ember : null;
    if (this.dyingFx <= 0) {
      this.dyingFx = 0.12;
      fx.ember(this.x + rand(-70, 70), this.y - rand(30, 170), 8);
      fx.ice(this.x + rand(-70, 70), this.y - rand(30, 170), 4);
      sfx.shatter();
    }
    if (this.t >= 1.8 && !this.dead) {
      this.dead = true;
      fx.ember(this.x, this.y - 90, 70);
      fx.ice(this.x, this.y - 90, 50);
      fx.snow(this.x, this.y - 60, 60);
      fx.ring(this.x, this.y, 400, COLOR.ember, 700, 18);
      fx.ring(this.x, this.y, 700, COLOR.snow, 1000, 8);
      fx.shake(700, 0.025);
      sfx.roar(true);
      sfx.clear();
    }
  }

  // ------------------------------------------------------------ telegraphs

  private drawCone(dir: Vec, reach: number, arc: number, k: number) {
    const g = this.tele;
    const a = Math.atan2(dir.y, dir.x);
    g.fillStyle(COLOR.ember, 0.1 + 0.25 * k);
    g.slice(this.x, this.y, reach * (0.3 + 0.7 * k), a - arc / 2, a + arc / 2, false);
    g.fillPath();
    g.lineStyle(4, COLOR.ember, 0.85);
    g.beginPath();
    g.arc(this.x, this.y, reach, a - arc / 2, a + arc / 2, false);
    g.strokePath();
  }

  private drawLandMarker(k: number, locked: boolean) {
    const g = this.tele;
    const R = B.leap.radius;
    g.fillStyle(COLOR.ember, locked ? 0.35 : 0.12 + 0.12 * k);
    g.fillEllipse(this.x, this.y, R * 2 * k, R * 1.2 * k);
    g.lineStyle(locked ? 6 : 4, COLOR.ember, locked ? 1 : 0.7);
    g.strokeEllipse(this.x, this.y, R * 2, R * 1.2);
  }

  destroy() {
    for (const i of this.spikeArt) i.destroy();
    super.destroy();
  }
}

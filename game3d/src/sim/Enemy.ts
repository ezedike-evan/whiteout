// Port of game/src/entities/Enemy.ts: imp, archer, brute. Same state machines, same numbers (in meters).
// Telegraphs are not drawn here: src/render/Telegraphs.ts reads state / t / lockDir / lockPoint.

import { COLOR, ELLIPSE_TO_CIRCLE, HIT_FLASH, m, TUNE } from "../config";
import { dist, norm, type Vec, simRand, simRandom } from "../core/math";
import { sfx } from "../core/Sfx";
import { Actor } from "./Actor";
import type { EnemyKind, EnemyState, EnemyView } from "./views";
import type { HitSource, World } from "./World";

export type { EnemyKind } from "./views";

/** Sources strong enough to stagger a poised enemy (the Brute). */
const BREAKS_POISE: HitSource[] = ["heavy", "slam", "toss", "reflect", "blast"];
/** Turn rate (radians per second). 3D only. */
const TURN = 9;

export class Enemy extends Actor implements EnemyView {
  state: EnemyState = "spawn";
  t = 0;
  protected cd = simRand(0.4, 1.2);
  lockDir: Vec = { x: 1, z: 0 };
  lockPoint: Vec = { x: 0, z: 0 };
  protected dealt = false;
  private strafe = simRandom() < 0.5 ? 1 : -1;
  poise: boolean;
  /** A Cinder that has been struck down: it can't be hit again and bursts where it slides to. */
  primed = false;

  constructor(
    world: World,
    readonly kind: EnemyKind,
    x: number,
    z: number,
  ) {
    const d = TUNE.enemy[kind];
    super(world, x, z, d.radius, d.hp);
    this.mass = d.mass;
    this.poise = kind === "brute";
    this.solid = false;
    this.sy = 0;
    // Come in facing Lofi.
    const p = world.nearestPlayer({ x, z });
    this.heading = this.pHeading = Math.atan2(p.z - z, p.x - x);
  }

  get targetable() {
    return this.state !== "spawn" && this.state !== "dying" && !this.primed && !this.dead;
  }

  /** Who to go after: the nearest Lofi, unless the Cub is much closer. */
  private pickTarget(): Actor {
    const p = this.world.nearestPlayer(this);
    const c = this.world.cub;
    if (!c.down && dist(this, c) < dist(this, p) * 0.55) return c;
    return p;
  }

  onHit(dmg: number, dir: Vec, kb: number, source: HitSource) {
    if (!this.targetable) return;
    this.hp -= dmg;
    const k = this.poise && !BREAKS_POISE.includes(source) ? 0.15 : 1;
    this.vx += (dir.x * kb * k) / this.mass;
    this.vz += (dir.z * kb * k) / this.mass;
    this.flash = HIT_FLASH;
    if (this.hp <= 0 && this.kind === "bomber") {
      // Struck down, it still goes off: a moment later, wherever the blow sent it.
      this.primed = true;
      this.state = "windup";
      this.t = 0;
      return;
    }
    if (this.hp <= 0) {
      this.state = "dying";
      this.t = 0;
      this.warn = null;
      return;
    }
    if (!this.poise || BREAKS_POISE.includes(source)) {
      // Interrupts wind-ups: hitting first is always rewarded.
      this.state = "stagger";
      this.t = 0;
      this.warn = null;
      this.y = 0;
    }
  }

  update(dt: number) {
    this.t += dt;
    this.cd = Math.max(0, this.cd - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.bob = 0;

    switch (this.state) {
      case "spawn":
        this.sy = Math.min(1, this.t / 0.55);
        this.sx = 1.3 - 0.3 * this.sy;
        if (this.t >= 0.55) {
          this.state = "chase";
          this.solid = true;
          this.sx = this.sy = 1;
          this.t = 0;
        }
        return;
      case "dying":
        this.friction(dt, m(1500));
        this.sx = this.sy = Math.max(0.01, 1 - this.t / 0.18);
        this.integrate(dt);
        if (this.t >= 0.18 && !this.dead) {
          this.dead = true;
          const fx = this.world.fx;
          const big = this.kind === "brute";
          fx.ember(this.x, this.z, big ? 34 : 16, big ? 1.1 : m(20) + 0.2);
          fx.ice(this.x, this.z, big ? 16 : 8, big ? 1.1 : m(20) + 0.2);
          fx.chunks(this.x, this.z, big ? 14 : 5, big ? 1.2 : 0.5);
          fx.ring(this.x, this.z, this.r * 2.4, COLOR.ember, 260, 8);
          if (big) fx.shake(220, 0.012);
          sfx.shatter();
        }
        return;
      case "stagger":
        this.friction(dt, m(1400));
        this.sx = 1.1;
        this.sy = 0.9;
        if (this.t > (this.poise ? 0.45 : 0.3)) {
          this.state = "chase";
          this.t = 0;
          this.sx = this.sy = 1;
          this.cd = Math.max(this.cd, 0.35);
        }
        break;
      default:
        if (this.kind === "imp") this.updateImp(dt);
        else if (this.kind === "archer") this.updateArcher(dt);
        else if (this.kind === "bomber") this.updateBomber(dt);
        else this.updateBrute(dt);
    }
    this.integrate(dt);
  }

  protected chaseTo(tx: number, tz: number, speed: number, dt: number, turn = TURN) {
    const d = norm(tx - this.x, tz - this.z);
    const k = Math.min(1, dt * 6);
    this.vx += (d.x * speed - this.vx) * k;
    this.vz += (d.z * speed - this.vz) * k;
    this.faceToward(d, dt, turn);
    this.bob = Math.abs(Math.sin(this.t * 14)) * m(4);
  }

  protected flicker() {
    return Math.floor(this.t * 18) % 2 === 0 ? COLOR.ember : null;
  }

  // Imp: rushes in, telegraphs, lunges.
  private updateImp(dt: number) {
    const I = TUNE.enemy.imp;
    const tg = this.pickTarget();
    if (this.state === "chase") {
      this.chaseTo(tg.x, tg.z, I.speed, dt);
      if (dist(this, tg) < I.lungeRange && this.cd <= 0) {
        this.state = "windup";
        this.t = 0;
        this.lockDir = norm(tg.x - this.x, tg.z - this.z);
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, m(1600));
      this.warn = this.flicker();
      this.sx = 1.15;
      this.sy = 0.85;
      if (this.t < I.windup * 0.75) {
        this.lockDir = norm(tg.x - this.x, tg.z - this.z);
        this.faceToward(this.lockDir, dt, TURN * 2.5);
      } else this.faceNow(this.lockDir);
      if (this.t >= I.windup) {
        this.state = "act";
        this.t = 0;
        this.dealt = false;
        this.warn = null;
      }
    } else if (this.state === "act") {
      this.vx = this.lockDir.x * I.lungeSpeed;
      this.vz = this.lockDir.z * I.lungeSpeed;
      this.sx = 0.85;
      this.sy = 1.15;
      if (!this.dealt) {
        const c = this.world.cub;
        for (const p of this.world.players) {
          if (dist(this, p) < this.r + p.r + m(8) && !p.invulnerable) {
            this.world.hurtPlayer(p, I.dmg, this, m(380));
            this.dealt = true;
            break;
          }
        }
        if (!this.dealt && !c.down && dist(this, c) < this.r + c.r + m(8)) {
          this.world.hurtCub(I.dmg, this, m(300));
          this.dealt = true;
        }
      }
      if (this.t >= I.lungeTime) {
        this.state = "recover";
        this.t = 0;
      }
    } else if (this.state === "recover") {
      this.friction(dt, m(1800));
      this.sx = this.sy = 1;
      if (this.t >= I.recover) {
        this.state = "chase";
        this.cd = simRand(0.3, 0.9);
      }
    }
  }

  // Archer: keeps its distance, draws a line, fires a shard.
  private updateArcher(dt: number) {
    const A = TUNE.enemy.archer;
    const p = this.world.nearestPlayer(this);
    const d = dist(this, p);
    if (this.state === "chase") {
      const away = norm(this.x - p.x, this.z - p.z);
      if (d < A.keepMin) this.chaseTo(this.x + away.x * m(100), this.z + away.z * m(100), A.speed, dt);
      else if (d > A.keepMax) this.chaseTo(p.x, p.z, A.speed, dt);
      else {
        if (simRandom() < dt * 0.4) this.strafe *= -1;
        this.chaseTo(this.x - away.z * m(100) * this.strafe, this.z + away.x * m(100) * this.strafe, A.speed * 0.6, dt);
      }
      // It always looks at Lofi, even while backing off or strafing.
      this.faceToward({ x: -away.x, z: -away.z }, dt, TURN * 2);
      if (this.cd <= 0 && d < A.keepMax + m(200) && !p.dead) {
        this.state = "windup";
        this.t = 0;
        this.lockPoint = { x: p.x, z: p.z };
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, m(1600));
      this.warn = this.t > A.windup * 0.6 ? this.flicker() : null;
      if (this.t < A.windup * 0.7) this.lockPoint = { x: p.x, z: p.z };
      const dir = this.aimDir();
      this.faceToward(dir, dt, TURN * 3);
      if (this.t >= A.windup) {
        this.warn = null;
        this.world.fireShard(this.x, this.z, dir);
        this.state = "recover";
        this.t = 0;
        this.vx -= dir.x * m(120);
        this.vz -= dir.z * m(120);
      }
    } else if (this.state === "recover") {
      this.friction(dt, m(1400));
      if (this.t > 0.4) {
        this.state = "chase";
        this.cd = A.cd + simRand(-0.4, 0.4);
      }
    }
  }

  /** Where the archer's shot will go (also drawn as its aim line). */
  aimDir(): Vec {
    const d = norm(this.lockPoint.x - this.x, this.lockPoint.z - this.z);
    return d.x || d.z ? d : { x: Math.cos(this.heading), z: Math.sin(this.heading) };
  }

  // Cinder: rushes in, lights its fuse, bursts.
  private updateBomber(dt: number) {
    const C = TUNE.enemy.bomber;
    const tg = this.pickTarget();
    if (this.state === "chase") {
      this.chaseTo(tg.x, tg.z, C.speed, dt);
      // It glows in slow pulses, so it is never mistaken for an imp.
      this.warn = Math.floor(this.t * 5) % 2 === 0 ? COLOR.ember : null;
      if (dist(this, tg) < C.fuseRange) {
        this.state = "windup";
        this.t = 0;
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      const fuse = this.primed ? C.shortFuse : C.fuse;
      const k = Math.min(1, this.t / fuse);
      this.friction(dt, m(this.primed ? 900 : 1800));
      this.warn = this.flicker();
      this.sx = this.sy = 1 + 0.45 * k;
      if (this.t >= fuse) this.burst();
    }
  }

  /** Radius of a Cinder's blast on the ground. */
  static readonly BLAST_RADIUS = TUNE.enemy.bomber.blastRadius;

  private burst() {
    const C = TUNE.enemy.bomber;
    const R = Enemy.BLAST_RADIUS;
    const fx = this.world.fx;
    // Gone first, so the blast does not count itself.
    this.state = "dying";
    this.t = 0;
    this.warn = null;
    this.primed = false;
    this.hp = 0;
    fx.ring(this.x, this.z, R, COLOR.ember, 320, 16);
    fx.ember(this.x, this.z, 40, R * 0.6);
    fx.shake(220, 0.014);
    sfx.slam();
    const inside = (a: Actor) => dist(a, this) <= R + a.r;
    const c = this.world.cub;
    for (const p of this.world.players) if (!p.dead && !p.invulnerable && inside(p)) this.world.hurtPlayer(p, C.dmg, this, C.kb);
    if (!c.down && inside(c)) this.world.hurtCub(C.dmg, this, C.kb);
    this.world.strike({ x: this.x, z: this.z, reach: R, dmg: C.blastDmg, kb: C.kb, source: "blast" });
  }

  // Brute: slow, poised, giant telegraphed slam.
  private updateBrute(dt: number) {
    const B = TUNE.enemy.brute;
    const tg = this.pickTarget();
    if (this.state === "chase") {
      this.chaseTo(tg.x, tg.z, B.speed, dt);
      this.bob = Math.abs(Math.sin(this.t * 7)) * m(5);
      if (dist(this, tg) < B.slamRange && this.cd <= 0) {
        this.state = "windup";
        this.t = 0;
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, m(1200));
      const k = Math.min(1, this.t / B.windup);
      this.y = Math.sin(k * Math.PI * 0.5) * m(30);
      this.sx = 1 - 0.1 * k;
      this.sy = 1 + 0.12 * k;
      this.warn = k > 0.6 ? this.flicker() : null;
      if (this.t >= B.windup) {
        this.warn = null;
        this.y = 0;
        this.state = "act";
        this.t = 0;
        this.slam();
      }
    } else if (this.state === "act" || this.state === "recover") {
      this.state = "recover";
      this.friction(dt, m(2000));
      this.sx = 1.2 - Math.min(0.2, this.t);
      this.sy = 0.8 + Math.min(0.2, this.t);
      if (this.t >= B.recover) {
        this.state = "chase";
        this.t = 0;
        this.cd = simRand(0.8, 1.6);
      }
    }
  }

  /** Radius of the brute's slam on the ground (a true circle in 3D; see ELLIPSE_TO_CIRCLE). */
  static readonly SLAM_RADIUS = TUNE.enemy.brute.slamRadius * ELLIPSE_TO_CIRCLE;

  private slam() {
    const B = TUNE.enemy.brute;
    const R = Enemy.SLAM_RADIUS;
    const fx = this.world.fx;
    fx.ring(this.x, this.z, R, COLOR.ember, 340, 14);
    fx.snow(this.x, this.z, 30);
    fx.ember(this.x, this.z, 12);
    fx.shake(240, 0.014);
    sfx.slam();
    const inside = (a: Actor) => dist(a, this) <= R;
    const c = this.world.cub;
    for (const p of this.world.players) if (!p.dead && inside(p)) this.world.hurtPlayer(p, B.dmg, this, B.kb);
    if (!c.down && inside(c)) this.world.hurtCub(B.dmg, this, B.kb);
  }
}

import Phaser from "phaser";
import { COLOR, TUNE } from "../config";
import { dist, norm, rand, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import { Actor, type HitSource, type World } from "./Actor";

export type EnemyKind = "imp" | "archer" | "brute" | "boss";
type EState = "spawn" | "chase" | "windup" | "act" | "recover" | "stagger" | "dying";

const SCALE: Record<EnemyKind, number> = { imp: 0.8, archer: 0.85, brute: 0.85, boss: 1 };
/** Sources strong enough to stagger a poised enemy (the Brute). */
const BREAKS_POISE: HitSource[] = ["heavy", "slam", "toss", "reflect"];

export class Enemy extends Actor {
  state: EState = "spawn";
  protected t = 0;
  protected cd = rand(0.4, 1.2);
  protected lockDir: Vec = { x: 1, y: 0 };
  protected lockPoint: Vec = { x: 0, y: 0 };
  protected dealt = false;
  private strafe = Math.random() < 0.5 ? 1 : -1;
  protected tele: Phaser.GameObjects.Graphics;
  poise: boolean;

  constructor(
    world: World,
    readonly kind: EnemyKind,
    x: number,
    y: number,
  ) {
    const d = TUNE.enemy[kind];
    super(world, kind, x, y, d.radius, d.hp, SCALE[kind]);
    this.mass = d.mass;
    this.poise = kind === "brute";
    this.tele = world.stage.add.graphics();
    // Cursed things glow ember from underneath, so they read against the ice.
    this.shadow.setFillStyle(COLOR.ember, 0.5);
    this.solid = false;
    this.sy = 0;
  }

  get targetable() {
    return this.state !== "spawn" && this.state !== "dying" && !this.dead;
  }

  /** Who to go after: Lofi, unless the Cub is much closer. */
  private pickTarget(): Actor {
    const p = this.world.player;
    const c = this.world.cub;
    if (!c.down && dist(this, c) < dist(this, p) * 0.55) return c;
    return p;
  }

  onHit(dmg: number, dir: Vec, kb: number, source: HitSource) {
    if (!this.targetable) return;
    this.hp -= dmg;
    const k = this.poise && !BREAKS_POISE.includes(source) ? 0.15 : 1;
    this.vx += (dir.x * kb * k) / this.mass;
    this.vy += (dir.y * kb * k) / this.mass;
    this.flash = 0.09;
    if (this.hp <= 0) {
      this.state = "dying";
      this.t = 0;
      this.tele.clear();
      this.warn = null;
      return;
    }
    if (!this.poise || BREAKS_POISE.includes(source)) {
      // Interrupts wind-ups: hitting first is always rewarded.
      this.state = "stagger";
      this.t = 0;
      this.warn = null;
      this.tele.clear();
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
        this.friction(dt, 1500);
        this.sx = this.sy = Math.max(0.01, 1 - this.t / 0.18);
        this.integrate(dt);
        if (this.t >= 0.18 && !this.dead) {
          this.dead = true;
          const fx = this.world.fx;
          fx.ember(this.x, this.y - 20, this.kind === "brute" ? 34 : 16);
          fx.ice(this.x, this.y - 20, this.kind === "brute" ? 16 : 8);
          fx.ring(this.x, this.y, this.r * 2.4, COLOR.ember, 260, 8);
          if (this.kind === "brute") fx.shake(220, 0.012);
          sfx.shatter();
        }
        return;
      case "stagger":
        this.friction(dt, 1400);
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
        else this.updateBrute(dt);
    }
    this.integrate(dt);
  }

  protected chaseTo(tx: number, ty: number, speed: number, dt: number) {
    const d = norm(tx - this.x, ty - this.y);
    const k = Math.min(1, dt * 6);
    this.vx += (d.x * speed - this.vx) * k;
    this.vy += (d.y * speed - this.vy) * k;
    if (Math.abs(d.x) > 0.2) this.facing = d.x < 0 ? -1 : 1;
    this.bob = Math.abs(Math.sin(this.t * 14)) * 4;
  }

  protected flicker() {
    return Math.floor(this.t * 18) % 2 === 0 ? COLOR.ember : null;
  }

  // Imp: rushes in, telegraphs, lunges.
  private updateImp(dt: number) {
    const I = TUNE.enemy.imp;
    const tg = this.pickTarget();
    if (this.state === "chase") {
      this.chaseTo(tg.x, tg.y, I.speed, dt);
      if (dist(this, tg) < I.lungeRange && this.cd <= 0) {
        this.state = "windup";
        this.t = 0;
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, 1600);
      this.warn = this.flicker();
      this.sx = 1.15;
      this.sy = 0.85;
      if (this.t < I.windup * 0.75) {
        this.lockDir = norm(tg.x - this.x, tg.y - this.y);
        this.facing = this.lockDir.x < 0 ? -1 : 1;
      }
      if (this.t >= I.windup) {
        this.state = "act";
        this.t = 0;
        this.dealt = false;
        this.warn = null;
      }
    } else if (this.state === "act") {
      this.vx = this.lockDir.x * I.lungeSpeed;
      this.vy = this.lockDir.y * I.lungeSpeed;
      this.sx = 0.85;
      this.sy = 1.15;
      if (!this.dealt) {
        const p = this.world.player;
        const c = this.world.cub;
        if (dist(this, p) < this.r + p.r + 8 && !p.invulnerable) {
          this.world.hurtPlayer(I.dmg, this, 380);
          this.dealt = true;
        } else if (!c.down && dist(this, c) < this.r + c.r + 8) {
          this.world.hurtCub(I.dmg, this, 300);
          this.dealt = true;
        }
      }
      if (this.t >= I.lungeTime) {
        this.state = "recover";
        this.t = 0;
      }
    } else if (this.state === "recover") {
      this.friction(dt, 1800);
      this.sx = this.sy = 1;
      if (this.t >= I.recover) {
        this.state = "chase";
        this.cd = rand(0.3, 0.9);
      }
    }
  }

  // Archer: keeps its distance, draws a line, fires a shard.
  private updateArcher(dt: number) {
    const A = TUNE.enemy.archer;
    const p = this.world.player;
    const d = dist(this, p);
    if (this.state === "chase") {
      const away = norm(this.x - p.x, this.y - p.y);
      if (d < A.keepMin) this.chaseTo(this.x + away.x * 100, this.y + away.y * 100, A.speed, dt);
      else if (d > A.keepMax) this.chaseTo(p.x, p.y, A.speed, dt);
      else {
        if (Math.random() < dt * 0.4) this.strafe *= -1;
        this.chaseTo(this.x - away.y * 100 * this.strafe, this.y + away.x * 100 * this.strafe, A.speed * 0.6, dt);
        this.facing = p.x < this.x ? -1 : 1;
      }
      if (this.cd <= 0 && d < A.keepMax + 200 && !p.dead) {
        this.state = "windup";
        this.t = 0;
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, 1600);
      this.warn = this.t > A.windup * 0.6 ? this.flicker() : null;
      if (this.t < A.windup * 0.7) {
        this.lockPoint = { x: p.x, y: p.y };
        this.facing = p.x < this.x ? -1 : 1;
      }
      const k = this.t / A.windup;
      const from = { x: this.x, y: this.y - 40 };
      const dir = norm(this.lockPoint.x - from.x, this.lockPoint.y - (from.y + 20));
      this.tele.clear();
      this.tele.lineStyle(2 + k * 6, COLOR.ember, 0.25 + k * 0.6);
      this.tele.lineBetween(from.x, from.y, from.x + dir.x * 900, from.y + dir.y * 900);
      this.tele.setDepth(this.y + 1);
      if (this.t >= A.windup) {
        this.tele.clear();
        this.warn = null;
        this.world.fireShard(from.x, from.y, dir);
        this.state = "recover";
        this.t = 0;
        this.vx -= dir.x * 120;
        this.vy -= dir.y * 120;
      }
    } else if (this.state === "recover") {
      this.friction(dt, 1400);
      if (this.t > 0.4) {
        this.state = "chase";
        this.cd = A.cd + rand(-0.4, 0.4);
      }
    }
  }

  // Brute: slow, poised, giant telegraphed slam.
  private updateBrute(dt: number) {
    const B = TUNE.enemy.brute;
    const tg = this.pickTarget();
    if (this.state === "chase") {
      this.chaseTo(tg.x, tg.y, B.speed, dt);
      this.bob = Math.abs(Math.sin(this.t * 7)) * 5;
      if (dist(this, tg) < B.slamRange && this.cd <= 0) {
        this.state = "windup";
        this.t = 0;
        sfx.telegraph();
      }
    } else if (this.state === "windup") {
      this.friction(dt, 1200);
      const k = Math.min(1, this.t / B.windup);
      this.z = Math.sin(k * Math.PI * 0.5) * 30;
      this.sx = 1 - 0.1 * k;
      this.sy = 1 + 0.12 * k;
      this.warn = k > 0.6 ? this.flicker() : null;
      this.tele.clear();
      this.tele.fillStyle(COLOR.ember, 0.12 + 0.18 * k);
      this.tele.fillEllipse(this.x, this.y + 10, B.slamRadius * 2 * k, B.slamRadius * 1.2 * k);
      this.tele.lineStyle(4, COLOR.ember, 0.8);
      this.tele.strokeEllipse(this.x, this.y + 10, B.slamRadius * 2, B.slamRadius * 1.2);
      this.tele.setDepth(this.y - 400);
      if (this.t >= B.windup) {
        this.tele.clear();
        this.warn = null;
        this.z = 0;
        this.state = "act";
        this.t = 0;
        this.slam();
      }
    } else if (this.state === "act" || this.state === "recover") {
      this.state = "recover";
      this.friction(dt, 2000);
      this.sx = 1.2 - Math.min(0.2, this.t);
      this.sy = 0.8 + Math.min(0.2, this.t);
      if (this.t >= B.recover) {
        this.state = "chase";
        this.t = 0;
        this.cd = rand(0.8, 1.6);
      }
    }
  }

  private slam() {
    const B = TUNE.enemy.brute;
    const fx = this.world.fx;
    fx.ring(this.x, this.y + 10, B.slamRadius, COLOR.ember, 340, 14);
    fx.snow(this.x, this.y, 30);
    fx.ember(this.x, this.y, 12);
    fx.shake(240, 0.014);
    sfx.slam();
    const inside = (a: Actor) => {
      const dx = (a.x - this.x) / B.slamRadius;
      const dy = (a.y - (this.y + 10)) / (B.slamRadius * 0.6);
      return dx * dx + dy * dy <= 1;
    };
    const p = this.world.player;
    const c = this.world.cub;
    if (inside(p)) this.world.hurtPlayer(B.dmg, this, B.kb);
    if (!c.down && inside(c)) this.world.hurtCub(B.dmg, this, B.kb);
  }

  destroy() {
    this.tele.destroy();
    super.destroy();
  }
}

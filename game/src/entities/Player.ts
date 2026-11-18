import { ARENA, COLOR, TUNE } from "../config";
import type { Actions } from "../core/Input";
import { clamp, norm, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import { Actor, type World } from "./Actor";
import type { Enemy } from "./Enemy";

type PState = "free" | "attack" | "heavy" | "dodge" | "grabbed" | "tossed" | "land" | "hurt" | "dead";
type Phase = "windup" | "active" | "recover";

const P = TUNE.player;

/** Lofi: the hero. */
export class Player extends Actor {
  state: PState = "free";
  private t = 0;
  iframes = 0;
  private dodgeCd = 0;
  private combo = 0;
  private phase: Phase = "windup";
  private swingDir: Vec = { x: 1, y: 0 };
  private hitSet = new Set<Enemy>();
  private bufLight = 0;
  private bufHeavy = 0;
  private bufDodge = 0;
  private dodgeDir: Vec = { x: 1, y: 0 };
  private ghostT = 0;
  private tossFrom: Vec = { x: 0, y: 0 };
  private tossTo: Vec = { x: 0, y: 0 };
  lastMove: Vec = { x: 1, y: 0 };
  moveInput: Vec = { x: 0, y: 0 };

  constructor(world: World, x: number, y: number) {
    super(world, "lofi", x, y, P.radius, P.hp, 0.8);
  }

  get invulnerable() {
    return this.iframes > 0 || this.state === "tossed" || this.state === "grabbed" || this.state === "dead";
  }

  /** True when the Yeti is allowed to grab Lofi for a toss. */
  get tossable() {
    return this.state === "free" || this.state === "dodge" || (this.state === "attack" && this.phase === "recover") || this.state === "land";
  }

  update(dt: number, a: Actions) {
    this.t += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.bufLight = a.light ? P.bufferWindow : Math.max(0, this.bufLight - dt);
    this.bufHeavy = a.heavy ? P.bufferWindow : Math.max(0, this.bufHeavy - dt);
    this.bufDodge = a.dodge ? P.bufferWindow : Math.max(0, this.bufDodge - dt);
    this.moveInput = a.move;
    if (Math.hypot(a.move.x, a.move.y) > 0.2) this.lastMove = norm(a.move.x, a.move.y);

    switch (this.state) {
      case "free":
        this.updateFree(dt, a);
        break;
      case "attack":
        this.updateAttack(dt);
        break;
      case "heavy":
        this.updateHeavy(dt);
        break;
      case "dodge":
        this.updateDodge(dt);
        break;
      case "grabbed":
        this.friction(dt, 4000);
        this.sy = 1.15;
        this.sx = 0.9;
        break;
      case "tossed":
        this.updateTossed(dt);
        break;
      case "land":
        this.friction(dt, P.friction);
        this.sx = 1 + 0.25 * Math.max(0, 1 - this.t / 0.18);
        this.sy = 1 - 0.2 * Math.max(0, 1 - this.t / 0.18);
        if (this.t > 0.18) this.toFree();
        else this.tryCancel();
        break;
      case "hurt":
        this.friction(dt, P.friction * 0.7);
        if (this.t > 0.2) this.toFree();
        break;
      case "dead":
        this.friction(dt, P.friction);
        this.rot = Math.min(Math.PI / 2, this.rot + dt * 8) * this.facing;
        break;
    }
    if (this.state !== "tossed") this.integrate(dt);
  }

  private toFree() {
    this.state = "free";
    this.t = 0;
    this.rot = 0;
    this.z = 0;
    this.combo = 0;
  }

  /** Dodge / attack inputs that can interrupt recovery frames. */
  private tryCancel(): boolean {
    if (this.bufDodge > 0 && this.dodgeCd <= 0) {
      this.startDodge();
      return true;
    }
    if (this.bufHeavy > 0) {
      this.startHeavy();
      return true;
    }
    if (this.bufLight > 0) {
      this.startSwing(0);
      return true;
    }
    return false;
  }

  private updateFree(dt: number, a: Actions) {
    const tx = a.move.x * P.speed;
    const ty = a.move.y * P.speed;
    const moving = Math.hypot(a.move.x, a.move.y) > 0.1;
    if (moving) {
      const dx = tx - this.vx;
      const dy = ty - this.vy;
      const dl = Math.hypot(dx, dy);
      const step = Math.min(dl, P.accel * dt);
      if (dl > 0) {
        this.vx += (dx / dl) * step;
        this.vy += (dy / dl) * step;
      }
    } else this.friction(dt, P.friction);

    const aim = this.world.aimDir();
    if (Math.abs(aim.x) > 0.15) this.facing = aim.x < 0 ? -1 : 1;

    const sp = Math.hypot(this.vx, this.vy) / P.speed;
    this.bob = sp > 0.1 ? Math.abs(Math.sin(this.t * 15)) * 6 * sp : 0;
    this.sx = 1 + Math.sin(this.t * 3) * 0.015;
    this.sy = 1 - Math.sin(this.t * 3) * 0.015;
    this.rot = this.vx / P.speed * 0.08;
    this.tryCancel();
  }

  private startSwing(i: number) {
    this.state = "attack";
    this.combo = i;
    this.phase = "windup";
    this.t = 0;
    this.bufLight = 0;
    this.hitSet.clear();
    this.swingDir = this.world.aimDir();
    if (Math.abs(this.swingDir.x) > 0.1) this.facing = this.swingDir.x < 0 ? -1 : 1;
    sfx.swing(i === 2);
  }

  private updateAttack(dt: number) {
    const d = TUNE.light[this.combo];
    this.bob = 0;
    if (this.phase === "windup") {
      this.vx = this.swingDir.x * d.lunge;
      this.vy = this.swingDir.y * d.lunge;
      this.sx = 0.92;
      this.sy = 1.08;
      if (this.t >= d.windup) {
        this.phase = "active";
        this.t = 0;
        const reachX = this.x + this.swingDir.x * 16;
        const reachY = this.y + this.swingDir.y * 16;
        this.world.fx.slash(this.x + this.swingDir.x * 34, this.y - 30 + this.swingDir.y * 26, Math.atan2(this.swingDir.y, this.swingDir.x), d.scale, this.combo === 1);
        const hits = this.world.strike({ x: reachX, y: reachY, dir: this.swingDir, arc: d.arc, reach: d.reach, dmg: d.dmg, kb: d.kb, source: "lofi", hitSet: this.hitSet, reflect: true });
        if (hits > 0) {
          this.world.fx.freeze(this.combo === 2 ? 0.075 : 0.045);
          this.world.controls.rumble(80, 0.4, this.combo === 2 ? 0.5 : 0.2);
        }
      }
    } else if (this.phase === "active") {
      this.friction(dt, P.friction * 2);
      this.sx = 1.1;
      this.sy = 0.92;
      if (this.t >= d.active) {
        this.phase = "recover";
        this.t = 0;
      }
    } else {
      this.friction(dt, P.friction * 1.5);
      this.sx = this.sy = 1;
      if (this.t > 0.03 && this.bufLight > 0 && this.combo < 2) {
        this.startSwing(this.combo + 1);
        return;
      }
      if (this.bufDodge > 0 && this.dodgeCd <= 0) {
        this.startDodge();
        return;
      }
      if (this.bufHeavy > 0 && this.t > 0.05) {
        this.startHeavy();
        return;
      }
      if (this.t >= d.recover) this.toFree();
    }
  }

  private startHeavy() {
    this.state = "heavy";
    this.phase = "windup";
    this.t = 0;
    this.bufHeavy = 0;
    this.swingDir = this.world.aimDir();
    if (Math.abs(this.swingDir.x) > 0.1) this.facing = this.swingDir.x < 0 ? -1 : 1;
  }

  private updateHeavy(dt: number) {
    const h = TUNE.heavy;
    this.friction(dt, P.friction * 2);
    if (this.phase === "windup") {
      const k = this.t / h.windup;
      this.sx = 1 + 0.18 * k;
      this.sy = 1 - 0.2 * k;
      this.z = Math.sin(k * Math.PI) * 26;
      this.warn = Math.floor(this.t * 30) % 2 === 0 ? COLOR.gold : null;
      if (this.bufDodge > 0 && this.dodgeCd <= 0) {
        this.warn = null;
        this.z = 0;
        this.startDodge();
        return;
      }
      if (this.t >= h.windup) {
        this.warn = null;
        this.z = 0;
        this.phase = "recover";
        this.t = 0;
        const px = this.x + this.swingDir.x * h.offset;
        const py = this.y + this.swingDir.y * h.offset;
        this.world.strike({ x: px, y: py, reach: h.radius, dmg: h.dmg, kb: h.kb, source: "heavy" });
        const fx = this.world.fx;
        fx.ring(px, py, h.radius, COLOR.snow, 300, 12);
        fx.snow(px, py, 26);
        fx.ice(px, py, 10);
        fx.shake(170, 0.009);
        fx.freeze(h.hitstop);
        this.world.controls.rumble(180, 0.6, 0.9);
        sfx.slam();
      }
    } else {
      this.sx = 1.12 - 0.12 * Math.min(1, this.t / 0.15);
      this.sy = 0.88 + 0.12 * Math.min(1, this.t / 0.15);
      if (this.t > 0.12 && this.tryCancel()) return;
      if (this.t >= h.recover) this.toFree();
    }
  }

  private startDodge() {
    this.state = "dodge";
    this.t = 0;
    this.bufDodge = 0;
    this.warn = null;
    this.z = 0;
    const m = this.moveInput;
    this.dodgeDir = Math.hypot(m.x, m.y) > 0.2 ? norm(m.x, m.y) : { x: this.facing, y: 0 };
    if (Math.abs(this.dodgeDir.x) > 0.1) this.facing = this.dodgeDir.x < 0 ? -1 : 1;
    this.iframes = P.dodgeIframes;
    this.world.fx.puff(this.x, this.y + 10, 8);
    sfx.dodge();
  }

  private updateDodge(dt: number) {
    const k = this.t / P.dodgeTime;
    const sp = P.dodgeSpeed * (1 - 0.65 * k * k);
    this.vx = this.dodgeDir.x * sp;
    this.vy = this.dodgeDir.y * sp;
    this.rot = this.facing * Math.PI * 2 * Math.min(1, k);
    this.sx = 0.9;
    this.sy = 0.9;
    this.bob = 0;
    this.ghostT -= dt;
    if (this.ghostT <= 0) {
      this.ghostT = 0.035;
      this.world.fx.ghost(this.sprite);
    }
    if (this.t >= P.dodgeTime) {
      this.dodgeCd = P.dodgeCd;
      this.toFree();
      this.world.fx.puff(this.x, this.y + 10, 4);
      // A buffered attack right out of a roll feels great.
      if (this.bufLight > 0) this.startSwing(0);
      else if (this.bufHeavy > 0) this.startHeavy();
    }
  }

  /** The Yeti has grabbed Lofi. */
  beginGrab() {
    this.state = "grabbed";
    this.t = 0;
    this.warn = null;
    this.vx = this.vy = 0;
  }

  /** Launch along `dir`. */
  beginToss(dir: Vec) {
    const T = TUNE.toss;
    this.state = "tossed";
    this.t = 0;
    this.tossFrom = { x: this.x, y: this.y };
    const m = ARENA.margin;
    this.tossTo = {
      x: clamp(this.x + dir.x * T.dist, m, ARENA.w - m),
      y: clamp(this.y + dir.y * T.dist, m + 40, ARENA.h - m),
    };
    if (Math.abs(dir.x) > 0.1) this.facing = dir.x < 0 ? -1 : 1;
    this.hitSet.clear();
    sfx.toss();
  }

  private updateTossed(dt: number) {
    const T = TUNE.toss;
    const k = Math.min(1, this.t / T.time);
    const p = 1 - (1 - k) * (1 - k); // fast launch, slows into the slam
    this.x = this.tossFrom.x + (this.tossTo.x - this.tossFrom.x) * p;
    this.y = this.tossFrom.y + (this.tossTo.y - this.tossFrom.y) * p;
    this.z = 4 * T.height * k * (1 - k);
    this.rot = this.facing * k * Math.PI * 4;
    this.sx = this.sy = 1;
    this.ghostT -= dt;
    if (this.ghostT <= 0) {
      this.ghostT = 0.03;
      this.world.fx.ghost(this.sprite, COLOR.gold);
    }
    // Cannonball: hurt anything we fly through.
    this.world.strike({ x: this.x, y: this.y, reach: this.r + 34, dmg: T.pathDmg, kb: 380, source: "toss", hitSet: this.hitSet });
    if (k >= 1) {
      this.z = 0;
      this.rot = 0;
      this.state = "land";
      this.t = 0;
      this.vx = this.vy = 0;
      this.world.strike({ x: this.x, y: this.y, reach: T.slamRadius, dmg: T.slamDmg, kb: T.kb, source: "slam" });
      const fx = this.world.fx;
      fx.ring(this.x, this.y, T.slamRadius, COLOR.gold, 380, 14);
      fx.ring(this.x, this.y, T.slamRadius * 0.6, COLOR.snow, 260, 10);
      fx.snow(this.x, this.y, 40);
      fx.ice(this.x, this.y, 16);
      fx.shake(260, 0.016);
      fx.freeze(T.hitstop);
      this.iframes = 0.25;
      this.world.controls.rumble(260, 0.8, 1);
      sfx.slam();
    }
  }

  hurt(dmg: number, from: Vec, kb: number) {
    if (this.invulnerable) return false;
    this.hp = Math.max(0, this.hp - dmg);
    const d = norm(this.x - from.x, this.y - from.y);
    this.vx = d.x * kb;
    this.vy = d.y * kb;
    this.flash = 0.1;
    this.warn = null;
    this.z = 0;
    this.iframes = P.hurtIframes;
    this.t = 0;
    if (this.hp <= 0) {
      this.state = "dead";
      this.dead = true;
    } else this.state = "hurt";
    return true;
  }

  draw() {
    // Blink while invulnerable after being hurt.
    super.draw();
    const blinking = this.iframes > 0 && (this.state === "free" || this.state === "hurt") && Math.floor(this.iframes * 20) % 2 === 0;
    this.sprite.setAlpha(blinking ? 0.45 : 1);
  }
}

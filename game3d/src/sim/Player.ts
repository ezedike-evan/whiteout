// Port of game/src/entities/Player.ts. Same state machine, same numbers (in meters).

import { COLOR, HIT_FLASH, m, TUNE } from "../config";
import type { Actions } from "../core/Input";
import { clamp, dirOf, norm, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import { BOUNDS } from "../world/layout";
import { Actor } from "./Actor";
import type { Enemy } from "./Enemy";
import type { PlayerState, PlayerView, SwingPhase } from "./views";
import type { World } from "./World";

const P = TUNE.player;

/** Height of Lofi's chest: where slashes and after-images are drawn. */
const CHEST = 0.7;
/** How fast Lofi turns to face where they run (radians per second). 3D only. */
const TURN = 16;

/** Lofi: the hero. */
export class Player extends Actor implements PlayerView {
  state: PlayerState = "free";
  t = 0;
  iframes = 0;
  private dodgeCd = 0;
  combo = 0;
  phase: SwingPhase = "windup";
  swingDir: Vec = { x: 0, z: -1 };
  private hitSet = new Set<Enemy>();
  private bufLight = 0;
  private bufHeavy = 0;
  private bufDodge = 0;
  dodgeDir: Vec = { x: 0, z: -1 };
  private ghostT = 0;
  private tossFrom: Vec = { x: 0, z: 0 };
  private tossTo: Vec = { x: 0, z: 0 };
  lastMove: Vec = { x: 0, z: -1 };
  moveInput: Vec = { x: 0, z: 0 };
  /** This Lofi's lock-on target (3D). */
  lock: Enemy | null = null;
  /** Enemies already visited in the current lock-on cycle. */
  readonly lockSeen = new Set<Enemy>();
  /** 2-player mode: 0..1 progress of the partner standing close to revive this Lofi. */
  reviveK = 0;

  /** `index`: 0 = P1, 1 = P2. */
  constructor(
    world: World,
    x: number,
    z: number,
    readonly index = 0,
  ) {
    super(world, x, z, P.radius, P.hp);
  }

  /** Back on their feet (2-player revive) with `frac` of full health and a moment of safety. */
  revive(frac: number) {
    this.dead = false;
    this.state = "free";
    this.t = 0;
    this.y = 0;
    this.combo = 0;
    this.vx = this.vz = 0;
    this.hp = Math.max(1, Math.round(this.maxHp * frac));
    this.iframes = 1.5;
    this.reviveK = 0;
    this.flash = HIT_FLASH;
  }

  get invulnerable() {
    return this.iframes > 0 || this.state === "tossed" || this.state === "grabbed" || this.state === "dead";
  }

  /** True when the Yeti is allowed to grab Lofi for a toss. */
  get tossable() {
    return this.state === "free" || this.state === "dodge" || (this.state === "attack" && this.phase === "recover") || this.state === "land";
  }

  /** Blink while invulnerable after being hurt (the 2D game drew alpha 0.45 on these frames). */
  get blinking() {
    return this.iframes > 0 && (this.state === "free" || this.state === "hurt") && Math.floor(this.iframes * 20) % 2 === 0;
  }

  get tossK() {
    return this.state === "tossed" ? Math.min(1, this.t / TUNE.toss.time) : 0;
  }

  /** `a.move` is already in world space (camera-relative input turned into ground x / z). */
  update(dt: number, a: Actions) {
    this.t += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.bufLight = a.light ? P.bufferWindow : Math.max(0, this.bufLight - dt);
    this.bufHeavy = a.heavy ? P.bufferWindow : Math.max(0, this.bufHeavy - dt);
    this.bufDodge = a.dodge ? P.bufferWindow : Math.max(0, this.bufDodge - dt);
    this.moveInput = a.move;
    if (Math.hypot(a.move.x, a.move.z) > 0.2) this.lastMove = norm(a.move.x, a.move.z);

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
        this.friction(dt, m(4000));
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
        break;
    }
    if (this.state !== "tossed") this.integrate(dt);
  }

  private toFree() {
    this.state = "free";
    this.t = 0;
    this.y = 0;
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
    const tz = a.move.z * P.speed;
    const moving = Math.hypot(a.move.x, a.move.z) > 0.1;
    if (moving) {
      const dx = tx - this.vx;
      const dz = tz - this.vz;
      const dl = Math.hypot(dx, dz);
      const step = Math.min(dl, P.accel * dt);
      if (dl > 0) {
        this.vx += (dx / dl) * step;
        this.vz += (dz / dl) * step;
      }
    } else this.friction(dt, P.friction);

    // 2D: the sprite flipped toward the aim. 3D: face the camera's way in first-person or the
    // lock-on target; otherwise turn to where Lofi runs.
    const face = this.world.faceDir(this);
    if (face) this.faceToward(face, dt, TURN * 1.5);
    else if (moving) this.faceToward(a.move, dt, TURN);

    const sp = Math.hypot(this.vx, this.vz) / P.speed;
    this.bob = sp > 0.1 ? Math.abs(Math.sin(this.t * 15)) * m(6) * sp : 0;
    this.sx = 1 + Math.sin(this.t * 3) * 0.015;
    this.sy = 1 - Math.sin(this.t * 3) * 0.015;
    this.tryCancel();
  }

  private startSwing(i: number) {
    this.state = "attack";
    this.combo = i;
    this.phase = "windup";
    this.t = 0;
    this.bufLight = 0;
    this.hitSet.clear();
    this.swingDir = this.world.aimDir(this);
    this.faceNow(this.swingDir);
    sfx.swing(i === 2);
  }

  private updateAttack(dt: number) {
    const d = TUNE.light[this.combo];
    this.bob = 0;
    if (this.phase === "windup") {
      this.vx = this.swingDir.x * d.lunge;
      this.vz = this.swingDir.z * d.lunge;
      this.sx = 0.92;
      this.sy = 1.08;
      if (this.t >= d.windup) {
        this.phase = "active";
        this.t = 0;
        const reachX = this.x + this.swingDir.x * m(16);
        const reachZ = this.z + this.swingDir.z * m(16);
        this.world.fx.slash(this.x + this.swingDir.x * m(34), CHEST, this.z + this.swingDir.z * m(34), Math.atan2(this.swingDir.z, this.swingDir.x), d.scale, this.combo === 1);
        const hits = this.world.strike({ x: reachX, z: reachZ, dir: this.swingDir, arc: d.arc, reach: d.reach, dmg: d.dmg, kb: d.kb, source: "lofi", hitSet: this.hitSet, reflect: true });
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
    this.swingDir = this.world.aimDir(this);
    this.faceNow(this.swingDir);
  }

  private updateHeavy(dt: number) {
    const h = TUNE.heavy;
    this.friction(dt, P.friction * 2);
    if (this.phase === "windup") {
      const k = this.t / h.windup;
      this.sx = 1 + 0.18 * k;
      this.sy = 1 - 0.2 * k;
      this.y = Math.sin(k * Math.PI) * m(26);
      this.warn = Math.floor(this.t * 30) % 2 === 0 ? COLOR.gold : null;
      if (this.bufDodge > 0 && this.dodgeCd <= 0) {
        this.warn = null;
        this.y = 0;
        this.startDodge();
        return;
      }
      if (this.t >= h.windup) {
        this.warn = null;
        this.y = 0;
        this.phase = "recover";
        this.t = 0;
        const px = this.x + this.swingDir.x * h.offset;
        const pz = this.z + this.swingDir.z * h.offset;
        this.world.strike({ x: px, z: pz, reach: h.radius, dmg: h.dmg, kb: h.kb, source: "heavy" });
        const fx = this.world.fx;
        fx.ring(px, pz, h.radius, COLOR.snow, 300, 12);
        fx.snow(px, pz, 26);
        fx.ice(px, pz, 10);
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
    this.y = 0;
    const mv = this.moveInput;
    // 2D rolled along the facing when no direction was held; in 3D that is Lofi's heading.
    this.dodgeDir = Math.hypot(mv.x, mv.z) > 0.2 ? norm(mv.x, mv.z) : dirOf(this.heading);
    this.faceNow(this.dodgeDir);
    this.iframes = P.dodgeIframes;
    this.world.fx.puff(this.x, this.z, 8);
    sfx.dodge();
  }

  private updateDodge(dt: number) {
    const k = this.t / P.dodgeTime;
    const sp = P.dodgeSpeed * (1 - 0.65 * k * k);
    this.vx = this.dodgeDir.x * sp;
    this.vz = this.dodgeDir.z * sp;
    this.sx = 0.9;
    this.sy = 0.9;
    this.bob = 0;
    this.ghostT -= dt;
    if (this.ghostT <= 0) {
      this.ghostT = 0.035;
      this.world.fx.ghost(this.x, CHEST, this.z);
    }
    if (this.t >= P.dodgeTime) {
      this.dodgeCd = P.dodgeCd;
      this.toFree();
      this.world.fx.puff(this.x, this.z, 4);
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
    this.vx = this.vz = 0;
  }

  /** Launch along `dir`. */
  beginToss(dir: Vec) {
    const T = TUNE.toss;
    this.state = "tossed";
    this.t = 0;
    this.tossFrom = { x: this.x, z: this.z };
    this.tossTo = {
      x: clamp(this.x + dir.x * T.dist, BOUNDS.minX, BOUNDS.maxX),
      z: clamp(this.z + dir.z * T.dist, BOUNDS.minZ, BOUNDS.maxZ),
    };
    this.faceNow(dir);
    this.hitSet.clear();
    sfx.toss();
  }

  private updateTossed(dt: number) {
    const T = TUNE.toss;
    const k = Math.min(1, this.t / T.time);
    const p = 1 - (1 - k) * (1 - k); // fast launch, slows into the slam
    this.x = this.tossFrom.x + (this.tossTo.x - this.tossFrom.x) * p;
    this.z = this.tossFrom.z + (this.tossTo.z - this.tossFrom.z) * p;
    this.y = 4 * T.height * k * (1 - k);
    this.sx = this.sy = 1;
    this.ghostT -= dt;
    if (this.ghostT <= 0) {
      this.ghostT = 0.03;
      this.world.fx.ghost(this.x, this.y + CHEST, this.z, COLOR.gold);
    }
    // Cannonball: hurt anything we fly through.
    this.world.strike({ x: this.x, z: this.z, reach: this.r + m(34), dmg: T.pathDmg, kb: m(380), source: "toss", hitSet: this.hitSet });
    if (k >= 1) {
      this.y = 0;
      this.state = "land";
      this.t = 0;
      this.vx = this.vz = 0;
      this.world.strike({ x: this.x, z: this.z, reach: T.slamRadius, dmg: T.slamDmg, kb: T.kb, source: "slam" });
      const fx = this.world.fx;
      fx.ring(this.x, this.z, T.slamRadius, COLOR.gold, 380, 14);
      fx.ring(this.x, this.z, T.slamRadius * 0.6, COLOR.snow, 260, 10);
      fx.snow(this.x, this.z, 40);
      fx.ice(this.x, this.z, 16);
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
    const d = norm(this.x - from.x, this.z - from.z);
    this.vx = d.x * kb;
    this.vz = d.z * kb;
    this.flash = HIT_FLASH;
    this.warn = null;
    this.y = 0;
    this.iframes = P.hurtIframes;
    this.t = 0;
    if (this.hp <= 0) {
      this.state = "dead";
      this.dead = true;
    } else this.state = "hurt";
    return true;
  }
}

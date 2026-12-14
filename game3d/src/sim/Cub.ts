// Port of game/src/entities/Cub.ts. Same orders, same numbers (in meters), same lines.

import { COLOR, CSS, HIT_FLASH, m, TUNE } from "../config";
import type { LabelHandle } from "../core/Fx";
import { dirOf, dist, norm, type Vec, simPick } from "../core/math";
import { sfx } from "../core/Sfx";
import { Actor } from "./Actor";
import type { Enemy } from "./Enemy";
import type { Player } from "./Player";
import type { CubState, CubView, Order } from "./views";
import type { World } from "./World";

export type { Order } from "./views";
export const ORDERS: Order[] = ["attack", "guard", "follow"];
export const ORDER_LABEL: Record<Order, string> = { attack: "ATTACK", guard: "GUARD", follow: "FOLLOW" };

const C = TUNE.cub;

export const LINES = {
  attack: ["On it!", "Let me at 'em!", "Smash time!"],
  guard: ["Got your back.", "Nobody touches you.", "Staying close."],
  follow: ["Right behind you.", "Lead the way.", "Following!"],
  toss: ["Up you go!", "YEET!", "Fly, Lofi!"],
  heal: ["Heal up!", "Stand in the glow!", "Patch up here!"],
  rescue: ["Hang on, I'm coming!", "I've got you!", "Don't move, Lofi!"],
  lift: ["Up you get!", "Breathe, Lofi!", "Not today!"],
  revive: ["I'm back!", "Ow. Okay. Back in it."],
  lowHp: ["Hang on, Lofi!", "Careful!"],
  down: ["Ugh..."],
  broken: ["NOW, LOFI! HIT IT!", "It's wide open!", "Get it while it's down!"],
  boss: ["That thing is HUGE.", "Big hits break it, Lofi!", "Throw me... I mean, I throw YOU!"],
} as const;

/** Speech bubbles float this high above the Cub's feet (2D: 70 px above its ground point). */
const BUBBLE_H = m(70) + 0.25;
/** Turn rate while moving (radians per second). 3D only. */
const TURN = 14;

/**
 * The basic Yeti Cub: free companion with 3 fixed orders.
 * (Owned Mystic Yetis get plain-language orders, trait powers and memory.)
 */
export class Cub extends Actor implements CubView {
  order: Order = "attack";
  state: CubState = "move";
  t = 0;
  private atkCd = 0;
  tossCd = 0;
  /** Seconds until the healing circle is ready again (0 = ready). */
  healCd = 0;
  reviveT = 0;
  /** Brief hit immunity so multi-hit attacks (spike lines) can't shred it in one go. */
  private hurtCd = 0;
  private target: Enemy | null = null;
  private hitSet = new Set<Enemy>();
  swung = false;
  private warnedLow = false;
  private sayCd = 0;
  private bubble: LabelHandle | null = null;
  barkTick = 0;

  constructor(world: World, x: number, z: number) {
    super(world, x, z, C.radius, C.hp);
  }

  get down() {
    return this.state === "down";
  }

  /** Whether the Yeti can throw this Lofi right now (default: the one it stays with). */
  canToss(p: Player = this.world.lead) {
    return !this.down && this.tossCd <= 0 && p.tossable;
  }

  bark(kind: keyof typeof LINES, force = false) {
    if (!force && this.sayCd > 0) return;
    this.say(simPick(LINES[kind]), kind === "down" ? CSS.ice : CSS.gold);
  }

  /** Show a speech bubble. (Text only: speech was tried in 2D and removed.) */
  say(line: string, color: string = CSS.gold) {
    this.sayCd = 2.2;
    this.bubble?.remove();
    // The bubble follows the Cub.
    this.bubble = this.world.fx.say(() => ({ x: this.x, y: this.y + BUBBLE_H, z: this.z }), line, color, Math.max(1100, line.length * 55));
    this.barkTick++;
    sfx.bark();
  }

  cycleOrder() {
    this.setOrder(ORDERS[(ORDERS.indexOf(this.order) + 1) % ORDERS.length]);
  }

  setOrder(o: Order) {
    this.order = o;
    this.target = null;
    if (!this.down) this.bark(o, true);
  }

  /** Grab this Lofi and throw them along `dir`. Returns false if not possible right now. */
  tryToss(dir: Vec, p: Player = this.world.player): boolean {
    if (!this.canToss(p)) return false;
    // Snap behind Lofi with a dash trail so the grab reads instantly.
    const fromX = this.x;
    const fromZ = this.z;
    this.x = p.x - dir.x * m(42);
    this.z = p.z - dir.z * m(42);
    const fx = this.world.fx;
    for (let i = 1; i <= 4; i++) {
      const k = i / 5;
      fx.ghost(fromX + (this.x - fromX) * k, 0.45, fromZ + (this.z - fromZ) * k, COLOR.gold, 0.7);
    }
    this.snap();
    this.faceNow(dir);
    this.pHeading = this.heading;
    this.vx = this.vz = 0;
    this.state = "throw";
    this.t = 0;
    this.tossCd = TUNE.toss.cd;
    p.beginGrab();
    this.world.after(TUNE.toss.grab, () => {
      if (p.state === "grabbed") p.beginToss(dir);
    });
    this.bark("toss", true);
    return true;
  }

  /** The Lofi the Cub is running to with a healing circle, or null. */
  healing: Player | null = null;

  /**
   * Who needs the healing circle: a fallen Lofi not already in one (2 players; this ignores the
   * cooldown, a rescue always comes), else the lowest Lofi under TUNE.heal.low once it is ready.
   */
  private pickPatient(): Player | null {
    const w = this.world;
    if (w.allDown) return null;
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of w.players) {
      if (!p.dead || w.inHeal(p.x, p.z)) continue;
      const d = dist(this, p);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (best || this.healCd > 0) return best;
    let low: number = TUNE.heal.low;
    for (const p of w.players) {
      if (p.dead || w.inHeal(p.x, p.z)) continue;
      const k = p.hp / p.maxHp;
      if (k < low) {
        low = k;
        best = p;
      }
    }
    return best;
  }

  /** Still worth running to? (A partner may have revived them, or they healed up meanwhile.) */
  private stillNeeds(p: Player) {
    if (this.world.allDown || this.world.inHeal(p.x, p.z)) return false;
    return p.dead || p.hp / p.maxHp < TUNE.heal.low + 0.15;
  }

  /** Plant the healing circle under this Lofi now. */
  plantFor(p: Player) {
    this.healCd = TUNE.heal.cd;
    this.healing = null;
    this.world.plantHeal(p.x, p.z);
    this.faceNow(norm(p.x - this.x, p.z - this.z));
    this.bark(p.dead ? "lift" : "heal", true);
  }

  hurt(dmg: number, from: Vec, kb: number) {
    if (this.down || this.state === "throw" || this.hurtCd > 0) return false;
    this.hurtCd = 0.45;
    this.hp = Math.max(0, this.hp - dmg);
    const d = norm(this.x - from.x, this.z - from.z);
    this.vx = d.x * kb;
    this.vz = d.z * kb;
    this.flash = HIT_FLASH;
    if (this.hp <= 0) {
      this.state = "down";
      this.reviveT = C.revive;
      this.t = 0;
      this.bark("down", true);
    }
    return true;
  }

  update(dt: number) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.atkCd = Math.max(0, this.atkCd - dt);
    this.tossCd = Math.max(0, this.tossCd - dt);
    this.healCd = Math.max(0, this.healCd - dt);
    this.hurtCd = Math.max(0, this.hurtCd - dt);
    this.sayCd = Math.max(0, this.sayCd - dt);
    // Warn when any Lofi still standing is low.
    let lowest = 1;
    for (const q of this.world.players) if (!q.dead) lowest = Math.min(lowest, q.hp / q.maxHp);
    if (!this.warnedLow && lowest < 0.3) {
      this.warnedLow = true;
      this.bark("lowHp", true);
    }
    if (lowest > 0.5) this.warnedLow = false;

    switch (this.state) {
      case "down": {
        this.friction(dt, m(1800));
        this.sy = 0.8;
        // Standing next to the Cub revives it faster.
        const near = this.world.players.some((q) => !q.dead && dist(this, q) < m(90));
        this.reviveT -= dt * (near ? 2.5 : 1);
        if (this.reviveT <= 0) {
          this.state = "move";
          this.hp = Math.round(this.maxHp * 0.6);
          this.sy = 1;
          this.world.fx.snow(this.x, this.z, 16);
          this.bark("revive", true);
        }
        break;
      }
      case "throw":
        this.friction(dt, m(3000));
        this.sx = 1.15 - Math.min(0.15, this.t);
        this.sy = 0.88 + Math.min(0.12, this.t);
        this.y = Math.max(0, Math.sin(Math.min(1, this.t / 0.3) * Math.PI) * m(16));
        if (this.t > 0.35) {
          this.state = "move";
          this.y = 0;
        }
        break;
      case "attack":
        this.updateAttack(dt);
        break;
      default:
        this.updateMove(dt);
    }
    this.integrate(dt);
  }

  private pickTarget(): Enemy | null {
    const p = this.world.lead;
    const live = this.world.enemies.filter((e) => e.targetable);
    if (this.order === "follow" || live.length === 0) return null;
    if (this.order === "guard") {
      let best: Enemy | null = null;
      let bd: number = C.guardRadius;
      for (const e of live) {
        const d = dist(e, p);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      return best;
    }
    // attack: nearest to the Cub, but don't run off too far from Lofi.
    let best: Enemy | null = null;
    let bd = Infinity;
    for (const e of live) {
      if (dist(e, p) > C.leash) continue;
      const d = dist(e, this);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  private steer(tx: number, tz: number, speed: number, dt: number) {
    const d = norm(tx - this.x, tz - this.z);
    const want = { x: d.x * speed, z: d.z * speed };
    const k = Math.min(1, dt * 10);
    this.vx += (want.x - this.vx) * k;
    this.vz += (want.z - this.vz) * k;
  }

  private updateMove(dt: number) {
    // Healing comes first: run to whoever needs it and plant the circle under them.
    if (this.healing && !this.stillNeeds(this.healing)) this.healing = null;
    if (!this.healing) {
      const who = this.pickPatient();
      if (who) {
        this.healing = who;
        this.target = null;
        this.bark(who.dead ? "rescue" : "lowHp", true);
      }
    }
    const pt = this.healing;
    if (pt) {
      const d = dist(this, pt);
      if (d < m(70)) this.plantFor(pt);
      else {
        this.steer(pt.x, pt.z, C.speed * 1.3, dt);
        this.faceToward({ x: pt.x - this.x, z: pt.z - this.z }, dt, TURN);
        const sp = Math.hypot(this.vx, this.vz) / C.speed;
        this.bob = Math.abs(Math.sin(this.world.now * 18)) * m(5) * sp;
        this.sx = this.sy = 1;
        return;
      }
    }
    const p = this.world.lead;
    if (!this.target || !this.target.targetable || this.t > 0.5) {
      this.target = this.pickTarget();
      this.t = 0;
    }
    const tg = this.target;
    if (tg) {
      const d = dist(this, tg);
      if (d > C.reach + tg.r) this.steer(tg.x, tg.z, C.speed, dt);
      else {
        this.friction(dt, m(2400));
        if (this.atkCd <= 0) {
          this.state = "attack";
          this.t = 0;
          this.hitSet.clear();
          this.swung = false;
        }
      }
      if (d > m(6)) this.faceToward({ x: tg.x - this.x, z: tg.z - this.z }, dt, TURN);
    } else {
      // Heel position: behind and beside Lofi (2D: 70 px behind, 40 px to the side).
      // 3D: on Lofi's LEFT in third-person, because the camera looks over the right shoulder and
      // the Cub would stand in the middle of the view. In first-person: beside and a little ahead
      // on the right, so the Yeti stays in view.
      const aim = this.world.aimDir(p);
      const side = this.order === "guard" ? 0.6 : 1;
      const right = { x: -aim.z, z: aim.x };
      let hx: number;
      let hz: number;
      if (this.world.heelAhead()) {
        // Far enough ahead that it is still in view when it lags behind a running Lofi, and
        // between the two fists rather than hidden behind the right one.
        hx = p.x + aim.x * m(140) * side + right.x * m(48);
        hz = p.z + aim.z * m(140) * side + right.z * m(48);
      } else {
        hx = p.x - aim.x * m(70) * side - right.x * m(40);
        hz = p.z - aim.z * m(70) * side - right.z * m(40);
      }
      const d = Math.hypot(hx - this.x, hz - this.z);
      if (d > m(30)) this.steer(hx, hz, Math.min(C.speed * 1.2, d * 4), dt);
      else this.friction(dt, m(2000));
      if (Math.hypot(this.vx, this.vz) > m(20)) this.faceToward({ x: this.vx, z: this.vz }, dt, TURN);
      else this.faceToward(aim, dt, TURN * 0.5);
    }
    const sp = Math.hypot(this.vx, this.vz) / C.speed;
    this.bob = sp > 0.1 ? Math.abs(Math.sin(this.world.now * 18)) * m(5) * sp : 0;
    this.sx = this.sy = 1;
  }

  private updateAttack(dt: number) {
    const tg = this.target;
    this.bob = 0;
    // Short hop forward, hit, recover.
    if (this.t < 0.08) {
      this.sx = 0.9;
      this.sy = 1.1;
      if (tg) {
        const d = norm(tg.x - this.x, tg.z - this.z);
        this.vx = d.x * m(220);
        this.vz = d.z * m(220);
        this.faceNow(d);
      }
    } else if (!this.swung) {
      this.swung = true;
      const dir = tg ? norm(tg.x - this.x, tg.z - this.z) : dirOf(this.heading);
      this.world.fx.slash(this.x + dir.x * m(22), 0.4, this.z + dir.z * m(22), Math.atan2(dir.z, dir.x), 0.55, this.t > 0.1);
      this.world.strike({ x: this.x, z: this.z, dir, arc: 2.4, reach: C.reach + m(16), dmg: C.dmg, kb: m(160), source: "cub", hitSet: this.hitSet });
      sfx.swing();
    } else {
      this.friction(dt, m(2400));
      this.sx = 1.08;
      this.sy = 0.94;
      if (this.t > 0.26) {
        this.state = "move";
        this.atkCd = C.atkCd;
        this.t = 0;
      }
    }
  }
}

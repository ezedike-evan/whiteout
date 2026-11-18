import type Phaser from "phaser";
import { COLOR, CSS, TUNE } from "../config";
import { dist, norm, pick, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import { Actor, type World } from "./Actor";
import type { Enemy } from "./Enemy";

export type Order = "attack" | "guard" | "follow";
export const ORDERS: Order[] = ["attack", "guard", "follow"];
export const ORDER_LABEL: Record<Order, string> = { attack: "ATTACK", guard: "GUARD", follow: "FOLLOW" };

const C = TUNE.cub;

const LINES = {
  attack: ["On it!", "Let me at 'em!", "Smash time!"],
  guard: ["Got your back.", "Nobody touches you.", "Staying close."],
  follow: ["Right behind you.", "Lead the way.", "Following!"],
  toss: ["Up you go!", "YEET!", "Fly, Lofi!"],
  revive: ["I'm back!", "Ow. Okay. Back in it."],
  lowHp: ["Hang on, Lofi!", "Careful!"],
  down: ["Ugh..."],
  broken: ["NOW, LOFI! HIT IT!", "It's wide open!", "Get it while it's down!"],
  boss: ["That thing is HUGE.", "Big hits break it, Lofi!", "Throw me... I mean, I throw YOU!"],
} as const;

/**
 * The basic Yeti Cub: free companion with 3 fixed orders.
 * (Owned Mystic Yetis get plain-language orders, trait powers and memory.)
 */
export class Cub extends Actor {
  order: Order = "attack";
  state: "move" | "attack" | "throw" | "down" = "move";
  private t = 0;
  private atkCd = 0;
  tossCd = 0;
  reviveT = 0;
  /** Brief hit immunity so multi-hit attacks (spike lines) can't shred it in one go. */
  private hurtCd = 0;
  private target: Enemy | null = null;
  private hitSet = new Set<Enemy>();
  private swung = false;
  private warnedLow = false;
  private sayCd = 0;
  private bubble: Phaser.GameObjects.Text | null = null;

  constructor(world: World, x: number, y: number) {
    super(world, "cub", x, y, C.radius, C.hp, 0.8);
  }

  get down() {
    return this.state === "down";
  }

  get canToss() {
    return !this.down && this.tossCd <= 0 && this.world.player.tossable;
  }

  bark(kind: keyof typeof LINES, force = false) {
    if (!force && this.sayCd > 0) return;
    this.say(pick(LINES[kind]), kind === "down" ? CSS.ice : CSS.gold);
  }

  /** Show a speech bubble and say it out loud. */
  say(line: string, color: string = CSS.gold) {
    this.sayCd = 2.2;
    this.bubble?.destroy();
    this.bubble = this.world.fx.say(this.x, this.y - 70, line, color, Math.max(1100, line.length * 55));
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

  /** Grab Lofi and throw them along `dir`. Returns false if not possible right now. */
  tryToss(dir: Vec): boolean {
    if (!this.canToss) return false;
    const p = this.world.player;
    // Snap behind Lofi with a dash trail so the grab reads instantly.
    const fromX = this.x;
    const fromY = this.y;
    this.x = p.x - dir.x * 42;
    this.y = p.y - dir.y * 42 + 2;
    const fx = this.world.fx;
    for (let i = 1; i <= 4; i++) {
      const k = i / 5;
      this.sprite.setPosition(fromX + (this.x - fromX) * k, fromY + (this.y - fromY) * k);
      fx.ghost(this.sprite, COLOR.gold);
    }
    this.facing = dir.x < 0 ? -1 : 1;
    this.vx = this.vy = 0;
    this.state = "throw";
    this.t = 0;
    this.tossCd = TUNE.toss.cd;
    p.beginGrab();
    this.world.stage.time.delayedCall(TUNE.toss.grab * 1000, () => {
      if (p.state === "grabbed") p.beginToss(dir);
    });
    this.bark("toss", true);
    return true;
  }

  hurt(dmg: number, from: Vec, kb: number) {
    if (this.down || this.state === "throw" || this.hurtCd > 0) return false;
    this.hurtCd = 0.45;
    this.hp = Math.max(0, this.hp - dmg);
    const d = norm(this.x - from.x, this.y - from.y);
    this.vx = d.x * kb;
    this.vy = d.y * kb;
    this.flash = 0.1;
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
    this.hurtCd = Math.max(0, this.hurtCd - dt);
    this.sayCd = Math.max(0, this.sayCd - dt);
    const p = this.world.player;

    if (this.bubble?.active) this.bubble.setPosition(this.x, this.bubble.y);

    if (!this.warnedLow && p.hp > 0 && p.hp < p.maxHp * 0.3) {
      this.warnedLow = true;
      this.bark("lowHp", true);
    }
    if (p.hp > p.maxHp * 0.5) this.warnedLow = false;

    switch (this.state) {
      case "down": {
        this.friction(dt, 1800);
        this.rot = 1.4 * this.facing;
        this.sy = 0.8;
        // Standing next to the Cub revives it faster.
        const near = dist(this, p) < 90 && !p.dead;
        this.reviveT -= dt * (near ? 2.5 : 1);
        if (this.reviveT <= 0) {
          this.state = "move";
          this.hp = Math.round(this.maxHp * 0.6);
          this.rot = 0;
          this.sy = 1;
          this.world.fx.snow(this.x, this.y, 16);
          this.bark("revive", true);
        }
        break;
      }
      case "throw":
        this.friction(dt, 3000);
        this.sx = 1.15 - Math.min(0.15, this.t);
        this.sy = 0.88 + Math.min(0.12, this.t);
        this.z = Math.max(0, Math.sin(Math.min(1, this.t / 0.3) * Math.PI) * 16);
        if (this.t > 0.35) {
          this.state = "move";
          this.z = 0;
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
    const p = this.world.player;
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

  private steer(tx: number, ty: number, speed: number, dt: number) {
    const d = norm(tx - this.x, ty - this.y);
    const want = { x: d.x * speed, y: d.y * speed };
    const k = Math.min(1, dt * 10);
    this.vx += (want.x - this.vx) * k;
    this.vy += (want.y - this.vy) * k;
  }

  private updateMove(dt: number) {
    const p = this.world.player;
    if (!this.target || !this.target.targetable || this.t > 0.5) {
      this.target = this.pickTarget();
      this.t = 0;
    }
    const tg = this.target;
    if (tg) {
      const d = dist(this, tg);
      if (d > C.reach + tg.r) this.steer(tg.x, tg.y, C.speed, dt);
      else {
        this.friction(dt, 2400);
        if (this.atkCd <= 0) {
          this.state = "attack";
          this.t = 0;
          this.hitSet.clear();
          this.swung = false;
        }
      }
      if (Math.abs(tg.x - this.x) > 6) this.facing = tg.x < this.x ? -1 : 1;
    } else {
      // Heel position: behind and beside Lofi.
      const aim = this.world.aimDir();
      const side = this.order === "guard" ? 0.6 : 1;
      const hx = p.x - aim.x * 70 * side - aim.y * 40;
      const hy = p.y - aim.y * 50 * side + aim.x * 30 + 8;
      const d = Math.hypot(hx - this.x, hy - this.y);
      if (d > 30) this.steer(hx, hy, Math.min(C.speed * 1.2, d * 4), dt);
      else this.friction(dt, 2000);
      if (Math.abs(this.vx) > 20) this.facing = this.vx < 0 ? -1 : 1;
    }
    const sp = Math.hypot(this.vx, this.vy) / C.speed;
    this.bob = sp > 0.1 ? Math.abs(Math.sin(this.world.stage.time.now / 1000 * 18)) * 5 * sp : 0;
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
        const d = norm(tg.x - this.x, tg.y - this.y);
        this.vx = d.x * 220;
        this.vy = d.y * 220;
      }
    } else if (!this.swung) {
      this.swung = true;
      const dir = tg ? norm(tg.x - this.x, tg.y - this.y) : { x: this.facing, y: 0 };
      this.world.fx.slash(this.x + dir.x * 22, this.y - 22 + dir.y * 18, Math.atan2(dir.y, dir.x), 0.55, this.t > 0.1);
      this.world.strike({ x: this.x, y: this.y, dir, arc: 2.4, reach: C.reach + 16, dmg: C.dmg, kb: 160, source: "cub", hitSet: this.hitSet });
      sfx.swing();
    } else {
      this.friction(dt, 2400);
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

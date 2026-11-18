import Phaser from "phaser";
import { ARENA, COLOR } from "../config";
import type { Fx } from "../core/Fx";
import type { Input } from "../core/Input";
import type { Vec } from "../core/math";
import type { Cub } from "./Cub";
import type { Enemy, EnemyKind } from "./Enemy";
import type { Player } from "./Player";

export interface Obstacle {
  x: number;
  y: number;
  r: number;
}

export type HitSource = "lofi" | "heavy" | "cub" | "toss" | "slam" | "reflect";

export interface Strike {
  x: number;
  y: number;
  /** Cone direction. Omit for a full circle. */
  dir?: Vec;
  arc?: number;
  reach: number;
  dmg: number;
  kb: number;
  source: HitSource;
  /** Enemies already hit by this attack (one hit per attack). */
  hitSet?: Set<Enemy>;
  /** Swipes knock enemy shards back. */
  reflect?: boolean;
}

/** What entities can ask of the arena. Implemented by ArenaScene. */
export interface World {
  stage: Phaser.Scene;
  fx: Fx;
  controls: Input;
  player: Player;
  cub: Cub;
  enemies: Enemy[];
  obstacles: Obstacle[];
  hitEnemy(e: Enemy, dmg: number, dir: Vec, kb: number, source: HitSource): void;
  /** Resolve an attack against all enemies (and shards). Returns how many enemies were hit. */
  strike(s: Strike): number;
  hurtPlayer(dmg: number, from: Vec, kb: number): void;
  hurtCub(dmg: number, from: Vec, kb: number): void;
  fireShard(x: number, y: number, dir: Vec): void;
  /** Bring in a new enemy mid-fight (telegraphed). */
  summon(kind: EnemyKind, x: number, y: number): void;
  /** Direction Lofi is aiming (stick, mouse, or movement), normalized. */
  aimDir(): Vec;
}

/** Base for anything that walks on the ice: position, velocity, sprite, shadow, flash. */
export abstract class Actor {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  z = 0;
  r: number;
  mass = 1;
  hp: number;
  maxHp: number;
  dead = false;
  facing: 1 | -1 = 1;
  /** Seconds of white hit-flash remaining. */
  flash = 0;
  /** Color to flash while telegraphing, or null. */
  warn: number | null = null;
  sx = 1;
  sy = 1;
  rot = 0;
  bob = 0;
  solid = true;
  readonly sprite: Phaser.GameObjects.Image;
  readonly shadow: Phaser.GameObjects.Ellipse;
  protected baseScale: number;

  constructor(
    protected world: World,
    key: string,
    x: number,
    y: number,
    r: number,
    hp: number,
    scale = 1,
  ) {
    this.x = x;
    this.y = y;
    this.r = r;
    this.hp = this.maxHp = hp;
    this.baseScale = scale;
    const s = world.stage;
    this.shadow = s.add.ellipse(x, y, r * 2.4, r * 0.9, COLOR.night, 0.38);
    this.sprite = s.add.image(x, y, key).setOrigin(0.5, 0.94).setScale(scale);
  }

  /** Integrate velocity and keep inside the arena. */
  protected integrate(dt: number) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const m = ARENA.margin;
    this.x = Phaser.Math.Clamp(this.x, m, ARENA.w - m);
    this.y = Phaser.Math.Clamp(this.y, m + 40, ARENA.h - m);
  }

  protected friction(dt: number, f: number) {
    const sp = Math.hypot(this.vx, this.vy);
    if (sp < 1) {
      this.vx = this.vy = 0;
      return;
    }
    const k = Math.max(0, sp - f * dt) / sp;
    this.vx *= k;
    this.vy *= k;
  }

  draw() {
    const { sprite, shadow } = this;
    const lift = this.z;
    sprite.setPosition(this.x, this.y + this.r * 0.45 - lift - this.bob);
    sprite.setScale(this.baseScale * this.sx * (1 + lift / 600), this.baseScale * this.sy * (1 + lift / 600));
    sprite.setRotation(this.rot);
    sprite.setFlipX(this.facing < 0);
    sprite.setDepth(this.y + (lift > 0 ? 200 : 0));
    const shrink = 1 / (1 + lift / 140);
    shadow.setPosition(this.x, this.y + this.r * 0.45).setScale(shrink).setAlpha(0.38 * shrink).setDepth(this.y - 500);

    if (this.flash > 0) {
      sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    } else if (this.warn !== null) {
      sprite.setTint(this.warn).setTintMode(Phaser.TintModes.FILL);
    } else {
      sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
    }
  }

  destroy() {
    this.sprite.destroy();
    this.shadow.destroy();
  }
}

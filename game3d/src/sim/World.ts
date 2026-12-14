// What entities can ask of the arena. Port of the World interface in game/src/entities/Actor.ts.

import type { Fx } from "../core/Fx";
import type { Vec } from "../core/math";
import type { Circle } from "../world/layout";
import type { Cub } from "./Cub";
import type { Enemy } from "./Enemy";
import type { Player } from "./Player";
import type { EnemyKind } from "./views";

export type Obstacle = Circle;

export type HitSource = "lofi" | "heavy" | "cub" | "toss" | "slam" | "reflect" | "arrow" | "blast";

export interface Strike {
  x: number;
  z: number;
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

/** Controller rumble (implemented by Input). */
export interface Rumbler {
  rumble(ms: number, weak: number, strong: number): void;
}

/** Implemented by src/world/Arena.ts. */
export interface World {
  fx: Fx;
  controls: Rumbler;
  /** Player one (Lofi). In 2-player mode this is P1; see `players`. */
  player: Player;
  /** Every Lofi in the run: one, or two in 2-player mode. */
  players: Player[];
  /** True in 2-player mode. */
  coop: boolean;
  /** The Lofi nearest to `from` that is still standing (any Lofi when all are down). */
  nearestPlayer(from: Vec): Player;
  /** True when every Lofi is down. */
  allDown: boolean;
  /** The Lofi the Yeti stays with: whoever last called it (P1 by default), or the one still standing. */
  lead: Player;
  cub: Cub;
  enemies: Enemy[];
  obstacles: Obstacle[];
  /** Seconds of game clock (the 2D game read stage.time.now for walk cycles). */
  now: number;
  hitEnemy(e: Enemy, dmg: number, dir: Vec, kb: number, source: HitSource): void;
  /** Resolve an attack against all enemies (and shards). Returns how many enemies were hit. */
  strike(s: Strike): number;
  hurtPlayer(p: Player, dmg: number, from: Vec, kb: number): void;
  hurtCub(dmg: number, from: Vec, kb: number): void;
  /** Fire a shard from ground point (x, z) along `dir`. It flies SHARD_LIFT above the ground. */
  fireShard(x: number, z: number, dir: Vec): void;
  /** The Cub's healing circle, centered here (see TUNE.heal). */
  plantHeal(x: number, z: number): void;
  /** True if a healing circle covers this ground point. */
  inHeal(x: number, z: number): boolean;
  /** Bring in a new enemy mid-fight (telegraphed). */
  summon(kind: EnemyKind, x: number, z: number): void;
  /**
   * Direction this Lofi is aiming, with soft aim assist. Normalized. One player: where the camera faces
   * on the ground. Two players (shared camera): where that Lofi is running or facing.
   */
  aimDir(p: Player): Vec;
  /**
   * 3D only. Direction Lofi's body should face while free: the camera's forward in first-person,
   * toward the lock-on target when one is locked, else null (= face where Lofi is moving).
   */
  faceDir(p: Player): Vec | null;
  /** 3D only. True in first-person: the Cub heels beside and ahead of Lofi so it stays in view. */
  heelAhead(): boolean;
  /**
   * Run `fn` after `seconds`. Like Phaser's time.delayedCall in the 2D game: the clock keeps running
   * through hit-stop and slow-mo, and stops while paused.
   */
  after(seconds: number, fn: () => void): void;
  /** Big center banner (the 2D game emitted a "banner" scene event). */
  banner(title: string, sub: string, persistent: boolean): void;
}

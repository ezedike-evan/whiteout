// Read-only views of the simulation, for the render side (models, telegraphs, HUD).
//
// The sim classes in src/sim implement these. Models are written against these interfaces only, so
// they can be driven by mock objects in the viewer and by the real sim in the game.
//
// Units: meters, seconds, radians. Ground plane = x / z. `y` is height above the ground.
// Timers named `t` count UP from 0 in seconds of game time (they stop during hit-stop and slow
// down in slow-mo). Durations quoted in comments come from src/config.ts (TUNE) and the 2D source.

import type { Vec } from "../core/math";

export interface ActorView {
  /** Ground position. */
  x: number;
  z: number;
  /** Height above the ground (toss arc, leap, hops). 0 = standing. */
  y: number;
  vx: number;
  vz: number;
  /** Collision radius. */
  r: number;
  /** Facing angle on the ground: direction = (cos(heading), sin(heading)) in (x, z). */
  heading: number;
  hp: number;
  maxHp: number;
  dead: boolean;
  /** Seconds of white hit-flash left. > 0 means: tint the whole body white. */
  flash: number;
  /** Telegraph tint (hex color) on frames where the body should flicker in that color, else null. */
  warn: number | null;
  /** Squash & stretch carried over from the 2D game: sx = width multiplier, sy = height multiplier. */
  sx: number;
  sy: number;
  /** Step bob in meters from the 2D walk cycles (0 when standing). Optional extra for floaty things. */
  bob: number;
}

// ---------------------------------------------------------------- Lofi

export type PlayerState = "free" | "attack" | "heavy" | "dodge" | "grabbed" | "tossed" | "land" | "hurt" | "dead";
export type SwingPhase = "windup" | "active" | "recover";

export interface PlayerView extends ActorView {
  /**
   * free     idle / run. Speed = hypot(vx, vz), top speed TUNE.player.speed (4.375 m/s).
   * attack   light combo. `combo` 0, 1, 2 = left swipe, right swipe, two-arm finisher.
   *          phases: windup (0.05 / 0.05 / 0.09 s) -> active (0.07 / 0.07 / 0.09 s; the hit lands on
   *          its first frame) -> recover (0.17 / 0.17 / 0.30 s). `t` restarts at each phase.
   * heavy    windup 0.30 s (crouch, small hop `y`, gold flicker in `warn`) -> the slam lands ->
   *          recover 0.36 s. phase is "windup" or "recover". `t` restarts at each phase.
   * dodge    0.28 s roll along `dodgeDir`, fast then slowing.
   * grabbed  held by the Cub for 0.12 s before the throw.
   * tossed   0.5 s flight: `tossK` 0..1, `y` is the arc height (peak 2.34 m).
   * land     0.18 s impact squash after the toss slam.
   * hurt     0.2 s flinch, knocked back.
   * dead     `t` = seconds since death. Falls over within ~0.2 s and stays down.
   */
  state: PlayerState;
  /** Seconds in the current state (attack / heavy: in the current phase). */
  t: number;
  phase: SwingPhase;
  /** Light combo step 0..2 (valid while state === "attack"). */
  combo: number;
  /** Unit ground direction of the current swing / heavy. */
  swingDir: Vec;
  /** Unit ground direction of the current dodge roll. */
  dodgeDir: Vec;
  /** Movement input this tick in world space, magnitude 0..1. */
  moveInput: Vec;
  /** Seconds of invulnerability left. */
  iframes: number;
  /** True on frames where the post-hit blink dims Lofi (the 2D game drew alpha 0.45). */
  blinking: boolean;
  /** Toss flight progress 0..1 (state === "tossed"). */
  tossK: number;
}

// ---------------------------------------------------------------- Cub

export type CubState = "move" | "attack" | "throw" | "down";
export type Order = "attack" | "guard" | "follow";

export interface CubView extends ActorView {
  /**
   * move    follow / heel / chase. NOTE: `t` restarts about every 0.5 s in this state; use the
   *         `time` argument of Model.update for run cycles.
   * attack  0.26 s hop attack: t < 0.08 hop forward, swing at 0.08 (`swung` turns true), recover.
   * throw   0.35 s: grabs Lofi and throws; `y` is a small hop.
   * down    lying, reviving. `reviveT` counts DOWN from TUNE.cub.revive (6 s) to 0.
   */
  state: CubState;
  t: number;
  order: Order;
  reviveT: number;
  /** Seconds until the Yeti Toss is ready again (0 = ready). TUNE.toss.cd = 5. */
  tossCd: number;
  /** True once the hop attack has swung (state === "attack"). */
  swung: boolean;
  /** Goes up by one every time the Cub barks (speech bubble): order change, toss, revive... */
  barkTick: number;
}

// ---------------------------------------------------------------- enemies

export type EnemyKind = "imp" | "archer" | "brute" | "bomber" | "boss";
export type EnemyState = "spawn" | "chase" | "windup" | "act" | "recover" | "stagger" | "dying";

export interface EnemyView extends ActorView {
  kind: EnemyKind;
  /**
   * spawn    0.55 s: rises / grows in (sy 0 -> 1, sx 1.3 -> 1). Not targetable.
   * chase    moving (imp: toward its target; archer: keeping distance, strafing; brute: slow stomp).
   * windup   telegraph. imp 0.42 s (crouch, aims `lockDir`, locked for the last 25%);
   *          archer 0.75 s (aims at `lockPoint`, locked for the last 30%);
   *          brute 0.95 s (rises `y` up to 0.47 m, arms up).
   * act      imp: 0.22 s lunge along `lockDir`. brute: the slam frame (goes straight to recover).
   * recover  imp 0.6 s, archer 0.4 s, brute 1.0 s.
   * stagger  hit reaction, 0.3 s (0.45 s for the brute, which only staggers to big hits).
   * dying    0.18 s shrink, then it is removed (the game spawns the burst).
   */
  state: EnemyState;
  /** Seconds in the current state. */
  t: number;
  /** Locked attack direction (imp lunge), unit. */
  lockDir: Vec;
  /** Locked aim point on the ground (archer). */
  lockPoint: Vec;
  /** Brute and boss: does not stagger to light hits. */
  poise: boolean;
}

// ---------------------------------------------------------------- RIMEJAW

export type BossState = "intro" | "idle" | "swipe" | "fan" | "leap" | "spikes" | "ring" | "roar" | "broken" | "dying";
export type LeapPhase = "crouch" | "air" | "fall" | "recover";

export interface BossView extends EnemyView {
  /**
   * intro    2.2 s. 0..0.8 rises out of the ice (sy 0.01 -> 1), roar blast at 1.3, fight starts at 2.2.
   * idle     stalks its target, breathing; `bob` is its step bob.
   * swipe    windup `swipeWind` (0.62 s, 0.5 s in phase 3; aim locks at 70%) -> claw sweep along `aim`
   *          (the frame `fired` becomes 1) -> recover 0.7 s. Phase 3 swipes twice.
   * fan      windup 0.8 s -> shard volley along `aim` (`fired` counts volleys; phase 3 fires 2,
   *          0.32 s apart) -> recover 0.6 s.
   * leap     `leap` phases: crouch 0.45 s -> air (jumps to height `y` 6.56 m within 0.22 s and stays
   *          up while its shadow hunts; 0.87 s, 0.68 s in phase 3) -> fall 0.32 s -> recover
   *          (stuck in the ice 1.25 s, 0.94 s in phase 3; starts very squashed). `t` restarts at
   *          each leap phase.
   * spikes   windup 0.55 s (rears up, `y` to 0.31 m) -> stomp (`fired` = 1) -> 0.7 s.
   * ring     windup 0.9 s (charge glow, body pulses) -> shard ring (`fired` = 1) -> recover 0.8 s.
   * roar     1.4 s phase-change roar; the blast is at 0.25 s (`fired` = 1); it shakes for the first second.
   * broken   stunned for TUNE.boss.stun (3.4 s): collapsed, dizzy, takes 1.5x damage.
   * dying    1.8 s of shaking and cracking, then `dead` turns true (the game spawns the shatter).
   */
  bs: BossState;
  /** Seconds in the current `bs` state (leap: in the current leap phase). */
  t: number;
  /** 1, 2 (below 60% HP) or 3 (below 25% HP). Ember cracks glow hotter each phase. */
  phase: number;
  leap: LeapPhase;
  /** Unit ground direction the current attack is aimed along. */
  aim: Vec;
  /** How many times the current attack has fired (0 = still winding up). */
  fired: number;
  swipesLeft: number;
  /** 0..TUNE.boss.breakMax (100). */
  breakMeter: number;
  broken: boolean;
  /** hp / maxHp. */
  hpFrac: number;
  /** Wind-up length of the current swipe in seconds. */
  swipeWind: number;
}

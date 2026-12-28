// Global tuning for the 3D build. Ported from game/src/config.ts.
//
// PORTING RULE: 1 meter = 64 px of the 2D game. Every distance / speed / acceleration below is the
// 2D number run through m(), so the original px value stays visible and can be diffed against the
// 2D source. Damage, HP, times and meters (like break gain) are unchanged.
//
// Axes: the 2D ground (x, y) is the 3D ground (x, z). The 2D lift "z" is the 3D height "y".

/** 2D pixels per meter. */
export const PX = 64;
/** Meters from 2D pixels. Use this for every px-based literal ported from the 2D game. */
export const m = (px: number) => px / PX;

/** Logical HUD / render size. The drawing buffer is 1280x720 by default (?hd = 1.5x). */
/** The overlay's own pixels. The width grows on a phone held sideways (core/fit.ts); the height never changes. */
export const VIEW = { w: 1280, h: 720 };
/** Playable arena: 2880 x 1800 px in 2D. */
export const ARENA = {
  w: m(2880), // meters (2D px / 64) = 45
  h: m(1800), // meters (2D px / 64) = 28.125
  margin: m(96), // meters (2D px / 64) = 1.5
  /** The 2D game keeps actors another 40 px away from the top (north) wall. */
  topExtra: m(40), // meters (2D px / 64)
};

/**
 * The 2D game drew ground circles as ellipses squashed to 0.6 in screen-y and tested some hits (brute
 * slam, boss leap) against those ellipses. The 3D ground is real, so those areas are true circles with
 * the same area: radius * sqrt(0.6).
 */
export const GROUND_SQUASH = 0.6;
export const ELLIPSE_TO_CIRCLE = Math.sqrt(GROUND_SQUASH);

export const FONT = 'var(--game-font, "Lilita One"), system-ui, sans-serif';

export const COLOR = {
  ink: 0x14182b,
  night: 0x0d1124,
  floor: 0x253764,
  floorHi: 0x30467a,
  ice: 0xbfe6ff,
  iceDeep: 0x5aa9e6,
  snow: 0xf4f8ff,
  lofiBlue: 0x4f8fd6,
  gold: 0xffd166,
  ember: 0xff7a3d,
  danger: 0xff4d5e,
  curse: 0x232338,
  // Extra shades used by the 2D art (game/src/art/svgs.ts).
  lofiBlueDk: 0x3a6fb0,
  curseHi: 0x2e3150,
  iceArt: 0x9fd0f0,
  emberCore: 0xfff2d0,
  furShade: 0xc9d6ea,
  // P2's suit trim in 2-player mode.
  lofiPink: 0xe0609e,
  lofiPinkDk: 0xb0447a,
  // The Yeti's healing circle.
  heal: 0x7fe3b0,
} as const;

export const CSS = {
  ink: "#14182b",
  night: "#0d1124",
  snow: "#f4f8ff",
  gold: "#ffd166",
  ember: "#ff7a3d",
  danger: "#ff4d5e",
  ice: "#bfe6ff",
  iceDeep: "#5aa9e6",
  lofiBlue: "#4f8fd6",
  lofiPink: "#e0609e",
  heal: "#7fe3b0",
} as const;

export interface SwingDef {
  dmg: number;
  reach: number;
  arc: number; // radians, full width of the cone
  kb: number;
  windup: number;
  active: number;
  recover: number;
  lunge: number;
  scale: number;
}

export const TUNE = {
  player: {
    hp: 100,
    speed: m(280), // meters (2D px / 64)
    accel: m(3000), // meters (2D px / 64)
    friction: m(2600), // meters (2D px / 64)
    radius: m(26), // meters (2D px / 64)
    dodgeSpeed: m(760), // meters (2D px / 64)
    dodgeTime: 0.28,
    dodgeIframes: 0.24,
    dodgeCd: 0.32,
    hurtIframes: 0.7,
    bufferWindow: 0.18,
  },
  // reach, kb and lunge: meters (2D px / 64)
  light: [
    { dmg: 9, reach: m(92), arc: 2.1, kb: m(230), windup: 0.05, active: 0.07, recover: 0.17, lunge: m(210), scale: 1 },
    { dmg: 9, reach: m(92), arc: 2.1, kb: m(230), windup: 0.05, active: 0.07, recover: 0.17, lunge: m(210), scale: 1 },
    { dmg: 17, reach: m(112), arc: 2.6, kb: m(560), windup: 0.09, active: 0.09, recover: 0.3, lunge: m(300), scale: 1.35 },
  ] as SwingDef[],
  // radius, offset, kb: meters (2D px / 64)
  heavy: { dmg: 26, radius: m(128), offset: m(46), kb: m(640), windup: 0.3, recover: 0.36, hitstop: 0.09 },
  // dist, height, slamRadius, kb: meters (2D px / 64)
  /**
   * The Cub's healing circle. It plants one on its own: under a fallen Lofi (2 players, cooldown or not)
   * or a Lofi below `low` of their health (when ready). HP per second to anyone standing in it.
   */
  heal: { cd: 16, radius: m(230), time: 6, perSec: 6, low: 0.35 },
  toss: { cd: 5, dist: m(480), grab: 0.12, time: 0.5, height: m(150), pathDmg: 12, slamDmg: 34, slamRadius: m(160), kb: m(760), hitstop: 0.12 },
  // speed, radius, reach, leash, guardRadius: meters (2D px / 64)
  cub: { hp: 80, speed: m(320), radius: m(20), dmg: 7, reach: m(50), atkCd: 0.62, revive: 6, leash: m(380), guardRadius: m(170) },
  enemy: {
    // speed, radius, lungeRange, lungeSpeed: meters (2D px / 64)
    imp: { hp: 30, speed: m(200), radius: m(22), mass: 1, lungeRange: m(160), windup: 0.42, lungeSpeed: m(640), lungeTime: 0.22, dmg: 12, recover: 0.6 },
    // speed, radius, keepMin, keepMax, shardSpeed: meters (2D px / 64)
    archer: { hp: 26, speed: m(150), radius: m(22), mass: 1, keepMin: m(330), keepMax: m(500), windup: 0.75, cd: 2.3, shardSpeed: m(580), dmg: 10 },
    // speed, radius, slamRange, slamRadius, kb: meters (2D px / 64)
    brute: { hp: 150, speed: m(98), radius: m(44), mass: 4, slamRange: m(170), windup: 0.95, slamRadius: m(160), dmg: 22, kb: m(620), recover: 1.0 },
    // The Cinder: runs at Lofi, lights a fuse and bursts. Its blast hurts everyone near, its own side included.
    bomber: { hp: 20, speed: m(225), radius: m(26), mass: 0.9, fuseRange: m(95), fuse: 0.9, shortFuse: 0.45, blastRadius: m(150), dmg: 20, blastDmg: 55, kb: m(600) },
    // speed, radius: meters (2D px / 64)
    boss: { hp: 820, speed: m(115), radius: m(62), mass: 14 },
  },
  /** RIMEJAW, Chapter 1 boss. Phase 2 below 60% HP, phase 3 below 25%. */
  boss: {
    phase2: 0.6,
    phase3: 0.25,
    /** Pause between attacks, per phase. */
    rest: [1.15, 0.9, 0.65],
    // reach, kb: meters (2D px / 64)
    swipe: { windup: 0.62, reach: m(235), arc: 2.5, dmg: 18, kb: m(560), recover: 0.7 },
    fan: { windup: 0.8, count: 5, spread: 0.95, recover: 0.6 },
    // height, radius, kb: meters (2D px / 64)
    leap: { crouch: 0.45, track: 0.75, fall: 0.32, height: m(420), radius: m(210), dmg: 24, kb: m(700), recover: 1.25 },
    // gap, radius: meters (2D px / 64)
    spikes: { windup: 0.55, count: 11, gap: m(72), step: 0.07, warn: 0.42, radius: m(48), dmg: 16 },
    ring: { windup: 0.9, count: 16, recover: 0.8 },
    // push: meters (2D px / 64)
    roar: { time: 1.4, push: m(900) },
    /** Break meter: hit it hard enough and it falls, stunned and open. */
    breakMax: 100,
    breakGain: { lofi: 3, heavy: 20, cub: 1.5, toss: 14, slam: 32, reflect: 22, arrow: 1, blast: 16 },
    breakDecay: 6,
    stun: 3.4,
    stunDmgMul: 1.5,
  },
  // radius, reflectSpeed: meters (2D px / 64)
  shard: { radius: m(10), reflectSpeed: m(820), reflectDmg: 22 },
} as const;

/** Seconds a hit body flashes white. The spec says 0.08 s (2D used 0.09 for enemies and 0.1 for Lofi and the Cub). */
export const HIT_FLASH = 0.08;

/** Shards fly this high above the ground (2D drew them 40 px above their ground point). */
export const SHARD_LIFT = m(40); // meters (2D px / 64)

/** Fixed simulation rate. The render is interpolated between steps. */
export const SIM_HZ = 60;
export const STEP = 1 / SIM_HZ;

/** Camera numbers (3D only; the 2D game had a fixed top-down camera). */
export const CAM = {
  fov: 60,
  /** Third-person orbit: distance behind Lofi, height of the pivot above the ground, shoulder offset to the right. */
  dist: 4.5,
  height: 1.8,
  shoulder: 0.6,
  /** Pitch limits in radians. Positive pitch looks down at the ground. */
  pitchMin: -0.5,
  pitchMax: 1.15,
  pitchDefault: 0.3,
  /** First-person eye height. Lofi is about 1.5 m tall. */
  eye: 1.25,
  fpPitchMin: -1.2,
  fpPitchMax: 1.2,
  /** Radians per pixel of mouse travel at sensitivity 1. */
  mouseRad: 0.0024,
  /** Radians per second for the right stick and the arrow keys at sensitivity 1. */
  stickRad: 2.6,
  keyRad: 2.2,
  /** Dodge FOV kick in first-person (degrees). */
  fovKick: 9,
  near: 0.08,
  far: 220,
} as const;

/** Soft aim assist: snap to the nearest targetable enemy inside this cone (half-angle) and range. */
export const AIM = {
  cone: (35 * Math.PI) / 180,
  range: 7,
} as const;

/** Fog and sky (dusk to night). */
export const SKY = {
  top: 0x070a1a,
  mid: 0x1b2852,
  horizon: 0x6b6fa8,
  glow: 0xf2a37b,
  fog: 0x39467a,
  fogNear: 16,
  fogFar: 78,
} as const;

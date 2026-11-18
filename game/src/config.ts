// Global tuning. Every "feel" number lives here so combat can be tuned in one place.

export const VIEW = { w: 1280, h: 720 };
export const ARENA = { w: 2880, h: 1800, margin: 96 };
/** Camera zoom steps the player can cycle through (C / L3). First is the default. */
export const ZOOMS = [1, 0.75, 1.25];

export const FONT = '"Lilita One", system-ui, sans-serif';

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
} as const;

export const CSS = {
  ink: "#14182b",
  snow: "#f4f8ff",
  gold: "#ffd166",
  ember: "#ff7a3d",
  danger: "#ff4d5e",
  ice: "#bfe6ff",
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
    speed: 280,
    accel: 3000,
    friction: 2600,
    radius: 26,
    dodgeSpeed: 760,
    dodgeTime: 0.28,
    dodgeIframes: 0.24,
    dodgeCd: 0.32,
    hurtIframes: 0.7,
    bufferWindow: 0.18,
  },
  light: [
    { dmg: 9, reach: 92, arc: 2.1, kb: 230, windup: 0.05, active: 0.07, recover: 0.17, lunge: 210, scale: 1 },
    { dmg: 9, reach: 92, arc: 2.1, kb: 230, windup: 0.05, active: 0.07, recover: 0.17, lunge: 210, scale: 1 },
    { dmg: 17, reach: 112, arc: 2.6, kb: 560, windup: 0.09, active: 0.09, recover: 0.3, lunge: 300, scale: 1.35 },
  ] as SwingDef[],
  heavy: { dmg: 26, radius: 128, offset: 46, kb: 640, windup: 0.3, recover: 0.36, hitstop: 0.09 },
  toss: { cd: 5, dist: 480, grab: 0.12, time: 0.5, height: 150, pathDmg: 12, slamDmg: 34, slamRadius: 160, kb: 760, hitstop: 0.12 },
  cub: { hp: 80, speed: 320, radius: 20, dmg: 7, reach: 50, atkCd: 0.62, revive: 6, leash: 380, guardRadius: 170 },
  enemy: {
    imp: { hp: 30, speed: 200, radius: 22, mass: 1, lungeRange: 160, windup: 0.42, lungeSpeed: 640, lungeTime: 0.22, dmg: 12, recover: 0.6 },
    archer: { hp: 26, speed: 150, radius: 22, mass: 1, keepMin: 330, keepMax: 500, windup: 0.75, cd: 2.3, shardSpeed: 580, dmg: 10 },
    brute: { hp: 150, speed: 98, radius: 44, mass: 4, slamRange: 170, windup: 0.95, slamRadius: 160, dmg: 22, kb: 620, recover: 1.0 },
    boss: { hp: 820, speed: 115, radius: 62, mass: 14 },
  },
  /** RIMEJAW, Chapter 1 boss. Phase 2 below 60% HP, phase 3 below 25%. */
  boss: {
    phase2: 0.6,
    phase3: 0.25,
    /** Pause between attacks, per phase. */
    rest: [1.15, 0.9, 0.65],
    swipe: { windup: 0.62, reach: 235, arc: 2.5, dmg: 18, kb: 560, recover: 0.7 },
    fan: { windup: 0.8, count: 5, spread: 0.95, recover: 0.6 },
    leap: { crouch: 0.45, track: 0.75, fall: 0.32, height: 420, radius: 210, dmg: 24, kb: 700, recover: 1.25 },
    spikes: { windup: 0.55, count: 11, gap: 72, step: 0.07, warn: 0.42, radius: 48, dmg: 16 },
    ring: { windup: 0.9, count: 16, recover: 0.8 },
    roar: { time: 1.4, push: 900 },
    /** Break meter: hit it hard enough and it falls, stunned and open. */
    breakMax: 100,
    breakGain: { lofi: 3, heavy: 20, cub: 1.5, toss: 14, slam: 32, reflect: 22 },
    breakDecay: 6,
    stun: 3.4,
    stunDmgMul: 1.5,
  },
  shard: { radius: 10, reflectSpeed: 820, reflectDmg: 22 },
} as const;

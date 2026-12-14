/** A point or direction on the ground plane (3D x / z). The 2D game's (x, y). */
export interface Vec {
  x: number;
  z: number;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const len = (x: number, z: number) => Math.hypot(x, z);
export const dist = (a: Vec, b: Vec) => Math.hypot(b.x - a.x, b.z - a.z);

export function norm(x: number, z: number): Vec {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? { x: x / l, z: z / l } : { x: 0, z: 0 };
}

/** Smallest signed difference between two angles, in radians. */
export function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Move `v` toward `target` by at most `step`. */
export function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
}

export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

// ---- the fight's own dice ----
// Everything that decides how a fight goes draws from this seeded stream, so the same seed and the same inputs give the
// same fight in the browser and on the server that checks it (sim/Replay.ts). Drawing code keeps using rand / pick.
let simState = (Math.random() * 2 ** 32) >>> 0;
export function seedSim(seed: number) {
  simState = seed >>> 0;
}
/** 0 <= x < 1 (mulberry32). */
export function simRandom(): number {
  simState = (simState + 0x6d2b79f5) >>> 0;
  let t = simState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const simRand = (lo: number, hi: number) => lo + simRandom() * (hi - lo);
export const simPick = <T>(arr: readonly T[]): T => arr[Math.floor(simRandom() * arr.length)];

// ---- 3D additions ----

/** Ground angle of a direction: the same convention as the 2D game's atan2(y, x). */
export const angleOf = (v: Vec) => Math.atan2(v.z, v.x);
/** Unit ground direction for an angle. */
export const dirOf = (a: number): Vec => ({ x: Math.cos(a), z: Math.sin(a) });
/** Interpolate angles along the shortest way round. */
export const lerpAngle = (a: number, b: number, t: number) => a + angleDiff(a, b) * t;
/** Frame-rate independent smoothing factor: how far to move toward a target this frame. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** Turn `a` toward `b` by at most `step` radians. */
export function turnToward(a: number, b: number, step: number): number {
  const d = angleDiff(a, b);
  return Math.abs(d) <= step ? b : a + Math.sign(d) * step;
}
export const smoothstep = (t: number) => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
/** Overshooting ease, like Phaser's Back.easeOut. */
export const backOut = (t: number) => {
  const k = clamp(t, 0, 1) - 1;
  return 1 + k * k * (2.70158 * k + 1.70158);
};
export const cubicOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

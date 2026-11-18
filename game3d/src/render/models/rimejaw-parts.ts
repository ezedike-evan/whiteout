// Pieces of RIMEJAW that are not character art: the geometry the toon toolkit has no preset for
// (curved ice for horns, tusks and claws; the dizzy stars), the two-bone IK that keeps its claws and
// feet where the pose puts them, and the sim timelines (from src/sim/Boss.ts) its viewer demo plays.

import * as THREE from "three";
import { COLOR, TUNE, m } from "../../config";
import { clamp } from "../../core/math";
import type { BossView } from "../../sim/views";
import type { V3 } from "../toon";
import { drive, flicker, mockEnemy } from "./curse-parts";

// ---------------------------------------------------------------- geometry

/** Points along a cubic Bezier: `n` segments, n + 1 points. */
export function bezier(p0: V3, p1: V3, p2: V3, p3: V3, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) * (1 - t) * (1 - t);
    const b = 3 * (1 - t) * (1 - t) * t;
    const c = 3 * (1 - t) * t * t;
    const d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]]);
  }
  return out;
}

/**
 * A tapering tube through `pts` (a horn, a tusk, a claw). `radius(t)` runs from t = 0 at the first
 * point to 1 at the last; 0 at the end closes it to a point. Open at the base: bury that in the body.
 * Add it with `flat: true` for faceted ice.
 */
export function horn(pts: readonly V3[], radius: (t: number) => number, sides = 6): THREE.BufferGeometry {
  const n = pts.length - 1;
  const P = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const T = new THREE.Vector3();
  const prev = new THREE.Vector3();
  const U = new THREE.Vector3();
  const V = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pos: number[] = [];
  const idx: number[] = [];
  let rings = 0;
  let tip = -1;
  for (let j = 0; j <= n; j++) {
    T.subVectors(P[Math.min(n, j + 1)], P[Math.max(0, j - 1)]).normalize();
    if (j === 0) U.set(Math.abs(T.x) > 0.9 ? 0 : 1, Math.abs(T.x) > 0.9 ? 1 : 0, 0);
    else U.applyQuaternion(q.setFromUnitVectors(prev, T));
    // Parallel transport: carry the ring's frame along the curve so the tube does not twist.
    U.addScaledVector(T, -U.dot(T)).normalize();
    V.crossVectors(T, U);
    prev.copy(T);
    const r = radius(j / n);
    if (j === n && r <= 1e-6) {
      tip = pos.length / 3;
      pos.push(P[j].x, P[j].y, P[j].z);
      break;
    }
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      pos.push(P[j].x + U.x * c + V.x * s, P[j].y + U.y * c + V.y * s, P[j].z + U.z * c + V.z * s);
    }
    rings++;
  }
  for (let j = 0; j + 1 < rings; j++) {
    for (let k = 0; k < sides; k++) {
      const a = j * sides + k;
      const b = j * sides + ((k + 1) % sides);
      const c = (j + 1) * sides + ((k + 1) % sides);
      const d = (j + 1) * sides + k;
      idx.push(a, b, c, a, c, d);
    }
  }
  if (tip >= 0) {
    const j = rings - 1;
    for (let k = 0; k < sides; k++) idx.push(j * sides + k, j * sides + ((k + 1) % sides), tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A five-pointed star in the XY plane, puffed to a point on both faces (20 triangles). */
export function star(outer: number, inner: number, thick: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, thick, 0, 0, -thick];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? inner : outer;
    pos.push(Math.cos(a) * d, Math.sin(a) * d, 0);
  }
  const idx: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = 2 + i;
    const b = 2 + ((i + 1) % 10);
    idx.push(0, a, b, 1, b, a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- two-bone IK

/** A two-bone limb (shoulder / elbow / wrist, or hip / knee / ankle) measured in the rest pose. */
export interface Limb {
  l1: number;
  l2: number;
  min: number;
  max: number;
  /** Where the middle joint bends toward in the rest pose (unit, perpendicular to the limb). */
  pole: THREE.Vector3;
  /** Inverse rest frames of the two bones. */
  q1i: THREE.Quaternion;
  q2i: THREE.Quaternion;
}

const _d = new THREE.Vector3();
const _pp = new THREE.Vector3();
const _k = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _z = new THREE.Vector3();
const _mx = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();

/** Rotation of the frame whose X is `n` (the bend plane's normal) and whose Y runs along the bone. */
function frameQ(out: THREE.Quaternion, n: THREE.Vector3, y: THREE.Vector3) {
  _z.crossVectors(n, y);
  out.setFromRotationMatrix(_mx.makeBasis(n, y, _z));
}

/** Measure a limb from its three joints in the rest pose (model space). */
export function limb(a: V3, b: V3, c: V3): Limb {
  const A = new THREE.Vector3(a[0], a[1], a[2]);
  const B = new THREE.Vector3(b[0], b[1], b[2]);
  const C = new THREE.Vector3(c[0], c[1], c[2]);
  const d = C.clone().sub(A).normalize();
  const e = B.clone().sub(A);
  const pole = e.clone().addScaledVector(d, -e.dot(d)).normalize();
  const n = d.clone().cross(pole).normalize();
  const r1 = B.clone().sub(A);
  const r2 = C.clone().sub(B);
  const l1 = r1.length();
  const l2 = r2.length();
  const q1i = new THREE.Quaternion();
  const q2i = new THREE.Quaternion();
  frameQ(q1i, n, r1.normalize());
  frameQ(q2i, n, r2.normalize());
  return { l1, l2, min: Math.abs(l1 - l2) + 0.08, max: (l1 + l2) * 0.998, pole, q1i: q1i.invert(), q2i: q2i.invert() };
}

/**
 * Point a two-bone limb from `from` at `to` (both in the space of the rig's root bone), bending
 * toward `pole`. `parentQ` is the rotation of the upper bone's parent in that same space. Writes the
 * two bones' rotations and leaves the lower bone's root-space rotation in `outQ` (to orient the hand
 * or the foot that hangs off it). No allocations.
 */
export function solveLimb(L: Limb, parentQ: THREE.Quaternion, from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, upper: THREE.Bone, lower: THREE.Bone, outQ: THREE.Quaternion) {
  _d.subVectors(to, from);
  let dist = _d.length();
  if (dist < 1e-4) _d.set(0, -1, 0);
  else _d.multiplyScalar(1 / dist);
  dist = clamp(dist, L.min, L.max);
  _pp.copy(pole).addScaledVector(_d, -pole.dot(_d));
  // The limb points straight along the pole: any perpendicular will do.
  if (_pp.lengthSq() < 1e-6) _pp.set(_d.y, -_d.x, 0);
  if (_pp.lengthSq() < 1e-6) _pp.set(1, 0, 0);
  _pp.normalize();
  const a = (L.l1 * L.l1 - L.l2 * L.l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L.l1 * L.l1 - a * a));
  _k.copy(_d).multiplyScalar(a).addScaledVector(_pp, h);
  _t1.copy(_k).normalize();
  _t2.copy(_d).multiplyScalar(dist).sub(_k).normalize();
  _n.crossVectors(_d, _pp);
  frameQ(_q1, _n, _t1);
  _q1.multiply(L.q1i);
  frameQ(outQ, _n, _t2);
  outQ.multiply(L.q2i);
  upper.quaternion.copy(parentQ).invert().multiply(_q1);
  lower.quaternion.copy(_q1).invert().multiply(outQ);
}

// ---------------------------------------------------------------- viewer demo: the sim's timelines

const B = TUNE.boss;

export type BossStep = (v: BossView, t: number) => void;

/** A full mock BossView with idle defaults: standing at the origin, facing +Z. */
export function mockBoss(): BossView {
  const E = TUNE.enemy.boss;
  return {
    ...mockEnemy("boss", E.radius, E.hp),
    poise: true,
    bs: "idle",
    phase: 1,
    leap: "crouch",
    aim: { x: 0, z: 1 },
    fired: 0,
    swipesLeft: 0,
    breakMeter: 0,
    broken: false,
    hpFrac: 1,
    swipeWind: B.swipe.windup,
  };
}

/** Everything a step may have touched, back to idle in the given phase. */
export function restBoss(v: BossView, phase = 1) {
  v.y = 0;
  v.vx = 0;
  v.vz = 0;
  v.flash = 0;
  v.warn = null;
  v.sx = 1;
  v.sy = 1;
  v.bob = 0;
  v.dead = false;
  v.state = "chase";
  v.t = 0;
  v.bs = "idle";
  v.phase = phase;
  v.hpFrac = phase === 3 ? 0.2 : phase === 2 ? 0.5 : 1;
  v.hp = v.maxHp * v.hpFrac;
  v.leap = "crouch";
  v.fired = 0;
  v.swipesLeft = 0;
  v.breakMeter = 0;
  v.broken = false;
  v.swipeWind = B.swipe.windup * (phase === 3 ? 0.8 : 1);
  v.aim.x = Math.cos(v.heading);
  v.aim.z = Math.sin(v.heading);
}

/**
 * A preset that plays steps one after the other and loops: [seconds, step, start] triples, where
 * `start` is the state time the step begins at (default 0). Give short states a lead-in so the
 * viewer's default time (0.5 s) lands on the moment the preset is named after.
 */
export function sequence(phase: number, ...steps: readonly (readonly [number, BossStep, number?])[]): BossStep {
  let total = 0;
  for (const s of steps) total += s[0];
  return (v, time) => {
    restBoss(v, phase);
    let t = time % total;
    for (const s of steps) {
      if (t < s[0]) {
        s[1](v, t + (s[2] ?? 0));
        return;
      }
      t -= s[0];
    }
  };
}

// Each step below sets what Boss.ts sets in that state, as a function of the state's own clock.

/** updateIdle: stalking at `speed` m/s (0 = standing in range). The step bob runs either way. */
export const simIdle =
  (speed = 0): BossStep =>
  (v, t) => {
    v.bs = "idle";
    v.t = t;
    drive(v, speed);
    v.bob = Math.abs(Math.sin(t * 6)) * m(6);
  };

/** updateIntro: 2.2 s. sy 0.01 -> 1 over 0.8 s, sx 1.25 -> 1, the roar blast at 1.3 s. */
export const simIntro: BossStep = (v, t) => {
  v.bs = "intro";
  v.t = t;
  v.sy = clamp(t / 0.8, 0.01, 1);
  v.sx = 1.25 - 0.25 * v.sy;
  v.fired = t >= 1.3 ? 1 : 0;
};

/** updateSwipe, one swipe: wind-up `swipeWind`, the sweep (a lunge at 380 px/s), recover 0.7 s. */
export const simSwipe: BossStep = (v, t) => {
  const wind = v.swipeWind;
  v.bs = "swipe";
  v.t = t;
  v.swipesLeft = v.phase === 3 ? 2 : 1;
  if (t < wind) {
    const k = t / wind;
    v.sx = 1 + 0.12 * k;
    v.sy = 1 - 0.08 * k;
    v.warn = k > 0.55 ? flicker(t) : null;
    return;
  }
  v.fired = 1;
  v.swipesLeft--;
  v.sx = 0.9;
  v.sy = 1.1;
  drive(v, Math.max(0, m(380) - m(1600) * (t - wind)));
};

/** Phase 3: 0.32 s after the first sweep, t jumps back to 45% of the wind-up and it swipes again. */
export const simSwipeTwice: BossStep = (v, t) => {
  const first = v.swipeWind + 0.32;
  if (t <= first) {
    simSwipe(v, t);
    return;
  }
  simSwipe(v, v.swipeWind * 0.45 + (t - first));
  v.swipesLeft = v.fired ? 0 : 1;
};
export const swipeTwiceTime = (phase3Wind: number) => phase3Wind + 0.32 + phase3Wind * 0.55 + B.swipe.recover;

/** updateFan: wind-up 0.8 s, volleys 0.32 s apart (2 in phase 3), recover 0.6 s. */
export const simFan: BossStep = (v, t) => {
  const F = B.fan;
  v.bs = "fan";
  v.t = t;
  if (t < F.windup) {
    const k = t / F.windup;
    v.warn = k > 0.5 ? flicker(t) : null;
    v.sy = 1 + 0.1 * k;
    return;
  }
  v.fired = Math.min(v.phase === 3 ? 2 : 1, 1 + Math.floor((t - F.windup) / 0.32));
  v.sy = 0.9;
};

/** updateLeap "crouch": 0.45 s. */
export const simCrouch: BossStep = (v, t) => {
  const k = t / B.leap.crouch;
  v.bs = "leap";
  v.leap = "crouch";
  v.t = t;
  v.sx = 1 + 0.18 * k;
  v.sy = 1 - 0.2 * k;
  v.warn = flicker(t);
};
/** updateLeap "air": up to 6.56 m within 0.22 s, then it hangs there while its shadow hunts. */
export const simAir: BossStep = (v, t) => {
  v.bs = "leap";
  v.leap = "air";
  v.t = t;
  v.sx = 0.85;
  v.sy = 1.2;
  v.y = B.leap.height * Math.min(1, t / 0.22);
};
/** updateLeap "fall": 0.32 s, accelerating. */
export const simFall: BossStep = (v, t) => {
  const k = Math.min(1, t / B.leap.fall);
  v.bs = "leap";
  v.leap = "fall";
  v.t = t;
  v.sx = 0.85;
  v.sy = 1.2;
  v.y = B.leap.height * (1 - k * k);
};
/** updateLeap "recover": lands at sx 1.35 / sy 0.7, back to 1 within 0.25 s, stuck for 1.25 s. */
export const simLand: BossStep = (v, t) => {
  const k = Math.min(1, t / 0.25);
  v.bs = "leap";
  v.leap = "recover";
  v.t = t;
  v.sx = 1.35 - 0.35 * k;
  v.sy = 0.7 + 0.3 * k;
};
/** Seconds the leap hangs in the air: the shadow hunts for `track`, then locks for 0.12 s. */
export const airTime = (phase: number) => B.leap.track * (phase === 3 ? 0.75 : 1) + 0.12;
export const landTime = (phase: number) => B.leap.recover * (phase === 3 ? 0.75 : 1);

/** updateSpikeCast: wind-up 0.55 s (rears up, y to 20 px), the stomp, 0.7 s. */
export const simSpikes: BossStep = (v, t) => {
  const S = B.spikes;
  v.bs = "spikes";
  v.t = t;
  if (t < S.windup) {
    const k = t / S.windup;
    v.sx = 1 - 0.1 * k;
    v.sy = 1 + 0.14 * k;
    v.y = m(20) * k;
    v.warn = k > 0.5 ? flicker(t) : null;
    return;
  }
  v.fired = 1;
  v.sx = 1.2;
  v.sy = 0.82;
};

/** updateRing: wind-up 0.9 s (flickering, swelling), the shard ring, recover 0.8 s. */
export const simRing: BossStep = (v, t) => {
  const R = B.ring;
  v.bs = "ring";
  v.t = t;
  if (t < R.windup) {
    v.warn = flicker(t);
    v.sx = v.sy = 1 + 0.12 * Math.sin((t / R.windup) * Math.PI);
    return;
  }
  v.fired = 1;
};

/** updateRoar: 1.4 s, the blast at 0.25 s, flickering and trembling for the first second. */
export const simRoar: BossStep = (v, t) => {
  v.bs = "roar";
  v.t = t;
  v.fired = t > 0.25 ? 1 : 0;
  v.warn = t < 1 ? flicker(t) : null;
  v.sx = 1 + 0.1 * Math.sin(t * 40) * Math.max(0, 1 - t);
};

/** updateBroken: TUNE.boss.stun seconds; sx 1.1, sy 1 -> 0.82 within 0.2 s; the break meter drains. */
export const simBroken: BossStep = (v, t) => {
  v.bs = "broken";
  v.t = t;
  v.broken = true;
  v.sx = 1.1;
  v.sy = 1 - 0.18 * Math.min(1, t / 0.2);
  v.breakMeter = B.breakMax * Math.max(0, 1 - t / B.stun);
};

/** updateDying: 1.8 s, ember flicker on alternate 1/12 s, then `dead`. */
export const simDying: BossStep = (v, t) => {
  v.bs = "dying";
  v.state = "dying";
  v.t = t;
  v.hp = 0;
  v.hpFrac = 0;
  v.warn = Math.floor(t * 12) % 2 === 0 ? COLOR.ember : null;
  v.dead = t >= 1.8;
};

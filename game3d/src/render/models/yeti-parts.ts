// Shared building blocks of the heroes (Lofi, the Yeti Cub, Lofi's first-person arms).
//
//  1. Build helpers: fur spikes, shaped blobs, and the 2D face art "painted" onto a blob (decals).
//  2. A tiny pose layer: a pose is a flat Float32Array of channels (body, head, hand and foot
//     targets...). Key poses are written once at module level and blended every frame.
//  3. Puppet: turns a pose into bone transforms. Hands and feet are placed by position (two-bone IK
//     for the arms, stretchy stub legs), so a pose says WHERE a fist is, not which angles get it there.
//
// Everything in (1) runs once when a blueprint is built and may allocate. Everything in (2) and (3)
// that runs per frame is allocation free (module-level temporaries only).

import * as THREE from "three";
import { COLOR, HIT_FLASH, TUNE, m } from "../../config";
import type { PlayerState, PlayerView, SwingPhase } from "../../sim/views";
import type { Rig, RigInstance, V3 } from "../toon";

const DEG = Math.PI / 180;

// ================================================================ 1. build helpers

/** Euler XYZ (PartOpts.rot) that turns a part's +Y axis onto a direction. */
export function aimY(dx: number, dy: number, dz: number): V3 {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
  const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
  return [e.x, e.y, e.z];
}

/**
 * A rounded lump that fur and face art are placed on: an ellipsoid that can be flatter below its
 * middle (a head with a wide jaw) and wider toward the bottom (a pear-shaped body).
 */
export interface Blob {
  c: V3;
  rx: number;
  /** Vertical radius above / below the center. */
  ryUp: number;
  ryDown: number;
  rz: number;
  /** Pear shape: widens the lower half and narrows the upper half. 0 = none. */
  taper?: number;
}

/** Sphere geometry shaped like `b`, centered on the origin (place it with pos = b.c). */
export function blobGeo(b: Blob, w = 16, h = 12): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ry = y >= 0 ? b.ryUp : b.ryDown;
    const f = 1 - (b.taper ?? 0) * y;
    pos.setXYZ(i, x * b.rx * f, y * ry, z * b.rz * f);
    const l = Math.hypot(x / b.rx, y / ry, z / b.rz) || 1;
    nor.setXYZ(i, x / b.rx / l, y / ry / l, z / b.rz / l);
  }
  return g;
}

/** Unit direction from azimuth (0 = front +Z, 90 = the character's left +X, 180 = back) and elevation, in degrees. */
export function dirAE(az: number, el: number): V3 {
  const a = az * DEG;
  const e = el * DEG;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

/** Surface point (model space) and outward normal of a blob along a direction from its center. */
export function onBlob(b: Blob, dir: V3): { p: V3; n: V3 } {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const ux = dir[0] / l;
  const uy = dir[1] / l;
  const uz = dir[2] / l;
  const ry = uy >= 0 ? b.ryUp : b.ryDown;
  const f = 1 - (b.taper ?? 0) * uy;
  const nl = Math.hypot(ux / b.rx, uy / ry, uz / b.rz) || 1;
  return {
    p: [b.c[0] + ux * b.rx * f, b.c[1] + uy * ry, b.c[2] + uz * b.rz * f],
    n: [ux / b.rx / nl, uy / ry / nl, uz / b.rz / nl],
  };
}

/** How far spike normals splay away from the spike axis (0 = one flat tone, but then the ink hull cannot grow sideways). */
const SPIKE_FLARE = 0.42;

export interface SpikeOpts {
  bone: string;
  color: number;
  /** Radius where the spike leaves the surface, and how far it sticks out (meters). */
  r: number;
  h: number;
  /** Added to the surface normal before normalizing: combs the fur (e.g. [0, -0.8, 0] droops it). */
  lean?: V3;
  /** Sides of the cone. Default 6. */
  seg?: number;
  outline?: boolean;
}

/**
 * One fur spike: an open cone sunk into the surface at `at`, pointing along `dir`. `seg` triangles.
 * Its normals lean toward its own axis, so a spike takes one flat cel tone (the tone of the fur it
 * grows from) instead of a noisy lit / shaded split, and reads through its ink outline like the
 * jagged outline of the 2D art. Spikes that point at the camera melt into the fur.
 */
export function spike(rig: Rig, at: V3, dir: V3, o: SpikeOpts) {
  const sink = o.h * 0.4;
  const height = o.h + sink;
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  const mid = (o.h - sink) / 2;
  const g = new THREE.ConeGeometry((o.r * height) / o.h, height, o.seg ?? 6, 1, true);
  const nor = g.getAttribute("normal");
  for (let i = 0; i < nor.count; i++) {
    const rl = Math.hypot(nor.getX(i), nor.getZ(i)) || 1;
    const rx = (nor.getX(i) / rl) * SPIKE_FLARE;
    const rz = (nor.getZ(i) / rl) * SPIKE_FLARE;
    const nl = Math.hypot(rx, 1, rz);
    nor.setXYZ(i, rx / nl, 1 / nl, rz / nl);
  }
  rig.add(g, {
    bone: o.bone,
    color: o.color,
    pos: [at[0] + d[0] * mid, at[1] + d[1] * mid, at[2] + d[2] * mid],
    rot: aimY(d[0], d[1], d[2]),
    outline: o.outline,
  });
}

/** Fur spikes on a blob. Each entry: [azimuth, elevation] in degrees and an optional size multiplier. */
export function fur(rig: Rig, b: Blob, list: readonly (readonly [number, number, number?])[], o: SpikeOpts) {
  const lean = o.lean ?? [0, 0, 0];
  for (const [az, el, k = 1] of list) {
    const { p, n } = onBlob(b, dirAE(az, el));
    spike(rig, p, [n[0] + lean[0], n[1] + lean[1], n[2] + lean[2]], { ...o, r: o.r * k, h: o.h * k });
  }
}

/**
 * A copy of `geo` with its normals tipped toward model-space up, for a part that is added with the
 * rotation `rot`: it takes the lit tone from every side and only its underside falls into shadow.
 * For accents that must keep their color whichever way the character faces the light (gold turns
 * khaki in the cool shadow tone). Tipped normals would make a lopsided ink hull, so add this with
 * outline: false over a slightly smaller core of the same shape that carries the outline.
 */
export function sunlit(geo: THREE.BufferGeometry, rot: V3 = [0, 0, 0], k = 0.95): THREE.BufferGeometry {
  const g = geo.clone();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])).invert());
  const nor = g.getAttribute("normal");
  for (let i = 0; i < nor.count; i++) {
    const x = nor.getX(i) + up.x * k;
    const y = nor.getY(i) + up.y * k;
    const z = nor.getZ(i) + up.z * k;
    const l = Math.hypot(x, y, z);
    if (l > 1e-3) nor.setXYZ(i, x / l, y / l, z / l);
  }
  return g;
}

// ---------------------------------------------------------------- face art on a blob

export type Pt = readonly [number, number];

/**
 * Outline of a superellipse in the face plane (the blob seen from the front, relative to its
 * center). n = 2 is an ellipse, larger is squarer. Counter-clockwise seen from the front.
 */
export function oval(cx: number, cy: number, w: number, h: number, n = 2, seg = 16): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    out.push([cx + w * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), cy + h * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]);
  }
  return out;
}

/** The part of an ellipse above the line y = cy + cut, closed by that straight edge (an eyelid). */
export function lidShape(cx: number, cy: number, w: number, h: number, cut = 0, seg = 8): Pt[] {
  const a0 = Math.asin(Math.max(-1, Math.min(1, cut / h)));
  const out: Pt[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / seg;
    out.push([cx + w * Math.cos(a), cy + h * Math.sin(a)]);
  }
  return out;
}

interface DecalOpts {
  /** Height above the blob surface. Stack overlapping art by giving it different lifts. */
  lift: number;
  /** Extra height in the middle (a slight dome). */
  bulge?: number;
  /** Rings between the middle and the edge. Default 2. */
  rings?: number;
  /** Paint on the back (-Z side) instead of the front. */
  back?: boolean;
}

function surface(b: Blob, x: number, y: number, lift: number, back: boolean, pos: number[], nor: number[]) {
  const ry = y >= 0 ? b.ryUp : b.ryDown;
  const f = 1 - (b.taper ?? 0) * (y / ry);
  const rx = b.rx * f;
  const rz = b.rz * f;
  const z = rz * Math.sqrt(Math.max(0.03, 1 - (x / rx) ** 2 - (y / ry) ** 2));
  let nx = x / (rx * rx);
  let ny = y / (ry * ry);
  let nz = z / (rz * rz);
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l;
  ny /= l;
  nz /= l;
  const s = back ? -1 : 1;
  pos.push(x + nx * lift, y + ny * lift, s * (z + nz * lift));
  nor.push(nx, ny, s * nz);
}

function finish(pos: number[], nor: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/**
 * A filled convex shape painted on a blob: the shape keeps its drawn outline when the blob is seen
 * from the front and wraps around the surface. Geometry is relative to the blob center (pos = b.c).
 * Shaded with the blob's own normals, so the cel bands run straight through it.
 */
export function decal(b: Blob, shape: readonly Pt[], o: DecalOpts): THREE.BufferGeometry {
  const rings = o.rings ?? 2;
  const n = shape.length;
  let cx = 0;
  let cy = 0;
  for (const p of shape) {
    cx += p[0] / n;
    cy += p[1] / n;
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const back = o.back ?? false;
  surface(b, cx, cy, o.lift + (o.bulge ?? 0), back, pos, nor);
  for (let k = 1; k <= rings; k++) {
    const f = k / rings;
    for (let j = 0; j < n; j++) surface(b, cx + (shape[j][0] - cx) * f, cy + (shape[j][1] - cy) * f, o.lift + (o.bulge ?? 0) * (1 - f * f), back, pos, nor);
  }
  const tri = (a: number, c: number, d: number) => (back ? idx.push(a, d, c) : idx.push(a, c, d));
  for (let j = 0; j < n; j++) tri(0, 1 + j, 1 + ((j + 1) % n));
  for (let k = 1; k < rings; k++) {
    for (let j = 0; j < n; j++) {
      const a = 1 + (k - 1) * n + j;
      const a2 = 1 + (k - 1) * n + ((j + 1) % n);
      tri(a, a + n, a2 + n);
      tri(a, a2 + n, a2);
    }
  }
  return finish(pos, nor, idx);
}

/** A stroke of constant width painted on a blob along a path in the face plane (fur marks, a smile). */
export function ribbon(b: Blob, path: readonly Pt[], width: number, o: { lift: number; back?: boolean }): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const back = o.back ?? false;
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)];
    const c = path[Math.min(n - 1, i + 1)];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const px = (-(c[1] - a[1]) / l) * width * 0.5;
    const py = ((c[0] - a[0]) / l) * width * 0.5;
    surface(b, path[i][0] + px, path[i][1] + py, o.lift, back, pos, nor);
    surface(b, path[i][0] - px, path[i][1] - py, o.lift, back, pos, nor);
  }
  for (let i = 0; i + 1 < n; i++) {
    const l0 = i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    if (back) idx.push(l0, r1, r0, l0, l1, r1);
    else idx.push(l0, r0, r1, l0, r1, l1);
  }
  return finish(pos, nor, idx);
}

/**
 * A flat band of a ring lying on the ground plane (y = 0), facing up: from angle a0 to a1 (radians,
 * 0 = +Z, growing toward +X) between radii r0 and r1. For ground markers on the unlit glow layer.
 */
export function arcBand(r0: number, r1: number, a0: number, a1: number, seg = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= seg; j++) {
    const a = a0 + ((a1 - a0) * j) / seg;
    pos.push(Math.sin(a) * r0, 0, Math.cos(a) * r0, Math.sin(a) * r1, 0, Math.cos(a) * r1);
    nor.push(0, 1, 0, 0, 1, 0);
  }
  for (let j = 0; j < seg; j++) {
    const i = j * 2;
    idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }
  return finish(pos, nor, idx);
}

// ================================================================ 2. poses

/** Pose channels. Angles in radians, lengths in meters. */
export const P = {
  /** Body pivot offset from its rest position (model space). */
  BX: 0,
  BY: 1,
  BZ: 2,
  /** Body lean: pitch (+ = forward), yaw (+ = turns to its left), roll (+ = left side up). */
  PITCH: 3,
  YAW: 4,
  ROLL: 5,
  /** Somersault angle about Puppet.spinX / spinZ through the spin pivot. */
  SPIN: 6,
  /** Scale of the torso blob (width, height): breathing, squash. */
  TSX: 7,
  TSY: 8,
  /** Head: pitch (+ = chin down), yaw, roll; HDY sinks the head into the body. */
  HP: 9,
  HY: 10,
  HR: 11,
  HDY: 12,
  /** Vertical scale of the eyelids (how far they come down). */
  LIDS: 13,
  /** Left hand: target xyz, space (0 = body space, 1 = model space), fist scale, arm girth, arm length. */
  ALX: 14,
  ALY: 15,
  ALZ: 16,
  ALW: 17,
  ALS: 18,
  ALG: 19,
  ALN: 20,
  ARX: 21,
  ARY: 22,
  ARZ: 23,
  ARW: 24,
  ARS: 25,
  ARG: 26,
  ARN: 27,
  /** Left foot: sole target xyz, pitch (+ = toe down), space (1 = model space: planted, 0 = body space: tucked). */
  FLX: 28,
  FLY: 29,
  FLZ: 30,
  FLP: 31,
  FLW: 32,
  FRX: 33,
  FRY: 34,
  FRZ: 35,
  FRP: 36,
  FRW: 37,
  /** Tail pitch (- = up) and yaw. */
  TP: 38,
  TY: 39,
} as const;
export const POSE_N = 40;
export type Pose = Float32Array;

export interface HandSpec {
  at: V3;
  /** Target is in model space (relative to the ground under the actor) instead of body space. */
  model?: boolean;
  fist?: number;
  girth?: number;
  length?: number;
}
export interface FootSpec {
  at: V3;
  pitch?: number;
  /** Target is in body space (tucked legs) instead of planted in model space. */
  body?: boolean;
}
/** Readable way to write a key pose. `hands` / `feet` give the LEFT side and mirror it to the right. */
export interface PoseSpec {
  body?: V3;
  /** pitch, yaw, roll */
  lean?: V3;
  torso?: readonly [number, number];
  /** pitch, yaw, roll */
  head?: V3;
  headY?: number;
  lids?: number;
  hands?: HandSpec;
  handL?: HandSpec;
  handR?: HandSpec;
  feet?: FootSpec;
  footL?: FootSpec;
  footR?: FootSpec;
  /** pitch, yaw */
  tail?: readonly [number, number];
}

function putHand(p: Pose, o: number, h: HandSpec, sx: number) {
  p[o] = h.at[0] * sx;
  p[o + 1] = h.at[1];
  p[o + 2] = h.at[2];
  p[o + 3] = h.model ? 1 : 0;
  p[o + 4] = h.fist ?? 1;
  p[o + 5] = h.girth ?? 1;
  p[o + 6] = h.length ?? 1;
}

function putFoot(p: Pose, o: number, f: FootSpec, sx: number) {
  p[o] = f.at[0] * sx;
  p[o + 1] = f.at[1];
  p[o + 2] = f.at[2];
  p[o + 3] = f.pitch ?? 0;
  p[o + 4] = f.body ? 0 : 1;
}

/** Make a key pose: a copy of `base` (or a neutral pose) with the given parts replaced. Build time only. */
export function pose(base: Pose | null, s: PoseSpec): Pose {
  const p = new Float32Array(POSE_N);
  if (base) p.set(base);
  else {
    p[P.TSX] = p[P.TSY] = 1;
    p[P.LIDS] = 1;
    p[P.ALS] = p[P.ARS] = p[P.ALG] = p[P.ARG] = p[P.ALN] = p[P.ARN] = 1;
    p[P.FLW] = p[P.FRW] = 1;
  }
  if (s.body) {
    p[P.BX] = s.body[0];
    p[P.BY] = s.body[1];
    p[P.BZ] = s.body[2];
  }
  if (s.lean) {
    p[P.PITCH] = s.lean[0];
    p[P.YAW] = s.lean[1];
    p[P.ROLL] = s.lean[2];
  }
  if (s.torso) {
    p[P.TSX] = s.torso[0];
    p[P.TSY] = s.torso[1];
  }
  if (s.head) {
    p[P.HP] = s.head[0];
    p[P.HY] = s.head[1];
    p[P.HR] = s.head[2];
  }
  if (s.headY !== undefined) p[P.HDY] = s.headY;
  if (s.lids !== undefined) p[P.LIDS] = s.lids;
  if (s.hands) {
    putHand(p, P.ALX, s.hands, 1);
    putHand(p, P.ARX, s.hands, -1);
  }
  if (s.handL) putHand(p, P.ALX, s.handL, 1);
  if (s.handR) putHand(p, P.ARX, s.handR, 1);
  if (s.feet) {
    putFoot(p, P.FLX, s.feet, 1);
    putFoot(p, P.FRX, s.feet, -1);
  }
  if (s.footL) putFoot(p, P.FLX, s.footL, 1);
  if (s.footR) putFoot(p, P.FRX, s.footR, 1);
  if (s.tail) {
    p[P.TP] = s.tail[0];
    p[P.TY] = s.tail[1];
  }
  return p;
}

/** Left-right mirror image of a pose (a left swipe becomes a right swipe). Build time only. */
export function mirrored(src: Pose): Pose {
  const p = new Float32Array(src);
  for (let i = 0; i < 7; i++) {
    p[P.ALX + i] = src[P.ARX + i];
    p[P.ARX + i] = src[P.ALX + i];
  }
  for (let i = 0; i < 5; i++) {
    p[P.FLX + i] = src[P.FRX + i];
    p[P.FRX + i] = src[P.FLX + i];
  }
  for (const i of [P.BX, P.YAW, P.ROLL, P.HY, P.HR, P.ALX, P.ARX, P.FLX, P.FRX, P.TY]) p[i] = -p[i];
  return p;
}

/** out = a + (b - a) * k for every channel. `out` may be `a` or `b`. */
export function mixPose(out: Pose, a: Pose, b: Pose, k: number) {
  for (let i = 0; i < POSE_N; i++) out[i] = a[i] + (b[i] - a[i]) * k;
}

/** out += (b - a) * k: layer the difference between two poses on top of another one. */
export function addPose(out: Pose, a: Pose, b: Pose, k: number) {
  for (let i = 0; i < POSE_N; i++) out[i] += (b[i] - a[i]) * k;
}

// ---------------------------------------------------------------- easing (no allocations)

export const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);
/** 0..1 progress of `t` through [a, b]. */
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const easeOut = (k: number) => 1 - (1 - clamp01(k)) * (1 - clamp01(k));
export const easeIn = (k: number) => clamp01(k) * clamp01(k);
export const smooth = (k: number) => {
  const c = clamp01(k);
  return c * c * (3 - 2 * c);
};
/** Overshoots past 1 and settles (Back.easeOut). */
export const overshoot = (k: number) => {
  const c = clamp01(k) - 1;
  return 1 + c * c * (2.70158 * c + 1.70158);
};
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

// ================================================================ 3. puppet

export interface PuppetOpts {
  /** Ankle (where the leg ends) relative to the foot pivot, for the LEFT foot. */
  ankle: V3;
  /** Body-space point the SPIN channel turns the body around (the middle of the tucked ball). */
  spinPivot: V3;
  /** Body-space direction the LEFT elbow bends toward. Default: out, down and back. */
  pole?: V3;
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _eul = new THREE.Euler();
const _qPose = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _qBody = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qF = new THREE.Quaternion();
const _qT = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _S = new THREE.Vector3();
const _T = new THREE.Vector3();
const _E = new THREE.Vector3();
const _n = new THREE.Vector3();
const _u = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();

/**
 * Drives a yeti rig from a pose. The rig must have these bones, all direct children of "body"
 * except lids (child of head): body, torso, tail, head, lids, armL, foreL, handL, armR, foreR,
 * handR, legL, footL, legR, footR. Arms and legs are modelled hanging straight down from their
 * pivots; segment lengths are read from the bone pivots.
 */
export class Puppet {
  /** Unit ground axis (model space) the SPIN channel turns around. (1, 0) = a forward somersault. */
  spinX = 1;
  spinZ = 0;

  private body: THREE.Bone;
  private torso: THREE.Bone;
  private tail: THREE.Bone;
  private head: THREE.Bone;
  private lids: THREE.Bone;
  private arm: THREE.Bone[];
  private fore: THREE.Bone[];
  private hand: THREE.Bone[];
  private leg: THREE.Bone[];
  private foot: THREE.Bone[];

  private bodyY: number;
  private neckY: number;
  private shoulder = new THREE.Vector3();
  private hip = new THREE.Vector3();
  private ankle = new THREE.Vector3();
  private pivot = new THREE.Vector3();
  private pole = new THREE.Vector3();
  private upper: number;
  private lower: number;
  private legLen: number;

  constructor(rig: RigInstance, o: PuppetOpts) {
    const b = rig.bones;
    this.body = b.body;
    this.torso = b.torso;
    this.tail = b.tail;
    this.head = b.head;
    this.lids = b.lids;
    this.arm = [b.armL, b.armR];
    this.fore = [b.foreL, b.foreR];
    this.hand = [b.handL, b.handR];
    this.leg = [b.legL, b.legR];
    this.foot = [b.footL, b.footR];
    this.head.rotation.order = "YXZ";

    this.bodyY = this.body.position.y;
    this.neckY = this.head.position.y;
    this.shoulder.copy(b.armL.position);
    this.hip.copy(b.legL.position);
    this.upper = b.armL.position.distanceTo(b.foreL.position);
    this.lower = b.foreL.position.distanceTo(b.handL.position);
    this.ankle.set(o.ankle[0], o.ankle[1], o.ankle[2]);
    this.legLen = this.hip.distanceTo(_t1.copy(b.footL.position).add(this.ankle));
    this.pivot.set(o.spinPivot[0], o.spinPivot[1], o.spinPivot[2]);
    const pole = o.pole ?? [0.55, -0.35, -0.75];
    this.pole.set(pole[0], pole[1], pole[2]).normalize();
  }

  apply(p: Pose) {
    // ---- body: lean, then the somersault about the middle of the ball
    _eul.set(p[P.PITCH], p[P.YAW], p[P.ROLL], "YXZ");
    _qPose.setFromEuler(_eul);
    _pos.set(p[P.BX], this.bodyY + p[P.BY], p[P.BZ]);
    const spin = p[P.SPIN];
    if (spin !== 0) {
      _qSpin.setFromAxisAngle(_axis.set(this.spinX, 0, this.spinZ), spin);
      _qBody.multiplyQuaternions(_qSpin, _qPose);
      _t1.copy(this.pivot).applyQuaternion(_qPose);
      _t2.copy(this.pivot).applyQuaternion(_qBody);
      _pos.add(_t1).sub(_t2);
    } else _qBody.copy(_qPose);
    this.body.position.copy(_pos);
    this.body.quaternion.copy(_qBody);
    _qInv.copy(_qBody).invert();

    this.torso.scale.set(p[P.TSX], p[P.TSY], p[P.TSX]);
    this.head.rotation.set(p[P.HP], p[P.HY], p[P.HR]);
    this.head.position.y = this.neckY + p[P.HDY];
    this.lids.scale.y = Math.max(0.001, p[P.LIDS]);
    this.tail.rotation.set(p[P.TP], p[P.TY], 0);

    // ---- arms: two-bone IK toward the hand target; the arm stretches when the target is out of reach
    for (let s = 0; s < 2; s++) {
      const o = s === 0 ? P.ALX : P.ARX;
      const sign = s === 0 ? 1 : -1;
      _S.set(this.shoulder.x * sign, this.shoulder.y, this.shoulder.z);
      _T.set(p[o], p[o + 1], p[o + 2]);
      const w = p[o + 3];
      if (w > 0) {
        _t1.copy(_T).sub(_pos).applyQuaternion(_qInv);
        if (w >= 1) _T.copy(_t1);
        else _T.lerp(_t1, w);
      }
      const girth = p[o + 5];
      const l1 = this.upper * p[o + 6];
      const l2 = this.lower * p[o + 6];
      _n.subVectors(_T, _S);
      let d = _n.length();
      if (d < 1e-4) {
        _n.set(0, -1, 0);
        d = 1e-4;
      } else _n.multiplyScalar(1 / d);
      if (d >= l1 + l2) _E.copy(_S).addScaledVector(_n, (d * l1) / (l1 + l2));
      else {
        const dd = Math.max(d, Math.abs(l1 - l2) + 1e-3);
        const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd);
        const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
        _u.set(this.pole.x * sign, this.pole.y, this.pole.z);
        _u.addScaledVector(_n, -_u.dot(_n));
        if (_u.lengthSq() < 1e-3) _u.set(sign, 0, 0).addScaledVector(_n, -sign * _n.x);
        _u.normalize();
        _E.copy(_S).addScaledVector(_n, a).addScaledVector(_u, h);
      }
      const arm = this.arm[s];
      _t1.subVectors(_E, _S);
      let len = Math.max(1e-3, _t1.length());
      arm.quaternion.setFromUnitVectors(DOWN, _t1.multiplyScalar(1 / len));
      arm.scale.set(girth, len / this.upper, girth);
      const fore = this.fore[s];
      fore.position.copy(_E);
      _t1.subVectors(_T, _E);
      len = Math.max(1e-3, _t1.length());
      fore.quaternion.setFromUnitVectors(DOWN, _t1.multiplyScalar(1 / len));
      fore.scale.set(girth, len / this.lower, girth);
      const hand = this.hand[s];
      hand.position.copy(_T);
      hand.quaternion.copy(fore.quaternion);
      hand.scale.setScalar(p[o + 4]);
    }

    // ---- legs: the foot goes where the pose says, the stub leg stretches from the hip to the ankle
    for (let s = 0; s < 2; s++) {
      const o = s === 0 ? P.FLX : P.FRX;
      const sign = s === 0 ? 1 : -1;
      _T.set(p[o], p[o + 1], p[o + 2]);
      _qF.setFromEuler(_eul.set(p[o + 3], 0, 0, "XYZ"));
      const w = p[o + 4];
      if (w > 0) {
        _t1.copy(_T).sub(_pos).applyQuaternion(_qInv);
        _qT.multiplyQuaternions(_qInv, _qF);
        if (w >= 1) {
          _T.copy(_t1);
          _qF.copy(_qT);
        } else {
          _T.lerp(_t1, w);
          _qF.slerp(_qT, w);
        }
      }
      const foot = this.foot[s];
      foot.position.copy(_T);
      foot.quaternion.copy(_qF);
      _t1.set(this.ankle.x * sign, this.ankle.y, this.ankle.z).applyQuaternion(_qF).add(_T);
      _S.set(this.hip.x * sign, this.hip.y, this.hip.z);
      _t1.sub(_S);
      const len = Math.max(0.02, _t1.length());
      const leg = this.leg[s];
      leg.quaternion.setFromUnitVectors(DOWN, _t1.multiplyScalar(1 / len));
      leg.scale.y = len / this.legLen;
    }
  }
}

// ================================================================ 4. mock player for the viewer demos
// Lofi and the first-person arms are driven by the same PlayerView, so they share one mock sim. The
// presets set the same fields game/src/entities/Player.ts does, with `t` wrapped so every state
// loops in the viewer.

const TOP_SPEED = TUNE.player.speed;
const LIGHT = TUNE.light;

export function mockPlayer(): PlayerView {
  return {
    x: 0,
    z: 0,
    y: 0,
    vx: 0,
    vz: 0,
    r: TUNE.player.radius,
    heading: Math.PI / 2,
    hp: TUNE.player.hp,
    maxHp: TUNE.player.hp,
    dead: false,
    flash: 0,
    warn: null,
    sx: 1,
    sy: 1,
    bob: 0,
    state: "free",
    t: 0,
    phase: "windup",
    combo: 0,
    swingDir: { x: 0, z: 1 },
    dodgeDir: { x: 0, z: 1 },
    moveInput: { x: 0, z: 0 },
    iframes: 0,
    blinking: false,
    tossK: 0,
  };
}

function clear(v: PlayerView, state: PlayerState, t: number) {
  v.state = state;
  v.t = t;
  v.phase = "windup";
  v.combo = 0;
  v.y = 0;
  v.vx = v.vz = 0;
  v.sx = v.sy = 1;
  v.bob = 0;
  v.flash = 0;
  v.warn = null;
  v.dead = false;
  v.hp = v.maxHp;
  v.iframes = 0;
  v.blinking = false;
  v.tossK = 0;
  v.moveInput.x = v.moveInput.z = 0;
}

function simFree(v: PlayerView, t: number, vx: number, vz: number) {
  clear(v, "free", t);
  v.vx = vx;
  v.vz = vz;
  const sp = Math.hypot(vx, vz) / TOP_SPEED;
  v.moveInput.x = vx / TOP_SPEED;
  v.moveInput.z = vz / TOP_SPEED;
  v.bob = sp > 0.1 ? Math.abs(Math.sin(t * 15)) * m(6) * sp : 0;
  v.sx = 1 + Math.sin(t * 3) * 0.015;
  v.sy = 1 - Math.sin(t * 3) * 0.015;
}

function simSwing(v: PlayerView, combo: number, phase: SwingPhase, t: number) {
  const d = TUNE.light[combo];
  clear(v, "attack", t);
  v.combo = combo;
  v.phase = phase;
  if (phase === "windup") {
    v.vx = v.swingDir.x * d.lunge;
    v.vz = v.swingDir.z * d.lunge;
    v.sx = 0.92;
    v.sy = 1.08;
  } else if (phase === "active") {
    v.sx = 1.1;
    v.sy = 0.92;
  }
}

function simHeavy(v: PlayerView, phase: "windup" | "recover", t: number) {
  const h = TUNE.heavy;
  clear(v, "heavy", t);
  v.phase = phase;
  if (phase === "windup") {
    const k = t / h.windup;
    v.sx = 1 + 0.18 * k;
    v.sy = 1 - 0.2 * k;
    v.y = Math.sin(k * Math.PI) * m(26);
    v.warn = Math.floor(t * 30) % 2 === 0 ? COLOR.gold : null;
  } else {
    v.sx = 1.12 - 0.12 * Math.min(1, t / 0.15);
    v.sy = 0.88 + 0.12 * Math.min(1, t / 0.15);
  }
}

function simDodge(v: PlayerView, t: number, dx: number, dz: number) {
  const p = TUNE.player;
  clear(v, "dodge", t);
  const k = t / p.dodgeTime;
  const sp = p.dodgeSpeed * (1 - 0.65 * k * k);
  v.dodgeDir.x = dx;
  v.dodgeDir.z = dz;
  v.vx = dx * sp;
  v.vz = dz * sp;
  v.sx = v.sy = 0.9;
  v.iframes = Math.max(0, p.dodgeIframes - t);
}

function simGrabbed(v: PlayerView, t: number) {
  clear(v, "grabbed", t);
  v.sx = 0.9;
  v.sy = 1.15;
}

function simTossed(v: PlayerView, t: number) {
  const T = TUNE.toss;
  clear(v, "tossed", t);
  const k = Math.min(1, t / T.time);
  v.tossK = k;
  v.y = 4 * T.height * k * (1 - k);
  v.vz = 0;
}

function simLand(v: PlayerView, t: number) {
  clear(v, "land", t);
  v.sx = 1 + 0.25 * Math.max(0, 1 - t / 0.18);
  v.sy = 1 - 0.2 * Math.max(0, 1 - t / 0.18);
  v.iframes = Math.max(0, 0.25 - t);
}

function simHurt(v: PlayerView, t: number) {
  clear(v, "hurt", t);
  v.hp = 60;
  v.flash = Math.max(0, HIT_FLASH - t);
  v.iframes = TUNE.player.hurtIframes - t;
  // knocked straight back, slowing under friction
  v.vz = -Math.max(0, 5 - TUNE.player.friction * 0.7 * t);
  v.blinking = Math.floor(v.iframes * 20) % 2 === 0;
}

function simDead(v: PlayerView, t: number, kx: number, kz: number) {
  clear(v, "dead", t);
  v.dead = true;
  v.hp = 0;
  // the knockback of the killing blow, dying away under friction
  const k = Math.max(0, 1 - (TUNE.player.friction * t) / Math.max(0.01, Math.hypot(kx, kz)));
  v.vx = kx * k;
  v.vz = kz * k;
}

export const PLAYER_PRESETS: Record<string, (v: PlayerView, time: number) => void> = {
    idle: (v, t) => simFree(v, t, 0, 0),
    run: (v, t) => simFree(v, t, 0, TOP_SPEED),
    "run-strafe": (v, t) => simFree(v, t, TOP_SPEED, 0),
    "run-back": (v, t) => simFree(v, t, 0, -TOP_SPEED),
    dodge: (v, t) => simDodge(v, t % TUNE.player.dodgeTime, 0, 1),
    "dodge-side": (v, t) => simDodge(v, t % TUNE.player.dodgeTime, 1, 0),
    "light1-windup": (v, t) => simSwing(v, 0, "windup", t % LIGHT[0].windup),
    "light1-hit": (v, t) => simSwing(v, 0, "active", t % LIGHT[0].active),
    // (recover stills are offset to land on the follow-through, not on the last frame)
    "light1-recover": (v, t) => simSwing(v, 0, "recover", (t + 0.05) % LIGHT[0].recover),
    "light2-windup": (v, t) => simSwing(v, 1, "windup", t % LIGHT[1].windup),
    "light2-hit": (v, t) => simSwing(v, 1, "active", t % LIGHT[1].active),
    "light2-recover": (v, t) => simSwing(v, 1, "recover", (t + 0.05) % LIGHT[1].recover),
    "light3-windup": (v, t) => simSwing(v, 2, "windup", t % LIGHT[2].windup),
    "light3-hit": (v, t) => simSwing(v, 2, "active", t % LIGHT[2].active),
    "light3-recover": (v, t) => simSwing(v, 2, "recover", (t + 0.17) % LIGHT[2].recover),
    // Offset so the default still (time 0.5) shows the fists overhead on a frame without the gold flicker.
    "heavy-windup": (v, t) => simHeavy(v, "windup", (t + 0.285) % TUNE.heavy.windup),
    "heavy-warn": (v, t) => {
      simHeavy(v, "windup", (t + 0.285) % TUNE.heavy.windup);
      v.warn = COLOR.gold;
    },
    "heavy-slam": (v, t) => simHeavy(v, "recover", t % TUNE.heavy.recover),
    // Offset so the default still (time 0.5) is the peak of the flinch on a frame the blink leaves solid.
    hurt: (v, t) => simHurt(v, (t + 0.01) % 0.2),
    dead: (v, t) => simDead(v, t % 2.5, 0, 0),
    // killed by a blow from behind and to the side: it is shoved forward and lands on its face
    "dead-front": (v, t) => simDead(v, t % 2.5, 3, 6),
    grabbed: (v, t) => simGrabbed(v, t % TUNE.toss.grab),
    // Offset so the default still (time 0.5) is the cannonball on its way up, not the launch frame.
    tossed: (v, t) => simTossed(v, (t + 0.075) % TUNE.toss.time),
    land: (v, t) => simLand(v, t % 0.18),
    blinking: (v, t) => {
      simFree(v, t, 0, 0);
      v.iframes = 0.5;
      v.blinking = Math.floor(t * 20 + 0.5) % 2 === 0;
    },
    flash: (v, t) => {
      simHurt(v, 0.04);
      v.t = 0.04 + (t % 0.05);
      v.blinking = false;
    },
    // ---- whole moves, for strips and playback
    combo: (v, time) => {
      let t = time % 1.5;
      for (let c = 0; c < 3; c++) {
        const d = LIGHT[c];
        const rec = c < 2 ? 0.1 : d.recover;
        if (t < d.windup) return simSwing(v, c, "windup", t);
        t -= d.windup;
        if (t < d.active) return simSwing(v, c, "active", t);
        t -= d.active;
        if (t < rec) return simSwing(v, c, "recover", t);
        t -= rec;
      }
      simFree(v, t, 0, 0);
    },
    heavy: (v, time) => {
      const t = time % 1.2;
      if (t < TUNE.heavy.windup) simHeavy(v, "windup", t);
      else if (t < TUNE.heavy.windup + TUNE.heavy.recover) simHeavy(v, "recover", t - TUNE.heavy.windup);
      else simFree(v, t - TUNE.heavy.windup - TUNE.heavy.recover, 0, 0);
    },
    toss: (v, time) => {
      const T = TUNE.toss;
      const t = time % 1.4;
      if (t < T.grab) simGrabbed(v, t);
      else if (t < T.grab + T.time) simTossed(v, t - T.grab);
      else if (t < T.grab + T.time + 0.18) simLand(v, t - T.grab - T.time);
      else simFree(v, t - T.grab - T.time - 0.18, 0, 0);
    },
};

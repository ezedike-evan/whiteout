// Shared pieces of the three regular enemies (imp, archer, brute).
//
//  - Geometry the toon toolkit has no preset for: art "painted" on a curved body (patch, ribbon),
//    crystals, and part orientation helpers. All of it is plain BufferGeometry built in code and
//    handed to Rig.add() like any primitive.
//  - Small animation curves.
//  - The mock EnemyView and the sim timelines (taken from game/src/entities/Enemy.ts) that the
//    three viewer demos play.

import * as THREE from "three";
import { COLOR, m } from "../../config";
import type { EnemyKind, EnemyView } from "../../sim/views";
import type { V3 } from "../toon";

export type P2 = readonly [number, number];

// ---------------------------------------------------------------- orientation

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();

function eulerTo(ax: 0 | 1 | 2, x: number, y: number, z: number, spin: number): V3 {
  _from.set(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0);
  _q.setFromUnitVectors(_from, _to.set(x, y, z).normalize());
  if (spin) _q.multiply(_q2.setFromAxisAngle(_from, spin));
  _e.setFromQuaternion(_q, "XYZ");
  return [_e.x, _e.y, _e.z];
}

/**
 * PartOpts.rot that points a primitive's +Y axis (cones, cylinders, capsules) along (x, y, z).
 * `spin` turns it about its own axis first.
 */
export const alongY = (x: number, y: number, z: number, spin = 0): V3 => eulerTo(1, x, y, z, spin);
/** PartOpts.rot that points a part's +Z axis (crystals) along (x, y, z). */
export const alongZ = (x: number, y: number, z: number, spin = 0): V3 => eulerTo(2, x, y, z, spin);

const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _bm = new THREE.Matrix4();
/**
 * PartOpts.rot that points a part's +Z axis along `z` and keeps its +X axis as near to `x` as that
 * allows (so a flat crystal lies in the plane you want).
 */
export function frame(z: V3, x: V3): V3 {
  _bz.set(z[0], z[1], z[2]).normalize();
  _by.crossVectors(_bz, _bx.set(x[0], x[1], x[2])).normalize();
  _bx.crossVectors(_by, _bz);
  _e.setFromRotationMatrix(_bm.makeBasis(_bx, _by, _bz), "XYZ");
  return [_e.x, _e.y, _e.z];
}

// ---------------------------------------------------------------- art on a surface

/**
 * Where a point of the flat 2D art lands on a body: (x, y) is in the "face plane" (the model seen
 * from the front, relative to the surface centre); the function writes the model-space point into
 * `p` and the surface normal into `n`. Seen from the front the art keeps its drawn shape exactly.
 */
export type Surface = (x: number, y: number, p: THREE.Vector3, n: THREE.Vector3) => void;

/** The front (+Z side) of an ellipsoid centred on (cx, cy, cz) with radii (a, b, c). */
export function ellipsoid(cx: number, cy: number, cz: number, a: number, b: number, c: number): Surface {
  return (x, y, p, n) => {
    const u = x / a;
    const v = y / b;
    const w = Math.sqrt(Math.max(0.03, 1 - u * u - v * v));
    p.set(cx + x, cy + y, cz + c * w);
    n.set(x / (a * a), y / (b * b), w / c).normalize();
  };
}

/**
 * A flat facet that leans: the plane through (y0, z0) and (y1, z1), level along x. For art on the
 * front face of a crystal; (x, y) are plain model-space coordinates.
 */
export function facet(y0: number, z0: number, y1: number, z1: number): Surface {
  const k = (z1 - z0) / (y1 - y0);
  const nl = Math.hypot(k, 1);
  return (x, y, p, n) => {
    p.set(x, y, z0 + (y - y0) * k);
    n.set(0, -k / nl, 1 / nl);
  };
}

/**
 * The front of a body of revolution about the Y axis (a lathe), squashed front-to-back by `depth`:
 * `radius(y)` is its profile. (x, y) are plain model-space coordinates.
 */
export function lathe(radius: (y: number) => number, depth = 1): Surface {
  return (x, y, p, n) => {
    const r = radius(y);
    const w = Math.sqrt(Math.max(r * r * 0.03, r * r - x * x));
    const slope = (radius(y + 0.01) - radius(y - 0.01)) / 0.02;
    p.set(x, y, depth * w);
    n.set(x, -r * slope, w / depth).normalize();
  };
}

/** The matching mesh for lathe(): `rings` rows between y0 and y1 (closer together at the ends). */
export function latheGeo(radius: (y: number) => number, y0: number, y1: number, rings = 12, around = 16): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= rings; i++) {
    const y = (y0 + y1) / 2 - (Math.cos((i / rings) * Math.PI) * (y1 - y0)) / 2;
    pts.push(new THREE.Vector2(i === 0 || i === rings ? 0 : radius(y), y));
  }
  return new THREE.LatheGeometry(pts, around);
}

export interface ArtOpts {
  /** Height above the surface. Stack overlapping art by giving it different lifts. Default 0.012. */
  lift?: number;
  /** Depth of the wall around the edge, sunk into the body so the art never floats. Default 0.04. */
  skirt?: number;
  /** Subdivisions along each edge, so the art follows the curve. Default 2. */
  sub?: number;
  /** Rings between the middle and the edge (patch only). Default 2. */
  rings?: number;
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();

class Mesher {
  pos: number[] = [];
  nor: number[] = [];
  idx: number[] = [];

  constructor(private surf: Surface) {}

  /** Add the surface point under (x, y), raised by h along the normal. */
  put(x: number, y: number, h: number): number {
    this.surf(x, y, _p, _n);
    this.pos.push(_p.x + _n.x * h, _p.y + _n.y * h, _p.z + _n.z * h);
    this.nor.push(_n.x, _n.y, _n.z);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    const P = this.pos;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    // Pointed ends make slivers with no area: leave them out.
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-9) return;
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setIndex(this.idx);
    return g;
  }
}

/**
 * A filled shape painted on a body. `pts` is a convex outline in the face plane, counter-clockwise
 * seen from the front. It is tessellated and wrapped onto `surf`, slightly raised, with a wall
 * around it that sinks into the body.
 */
export function patch(pts: readonly P2[], surf: Surface, o: ArtOpts = {}): THREE.BufferGeometry {
  const lift = o.lift ?? 0.012;
  const skirt = o.skirt ?? 0.04;
  const K = Math.max(1, o.rings ?? 2);
  const M = Math.max(1, o.sub ?? 2);
  const g = new Mesher(surf);
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p[0] / pts.length;
    cy += p[1] / pts.length;
  }
  const centre = g.put(cx, cy, lift);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const rows: number[][] = [];
    for (let j = 1; j <= K; j++) {
      // Rings crowd toward the edge, where a round body curves away fastest.
      const f = 1 - Math.pow(1 - j / K, 1.7);
      const row: number[] = [];
      for (let k = 0; k <= M; k++) {
        const ex = a[0] + ((b[0] - a[0]) * k) / M;
        const ey = a[1] + ((b[1] - a[1]) * k) / M;
        row.push(g.put(cx + (ex - cx) * f, cy + (ey - cy) * f, lift));
      }
      rows.push(row);
    }
    for (let k = 0; k < M; k++) {
      g.tri(centre, rows[0][k], rows[0][k + 1]);
      for (let j = 0; j + 1 < K; j++) g.quad(rows[j][k], rows[j + 1][k], rows[j + 1][k + 1], rows[j][k + 1]);
      if (skirt > 0) {
        const x0 = a[0] + ((b[0] - a[0]) * k) / M;
        const y0 = a[1] + ((b[1] - a[1]) * k) / M;
        const x1 = a[0] + ((b[0] - a[0]) * (k + 1)) / M;
        const y1 = a[1] + ((b[1] - a[1]) * (k + 1)) / M;
        g.quad(rows[K - 1][k], g.put(x0, y0, -skirt), g.put(x1, y1, -skirt), rows[K - 1][k + 1]);
      }
    }
  }
  return g.build();
}

/**
 * A stroke painted on a body: a mitred band through `pts` (face plane), wrapped onto `surf`.
 * `width` is one number or one per point (0 at an end makes it pointed, like a crack).
 */
export function ribbon(pts: readonly P2[], width: number | readonly number[], surf: Surface, o: ArtOpts = {}): THREE.BufferGeometry {
  const lift = o.lift ?? 0.012;
  const skirt = o.skirt ?? 0.04;
  const M = Math.max(1, o.sub ?? 2);
  const n = pts.length;
  const L: P2[] = [];
  const R: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let ax = p[0] - a[0];
    let ay = p[1] - a[1];
    let bx = b[0] - p[0];
    let by = b[1] - p[1];
    const al = Math.hypot(ax, ay);
    const bl = Math.hypot(bx, by);
    if (al > 1e-9) {
      ax /= al;
      ay /= al;
    }
    if (bl > 1e-9) {
      bx /= bl;
      by /= bl;
    }
    if (al <= 1e-9) {
      ax = bx;
      ay = by;
    }
    if (bl <= 1e-9) {
      bx = ax;
      by = ay;
    }
    // Mitre: the bisector of the two segments' left normals, lengthened so the band keeps its width.
    let nx = -(ay + by);
    let ny = ax + bx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const cos = Math.max(0.5, nx * -ay + ny * ax);
    const w = (typeof width === "number" ? width : width[i]) / 2 / cos;
    L.push([p[0] + nx * w, p[1] + ny * w]);
    R.push([p[0] - nx * w, p[1] - ny * w]);
  }
  const g = new Mesher(surf);
  const mix = (a: P2, b: P2, k: number): P2 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  for (let i = 0; i + 1 < n; i++) {
    let lt = -1;
    let rt = -1;
    let lb = -1;
    let rb = -1;
    for (let k = 0; k <= M; k++) {
      const l = mix(L[i], L[i + 1], k / M);
      const r = mix(R[i], R[i + 1], k / M);
      const lt2 = g.put(l[0], l[1], lift);
      const rt2 = g.put(r[0], r[1], lift);
      const lb2 = skirt > 0 ? g.put(l[0], l[1], -skirt) : -1;
      const rb2 = skirt > 0 ? g.put(r[0], r[1], -skirt) : -1;
      if (k > 0) {
        g.quad(rt, rt2, lt2, lt);
        if (skirt > 0) {
          g.quad(lt, lt2, lb2, lb);
          g.quad(rt2, rt, rb, rb2);
        }
      } else if (i === 0 && skirt > 0) g.quad(lt2, lb2, rb2, rt2);
      if (k === M && i === n - 2 && skirt > 0) g.quad(rt2, rb2, lb2, lt2);
      lt = lt2;
      rt = rt2;
      lb = lb2;
      rb = rb2;
    }
  }
  return g.build();
}

/** A round outline for patch(): `sides` corners, counter-clockwise. */
export function disc(cx: number, cy: number, r: number, sides = 12): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/** Mirror face-plane points left / right. Keeps a patch outline counter-clockwise. */
export const mirror = (pts: readonly P2[]): P2[] => pts.map((p): P2 => [-p[0], p[1]]).reverse();
/** Scale face-plane points (px of the svg art to meters, for example) and move them. */
export const place = (pts: readonly P2[], k: number, ox = 0, oy = 0): P2[] => pts.map((p): P2 => [p[0] * k + ox, p[1] * k + oy]);

// ---------------------------------------------------------------- crystals

/**
 * Faceted crystal along +Z: a ring of `sides` corners (radius rx / ry) at z = 0, a tip at +front and
 * a tip at -back. Flat shaded. 4 sides is a shard, 6 a quartz point.
 */
export function crystal(sides: number, rx: number, ry: number, front: number, back: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const x0 = Math.cos(a0) * rx;
    const y0 = Math.sin(a0) * ry;
    const x1 = Math.cos(a1) * rx;
    const y1 = Math.sin(a1) * ry;
    pos.push(0, 0, front, x0, y0, 0, x1, y1, 0);
    pos.push(0, 0, -back, x1, y1, 0, x0, y0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- curves

export const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0..1 progress of `t` between a and b. */
export const span = (t: number, a: number, b: number) => sat((t - a) / (b - a));
/** A damped wobble that starts at 1: follow-through after a snap. */
export const ring = (t: number, freq: number, decay: number) => Math.exp(-decay * t) * Math.cos(freq * t);
/** A damped wobble that starts at 0 and kicks toward +1. */
export const kick = (t: number, freq: number, decay: number) => Math.exp(-decay * t) * Math.sin(freq * t);

// ---------------------------------------------------------------- viewer demos

/** A full mock view with idle defaults: standing still at the origin, facing +Z. */
export function mockEnemy(kind: EnemyKind, r: number, hp: number): EnemyView {
  return {
    x: 0,
    z: 0,
    y: 0,
    vx: 0,
    vz: 0,
    r,
    heading: Math.PI / 2,
    hp,
    maxHp: hp,
    dead: false,
    flash: 0,
    warn: null,
    sx: 1,
    sy: 1,
    bob: 0,
    kind,
    state: "chase",
    t: 0,
    lockDir: { x: 0, z: 1 },
    lockPoint: { x: 0, z: 6 },
    poise: kind === "brute",
  };
}

export type Step = (v: EnemyView, t: number) => void;

/** Everything a timeline step may have touched, back to idle. The attack is aimed straight ahead. */
export function rest(v: EnemyView) {
  v.y = 0;
  v.vx = 0;
  v.vz = 0;
  v.flash = 0;
  v.warn = null;
  v.sx = 1;
  v.sy = 1;
  v.bob = 0;
  v.hp = v.maxHp;
  v.dead = false;
  v.state = "chase";
  v.t = 0;
  v.lockDir.x = Math.cos(v.heading);
  v.lockDir.z = Math.sin(v.heading);
  v.lockPoint.x = v.x + v.lockDir.x * 6;
  v.lockPoint.z = v.z + v.lockDir.z * 6;
}

/** Set the ground velocity relative to where the mock faces: `fwd` m/s ahead, `left` m/s to its left. */
export function drive(v: EnemyView, fwd: number, left = 0) {
  const c = Math.cos(v.heading);
  const s = Math.sin(v.heading);
  v.vx = fwd * c + left * s;
  v.vz = fwd * s - left * c;
}

/**
 * A preset that plays timeline steps one after the other and loops: [seconds, step] pairs. Short
 * states are given a lead-in (the state the sim comes from), so the transition can be checked and
 * the viewer's default time (0.5 s) lands inside the state the preset is named after.
 */
export function timeline(...steps: readonly (readonly [number, Step])[]): Step {
  let total = 0;
  for (const s of steps) total += s[0];
  return (v, time) => {
    rest(v);
    let t = time % total;
    for (const s of steps) {
      if (t < s[0]) {
        s[1](v, t);
        return;
      }
      t -= s[0];
    }
  };
}

/** The 2D game's telegraph flicker: ember on alternate 1/18 s. */
export const flicker = (t: number) => (Math.floor(t * 18) % 2 === 0 ? COLOR.ember : null);

/** Enemy.ts "spawn": 0.55 s, sy 0 -> 1, sx 1.3 -> 1. */
export const simSpawn: Step = (v, t) => {
  v.state = "spawn";
  v.t = t;
  v.sy = Math.min(1, t / 0.55);
  v.sx = 1.3 - 0.3 * v.sy;
};

/** Not there yet (the moment before the spawn starts). */
export const simUnborn: Step = (v) => {
  v.state = "spawn";
  v.t = 0;
  v.sy = 0;
  v.sx = 1.3;
};

/** Enemy.ts "dying": 0.18 s, sx = sy -> 0.01, with the hit flash of the killing blow. */
export const simDying: Step = (v, t) => {
  v.state = "dying";
  v.t = t;
  v.hp = 0;
  v.sx = v.sy = Math.max(0.01, 1 - t / 0.18);
  v.flash = Math.max(0, 0.09 - t);
};

/** Already removed by the game (after "dying"). */
export const simGone: Step = (v) => {
  v.state = "dying";
  v.t = 0.18;
  v.hp = 0;
  v.dead = true;
  v.sx = v.sy = 0.01;
};

/**
 * Enemy.ts "stagger": sx 1.1, sy 0.9, white flash 0.09 s, knocked straight back at `kb` m/s and
 * braking at 1400 px/s2.
 */
export const simStagger =
  (kb: number): Step =>
  (v, t) => {
    v.state = "stagger";
    v.t = t;
    v.sx = 1.1;
    v.sy = 0.9;
    v.flash = Math.max(0, 0.09 - t);
    drive(v, -Math.max(0, kb - m(1400) * t));
  };

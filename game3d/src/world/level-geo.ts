// Small building kit for the level art (src/world/level.ts and its level-*.ts helpers).
// Everything here runs once, when the level is built. Nothing in this file is per-frame code.
//
// Two collectors feed mergeParts() in render/toon.ts:
//   Soup   flat-shaded triangles (rock, ice, masonry): one part per color.
//   Lumps  smooth-shaded closed shapes (snow): one indexed part per color.

import * as THREE from "three";
import type { StaticPart } from "../render/toon";
import { BOUNDS } from "./layout";

export type P3 = [number, number, number];

/** Deterministic random numbers (mulberry32), so the pass is the same on every load. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mix two sRGB hex colors (0 = a, 1 = b). */
export function mixHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const r = Math.round(ar + (((b >> 16) & 255) - ar) * t);
  const g = Math.round(ag + (((b >> 8) & 255) - ag) * t);
  const bl = Math.round(ab + ((b & 255) - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** "#rrggbb" for canvas painting. */
export const css = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;
/** "rgba(...)" for canvas painting. */
export const rgba = (hex: number, a: number) => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;

// ---------------------------------------------------------------- where things may stand

/**
 * How far a ground point is outside the actor clamp, measured to the BOUNDS rectangle grown
 * equally on all four sides (so "outside >= RIM.band" is exactly "beyond the rim", corners
 * included, and it lines up with CAM_BOUNDS, which is grown the same way). Negative = inside.
 */
export function outside(x: number, z: number): number {
  return Math.max(BOUNDS.minX - x, x - BOUNDS.maxX, BOUNDS.minZ - z, z - BOUNDS.maxZ);
}

/** Push a point out until it is at least `min` meters outside BOUNDS (moves it the short way). */
export function keepOut(p: P3, min: number): void {
  const dx = Math.max(BOUNDS.minX - p[0], p[0] - BOUNDS.maxX);
  const dz = Math.max(BOUNDS.minZ - p[2], p[2] - BOUNDS.maxZ);
  if (Math.max(dx, dz) >= min) return;
  if (dx >= dz) p[0] = p[0] < (BOUNDS.minX + BOUNDS.maxX) / 2 ? BOUNDS.minX - min : BOUNDS.maxX + min;
  else p[2] = p[2] < (BOUNDS.minZ + BOUNDS.maxZ) / 2 ? BOUNDS.minZ - min : BOUNDS.maxZ + min;
}

export interface RingPoint {
  x: number;
  z: number;
  /** Outward normal (away from the arena). */
  nx: number;
  nz: number;
  /** Direction of travel: clockwise seen from above, starting at the north-west corner going east. */
  tx: number;
  tz: number;
  /** Angle of the direction of travel on the ground: atan2(tz, tx). */
  rot: number;
}

/** Length of the rectangle `d` meters outside BOUNDS. */
export function ringLength(d: number): number {
  return 2 * (BOUNDS.maxX - BOUNDS.minX + 2 * d) + 2 * (BOUNDS.maxZ - BOUNDS.minZ + 2 * d);
}

/** Point at arc length `s` on the rectangle `d` meters outside BOUNDS (wraps around). */
export function ringAt(d: number, s: number, out: RingPoint): RingPoint {
  const w = BOUNDS.maxX - BOUNDS.minX + 2 * d;
  const h = BOUNDS.maxZ - BOUNDS.minZ + 2 * d;
  const len = 2 * (w + h);
  let t = ((s % len) + len) % len;
  let nx = 0;
  let nz = 0;
  if (t < w) {
    out.x = BOUNDS.minX - d + t;
    out.z = BOUNDS.minZ - d;
    nz = -1;
  } else if ((t -= w) < h) {
    out.x = BOUNDS.maxX + d;
    out.z = BOUNDS.minZ - d + t;
    nx = 1;
  } else if ((t -= h) < w) {
    out.x = BOUNDS.maxX + d - t;
    out.z = BOUNDS.maxZ + d;
    nz = 1;
  } else {
    t -= w;
    out.x = BOUNDS.minX - d;
    out.z = BOUNDS.maxZ + d - t;
    nx = -1;
  }
  out.nx = nx;
  out.nz = nz;
  out.tx = -nz;
  out.tz = nx;
  out.rot = Math.atan2(out.tz, out.tx);
  return out;
}

export const newRingPoint = (): RingPoint => ({ x: 0, z: 0, nx: 0, nz: -1, tx: 1, tz: 0, rot: 0 });

// ---------------------------------------------------------------- footprints and rings

/** An irregular polygon outline: angles and radius factors, shared by every ring of one shape. */
export interface Foot {
  ang: number[];
  rad: number[];
}

export function foot(n: number, rnd: () => number, angJitter = 0.5, radJitter = 0.12): Foot {
  const ang: number[] = [];
  const rad: number[] = [];
  const start = rnd() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    ang.push(start + ((i + (rnd() - 0.5) * angJitter) / n) * Math.PI * 2);
    rad.push(1 + (rnd() - 0.5) * 2 * radJitter);
  }
  return { ang, rad };
}

/**
 * One ring of a shape: the footprint scaled to half-sizes `a` (along `rot`) and `b` (across), at
 * height `y`. Angles run counter-clockwise in (x, z), which is what Soup.band / Soup.fan expect.
 * `boxy` < 1 squares the outline off (0.5 = nearly a box), 1 = ellipse.
 */
export function ringOf(f: Foot, cx: number, cz: number, y: number, a: number, b: number, rot = 0, boxy = 1): P3[] {
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const out: P3[] = [];
  for (let i = 0; i < f.ang.length; i++) {
    let c = Math.cos(f.ang[i]);
    let s = Math.sin(f.ang[i]);
    if (boxy !== 1) {
      c = Math.sign(c) * Math.pow(Math.abs(c), boxy);
      s = Math.sign(s) * Math.pow(Math.abs(s), boxy);
    }
    const u = c * a * f.rad[i];
    const v = s * b * f.rad[i];
    out.push([cx + u * cr - v * sr, y, cz + u * sr + v * cr]);
  }
  return out;
}

// ---------------------------------------------------------------- collectors

/** Flat-shaded triangles, grouped by color. Wind triangles counter-clockwise seen from outside. */
export class Soup {
  private buckets = new Map<number, number[]>();
  triangles = 0;

  tri(a: P3, b: P3, c: P3, color: number): void {
    let arr = this.buckets.get(color);
    if (!arr) this.buckets.set(color, (arr = []));
    arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.triangles++;
  }

  /** a, b, c, d counter-clockwise seen from outside. */
  quad(a: P3, b: P3, c: P3, d: P3, color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Wall between two rings of equal length (see ringOf), facing outward. */
  band(lower: P3[], upper: P3[], color: (seg: number) => number): void {
    const n = lower.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const c = color(i);
      this.tri(lower[i], upper[i], upper[j], c);
      this.tri(lower[i], upper[j], lower[j], c);
    }
  }

  /** Close a ring with a fan to `tip`: a roof when `up`, a floor otherwise. */
  fan(ring: P3[], tip: P3, color: (seg: number) => number, up = true): void {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (up) this.tri(tip, ring[j], ring[i], color(i));
      else this.tri(tip, ring[i], ring[j], color(i));
    }
  }

  /**
   * A block from a front face and the matching back face (corner i of `back` sits behind corner i
   * of `front`). The front may be given in either winding: it is fixed to face away from the back.
   */
  slab(front: P3[], back: P3[], colorFront: number, colorSide: (edge: number) => number, colorBack = colorFront): void {
    const n = front.length;
    // Normal of the front polygon (Newell), compared with the front-to-back direction.
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < n; i++) {
      const p = front[i];
      const q = front[(i + 1) % n];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
    }
    const dx = back[0][0] - front[0][0];
    const dy = back[0][1] - front[0][1];
    const dz = back[0][2] - front[0][2];
    const flip = nx * dx + ny * dy + nz * dz > 0;
    const f = flip ? front.slice().reverse() : front;
    const b = flip ? back.slice().reverse() : back;
    for (let i = 1; i + 1 < n; i++) {
      this.tri(f[0], f[i], f[i + 1], colorFront);
      this.tri(b[0], b[i + 1], b[i], colorBack);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad(f[i], b[i], b[j], f[j], colorSide(flip ? (2 * n - 2 - i) % n : i));
    }
  }

  parts(outline = true): StaticPart[] {
    const out: StaticPart[] = [];
    for (const [color, arr] of this.buckets) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(arr), 3));
      out.push({ geo, color, flat: true, outline });
    }
    return out;
  }
}

/** Smooth-shaded shapes with shared vertices, grouped by color. */
export class Lumps {
  private buckets = new Map<number, { pos: number[]; idx: number[] }>();
  triangles = 0;

  /** One shape: its own vertices and triangles (indices into `verts`, counter-clockwise from outside). */
  add(verts: P3[], tris: number[], color: number): void {
    let b = this.buckets.get(color);
    if (!b) this.buckets.set(color, (b = { pos: [], idx: [] }));
    const base = b.pos.length / 3;
    for (const v of verts) b.pos.push(v[0], v[1], v[2]);
    for (const t of tris) b.idx.push(base + t);
    this.triangles += tris.length / 3;
  }

  /**
   * A soft mound: rings (bottom first, see ringOf) closed by a tip. With `floor` the bottom ring is
   * closed too (for shapes that hang in the air, like a snow cap).
   */
  dome(rings: P3[][], tip: P3, color: number, floor?: P3): void {
    const n = rings[0].length;
    const verts: P3[] = [];
    const tris: number[] = [];
    for (const r of rings) for (const p of r) verts.push(p);
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const l0 = k * n + i;
        const l1 = k * n + j;
        const u0 = (k + 1) * n + i;
        const u1 = (k + 1) * n + j;
        tris.push(l0, u0, u1, l0, u1, l1);
      }
    }
    const top = (rings.length - 1) * n;
    const tipI = verts.push(tip) - 1;
    for (let i = 0; i < n; i++) tris.push(tipI, top + ((i + 1) % n), top + i);
    if (floor) {
      const fI = verts.push(floor) - 1;
      for (let i = 0; i < n; i++) tris.push(fI, i, (i + 1) % n);
    }
    this.add(verts, tris, color);
  }

  parts(outline = true): StaticPart[] {
    const out: StaticPart[] = [];
    for (const [color, b] of this.buckets) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b.pos), 3));
      geo.setIndex(b.idx);
      geo.computeVertexNormals();
      out.push({ geo, color, outline });
    }
    return out;
  }
}

// ---------------------------------------------------------------- baked cel shading

// The stage's two lights (render/stage.ts) and the shared cel ramp (render/toon.ts), as numbers.
// MUST match those files: the cliffs are lit here, once, instead of per pixel on the GPU.
const KEY_DIR = new THREE.Vector3(-9, 14, 11).normalize();
const AMBIENT = new THREE.Color(0xc2d1ff).multiplyScalar(0.78);
const KEY = new THREE.Color(0xfff0a6).multiplyScalar(0.58);
/** The ramp's steps: shadow below -0.25, a thin mid band up to 0, fully lit above. */
const RAMP_MID = 140 / 255;

/**
 * Light a merged, vertex-colored geometry once and store the result in its colors, so it can be
 * drawn with an unlit material. The big static walls fill most of the screen, and on the target
 * GPU (Intel HD 520) the per-pixel cost of the toon material there is the largest single item of
 * the frame. For flat-shaded parts the result is exactly what toonMat() would draw. Smooth parts
 * get the cel steps per vertex (a soft edge instead of a hard one).
 *
 * Only for scenery that never moves and never needs the hit-flash tint.
 */
export function bakeLight(geo: THREE.BufferGeometry): void {
  const nor = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  for (let i = 0; i < col.count; i++) {
    const d = nor.getX(i) * KEY_DIR.x + nor.getY(i) * KEY_DIR.y + nor.getZ(i) * KEY_DIR.z;
    const g = d < -0.25 ? 0 : d < 0 ? RAMP_MID : 1;
    col.setXYZ(i, col.getX(i) * (AMBIENT.r + KEY.r * g), col.getY(i) * (AMBIENT.g + KEY.g * g), col.getZ(i) * (AMBIENT.b + KEY.b * g));
  }
  col.needsUpdate = true;
}

/** Free the scratch geometries handed to mergeParts() (it keeps its own copies). */
export function dropParts(parts: StaticPart[]): void {
  for (const p of parts) p.geo.dispose();
}

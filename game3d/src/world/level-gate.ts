// The frozen gate in the north cliff (GATE in layout.ts): a pointed stone arch set in a rock face
// between two towers, sealed with a wall of ice that RIMEJAW bursts out of.
//
//   buildGate()   static parts: frame blocks, keystone with ice horns, rock face, towers, the dark
//                 passage behind the ice, icicles, and the steps that replace the snow bank here.
//   createSeal()  the ice: about 60 shards that tile the opening. setBurst(k) cracks them apart
//                 and throws them out (0 = sealed, 1 = gone).

import * as THREE from "three";
import { COLOR } from "../config";
import { clamp } from "../core/math";
import { toonMat } from "../render/toon";
import { foot, type Lumps, type P3, ringOf, seeded, type Soup } from "./level-geo";
import { block, mound, ROCK, SNOW_TOP, tone } from "./level-rock";
import { BOUNDS, GATE, RIM } from "./layout";

const GX = GATE.x;
const HALF = GATE.width / 2;
const TOP = GATE.height;
/** Each side of the pointed arch is an arc of this radius, centered on the far side of the opening. */
const ARC_R = 6;
/** Height where the straight jambs end and the arch begins. */
const SPRING = TOP - Math.sqrt(ARC_R * ARC_R - (ARC_R - HALF) * (ARC_R - HALF));
const ARC_LEN = ARC_R * (Math.PI - Math.atan2(TOP - SPRING, HALF - ARC_R));
/** Length of the opening's outline from the left foot, over the top, to the right foot. */
const PATH = 2 * (SPRING + ARC_LEN);
/** Frame thickness around the opening. */
const FRAME_T = 1.5;

/** Where the cliffs may start (the outer edge of the rim, north side). Nothing tall comes south of it. */
const Z_LINE = BOUNDS.minZ - RIM.band;
const Z_FRAME = Z_LINE - 0.1;
const Z_FACE = Z_LINE - 0.95;
const Z_SEAL = GATE.z;
const Z_DEEP = Z_LINE - 5.3;
/** Top of the upper step: the floor the ice stands on. */
const STEP_TOP = 0.5;

const STONE = [0x3c4172, 0x444a7d, 0x363b69] as const;
const STONE_SIDE = 0x2c315b;
const STEP_SNOW = [0x9fb2e4, 0xa9bbea] as const;

/** Half-width of the opening at height y. */
function halfWidth(y: number): number {
  if (y <= SPRING) return HALF;
  const d = y - SPRING;
  return Math.max(0, Math.sqrt(Math.max(0, ARC_R * ARC_R - d * d)) - (ARC_R - HALF));
}

interface ArchPoint {
  x: number;
  y: number;
  /** Unit normal in the wall plane, pointing away from the opening. */
  nx: number;
  ny: number;
}

/** Point on the opening's outline at distance s along it (0 = left foot, PATH = right foot). */
function archAt(s: number): ArchPoint {
  const right = s > PATH / 2;
  const t = right ? PATH - s : s;
  let x: number;
  let y: number;
  let nx: number;
  let ny: number;
  if (t <= SPRING) {
    x = -HALF;
    y = t;
    nx = -1;
    ny = 0;
  } else {
    const phi = Math.PI - (t - SPRING) / ARC_R;
    x = -HALF + ARC_R + ARC_R * Math.cos(phi);
    y = SPRING + ARC_R * Math.sin(phi);
    nx = Math.cos(phi);
    ny = Math.sin(phi);
  }
  return right ? { x: GX - x, y, nx: -nx, ny } : { x: GX + x, y, nx, ny };
}

export interface GateParts {
  /** Outlined with the cliffs. */
  rock: Soup;
  rockSnow: Lumps;
  /** No outline: the passage, icicles. */
  bare: Soup;
  /** Outlined with the props (close to the playfield). */
  steps: Soup;
}

export function buildGate(o: GateParts): void {
  const rnd = seeded(1337);
  const R = (lo: number, hi: number) => lo + rnd() * (hi - lo);

  // ---- frame: big rough blocks around the opening, with joints between them
  const cuts: number[] = [0, SPRING * 0.5, SPRING];
  // The top blocks stop just short of the apex, tucked behind the keystone.
  const keyHalf = 0.25;
  const ARC_BLOCKS = 5;
  for (let i = 1; i <= ARC_BLOCKS; i++) cuts.push(SPRING + ((ARC_LEN - keyHalf) * i) / ARC_BLOCKS);
  const sides = [cuts, cuts.map((c) => PATH - c)];
  for (const cut of sides) {
    for (let i = 0; i + 1 < cut.length; i++) {
      const lo = Math.min(cut[i], cut[i + 1]) + 0.04;
      const hi = Math.max(cut[i], cut[i + 1]) - 0.04;
      const a = archAt(lo);
      const b = archAt(hi);
      const ta = FRAME_T + R(-0.14, 0.16);
      const tb = FRAME_T + R(-0.14, 0.16);
      const zf = Z_FRAME - R(0, 0.12);
      const front: P3[] = [
        [a.x + a.nx * ta, a.y + a.ny * ta, zf],
        [a.x, a.y, zf],
        [b.x, b.y, zf],
        [b.x + b.nx * tb, b.y + b.ny * tb, zf],
      ];
      const back = front.map((p): P3 => [p[0], p[1], Z_LINE - 2.3]);
      const tone = STONE[Math.floor(rnd() * STONE.length)];
      o.rock.slab(front, back, tone, (edge) => (edge === 1 ? STONE_SIDE : tone));
    }
  }

  // ---- keystone, with an ice gem and two ice horns (RIMEJAW's)
  const ky = TOP + 0.95;
  const zk = Z_LINE - 0.03;
  const key: P3[] = [
    [GX - 1.0, ky + 0.95, zk],
    [GX - 1.28, ky - 0.35, zk],
    [GX, ky - 1.22, zk],
    [GX + 1.28, ky - 0.35, zk],
    [GX + 1.0, ky + 0.95, zk],
    [GX, ky + 1.4, zk],
  ];
  o.rock.slab(
    key,
    key.map((p): P3 => [p[0], p[1], Z_LINE - 2.3]),
    0x4b5189,
    () => 0x353a68,
  );
  const gem: P3[] = [
    [GX, ky + 0.62, zk + 0.014],
    [GX - 0.36, ky + 0.02, zk + 0.014],
    [GX, ky - 0.6, zk + 0.014],
    [GX + 0.36, ky + 0.02, zk + 0.014],
  ];
  o.rock.slab(
    gem,
    gem.map((p): P3 => [p[0], p[1], zk - 0.2]),
    COLOR.ice,
    () => COLOR.iceDeep,
  );
  for (const side of [-1, 1]) {
    // A horn: three rings along a curve in the wall plane, then the tip.
    const pts: [number, number, number][] = [
      [GX + side * 0.9, ky + 0.7, 0.36],
      [GX + side * 1.85, ky + 1.25, 0.3],
      [GX + side * 2.5, ky + 2.2, 0.2],
    ];
    const tip: P3 = [GX + side * 2.62, ky + 3.3, Z_LINE - 0.55];
    const rings: P3[][] = pts.map(([x, y, r], k) => {
      const nxt = k + 1 < pts.length ? pts[k + 1] : [tip[0], tip[1], 0];
      const prv = k > 0 ? pts[k - 1] : pts[k];
      const dl = Math.hypot(nxt[0] - prv[0], nxt[1] - prv[1]) || 1;
      const dx = (nxt[0] - prv[0]) / dl;
      const dy = (nxt[1] - prv[1]) / dl;
      const ring: P3[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (i / 5) * Math.PI * 2;
        // Across the horn: (-dy, dx) in the wall plane and z out of it.
        ring.push([x - dy * Math.cos(t) * r, y + dx * Math.cos(t) * r, Z_LINE - 0.55 - Math.sin(t) * r]);
      }
      return ring;
    });
    const tone = (seg: number) => [COLOR.ice, COLOR.iceArt, COLOR.iceDeep, COLOR.iceArt, 0xe8f6ff][seg % 5];
    o.rock.band(rings[0], rings[1], tone);
    o.rock.band(rings[1], rings[2], tone);
    o.rock.fan(rings[2], tip, tone);
  }

  // ---- rock face around the frame: a wall with the arch cut out of it, closed at the top and back
  const K = 20;
  const FX = GX;
  const FY = 3.2;
  const inner: P3[] = [];
  const mid: P3[] = [];
  const outer: P3[] = [];
  const backs: P3[] = [];
  for (let k = 0; k <= K; k++) {
    const p = archAt((k / K) * PATH);
    const ix = p.x + p.nx * 0.7;
    const iy = p.y + p.ny * 0.7;
    // Outer edge: a squarish outline around (FX, FY).
    let dx = p.x - FX;
    let dy = p.y - FY;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    const reach = 1 / Math.pow(Math.pow(Math.abs(dx) / 8.7, 6) + Math.pow(Math.abs(dy) / 9.6, 6), 1 / 6);
    const edge = k === 0 || k === K ? 0 : R(-0.3, 0.3);
    const ox = FX + dx * (reach + edge);
    const oy = FY + dy * (reach + edge);
    inner.push([ix, iy, Z_FACE]);
    mid.push([(ix + ox) / 2 + R(-0.3, 0.3), (iy + oy) / 2 + R(-0.3, 0.3), Z_FACE - R(-0.12, 0.2)]);
    outer.push([ox, oy, Z_FACE - R(0.1, 0.4)]);
    backs.push([ox, oy, Z_DEEP]);
  }
  for (let k = 0; k < K; k++) {
    o.rock.quad(mid[k], inner[k], inner[k + 1], mid[k + 1], tone(ROCK, mid[k], inner[k], inner[k + 1], rnd, 2.2));
    o.rock.quad(outer[k], mid[k], mid[k + 1], outer[k + 1], tone(ROCK, outer[k], mid[k], mid[k + 1], rnd, 2.2));
    // Roof and sides: snow where it faces up.
    const up = outer[k + 1][0] - outer[k][0] > Math.abs(outer[k + 1][1] - outer[k][1]) * 0.9;
    o.rock.quad(outer[k], outer[k + 1], backs[k + 1], backs[k], up ? SNOW_TOP : tone(ROCK, outer[k], outer[k + 1], backs[k + 1], rnd));
    o.rock.tri([FX, 6, Z_DEEP], backs[k], backs[k + 1], ROCK[0]);
  }
  o.rock.tri([FX, 6, Z_DEEP], backs[K], backs[0], ROCK[0]);
  // Snow heaped along the top of the face.
  for (let i = 0; i < 7; i++) {
    const x = GX + (i - 3) * 2.45 + R(-0.5, 0.5);
    const yTop = FY + 9.6 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x - FX) / 8.7, 6)), 1 / 6);
    mound(o.rockSnow, x, Z_FACE - R(1.5, 2.6), R(1.5, 2.1), R(1.1, 1.5), R(-0.3, 0.3), yTop + R(0.45, 0.95), 7, SNOW_TOP, rnd, RIM.band + 0.9, yTop - 0.5);
  }

  // ---- towers flanking the gate
  for (const side of [-1, 1]) {
    const x = GX + side * (HALF + 6.1);
    block(o.rock, { x: x + side * R(0, 0.3), z: Z_LINE - 1.9, rot: 0, a: 2.45, b: 1.9, y0: -0.4, y1: R(3.6, 4.6), n: 6, taper: 0.92, shiftX: side * 0.1, shiftZ: -0.2, keep: RIM.band, palette: ROCK, mid: false }, rnd);
    block(o.rock, { x: x + side * 0.2, z: Z_LINE - 3.0, rot: 0, a: 2.3, b: 2.1, y0: -0.4, y1: R(9.2, 10.2), n: 6, taper: 0.9, shiftX: side * 0.15, shiftZ: -0.4, keep: RIM.band + 0.8, palette: ROCK, mid: true }, rnd);
    block(o.rock, { x: x + side * 0.5, z: Z_LINE - 4.0, rot: 0, a: 1.9, b: 1.8, y0: 8.2, y1: R(13.6, 14.2), n: 6, taper: 0.7, shiftX: side * 0.3, shiftZ: -0.5, keep: RIM.band + 1.7, palette: ROCK, mid: false }, rnd);
  }

  // ---- the passage behind the ice: dark, darker toward the back
  const zs = [Z_SEAL - 0.02, Z_SEAL - 1.5, Z_DEEP + 0.25];
  const wallTone = [0x131833, 0x0a0d1f];
  const path: ArchPoint[] = [];
  for (let k = 0; k <= K; k++) path.push(archAt((k / K) * PATH));
  for (let k = 0; k < K; k++) {
    const a = path[k];
    const b = path[k + 1];
    for (let d = 0; d < 2; d++) o.bare.quad([a.x, a.y, zs[d]], [a.x, a.y, zs[d + 1]], [b.x, b.y, zs[d + 1]], [b.x, b.y, zs[d]], wallTone[d]);
    o.bare.tri([GX, 3.6, zs[2]], [b.x, b.y, zs[2]], [a.x, a.y, zs[2]], 0x070916);
  }
  // The fan above leaves the wedge between the two feet open: close it.
  o.bare.tri([GX, 3.6, zs[2]], [path[0].x, path[0].y, zs[2]], [path[K].x, path[K].y, zs[2]], 0x070916);
  for (let d = 0; d < 2; d++) o.bare.quad([GX - HALF, STEP_TOP, zs[d]], [GX + HALF, STEP_TOP, zs[d]], [GX + HALF, STEP_TOP, zs[d + 1]], [GX - HALF, STEP_TOP, zs[d + 1]], d ? 0x0a0d1f : 0x11162f);

  // ---- icicles under the arch
  for (let i = 0; i < 12; i++) {
    const s = SPRING + ARC_LEN * R(0.3, 0.97);
    const p = archAt(rnd() < 0.5 ? s : PATH - s);
    const r = R(0.09, 0.17);
    const len = R(0.5, 1.5);
    const z = Z_FRAME - R(0.12, 0.42);
    const ring = ringOf(foot(4, rnd, 0.4, 0.1), p.x, z, p.y + 0.06, r, r);
    const tone = (seg: number) => [COLOR.ice, COLOR.iceArt, 0xe8f6ff, COLOR.iceDeep][seg % 4];
    o.bare.fan(ring, [p.x + R(-0.04, 0.04), p.y - len, z], tone, false);
  }

  // ---- steps: two courses of big stones with snow trodden onto them
  const course = (halfW: number, zFront: number, yTop: number, stones: number, snow: number) => {
    let x = GX - halfW;
    const w = (halfW * 2) / stones;
    for (let i = 0; i < stones; i++) {
      const x1 = i === stones - 1 ? GX + halfW : x + w * R(0.85, 1.15);
      const zf = (extra: number) => Math.min(BOUNDS.minZ - 0.14, zFront + extra);
      const top: P3[] = [
        [x + 0.03, yTop + R(-0.02, 0.02), Z_SEAL - 0.4],
        [x1 - 0.03, yTop + R(-0.02, 0.02), Z_SEAL - 0.4],
        [x1 - 0.03 - R(0, 0.08), yTop, zf(R(-0.22, 0.05))],
        [x + 0.03 + R(0, 0.08), yTop, zf(R(-0.22, 0.05))],
      ];
      o.steps.slab(
        top,
        top.map((p): P3 => [p[0], -0.25, p[2]]),
        snow,
        () => STONE[i % STONE.length],
      );
      x = x1;
    }
  };
  course(HALF + 1.85, BOUNDS.minZ - 0.14, 0.26, 5, STEP_SNOW[0]);
  course(HALF + 0.95, BOUNDS.minZ - 1.5, STEP_TOP, 4, STEP_SNOW[1]);
}

// ---------------------------------------------------------------- the ice seal

interface Shard {
  /** First vertex and vertex count in the buffers. */
  start: number;
  count: number;
  cx: number;
  cy: number;
  cz: number;
  /** 0 at the middle of the gate (breaks first), 1 at the rim of the opening. */
  delay: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  spin: number;
  tilt: number;
}

export interface Seal {
  mesh: THREE.Mesh;
  /** 0 = intact, 1 = burst open (see Level.setGateBurst). */
  setBurst(k: number): void;
  dispose(): void;
}

/** The picture frozen into the ice: frost, depth, and RIMEJAW's shape with two faint ember eyes. */
function paintSeal(ctx: CanvasRenderingContext2D, size: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, "#c9eaff");
  g.addColorStop(0.5, "#a5d4f4");
  g.addColorStop(1, "#7fb9ea");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Deeper blue where the ice is thick.
  const core = ctx.createRadialGradient(size * 0.5, size * 0.6, size * 0.05, size * 0.5, size * 0.6, size * 0.55);
  core.addColorStop(0, "rgba(70,128,206,0.55)");
  core.addColorStop(1, "rgba(70,128,206,0)");
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // RIMEJAW (outline taken from the 2D boss art, 230 x 210 units), about 6 m tall behind the ice.
  const u = size / 256;
  ctx.save();
  ctx.translate(size * 0.5 - 115 * 0.89 * u, 50 * u);
  ctx.scale(0.89 * u, u);
  ctx.fillStyle = "rgba(30,48,108,0.6)";
  ctx.shadowColor = "rgba(30,48,108,0.75)";
  ctx.shadowBlur = 9 * u;
  for (const d of [
    "M48 92 L18 120 L10 168 L30 180 L44 150 L60 128 Z",
    "M182 92 L212 120 L220 168 L200 180 L186 150 L170 128 Z",
    "M78 52 Q46 34 40 6 Q66 20 96 42 Z",
    "M152 52 Q184 34 190 6 Q164 20 134 42 Z",
    "M70 44 L115 30 L160 44 L194 84 L200 136 L180 180 L115 196 L50 180 L30 136 L36 84 Z",
    "M56 196 a26 11 0 1 0 52 0 a26 11 0 1 0 -52 0 Z",
    "M122 196 a26 11 0 1 0 52 0 a26 11 0 1 0 -52 0 Z",
  ])
    ctx.fill(new Path2D(d));
  ctx.shadowBlur = 0;
  for (const ex of [96, 134]) {
    const eye = ctx.createRadialGradient(ex, 88, 0, ex, 88, 13);
    eye.addColorStop(0, "rgba(255,210,170,0.95)");
    eye.addColorStop(0.3, "rgba(255,122,61,0.8)");
    eye.addColorStop(1, "rgba(255,122,61,0)");
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(ex, 88, 13, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Frost creeping in from the edges, and a few pale fracture lines.
  const rnd = seeded(5150);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const x = size * (0.5 + Math.cos(a) * (0.42 + rnd() * 0.12));
    const y = size * (0.5 + Math.sin(a) * (0.44 + rnd() * 0.12));
    const r = size * (0.08 + rnd() * 0.12);
    const f = ctx.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, "rgba(236,246,255,0.7)");
    f.addColorStop(1, "rgba(236,246,255,0)");
    ctx.fillStyle = f;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(240,248,255,0.5)";
  ctx.lineWidth = 1.4 * u;
  ctx.lineCap = "round";
  for (let i = 0; i < 9; i++) {
    let x = size * (0.1 + rnd() * 0.8);
    let y = size * (0.08 + rnd() * 0.84);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      x += size * (rnd() - 0.5) * 0.16;
      y += size * (rnd() - 0.2) * 0.14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Seconds of make-believe flight packed into the burst (the game plays k = 0..1 in about half a second). */
const FLIGHT = 0.85;
const GRAVITY = 15;

export function createSeal(): Seal {
  const rnd = seeded(2112);
  const R = (lo: number, hi: number) => lo + rnd() * (hi - lo);

  // Grid of points over the opening, squeezed to its outline and shaken, then cut into shards.
  const NX = 6;
  const NY = 7;
  const grid: P3[][] = [];
  for (let j = 0; j <= NY; j++) {
    const row: P3[] = [];
    for (let i = 0; i <= NX; i++) {
      const edgeX = i === 0 || i === NX;
      const edgeY = j === 0 || j === NY;
      const y = clamp((TOP * j) / NY + (edgeY ? 0 : R(-0.36, 0.36)), 0, TOP);
      const u = -1 + (2 * i) / NX + (edgeX ? 0 : R(-0.11, 0.11));
      row.push([GX + u * halfWidth(y), y, edgeX || j === NY ? Z_SEAL - 0.06 : Z_SEAL + R(-0.13, 0.1)]);
    }
    grid.push(row);
  }
  const polys: P3[][] = [];
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const a = grid[j][i];
      const b = grid[j][i + 1];
      const c = grid[j + 1][i + 1];
      const d = grid[j + 1][i];
      if (j === NY - 1) polys.push([a, b, c]);
      else if (rnd() < 0.42) polys.push([a, b, c, d]);
      else if (rnd() < 0.5) polys.push([a, b, c], [a, c, d]);
      else polys.push([a, b, d], [b, c, d]);
    }
  }

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const shards: Shard[] = [];
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tri = (a: P3, b: P3, c: P3, r: number, g: number, bl: number) => {
    e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    n.crossVectors(e1, e2).normalize();
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n.x, n.y, n.z);
      col.push(r, g, bl);
      uv.push((p[0] - (GX - HALF)) / GATE.width, p[1] / TOP);
    }
  };
  const burstY = 3.3;
  for (const front of polys) {
    const m = front.length;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of front) {
      cx += p[0] / m;
      cy += p[1] / m;
      cz += p[2] / m;
    }
    const thick = R(0.38, 0.6);
    // The back face is a little smaller: shards are wedges, so the cracks open cleanly.
    const back = front.map((p): P3 => [cx + (p[0] - cx) * 0.88, cy + (p[1] - cy) * 0.88, p[2] - thick]);
    const start = pos.length / 3;
    const t = R(0.84, 1);
    for (let i = 1; i + 1 < m; i++) {
      tri(front[0], front[i], front[i + 1], t, 0.5 + t * 0.5, 1);
      tri(back[0], back[i + 1], back[i], 0.42, 0.6, 0.88);
    }
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      tri(front[i], back[i], back[j], 0.5, 0.7, 0.95);
      tri(front[i], back[j], front[j], 0.5, 0.7, 0.95);
    }
    // Thrown out toward the arena, fanning away from the point RIMEJAW hits.
    const dx = cx - GX;
    const dy = cy - burstY;
    const dist = Math.hypot(dx, dy);
    const speed = R(5, 11);
    let ax = R(-1, 1);
    let ay = R(-1, 1);
    let az = R(-0.5, 0.5);
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al;
    ay /= al;
    az /= al;
    shards.push({
      start,
      count: pos.length / 3 - start,
      cx,
      cy,
      cz: cz - thick / 2,
      delay: clamp(dist / 5.2, 0, 1),
      vx: (dx / (dist + 1.2)) * speed * 0.55 + R(-0.8, 0.8),
      vy: (dy / (dist + 1.2)) * speed * 0.45 + R(1.2, 4.2),
      vz: speed * R(0.55, 1),
      ax,
      ay,
      az,
      spin: R(3.5, 10) * (rnd() < 0.5 ? -1 : 1),
      tilt: R(-0.09, 0.09),
    });
  }

  const rest = new Float32Array(pos);
  const restN = new Float32Array(nor);
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(new Float32Array(pos), 3);
  const aNor = new THREE.BufferAttribute(new Float32Array(nor), 3);
  aPos.setUsage(THREE.DynamicDrawUsage);
  aNor.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", aPos);
  geo.setAttribute("normal", aNor);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  // Fixed bounds that cover the whole flight, so the shards are never culled mid-air.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(GX, 4, Z_SEAL + 4), 13);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) paintSeal(ctx, 256);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = toonMat({ vertexColors: true });
  mat.map = map;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "level-gate-ice";

  let current = 0;
  const setBurst = (value: number) => {
    const k = clamp(value, 0, 1);
    if (k === current) return;
    current = k;
    mesh.visible = k < 1;
    if (k >= 1) return;
    // The ice lights up as it lets go: the shards fly bright, and the shape that was frozen in
    // them washes out (it is not in the ice any more).
    const flash = smooth(clamp((k - 0.12) / 0.22, 0, 1));
    mat.emissive.setRGB(0.16 * flash, 0.3 * flash, 0.5 * flash);
    const p = aPos.array as Float32Array;
    const q = aNor.array as Float32Array;
    if (k <= 0) {
      p.set(rest);
      q.set(restN);
    } else {
      for (let s = 0; s < shards.length; s++) {
        const sh = shards[s];
        // Cracks run outward from the middle, then each shard lets go in the same order.
        const crack = smooth(clamp((k - sh.delay * 0.1) / 0.14, 0, 1));
        const go = 0.17 + sh.delay * 0.17;
        const fly = clamp((k - go) / (1 - go), 0, 1);
        const t = fly * FLIGHT;
        const scale = (1 - 0.07 * crack) * (1 - smooth(clamp((fly - 0.55) / 0.45, 0, 1)));
        const ang = sh.tilt * crack + sh.spin * t;
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        const ox = sh.cx + sh.vx * t;
        const oy = sh.cy + sh.vy * t - 0.5 * GRAVITY * t * t;
        const oz = sh.cz + sh.vz * t + 0.05 * crack;
        const end = (sh.start + sh.count) * 3;
        for (let i = sh.start * 3; i < end; i += 3) {
          // Rodrigues rotation about the shard's own axis, for the position and for the normal.
          let x = rest[i] - sh.cx;
          let y = rest[i + 1] - sh.cy;
          let z = rest[i + 2] - sh.cz;
          let d = (sh.ax * x + sh.ay * y + sh.az * z) * (1 - c);
          p[i] = ox + (x * c + (sh.ay * z - sh.az * y) * sn + sh.ax * d) * scale;
          p[i + 1] = oy + (y * c + (sh.az * x - sh.ax * z) * sn + sh.ay * d) * scale;
          p[i + 2] = oz + (z * c + (sh.ax * y - sh.ay * x) * sn + sh.az * d) * scale;
          x = restN[i];
          y = restN[i + 1];
          z = restN[i + 2];
          d = (sh.ax * x + sh.ay * y + sh.az * z) * (1 - c);
          q[i] = x * c + (sh.ay * z - sh.az * y) * sn + sh.ax * d;
          q[i + 1] = y * c + (sh.az * x - sh.ax * z) * sn + sh.ay * d;
          q[i + 2] = z * c + (sh.ax * y - sh.ay * x) * sn + sh.az * d;
        }
      }
    }
    aPos.needsUpdate = true;
    aNor.needsUpdate = true;
  };

  return {
    mesh,
    setBurst,
    dispose() {
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}

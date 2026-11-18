// The solid scenery of the pass, as parts for mergeParts(): the 8 ice pillars, the rim (low snow
// banks and ice boulders that make the invisible actor clamp read as a real edge) and the cliff
// walls beyond it. Collision is NOT here: it lives in layout.ts and this art is drawn to match it.
//
// Lighting note (stage.ts): the key light comes from the south-west and above. Anything facing
// it shows its authored color; the far side falls to a deep periwinkle. So colors below are the
// LIT colors, and faces get small tone steps so big walls never read as one flat shape.

import { COLOR } from "../config";
import { clamp } from "../core/math";
import { foot, keepOut, type Lumps, newRingPoint, outside, type P3, ringAt, ringLength, ringOf, type RingPoint, seeded, type Soup } from "./level-geo";
import { BOUNDS, GATE, PILLARS, RIM } from "./layout";

const TAU = Math.PI * 2;

/** Cliff rock, dark to light: dusty slate violets. */
export const ROCK = [0x444a7c, 0x4b5087, 0x545a92, 0x5c629a] as const;
/** Glacier ice in the cliffs, dark to light. */
export const GLACIER = [0x4f82c4, 0x5a8fcd, 0x689bd6, 0x78a8dc] as const;
/** Snow on ledges and cliff tops, dark to light. Dusk snow: Lofi and the pillar caps stay the whitest things. */
export const SNOW = [0xb4c4ef, 0xc5d2f5, 0xd5dff9] as const;
export const SNOW_TOP = SNOW[2];
/** Snow banks of the rim: a step dimmer than the far snow, so white Lofi still pops next to them. */
export const BANK = [0xaebfee, 0xa4b6e9, 0xb7c6f1] as const;
const ICE_FACES = [COLOR.ice, COLOR.iceArt, COLOR.iceArt, COLOR.ice, COLOR.ice, COLOR.iceArt] as const;
const ICE_HI = 0xe8f6ff;
/** Same as the lightest drift painted on the playfield (level-ground.ts). */
const FOOT_DRIFT = 0x8a9fd6;
const BOULDER_ICE = [COLOR.ice, COLOR.iceArt, COLOR.iceDeep, COLOR.iceArt, 0xd4eeff] as const;

/** Cliffs start at the outer edge of the rim (which is 0.3 m outside CAM_BOUNDS). */
const LINE = RIM.band;
/** Rim art never rises above this (RIM.height minus room for the outline and the camera near plane). */
const RIM_TOP = RIM.height - 0.1;

const pick = <T>(arr: readonly T[], rnd: () => number): T => arr[Math.floor(rnd() * arr.length)];

/** Unit vector toward the key light (stage.ts puts it at (-9, 14, 11)). */
const KEY = [-9 / Math.hypot(9, 14, 11), 14 / Math.hypot(9, 14, 11), 11 / Math.hypot(9, 14, 11)] as const;

/** How squarely a face (a, b, c counter-clockwise from outside) is turned to the key light: -1..1. */
function facing(a: P3, b: P3, c: P3): number {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return (nx * KEY[0] + ny * KEY[1] + nz * KEY[2]) / (Math.hypot(nx, ny, nz) || 1);
}

/**
 * Tone for a face from a dark-to-light palette: lighter the more it is turned to the key light,
 * with some noise. The cel ramp only knows lit and shadow; this gives walls a third and fourth step.
 */
export function tone(palette: readonly number[], a: P3, b: P3, c: P3, rnd: () => number, noise = 1.3): number {
  const top = palette.length - 1;
  return palette[clamp(Math.round(top * (0.5 + facing(a, b, c) * 0.55) + (rnd() - 0.5) * noise), 0, top)];
}

/** The same for snow: flat tops and sun-facing slopes brightest, walls of a drift dimmer. */
function snowTone(a: P3, b: P3, c: P3, rnd: () => number): number {
  return SNOW[clamp(Math.round(2 * (0.3 + facing(a, b, c) * 0.75) + (rnd() - 0.5) * 0.7), 0, 2)];
}

// ---------------------------------------------------------------- pillars

/** The 8 ice pillars: tall faceted crystals with a snow cap, as in the 2D `pillar` art. */
export function buildPillars(ice: Soup, snow: Lumps): void {
  const rnd = seeded(808);
  PILLARS.forEach((p, k) => {
    const H = 3.4 + rnd() * 0.5;
    const leanX = (rnd() - 0.5) * 0.16;
    const leanZ = (rnd() - 0.5) * 0.16;
    // Cross-section: a hexagon with every other corner cut flat. 6 wide faces and 3 narrow ones,
    // the narrow ones painted as the bright and deep streaks of the 2D art.
    const start = rnd() * TAU;
    const ang: number[] = [];
    const rad: number[] = [];
    for (let i = 0; i < 6; i++) {
      const a0 = start + (i / 6) * TAU + (rnd() - 0.5) * 0.18;
      if (i % 2 === 0) {
        ang.push(a0 - 0.14, a0 + 0.14);
        rad.push(0.95, 0.95);
      } else {
        ang.push(a0);
        rad.push(1 + (rnd() - 0.5) * 0.06);
      }
    }
    const f = { ang, rad };
    const narrow = [ICE_HI, COLOR.iceDeep, k % 2 ? COLOR.iceDeep : ICE_HI];
    const faceColor = (seg: number) => (seg % 3 === 0 ? narrow[seg / 3] : ICE_FACES[(seg + k) % ICE_FACES.length]);
    const at = (t: number) => [p.x + leanX * t, p.z + leanZ * t] as const;
    const ring = (y: number, r: number, t: number) => ringOf(f, at(t)[0], at(t)[1], y, r, r);

    const base = ring(-0.25, p.r * 0.95, 0);
    const shoulder = ring(H * 0.6, p.r * 1.02, 0.6);
    const upper = ring(H * 0.72, p.r * 0.86, 0.72);
    ice.band(base, shoulder, faceColor);
    ice.band(shoulder, upper, faceColor);
    ice.fan(upper, [at(0.85)[0], H * 0.85, at(0.85)[1]], faceColor);

    // Snow cap: sits over the top with a wavy lower edge.
    const brim = ring(H * 0.67, p.r * 1.07, 0.67);
    for (const v of brim) v[1] += (rnd() - 0.6) * 0.2;
    snow.dome([brim, ring(H * 0.81, p.r * 0.86, 0.81), ring(H * 0.93, p.r * 0.48, 0.93)], [at(1)[0], H, at(1)[1]], COLOR.snow, [at(0.7)[0], H * 0.71, at(0.7)[1]]);

    // One or two small crystals leaning out of the base.
    const shards = 1 + (k % 2);
    for (let i = 0; i < shards; i++) {
      const a = rnd() * TAU;
      const h = 0.85 + rnd() * 0.55;
      const r = 0.17 + rnd() * 0.05;
      const fs = foot(5, rnd, 0.4, 0.1);
      const cx = p.x + Math.cos(a) * (p.r - r - 0.02);
      const cz = p.z + Math.sin(a) * (p.r - r - 0.02);
      const tx = cx + Math.cos(a) * h * 0.13;
      const tz = cz + Math.sin(a) * h * 0.13;
      const b0 = ringOf(fs, cx, cz, -0.15, r, r);
      const b1 = ringOf(fs, (cx + tx) / 2, (cz + tz) / 2, h * 0.55, r * 1.05, r * 1.05);
      const tone = (seg: number) => BOULDER_ICE[(seg + i + k) % 4];
      ice.band(b0, b1, tone);
      ice.fan(b1, [tx, h, tz], tone);
    }

    // A little snow blown up against the foot (kept tight: the ground around a pillar is playfield).
    // Painted the color of the drifts on the ground, so it reads as the ground rising to the ice.
    const fk = foot(9, rnd, 0.7, 0.13);
    snow.dome([ringOf(fk, p.x, p.z, -0.05, p.r + 0.19, p.r + 0.19), ringOf(fk, p.x, p.z, 0.2, p.r - 0.04, p.r - 0.04)], [p.x, 0.22, p.z], FOOT_DRIFT);
  });
}

// ---------------------------------------------------------------- rim

/** True in front of the gate, where steps replace the snow bank. */
const atGate = (x: number, z: number, pad = 0) => z < BOUNDS.minZ && Math.abs(x - GATE.x) < GATE.width / 2 + 2.3 + pad;

/** A soft snow mound from `y0` (default: just under the ground) up to `h`. */
export function mound(l: Lumps, x: number, z: number, a: number, b: number, rot: number, h: number, n: number, color: number, rnd: () => number, keep: number, y0 = -0.07): void {
  const f = foot(n, rnd, 0.5, 0.12);
  const sx = (rnd() - 0.5) * 0.3 * b;
  const sz = (rnd() - 0.5) * 0.3 * b;
  const r0 = ringOf(f, x, z, y0, a, b, rot);
  const r1 = ringOf(f, x + sx * 0.6, z + sz * 0.6, y0 + (h - y0) * 0.68, a * 0.7, b * 0.7, rot);
  for (const p of r0) keepOut(p, keep);
  for (const p of r1) keepOut(p, keep);
  l.dome([r0, r1], [x + sx, h, z + sz], color);
}

function boulder(s: Soup, x: number, z: number, r: number, h: number, palette: readonly number[], rnd: () => number, keep: number): P3 {
  const n = rnd() < 0.5 ? 5 : 6;
  const f = foot(n, rnd, 0.6, 0.16);
  const rot = rnd() * TAU;
  const ox = (rnd() - 0.5) * r * 0.5;
  const oz = (rnd() - 0.5) * r * 0.5;
  const squash = 0.75 + rnd() * 0.35;
  const r0 = ringOf(f, x, z, -0.12, r * 0.86, r * 0.86 * squash, rot);
  const r1 = ringOf(f, x + ox * 0.3, z + oz * 0.3, h * 0.42, r, r * squash, rot);
  const r2 = ringOf(f, x + ox, z + oz, h * 0.86, r * 0.56, r * 0.56 * squash, rot);
  for (const ring of [r0, r1, r2]) for (const p of ring) keepOut(p, keep);
  const c0 = f.ang.map(() => pick(palette, rnd));
  const c1 = f.ang.map(() => pick(palette, rnd));
  s.band(r0, r1, (i) => c0[i]);
  s.band(r1, r2, (i) => c1[i]);
  const tip: P3 = [x + ox, h, z + oz];
  s.fan(r2, tip, (i) => c1[(i + 1) % n]);
  return tip;
}

/**
 * The rim: 0 .. RIM.band outside BOUNDS. A scalloped row of snow mounds right at the clamp, a
 * bigger row behind it, ice boulders, and a low bank running into the cliff foot. Nothing here is
 * taller than RIM.height and nothing reaches inside BOUNDS.
 *
 * `ice` and `pats` (boulders and the snow on them) get the prop ink line, `banks` (the front row
 * of mounds) a thin one, and `plain` (the bank behind them) none.
 */
export function buildRim(ice: Soup, pats: Lumps, banks: Lumps, plain: Lumps): void {
  const rnd = seeded(31337);
  const rp = newRingPoint();

  // The bank against the cliffs: three lines of points around the arena, lifted toward the wall.
  const lines = [1.25, 2.05, 3.5];
  const verts: P3[] = [];
  const tris: number[] = [];
  const corners = (d: number): [number, number][] => [
    [BOUNDS.minX - d, BOUNDS.minZ - d],
    [BOUNDS.maxX + d, BOUNDS.minZ - d],
    [BOUNDS.maxX + d, BOUNDS.maxZ + d],
    [BOUNDS.minX - d, BOUNDS.maxZ + d],
  ];
  const c3 = lines.map(corners);
  let stations = 0;
  for (let side = 0; side < 4; side++) {
    const len = side % 2 === 0 ? BOUNDS.maxX - BOUNDS.minX : BOUNDS.maxZ - BOUNDS.minZ;
    const segs = Math.round(len / 2.1);
    for (let i = 0; i < segs; i++) {
      const t = i / segs;
      const wob = i === 0 ? 0 : (rnd() - 0.5) * 0.5;
      for (let k = 0; k < 3; k++) {
        const a = c3[k][side];
        const b = c3[k][(side + 1) % 4];
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        const gate = atGate(x, z, 0.6);
        // Push the inner line in and out a little so the foot of the bank is not a ruler line.
        const nx = side === 1 ? 1 : side === 3 ? -1 : 0;
        const nz = side === 0 ? -1 : side === 2 ? 1 : 0;
        const off = k === 0 ? wob : 0;
        const y = gate ? -0.3 : k === 0 ? -0.08 : k === 1 ? 0.42 + rnd() * 0.3 : 0.78 + rnd() * 0.2;
        verts.push([x + nx * off, y, z + nz * off]);
      }
      stations++;
    }
  }
  for (let i = 0; i < stations; i++) {
    const j = (i + 1) % stations;
    for (let k = 0; k < 2; k++) {
      const a = i * 3 + k;
      const b = j * 3 + k;
      tris.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  plain.add(verts, tris, BANK[1]);

  // Back row of mounds: big, half buried in the bank.
  const backCount = Math.round(ringLength(2) / 3.4);
  for (let i = 0; i < backCount; i++) {
    const d = 1.8 + rnd() * 0.6;
    ringAt(d, ((i + rnd() * 0.7) / backCount) * ringLength(d), rp);
    if (atGate(rp.x, rp.z, 1.2)) continue;
    const b = 1.0 + rnd() * 0.5;
    mound(plain, rp.x, rp.z, b * (1.3 + rnd() * 0.6), b, rp.rot, Math.min(RIM_TOP, 0.65 + rnd() * 0.38), 8, pick(BANK, rnd), rnd, 0.35);
  }

  // Front row: mounds whose inner edges make the scalloped line the actors stop at.
  const frontCount = Math.round(ringLength(0.9) / 2.1);
  for (let i = 0; i < frontCount; i++) {
    const d = 0.62 + rnd() * 0.85;
    ringAt(d, ((i + rnd() * 0.8) / frontCount) * ringLength(d), rp);
    if (atGate(rp.x, rp.z, 0.5)) continue;
    // Sized so the mound stops short of BOUNDS on its own: each one ends at a different distance.
    const b = Math.min((d - 0.08) / 1.13, 0.55 + rnd() * 0.55);
    const h = Math.min(0.8, b * (0.55 + rnd() * 0.35));
    mound(banks, rp.x, rp.z, b * (1.3 + rnd() * 0.7), b, rp.rot, h, 8, pick(BANK, rnd), rnd, 0.05);
  }

  // Ice boulders, in loose groups.
  let s = 2 + rnd() * 3;
  const total = ringLength(1.2);
  while (s < total) {
    const group = 1 + Math.floor(rnd() * 2.2);
    for (let g = 0; g < group; g++) {
      const d = 0.62 + rnd() * 1.5;
      ringAt(d, ((s + g * (0.7 + rnd() * 0.5)) / total) * ringLength(d), rp);
      if (atGate(rp.x, rp.z, 0.3)) continue;
      const r = Math.min(d - 0.1, 0.32 + rnd() * 0.42);
      const h = Math.min(RIM_TOP - 0.08, r * (1.25 + rnd() * 0.5));
      const tip = boulder(ice, rp.x, rp.z, r, h, rnd() < 0.3 ? ROCK : BOULDER_ICE, rnd, 0.06);
      // Some carry a pat of snow.
      if (rnd() < 0.45) mound(pats, tip[0], tip[2], r * 0.66, r * 0.58, rnd() * TAU, tip[1] + 0.1, 6, BANK[2], rnd, 0.06, tip[1] * 0.66);
    }
    s += 4.4 + rnd() * 5.6;
  }
}

// ---------------------------------------------------------------- cliffs

interface BlockDef {
  x: number;
  z: number;
  rot: number;
  /** Half-size along `rot` and across it. */
  a: number;
  b: number;
  /** Rock from y0 up to y1; the snow sits on top of y1. */
  y0: number;
  y1: number;
  n: number;
  /** Top footprint as a fraction of the base. */
  taper: number;
  /** Top center offset from the base center. */
  shiftX: number;
  shiftZ: number;
  /** Every vertex is kept at least this far outside BOUNDS. */
  keep: number;
  palette: readonly number[];
  /** Add a ring halfway up (tall blocks). */
  mid: boolean;
}

/** One block of cliff: an irregular column of rock with a heaped lid of snow. Returns the lid's lip. */
export function block(s: Soup, d: BlockDef, rnd: () => number): P3[] {
  const f = foot(d.n, rnd, 0.5, 0.1);
  const n = d.n;
  const ring = (y: number, k: number, t: number, wob = 0): P3[] => {
    const r = ringOf(f, d.x + d.shiftX * t, d.z + d.shiftZ * t, y, d.a * k, d.b * k, d.rot, 0.62);
    for (const p of r) {
      if (wob) {
        p[0] += (rnd() - 0.5) * wob;
        p[2] += (rnd() - 0.5) * wob;
        p[1] += (rnd() - 0.5) * wob;
      }
      keepOut(p, d.keep);
    }
    return r;
  };
  const wall = (lo: P3[], hi: P3[]) => s.band(lo, hi, (i) => tone(d.palette, lo[i], hi[i], hi[(i + 1) % n], rnd));
  const drift = (lo: P3[], hi: P3[]) => s.band(lo, hi, (i) => snowTone(lo[i], hi[i], hi[(i + 1) % n], rnd));
  const lipH = Math.min(0.45, (d.y1 - d.y0) * 0.18);
  const capH = Math.min(1.5, 0.2 + Math.min(d.a, d.b) * d.taper * 0.4);
  const base = ring(d.y0, 1, 0);
  const top = ring(d.y1 - lipH, d.taper, 1);
  if (d.mid) {
    const m = ring((d.y0 + d.y1) * (0.42 + rnd() * 0.16), (1 + d.taper) / 2 + (rnd() - 0.5) * 0.08, 0.5, 0.35);
    wall(base, m);
    wall(m, top);
  } else wall(base, top);
  // The lid: a lip that overhangs the rock a little, a shoulder, and a summit set off-center, so
  // it reads as a heap of snow from the side and from above, not as a plate.
  const lip = ring(d.y1, d.taper * 1.05, 1);
  const shoulder = ring(d.y1 + capH * 0.5, d.taper * 0.7, 1);
  for (const p of shoulder) p[1] += (rnd() - 0.5) * capH * 0.36;
  const reach = Math.min(d.a, d.b) * d.taper * 0.3;
  const tip: P3 = [d.x + d.shiftX + (rnd() - 0.5) * 2 * reach, d.y1 + capH, d.z + d.shiftZ + (rnd() - 0.5) * 2 * reach];
  keepOut(tip, d.keep);
  drift(top, lip);
  drift(lip, shoulder);
  s.fan(shoulder, tip, (i) => snowTone(tip, shoulder[(i + 1) % n], shoulder[i], rnd));
  return lip;
}

const ICICLE = [COLOR.ice, COLOR.iceArt, ICE_HI] as const;

/** Icicles under the edges of a snow lip that face the pass. Thin, so they go in the no-outline soup. */
function icicles(bare: Soup, lip: P3[], cx: number, cz: number, keep: number, rnd: () => number): void {
  const n = lip.length;
  for (let i = 0; i < n; i++) {
    const a = lip[i];
    const b = lip[(i + 1) % n];
    if (outside((a[0] + b[0]) / 2, (a[2] + b[2]) / 2) > keep + 0.5) continue;
    const count = rnd() < 0.3 ? 0 : 1 + Math.floor(rnd() * 2.4);
    for (let k = 0; k < count; k++) {
      const t = 0.12 + rnd() * 0.76;
      // Hung a little behind the edge, so nothing pokes past the line the cliffs keep to.
      let x = a[0] + (b[0] - a[0]) * t;
      let z = a[2] + (b[2] - a[2]) * t;
      x += (cx - x) * 0.05;
      z += (cz - z) * 0.05;
      const y = a[1] + (b[1] - a[1]) * t - 0.1;
      const r = 0.06 + rnd() * 0.07;
      const len = 0.35 + rnd() * rnd() * 1.1;
      bare.fan(ringOf(foot(3, rnd, 0.5, 0), x, z, y, r, r), [x, y - len, z], (seg) => ICICLE[seg], false);
    }
  }
}

/** Cliff height wanted at a point of the ring: tall in the north (the gate wall), low in the south. */
function wallHeight(rp: RingPoint, rnd: () => number): number {
  const southness = clamp((rp.z - BOUNDS.minZ) / (BOUNDS.maxZ - BOUNDS.minZ), 0, 1);
  const base = rp.nz < 0 ? 12.6 : rp.nz > 0 ? 6.6 : 11.6 - 4.4 * southness;
  return clamp(base + (rnd() - 0.5) * 2.6, 5.8, 14.2);
}

/**
 * One stretch of cliff face at a ring point: a foot buttress, the main wall set back on it and a
 * crown set back again. Each step leaves a ledge, and every block carries snow.
 */
function crag(s: Soup, bare: Soup, rp: RingPoint, H: number, rnd: () => number, palette: readonly number[] = ROCK): void {
  const place = (u: number, v: number): [number, number] => [rp.x + rp.tx * u + rp.nx * v, rp.z + rp.tz * u + rp.nz * v];
  const leanOut = (k: number): [number, number] => [rp.nx * k + rp.tx * (rnd() - 0.5) * 0.5, rp.nz * k + rp.tz * (rnd() - 0.5) * 0.5];

  // Foot buttress.
  const bA = 1.5 + rnd() * 0.6;
  const hA = clamp(H * (0.24 + rnd() * 0.15), 1.9, 4.3);
  const [ax, az] = place((rnd() - 0.5) * 1.1, bA);
  const [alx, alz] = leanOut(0.25);
  const lipA = block(s, { x: ax, z: az, rot: rp.rot, a: 2.7 + rnd() * 0.8, b: bA, y0: -0.4, y1: hA, n: 6, taper: 0.9, shiftX: alx, shiftZ: alz, keep: LINE, palette, mid: false }, rnd);
  icicles(bare, lipA, ax, az, LINE, rnd);

  // Main wall.
  const setB = 0.7 + rnd() * 0.7;
  const bB = 1.8 + rnd() * 0.6;
  const tall = H >= 7.6;
  const hB = tall ? H * (0.6 + rnd() * 0.16) : H;
  const [bx, bz] = place((rnd() - 0.5) * 1.3, setB + bB);
  const [blx, blz] = leanOut(0.4);
  const lipB = block(s, { x: bx, z: bz, rot: rp.rot, a: 2.5 + rnd() * 0.7, b: bB, y0: -0.4, y1: hB, n: 6, taper: 0.86, shiftX: blx, shiftZ: blz, keep: LINE + setB, palette, mid: true }, rnd);
  icicles(bare, lipB, bx, bz, LINE + setB, rnd);

  // Crown.
  if (tall) {
    const setC = 0.8 + rnd() * 0.8;
    const bC = 1.5 + rnd() * 0.6;
    const [cx, cz] = place((rnd() - 0.5) * 2, setB + setC + bC);
    const [clx, clz] = leanOut(0.5);
    block(s, { x: cx, z: cz, rot: rp.rot, a: 1.7 + rnd() * 0.8, b: bC, y0: hB - 1.4, y1: H, n: rnd() < 0.5 ? 5 : 6, taper: 0.74, shiftX: clx, shiftZ: clz, keep: LINE + setB + setC, palette, mid: false }, rnd);
  }
}

/** Half-width of the stretch of north wall that belongs to the gate (level-gate.ts builds it). */
export const GATE_SPAN = GATE.width / 2 + 8.2;

// Landmarks, one per wall, so a player who has spun the camera still knows which way is which:
// north the gate, west a frozen waterfall, east a cluster of giant crystals, south (facing the
// gate) the snowed-in saddle the heroes came up through, low, so the afterglow shows over it.
const ICEFALL = { z: 10.4, half: 2.4, top: 9.4 } as const;
const CRYSTALS = { z: 18.4, half: 3.6 } as const;
const SADDLE = { x: GATE.x, half: 4.7 } as const;
const FALL_ICE = [COLOR.iceDeep, 0x7dbdec, COLOR.iceArt, COLOR.ice, 0xdff2ff] as const;

/** West wall: columns of ice pouring over a ledge, frozen mid-fall. */
function icefall(s: Soup, snow: Lumps, rnd: () => number): void {
  const x0 = BOUNDS.minX - LINE;
  const { z: z0, top } = ICEFALL;
  const along = -Math.PI / 2; // direction of travel on the west side
  // The wall it runs down, set back so the ice stands proud of it, and a crown behind.
  block(s, { x: x0 - 3.0, z: z0, rot: along, a: ICEFALL.half + 1.2, b: 2.1, y0: -0.4, y1: top, n: 6, taper: 0.93, shiftX: -0.3, shiftZ: 0, keep: LINE + 0.9, palette: ROCK, mid: true }, rnd);
  block(s, { x: x0 - 5.0, z: z0 + 0.9, rot: along, a: 2.6, b: 1.9, y0: top - 2, y1: top + 2.3, n: 6, taper: 0.76, shiftX: -0.5, shiftZ: 0.3, keep: LINE + 2.7, palette: ROCK, mid: false }, rnd);
  const COLS = 7;
  for (let i = 0; i < COLS; i++) {
    const u = (i - (COLS - 1) / 2) / ((COLS - 1) / 2);
    const r = 0.38 + rnd() * 0.22 - Math.abs(u) * 0.1;
    const z = z0 + u * 1.8 + (rnd() - 0.5) * 0.2;
    // The outer columns hang free and end in a point; the rest reach the ground and spread.
    const hang = Math.abs(u) > 0.8;
    const yTop = top + 0.3 - Math.abs(u) * 0.5;
    const yBot = hang ? 2.4 + rnd() * 2.4 : -0.3;
    const f = foot(5, rnd, 0.4, 0.1);
    const ring = (t: number, k: number): P3[] => {
      const out = ringOf(f, x0 - r * 1.05 - 0.05 + (rnd() - 0.5) * 0.12, z + (rnd() - 0.5) * 0.12, yBot + (yTop - yBot) * t, r * k, r * k);
      for (const p of out) keepOut(p, LINE);
      return out;
    };
    const rings = [ring(hang ? 0.22 : 0, hang ? 0.7 : 1.4), ring(0.42, 1), ring(0.74, 0.92), ring(1, 0.8)];
    const face = (lo: P3[], hi: P3[]) => s.band(lo, hi, (k) => tone(FALL_ICE, lo[k], hi[k], hi[(k + 1) % 5], rnd, 2.2));
    for (let k = 0; k + 1 < rings.length; k++) face(rings[k], rings[k + 1]);
    if (hang) {
      const tip: P3 = [x0 - r - 0.1, yBot, z];
      s.fan(rings[0], tip, (k) => tone(FALL_ICE, tip, rings[0][k], rings[0][(k + 1) % 5], rnd, 2.2), false);
    }
  }
  // The lip of snow the fall pours over.
  mound(snow, x0 - 1.7, z0, 2.7, 1.5, Math.PI / 2, top + 1.05, 8, SNOW[1], rnd, LINE + 0.05, top - 0.5);
}

/** East wall: a cluster of giant ice crystals growing out of the cliff foot (the pillars' big cousins). */
function crystals(s: Soup, rnd: () => number): void {
  const x0 = BOUNDS.maxX + LINE;
  // The wall behind them, set back so the crystals stand clear of it (no tips poking through rock).
  block(s, { x: x0 + 3.6, z: CRYSTALS.z, rot: Math.PI / 2, a: CRYSTALS.half + 1.0, b: 2.0, y0: -0.4, y1: 6.2, n: 6, taper: 0.9, shiftX: 0.3, shiftZ: 0, keep: LINE + 1.5, palette: ROCK, mid: true }, rnd);
  block(s, { x: x0 + 5.6, z: CRYSTALS.z - 0.6, rot: Math.PI / 2, a: 2.8, b: 1.9, y0: 4.6, y1: 9.6, n: 6, taper: 0.76, shiftX: 0.5, shiftZ: 0.2, keep: LINE + 3.4, palette: ROCK, mid: false }, rnd);
  // dz along the wall, height, radius, and how far the tip leans (out from the arena, along the wall).
  const defs: [number, number, number, number, number][] = [
    [-1.7, 6.4, 0.8, 0.5, -1.7],
    [0, 8.8, 1.05, 1.0, 0.4],
    [1.8, 5.4, 0.72, 0.4, 1.9],
    [2.9, 3.3, 0.5, 0.1, 0.55],
    [-2.8, 2.9, 0.48, 0.2, -0.5],
  ];
  for (const [dz, h, r, leanX, leanZ] of defs) {
    const f = foot(6, rnd, 0.35, 0.07);
    const cx = x0 + r + 0.2 + rnd() * 0.5;
    const cz = CRYSTALS.z + dz;
    const base = ringOf(f, cx, cz, -0.3, r, r);
    const shoulder = ringOf(f, cx + leanX * 0.68, cz + leanZ * 0.68, h * 0.7, r * 1.06, r * 1.06);
    const tip: P3 = [cx + leanX, h, cz + leanZ];
    for (const p of base) keepOut(p, LINE);
    for (const p of shoulder) keepOut(p, LINE);
    keepOut(tip, LINE);
    s.band(base, shoulder, (k) => tone(FALL_ICE, base[k], shoulder[k], shoulder[(k + 1) % 6], rnd, 1.8));
    s.fan(shoulder, tip, (k) => tone(FALL_ICE, tip, shoulder[(k + 1) % 6], shoulder[k], rnd, 1.8));
  }
}

/** South wall: the way the heroes came up, buried under an avalanche. Lower than the cliffs. */
function saddle(s: Soup, snow: Lumps, rnd: () => number): void {
  const z0 = BOUNDS.maxZ + LINE;
  for (let i = 0; i < 4; i++) {
    const x = SADDLE.x + (i - 1.5) * 2.5 + (rnd() - 0.5) * 0.8;
    // Never lower than about 4 m: the third-person camera cannot see the ground beyond over it.
    const h = 4.6 + rnd() * 0.9;
    const a = 3.0 + rnd() * 0.8;
    const b = 2.6 + rnd() * 0.6;
    const z = z0 + b + 0.2 + rnd() * 0.8;
    const f = foot(9, rnd, 0.4, 0.1);
    const rings = [ringOf(f, x, z, -0.3, a, b), ringOf(f, x, z + 0.5, h * 0.5, a * 0.86, b * 0.86), ringOf(f, x, z + 1.0, h * 0.84, a * 0.52, b * 0.52)];
    const tip: P3 = [x + (rnd() - 0.5) * 0.8, h, z + 1.2];
    for (const ring of rings) for (const p of ring) keepOut(p, LINE);
    snow.dome(rings, tip, SNOW[i % 2]);
  }
  // Rock showing through the slide.
  block(s, { x: SADDLE.x - 2.4, z: z0 + 1.5, rot: Math.PI, a: 1.9, b: 1.5, y0: -0.4, y1: 2.7, n: 5, taper: 0.85, shiftX: 0.2, shiftZ: 0.3, keep: LINE, palette: ROCK, mid: false }, rnd);
  block(s, { x: SADDLE.x + 3.0, z: z0 + 1.3, rot: Math.PI, a: 1.5, b: 1.3, y0: -0.4, y1: 1.9, n: 5, taper: 0.85, shiftX: -0.2, shiftZ: 0.3, keep: LINE, palette: ROCK, mid: false }, rnd);
}

/** The cliff walls: a ring of crags beyond the rim, corner towers, a taller row behind, landmarks. */
export function buildCliffs(rock: Soup, snow: Lumps, bare: Soup): void {
  const rnd = seeded(9001);
  let lastIcy = false;
  const rp = newRingPoint();
  const inFall = () => (rp.nx < 0 && Math.abs(rp.z - ICEFALL.z) < ICEFALL.half) || (rp.nx > 0 && Math.abs(rp.z - CRYSTALS.z) < CRYSTALS.half);
  const inSaddle = (pad: number) => rp.nz > 0 && Math.abs(rp.x - SADDLE.x) < SADDLE.half + pad;

  // Front row.
  const len = ringLength(LINE);
  const count = Math.round(len / 4.3);
  for (let i = 0; i < count; i++) {
    ringAt(LINE, ((i + 0.5 + (rnd() - 0.5) * 0.3) / count) * len, rp);
    const H = wallHeight(rp, rnd);
    if (rp.nz < 0 && Math.abs(rp.x - GATE.x) < GATE_SPAN) continue;
    if (inFall() || inSaddle(0)) continue;
    // Now and then a stretch of glacier ice instead of rock (not beside the gate: its ice is the star).
    const nearLandmark = (rp.nz < 0 && Math.abs(rp.x - GATE.x) < GATE_SPAN + 6) || (rp.nx < 0 && Math.abs(rp.z - ICEFALL.z) < 9) || (rp.nx > 0 && Math.abs(rp.z - CRYSTALS.z) < 8);
    const icy: boolean = rnd() < 0.16 && !nearLandmark && !lastIcy;
    lastIcy = icy;
    crag(rock, bare, rp, H, rnd, icy ? GLACIER : ROCK);
  }

  // Corner towers: the square corners of the rim would otherwise leave a notch.
  const cornerDefs: [number, number, number][] = [
    [-1, -1, 13.6],
    [1, -1, 14.1],
    [1, 1, 8.4],
    [-1, 1, 8.0],
  ];
  for (const [sx, sz, h] of cornerDefs) {
    const x = (sx < 0 ? BOUNDS.minX : BOUNDS.maxX) + sx * (LINE + 2.3);
    const z = (sz < 0 ? BOUNDS.minZ : BOUNDS.maxZ) + sz * (LINE + 2.3);
    const rot = Math.atan2(sz, sx) + Math.PI / 2;
    block(rock, { x, z, rot, a: 3.3, b: 3.3, y0: -0.4, y1: h * 0.62, n: 7, taper: 0.9, shiftX: sx * 0.3, shiftZ: sz * 0.3, keep: LINE, palette: ROCK, mid: true }, rnd);
    block(rock, { x: x + sx * 1.2, z: z + sz * 1.2, rot, a: 2.4, b: 2.4, y0: h * 0.4, y1: h, n: 6, taper: 0.7, shiftX: sx * 0.5, shiftZ: sz * 0.5, keep: LINE + 1.2, palette: ROCK, mid: false }, rnd);
  }

  // Back row: wider, taller, simpler. It closes the gaps between the crowns and gives the wall bulk.
  const backD = LINE + 7.4;
  const backLen = ringLength(backD);
  const backCount = Math.round(backLen / 7.6);
  for (let i = 0; i < backCount; i++) {
    ringAt(backD, ((i + 0.5 + (rnd() - 0.5) * 0.4) / backCount) * backLen, rp);
    // South: the wall steps DOWN outward (a view from the south looks in over it).
    const H = rp.nz > 0 ? 4.2 + rnd() * 1.6 : clamp(wallHeight(rp, rnd) + 0.6 + rnd() * 2.6, 6.5, 15.4);
    if (inSaddle(2.5)) continue;
    // Behind the gate the row stands farther back: the gate's rock face and passage are in front of it.
    const behindGate = rp.nz < 0 && Math.abs(rp.x - GATE.x) < GATE_SPAN;
    block(
      rock,
      {
        x: rp.x + rp.nx * (rnd() - 0.5) * 2,
        z: rp.z + rp.nz * (rnd() - 0.5) * 2 - (behindGate ? 2.2 : 0),
        rot: rp.rot + (rnd() - 0.5) * 0.5,
        a: 4.3 + rnd() * 1.3,
        b: 2.7 + rnd() * 0.8,
        y0: -0.4,
        y1: H,
        n: 6,
        taper: 0.68,
        shiftX: rp.nx * 0.8,
        shiftZ: rp.nz * 0.8,
        keep: LINE + (behindGate ? 6.2 : 4.2),
        palette: ROCK,
        mid: false,
      },
      rnd,
    );
  }

  icefall(rock, snow, rnd);
  crystals(rock, rnd);
  saddle(rock, snow, rnd);
}

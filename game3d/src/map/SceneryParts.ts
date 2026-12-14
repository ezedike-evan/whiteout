// The shapes of the old mountain settlement and of the loose things on the snow (see Scenery.ts).
// Every shape stands on y = 0 at its own middle. Muted stone and wood only: gold stays the player's.

import * as THREE from "three";
import { COLOR } from "../config";
import { G, type StaticPart, type V3 } from "../render/toon";
import { stream } from "./noise";

const STONE = 0x6c78a8;
const STONE_DK = 0x525d8a;
const STONE_LT = 0x8a96c4;
const SLATE = 0x3a4270;
const WOOD = 0x5a4a63;
const WOOD_DK = 0x4a3d52;
const IRON = 0x39467a;
const HOLE = 0x0d1124;
const SNOW = COLOR.snow;

const box = (w: number, h: number, d: number, color: number, pos: V3, rot?: V3, outline = true): StaticPart => ({ geo: G.box(w, h, d), color, pos, rot, outline });
/** A lump of snow: never outlined, so it sits on things instead of looking like a thing. */
const cap = (w: number, h: number, d: number, pos: V3, rot?: V3): StaticPart => ({ geo: G.box(w * 0.9, h, d * 1.08), color: SNOW, pos, rot, flat: true, outline: false });

/** A broken stone wall, 2.4 m along x, as tall as `tops` says (one height per stone). */
function wall(tops: number[], window = false): StaticPart[] {
  const out: StaticPart[] = [];
  const w = 2.4 / tops.length;
  tops.forEach((h, i) => {
    const x = -1.2 + w * (i + 0.5);
    const c = [STONE, STONE_DK, STONE_LT][(i * 2 + tops.length) % 3];
    out.push(box(w + 0.02, h, 0.46 + (i % 2) * 0.06, c, [x, h / 2, 0]));
    out.push(cap(w * 0.95, 0.14, 0.5, [x, h + 0.02, 0]));
  });
  if (window) out.push(box(0.62, 0.72, 0.56, HOLE, [0.02, 1.15, 0], undefined, false), box(0.9, 0.14, 0.62, STONE_LT, [0.02, 1.58, 0]));
  // Fallen stones at the foot.
  out.push({ geo: G.ico(0.26, 0), color: STONE_DK, pos: [0.75, 0.1, 0.55], flat: true });
  return out;
}

/** The end of a house: a stepped stone triangle with a dark window, still standing. */
function gable(): StaticPart[] {
  return [
    box(3.4, 2.0, 0.5, STONE, [0, 1.0, 0]),
    box(2.5, 0.8, 0.48, STONE_DK, [-0.08, 2.4, 0]),
    box(1.6, 0.75, 0.46, STONE, [-0.15, 3.15, 0]),
    box(0.7, 0.6, 0.44, STONE_LT, [-0.3, 3.8, 0]),
    box(0.66, 0.8, 0.56, HOLE, [0, 2.3, 0], undefined, false),
    box(0.95, 0.16, 0.66, STONE_LT, [0, 2.78, 0]),
    // What is left of the roof edge.
    box(2.5, 0.16, 0.66, SLATE, [0.85, 3.05, 0], [0, 0, -0.78]),
    cap(2.3, 0.14, 0.6, [0.98, 3.18, 0], [0, 0, -0.78]),
    cap(0.8, 0.2, 0.55, [-0.3, 4.14, 0]),
    cap(0.9, 0.16, 0.55, [-1.3, 2.05, 0]),
  ];
}

/** Half a roof still up at one end of a house: the end at +x rests on the gable, two posts hold the rest. */
function roof(): StaticPart[] {
  const out: StaticPart[] = [];
  for (const s of [-1, 1]) {
    out.push(box(2.9, 0.16, 3.0, SLATE, [0, 2.95, s * 1.3], [s * 0.55, 0, 0]));
    out.push(box(2.2, 0.14, 1.7, SNOW, [0.3, 3.36, s * 0.78], [s * 0.55, 0, 0], false));
    out.push(box(0.22, 2.2, 0.22, WOOD_DK, [-1.3, 1.1, s * 2.35]));
    // A bare rafter sticking out where the slates have gone.
    out.push(box(0.14, 0.14, 3.0, WOOD, [-1.85, 2.9, s * 1.3], [s * 0.55, 0, 0]));
  }
  out.push(box(4.0, 0.18, 0.18, WOOD_DK, [-0.45, 3.76, 0]));
  return out;
}

function chimney(): StaticPart[] {
  return [
    box(1.15, 1.5, 0.9, STONE_DK, [0, 0.75, 0]),
    box(0.66, 0.6, 0.1, HOLE, [0, 0.45, 0.45], undefined, false),
    box(0.8, 2.4, 0.66, STONE, [0, 2.6, 0]),
    box(1.0, 0.24, 0.86, STONE_LT, [0, 3.9, 0]),
    box(0.3, 0.45, 0.6, STONE, [-0.2, 4.2, 0]),
    cap(1.0, 0.2, 0.8, [0.1, 4.08, 0]),
    cap(1.2, 0.18, 0.8, [0, 1.54, 0]),
  ];
}

/** Roof timbers fallen into the house. */
function beams(): StaticPart[] {
  return [
    box(3.6, 0.22, 0.22, WOOD, [0, 0.72, 0], [0.1, 0.25, 0.34]),
    box(2.9, 0.2, 0.2, WOOD_DK, [0.2, 0.35, 0.5], [0, -0.5, -0.14]),
    box(2.2, 0.18, 0.18, WOOD, [-0.3, 0.2, -0.45], [0, 0.9, 0.08]),
    cap(1.7, 0.1, 0.26, [-0.2, 0.87, 0], [0.1, 0.25, 0.34]),
  ];
}

/** Snow that has drifted into a room. */
function heap(): StaticPart[] {
  return [
    { geo: G.ico(1.5, 1), color: 0xdbe6fb, pos: [0, -0.12, 0], scale: [1.25, 0.42, 0.95], flat: true, outline: false },
    { geo: G.ico(0.9, 1), color: SNOW, pos: [0.5, 0.18, 0.15], scale: [1, 0.45, 0.85], flat: true, outline: false },
  ];
}

function fence(broken: boolean): StaticPart[] {
  const out: StaticPart[] = [];
  for (const x of [-1.45, 1.45]) {
    out.push(box(0.18, 1.25, 0.18, WOOD_DK, [x, 0.6, 0], [0, 0, broken && x > 0 ? -0.22 : 0]));
    out.push(cap(0.3, 0.12, 0.26, [x + (broken && x > 0 ? 0.14 : 0), 1.25, 0]));
  }
  out.push(box(3.0, 0.11, 0.08, WOOD, [0, 0.93, 0.03], [0, 0, broken ? -0.2 : 0.015]));
  if (broken) out.push(box(1.3, 0.11, 0.08, WOOD, [-0.75, 0.55, 0.03], [0, 0, -0.06]));
  else out.push(box(3.0, 0.11, 0.08, WOOD, [0, 0.52, 0.03], [0, 0, -0.02]));
  return out;
}

/** A line pole. The crossarm runs along x; wires hang from height POLE_TOP. */
export const POLE_TOP = 5.25;
export const POLE_ARM = 0.62;
function pole(): StaticPart[] {
  return [
    { geo: G.cyl(0.11, 0.17, 5.6, 6), color: WOOD_DK, pos: [0, 2.8, 0] },
    box(1.55, 0.14, 0.14, WOOD, [0, 5.1, 0]),
    box(0.12, 0.22, 0.12, IRON, [-POLE_ARM, 5.24, 0]),
    box(0.12, 0.22, 0.12, IRON, [POLE_ARM, 5.24, 0]),
    box(0.09, 0.9, 0.09, WOOD, [0.28, 4.72, 0], [0, 0, -0.72], false),
    cap(0.38, 0.18, 0.32, [0, 5.66, 0]),
  ];
}

/** A wire 1 m long along x, scaled to its span. */
function wire(): StaticPart[] {
  return [box(1, 0.035, 0.035, COLOR.ink, [0, 0, 0], undefined, false)];
}

function barrel(): StaticPart[] {
  return [
    { geo: G.cyl(0.34, 0.34, 0.9, 8), color: WOOD, pos: [0, 0.44, 0] },
    { geo: G.cyl(0.37, 0.37, 0.08, 8), color: IRON, pos: [0, 0.2, 0], outline: false },
    { geo: G.cyl(0.37, 0.37, 0.08, 8), color: IRON, pos: [0, 0.68, 0], outline: false },
    cap(0.66, 0.14, 0.6, [0, 0.92, 0]),
  ];
}

/** A wagon that never left: one wheel off, the bed leaning, its load snowed over. */
function cart(): StaticPart[] {
  const out: StaticPart[] = [
    box(2.5, 0.14, 1.3, WOOD, [0, 0.72, 0], [0, 0, 0.16]),
    box(2.5, 0.42, 0.1, WOOD_DK, [-0.02, 0.98, -0.62], [0, 0, 0.16]),
    box(2.5, 0.42, 0.1, WOOD_DK, [-0.02, 0.98, 0.62], [0, 0, 0.16]),
    box(1.7, 0.1, 0.1, WOOD_DK, [2.0, 0.55, -0.4], [0, 0, -0.2]),
    box(1.7, 0.1, 0.1, WOOD_DK, [2.0, 0.55, 0.4], [0, 0, -0.2]),
    cap(1.8, 0.28, 1.1, [-0.3, 0.98, 0], [0, 0, 0.16]),
  ];
  const wheel = (pos: V3, rot: V3) => {
    out.push({ geo: G.torus(0.56, 0.085, 5, 12), color: WOOD_DK, pos, rot });
    const spin = new THREE.Euler(rot[0], rot[1], rot[2]);
    for (let i = 0; i < 3; i++) {
      const q = new THREE.Quaternion().setFromEuler(spin).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (i * Math.PI) / 3));
      const e = new THREE.Euler().setFromQuaternion(q);
      out.push(box(1.05, 0.07, 0.07, WOOD, pos, [e.x, e.y, e.z], false));
    }
  };
  wheel([-0.55, 0.62, 0.78], [0, 0, 0]);
  wheel([0.9, 0.1, -1.15], [-1.45, 0, 0.3]); // the one that came off, flat in the snow
  return out;
}

function well(): StaticPart[] {
  const out: StaticPart[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    out.push(box(0.72, 0.8 + (i % 3) * 0.08, 0.36, i % 2 ? STONE : STONE_LT, [Math.cos(a) * 0.98, 0.4, Math.sin(a) * 0.98], [0, Math.PI / 2 - a, 0]));
    out.push(cap(0.55, 0.1, 0.34, [Math.cos(a) * 0.98, 0.86 + (i % 3) * 0.08, Math.sin(a) * 0.98], [0, Math.PI / 2 - a, 0]));
  }
  out.push({ geo: G.cyl(0.85, 0.85, 0.1, 9), color: 0x7fc0ee, pos: [0, 0.5, 0], outline: false });
  for (const x of [-1.05, 1.05]) out.push(box(0.18, 2.5, 0.18, WOOD_DK, [x, 1.25, 0]));
  out.push(box(2.3, 0.13, 0.13, WOOD, [0, 2.0, 0]));
  out.push(box(2.8, 0.14, 1.0, SLATE, [0, 2.62, 0.42], [0.5, 0, 0]));
  out.push(box(2.8, 0.14, 1.0, SLATE, [0, 2.62, -0.42], [-0.5, 0, 0]));
  out.push(cap(2.7, 0.22, 0.8, [0, 2.9, 0]));
  return out;
}

function signpost(): StaticPart[] {
  return [
    box(0.2, 2.4, 0.2, WOOD_DK, [0, 1.2, 0], [0, 0, 0.05]),
    box(1.25, 0.34, 0.09, WOOD, [0.42, 2.1, 0.08], [0, 0.15, 0.04]),
    box(1.05, 0.32, 0.09, WOOD, [-0.36, 1.66, -0.08], [0, -0.5, -0.09]),
    box(0.22, 0.22, 0.09, WOOD, [1.06, 2.12, -0.02], [0, 0.15, 0.82]),
    cap(1.1, 0.1, 0.22, [0.42, 2.32, 0.08], [0, 0.15, 0.04]),
    cap(0.36, 0.14, 0.32, [-0.06, 2.45, 0]),
  ];
}

/** One leg of the old gate across the north road. `whole`: it still has its spring of the arch. */
function gatePost(whole: boolean): StaticPart[] {
  const h = whole ? 6.2 : 4.1;
  const out: StaticPart[] = [
    box(2.5, 0.8, 2.5, STONE_DK, [0, 0.4, 0]),
    box(1.9, h - 0.8, 1.9, STONE, [0, 0.8 + (h - 0.8) / 2, 0]),
    box(1.96, 0.34, 1.96, STONE_DK, [0, 2.6, 0], undefined, false),
    box(0.5, 0.9, 0.12, HOLE, [0, 3.45, 0.93], undefined, false),
    cap(1.6, 0.2, 1.4, [0.2, 0.86, 0.9]),
  ];
  if (whole) {
    out.push(box(2.35, 0.5, 2.35, STONE_LT, [0, h + 0.2, 0]));
    for (const x of [-0.82, 0.82]) for (const z of [-0.82, 0.82]) out.push(box(0.6, 0.55, 0.6, STONE, [x, h + 0.7, z]), cap(0.6, 0.16, 0.56, [x, h + 1.0, z]));
    out.push(cap(1.5, 0.26, 1.5, [0, h + 0.5, 0]));
    // The arch reaching out over the road, snapped off.
    out.push(box(1.7, 0.7, 1.1, STONE, [1.6, h - 0.55, 0], [0, 0, 0.3]));
    out.push(box(1.4, 0.6, 1.05, STONE_LT, [2.95, h - 0.12, 0], [0, 0, 0.14]));
    out.push(cap(1.7, 0.18, 1.0, [1.55, h - 0.12, 0], [0, 0, 0.3]));
    out.push(cap(1.4, 0.18, 1.0, [2.95, h + 0.26, 0], [0, 0, 0.14]));
  } else {
    out.push(box(0.9, 0.9, 1.9, STONE_LT, [-0.5, h + 0.45, 0]));
    out.push(cap(0.9, 0.22, 1.8, [-0.5, h + 0.95, 0]), cap(1.0, 0.2, 1.8, [0.45, h + 0.05, 0]));
    out.push({ geo: G.ico(0.65, 0), color: STONE, pos: [-1.5, 0.35, 1.5], flat: true }, { geo: G.ico(0.45, 0), color: STONE_LT, pos: [-2.2, 0.2, 0.4], flat: true });
  }
  return out;
}

/** The village bell tower, the thing you see the settlement by. */
function bellTower(): StaticPart[] {
  const out: StaticPart[] = [
    box(4.4, 0.9, 4.4, STONE_DK, [0, 0.45, 0]),
    box(3.7, 6.6, 3.7, STONE, [0, 4.0, 0]),
    box(3.82, 0.4, 3.82, STONE_DK, [0, 3.4, 0], undefined, false),
    box(3.95, 0.4, 3.95, STONE_LT, [0, 7.45, 0]),
    box(1.2, 2.0, 0.14, HOLE, [0, 1.9, 1.86], undefined, false),
    box(0.7, 1.0, 0.14, HOLE, [0, 5.4, 1.86], undefined, false),
    box(0.14, 1.0, 0.7, HOLE, [1.86, 5.4, 0], undefined, false),
    box(0.14, 1.0, 0.7, HOLE, [-1.86, 4.6, 0], undefined, false),
    cap(2.6, 0.3, 1.0, [0.5, 0.95, 2.0]),
  ];
  // The open belfry: four piers, one snapped short.
  for (const [x, z, h] of [
    [-1.45, -1.45, 2.4],
    [1.45, -1.45, 2.4],
    [-1.45, 1.45, 2.4],
    [1.45, 1.45, 1.2],
  ]) {
    out.push(box(0.75, h, 0.75, STONE, [x, 7.65 + h / 2, z]));
    if (h < 2) out.push(cap(0.8, 0.2, 0.75, [x, 7.7 + h, z]));
  }
  out.push(box(3.9, 0.36, 0.7, STONE_LT, [0, 10.2, -1.45]), box(0.7, 0.36, 3.9, STONE_LT, [-1.45, 10.2, 0]));
  // The bell, iron, still hanging.
  out.push(box(3.0, 0.18, 0.18, WOOD_DK, [0, 9.75, 0]));
  out.push({ geo: G.cyl(0.34, 0.66, 0.95, 9), color: IRON, pos: [0, 9.1, 0] }, { geo: G.ball(0.2, 8, 6), color: IRON, pos: [0, 8.55, 0] });
  // What is left of the spire: bare timbers and half a face of slates.
  out.push(box(0.2, 3.6, 0.2, WOOD_DK, [-0.75, 11.8, -0.75], [0.42, 0, -0.42]));
  out.push(box(0.2, 3.6, 0.2, WOOD_DK, [0.75, 11.8, -0.75], [0.42, 0, 0.42]));
  out.push(box(0.2, 2.4, 0.2, WOOD_DK, [-0.95, 11.3, 0.9], [-0.42, 0, -0.42]));
  out.push(box(2.5, 2.9, 0.14, SLATE, [-0.1, 11.6, -0.8], [0.42, 0, 0]));
  out.push(cap(2.6, 0.24, 1.0, [-0.1, 12.55, -0.45], [0.42, 0, 0]), cap(1.6, 0.3, 1.6, [-0.6, 10.45, -0.9]));
  return out;
}

function cairn(): StaticPart[] {
  const stone = (r: number, color: number, y: number, x: number, sy: number): StaticPart => ({ geo: G.ico(r, 0), color, pos: [x, y, 0], scale: [1, sy, 0.95], flat: true });
  return [stone(0.55, STONE_DK, 0.25, 0, 0.6), stone(0.42, STONE, 0.68, 0.06, 0.6), stone(0.3, STONE_LT, 1.02, -0.05, 0.65), stone(0.18, STONE, 1.3, 0.02, 0.9), cap(0.34, 0.1, 0.3, [0.02, 1.48, 0])];
}

function woodpile(): StaticPart[] {
  const out: StaticPart[] = [];
  for (const [y, z] of [
    [0.18, -0.36],
    [0.18, 0],
    [0.18, 0.36],
    [0.49, -0.18],
    [0.49, 0.18],
    [0.8, 0],
  ]) {
    out.push({ geo: G.cyl(0.18, 0.18, 1.7, 6), color: y > 0.4 ? WOOD : WOOD_DK, pos: [0, y, z], rot: [0, 0, Math.PI / 2] });
  }
  out.push(cap(1.6, 0.2, 0.55, [0, 1.0, 0]));
  return out;
}

export type PieceKind = keyof typeof PIECES;

/**
 * How a piece gives way to a truck: "tip" falls flat, "crumble" drops into the snow, "stay" is only
 * snow. `hit` is the radius a truck has to reach into, and `long` adds two more such spots at +-long on x.
 */
export const PIECES = {
  wallLow: { parts: () => wall([0.55, 0.85, 0.45]), fall: "crumble", hit: 0.7, long: 0.85 },
  wallMid: { parts: () => wall([1.6, 1.25, 0.85]), fall: "crumble", hit: 0.7, long: 0.85 },
  wallHigh: { parts: () => wall([2.1, 2.3, 1.7], true), fall: "crumble", hit: 0.7, long: 0.85 },
  gable: { parts: gable, fall: "crumble", hit: 0.8, long: 1.2 },
  chimney: { parts: chimney, fall: "crumble", hit: 0.7, long: 0 },
  beams: { parts: beams, fall: "crumble", hit: 1.2, long: 0 },
  roof: { parts: roof, fall: "crumble", hit: 1.8, long: 0 },
  heap: { parts: heap, fall: "stay", hit: 0, long: 0 },
  fence: { parts: () => fence(false), fall: "tip", hit: 0.4, long: 1.1 },
  fenceBroken: { parts: () => fence(true), fall: "tip", hit: 0.4, long: 1.1 },
  pole: { parts: pole, fall: "tip", hit: 0.35, long: 0 },
  wire: { parts: wire, fall: "stay", hit: 0, long: 0 },
  barrel: { parts: barrel, fall: "tip", hit: 0.4, long: 0 },
  cart: { parts: cart, fall: "crumble", hit: 1.2, long: 0.8 },
  well: { parts: well, fall: "crumble", hit: 1.3, long: 0 },
  sign: { parts: signpost, fall: "tip", hit: 0.35, long: 0 },
  gateWhole: { parts: () => gatePost(true), fall: "crumble", hit: 1.3, long: 0 },
  gateBroken: { parts: () => gatePost(false), fall: "crumble", hit: 1.3, long: 0 },
  bellTower: { parts: bellTower, fall: "crumble", hit: 2.3, long: 0 },
  cairn: { parts: cairn, fall: "crumble", hit: 0.5, long: 0 },
  woodpile: { parts: woodpile, fall: "crumble", hit: 0.7, long: 0.5 },
} as const satisfies Record<string, { parts: () => StaticPart[]; fall: "tip" | "crumble" | "stay"; hit: number; long: number }>;

// ---------------------------------------------------------------- loose things, instanced

/**
 * A snow drift, 1 m long across the wind (x), running 1 m downwind (+z) from its crest. The toon ramp
 * cannot shade a slope this shallow, so the light is painted on. The colors are multipliers over the
 * ground's own color (set per instance), so the windward edge melts into the snow it lies on.
 */
export function driftGeometry(): THREE.BufferGeometry {
  const N = 6;
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  // Across the drift: the windward toe and shoulder, the crest, then the steep lee face down to its foot.
  // Ends pinch out.
  const rows = Array.from({ length: N + 1 }, (_, i) => {
    const u = i / N;
    const x = u - 0.5;
    const s = Math.sin(u * Math.PI);
    const h = Math.pow(s, 0.9);
    const bend = 0.28 * (x * x * 4);
    return [
      [x, -0.04, -0.6 * s - 0.02 + bend],
      [x, h * 0.68, -0.27 * s + bend],
      [x, h, 0.01 * s + bend],
      [x, h * 0.42, 0.17 * s + bend],
      [x, -0.04, 0.38 * s + 0.02 + bend],
    ];
  });
  // One color per line across; the crest has two, so the light breaks sharply there.
  const flat = [1, 1, 1];
  const lit = [1.09, 1.08, 1.04];
  const top = [1.16, 1.14, 1.07];
  const lee = [0.7, 0.77, 0.94];
  const low = [0.8, 0.86, 0.97];
  const bands: [number, number, number[], number[]][] = [
    [0, 1, flat, lit],
    [1, 2, lit, top],
    [2, 3, lee, low],
    [3, 4, low, flat],
  ];
  const put = (v: number[], c: number[]) => {
    pos.push(v[0], v[1], v[2]);
    col.push(c[0], c[1], c[2]);
    nor.push(0, 1, 0);
  };
  for (let i = 0; i < N; i++) {
    for (const [p, q, cp, cq] of bands) {
      const a = rows[i];
      const b = rows[i + 1];
      put(a[p], cp);
      put(a[q], cq);
      put(b[q], cq);
      put(a[p], cp);
      put(b[q], cq);
      put(b[p], cp);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A few stones poking out of the snow, about 1 m across. */
export function stoneParts(): StaticPart[] {
  return [
    { geo: G.ico(0.4, 0), color: STONE_DK, pos: [0, 0.1, 0], scale: [1.2, 0.8, 1], flat: true },
    { geo: G.ico(0.24, 0), color: STONE, pos: [0.55, 0.05, 0.22], flat: true },
    { geo: G.ico(0.15, 0), color: STONE_LT, pos: [-0.45, 0.03, -0.3], flat: true },
    cap(0.6, 0.12, 0.45, [-0.03, 0.4, 0]),
  ];
}

/** A dead shrub: bare twigs, about 1 m tall. */
export function shrubParts(): StaticPart[] {
  const rnd = stream(311);
  const out: StaticPart[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd() * 0.5;
    const lean = 0.25 + rnd() * 0.8;
    const len = 0.55 + rnd() * 0.6;
    d.set(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d));
    out.push({ geo: new THREE.ConeGeometry(0.045, len, 3, 1, true), color: i % 3 ? WOOD : WOOD_DK, pos: [d.x * len * 0.5, d.y * len * 0.5, d.z * len * 0.5], rot: [e.x, e.y, e.z], outline: false });
  }
  return out;
}

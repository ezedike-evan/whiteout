// New shapes for the city's surface: the tavern, the scout tower's map table, the parade ground, the base gate, the depot lines.
// Same toolbox as the village pieces (parts.ts): boxes, cones, ico stones, snow caps never outlined. Each shape stands on y = 0 at its
// own middle and its front looks +z.

import { G, type StaticPart, type V3 } from "../../render/toon";
import { C, banner, box, cap, glow, lantern, prism, roofParts } from "./parts";

/** Warm timber, the only warm "material" colours. Light and the hearth do the rest (as in the lodge sample). */
export const W = { logA: 0x9a6338, logB: 0x86532f, logEnd: 0xc89258, post: 0x5b3a28, beam: 0x6b4430, floor: 0x9a6a44, wall: 0xb07a46, rug: 0x3a6fb0, rugIn: 0x4f8fd6, glass: 0x9fd0f0, straw: 0xd9b46a };

const stone = (r: number, color: number, pos: V3, scale: V3): StaticPart => ({ geo: G.ico(r, 0), color, pos, scale, flat: true });
const at = (p: StaticPart[], dx: number, dy: number, dz: number): StaticPart[] => p.map((q) => ({ ...q, pos: [(q.pos?.[0] ?? 0) + dx, (q.pos?.[1] ?? 0) + dy, (q.pos?.[2] ?? 0) + dz] as V3 }));

// ---------------------------------------------------------------- the tavern

/** Footprint (x across the front, z depth), the floor height, and where the fun happens (shared with the people). */
export const TAV = { L: 9.6, D: 6.6, F: 0.55 };
export const TAV_SPOT = {
  fireplace: { x: -1.2, z: -TAV.D / 2 + 1.1 },
  /** Barrel rack: four columns along z, two shelves. */
  rackX: 3.95,
  rackZ: [-2.75, -1.85, -0.95, -0.05],
  rackY: [TAV.F + 0.95 + 0.4, TAV.F + 2.05 + 0.4],
  dance: { x: -0.7, z: 1.3 },
  tables: [{ x: 1.7, z: -1.7 }, { x: 3.0, z: 1.9 }],
  bar: { x: -TAV.L / 2 + 1.4, z0: -2.7, z1: 0.9 },
  bartender: { x: -TAV.L / 2 + 0.75, z: -0.9 },
};
export const tavernLevel = (soldiers: number) => (soldiers >= 150 ? 3 : soldiers >= 70 ? 2 : 1);

export function tavernParts(level: number): StaticPart[] {
  const { L, D, F } = TAV;
  const out: StaticPart[] = [
    box(L + 0.7, 1.1, D + 0.7, C.stoneDk, [0, 0, 0]),
    box(L + 0.3, 0.1, D + 0.3, C.stone, [0, 0.52, 0], undefined, false),
    box(L, 0.08, D, W.floor, [0, F, 0], undefined, false),
    // The back wall and both side walls, with a warm lit lining inside.
    box(L, 3.3, 0.3, W.logA, [0, F + 1.65, -D / 2]),
    box(L - 0.5, 3.0, 0.08, W.wall, [0, F + 1.65, -D / 2 + 0.2], undefined, false),
    box(0.3, 3.3, D, W.logA, [-L / 2, F + 1.65, 0]),
    box(0.3, 3.3, D, W.logA, [L / 2, F + 1.65, 0]),
    box(0.08, 3.0, D - 0.4, W.wall, [-L / 2 + 0.2, F + 1.65, 0], undefined, false),
    box(0.08, 3.0, D - 0.4, W.wall, [L / 2 - 0.2, F + 1.65, 0], undefined, false),
    // Timber frame lines along the back wall.
    ...[-3.6, -1.8, 0, 1.8, 3.6].map((x) => box(0.16, 3.1, 0.1, W.beam, [x, F + 1.65, -D / 2 + 0.27], undefined, false)),
    box(L, 0.16, 0.1, W.beam, [0, F + 3.0, -D / 2 + 0.27], undefined, false),
    // The open front: two corner posts, a lintel, and low rails either side of the door.
    box(0.38, 3.5, 0.38, W.post, [-L / 2, F + 1.75, D / 2]),
    box(0.38, 3.5, 0.38, W.post, [L / 2, F + 1.75, D / 2]),
    box(L + 0.6, 0.42, 0.42, W.beam, [0, F + 3.4, D / 2]),
    box(2.0, 0.8, 0.22, W.logB, [-L / 2 + 1.1, F + 0.4, D / 2]),
    box(2.0, 0.8, 0.22, W.logB, [L / 2 - 1.1, F + 0.4, D / 2]),
    // Lit windows on the outer faces of the side walls.
    glow(0.06, 0.9, 1.1, [-L / 2 - 0.17, F + 1.9, -0.8]),
    glow(0.06, 0.9, 1.1, [L / 2 + 0.17, F + 1.9, -0.8]),
    box(0.1, 1.05, 1.25, W.post, [-L / 2 - 0.12, F + 1.9, -0.8], undefined, false),
    box(0.1, 1.05, 1.25, W.post, [L / 2 + 0.12, F + 1.9, -0.8], undefined, false),
    // The roof over it all, ridge along x.
    ...roofParts(L + 1.3, D + 1.9, 2.3, F + 3.6, C.roof, 0.1),
    // Chimney over the fireplace.
    box(1.0, 3.2, 1.0, C.stone, [TAV_SPOT.fireplace.x, F + 5.1, -D / 2 + 0.95]),
    cap(1.1, 0.16, 1.1, [TAV_SPOT.fireplace.x, F + 6.75, -D / 2 + 0.95]),
    // The hearth: a stone block with a dark mouth and a bright fire box behind the flames.
    box(2.6, 2.7, 0.9, C.stoneDk, [TAV_SPOT.fireplace.x, F + 1.35, -D / 2 + 0.6]),
    box(1.6, 1.4, 0.12, C.hole, [TAV_SPOT.fireplace.x, F + 0.8, -D / 2 + 1.07], undefined, false),
    glow(1.2, 0.5, 0.06, [TAV_SPOT.fireplace.x, F + 0.4, -D / 2 + 1.12], 0xff9a4a),
    box(3.0, 0.2, 1.2, C.stoneLt, [TAV_SPOT.fireplace.x, F + 2.8, -D / 2 + 0.7]),
  ];
  // The bar along the left wall, a shelf of bottles behind it.
  const bx = TAV_SPOT.bar.x;
  out.push(box(0.9, 1.05, TAV_SPOT.bar.z1 - TAV_SPOT.bar.z0, W.logB, [bx, F + 0.52, (TAV_SPOT.bar.z0 + TAV_SPOT.bar.z1) / 2]));
  out.push(box(1.2, 0.1, TAV_SPOT.bar.z1 - TAV_SPOT.bar.z0 + 0.2, W.logEnd, [bx, F + 1.1, (TAV_SPOT.bar.z0 + TAV_SPOT.bar.z1) / 2]));
  out.push(box(0.45, 0.1, 3.8, W.beam, [-L / 2 + 0.42, F + 1.95, -0.9], undefined, false), box(0.45, 0.1, 3.8, W.beam, [-L / 2 + 0.42, F + 2.65, -0.9], undefined, false));
  for (let i = 0; i < 9; i++) {
    const z = -2.6 + i * 0.42;
    for (const [y, k] of [[F + 2.25, 0], [F + 3.0, 1]] as const) out.push({ geo: G.cyl(0.07, 0.09, 0.36, 6), color: (i + k) % 3 === 0 ? C.gold : (i + k) % 3 === 1 ? W.glass : C.mist, pos: [-L / 2 + 0.42, y, z], outline: false });
  }
  for (const z of [-2.3, -1.0, 0.3]) out.push({ geo: G.cyl(0.26, 0.22, 0.12, 8), color: W.logA, pos: [bx + 1.35, F + 0.7, z] }, box(0.1, 0.7, 0.1, W.post, [bx + 1.35, F + 0.35, z], undefined, false));
  // Two round tables with stools.
  for (const t of TAV_SPOT.tables) {
    out.push({ geo: G.cyl(0.85, 0.85, 0.1, 10), color: W.logEnd, pos: [t.x, F + 1.05, t.z] }, { geo: G.cyl(0.13, 0.17, 1.0, 6), color: W.post, pos: [t.x, F + 0.5, t.z], outline: false });
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + t.x;
      out.push({ geo: G.cyl(0.3, 0.26, 0.5, 7), color: W.logA, pos: [t.x + Math.cos(a) * 1.25, F + 0.3, t.z + Math.sin(a) * 1.25] });
    }
    out.push({ geo: G.cyl(0.08, 0.1, 0.2, 6), color: C.gold, pos: [t.x + 0.3, F + 1.2, t.z + 0.1], outline: false }, { geo: G.cyl(0.08, 0.1, 0.2, 6), color: C.mist, pos: [t.x - 0.35, F + 1.2, t.z - 0.15], outline: false });
  }
  // The dance floor: a rug with a gold border.
  const d = TAV_SPOT.dance;
  out.push(box(3.5, 0.04, 2.9, C.gold, [d.x, F + 0.06, d.z], undefined, false), box(3.3, 0.05, 2.7, W.rug, [d.x, F + 0.07, d.z], undefined, false), box(2.6, 0.06, 2.0, W.rugIn, [d.x, F + 0.08, d.z], undefined, false), { geo: G.cyl(0.7, 0.7, 0.07, 14), color: C.gold, pos: [d.x, F + 0.09, d.z], outline: false });
  // The barrel rack on the right: two shelves and their ends. The barrels themselves are instanced (they empty).
  for (const y of [F + 0.9, F + 2.0]) out.push(box(1.3, 0.1, 3.9, W.post, [TAV_SPOT.rackX, y, -1.4]));
  for (const z of [-3.35, 0.55]) out.push(box(0.14, 2.6, 0.14, W.post, [TAV_SPOT.rackX - 0.6, F + 1.4, z], undefined, false), box(0.14, 2.6, 0.14, W.post, [TAV_SPOT.rackX + 0.6, F + 1.4, z], undefined, false));
  // A sign over the rack, with a gold apple on it (the supplies the tavern runs on).
  out.push(box(1.7, 0.5, 0.1, W.logEnd, [TAV_SPOT.rackX, F + 3.05, -3.5]), { geo: G.ball(0.17, 8, 6), color: C.gold, pos: [TAV_SPOT.rackX - 0.5, F + 3.05, -3.42], outline: false });
  // Hanging lanterns along the beam, and bunting on the lintel.
  out.push(...lantern(-3.2, F + 2.75, 1.4), ...lantern(0.6, F + 2.75, 0.4), ...lantern(3.4, F + 2.75, 1.8));
  for (let i = 0; i < 10; i++) out.push({ geo: G.cone(0.2, 0.46, 3), color: i % 3 === 0 ? C.gold : i % 3 === 1 ? C.parka : C.snow, pos: [-4.2 + i * 0.93, F + 3.0, D / 2 + 0.25], rot: [Math.PI, 0, 0], outline: false });
  // The hanging sign outside, a gold mug.
  out.push(box(0.2, 4.4, 0.2, W.post, [L / 2 + 0.9, 2.2, D / 2 + 0.8]), box(1.5, 0.12, 0.12, W.post, [L / 2 + 0.2, 4.1, D / 2 + 0.8], undefined, false), box(1.1, 0.9, 0.1, W.logEnd, [L / 2 - 0.2, 3.5, D / 2 + 0.8]));
  out.push({ geo: G.cyl(0.24, 0.21, 0.46, 8), color: C.gold, pos: [L / 2 - 0.25, 3.5, D / 2 + 0.88], outline: false }, { geo: G.torus(0.14, 0.035, 5, 10, Math.PI), color: C.gold, pos: [L / 2 - 0.0, 3.5, D / 2 + 0.88], rot: [0, 0, -Math.PI / 2], outline: false });
  if (level >= 2) {
    // A porch: the roof runs forward on two more posts, with a lantern each and a plank step.
    out.push(...roofParts(L + 1.3, 2.6, 1.0, F + 3.2, C.roofLt, D / 2 + 1.5));
    for (const s of [-1, 1]) out.push(box(0.3, 3.3, 0.3, W.post, [s * (L / 2 - 0.3), F + 1.65, D / 2 + 2.45]), ...lantern(s * (L / 2 - 0.6), F + 2.7, D / 2 + 2.45));
    out.push(box(L - 1.4, 0.18, 2.4, W.floor, [0, 0.3, D / 2 + 1.4]));
    out.push(box(2.4, 0.14, 0.8, W.logEnd, [0, 0.12, D / 2 + 2.9], undefined, false));
  }
  if (level >= 3) {
    // A second chimney, gold trim on the lintel, a banner, and a cider press out by the wall.
    out.push(box(0.8, 2.6, 0.8, C.stone, [3.6, F + 5.0, -D / 2 + 1.3]), cap(0.9, 0.16, 0.9, [3.6, F + 6.4, -D / 2 + 1.3]));
    out.push(box(L + 0.2, 0.1, 0.14, C.gold, [0, F + 3.65, D / 2 + 0.1], undefined, false));
    out.push(...banner(-L / 2 - 1.2, D / 2 - 0.2, 5.4, C.parka));
    out.push({ geo: G.cyl(0.55, 0.5, 0.9, 9), color: W.logA, pos: [-L / 2 - 1.5, 0.55, -1.5] }, box(1.4, 0.12, 0.5, W.post, [-L / 2 - 1.5, 1.5, -1.5]), box(0.12, 1.1, 0.12, W.post, [-L / 2 - 1.5, 1.05, -1.5], undefined, false));
  }
  return out;
}

/** One standing barrel of the tavern's stock (instanced; they leave one by one). */
export function tavernBarrel(): StaticPart[] {
  const out: StaticPart[] = [{ geo: G.cyl(0.42, 0.38, 0.8, 9), color: W.logA, pos: [0, 0, 0] }];
  for (const y of [-0.22, 0.22]) out.push({ geo: G.torus(0.41, 0.03, 4, 9), color: 0x39467a, pos: [0, y, 0], rot: [Math.PI / 2, 0, 0], outline: false });
  out.push({ geo: G.ball(0.12, 6, 4), color: C.gold, pos: [0.3, 0.05, 0.3], outline: false });
  return out;
}
export function mug(): StaticPart[] {
  return [{ geo: G.cyl(0.07, 0.06, 0.15, 6), color: C.gold, pos: [0, 0, 0], outline: false }, { geo: G.cyl(0.062, 0.062, 0.02, 6), color: C.snow, pos: [0, 0.07, 0], outline: false }];
}

// ---------------------------------------------------------------- the scout tower's map table

export const TABLE_SPOT = { table: { x: 0, z: 0.4 }, W: 5.8, D: 4.6 };
export function mapPavilion(): StaticPart[] {
  const { W: w, D: d } = TABLE_SPOT;
  const out: StaticPart[] = [
    box(w + 0.6, 0.5, d + 0.6, C.stoneDk, [0, -0.1, 0]),
    box(w, 0.14, d, W.floor, [0, 0.22, 0], undefined, false),
    // Back wall (half height) with a pin board, posts and a mono-pitched look from the gable roof.
    box(w, 1.5, 0.22, W.logA, [0, 1.0, -d / 2]),
    box(w - 0.5, 1.7, 0.1, W.logEnd, [0, 2.35, -d / 2 + 0.05], undefined, false),
  ];
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) out.push(box(0.3, 3.3, 0.3, W.post, [x, 1.85, z]));
  out.push(...roofParts(w + 1.2, d + 1.4, 1.35, 3.5, C.roof));
  // Pin board: notes and ember pins for the caves, one gold pin for the base.
  for (let i = 0; i < 6; i++) out.push(box(0.5, 0.36, 0.06, C.snow, [-2.1 + i * 0.82, 2.6 + (i % 2) * 0.35, -d / 2 + 0.14], undefined, false), { geo: G.ball(0.06, 5, 4), color: i === 2 ? C.gold : C.ember, pos: [-2.1 + i * 0.82, 2.72 + (i % 2) * 0.35, -d / 2 + 0.2], outline: false });
  // The table: a big map under a lantern.
  const t = TABLE_SPOT.table;
  out.push(box(3.4, 0.16, 2.1, W.logEnd, [t.x, 1.3, t.z]));
  for (const sx of [-1.5, 1.5]) for (const sz of [-0.85, 0.85]) out.push(box(0.2, 1.1, 0.2, W.post, [t.x + sx, 0.7, t.z + sz], undefined, false));
  out.push(box(3.2, 0.04, 1.9, C.snow, [t.x, 1.4, t.z], undefined, false));
  // Ground, drawn as ice-blue lumps, a road in ink, the caves as ember cones, the base as a gold square.
  for (const [x, z, s] of [[-1.0, -0.4, 0.5], [0.9, 0.3, 0.4], [-0.2, 0.55, 0.32], [1.2, -0.5, 0.28]] as const) out.push({ geo: G.ico(s, 0), color: C.mist, pos: [t.x + x, 1.43, t.z + z], scale: [1.3, 0.12, 1], flat: true, outline: false });
  const road: [number, number][] = [[0, 0.82], [0.1, 0.35], [-0.2, -0.05], [0.15, -0.45], [0.0, -0.8]];
  for (let i = 0; i < road.length - 1; i++) {
    const [x0, z0] = road[i];
    const [x1, z1] = road[i + 1];
    out.push(box(0.07, 0.03, Math.hypot(x1 - x0, z1 - z0) + 0.05, C.ink, [t.x + (x0 + x1) / 2, 1.45, t.z + (z0 + z1) / 2], [0, Math.atan2(x1 - x0, z1 - z0), 0], false));
  }
  for (const [x, z] of [[-0.9, -0.6], [0.7, -0.7], [1.2, 0.2]] as const) out.push({ geo: G.cone(0.09, 0.3, 5), color: C.ember, pos: [t.x + x, 1.6, t.z + z], outline: false });
  out.push(box(0.2, 0.08, 0.2, C.gold, [t.x + 0.0, 1.46, t.z + 0.82], undefined, false));
  // Jarvis' marker: a gold ball on a stick, and a little flag.
  out.push(box(0.04, 0.5, 0.04, W.post, [t.x + 0.6, 1.65, t.z + 0.3], undefined, false), { geo: G.ball(0.1, 6, 5), color: C.gold, pos: [t.x + 0.6, 1.95, t.z + 0.3], outline: false });
  // Lantern hanging over the map, a spyglass on a tripod, two crates, a squad banner.
  out.push(...lantern(t.x, 2.6, t.z));
  out.push({ geo: G.cyl(0.07, 0.09, 0.95, 6), color: C.iron, pos: [-w / 2 - 0.55, 1.15, 0.9], rot: [0, 0, -0.9] }, box(0.06, 1.2, 0.06, W.post, [-w / 2 - 0.5, 0.6, 0.9], undefined, false));
  out.push(box(0.9, 0.7, 0.9, W.logA, [w / 2 + 0.8, 0.45, 1.2]), box(0.75, 0.6, 0.75, W.logB, [w / 2 + 0.9, 1.1, 1.1]));
  out.push(...banner(w / 2 + 0.4, d / 2 - 1.0, 4.4, C.parka));
  return out;
}

// ---------------------------------------------------------------- the parade ground

export const PARADE_MARK = (w: number, d: number): StaticPart[] => {
  const out: StaticPart[] = [
    box(w, 0.1, d, 0x8a96c4, [0, 0.05, 0], undefined, false),
    box(w - 0.8, 0.12, d - 0.8, 0x9aa7d0, [0, 0.06, 0], undefined, false),
    // White edge lines and a centre line.
    box(w, 0.14, 0.22, C.snow, [0, 0.07, d / 2 - 0.1], undefined, false),
    box(w, 0.14, 0.22, C.snow, [0, 0.07, -d / 2 + 0.1], undefined, false),
    box(0.22, 0.14, d, C.snow, [-w / 2 + 0.1, 0.07, 0], undefined, false),
    box(0.22, 0.14, d, C.snow, [w / 2 - 0.1, 0.07, 0], undefined, false),
    box(0.16, 0.14, d - 1.2, C.gold, [0, 0.08, 0], undefined, false),
  ];
  // Corner flag poles.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(...banner(sx * (w / 2 + 0.5), sz * (d / 2 + 0.3) - 0.4, 5.6, sz < 0 ? C.parka : C.parkaDk));
  // The reviewing dais at the back: steps, a rail and a drum.
  out.push(box(4.6, 0.7, 2.0, W.floor, [0, 0.35, -d / 2 - 1.4]), box(3.6, 0.18, 0.8, W.logEnd, [0, 0.1, -d / 2 - 0.2], undefined, false));
  out.push({ geo: G.cyl(0.4, 0.4, 0.5, 10), color: C.parka, pos: [1.4, 0.95, -d / 2 - 1.4] }, { geo: G.torus(0.4, 0.04, 4, 10), color: C.gold, pos: [1.4, 1.19, -d / 2 - 1.4], rot: [Math.PI / 2, 0, 0], outline: false });
  return out;
};

// ---------------------------------------------------------------- the base gate

export const GATE_X = 5.8;
/** Gate by gold. Under 300: one pier, one stump, a rope; 300 and up: the arch; 1000 and up: banners and gold. */
export function gateArch(gold: number): StaticPart[] {
  const out: StaticPart[] = [];
  const pier = (x: number, tall: number) => {
    out.push(box(2.6, 0.7, 2.6, C.stoneDk, [x, 0.3, 0]), box(2.0, tall, 2.0, C.stone, [x, 0.6 + tall / 2, 0]), box(2.4, 0.4, 2.4, C.stoneLt, [x, 0.6 + tall + 0.2, 0]), cap(2.5, 0.2, 2.5, [x, 0.6 + tall + 0.5, 0]));
  };
  pier(-GATE_X, 5.4);
  if (gold >= 300) {
    pier(GATE_X, 5.4);
    out.push(box(GATE_X * 2 + 2.4, 1.0, 1.7, C.stone, [0, 6.6, 0]), box(GATE_X * 2 + 2.8, 0.36, 2.1, C.stoneLt, [0, 7.3, 0]), cap(GATE_X * 2 + 2.8, 0.22, 2.0, [0, 7.6, 0]));
    out.push({ geo: G.cyl(0.8, 0.8, 0.16, 16), color: C.gold, pos: [0, 6.6, 0.95], rot: [Math.PI / 2, 0, 0] }, { geo: G.cyl(0.56, 0.56, 0.18, 16), color: C.parka, pos: [0, 6.6, 1.0], rot: [Math.PI / 2, 0, 0], outline: false });
    out.push(...lantern(-GATE_X + 1.25, 4.4, 1.35), ...lantern(GATE_X - 1.25, 4.4, 1.35));
  } else {
    out.push(box(2.6, 0.7, 2.6, C.stoneDk, [GATE_X, 0.3, 0]), box(2.0, 1.5, 2.0, C.stone, [GATE_X, 1.4, 0], [0, 0.2, 0.05]), cap(2.0, 0.2, 2.0, [GATE_X, 2.25, 0]));
    out.push(stone(0.7, C.stoneLt, [GATE_X + 1.8, 0.5, 1.2], [1, 0.7, 1]), stone(0.5, C.stone, [GATE_X - 1.6, 0.4, 1.6], [1, 0.7, 1]));
    out.push(box(2.1, 0.22, 0.4, W.floor, [-GATE_X + 4.4, 3.8, 0], [0, 0, 0.18]), box(0.1, 2.4, 0.1, W.post, [-GATE_X + 1.2, 4.6, 1.0], [0, 0, 0.1], false));
    out.push(...lantern(-GATE_X + 1.25, 4.4, 1.35));
  }
  if (gold >= 1000) {
    for (const s of [-1, 1]) out.push(...banner(s * (GATE_X + 2.3), 1.3, 6.2, C.parka));
    out.push(box(GATE_X * 2 + 2.9, 0.1, 0.16, C.gold, [0, 7.0, 1.08], undefined, false));
  }
  // Low wall to either side, with snow on it.
  const wall = (x0: number, x1: number) => {
    const w = x1 - x0;
    out.push(box(w, 1.7, 0.7, C.stoneDk, [(x0 + x1) / 2, 0.85, 0]), cap(w, 0.2, 0.8, [(x0 + x1) / 2, 1.8, 0]));
    for (let x = x0 + 0.6; x < x1 - 0.3; x += 1.7) out.push(box(0.32, 0.5, 0.8, C.stone, [x, 1.95, 0], undefined, false));
  };
  wall(GATE_X + 1.3, GATE_X + 7.0);
  wall(-GATE_X - 7.0, -GATE_X - 1.3);
  return out;
}

/** Parking lines for the convoy's bays, one pair per truck. */
export function bayLines(n: number, bayAt: (i: number) => { x: number; z: number }): StaticPart[] {
  const out: StaticPart[] = [];
  for (let i = 0; i < n; i++) {
    const b = bayAt(i);
    for (const s of [-1, 1]) out.push(box(0.14, 0.05, 7.4, C.gold, [b.x + s * 2.05, 0.05, b.z], undefined, false));
    out.push(box(4.2, 0.05, 0.14, C.mist, [b.x, 0.05, b.z + 3.7], undefined, false));
  }
  return out;
}

/** A lamp post by the road (the village one, standing a little taller). */
export { at as shifted, prism };

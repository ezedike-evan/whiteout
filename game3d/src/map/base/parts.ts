// Shapes for the rebuilt village. Same toolbox as the map's own scenery (SceneryParts.ts): boxes, cones, ico stones,
// snow caps that are never outlined. Every shape stands on y = 0 at its own middle and its front looks +z.

import * as THREE from "three";
import { G, mergeParts, outlineMat, toonMat, type StaticPart, type V3 } from "../../render/toon";

export const C = {
  stone: 0x6c78a8, stoneDk: 0x525d8a, stoneLt: 0x8a96c4,
  slate: 0x3a4270, roof: 0x3d4880, roofLt: 0x4f5c96,
  plank: 0x8b6b5c, plankDk: 0x6b5148, plankLt: 0xa88270, wood: 0x5a4a63, woodDk: 0x4a3d52,
  iron: 0x39467a, hole: 0x0d1124, snow: 0xf4f8ff, mist: 0xbfd3f3,
  gold: 0xffd166, goldDk: 0xd9a63f, ember: 0xff9a4a, emberCore: 0xfff2d0, flame: 0xff7a3d,
  parka: 0x3f66b5, parkaDk: 0x2f4e92, ink: 0x232a4a, straw: 0xe0c58a, strawDk: 0xb89a5a,
};

export const box = (w: number, h: number, d: number, color: number, pos: V3, rot?: V3, outline = true): StaticPart => ({ geo: G.box(w, h, d), color, pos, rot, outline });
/** A lump of snow: never outlined, so it sits on things instead of looking like a thing. */
export const cap = (w: number, h: number, d: number, pos: V3, rot?: V3): StaticPart => ({ geo: G.box(w, h, d), color: C.snow, pos, rot, flat: true, outline: false });
export const glow = (w: number, h: number, d: number, pos: V3, color = C.emberCore): StaticPart => ({ geo: G.box(w, h, d), color, pos, outline: false });

/** A gable roof: ridge along x, `span` across (z), rising `h`. Base on y = 0. */
export function prism(len: number, span: number, h: number): THREE.BufferGeometry {
  const a = len / 2;
  const s = span / 2;
  const v = [
    [-a, 0, -s], [a, 0, -s], [a, 0, s], [-a, 0, s], // 0..3 base
    [-a, h, 0], [a, h, 0], // 4, 5 ridge
  ];
  const tri = [
    [0, 4, 5], [0, 5, 1], // back slope
    [3, 2, 5], [3, 5, 4], // front slope
    [0, 3, 4], // left end
    [1, 5, 2], // right end
    [0, 1, 2], [0, 2, 3], // underside
  ];
  const pos: number[] = [];
  for (const t of tri) for (const i of t) pos.push(...v[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export const roofParts = (len: number, span: number, h: number, y: number, color = C.roof, z = 0): StaticPart[] => [
  { geo: prism(len, span, h), color, pos: [0, y, z], flat: true },
  // Snow lies on both slopes, leaving a rim of slate at the eaves.
  { geo: prism(len * 0.99, span * 0.92, h), color: C.snow, pos: [0, y + 0.2, z], flat: true, outline: false },
];

export function lantern(x: number, y: number, z: number): StaticPart[] {
  return [
    box(0.08, 0.5, 0.08, C.woodDk, [x, y + 0.25, z], undefined, false),
    { geo: G.box(0.26, 0.32, 0.26), color: C.emberCore, pos: [x, y, z], outline: true },
    box(0.34, 0.07, 0.34, C.woodDk, [x, y + 0.2, z], undefined, false),
  ];
}

/** A pole with a pennant. Sizes in meters. */
export function banner(x: number, z: number, h: number, color: number, trim = C.gold): StaticPart[] {
  return [
    box(0.14, h, 0.14, C.woodDk, [x, h / 2, z]),
    box(0.07, 0.07, 0.8, C.woodDk, [x, h - 0.12, z + 0.4], undefined, false),
    box(0.05, 1.5, 0.8, color, [x, h - 0.95, z + 0.42]),
    box(0.06, 0.18, 0.8, trim, [x, h - 0.3, z + 0.42], undefined, false),
    { geo: G.cone(0.18, 0.32, 5), color: trim, pos: [x, h + 0.14, z] },
  ];
}

// ---------------------------------------------------------------- the bunk house

export const BUNK = { len: 8.4, depth: 5.4, beds: 4 };

/** An open-fronted long house: the beds can be seen from the road. */
export function bunkHouse(): StaticPart[] {
  const L = BUNK.len;
  const D = BUNK.depth;
  const out: StaticPart[] = [
    box(L + 0.7, 1.6, D + 0.7, C.stoneDk, [0, -0.35, 0]),
    box(L + 0.3, 0.12, D + 0.3, C.stone, [0, 0.46, 0]),
    box(L, 0.1, D, C.plank, [0, 0.52, 0], undefined, false),
    // Back wall and both ends.
    box(L, 2.8, 0.3, C.plank, [0, 1.95, -D / 2]),
    box(0.3, 2.8, D, C.plank, [-L / 2, 1.95, 0]),
    box(0.3, 2.8, D, C.plank, [L / 2, 1.95, 0]),
    // The open front: posts and a beam.
    box(L + 0.5, 0.34, 0.34, C.plankDk, [0, 3.2, D / 2]),
  ];
  for (let i = 0; i <= BUNK.beds; i++) out.push(box(0.3, 2.8, 0.3, C.plankDk, [-L / 2 + (L * i) / BUNK.beds, 1.95, D / 2]));
  // A lit window and a shelf on the back wall.
  out.push(glow(0.9, 0.8, 0.06, [0, 2.2, -D / 2 + 0.17]), box(1.2, 0.12, 0.16, C.wood, [0, 1.7, -D / 2 + 0.22], undefined, false));
  out.push(...roofParts(L + 0.9, D + 1.0, 1.9, 3.3, C.roof));
  // Chimney through the roof.
  out.push(box(0.8, 2.4, 0.8, C.stone, [L / 2 - 1.2, 4.4, -D / 2 + 0.7]), cap(0.9, 0.16, 0.9, [L / 2 - 1.2, 5.65, -D / 2 + 0.7]));
  out.push(...lantern(-L / 2 + 0.1, 2.5, D / 2 + 0.35), ...lantern(L / 2 - 0.1, 2.5, D / 2 + 0.35));
  return out;
}

/** One bunk bed unit (two tiers). x = across the bed, z = head to foot. */
export function bunkParts(): StaticPart[] {
  const out: StaticPart[] = [];
  for (const sx of [-0.5, 0.5]) for (const sz of [-1.0, 1.0]) out.push(box(0.1, 2.0, 0.1, C.plankDk, [sx, 1.0, sz], undefined, false));
  for (const y of [0.55, 1.45]) out.push(box(1.1, 0.1, 2.1, C.plankLt, [0, y, 0]), box(1.0, 0.08, 2.0, C.mist, [0, y + 0.09, 0], undefined, false));
  return out;
}
/** What a made bed adds: a gold blanket and a pillow. One per tier. */
export function blanketParts(): StaticPart[] {
  return [box(0.98, 0.1, 1.2, C.gold, [0, 0.07, 0.35], undefined, false), box(0.7, 0.12, 0.4, C.snow, [0, 0.1, -0.7], undefined, false)];
}

// ---------------------------------------------------------------- the old hall: the archery yard's house

export function hallParts(level: number): StaticPart[] {
  const L = 10.8;
  const D = 6;
  const out: StaticPart[] = [
    box(L + 0.8, 1.7, D + 0.8, C.stoneDk, [0, -0.2, 0]),
    box(L, 1.1, D, C.stone, [0, 0.95, 0]),
    box(L + 0.1, 2.0, D + 0.1, C.plank, [0, 2.5, 0]),
    // Timber frame lines.
  ];
  for (let i = 0; i <= 6; i++) out.push(box(0.2, 2.05, 0.1, C.plankDk, [-L / 2 + (L * i) / 6, 2.5, D / 2 + 0.08], undefined, false));
  out.push(box(L + 0.3, 0.2, 0.12, C.plankDk, [0, 3.45, D / 2 + 0.08], undefined, false));
  // Double doors, lit windows.
  out.push(box(2.0, 2.4, 0.2, C.hole, [0, 1.65, D / 2 + 0.05], undefined, false), box(2.4, 0.3, 0.4, C.stoneLt, [0, 2.95, D / 2 + 0.1]));
  for (const x of [-3.9, -2.4, 2.4, 3.9]) out.push(glow(0.8, 0.9, 0.08, [x, 2.4, D / 2 + 0.1]), box(1.0, 0.12, 0.2, C.plankDk, [x, 1.9, D / 2 + 0.12], undefined, false));
  // The roof. At level 1 half of it is still bare rafters under a tarp.
  const half = level < 2;
  if (!half) out.push(...roofParts(L + 1.2, D + 2.0, 2.6, 3.5, level >= 3 ? C.roof : C.slate));
  else {
    out.push({ geo: prism(L / 2 + 0.6, D + 2.0, 2.6), color: C.slate, pos: [L / 4 + 0.3, 3.5, 0], flat: true });
    out.push({ geo: prism(L / 2 + 0.5, D + 1.8, 2.5), color: C.snow, pos: [L / 4 + 0.3, 3.62, 0], flat: true, outline: false });
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) out.push(box(0.14, 0.14, 3.6, C.plankDk, [-L / 2 + 0.2 + i * 1.0, 4.35, s * 1.5], [s * 0.65, 0, 0], false));
    out.push(box(L / 2, 0.14, 0.14, C.plankDk, [-L / 4, 5.1, 0], undefined, false));
    out.push({ geo: G.box(L / 2 - 0.4, 0.05, 3.7), color: C.parkaDk, pos: [-L / 4 - 0.1, 4.8, -1.55], rot: [0.62, 0, 0] });
  }
  for (const x of [-L / 2 + 1.2, L / 2 - 1.2]) out.push(box(0.9, 2.2, 0.9, C.stone, [x, 4.5, -D / 2 + 0.8]), cap(1.0, 0.16, 1.0, [x, 5.7, -D / 2 + 0.8]));
  if (level >= 2) {
    // Bows and quivers racked on the front wall.
    for (let i = 0; i < 3; i++) out.push({ geo: G.torus(0.42, 0.035, 5, 12, Math.PI), color: 0x9a6a3a, pos: [-L / 2 + 1.0 + i * 0.5, 2.5, D / 2 + 0.2], rot: [0, 0, Math.PI / 2] });
    out.push(box(1.6, 0.1, 0.12, C.woodDk, [-L / 2 + 1.5, 3.0, D / 2 + 0.2], undefined, false));
  }
  if (level >= 3) {
    out.push(...banner(-3.2, D / 2 + 1.2, 5.0, C.parka), ...banner(3.2, D / 2 + 1.2, 5.0, C.parka));
  }
  if (level >= 4) {
    // A watch cupola on the ridge with a warm lamp.
    out.push(box(1.7, 1.3, 1.7, C.plank, [0, 6.35, 0]), glow(0.9, 0.7, 0.06, [0, 6.4, 0.88]), glow(0.06, 0.7, 0.9, [0.88, 6.4, 0]), glow(0.06, 0.7, 0.9, [-0.88, 6.4, 0]));
    out.push(...roofParts(2.4, 2.4, 1.1, 7.0, C.roofLt));
  }
  if (level >= 5) {
    out.push({ geo: G.box(L + 1.35, 0.14, 0.24), color: C.gold, pos: [0, 3.55, D / 2 + 1.1], outline: false });
    out.push({ geo: G.cone(0.2, 0.6, 6), color: C.gold, pos: [0, level >= 4 ? 8.4 : 6.7, 0] });
    out.push({ geo: G.cyl(0.62, 0.62, 0.12, 14), color: C.gold, pos: [0, 3.9, D / 2 + 0.3], rot: [Math.PI / 2, 0, 0] });
    out.push({ geo: G.cyl(0.42, 0.42, 0.14, 14), color: C.parka, pos: [0, 3.9, D / 2 + 0.34], rot: [Math.PI / 2, 0, 0], outline: false });
  }
  out.push(...lantern(-1.5, 2.5, D / 2 + 0.5), ...lantern(1.5, 2.5, D / 2 + 0.5));
  return out;
}

// ---------------------------------------------------------------- the range

export const RANGE = { gap: 5, first: 13 };
export function targetParts(gold: boolean): StaticPart[] {
  const out: StaticPart[] = [
    box(0.14, 1.9, 0.14, C.woodDk, [-0.6, 0.95, -0.35], [0.12, 0, 0], false), box(0.14, 1.9, 0.14, C.woodDk, [0.6, 0.95, -0.35], [0.12, 0, 0], false),
    box(0.14, 1.6, 0.14, C.woodDk, [0, 0.8, -0.95], [-0.55, 0, 0], false),
  ];
  const disc = (r: number, y: number, color: number, o = true): StaticPart => ({ geo: G.cyl(r, r, 0.16, 16), color, pos: [0, 1.7, y], rot: [Math.PI / 2, 0, 0], outline: o });
  out.push(disc(1.0, 0, C.straw), disc(0.78, 0.1, C.snow, false), disc(0.56, 0.12, C.parka, false), disc(0.34, 0.14, C.snow, false), disc(0.17, 0.16, gold ? C.gold : C.ember, false));
  return out;
}

export function rangePost(): StaticPart[] {
  return [box(0.12, 1.1, 0.12, C.woodDk, [0, 0.55, 0], undefined, false), box(0.5, 0.3, 0.06, C.snow, [0.22, 0.95, 0], undefined, false), box(0.5, 0.08, 0.07, C.gold, [0.22, 1.05, 0], undefined, false)];
}

export function firingLine(): StaticPart[] {
  return [
    box(9.2, 0.12, 1.6, C.plank, [0, 0.06, 0], undefined, false),
    box(9.2, 0.1, 0.18, C.snow, [0, 0.14, 0.7], undefined, false),
    box(0.16, 1.0, 0.16, C.woodDk, [-4.5, 0.5, -0.7]), box(0.16, 1.0, 0.16, C.woodDk, [4.5, 0.5, -0.7]),
    box(9.2, 0.1, 0.1, C.wood, [0, 0.9, -0.7], undefined, false),
  ];
}

// ---------------------------------------------------------------- the vault: bell tower cellar

export function vaultDoor(open: number): StaticPart[] {
  // A round iron door set in the foot of the tower, hinged at the left, swung out by `open` radians.
  const out: StaticPart[] = [
    box(3.2, 0.3, 2.4, C.stoneLt, [0, 0.15, 2.9]),
    box(0.5, 2.8, 0.5, C.stoneLt, [-1.0, 1.4, 1.95]), box(0.5, 2.8, 0.5, C.stoneLt, [1.0, 1.4, 1.95]), box(2.5, 0.5, 0.5, C.stoneLt, [0, 2.95, 1.95]),
    glow(1.5, 2.4, 0.06, [0, 1.4, 1.92], open > 0.05 ? C.gold : C.hole),
  ];
  const a = open;
  const hx = -0.78;
  const cx = hx + Math.cos(a) * 0.78;
  const cz = 2.05 + Math.sin(a) * 0.78;
  out.push({ geo: G.cyl(0.95, 0.95, 0.22, 18), color: C.iron, pos: [cx, 1.45, cz], rot: [Math.PI / 2, 0, -a] });
  out.push({ geo: G.cyl(0.3, 0.3, 0.3, 10), color: C.gold, pos: [cx + Math.sin(a) * 0.14, 1.45, cz + Math.cos(a) * 0.14], rot: [Math.PI / 2, 0, -a], outline: false });
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    out.push({ geo: G.ball(0.07, 5, 4), color: C.goldDk, pos: [cx + Math.cos(a) * Math.cos(t) * 0.72 + Math.sin(a) * 0.12, 1.45 + Math.sin(t) * 0.72, cz + Math.sin(a) * Math.cos(t) * 0.72 + Math.cos(a) * 0.12], outline: false });
  }
  return out;
}

/** What the rebuilt tower adds over the bare real one, by how much loot has gone in. */
export function vaultRebuild(loot: number): StaticPart[] {
  const out: StaticPart[] = [];
  // Real tower stands 7.9 m to the belfry floor; the belfry's piers reach 10.
  if (loot >= 250) {
    // A new slate cap over the belfry replaces the broken spire.
    out.push({ geo: G.cone(3.2, 3.6, 4), color: C.roof, pos: [0, 12.2, 0], rot: [0, Math.PI / 4, 0], flat: true });
    out.push({ geo: G.cone(2.9, 3.2, 4), color: C.snow, pos: [0, 12.35, 0], rot: [0, Math.PI / 4, 0], flat: true, outline: false });
    for (const [x, z] of [[-1.45, -1.45], [1.45, -1.45], [-1.45, 1.45], [1.45, 1.45]]) out.push(box(0.75, 1.0, 0.75, C.stone, [x, 8.2, z], undefined, false));
  }
  if (loot >= 1000) out.push(box(3.95, 0.3, 3.95, C.gold, [0, 7.75, 0], undefined, false));
  if (loot >= 1000) out.push({ geo: G.cone(0.2, 0.7, 6), color: C.gold, pos: [0, 14.3, 0] }, { geo: G.cyl(0.05, 0.05, 1.4, 5), color: C.goldDk, pos: [0, 13.6, 0], outline: false });
  if (loot >= 2000) {
    for (const s of [-1, 1]) out.push(...banner(s * 2.9, 3.6, 5.4, C.parkaDk));
    out.push(box(4.5, 0.18, 4.5, C.gold, [0, 1.0, 0], undefined, false));
  }
  if (loot >= 500) for (const s of [-1, 1]) out.push(...lantern(s * 1.5, 2.9, 2.1));
  return out;
}

/** The heap: gold bars, coin stacks and sacks, piled either side of the door. Count grows with the loot. */
export function lootPile(loot: number): StaticPart[] {
  const out: StaticPart[] = [];
  if (loot <= 0) return out;
  const n = Math.min(110, Math.round(Math.sqrt(loot) * 1.9));
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const heaps: [number, number, number][] = [[0.3, 1.9, 1], [0.1, -2.1, 0.7]];
  for (let i = 0; i < n; i++) {
    const [hx, hz, size] = heaps[i % 3 === 2 ? 1 : 0];
    const layer = Math.floor(Math.sqrt(i / 6));
    const reach = Math.max(0.2, (1.7 - layer * 0.42) * size);
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * reach;
    const x = hx + Math.cos(a) * r * 0.9;
    const z = hz + Math.sin(a) * r;
    const y = 0.3 + layer * 0.27 * size + rnd() * 0.05;
    const k = rnd();
    if (k < 0.55) out.push({ geo: G.box(0.62, 0.26, 0.34), color: layer % 2 ? C.gold : 0xffe08a, pos: [x, y, z], rot: [0, rnd() * 3, 0] });
    else if (k < 0.8) out.push({ geo: G.cyl(0.26, 0.26, 0.22 + rnd() * 0.3, 8), color: C.gold, pos: [x, y, z] });
    else out.push({ geo: G.ico(0.34, 0), color: C.goldDk, pos: [x, y + 0.1, z], scale: [1, 0.9, 1], flat: true });
  }
  return out;
}

// ---------------------------------------------------------------- the gate house

export function gateHouse(commander: boolean): StaticPart[] {
  const out: StaticPart[] = [];
  // The beam across the road, and the perch on it.
  const span = 17.6;
  if (commander) {
    out.push(box(span, 1.1, 2.0, C.stone, [0, 6.0, 0]), box(span, 0.4, 2.3, C.stoneLt, [0, 6.75, 0]), cap(span, 0.24, 2.0, [0, 7.05, 0]));
    out.push({ geo: G.cyl(0.9, 0.9, 0.18, 16), color: C.gold, pos: [0, 6.0, 1.1], rot: [Math.PI / 2, 0, 0] }, { geo: G.cyl(0.62, 0.62, 0.2, 16), color: C.parka, pos: [0, 6.0, 1.14], rot: [Math.PI / 2, 0, 0], outline: false });
    // The perch: a plank deck with rails and a roof, over the road.
    out.push(box(6.4, 0.3, 3.4, C.plank, [0, 7.35, 0]), box(6.4, 0.14, 0.14, C.plankDk, [0, 8.4, 1.6], undefined, false));
    for (const x of [-3.0, 3.0]) for (const z of [-1.5, 1.5]) out.push(box(0.2, 3.2, 0.2, C.plankDk, [x, 8.9, z]));
    out.push(...roofParts(7.6, 4.6, 1.6, 10.4, C.roofLt));
    for (const x of [-2.0, -1.0, 1.0, 2.0]) out.push(box(0.12, 0.9, 0.12, C.plankDk, [x, 7.95, 1.62], undefined, false));
    out.push(box(6.4, 0.12, 0.12, C.plankDk, [0, 8.4, 1.62], undefined, false));
    out.push(...banner(-3.0, 1.7, 5.0, C.parka).map((p) => ({ ...p, pos: [(p.pos?.[0] ?? 0), (p.pos?.[1] ?? 0) + 7.4, p.pos?.[2] ?? 0] as V3 })));
    out.push(...banner(3.0, 1.7, 5.0, C.parka).map((p) => ({ ...p, pos: [(p.pos?.[0] ?? 0), (p.pos?.[1] ?? 0) + 7.4, p.pos?.[2] ?? 0] as V3 })));
    // The seat: high back, gold cushion.
    out.push(box(1.7, 0.4, 1.3, C.plankDk, [0, 7.7, -0.95]), box(1.5, 0.2, 1.1, C.gold, [0, 7.98, -0.9], undefined, false), box(1.7, 1.9, 0.25, C.plank, [0, 8.8, -1.5]), { geo: G.cone(0.25, 0.5, 5), color: C.gold, pos: [0, 9.95, -1.5] });
    for (const x of [-2.4, 2.4]) out.push({ geo: G.cyl(0.32, 0.22, 0.3, 8), color: C.iron, pos: [x, 7.65, 0.6] });
  } else {
    // The arch never closed: two stumps, a plank walk over the gap, a tarp, an empty stool.
    out.push(box(3.0, 0.9, 1.6, C.stone, [-5.6, 5.8, 0], [0, 0, -0.1]), box(3.2, 0.8, 1.6, C.stoneLt, [5.8, 5.6, 0], [0, 0, 0.12]));
    out.push(cap(3.0, 0.18, 1.5, [-5.5, 6.35, 0]), cap(3.0, 0.18, 1.5, [5.9, 6.05, 0]));
    out.push(box(4.2, 0.22, 1.5, C.plank, [-6.5, 6.3, 0.9], [0, 0, -0.04]));
    out.push({ geo: G.box(3.4, 0.05, 2.6), color: C.parkaDk, pos: [-6.5, 6.95, 1.0], rot: [0.0, 0, 0.18] });
    out.push(box(0.14, 1.6, 0.14, C.woodDk, [-8.1, 7.0, 0.2]), box(0.14, 1.4, 0.14, C.woodDk, [-4.9, 6.9, 0.2]));
    out.push(box(0.8, 0.5, 0.8, C.plankDk, [-6.5, 6.65, 1.0]));
  }
  return out;
}

// ---------------------------------------------------------------- the record hall

export function recordHall(slots: number): StaticPart[] {
  const W = 9.4;
  const out: StaticPart[] = [
    box(W + 0.6, 1.2, 2.6, C.stoneDk, [0, -0.1, 0]),
    box(W, 0.12, 2.2, C.plank, [0, 0.55, 0], undefined, false),
    box(W, 3.6, 0.3, C.plankDk, [0, 2.4, -0.9]),
    box(W - 0.4, 3.2, 0.1, C.plank, [0, 2.4, -0.72], undefined, false),
  ];
  for (const x of [-W / 2 + 0.2, W / 2 - 0.2, -W / 6, W / 6]) out.push(box(0.3, 4.2, 0.3, C.plankDk, [x, 2.65, 0.9]));
  out.push(box(W + 0.4, 0.3, 0.3, C.plankDk, [0, 4.6, 0.9]));
  out.push(...roofParts(W + 1.4, 3.9, 1.5, 4.7, C.roof));
  // The board: five hooks in a row, each with a plaque once there is a fight to hang.
  out.push(box(W - 1.0, 0.16, 0.2, C.woodDk, [0, 3.7, -0.6], undefined, false));
  for (let i = 0; i < slots; i++) out.push(box(0.12, 0.2, 0.12, C.iron, [-3.4 + i * 1.7, 3.5, -0.55], undefined, false));
  out.push(...lantern(-W / 2 + 0.3, 3.4, 1.2), ...lantern(W / 2 - 0.3, 3.4, 1.2));
  return out;
}

export function plaque(result: "won" | "lost" | "retreat"): StaticPart[] {
  const stripe = result === "won" ? C.gold : result === "lost" ? C.flame : C.mist;
  return [box(1.3, 1.7, 0.1, C.plankLt, [0, -0.9, 0]), box(1.1, 0.22, 0.12, stripe, [0, -0.35, 0.02], undefined, false), box(0.8, 0.1, 0.12, C.ink, [0, -0.8, 0.03], undefined, false), box(0.7, 0.1, 0.12, C.ink, [0, -1.05, 0.03], undefined, false), box(0.5, 0.1, 0.12, C.ink, [0, -1.3, 0.03], undefined, false)];
}

// ---------------------------------------------------------------- the street

export function lampPost(): StaticPart[] {
  return [
    box(0.16, 3.0, 0.16, C.woodDk, [0, 1.5, 0]), box(0.9, 0.1, 0.1, C.woodDk, [0.3, 2.95, 0], undefined, false),
    { geo: G.box(0.34, 0.42, 0.34), color: C.emberCore, pos: [0.7, 2.7, 0] }, box(0.46, 0.08, 0.46, C.woodDk, [0.7, 2.96, 0], undefined, false),
  ];
}

export function logSeat(): StaticPart[] {
  return [{ geo: G.cyl(0.3, 0.3, 1.9, 7), color: C.plank, pos: [0, 0.3, 0], rot: [0, 0, Math.PI / 2] }, cap(1.7, 0.1, 0.3, [0, 0.62, 0])];
}

export function mergedGroup(parts: StaticPart[], outline = 0.05): THREE.Group {
  const g = new THREE.Group();
  if (!parts.length) return g;
  const m = mergeParts(parts);
  g.add(new THREE.Mesh(m.fill, sharedFill()));
  if (m.hull) {
    const h = new THREE.Mesh(m.hull, hullMat(outline));
    h.renderOrder = 1;
    g.add(h);
  }
  return g;
}
let fillMat: THREE.MeshToonMaterial | null = null;
const hulls = new Map<number, THREE.MeshBasicMaterial>();
export const sharedFill = () => (fillMat ??= toonMat({ vertexColors: true, surface: "built" }));
export const hullMat = (w: number) => {
  let m = hulls.get(w);
  if (!m) hulls.set(w, (m = outlineMat(w)));
  return m;
};
export function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
  g.clear();
}

/**
 * A soldier for the ranks on the parade ground: the game's parka soldier (see render/BowmenRender.ts) with the small parts left off,
 * about a tenth of the triangles. Two hundred of them stand in rows, so each one has to be cheap. Faces +X, feet at the origin.
 */
export function rankSoldier(): StaticPart[] {
  const PARKA = 0x3f66b5;
  const PARKA_DK = 0x2f4e92;
  const SCARF = 0xff9a4a;
  const DARK = 0x232a4a;
  return [
    { geo: G.box(0.14, 0.34, 0.3), pos: [0, 0.17, 0], color: DARK },
    { geo: G.cyl(0.18, 0.22, 0.52, 7), pos: [0, 0.6, 0], scale: [1, 1, 1.1], color: PARKA },
    { geo: G.cyl(0.21, 0.21, 0.07, 7), pos: [0, 0.84, 0], color: SCARF, outline: false },
    { geo: G.ball(0.19, 7, 5), pos: [0, 1.04, 0], color: PARKA_DK },
  ];
}

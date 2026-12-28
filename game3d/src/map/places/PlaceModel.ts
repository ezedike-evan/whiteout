// The three named places as they stand on the map: the thing itself (a frozen fall, a mine cut, an old stand of pines),
// the works that gather from it, and, once someone holds it, a palisade with watchtowers. The front looks +z. Figures
// are for show: their number never follows the garrison, so nobody counts troops by looking.

import * as THREE from "three";
import { G, staticMesh, toonMat, type StaticPart, type V3 } from "../../render/toon";
import { banner, box, C, cap, glow, lantern, prism } from "../base/parts";
import { type Kind } from "../../world/catalogue";
import { LOOKS, type Hands } from "./PlaceLooks";
import { CINE } from "../../render/look";
import { COLOR } from "../../config";
import { waterMesh, type Fall, type Pool } from "./water";

/** The cine look builds a place bigger, on its own mound of snow, so it reads from the road and nothing flat sinks in. */
export const PLACE_SCALE = CINE ? 1.5 : 1;
const MOUND = { top: 10.6, foot: 22, deep: 3 };

/** Which look each kind of place takes. The first three are drawn here; the rest in PlaceLooks. */
const LOOK: Record<Kind, string> = {
  water: "waterfall", ice: "waterfall", metal: "mine", gem: "mine", coal: "mine", forest: "forest",
  sea: "sea", oil: "oil", desert: "desert", farm: "farm", energy: "energy", port: "port", clean: "clean", plant: "plant",
};
/** The ore in the cart at a mine: gold, crystals, coal. */
const ORE: Partial<Record<Kind, number>> = { metal: 0xffd166, gem: 0xb866f0, coal: 0x232a4a };

const WATER = 0x5aa9e6, ICE = 0xbfe6ff, PINE = 0x2f5d62, PINE_DK = 0x24484f, TEAM = 0xd9554b;
/** The wall: half its width, where its front and back run, and half the gate. */
const W = 7.6, FRONT = 3.2, BACK = -7.4, GATE = 1.5;

/** `level` is the machine, 1 to 5: each level adds more works. */
export function placeModel(kind: Kind, held: boolean, level = 1, ground?: (x: number, z: number, out: THREE.Color) => void): THREE.Group {
  const key = LOOK[kind];
  const ore = ORE[kind] ?? C.gold;
  const parts: StaticPart[] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const rock = (x: number, y: number, z: number, r: number, sy: number, color: number) => {
    parts.push({ geo: G.ico(r, 0), color, pos: [x, y, z], scale: [1, sy, 1], rot: [0, rnd() * 6, 0], flat: true });
    parts.push({ geo: G.ico(r * 0.72, 0), color: C.snow, pos: [x, y + r * sy * 0.55, z], scale: [1, 0.45, 1], flat: true, outline: false });
  };
  const pine = (x: number, z: number, h: number) => {
    parts.push({ geo: G.cyl(h * 0.04, h * 0.06, h * 0.25, 6), color: C.woodDk, pos: [x, h * 0.12, z] });
    for (let i = 0; i < 3; i++) {
      const r = h * (0.3 - i * 0.07), y = h * (0.34 + i * 0.22);
      parts.push({ geo: G.cone(r, h * 0.34, 7), color: i % 2 ? PINE_DK : PINE, pos: [x, y, z], flat: true });
      parts.push({ geo: G.cone(r * 0.55, h * 0.15, 7), color: C.snow, pos: [x, y + h * 0.11, z], flat: true, outline: false });
    }
  };
  const log = (x: number, y: number, z: number, len: number, r: number, rot: V3 = [0, 0, Math.PI / 2]) => parts.push({ geo: G.cyl(r, r, len, 8), color: C.plank, pos: [x, y, z], rot });
  const person = (x: number, z: number, y: number, coat: number, bow = false) => {
    parts.push({ geo: G.capsule(0.26, 0.34, 8), color: coat, pos: [x, y + 0.45, z] });
    parts.push({ geo: G.ball(0.24), color: 0xf1d3bd, pos: [x, y + 1.05, z] });
    parts.push({ geo: G.cone(0.29, 0.34, 8), color: coat, pos: [x, y + 1.32, z] });
    if (bow) parts.push({ geo: G.torus(0.34, 0.04, 4, 10, Math.PI), color: C.wood, pos: [x + 0.34, y + 0.65, z], rot: [0, 0, -Math.PI / 2] });
  };

  const pools: Pool[] = [];
  const falls: Fall[] = [];
  const pool: Hands["pool"] = (x, z, rx, rz, color, oil = 0) => {
    if (CINE) pools.push({ x, z, rx, rz, color, oil });
    else parts.push({ geo: G.cyl(rx, rx, 0.16, 18), color, pos: [x, 0.04 + 0.03 * pools.length, z], scale: [1, 1, rz / rx] });
  };
  const hands: Hands = { parts, rnd, rock, pool, held, level };
  const extra = LOOKS[key];
  // The thing itself, tall enough to spot from the road.
  if (extra) extra.thing(hands);
  else if (key === "waterfall" && CINE) {
    // A cliff the whole width of the place, with the river going over it in one long curtain.
    for (let i = -4; i <= 4; i++) {
      const h = 9.2 - Math.abs(i) * 0.28 + rnd() * 0.5;
      parts.push(box(2.1, h, 3, i % 2 ? 0x4a5270 : 0x59627f, [i * 1.75, h / 2 - 0.2, -6.9 - (i % 2) * 0.25], [0, (rnd() - 0.5) * 0.3, 0]));
      if (Math.abs(i) > 2) rock(i * 1.8, h * 0.42, -5.2, 1.5, 2.2, i % 2 ? C.stoneDk : C.stone);
    }
    falls.push({ x: -0.2, z: -5.3, w: 7.6, h: 9.1, bow: 0.5 }, { x: 5.4, z: -5.2, w: 1.5, h: 8.4, bow: 0.2 }, { x: -5.6, z: -5.2, w: 1.2, h: 8.2, bow: 0.2 });
    pool(0, -2, 7, 4.2, 0x2a86b8);
    for (let i = 0; i < 15; i++) parts.push({ geo: G.ico(0.4 + rnd() * 0.45, 1), color: C.snow, pos: [-4 + i * 0.58, 0.25, -4 + rnd() * 0.5], outline: false });
    for (let i = 0; i < 12; i++) rock(Math.cos(i * 0.29) * 6.4, 0.12, -2 + Math.sin(i * 0.29) * 3.6, 0.42 + rnd() * 0.35, 0.8, C.stone);
    for (const x of [-7.6, 7.4]) for (let k = 0; k < 3; k++) parts.push({ geo: G.cone(0.34 - k * 0.06, 3.4 - k * 0.8, 6), color: ICE, pos: [x + k * 0.5, 7 - k * 0.6, -5.2], rot: [Math.PI, 0, 0], flat: true });
  } else if (key === "waterfall") {
    for (let i = -3; i <= 3; i++) {
      const h = (6.2 - Math.abs(i) * 0.7) * 1.35;
      rock(i * 1.7, h * 0.4, -5 - Math.abs(i) * 0.3, 1.7, h / 3, i % 2 ? C.stoneDk : C.stone);
    }
    for (let i = 0; i < 7; i++) {
      const h = (6.6 - rnd() * 0.8) * 1.35;
      parts.push({ geo: G.box(0.5, h, 0.4), color: i % 3 === 1 ? ICE : WATER, pos: [-1.4 + i * 0.47, h / 2, -3.5 + (i % 2) * 0.14], outline: false, flat: true });
    }
    parts.push({ geo: G.cyl(3.4, 3.4, 0.16, 16), color: WATER, pos: [0, 0.06, -1.2], scale: [1, 1, 0.7] });
    for (let i = 0; i < 11; i++) parts.push({ geo: G.ico(0.34 + rnd() * 0.3, 1), color: C.snow, pos: [-2 + i * 0.4, 0.2, -3 + rnd() * 0.6], outline: false });
    for (let i = 0; i < 9; i++) rock(Math.cos(i * 0.5 + 0.1) * 3.7, 0.15, -1.2 + Math.sin(i * 0.36) * 2.6, 0.45, 0.8, C.stone);
  } else if (key === "mine") {
    for (let i = -3; i <= 3; i++) {
      const h = (5.4 - Math.abs(i) * 0.75) * 1.35;
      rock(i * 1.8, h * 0.35, -5 - Math.abs(i) * 0.25, 2, h / 3.6, i % 2 ? C.stoneDk : C.stone);
    }
    parts.push(box(2.6, 2.5, 0.9, C.hole, [0, 1.25, -3.3], undefined, false));
    for (const s of [-1, 1]) parts.push(box(0.4, 2.9, 0.5, C.plankDk, [s * 1.5, 1.45, -2.75]));
    parts.push(box(3.7, 0.45, 0.6, C.plank, [0, 3.05, -2.75]), cap(3.7, 0.16, 0.6, [0, 3.35, -2.75]));
    for (const s of [-0.45, 0.45]) parts.push(box(0.1, 0.08, 4.6, C.iron, [s, 0.08, -0.7], undefined, false));
    for (let i = 0; i < 8; i++) parts.push(box(1.3, 0.06, 0.2, C.woodDk, [0, 0.03, -2.8 + i * 0.6], undefined, false));
    parts.push(...lantern(-1.5, 2.3, -2.4), ...lantern(1.5, 2.3, -2.4), glow(0.3, 0.3, 0.1, [0, 1.4, -2.85], C.ember));
  } else if (key === "forest") {
    for (let i = 0; i < 26; i++) pine(-7 + (i % 9) * 1.75 + rnd(), -7 + Math.floor(i / 9) * 1.7 + rnd() * 0.6, (3.6 + rnd() * 2.6) * 1.15);
    pine(-0.2, -4.2, 10.4);
  }

  // The works.
  if (extra) extra.works(hands);
  else if (key === "waterfall") {
    parts.push({ geo: G.torus(1.7, 0.16, 6, 18), color: C.plank, pos: [3, 1.8, -2.4] }, { geo: G.cyl(0.2, 0.2, 0.8, 8), color: C.iron, pos: [3, 1.8, -2.4], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      parts.push(box(1.7, 0.12, 0.2, C.plankDk, [3 + Math.cos(a) * 0.85, 1.8 + Math.sin(a) * 0.85, -2.4], [0, 0, a]));
      parts.push(box(0.4, 0.5, 0.7, C.plankLt, [3 + Math.cos(a) * 1.75, 1.8 + Math.sin(a) * 1.75, -2.4], [0, 0, a]));
    }
  } else if (key === "mine") {
    for (const s of [-1, 1]) parts.push(box(0.26, 4.6, 0.26, C.plank, [3.4 + s * 0.9, 2.2, -1.6], [0, 0, s * 0.2]));
    parts.push(box(1.6, 0.26, 0.4, C.plankDk, [3.4, 4.4, -1.6]), { geo: G.torus(0.5, 0.1, 5, 14), color: C.iron, pos: [3.4, 4.9, -1.6] }, box(0.06, 3, 0.06, C.ink, [3.4, 2.9, -1.6], undefined, false), box(0.8, 0.6, 0.8, C.plankDk, [3.4, 1.2, -1.6]));
    parts.push(box(1.1, 0.7, 1.3, C.iron, [0, 0.62, 0.3]));
    for (let i = 0; i < 6; i++) parts.push({ geo: G.octa(0.26), color: ore, pos: [-0.3 + rnd() * 0.6, 1.02 + rnd() * 0.2, rnd() * 0.6], flat: true });
  } else if (key === "forest") {
    parts.push(box(2.6, 1.6, 2, C.plankDk, [3.6, 0.8, -1.4]), { geo: prism(3, 2.4, 1), color: C.roof, pos: [3.6, 1.6, -1.4], flat: true }, { geo: prism(2.9, 2.2, 1), color: C.snow, pos: [3.6, 1.8, -1.4], flat: true, outline: false });
    parts.push({ geo: G.cyl(0.55, 0.55, 0.08, 16), color: C.stoneLt, pos: [1.9, 1.1, -0.4], rot: [Math.PI / 2, 0, 0] });
    log(1.9, 0.75, 0.1, 2.6, 0.24);
    for (let i = 0; i < 4; i++) parts.push({ geo: G.cyl(0.34, 0.42, 0.45, 8), color: C.plankDk, pos: [-4.5 + i * 0.9, 0.22, -0.6 + rnd() * 1.5] });
  }
  parts.push(...lantern(2.6, 1.1, 2.2));
  // A better machine shows: a pylon with a lit cap for each level above the first, growing taller along the back.
  for (let l = 2; l <= level; l++) {
    const x = -6.2 + (l - 2) * 1.3, h = 2.4 + l * 0.8;
    parts.push(box(0.3, h, 0.3, C.iron, [x, h / 2, -6.6]), box(0.9, 0.2, 0.5, C.plankDk, [x, h, -6.6]), glow(0.3, 0.3, 0.3, [x, h + 0.35, -6.6], C.gold));
  }

  if (held) {
    // What has been gathered, and the people gathering it.
    const sx = -3.4, sz = 1.4;
    if (extra) extra.goods(hands, sx, sz);
    else if (key === "waterfall") for (let i = 0; i < 6; i++) parts.push({ geo: G.cyl(0.36, 0.36, 0.85, 10), color: C.plankLt, pos: [sx + (i % 3) * 0.8, 0.45 + Math.floor(i / 3) * 0.86, sz] }, { geo: G.cyl(0.38, 0.38, 0.1, 10), color: C.iron, pos: [sx + (i % 3) * 0.8, 0.45 + Math.floor(i / 3) * 0.86, sz] });
    else if (key === "mine") for (let i = 0; i < 6; i++) parts.push(box(0.7, 0.6, 0.7, C.plank, [sx + (i % 3) * 0.8, 0.3 + Math.floor(i / 3) * 0.62, sz]), { geo: G.octa(0.22), color: ore, pos: [sx + (i % 3) * 0.8, 0.7 + Math.floor(i / 3) * 0.62, sz], flat: true });
    else for (let i = 0; i < 9; i++) log(sx + 1, 0.26 + Math.floor(i / 4) * 0.46, sz - 0.8 + (i % 4) * 0.5 + Math.floor(i / 4) * 0.22, 2.4, 0.24);
    for (const [x, z] of [[-0.9, 1.6], [1.3, 1.1], [-2, -0.3]]) person(x, z, 0, C.straw);

    // Two watchtowers inside the front corners.
    for (const s of [-1, 1]) {
      const x = s * 6.2, z = 1.4;
      for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) parts.push(box(0.2, 3, 0.2, C.wood, [x + dx, 1.5, z + dz]));
      parts.push(box(1.8, 0.2, 1.8, C.plank, [x, 3, z]), box(1.8, 0.5, 0.16, C.plankDk, [x, 3.35, z + 0.85]), { geo: G.cone(1.5, 1, 4), color: C.roof, pos: [x, 5.1, z], rot: [0, Math.PI / 4, 0], flat: true }, { geo: G.cone(0.9, 0.55, 4), color: C.snow, pos: [x, 5.38, z], rot: [0, Math.PI / 4, 0], flat: true, outline: false });
      for (const dx of [-0.7, 0.7]) parts.push(box(0.14, 1.6, 0.14, C.wood, [x + dx, 3.9, z - 0.65]));
      person(x, z, 3.05, TEAM, true);
    }
    // The palisade, low in front so the works still show, with one gate to storm.
    const stake = (x: number, z: number) => {
      const h = (z === FRONT ? 0.6 : 1.35) + rnd() * 0.15;
      parts.push({ geo: G.cyl(0.23, 0.26, h, 7), color: C.plankDk, pos: [x, h / 2, z] }, { geo: G.cone(0.24, 0.38, 7), color: C.plankLt, pos: [x, h + 0.18, z] });
    };
    for (let x = -W; x <= W + 0.01; x += 0.475) {
      if (Math.abs(x) > GATE) stake(x, FRONT);
      stake(x, BACK);
    }
    for (let z = BACK + 0.48; z < FRONT - 0.2; z += 0.48) for (const s of [-1, 1]) stake(s * W, z);
    for (const s of [-1, 1]) {
      parts.push(box(0.5, 2.7, 0.5, C.wood, [s * GATE, 1.35, FRONT]), cap(0.6, 0.16, 0.6, [s * GATE, 2.78, FRONT]));
      parts.push(...lantern(s * GATE, 2.1, FRONT + 0.45), ...banner(s * 2.5, FRONT + 0.3, 3.4, TEAM));
    }
  }
  const group = staticMesh(parts, { surface: "snowy" });
  if (!CINE) return group;
  if (pools.length || falls.length) group.add(waterMesh(pools, falls));
  // One smooth sheet: flat where the place stands, then flowing down into the land. The rim wanders, so it is no drawn circle.
  const RINGS = 14, SIDES = 56;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= RINGS; i++)
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const r = i === 0 ? 0 : MOUND.top * 0.9 + ((i - 1) / (RINGS - 1)) * (MOUND.foot - MOUND.top * 0.9);
      const u = Math.min(1, Math.max(0, (r - MOUND.top) / (MOUND.foot - MOUND.top)));
      const wander = 1 + (Math.sin(a * 3 + 1) * 0.06 + Math.sin(a * 7) * 0.03) * u;
      pos.push(Math.cos(a) * r * wander, -MOUND.deep * u * u * (3 - 2 * u), Math.sin(a) * r * wander - 2);
      if (i < RINGS) {
        const n = (k + 1) % SIDES, at = i * SIDES;
        idx.push(at + k, at + n, at + SIDES + k, at + n, at + SIDES + n, at + SIDES + k);
      }
    }
  const mound = new THREE.BufferGeometry();
  mound.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  mound.setIndex(idx);
  // The same snow as the land it stands on, spot by spot.
  const tone = new THREE.Color(COLOR.snow);
  const tones: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    ground?.(pos[i] * PLACE_SCALE, pos[i + 2] * PLACE_SCALE, tone);
    tones.push(tone.r, tone.g, tone.b);
  }
  mound.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
  mound.computeVertexNormals();
  // Lit as the level snow around it is, so its edge does not show as a step in brightness.
  const up = mound.getAttribute("normal");
  for (let i = 0; i < up.count; i++) up.setXYZ(i, up.getX(i) * 0.2, 1, up.getZ(i) * 0.2);
  mound.normalizeNormals();
  group.add(new THREE.Mesh(mound, toonMat({ vertexColors: true, surface: "snow" })));
  group.scale.setScalar(PLACE_SCALE);
  return group;
}

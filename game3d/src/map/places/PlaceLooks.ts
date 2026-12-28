// The looks of the kinds of place beyond the first three (frozen fall, mine cut, stand of pines): a harbour, an oil
// field, dunes, a farm, a turbine, a port, a clean-up barge, a plantation. Each draws the thing itself at the back, the
// works beside it, and the goods piled up once someone holds it. The front looks +z, the wall is at z = 3.2.

import { G, type StaticPart } from "../../render/toon";
import { box, C, cap, glow } from "../base/parts";

export interface Hands {
  parts: StaticPart[];
  rnd(): number;
  rock(x: number, y: number, z: number, r: number, sy: number, color: number): void;
  /** Open water, or oil (1). */
  pool(x: number, z: number, rx: number, rz: number, color: number, oil?: number): void;
  held: boolean;
  level: number;
}
export interface Look {
  thing(h: Hands): void;
  works(h: Hands): void;
  goods(h: Hands, x: number, z: number): void;
}

const SEA = 0x2fc4b2, DEEP = 0x1f8fa0, OIL = 0x2a2f4a, SAND = 0xe0c58a, SAND_DK = 0xc9a867, GRASS = 0x8fbf5a, CROP = 0xc9d96a, SOIL = 0x6b5148;
const RED = 0xd9554b, BLUE = 0x3f66b5, TEAL = 0x2f8f8a;

const barrel = (x: number, y: number, z: number, color: number): StaticPart => ({ geo: G.cyl(0.34, 0.34, 0.8, 10), color, pos: [x, y, z] });
const crate = (x: number, y: number, z: number, color: number) => box(0.8, 0.7, 0.8, color, [x, y, z]);
const hull = (h: Hands, x: number, z: number, color: number) => {
  h.parts.push(box(1.1, 0.5, 3, color, [x, 0.3, z]), box(0.12, 2.6, 0.12, C.woodDk, [x, 1.8, z]), box(0.04, 1.8, 1.3, C.snow, [x, 2, z - 0.5], undefined, false));
};

export const LOOKS: Record<string, Look> = {
  // A harbour: open water, boats, a pier.
  sea: {
    thing(h) {
      h.pool(0, -4.2, 7, 4.9, SEA);
      h.pool(0, -5, 4.5, 2.7, DEEP);
      hull(h, -2.4, -5.2, RED);
      hull(h, 2.2, -4, BLUE);
      for (let i = 0; i < 7; i++) h.rock(-7 + i * 2.3, 0.3, -9 + h.rnd(), 1.5, 0.5, i % 2 ? C.stoneDk : C.stone);
    },
    works(h) {
      for (let i = 0; i < 6; i++) h.parts.push(box(1.3, 0.12, 0.5, C.plank, [-3.4, 0.35, -0.5 - i * 0.55], undefined, false));
      for (const z of [-0.5, -3.2]) for (const s of [-1, 1]) h.parts.push(box(0.2, 0.9, 0.2, C.woodDk, [-3.4 + s * 0.6, 0.2, z]));
      h.parts.push(box(0.2, 3.4, 0.2, C.plankDk, [3.3, 1.7, -1.6]), box(2.4, 0.16, 0.16, C.plankDk, [2.2, 3.3, -1.6]), box(0.04, 1.7, 0.04, C.ink, [1.2, 2.5, -1.6], undefined, false), crate(1.2, 1.4, -1.6, C.straw));
    },
    goods(h, x, z) {
      for (let i = 0; i < 6; i++) h.parts.push(box(0.7, 0.35, 0.5, i % 2 ? 0xbfe6ff : SEA, [x + (i % 3) * 0.8, 0.2 + Math.floor(i / 3) * 0.37, z]));
    },
  },
  // An oil field: a derrick, a pumpjack, barrels.
  oil: {
    thing(h) {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) h.parts.push(box(0.2, 8.4, 0.2, C.iron, [x * 0.9, 4.2, -5 + z * 0.9], [-z * 0.1, 0, x * 0.1]));
      for (let i = 0; i < 4; i++) h.parts.push(box(2.2 - i * 0.28, 0.14, 2.2 - i * 0.28, C.iron, [0, 1.4 + i * 1.8, -5], undefined, false));
      h.parts.push({ geo: G.cone(0.9, 1.1, 4), color: C.stoneLt, pos: [0, 8.9, -5], rot: [0, Math.PI / 4, 0], flat: true }, glow(0.3, 0.3, 0.3, [0, 9.6, -5], C.flame));
      h.pool(0, -4.6, 4.4, 3.3, OIL, 1);
    },
    works(h) {
      h.parts.push(box(1.6, 1.2, 0.8, C.iron, [3.6, 0.6, -1.4]), box(3.2, 0.26, 0.3, C.plankDk, [3.2, 2.4, -1.4], [0, 0, 0.14]), { geo: G.ball(0.55), color: C.stoneDk, pos: [1.6, 2.1, -1.4] }, box(0.16, 1.6, 0.16, C.wood, [3.6, 1.8, -1.4]));
      for (let i = 0; i < 4; i++) h.parts.push(barrel(-4.6 + i * 0.8, 0.4, -0.6 + (i % 2) * 0.5, i % 2 ? RED : C.stoneDk));
    },
    goods(h, x, z) {
      for (let i = 0; i < 6; i++) h.parts.push(barrel(x + (i % 3) * 0.8, 0.4 + Math.floor(i / 3) * 0.82, z, i % 2 ? C.ember : OIL));
    },
  },
  // Dunes, with a kiln.
  desert: {
    thing(h) {
      for (let i = -3; i <= 3; i++) h.parts.push({ geo: G.ico(2.4 + h.rnd(), 1), color: i % 2 ? SAND_DK : SAND, pos: [i * 2.4, 0.4, -5.6 - Math.abs(i) * 0.3], scale: [1.5, 0.7 + h.rnd() * 0.5, 1], flat: true });
      h.parts.push(cap(1, 0.1, 1, [0, 3, -5.6]));
    },
    works(h) {
      h.parts.push({ geo: G.cyl(1.1, 1.4, 2, 10), color: C.stoneDk, pos: [3.6, 1, -1.8] }, { geo: G.cone(1.1, 1.4, 10), color: C.stone, pos: [3.6, 2.7, -1.8], flat: true }, glow(0.5, 0.6, 0.1, [3.6, 0.7, -0.95], C.ember));
      for (let i = 0; i < 6; i++) h.parts.push({ geo: G.octa(0.22 + h.rnd() * 0.12), color: 0x9fe8f0, pos: [-4.4 + i * 0.5, 0.25, -0.8 + h.rnd()], flat: true });
      h.parts.push(box(2.2, 0.12, 1.6, C.plank, [-4, 0.9, -1.6]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(0.12, 0.9, 0.12, C.woodDk, [-4 + a, 0.45, -1.6 + b * 0.7])));
    },
    goods(h, x, z) {
      for (let i = 0; i < 4; i++) h.parts.push({ geo: G.ico(0.7 - i * 0.08, 1), color: SAND, pos: [x + i * 0.9, 0.25, z], scale: [1.2, 0.6, 1], flat: true });
    },
  },
  // A farm: fields, a silo, bales.
  farm: {
    thing(h) {
      for (let i = 0; i < 6; i++) h.parts.push(box(11, 0.1, 1.2, i % 2 ? CROP : SOIL, [0, 0.05, -2.6 - i * 1.3], undefined, false));
      for (let i = 0; i < 28; i++) h.parts.push({ geo: G.cone(0.16, 0.7, 5), color: GRASS, pos: [-5 + (i % 14) * 0.78, 0.45, -2.6 - Math.floor(i / 14) * 2.6], flat: true, outline: false });
    },
    works(h) {
      h.parts.push({ geo: G.cyl(1.1, 1.1, 4.6, 12), color: C.plankLt, pos: [4.2, 2.3, -1.6] }, { geo: G.cone(1.3, 1.1, 12), color: C.roof, pos: [4.2, 5.1, -1.6], flat: true }, cap(1.6, 0.14, 1.6, [4.2, 5.55, -1.6]));
      h.parts.push(box(2.6, 1.5, 2, C.plankDk, [-4.2, 0.75, -1.2]), { geo: G.cone(2.1, 1, 4), color: C.roof, pos: [-4.2, 2, -1.2], rot: [0, Math.PI / 4, 0], flat: true });
    },
    goods(h, x, z) {
      for (let i = 0; i < 5; i++) h.parts.push({ geo: G.cyl(0.42, 0.42, 0.7, 10), color: C.straw, pos: [x + (i % 3) * 0.9, 0.42 + Math.floor(i / 3) * 0.7, z], rot: [0, 0, Math.PI / 2] });
    },
  },
  // Power: a turbine and a hall.
  energy: {
    thing(h) {
      h.parts.push({ geo: G.cyl(0.35, 0.6, 9, 10), color: C.snow, pos: [0, 4.5, -5.2] }, box(0.8, 0.8, 1.4, C.stoneLt, [0, 9.1, -5]), { geo: G.ball(0.4), color: C.gold, pos: [0, 9.1, -4.2] });
      for (let i = 0; i < 3; i++) h.parts.push(box(0.26, 4.2, 0.1, C.snow, [Math.sin((i * Math.PI * 2) / 3) * 2.1, 9.1 + Math.cos((i * Math.PI * 2) / 3) * 2.1, -4.1], [0, 0, -(i * Math.PI * 2) / 3]));
    },
    works(h) {
      h.parts.push(box(3.4, 2.2, 2.4, C.stoneDk, [3.8, 1.1, -1.4]), cap(3.5, 0.18, 2.5, [3.8, 2.3, -1.4]), glow(0.5, 0.6, 0.1, [3.8, 1.2, -0.15], C.gold));
      for (let i = 0; i < 3; i++) h.parts.push(box(0.16, 3 + i * 0.4, 0.16, C.iron, [-4.4 + i * 1.2, 1.7 + i * 0.2, -1.2]), box(0.8, 0.1, 0.1, C.iron, [-4.4 + i * 1.2, 3.1 + i * 0.4, -1.2]));
    },
    goods(h, x, z) {
      for (let i = 0; i < 4; i++) h.parts.push({ geo: G.cyl(0.34, 0.34, 0.5, 10), color: C.gold, pos: [x + i * 0.8, 0.28, z] }, glow(0.1, 0.1, 0.1, [x + i * 0.8, 0.6, z], C.emberCore));
    },
  },
  // A port: a quay, a crane, containers.
  port: {
    thing(h) {
      h.parts.push(box(12, 0.6, 3, C.stoneDk, [0, 0.3, -5.4]));
      h.pool(0, -8, 8, 4, DEEP);
      for (let i = 0; i < 6; i++) h.parts.push(box(1.7, 1.2, 1.2, [RED, BLUE, C.gold, TEAL][i % 4], [-4.6 + i * 1.8, 1.2, -5.2 + (i % 2) * 0.4]));
    },
    works(h) {
      h.parts.push(box(0.3, 6, 0.3, C.iron, [3.6, 3, -2.6]), box(0.3, 6, 0.3, C.iron, [5, 3, -2.6]), box(0.3, 0.3, 5.4, C.iron, [4.3, 6.1, -4.4]), box(0.8, 0.5, 0.8, C.stoneLt, [4.3, 5.7, -5.8]), glow(0.2, 0.2, 0.2, [4.3, 5.2, -5.8], C.ember));
    },
    goods(h, x, z) {
      for (let i = 0; i < 4; i++) h.parts.push(box(1.1, 0.8, 0.8, [RED, BLUE, C.gold, TEAL][i], [x + (i % 2) * 1.2, 0.42 + Math.floor(i / 2) * 0.82, z]));
    },
  },
  // A clean-up zone: a burst pipe, a black slick, dead trees and drowned barrels. Once held the pipe is capped, and every
  // machine level leaves less oil and clearer water, until pines grow back.
  clean: {
    thing(h) {
      const t = h.held ? 0.2 + (h.level - 1) * 0.2 : 0;
      const mix = (a: number[], b: number[]) => (Math.round(a[0] + (b[0] - a[0]) * t) << 16) | (Math.round(a[1] + (b[1] - a[1]) * t) << 8) | Math.round(a[2] + (b[2] - a[2]) * t);
      h.pool(0, -4, 7.6, 5.4, mix([58, 62, 62], [40, 176, 190]));
      const slicks = [[1, -4.6, 4.8, 3.5], [-3.4, -3, 2.7, 1.9], [4.2, -2.2, 2.2, 1.5], [-1, -1.6, 2.2, 1.3], [-4.6, -5.8, 1.9, 1.5]];
      slicks.forEach(([x, z, rx, rz], i) => {
        const k = 1 - t * (0.85 + i * 0.25);
        if (k > 0.12) h.pool(x, z, rx * k, rz * k, 0x05060a, 1);
      });
      // The pipe that did it, on its trestles along the back.
      const rust = 0x8a4a34, rustDk = 0x5e3430;
      h.parts.push({ geo: G.cyl(0.55, 0.55, 7.4, 12), color: rust, pos: [-4.4, 2.7, -7.6], rot: [0, 0, Math.PI / 2] }, { geo: G.cyl(0.55, 0.55, 3.4, 12), color: rustDk, pos: [5.9, 2.7, -7.6], rot: [0, 0, Math.PI / 2] });
      for (const x of [-7.4, -5.2, -2.8, -0.8]) h.parts.push({ geo: G.cyl(0.68, 0.68, 0.24, 12), color: rustDk, pos: [x, 2.7, -7.6], rot: [0, 0, Math.PI / 2] });
      for (const x of [-6.4, -2, 5.6]) for (const s of [-1, 1]) h.parts.push(box(0.24, 2.7, 0.24, C.iron, [x, 1.2, -7.6 + s * 0.5], [s * 0.2, 0, 0]));
      if (h.held) h.parts.push({ geo: G.torus(0.62, 0.1, 6, 16), color: RED, pos: [-0.35, 2.7, -7.6], rot: [0, Math.PI / 2, 0] }, { geo: G.cyl(0.66, 0.66, 0.3, 12), color: C.gold, pos: [-0.6, 2.7, -7.6], rot: [0, 0, Math.PI / 2] });
      else {
        h.parts.push({ geo: G.cyl(0.3, 0.72, 2.9, 9), color: 0x05060a, pos: [0, 1.2, -7.4], flat: true, outline: false }, { geo: G.ball(0.5), color: 0x05060a, pos: [-0.5, 2.55, -7.5], outline: false });
        h.pool(0, -6.8, 2.2, 1.6, 0x05060a, 1);
      }
      // What the spill left standing, and what comes back.
      const trees: [number, number, number][] = [[-7.2, -5.2, 4.4], [7, -5.6, 5], [6.6, -3, 3.4], [-6.8, -2.6, 3.2], [3.4, -8.9, 4.2]];
      trees.forEach(([x, z, hh], i) => {
        if (i < (t - 0.3) * 8) {
          for (let k = 0; k < 3; k++) h.parts.push({ geo: G.cone(hh * (0.3 - k * 0.07), hh * 0.36, 7), color: k % 2 ? 0x24704f : 0x2f8d62, pos: [x, hh * (0.32 + k * 0.22), z], flat: true });
          return;
        }
        h.parts.push({ geo: G.cyl(0.07, 0.2, hh, 6), color: 0x17151c, pos: [x, hh / 2, z], rot: [0, 0, (i % 2 ? 1 : -1) * 0.09] });
        for (let k = 0; k < 4; k++) h.parts.push({ geo: G.cyl(0.03, 0.08, 1.2, 5), color: 0x17151c, pos: [x + Math.cos(k * 2.1) * 0.45, hh * (0.45 + k * 0.13), z + Math.sin(k * 2.1) * 0.45], rot: [Math.sin(k * 2.1) * 0.9, 0, -Math.cos(k * 2.1) * 0.9] });
      });
      // Drums afloat, fewer as they are fished out.
      for (let i = 0; i < Math.round(9 * (1 - t)); i++) h.parts.push({ geo: G.cyl(0.36, 0.36, 0.95, 10), color: [RED, 0xc9803a, 0x3a4a6a][i % 3], pos: [-4.8 + h.rnd() * 9.6, 0.16, -2 - h.rnd() * 4.4], rot: [1.2 + h.rnd() * 0.6, h.rnd() * 3, 0.3] });
    },
    works(h) {
      if (!h.held) {
        // Nobody holds it: the last crew's barge went down where it stood, and a warning sign leans by the shore.
        h.parts.push(box(3.6, 0.7, 1.8, 0x6a4038, [-3, 0.3, -2.8], [0.12, 0.4, 0.3]), box(1.2, 1.3, 1.2, 0x8a8f9e, [-3.7, 0.85, -2.6], [0.12, 0.4, 0.3]));
        h.parts.push(box(0.14, 2.2, 0.14, C.woodDk, [4.8, 1, 1.2], [0, 0, -0.14]), { geo: G.cyl(0.8, 0.8, 0.1, 3), color: C.gold, pos: [4.95, 2.1, 1.24], rot: [Math.PI / 2, 0, -0.14] }, box(0.12, 0.5, 0.04, 0x14182b, [4.97, 2.15, 1.32], [0, 0, -0.14], false));
        return;
      }
      // The floating boom that holds the slick, and the skimmer that drinks it.
      for (let i = 0; i < 17; i++) {
        const a = 0.12 + (i / 16) * 2.9;
        h.parts.push({ geo: G.capsule(0.2, 0.62, 8), color: i % 2 ? 0xff8a3d : 0xffb23d, pos: [Math.cos(a) * 6.1, 0.2, -4 + Math.sin(a) * 3.7], rot: [Math.PI / 2, 0, a], outline: false });
      }
      const x = -2.6, z = -3.4;
      h.parts.push(box(3.6, 0.7, 1.8, 0xd06a34, [x, 0.42, z]), box(3.7, 0.14, 1.9, C.stoneLt, [x, 0.8, z]), box(1.2, 1.4, 1.2, 0xe8ecf4, [x - 0.8, 1.5, z]), box(1.3, 0.14, 1.3, RED, [x - 0.8, 2.26, z]), glow(0.7, 0.4, 0.06, [x - 0.8, 1.65, z + 0.62], C.flame));
      h.parts.push(box(0.14, 2.6, 0.14, C.iron, [x + 0.7, 2, z]), box(2.4, 0.12, 0.12, C.iron, [x + 1.7, 3.1, z], [0, 0, -0.25]), { geo: G.cyl(0.42, 0.42, 1.1, 12), color: C.gold, pos: [x + 2.4, 0.6, z], rot: [Math.PI / 2, 0, 0] }, glow(0.2, 0.2, 0.2, [x - 0.8, 2.5, z], C.ember));
      for (let i = 0; i < 3; i++) h.parts.push({ geo: G.cyl(0.4, 0.4, 0.9, 10), color: [RED, TEAL, BLUE][i], pos: [3.6 + i * 0.9, 0.45, 0.6] });
    },
    goods(h, x, z) {
      for (let i = 0; i < 4; i++) h.parts.push(box(0.7, 0.4, 0.7, [0x6aa89a, 0xa8c8e8][i % 2], [x + (i % 2) * 0.8, 0.22 + Math.floor(i / 2) * 0.42, z]));
    },
  },
  // A plantation: rows of bushes, drying racks.
  plant: {
    thing(h) {
      for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) h.parts.push({ geo: G.ball(0.55), color: r % 2 ? GRASS : 0x5f9a4a, pos: [-5.6 + i * 1.4, 0.42, -3.4 - r * 1.5], scale: [1, 0.8, 1], flat: true });
      h.parts.push({ geo: G.cyl(0.18, 0.26, 3.4, 6), color: C.woodDk, pos: [0, 1.7, -6.8] }, { geo: G.ball(1.6), color: 0x3f8f4a, pos: [0, 4.2, -6.8], flat: true });
    },
    works(h) {
      for (let i = 0; i < 3; i++) h.parts.push(box(2.6, 0.1, 0.9, C.plankLt, [3.8, 0.9 + i * 0.5, -1.2]));
      for (const s of [-1, 1]) h.parts.push(box(0.14, 2, 0.14, C.woodDk, [3.8 + s * 1.3, 1, -1.2]));
      h.parts.push(box(2.2, 1.4, 1.8, C.plankDk, [-4.2, 0.7, -1.2]), { geo: G.cone(1.8, 0.9, 4), color: C.roof, pos: [-4.2, 1.85, -1.2], rot: [0, Math.PI / 4, 0], flat: true });
    },
    goods(h, x, z) {
      for (let i = 0; i < 5; i++) h.parts.push({ geo: G.ball(0.4), color: [0x8b5a3c, 0xc0773a, 0xd9554b][i % 3], pos: [x + (i % 3) * 0.7, 0.4 + Math.floor(i / 3) * 0.5, z], flat: true });
    },
  },
};

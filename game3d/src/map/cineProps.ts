// Trees, rocks and ice for the cine look: fuller shapes than the toon ones, no ink hull to pay for.

import * as THREE from "three";
import { G, type StaticPart } from "../render/toon";

const rand = (i: number, s: number) => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** One ring of boughs: a drooping skirt with a ragged edge. `lift` > 0 makes the snow that lies on it. */
function skirt(r: number, h: number, y: number, spokes: number, seed: number, snow: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const cover = snow ? 0.8 : 1;
  pos.push(0, y + h + (snow ? 0.05 : 0), 0);
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2 + seed;
      const tip = i % 2 === 0;
      const len = r * (tip ? 0.92 + rand(i, seed) * 0.22 : 0.66 + rand(i, seed) * 0.1) * cover;
      const k = ring === 0 ? 0.5 : 1;
      const droop = ring === 0 ? h * 0.42 : -h * (tip ? 0.12 : -0.06);
      pos.push(Math.cos(a) * len * k, y + droop + (snow ? 0.07 + (ring ? 0.02 : 0.05) : 0), Math.sin(a) * len * k);
    }
  for (let i = 0; i < spokes; i++) {
    const j = (i + 1) % spokes;
    const [a, b, c, d] = [1 + i, 1 + j, 1 + spokes + i, 1 + spokes + j];
    idx.push(0, b, a, a, b, d, a, d, c);
  }
  if (!snow) {
    // The dark underside.
    const mid = pos.length / 3;
    pos.push(0, y + h * 0.22, 0);
    for (let i = 0; i < spokes; i++) idx.push(mid, 1 + spokes + i, 1 + spokes + ((i + 1) % spokes));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function cineTree(): StaticPart[] {
  const parts: StaticPart[] = [{ geo: G.cyl(0.07, 0.2, 2.2, 6), color: 0x3a2c30, pos: [0, 0.9, 0] }];
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    const r = 1.5 * (1 - k * 0.8);
    const y = 0.75 + k * 3.25;
    const h = 0.95 - k * 0.2;
    const tone = [0x123238, 0x17403f, 0x1c4a46][i % 3];
    parts.push({ geo: skirt(r, h, y, 12, i * 1.7, false), color: tone });
    parts.push({ geo: skirt(r, h, y, 12, i * 1.7, true), color: 0xdfe8f8 });
  }
  return parts;
}

/** A broken boulder: a ball cut by random planes. */
export function boulder(r: number, seed: number, cuts = 13, detail = 2): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const planes = Array.from({ length: cuts }, (_, i) => {
    const y = rand(i, seed) * 2 - 1;
    const a = rand(i, seed + 5) * Math.PI * 2;
    const s = Math.sqrt(1 - y * y);
    return { n: new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s), d: r * (0.62 + rand(i, seed + 9) * 0.28) };
  });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of planes) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

export function cineRock(): StaticPart[] {
  return [
    { geo: boulder(1.15, 3), color: 0x4a4f66, pos: [0, 0.32, 0], scale: [1.3, 0.85, 1.05], flat: true },
    { geo: boulder(0.6, 8, 10, 1), color: 0x3d4259, pos: [1.0, 0.12, 0.4], scale: [1, 0.75, 0.9], flat: true },
    { geo: boulder(0.38, 14, 9, 1), color: 0x555b74, pos: [-0.95, 0.08, 0.62], flat: true },
  ];
}

export function cineSpire(): StaticPart[] {
  const shard = (r: number, h: number, color: number, x: number, z: number, lean: number, turn: number): StaticPart[] => [
    { geo: G.cyl(r * 0.72, r, h * 0.7, 6), color, pos: [x, h * 0.33, z], rot: [lean * 0.5, turn, lean], flat: true },
    { geo: G.cone(r * 0.72, h * 0.34, 6), color: 0xd8f0ff, pos: [x - Math.sin(lean) * h * 0.52, h * 0.33 + Math.cos(lean) * h * 0.52, z + Math.sin(lean * 0.5) * h * 0.52], rot: [lean * 0.5, turn, lean], flat: true },
  ];
  return [...shard(0.46, 3.6, 0x6fb4e8, 0, 0, 0.05, 0.2), ...shard(0.32, 2.4, 0x8cc8f2, 0.62, 0.2, -0.28, 0.9), ...shard(0.26, 1.8, 0x5a9fd8, -0.55, -0.2, 0.34, 0.5), ...shard(0.2, 1.2, 0xa8daf8, 0.15, 0.6, -0.12, 0.1)];
}

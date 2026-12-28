// The snow truck for the cine look: an expedition truck with a raked cab, round arches over the wheels, a canvas
// cover on hoops, a curved plow, lamps on the roof and gear strapped on. Same footprint as the toon truck.
// The front faces -z, like TruckModel.ts, which picks between the two.

import * as THREE from "three";
import { COLOR } from "../config";
import { G, type StaticPart, type V3 } from "../render/toon";

const PAINT = 0x1f5fa8;
const PAINT_DK = 0x163f74;
const STEEL = 0x4b5368;
const DARK = 0x151a26;
const CANVAS = 0x6d6248;
const GLASS = 0x0d1c30;
const LAMP = 0xffe2a8;

/** A solid cut from a side view: points are [z, y], `w` is the width across x. */
function side(points: readonly (readonly [number, number])[], w: number, bevel = 0.05): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
/** A strip bent along an arc in the side view (fenders, plow, hoops). */
function arc(r: number, thick: number, w: number, from: number, to: number, seg = 9): THREE.BufferGeometry {
  const pts: [number, number][] = [];
  for (let i = 0; i <= seg; i++) {
    const a = from + ((to - from) * i) / seg;
    pts.push([Math.cos(a) * (r + thick), Math.sin(a) * (r + thick)]);
  }
  for (let i = seg; i >= 0; i--) {
    const a = from + ((to - from) * i) / seg;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return side(pts, w, 0.02);
}
const both = (f: (s: 1 | -1) => StaticPart[]): StaticPart[] => [...f(1), ...f(-1)];
const wheelAt = (x: number, z: number): V3 => [x, 0.64, z];

export function cineBody(axle: number): StaticPart[] {
  const p: StaticPart[] = [
    // Ladder frame, axles, belly.
    { geo: G.box(1.5, 0.26, 5.5), color: DARK, pos: [0, 0.86, 0] },
    { geo: G.cyl(0.1, 0.1, 2.1, 8), color: STEEL, pos: [0, 0.64, -axle], rot: [0, 0, Math.PI / 2] },
    { geo: G.cyl(0.1, 0.1, 2.1, 8), color: STEEL, pos: [0, 0.64, axle], rot: [0, 0, Math.PI / 2] },
    // Hood: slopes down to the nose.
    { geo: side([[-2.62, 1.02], [-2.62, 1.55], [-2.5, 1.68], [-0.85, 1.9], [-0.85, 1.02]], 1.72, 0.07), color: PAINT },
    { geo: side([[-2.35, 1.72], [-1.0, 1.9], [-1.0, 1.96], [-2.35, 1.78]], 0.62, 0.02), color: PAINT_DK },
    // Grille: slats in a dark mouth.
    { geo: G.box(1.2, 0.44, 0.1), color: DARK, pos: [0, 1.28, -2.68] },
    ...[-0.13, 0, 0.13].map((y): StaticPart => ({ geo: G.box(1.12, 0.05, 0.06), color: 0x9aa6bd, pos: [0, 1.28 + y, -2.74] })),
    // Tube bumper, winch, tow hooks.
    { geo: G.capsule(0.11, 2.1, 8), color: STEEL, pos: [0, 0.86, -2.86], rot: [0, 0, Math.PI / 2] },
    { geo: G.capsule(0.07, 1.3, 6), color: STEEL, pos: [0, 1.36, -2.88], rot: [0, 0, Math.PI / 2] },
    { geo: G.cyl(0.13, 0.13, 0.55, 10), color: 0x8d97aa, pos: [0, 1.0, -2.8], rot: [0, 0, Math.PI / 2] },
    // Bed: planks, stake sides, tailgate.
    { geo: G.box(2.16, 0.14, 2.72), color: 0x4a3a2c, pos: [0, 1.2, 1.5] },
    { geo: G.box(2.2, 0.5, 0.09), color: PAINT, pos: [0, 1.5, 2.86] },
    { geo: G.box(1.5, 0.09, 0.05), color: PAINT_DK, pos: [0, 1.6, 2.92] },
    { geo: G.box(1.5, 0.09, 0.05), color: PAINT_DK, pos: [0, 1.4, 2.92] },
    // Cargo under the canvas mouth.
    { geo: G.box(0.86, 0.62, 0.8), color: 0x9a6f3c, pos: [-0.5, 1.6, 2.25], rot: [0, 0.05, 0] },
    { geo: G.box(0.9, 0.1, 0.84), color: 0x6e4c28, pos: [-0.5, 1.62, 2.25], rot: [0, 0.05, 0] },
    { geo: G.box(0.7, 0.46, 0.66), color: 0xb5482a, pos: [0.48, 1.52, 2.3], rot: [0, -0.12, 0] },
    { geo: G.cyl(0.24, 0.24, 0.66, 12), color: COLOR.gold, pos: [0.5, 1.98, 2.2], rot: [Math.PI / 2, 0, 0.3] },
    { geo: G.capsule(0.17, 0.9, 8), color: 0x7d8a63, pos: [-0.42, 2.06, 2.2], rot: [0, 0, Math.PI / 2] },
    // Exhaust stack with a cap.
    { geo: G.cyl(0.075, 0.075, 1.9, 8), color: 0x8d97aa, pos: [-0.98, 2.3, 1.1 - 0.12] },
    { geo: G.cyl(0.1, 0.1, 0.9, 8), color: STEEL, pos: [-0.98, 2.1, 1.1 - 0.12] },
  ];
  // Canvas: three hoops and a cover with a sag between them, open at the back.
  const cover: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * (i / 8);
    cover.push([Math.cos(a) * 1.08, 1.72 + Math.pow(Math.sin(a), 0.6) * 1.05]);
  }
  const shell = new THREE.BufferGeometry();
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = 8;
  for (let j = 0; j <= rows; j++) {
    const z = 0.32 + (j / rows) * 1.95;
    const sag = 0.045 * Math.abs(Math.sin((j / rows) * Math.PI * 2));
    for (const [x, y] of cover) pos.push(x * (1 - sag * 0.6), y - sag * (y > 2 ? 1.2 : 0), z);
  }
  const n = cover.length;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      // Inside, seen through the open back.
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  const outer = idx.filter((_, k) => k % 12 < 6);
  shell.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shell.setIndex(outer);
  shell.computeVertexNormals();
  const inner = new THREE.BufferGeometry();
  inner.setAttribute("position", new THREE.Float32BufferAttribute(pos.map((v, k) => (k % 3 === 0 ? v * 0.985 : k % 3 === 1 ? v - 0.02 : v)), 3));
  inner.setIndex(idx.filter((_, k) => k % 12 >= 6));
  inner.computeVertexNormals();
  p.push({ geo: shell, color: CANVAS }, { geo: inner, color: 0x2c281f });
  p.push({ geo: side([[0.28, 1.25], [0.28, 2.6], [0.36, 2.6], [0.36, 1.25]], 2.05, 0.01), color: PAINT_DK });
  for (const z of [0.36, 1.3, 2.26]) {
    const hoop = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cover.map(([x, y]) => new THREE.Vector3(x * 1.012, y + 0.012, z))), 14, 0.035, 5);
    p.push({ geo: hoop, color: STEEL });
  }
  p.push(
    ...both((s) => [
      // Round arches over the wheels, with a dark well behind them.
      { geo: arc(0.8, 0.07, 0.62, 0.12, Math.PI - 0.12), color: PAINT_DK, pos: wheelAt(s * 1.16, -axle) },
      { geo: arc(0.8, 0.07, 0.62, 0.12, Math.PI - 0.12), color: PAINT_DK, pos: wheelAt(s * 1.16, axle) },
      // Running board, side boxes, jerry can, stake sides.
      { geo: G.box(0.36, 0.09, 1.5), color: STEEL, pos: [s * 1.14, 0.8, 0] },
      { geo: G.box(0.34, 0.42, 0.9), color: PAINT_DK, pos: [s * 1.0, 1.02, 0.5] },
      { geo: G.box(0.08, 0.46, 2.6), color: PAINT, pos: [s * 1.07, 1.48, 1.5] },
      { geo: G.box(0.1, 0.07, 2.5), color: 0xdfe8f8, pos: [s * 1.09, 1.52, 1.5] },
      ...[0.5, 1.5, 2.5].map((z): StaticPart => ({ geo: G.box(0.07, 0.6, 0.1), color: PAINT_DK, pos: [s * 1.13, 1.5, z] })),
      // Round headlights in steel rims.
      { geo: G.cyl(0.2, 0.2, 0.12, 14), color: 0x9aa6bd, pos: [s * 0.66, 1.42, -2.68], rot: [Math.PI / 2, 0, 0] },
      { geo: G.cyl(0.15, 0.15, 0.14, 14), color: LAMP, glow: 3.2, pos: [s * 0.66, 1.42, -2.7], rot: [Math.PI / 2, 0, 0] },
      // Tail lights, mud flaps.
      { geo: G.box(0.2, 0.13, 0.06), color: 0xff2a22, glow: 2.6, pos: [s * 0.9, 1.12, 2.93] },
      { geo: G.box(0.52, 0.5, 0.04), color: DARK, pos: [s * 1.1, 0.7, axle + 0.92], rot: [-0.08, 0, 0] },
    ]),
    { geo: G.box(0.2, 0.46, 0.34), color: 0x7c2f22, pos: [1.2, 1.02, 1.0 - 0.95] },
    // Spare wheel on the tailgate.
    { geo: G.cyl(0.42, 0.42, 0.2, 16), color: DARK, pos: [0, 1.42, 3.02], rot: [Math.PI / 2, 0, 0] },
    { geo: G.cyl(0.2, 0.2, 0.23, 10), color: 0x9aa6bd, pos: [0, 1.42, 3.03], rot: [Math.PI / 2, 0, 0] },
  );
  return p;
}

export function cineCab(): StaticPart[] {
  return [
    // The cab in side view: raked windshield, flat roof, straight back.
    { geo: side([[-0.95, 1.05], [-0.98, 1.92], [-0.58, 2.72], [-0.46, 2.8], [0.18, 2.8], [0.26, 2.72], [0.26, 1.05]], 2.04, 0.07), color: PAINT },
    { geo: side([[-0.6, 2.8], [-0.54, 2.9], [0.22, 2.9], [0.28, 2.8]], 2.16, 0.03), color: PAINT_DK },
    // Glass: windshield in two panes, sides, back.
    ...both((s) => [
      { geo: G.box(0.82, 0.76, 0.05), color: GLASS, pos: [s * 0.44, 2.3, -0.835], rot: [-0.464 + Math.PI, 0, 0] },
      { geo: side([[-0.72, 1.98], [-0.46, 2.6], [0.1, 2.6], [0.1, 1.98]], 0.06, 0.01), color: GLASS, pos: [s * 1.03, 0, 0] },
      // Door line, handle, mirror on an arm, wiper.
      { geo: G.box(0.03, 1.4, 0.03), color: DARK, pos: [s * 1.03, 1.7, 0.16] },
      { geo: G.box(0.03, 0.03, 0.95), color: DARK, pos: [s * 1.03, 1.16, -0.32] },
      { geo: G.box(0.06, 0.05, 0.2), color: 0x9aa6bd, pos: [s * 1.05, 1.78, 0.02] },
      { geo: G.box(0.3, 0.04, 0.04), color: STEEL, pos: [s * 1.18, 2.2, -0.84] },
      { geo: G.box(0.07, 0.36, 0.22), color: DARK, pos: [s * 1.34, 2.16, -0.84] },
      { geo: G.box(0.03, 0.5, 0.03), color: DARK, pos: [s * 0.3, 2.14, -0.96], rot: [0.46, 0, s * 0.7] },
    ]),
    // Roof rack with four lamps and a rolled tent.
    { geo: G.box(1.8, 0.05, 0.05), color: STEEL, pos: [0, 3.08, -0.5] },
    { geo: G.box(1.8, 0.05, 0.05), color: STEEL, pos: [0, 3.08, 0.2] },
    ...both((s) => [
      { geo: G.box(0.05, 0.05, 0.75), color: STEEL, pos: [s * 0.9, 3.08, -0.15] },
      { geo: G.box(0.05, 0.2, 0.05), color: STEEL, pos: [s * 0.9, 2.98, -0.5] },
      { geo: G.box(0.05, 0.2, 0.05), color: STEEL, pos: [s * 0.9, 2.98, 0.2] },
    ]),
    ...[-0.63, -0.21, 0.21, 0.63].flatMap((x): StaticPart[] => [
      { geo: G.cyl(0.15, 0.13, 0.14, 12), color: DARK, pos: [x, 3.16, -0.58], rot: [Math.PI / 2, 0, 0] },
      { geo: G.cyl(0.115, 0.115, 0.15, 12), color: LAMP, glow: 3.6, pos: [x, 3.16, -0.6], rot: [Math.PI / 2, 0, 0] },
    ]),
    { geo: G.capsule(0.16, 1.1, 8), color: 0xa8552c, pos: [0, 3.22, 0.02], rot: [0, 0, Math.PI / 2] },
  ];
}

export function cinePlow(): StaticPart[] {
  return [
    { geo: arc(0.72, 0.07, 2.75, Math.PI * 0.72, Math.PI * 1.24, 8), color: COLOR.gold, pos: [0, 0.86, -2.62] },
    { geo: G.box(2.75, 0.1, 0.12), color: STEEL, pos: [0, 0.36, -3.2] },
    ...[-1.15, -0.4, 0.4, 1.15].map((x): StaticPart => ({ geo: arc(0.66, 0.06, 0.07, Math.PI * 0.72, Math.PI * 1.24, 6), color: 0x8a6a1e, pos: [x, 0.86, -2.62] })),
    ...both((s) => [{ geo: G.box(0.1, 0.1, 0.72), color: STEEL, pos: [s * 0.7, 0.72, -2.98] }]),
  ];
}

/** Wheel about its x axis: a round-shouldered tire, chevron lugs, a deep steel rim with bolts. */
export function cineWheel(r: number, w: number, lugs = 14): StaticPart[] {
  const prof = [[0.34, -w / 2], [r - 0.08, -w / 2], [r, -w / 2 + 0.09], [r, w / 2 - 0.09], [r - 0.08, w / 2], [0.34, w / 2]].map(([a, b]) => new THREE.Vector2(a, b));
  const out: StaticPart[] = [
    { geo: new THREE.LatheGeometry(prof, 22), color: 0x14171f, rot: [0, 0, Math.PI / 2], outline: false },
    { geo: G.cyl(0.35, 0.35, w - 0.16, 16), color: 0x7f8aa0, rot: [0, 0, Math.PI / 2] },
    { geo: G.cyl(0.13, 0.13, w + 0.04, 10), color: 0x3c4458, rot: [0, 0, Math.PI / 2] },
  ];
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * Math.PI * 2;
    for (const s of [-1, 1]) {
      const t = a + (s * Math.PI) / lugs / 2;
      out.push({ geo: G.box(w * 0.52, 0.09, 0.13), color: 0x1d212c, pos: [s * w * 0.25, Math.cos(t) * r, Math.sin(t) * r], rot: [t, s * 0.35, 0], outline: false });
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    for (const s of [-1, 1]) out.push({ geo: G.box(0.05, 0.06, 0.06), color: 0xc6cfdf, pos: [s * (w / 2 - 0.07), Math.cos(a) * 0.24, Math.sin(a) * 0.24], outline: false });
  }
  return out;
}

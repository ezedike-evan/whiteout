// What makes the snow round the start a place where people lived: a ruined village along the old road
// (houses, a gate, a bell tower, fields, fences, a line of poles), the marks on the ground (ruts, paths,
// furrows, wind streaks, bare patches) and, over the whole map, drifts, stones and dead shrubs.
//
// It is scenery only: nothing here is solid and the simulation never hears of it. So that trucks never
// pass through a wall, whatever a truck reaches gives way (a fence falls, a wall drops into the snow).
//
// Cost: the village is one merged mesh and its ink hull, the ground marks are one mesh, and each loose
// kind is instanced, holding only what is near the camera.

import * as THREE from "three";
import { CINE } from "../render/look";
import { G, InstancedProp, OUTLINE, mergeParts, outlineMat, toonMat, type MergedGeo, type StaticPart } from "../render/toon";
import { PIECES, POLE_ARM, POLE_TOP, driftGeometry, shrubParts, stoneParts, type PieceKind } from "./SceneryParts";
import { fbm, stream } from "./noise";

/** What the scenery needs to know about the land (Terrain has all of it). */
export interface SceneryLand {
  readonly seed: number;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
  lakeAt(x: number, z: number): number;
  edgeAt(x: number, z: number): number;
  solidsNear(x: number, z: number, r: number, out: number[]): void;
  colorAt(x: number, z: number, h: number, n: THREE.Vector3, out: THREE.Color): THREE.Color;
}

/** The part of a truck the scenery reacts to. */
export interface SceneryTruck {
  readonly s: { x: number; z: number; yaw: number };
  readonly forwardSpeed: number;
}

/** Nothing stands this close to the middle of the road the convoy lines up on. */
const ROAD = 9.5;
/** Terrain quads are 4 m (see Terrain.ts). */
const CELL = 4;
/** The wind, everywhere: drifts and streaks all lie to it. */
const WIND = 0.62;
/** Beyond this the fog has swallowed the village. */
const SEEN = 560;

interface Piece {
  kind: PieceKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  /** Tilt it already has (radians), for leaning posts and sagging wires. */
  tilt: number;
  /** 0 standing .. 1 down. */
  down: number;
  /** Direction it was pushed. */
  dx: number;
  dz: number;
  hit: boolean;
  /** Pieces that come down with this one (a pole's wires). */
  with?: Piece[];
  fill: number;
  hull: number;
}

export class Scenery {
  readonly group = new THREE.Group();
  /** What was built, for the screenshot checks. */
  readonly stats = { pieces: 0, houses: 0, drifts: 0, stones: 0, shrubs: 0, paintTris: 0 };
  private pieces: Piece[] = [];
  private grid = new Map<number, Piece[]>();
  private falling = new Set<Piece>();
  private village!: THREE.Group;
  private kinds = new Map<PieceKind, MergedGeo>();
  private fill!: THREE.BufferGeometry;
  private hull!: THREE.BufferGeometry;
  private loose: Loose[] = [];
  private at = { x: 1e9, z: 1e9, caves: -1 };
  private tmp: number[] = [];

  constructor(private land: SceneryLand) {
    const houses = this.plan();
    this.buildVillage();
    this.group.add(this.paint(houses));
    this.scatter(houses);
    this.stats.pieces = this.pieces.length;
  }

  // ------------------------------------------------------------------ the village plan

  private clear(x: number, z: number, r: number): boolean {
    if (this.land.lakeAt(x, z) > 0.01) return false;
    this.tmp.length = 0;
    this.land.solidsNear(x, z, r, this.tmp);
    return this.tmp.length === 0;
  }

  private add(kind: PieceKind, x: number, z: number, yaw = 0, o: Partial<Pick<Piece, "y" | "sx" | "sy" | "sz" | "tilt">> = {}): Piece | null {
    const p = PIECES[kind];
    if (Math.abs(x) < ROAD + Math.min(p.hit, 1) && kind !== "wire") return null;
    if (p.hit > 0 && !this.clear(x, z, p.hit)) return null;
    const h = this.land.heightAt(x, z);
    const piece: Piece = { kind, x, z, y: o.y ?? h - 0.06, yaw, sx: o.sx ?? 1, sy: o.sy ?? 1, sz: o.sz ?? 1, tilt: o.tilt ?? 0, down: 0, dx: 0, dz: 1, hit: false, fill: 0, hull: 0 };
    this.pieces.push(piece);
    return piece;
  }

  /** Lay the village out. Returns where the houses are, so the ground marks can lead to them. */
  private plan(): House[] {
    const rnd = stream(this.land.seed * 31 + 5);
    const houses: House[] = [];
    // x, z, yaw (0 = door looks +z), width, depth.
    const spots: [number, number, number, number, number][] = [
      [-18, 9, 1.35, 7.2, 5],
      [18.5, 0, -1.3, 7.2, 5],
      [-21, -17, 1.75, 9.6, 5],
      [20, -25, -1.75, 7.2, 5],
      [-19, -43, 1.2, 7.2, 5],
      [19, -49, -1.45, 9.6, 5],
      [-37, -1, 0.3, 7.2, 5],
      [35, 14, -0.4, 7.2, 5],
      [-33, 30, 2.4, 9.6, 5],
      [27, 41, -2.2, 7.2, 5],
      [-20, 49, 1.5, 7.2, 5],
      [39, -9, 0.15, 7.2, 5],
      [-42, -29, 0.8, 7.2, 5],
      [45, -43, -0.9, 9.6, 5],
      [-25, -68, 1.9, 7.2, 5],
      [24, -74, -1.2, 7.2, 5],
      [-55, 37, 1.1, 7.2, 5],
      [52, 46, -1.9, 7.2, 5],
    ];
    for (const [x, z, yaw, w, d] of spots) {
      if (!this.clear(x, z, Math.hypot(w, d) / 2)) continue;
      houses.push({ x, z, yaw, w, d });
      this.house(x, z, yaw, w, d, rnd);
    }
    this.stats.houses = houses.length;

    // The square.
    this.add("well", -13.5, -5, 0.4);
    this.add("bellTower", -36, -53, 0.55);
    this.add("cart", 14, -13, 1.9);
    this.add("cart", -14, 27, 4.2);
    this.add("sign", 10.8, 6, -0.25);
    for (const [x, z] of [
      [13, -2.5],
      [13.9, -3.3],
      [-13, 16],
      [13.5, 19],
      [-27, -10],
      [28, 6],
      [-13.6, -29],
    ]) {
      this.add("barrel", x, z, rnd() * 6, { tilt: rnd() < 0.25 ? 0.3 : 0 });
    }
    for (const [x, z, a] of [
      [13.8, 30, 1.6],
      [-28, 17, 0.3],
      [28, -35, 1.2],
      [-13.4, -56, 1.5],
    ]) {
      this.add("woodpile", x, z, a);
    }

    // The old gate over the north road.
    this.add("gateWhole", -12.6, -64, 0);
    this.add("gateBroken", 12.6, -64, 0);

    // Fields: a fence round each, with gaps where it has given way.
    for (const f of FIELDS) {
      const c = Math.cos(f.yaw);
      const s = Math.sin(f.yaw);
      const side = (x0: number, z0: number, x1: number, z1: number) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(1, Math.round(len / 3));
        for (let i = 0; i < n; i++) {
          if (rnd() < 0.14) continue;
          const u = (i + 0.5) / n;
          const lx = x0 + (x1 - x0) * u;
          const lz = z0 + (z1 - z0) * u;
          this.add(rnd() < 0.2 ? "fenceBroken" : "fence", f.x + lx * c + lz * s, f.z - lx * s + lz * c, f.yaw + Math.atan2(-(z1 - z0), x1 - x0), { sx: len / n / 3, tilt: (rnd() - 0.5) * 0.16 });
        }
      };
      const w = f.w / 2;
      const d = f.d / 2;
      side(-w, -d, w, -d);
      side(w, -d, w, d);
      side(w, d, -w, d);
      side(-w, d, -w, -d);
    }
    // Roadside rails, broken in places.
    for (const [x, z0, z1] of [
      [11.6, -57, -30],
      [-11.4, 34, 100],
      [11.6, 46, 118],
      [-11.4, -112, -76],
    ]) {
      for (let z = z0; z < z1; z += 3) {
        if (rnd() < 0.2) continue;
        this.add(rnd() < 0.18 ? "fenceBroken" : "fence", x, z + 1.5, Math.PI / 2, { tilt: (rnd() - 0.5) * 0.2 });
      }
    }

    // The line of poles up the valley, and the wires that are still up.
    let last: Piece | null = null;
    for (let i = -10; i <= 10; i++) {
      const z = i * 21 - 8;
      const x = z < -60 && z > -68 ? 16 : 13 + (rnd() - 0.5) * 0.8;
      // East of the road, but not through a house or the gate.
      const px = Math.abs(z + 64) < 12 ? 16.5 : x;
      const lean = (rnd() - 0.5) * 0.14;
      const pole = this.add("pole", -px, z, (rnd() - 0.5) * 0.2, { tilt: lean });
      if (pole && last && rnd() > 0.18) for (const side of [-POLE_ARM, POLE_ARM]) this.wire(last, pole, side);
      last = pole;
    }
    // Cairns mark the way on where the village ends.
    for (let z = -100; z > -240; z -= 27) this.add("cairn", (Math.round(z / 27) % 2 ? -1 : 1) * 10.8, z, rnd() * 6, { sx: 1.2, sy: 1.2, sz: 1.2 });
    for (let z = 140; z < 300; z += 33) this.add("cairn", (Math.round(z / 33) % 2 ? -1 : 1) * 17, z, rnd() * 6, { sx: 1.2, sy: 1.2, sz: 1.2 });
    return houses;
  }

  /** A sagging wire between two poles: two straight halves. */
  private wire(a: Piece, b: Piece, side: number) {
    const ya = a.y + POLE_TOP;
    const yb = b.y + POLE_TOP;
    const ax = a.x + side;
    const bx = b.x + side;
    const mid = { x: (ax + bx) / 2, y: (ya + yb) / 2 - 0.55, z: (a.z + b.z) / 2 };
    for (const [x0, y0, z0, x1, y1, z1] of [
      [ax, ya, a.z, mid.x, mid.y, mid.z],
      [mid.x, mid.y, mid.z, bx, yb, b.z],
    ]) {
      const flat = Math.hypot(x1 - x0, z1 - z0);
      const w = this.add("wire", (x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), { y: (y0 + y1) / 2, sx: Math.hypot(flat, y1 - y0), tilt: Math.atan2(y1 - y0, flat) })!;
      (a.with ??= []).push(w);
      (b.with ??= []).push(w);
    }
  }

  /** A roofless house: broken walls on four sides, an end still standing, a chimney, snow inside. */
  private house(x: number, z: number, yaw: number, w: number, d: number, rnd: () => number) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const put = (kind: PieceKind, lx: number, lz: number, a = 0, o: Partial<Pick<Piece, "sx" | "sy" | "tilt">> = {}) =>
      this.add(kind, x + lx * c + lz * s, z - lx * s + lz * c, yaw + a, o);
    const hw = w / 2;
    const hd = d / 2;
    const n = Math.round(w / 2.4);
    const tall = rnd() < 0.5 ? -1 : 1; // the end that still stands
    const height = (): PieceKind | null => {
      const r = rnd();
      return r < 0.12 ? null : r < 0.45 ? "wallLow" : r < 0.78 ? "wallMid" : "wallHigh";
    };
    const door = Math.floor(rnd() * n);
    for (let i = 0; i < n; i++) {
      const lx = -hw + 2.4 * (i + 0.5);
      const back = height();
      if (back) put(back, lx, -hd, rnd() < 0.5 ? 0 : Math.PI);
      const front = i === door ? null : rnd() < 0.6 ? "wallLow" : height();
      if (front) put(front, lx, hd, rnd() < 0.5 ? 0 : Math.PI);
    }
    // The ends.
    put("gable", tall * hw, 0, Math.PI / 2, { sx: (d + 0.4) / 3.4 });
    if (rnd() < 0.55) put("roof", tall * (hw - 1.6), 0, tall > 0 ? 0 : Math.PI);
    for (const lz of [-hd / 2, hd / 2]) {
      const k = height();
      if (k) put(k, -tall * hw, lz, Math.PI / 2, { sx: d / 2 / 2.4 });
    }
    if (rnd() < 0.7) put("chimney", -tall * (hw - 0.65), 0, (-tall * Math.PI) / 2);
    put("beams", tall * 0.9, 0.2, rnd() * 2);
    put("heap", -tall * (hw - 2.2), -0.4, 0);
  }

  // ------------------------------------------------------------------ one mesh for all of it

  private matrix(p: Piece, out: THREE.Matrix4): THREE.Matrix4 {
    const fall = PIECES[p.kind].fall;
    _e.set(0, p.yaw, 0, "YXZ");
    if (p.kind === "wire") _e.z = p.tilt;
    else _e.x = p.tilt;
    _q.setFromEuler(_e);
    _v.set(p.x, p.y, p.z);
    let sy = p.sy;
    if (p.down > 0) {
      const t = p.down;
      const k = t * t; // it gathers speed
      _axis.set(p.dz, 0, -p.dx); // tips its top the way it was pushed
      if (fall === "tip") {
        _q.premultiply(_q2.setFromAxisAngle(_axis, 1.46 * k));
        _v.y += 0.12 * k;
      } else if (fall === "crumble") {
        _q.premultiply(_q2.setFromAxisAngle(_axis, 0.3 * k));
        sy *= 1 - 0.74 * k; // a low heap of rubble stays
        _v.x += p.dx * 0.5 * k;
        _v.z += p.dz * 0.5 * k;
        _v.y -= 0.08 * k;
      } else sy *= 1 - k; // a wire drops out of sight
    }
    return out.compose(_v, _q, _s.set(p.sx, p.kind === "wire" && p.down >= 1 ? 0 : sy, p.kind === "wire" && p.down >= 1 ? 0 : p.sz));
  }

  private buildVillage() {
    let nf = 0;
    let nh = 0;
    let fi = 0;
    let hi = 0;
    for (const p of this.pieces) {
      let g = this.kinds.get(p.kind);
      if (!g) this.kinds.set(p.kind, (g = mergeParts(banked(p.kind))));
      p.fill = nf;
      p.hull = nh;
      nf += g.fill.getAttribute("position").count;
      nh += g.hull?.getAttribute("position").count ?? 0;
      fi += g.fill.index!.count;
      hi += g.hull?.index!.count ?? 0;
    }
    const make = (nv: number, ni: number, color: boolean) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      if (color) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(ni), 1));
      return g;
    };
    this.fill = make(nf, fi, true);
    this.hull = make(nh, hi, false);
    let kf = 0;
    let kh = 0;
    const indices = (into: THREE.BufferGeometry, from: THREE.BufferGeometry, base: number, k: number) => {
      const out = into.index!.array as Uint32Array;
      const src = from.index!.array;
      for (let i = 0; i < src.length; i++) out[k + i] = src[i] + base;
      return k + src.length;
    };
    for (const p of this.pieces) {
      const g = this.kinds.get(p.kind)!;
      (this.fill.getAttribute("color").array as Float32Array).set(g.fill.getAttribute("color").array as Float32Array, p.fill * 3);
      kf = indices(this.fill, g.fill, p.fill, kf);
      if (g.hull) kh = indices(this.hull, g.hull, p.hull, kh);
      this.place(p);
    }
    this.fill.computeBoundingSphere();
    this.hull.computeBoundingSphere();
    this.village = new THREE.Group();
    const body = new THREE.Mesh(this.fill, toonMat({ vertexColors: true, surface: "built" }));
    const line = new THREE.Mesh(this.hull, outlineMat(OUTLINE.prop));
    line.renderOrder = 1;
    body.matrixAutoUpdate = line.matrixAutoUpdate = false;
    this.village.add(body, line);
    this.group.add(this.village);
    // For the trucks: which pieces stand in which 8 m square.
    for (const p of this.pieces) {
      if (PIECES[p.kind].hit <= 0) continue;
      const k = key(p.x, p.z);
      (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(p);
    }
  }

  /** Write one piece into the merged buffers where it is now. */
  private place(p: Piece) {
    const g = this.kinds.get(p.kind)!;
    const m = this.matrix(p, _m);
    _n.getNormalMatrix(m);
    if (p.kind === "wire" && p.down >= 1) _n.identity();
    const write = (into: THREE.BufferGeometry, from: THREE.BufferGeometry, at: number) => {
      const P = into.getAttribute("position") as THREE.BufferAttribute;
      const N = into.getAttribute("normal") as THREE.BufferAttribute;
      const sp = from.getAttribute("position");
      const sn = from.getAttribute("normal");
      for (let i = 0; i < sp.count; i++) {
        _a.fromBufferAttribute(sp, i).applyMatrix4(m);
        P.setXYZ(at + i, _a.x, _a.y, _a.z);
        _a.fromBufferAttribute(sn, i).applyMatrix3(_n).normalize();
        N.setXYZ(at + i, _a.x, _a.y, _a.z);
      }
      P.addUpdateRange(at * 3, sp.count * 3);
      N.addUpdateRange(at * 3, sp.count * 3);
      P.needsUpdate = N.needsUpdate = true;
    };
    write(this.fill, g.fill, p.fill);
    if (g.hull) write(this.hull, g.hull, p.hull);
  }

  private knock(p: Piece, dx: number, dz: number) {
    if (p.hit) return;
    p.hit = true;
    p.dx = dx;
    p.dz = dz;
    this.falling.add(p);
    for (const w of p.with ?? []) this.knock(w, dx, dz);
  }

  /** Whatever a moving truck reaches gives way. */
  private collide(t: SceneryTruck) {
    const speed = t.forwardSpeed;
    if (Math.abs(speed) < 0.5) return;
    const fx = -Math.sin(t.s.yaw);
    const fz = -Math.cos(t.s.yaw);
    const sign = speed < 0 ? -1 : 1;
    // The nose (or the tail, backing up) reaches ahead of the truck's own circles, further the faster it goes.
    const ahead = sign * (1.9 + Math.abs(speed) * 0.12);
    for (const off of [-1.7 * sign, 0.4 * sign, ahead]) {
      const cx = t.s.x + fx * off;
      const cz = t.s.z + fz * off;
      for (let gz = -1; gz <= 1; gz++) {
        for (let gx = -1; gx <= 1; gx++) {
          for (const p of this.grid.get(key(cx + gx * 8, cz + gz * 8)) ?? []) {
            if (p.hit) continue;
            const spec = PIECES[p.kind];
            const r = spec.hit + 1.5;
            const lx = Math.cos(p.yaw) * spec.long * p.sx;
            const lz = -Math.sin(p.yaw) * spec.long * p.sx;
            for (const k of spec.long ? [-1, 0, 1] : [0]) {
              if ((p.x + lx * k - cx) ** 2 + (p.z + lz * k - cz) ** 2 > r * r) continue;
              this.knock(p, fx * sign, fz * sign);
              break;
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ marks on the ground

  /** Ground height on the drawn triangles (Terrain splits each 4 m quad along one diagonal). */
  private surface(x: number, z: number): number {
    const i = Math.floor(x / CELL) * CELL;
    const j = Math.floor(z / CELL) * CELL;
    const tx = (x - i) / CELL;
    const tz = (z - j) / CELL;
    const h = (a: number, b: number) => this.land.heightAt(i + a * CELL, j + b * CELL);
    if (tx + tz <= 1) return h(0, 0) * (1 - tx - tz) + h(1, 0) * tx + h(0, 1) * tz;
    return h(1, 1) * (tx + tz - 1) + h(0, 1) * (1 - tx) + h(1, 0) * (1 - tz);
  }

  private paint(houses: House[]): THREE.Mesh {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const nrm = new THREE.Vector3();
    const color = new THREE.Color();
    const tint = new THREE.Color();
    const rnd = stream(this.land.seed * 17 + 3);
    // Neighbouring triangles share their corners, so each spot's ground is looked up once.
    const spots = new Map<number, [number, number, number, number, number, number, number]>();
    const vert = (x: number, z: number, lift: number, to: number, k: number) => {
      const id = Math.round(x * 50) * 100003 + Math.round(z * 50);
      let g = spots.get(id);
      if (!g) {
        this.land.normalAt(x, z, nrm);
        this.land.colorAt(x, z, this.land.heightAt(x, z), nrm, color);
        spots.set(id, (g = [this.surface(x, z), nrm.x, nrm.y, nrm.z, color.r, color.g, color.b]));
      }
      color.setRGB(g[4], g[5], g[6]).lerp(tint.setHex(to), k);
      pos.push(x, g[0] + lift, z);
      nor.push(g[1], g[2], g[3]);
      col.push(color.r, color.g, color.b);
    };
    type Pt = readonly [number, number];
    /** A triangle, cut up until it lies close to the ground. Wound to face up. */
    const tri = (a: Pt, b: Pt, c: Pt, lift: number, to: number, k: number, depth = 0) => {
      const long = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
      if (long > 2.6 && depth < 5) {
        const ab: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const bc: Pt = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
        const ca: Pt = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
        tri(a, ab, ca, lift, to, k, depth + 1);
        tri(ab, b, bc, lift, to, k, depth + 1);
        tri(ca, bc, c, lift, to, k, depth + 1);
        tri(ab, bc, ca, lift, to, k, depth + 1);
        return;
      }
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
      for (const p of up ? [a, b, c] : [a, c, b]) vert(p[0], p[1], lift, to, k);
    };
    const poly = (pts: Pt[], lift: number, to: number, k: number) => {
      let cx = 0;
      let cz = 0;
      for (const p of pts) {
        cx += p[0] / pts.length;
        cz += p[1] / pts.length;
      }
      for (let i = 0; i < pts.length; i++) tri([cx, cz], pts[i], pts[(i + 1) % pts.length], lift, to, k);
    };
    /** A band along a line of points, `w` wide, pinched at both ends if `taper`. */
    const band = (pts: Pt[], w: number, lift: number, to: number, k: number, taper = false) => {
      const edge = pts.map((p, i): [Pt, Pt] => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const h = (w / 2) * (taper ? Math.max(0.05, Math.sin((i / (pts.length - 1)) * Math.PI)) : 1);
        const nx = (-(b[1] - a[1]) / l) * h;
        const nz = ((b[0] - a[0]) / l) * h;
        return [
          [p[0] + nx, p[1] + nz],
          [p[0] - nx, p[1] - nz],
        ];
      });
      for (let i = 0; i + 1 < edge.length; i++) {
        tri(edge[i][0], edge[i][1], edge[i + 1][0], lift, to, k);
        tri(edge[i][1], edge[i + 1][1], edge[i + 1][0], lift, to, k);
      }
    };
    const line = (x0: number, z0: number, x1: number, z1: number, step: number, wob = 0): Pt[] => {
      const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      return Array.from({ length: n + 1 }, (_, i): Pt => {
        const u = i / n;
        const s = Math.sin(u * 9 + x0) * wob * Math.sin(u * Math.PI);
        return [x0 + (x1 - x0) * u - ((z1 - z0) / l) * s, z0 + (z1 - z0) * u + ((x1 - x0) / l) * s];
      });
    };
    const blob = (x: number, z: number, r: number, stretch: number, a: number, lift: number, to: number, k: number) => {
      const n = 9;
      const pts: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const rr = r * (0.65 + rnd() * 0.55);
        const lx = Math.cos(t) * rr * stretch;
        const lz = Math.sin(t) * rr;
        pts.push([x + lx * Math.cos(a) - lz * Math.sin(a), z + lx * Math.sin(a) + lz * Math.cos(a)]);
      }
      poly(pts, lift, to, k);
    };

    const SHADE = 0x7f9bd8;
    const DEEP = 0x4f66a8;
    const EARTH = 0x5d6394;
    const WHITE = 0xffffff;

    // Wind streaks: long thin scours in the snow, with a bright lip on the windward side.
    const wx = Math.cos(WIND);
    const wz = Math.sin(WIND);
    for (let i = 0; i < 1500; i++) {
      const r = 8 + Math.sqrt(rnd()) * 232;
      const a = rnd() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const len = 3 + rnd() * rnd() * 13;
      const w = 0.3 + rnd() * 0.75;
      const dark = rnd() < 0.62;
      // Patchy: the wind has scoured some stretches and left others smooth.
      if (fbm(x / 46, z / 46, this.land.seed + 61, 2) < 0.45) continue;
      if (this.land.lakeAt(x, z) > 0.01) continue;
      const p = line(x - wx * len * 0.5, z - wz * len * 0.5, x + wx * len * 0.5, z + wz * len * 0.5, 1.6, len * 0.035);
      band(p, w, 0.06, dark ? SHADE : WHITE, dark ? 0.55 : 0.85, true);
      if (dark && w > 0.6) band(p.map((q): Pt => [q[0] + wz * w * 0.6, q[1] - wx * w * 0.6]), w * 0.55, 0.065, WHITE, 0.8, true);
    }

    // The old road: two ruts north and south, wandering once they leave the village.
    const bend = (z: number) => (z < -70 ? Math.sin((z + 70) / 38) * 4 * Math.min(1, (-z - 70) / 50) : z > 110 ? Math.sin((z - 110) / 45) * 3 : 0);
    for (const side of [-1.55, 1.55]) {
      let run: Pt[] = [];
      for (let z = -262; z <= 330; z += 2) {
        const x = side + bend(z) + Math.sin(z * 0.19 + side) * 0.14;
        // Drifted over here and there.
        if (fbm(z / 21, side, this.land.seed + 8, 2) < 0.36 || this.land.lakeAt(x, z) > 0.01) {
          if (run.length > 2) band(run, 0.85, 0.09, DEEP, 0.34);
          run = [];
        } else run.push([x, z]);
      }
      if (run.length > 2) band(run, 0.85, 0.09, DEEP, 0.34);
    }

    // The square: cobbles showing through where the wind has swept it.
    for (let row = 0; row < 17; row++) {
      for (let c = 0; c < 17; c++) {
        const x = -12.5 + c * 1.55 + (row % 2) * 0.78 + (rnd() - 0.5) * 0.3;
        const z = -27 + row * 1.35 + (rnd() - 0.5) * 0.3;
        const d = Math.hypot((x - 0) / 13, (z + 15) / 12);
        const keep = rnd();
        if (d > 1 || keep < d * 0.85 + 0.08) continue;
        blob(x, z, 0.66, 1.05, rnd() * 3, 0.07, rnd() < 0.5 ? EARTH : 0x7480ad, 0.62);
      }
    }

    // Bare frozen ground round the houses, and a trodden path from each door to the road.
    for (const h of houses) {
      const c = Math.cos(h.yaw);
      const s = Math.sin(h.yaw);
      const at = (lx: number, lz: number): Pt => [h.x + lx * c + lz * s, h.z - lx * s + lz * c];
      blob(...at(0, 0), h.d * 0.62, h.w / h.d, -h.yaw, 0.075, EARTH, 0.5);
      for (let i = 0; i < 4; i++) {
        const [x, z] = at((rnd() - 0.5) * (h.w + 6), (rnd() < 0.5 ? -1 : 1) * (h.d * 0.7 + rnd() * 2));
        blob(x, z, 0.5 + rnd() * 1.2, 1.5, -h.yaw, 0.072, EARTH, 0.42);
      }
      const door = at(0, h.d / 2 + 0.6);
      band(line(door[0], door[1], Math.sign(h.x) * 3, h.z + (rnd() - 0.5) * 8, 1.6, 1.2), 1.3, 0.082, DEEP, 0.24);
    }

    // Round the start: thin patches of crust, and trails of footprints nobody came back along.
    for (let i = 0; i < 90; i++) {
      const x = (rnd() < 0.5 ? -1 : 1) * (3.5 + rnd() * 26);
      const z = -20 + rnd() * 75;
      blob(x, z, 0.5 + rnd() * rnd() * 2.2, 1.9, WIND, 0.068 + rnd() * 0.001, rnd() < 0.7 ? SHADE : WHITE, rnd() * 0.14 + 0.12);
    }
    for (const [x0, z0, x1, z1] of [
      [-2.6, 36, -17, 16],
      [4, 21, 16, 2],
      [-3.5, 12, -12, -4],
      [7, 40, 25, 39],
      [-6, 30, -30, 29],
    ]) {
      const steps = line(x0, z0, x1, z1, 0.75, 1.4);
      for (let i = 0; i < steps.length; i++) {
        const [x, z] = steps[i];
        const side = i % 2 ? 0.2 : -0.2;
        const l = Math.hypot(x1 - x0, z1 - z0);
        blob(x - ((z1 - z0) / l) * side, z + ((x1 - x0) / l) * side, 0.17, 1.5, Math.atan2(z1 - z0, x1 - x0), 0.095, DEEP, 0.4);
      }
    }

    // Field furrows.
    for (const f of FIELDS) {
      const c = Math.cos(f.yaw);
      const s = Math.sin(f.yaw);
      for (let lz = -f.d / 2 + 1.6; lz < f.d / 2 - 0.8; lz += 2.1) {
        const a: Pt = [f.x - (f.w / 2 - 1.2) * c + lz * s, f.z + (f.w / 2 - 1.2) * s + lz * c];
        const b: Pt = [f.x + (f.w / 2 - 1.2) * c + lz * s, f.z - (f.w / 2 - 1.2) * s + lz * c];
        // Snowed over in places, so it reads as an old field and not a grid.
        const run = line(a[0], a[1], b[0], b[1], 1.8, 0.35);
        const from = Math.floor(rnd() * run.length * 0.25);
        const to = run.length - Math.floor(rnd() * run.length * 0.3);
        band(run.slice(from, to), 0.6, 0.078, SHADE, 0.45, true);
        band(run.slice(from, to).map((q): Pt => [q[0] + s * 0.55, q[1] + c * 0.55]), 0.34, 0.08, WHITE, 0.6, true);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    this.stats.paintTris = pos.length / 9;
    const mat = toonMat({ vertexColors: true, surface: "snowy" });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(g, mat);
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  // ------------------------------------------------------------------ loose things over the whole map

  private scatter(houses: House[]) {
    const land = this.land;
    const nrm = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const nearHouse = (x: number, z: number) => houses.some((h) => Math.hypot(h.x - x, h.z - z) < 8);
    /** One candidate in every `cell` square, jittered; `keep` decides how thick they lie there. */
    const sow = (seed: number, cell: number, keep: (x: number, z: number) => number, make: (rnd: () => number) => { sx: number; sy: number; sz: number; yaw: number }) => {
      const rnd = stream(land.seed * 101 + seed);
      const items: Item[] = [];
      for (let z = -700; z < 700; z += cell) {
        for (let x = -700; x < 700; x += cell) {
          const px = x + rnd() * cell;
          const pz = z + rnd() * cell;
          const r = rnd();
          const o = make(rnd);
          if (r > keep(px, pz)) continue;
          if (land.edgeAt(px, pz) < 110 || nearHouse(px, pz) || !this.clear(px, pz, 1.2)) continue;
          if (land.normalAt(px, pz, nrm).y < 0.93) continue;
          const q = new THREE.Quaternion().setFromUnitVectors(up, nrm).multiply(_q.setFromAxisAngle(up, o.yaw));
          const m = new THREE.Matrix4().compose(_v.set(px, this.surface(px, pz), pz), q, _s.set(o.sx, o.sy, o.sz));
          const c = land.colorAt(px, pz, land.heightAt(px, pz), nrm, new THREE.Color());
          items.push({ x: px, z: pz, m, c });
        }
      }
      return items;
    };
    const drifts = sow(
      1,
      15,
      (x, z) => (Math.abs(x) < 7 && z > -270 && z < 340 ? 0 : fbm(x / 80, z / 80, land.seed + 41, 2) > 0.47 ? 0.75 : 0.12),
      (rnd) => {
        const long = 3 + rnd() * rnd() * 9;
        // Across the wind (x) is the drift's length; downwind (z) its width.
        return { sx: long, sy: 0.16 + long * (0.035 + rnd() * 0.03), sz: 1.6 + long * 0.3, yaw: Math.PI / 2 - WIND + (rnd() - 0.5) * 0.3 };
      },
    );
    const any = (rnd: () => number, lo: number, hi: number) => {
      const s = lo + rnd() * rnd() * (hi - lo);
      return { sx: s, sy: s * (0.8 + rnd() * 0.4), sz: s, yaw: rnd() * Math.PI * 2 };
    };
    const onRoad = (x: number, z: number) => Math.abs(x) < 8 && z > -270 && z < 340;
    const stones = sow(2, 19, (x, z) => (onRoad(x, z) ? 0 : fbm(x / 55, z / 55, land.seed + 43, 2) > 0.52 ? 0.8 : 0.1), (rnd) => any(rnd, 0.6, 1.9));
    const shrubs = sow(3, 14, (x, z) => (onRoad(x, z) ? 0 : fbm(x / 40, z / 40, land.seed + 47, 2) > 0.55 ? 0.75 : 0.06), (rnd) => any(rnd, 0.6, 1.7));
    this.stats.drifts = drifts.length;
    this.stats.stones = stones.length;
    this.stats.shrubs = shrubs.length;

    const driftMat = toonMat({ vertexColors: true, surface: "snowy" });
    driftMat.side = THREE.DoubleSide;
    const driftMesh = new THREE.InstancedMesh(driftGeometry(), driftMat, 600);
    driftMesh.frustumCulled = false;
    driftMesh.count = 0;
    this.group.add(driftMesh);
    // Made now, so the shader is compiled with it.
    driftMesh.setColorAt(0, new THREE.Color());
    this.loose.push({
      items: drifts,
      range: 260,
      max: 600,
      set: (i, it) => {
        driftMesh.setMatrixAt(i, it.m);
        driftMesh.setColorAt(i, it.c);
      },
      done: (n) => {
        driftMesh.count = n;
        driftMesh.instanceMatrix.needsUpdate = true;
        driftMesh.instanceColor!.needsUpdate = true;
      },
    });
    const prop = (items: Item[], parts: Parameters<typeof mergeParts>[0], range: number, max: number, outline: number | false) => {
      const p = new InstancedProp(parts, max, { outline });
      this.group.add(p.group);
      this.loose.push({ items, range, max, set: (i, it) => p.setAt(i, it.m), done: (n) => ((p.count = n), p.commit()) });
    };
    prop(stones, stoneParts(), 150, 220, OUTLINE.character);
    prop(shrubs, shrubParts(), 120, 260, false);
  }

  // ------------------------------------------------------------------ per frame

  /**
   * @param cam     where the camera is (loose things are kept only round it)
   * @param trucks  the convoy: what they reach gives way
   * @param caves   the caves standing now, and a number that changes when they do
   */
  update(dt: number, cam: { x: number; z: number }, trucks: readonly SceneryTruck[], caves: readonly { x: number; z: number }[], cavesVersion: number) {
    for (const t of trucks) this.collide(t);
    // A cave that rises where something stands flattens it.
    if (cavesVersion !== this.at.caves) {
      for (const c of caves) {
        for (const p of this.pieces) if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 < 14 * 14) this.knock(p, 0, 1);
      }
    }
    for (const p of this.falling) {
      p.down = Math.min(1, p.down + dt / (PIECES[p.kind].fall === "stay" ? 0.3 : 0.45));
      this.place(p);
      if (p.down >= 1) this.falling.delete(p);
    }
    this.village.visible = Math.hypot(cam.x, cam.z) < SEEN;
    if (cavesVersion === this.at.caves && Math.hypot(cam.x - this.at.x, cam.z - this.at.z) < 16) return;
    this.at = { x: cam.x, z: cam.z, caves: cavesVersion };
    for (const l of this.loose) {
      let n = 0;
      const r2 = l.range * l.range;
      for (const it of l.items) {
        if (n >= l.max) break;
        if ((it.x - cam.x) ** 2 + (it.z - cam.z) ** 2 > r2) continue;
        // A cave that has risen here pushes the loose things aside.
        if (caves.some((c) => (c.x - it.x) ** 2 + (c.z - it.z) ** 2 < 17 * 17)) continue;
        l.set(n++, it);
      }
      l.done(n);
    }
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    for (const g of this.kinds.values()) {
      g.fill.dispose();
      g.hull?.dispose();
    }
    this.group.removeFromParent();
  }
}

interface House {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}

interface Item {
  x: number;
  z: number;
  m: THREE.Matrix4;
  /** The ground's color under it (drifts take it). */
  c: THREE.Color;
}

interface Loose {
  items: Item[];
  range: number;
  max: number;
  set(i: number, it: Item): void;
  done(n: number): void;
}

/** The old fields: middle, size and turn. */
const FIELDS = [
  { x: -58, z: 7, w: 24, d: 20, yaw: 0.12 },
  { x: 60, z: -14, w: 22, d: 24, yaw: -0.18 },
  { x: -41, z: 66, w: 28, d: 18, yaw: -0.25 },
  { x: 45, z: 74, w: 24, d: 22, yaw: 0.2 },
  { x: -54, z: -80, w: 30, d: 22, yaw: 0.3 },
  { x: 46, z: -86, w: 26, d: 24, yaw: -0.1 },
] as const;

const key = (x: number, z: number) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _a = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();


/** Cine look: snow lies banked against the foot of everything that stands, so walls grow out of the ground. */
function banked(kind: PieceKind): StaticPart[] {
  const parts = PIECES[kind].parts();
  if (!CINE || kind === "wire" || PIECES[kind].hit <= 0) return parts;
  const box = new THREE.Box3();
  const m = mergeParts(parts);
  m.fill.computeBoundingBox();
  box.copy(m.fill.boundingBox!);
  m.fill.dispose();
  m.hull?.dispose();
  const [w, d] = [box.max.x - box.min.x, box.max.z - box.min.z];
  if (Math.max(w, d) < 0.8) return parts;
  const x = (box.max.x + box.min.x) / 2;
  const z = (box.max.z + box.min.z) / 2;
  const mound = (dx: number, dz: number, rx: number, h: number, rz: number): StaticPart => ({ geo: G.ball(1, 12, 6), color: 0xe6edf8, pos: [x + dx, 0, z + dz], scale: [rx, h, rz], outline: false });
  const h = Math.min(0.42, 0.16 + (box.max.y - box.min.y) * 0.1);
  return [...parts, mound(-w * 0.1, d * 0.16, w * 0.56 + 0.3, h, d * 0.55 + 0.5), mound(w * 0.24, -d * 0.2, w * 0.36 + 0.3, h * 0.75, d * 0.5 + 0.6)];
}

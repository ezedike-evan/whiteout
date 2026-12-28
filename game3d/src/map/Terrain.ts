// The overworld terrain: a big bounded snow country, wild but not endless. A ring of high peaks closes it in,
// inside are dunes, ridges, frozen lakes, pine forests and a flat plateau in the middle where the mansion will stand.
//
// The ground is a pure function of (seed, x, z), cut into square chunks. Chunks are built once at start and
// shown or hidden by distance, so the camera can fly anywhere without any streaming.

import * as THREE from "three";
import { COLOR } from "../config";
import { G, OUTLINE, mergeParts, outlineMat, toonMat, type StaticPart } from "../render/toon";
import { CINE } from "../render/look";
import { cineRock, cineSpire, cineTree } from "./cineProps";
import { fbm, mix, ridged, smooth, stream } from "./noise";

export const MAP = {
  /** Side of the square map in meters. */
  size: 1600,
  /** Side of one chunk in meters, and quads per chunk side (4 m cells). */
  chunk: 100,
  seg: 25,
  /** The flat plateau at the middle: level height and the radius where it starts to blend into the land. */
  plateauY: 2,
  plateauR: 40,
  plateauBlend: 80,
} as const;

const HALF = MAP.size / 2;
const CHUNKS = MAP.size / MAP.chunk;
/** Grid spacing of the cached ground, the same as one terrain quad (4 m). */
const CELL = MAP.chunk / MAP.seg;
const NODES = MAP.size / CELL + 1;

export type Biome = "plateau" | "frozen lake" | "lakeshore" | "pine forest" | "snowfield" | "ridge" | "high peaks" | "rim mountains";

const c = (hex: number) => new THREE.Color(hex);
const PAL = {
  snow: c(COLOR.snow),
  snowShade: c(0xd5e3fb),
  hollow: c(0xaec6ee),
  warm: c(0xf7f1e8),
  powder: c(0xfdfeff),
  rock: c(0x6f7fb0),
  rockDark: c(0x48527f),
  peak: c(0xe9f2ff),
  ice: c(0xa9d8f5),
  iceDeep: c(COLOR.iceDeep),
};

export class Terrain {
  readonly group = new THREE.Group();
  readonly seed: number;
  /** Chunk meshes and prop batches, by chunk, for distance culling. */
  private chunks: { cx: number; cz: number; x: number; z: number; group: THREE.Group }[] = [];
  stats = { trees: 0, rocks: 0, spires: 0, verts: 0 };
  /** The ground height and lake amount at every 4 m grid node, computed once (the noise is the slow part). */
  private hGrid = new Float32Array(NODES * NODES);
  private lGrid = new Float32Array(NODES * NODES);
  /** Solid things per chunk, as flat (x, z, radius) triples: trees, boulders and spires the truck can hit. */
  private solids: number[][] = Array.from({ length: CHUNKS * CHUNKS }, () => []);

  constructor(seed = 7) {
    this.seed = seed;
    const build = performance.now();
    this.bake();
    this.timing.bake = performance.now() - build;
    const trees = new PropKit(CINE ? cineTree() : treeParts(), 0.9);
    const rocks = new PropKit(CINE ? cineRock() : rockParts(), 1.0);
    const spires = new PropKit(CINE ? cineSpire() : spireParts(), 1.0);
    for (let cz = 0; cz < CHUNKS; cz++) {
      for (let cx = 0; cx < CHUNKS; cx++) {
        const g = new THREE.Group();
        const t0 = performance.now();
        g.add(this.groundMesh(cx, cz));
        const t1 = performance.now();
        this.scatter(cx, cz, g, trees, rocks, spires);
        this.timing.ground += t1 - t0;
        this.timing.scatter += performance.now() - t1;
        const x = -HALF + (cx + 0.5) * MAP.chunk;
        const z = -HALF + (cz + 0.5) * MAP.chunk;
        this.chunks.push({ cx, cz, x, z, group: g });
        this.group.add(g);
      }
    }
    this.buildMs = performance.now() - build;
  }

  buildMs = 0;
  /** Where the build time goes, in ms (bake = noise grid, ground = meshes, scatter = props). */
  timing = { bake: 0, ground: 0, scatter: 0 };

  // ------------------------------------------------------------------ the land itself

  /** Distance to the nearest edge of the map in meters (0 at the border). */
  private edge(x: number, z: number): number {
    // A rounded square, so the ring of peaks is not a straight wall.
    const ax = Math.abs(x) / HALF;
    const az = Math.abs(z) / HALF;
    const k = Math.pow(Math.pow(ax, 4) + Math.pow(az, 4), 0.25);
    return (1 - k) * HALF;
  }

  /** Fill the height and lake grids from the noise. */
  private bake() {
    for (let j = 0; j < NODES; j++) {
      for (let i = 0; i < NODES; i++) {
        const x = -HALF + i * CELL;
        const z = -HALF + j * CELL;
        const lake = this.rawLake(x, z);
        this.lGrid[j * NODES + i] = lake;
        this.hGrid[j * NODES + i] = this.rawHeight(x, z, lake);
      }
    }
  }

  private bilerp(a: Float32Array, x: number, z: number): number {
    const fx = clampN((x + HALF) / CELL);
    const fz = clampN((z + HALF) / CELL);
    const i = Math.min(NODES - 2, Math.floor(fx));
    const j = Math.min(NODES - 2, Math.floor(fz));
    const tx = fx - i;
    const tz = fz - j;
    const k = j * NODES + i;
    const top = a[k] + (a[k + 1] - a[k]) * tx;
    const bot = a[k + NODES] + (a[k + NODES + 1] - a[k + NODES]) * tx;
    return top + (bot - top) * tz;
  }

  /** The convoy road: a strip south of the plateau kept clear of trees and rocks, where a long convoy lines up. */
  onRoad(x: number, z: number): boolean {
    return Math.abs(x) < 15 && z > -12 && z < 360;
  }

  /** Meters from (x, z) to the nearest map edge (negative outside). */
  edgeAt(x: number, z: number): number {
    return HALF - Math.max(Math.abs(x), Math.abs(z));
  }

  /** 0..1: how much of a frozen lake is here (1 = inside a lake). */
  lakeAt(x: number, z: number): number {
    return this.bilerp(this.lGrid, x, z);
  }

  /** Ground height in meters: the cached grid, interpolated. This is exactly the surface that is drawn. */
  heightAt(x: number, z: number): number {
    return this.bilerp(this.hGrid, x, z);
  }

  private rawLake(x: number, z: number): number {
    const d = Math.hypot(x, z);
    const n = fbm(x / 260 + 31, z / 260 - 17, this.seed + 5, 3);
    const away = smooth(110, 170, d) * smooth(70, 150, this.edge(x, z));
    return smooth(0.675, 0.72, n) * away;
  }

  private rawHeight(x: number, z: number, lake: number): number {
    const s = this.seed;
    const d = Math.hypot(x, z);
    // Dunes and drifts.
    let h = (fbm(x / 110, z / 110, s, 4) - 0.5) * 18 + (fbm(x / 28, z / 28, s + 9, 2) - 0.5) * 3;
    // Mountain ranges in some regions, tall ridges where a slow noise says "range".
    const range = smooth(0.5, 0.74, fbm(x / 520 + 5, z / 520 + 9, s + 3, 2));
    if (range > 0) h += range * Math.pow(ridged(x / 210, z / 210, s + 7, 4), 1.6) * 92 * smooth(110, 240, d);
    // The wall of peaks around the whole map, jagged.
    const e = this.edge(x, z);
    const wall = 1 - smooth(0, 230, e);
    if (wall > 0) h += wall * (70 + 150 * ridged(x / 150, z / 150, s + 13, 4));
    // Frozen lakes: flat, a little below the snow.
    h = mix(h, -1.2, lake);
    // The plateau in the middle.
    const pl = 1 - smooth(MAP.plateauR, MAP.plateauR + MAP.plateauBlend, d);
    h = mix(h, MAP.plateauY, pl);
    return h;
  }

  /** Surface normal (unit) at x, z by central differences. */
  normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e = CELL;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return out.set(-dx, 2 * e, -dz).normalize();
  }

  /** How well tires grip here: ice is slippery, the packed plateau is best, ordinary snow in between. */
  gripAt(x: number, z: number): number {
    const lake = this.lakeAt(x, z);
    const pl = 1 - smooth(MAP.plateauR - 4, MAP.plateauR + 20, Math.hypot(x, z));
    return mix(mix(0.55, 0.7, pl), 0.25, smooth(0.15, 0.7, lake));
  }

  /**
   * Solid circles within `r` of (x, z), pushed onto `out` as flat (x, z, radius) triples. Only the
   * circles that really overlap the disc (x, z, r) are returned.
   */
  solidsNear(x: number, z: number, r: number, out: number[]): void {
    const c0 = Math.floor((x - r + HALF) / MAP.chunk);
    const c1 = Math.floor((x + r + HALF) / MAP.chunk);
    const d0 = Math.floor((z - r + HALF) / MAP.chunk);
    const d1 = Math.floor((z + r + HALF) / MAP.chunk);
    for (let cz = Math.max(0, d0); cz <= Math.min(CHUNKS - 1, d1); cz++) {
      for (let cx = Math.max(0, c0); cx <= Math.min(CHUNKS - 1, c1); cx++) {
        const list = this.solids[cz * CHUNKS + cx];
        for (let i = 0; i < list.length; i += 3) {
          const dx = list[i] - x;
          const dz = list[i + 1] - z;
          const rr = list[i + 2] + r;
          if (dx * dx + dz * dz < rr * rr) out.push(list[i], list[i + 1], list[i + 2]);
        }
      }
    }
  }

  biomeAt(x: number, z: number): Biome {
    const d = Math.hypot(x, z);
    if (d < MAP.plateauR + 6) return "plateau";
    const lake = this.lakeAt(x, z);
    if (lake > 0.5) return "frozen lake";
    if (lake > 0.02) return "lakeshore";
    const e = this.edge(x, z);
    const h = this.heightAt(x, z);
    if (e < 150) return "rim mountains";
    if (h > 55) return "high peaks";
    if (h > 26) return "ridge";
    const forest = fbm(x / 95 + 3, z / 95 - 4, this.seed + 21, 3);
    return forest > 0.5 ? "pine forest" : "snowfield";
  }

  /** The ground's color at a spot (the scenery tints its marks on the snow from it). */
  colorAt(x: number, z: number, h: number, n: THREE.Vector3, out: THREE.Color): THREE.Color {
    const slope = 1 - n.y; // 0 flat, 1 vertical
    if (CINE) {
      // The surface shader draws drifts and rock; this only says what lies where.
      const l = this.lakeAt(x, z);
      out.setRGB(0.8, 0.84, 0.92).lerp(PAL.hollow, smooth(0.62, 0.4, fbm(x / 70, z / 70, this.seed + 2, 3)) * 0.35);
      if (l > 0.02) out.lerp(PAL.iceDeep, smooth(0.25, 0.75, l) * 0.85);
      return out;
    }
    const lake = this.lakeAt(x, z);
    const d = Math.hypot(x, z);
    // Snow in three flat tones: sunlit snow, shaded snow, deep hollows. Banded so it reads as cel shading.
    const dune = fbm(x / 70, z / 70, this.seed + 2, 3);
    const tone = dune > 0.56 ? 0 : dune > 0.44 ? 1 : 2;
    out.copy(tone === 0 ? PAL.snow : tone === 1 ? PAL.snowShade : PAL.hollow);
    // Smaller patches over the three tones, drawn out along the wind: scoured crust (bluer) and fresh powder (whiter),
    // so no stretch of snow is one flat color.
    const u = x * 0.81 + z * 0.58;
    const v = z * 0.81 - x * 0.58;
    const patch = fbm(u / 34 + 7, v / 13 - 3, this.seed + 33, 2);
    out.lerp(PAL.hollow, smooth(0.57, 0.66, patch) * 0.65);
    out.lerp(PAL.powder, smooth(0.43, 0.34, patch) * 0.8);
    // High ground goes whiter and icier.
    out.lerp(PAL.peak, smooth(30, 90, h) * 0.8);
    // Steep faces show bare rock, darker the steeper.
    const rockK = smooth(0.2, 0.42, slope);
    out.lerp(slope > 0.34 ? PAL.rockDark : PAL.rock, rockK * (1 - smooth(120, 200, h) * 0.45));
    // The lakes.
    if (lake > 0.02) out.lerp(lake > 0.6 ? PAL.ice : PAL.snowShade, smooth(0.02, 0.7, lake)).lerp(PAL.iceDeep, smooth(0.8, 1, lake) * 0.35);
    // The plateau is a touch warmer, so it reads as a place.
    out.lerp(PAL.warm, (1 - smooth(MAP.plateauR - 6, MAP.plateauR + 24, d)) * 0.4);
    return out;
  }

  private groundMesh(cx: number, cz: number): THREE.Mesh {
    const n = MAP.seg + 1;
    const pos = new Float32Array(n * n * 3);
    const nor = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const x0 = -HALF + cx * MAP.chunk;
    const z0 = -HALF + cz * MAP.chunk;
    const step = MAP.chunk / MAP.seg;
    const normal = new THREE.Vector3();
    const color = new THREE.Color();
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * step;
        const z = z0 + j * step;
        const h = this.heightAt(x, z);
        this.normalAt(x, z, normal);
        this.colorAt(x, z, h, normal, color);
        const k = (j * n + i) * 3;
        pos[k] = x;
        pos[k + 1] = h;
        pos[k + 2] = z;
        nor[k] = normal.x;
        nor[k + 1] = normal.y;
        nor[k + 2] = normal.z;
        col[k] = color.r;
        col[k + 1] = color.g;
        col[k + 2] = color.b;
      }
    }
    const idx = new Uint16Array(MAP.seg * MAP.seg * 6);
    let t = 0;
    for (let j = 0; j < MAP.seg; j++) {
      for (let i = 0; i < MAP.seg; i++) {
        const a = j * n + i;
        const b = a + 1;
        const cc = a + n;
        const d = cc + 1;
        idx[t++] = a;
        idx[t++] = cc;
        idx[t++] = b;
        idx[t++] = b;
        idx[t++] = cc;
        idx[t++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    this.stats.verts += n * n;
    const mesh = new THREE.Mesh(geo, groundMat());
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  // ------------------------------------------------------------------ things standing on it

  private scatter(cx: number, cz: number, into: THREE.Group, trees: PropKit, rocks: PropKit, spires: PropKit) {
    const rnd = stream(Math.imul(cx + 1, 73856093) ^ Math.imul(cz + 1, 19349663) ^ this.seed);
    const x0 = -HALF + cx * MAP.chunk;
    const z0 = -HALF + cz * MAP.chunk;
    const nrm = new THREE.Vector3();
    const treeAt: Placement[] = [];
    const rockAt: Placement[] = [];
    const spireAt: Placement[] = [];

    // Pines: dense in the forest belts, never on steep rock, on lakes, on the plateau or high on the peaks.
    for (let i = 0; i < 120; i++) {
      const x = x0 + rnd() * MAP.chunk;
      const z = z0 + rnd() * MAP.chunk;
      const r = rnd();
      const sc = 0.8 + rnd() * 1.1;
      const yaw = rnd() * Math.PI * 2;
      if (Math.hypot(x, z) < MAP.plateauR + 10 || this.onRoad(x, z)) continue;
      const forest = fbm(x / 95 + 3, z / 95 - 4, this.seed + 21, 3);
      if (r > smooth(0.47, 0.62, forest) * 0.9) continue;
      if (this.lakeAt(x, z) > 0.01) continue;
      const h = this.heightAt(x, z);
      if (h > 48 || this.edge(x, z) < 120) continue;
      this.normalAt(x, z, nrm);
      if (nrm.y < 0.82) continue;
      treeAt.push({ x, y: h, z, yaw, s: sc });
    }
    // Boulders, anywhere that is not a lake, more on slopes.
    for (let i = 0; i < 26; i++) {
      const x = x0 + rnd() * MAP.chunk;
      const z = z0 + rnd() * MAP.chunk;
      const r = rnd();
      const sc = 0.7 + rnd() * rnd() * 3.4;
      const yaw = rnd() * Math.PI * 2;
      if (Math.hypot(x, z) < MAP.plateauR + 4 || this.onRoad(x, z)) continue;
      if (this.lakeAt(x, z) > 0.05) continue;
      this.normalAt(x, z, nrm);
      if (r > 0.18 + (1 - nrm.y) * 2.2) continue;
      rockAt.push({ x, y: this.heightAt(x, z), z, yaw, s: sc });
    }
    // Ice spires crowd the lake shores and stand up on the high ground.
    for (let i = 0; i < 18; i++) {
      const x = x0 + rnd() * MAP.chunk;
      const z = z0 + rnd() * MAP.chunk;
      const r = rnd();
      const sc = 1.1 + rnd() * rnd() * 4.5;
      const yaw = rnd() * Math.PI * 2;
      const lake = this.lakeAt(x, z);
      const h = this.heightAt(x, z);
      const shore = lake > 0.02 && lake < 0.45 ? 0.5 : 0;
      const high = smooth(34, 70, h) * 0.4;
      if (Math.hypot(x, z) < MAP.plateauR + 10 || this.onRoad(x, z)) continue;
      if (r > shore + high) continue;
      spireAt.push({ x, y: h - 0.2, z, yaw, s: sc });
    }
    const hit = this.solids[cz * CHUNKS + cx];
    for (const t of treeAt) hit.push(t.x, t.z, 0.6 * t.s * 0.9);
    for (const r of rockAt) hit.push(r.x, r.z, 1.15 * r.s);
    for (const r of spireAt) hit.push(r.x, r.z, 0.5 * r.s);
    trees.place(treeAt, into);
    rocks.place(rockAt, into);
    spires.place(spireAt, into);
    this.stats.trees += treeAt.length;
    this.stats.rocks += rockAt.length;
    this.stats.spires += spireAt.length;
  }

  // ------------------------------------------------------------------ per-frame

  /** Show only the chunks near the camera (the fog hides the rest). Returns how many are shown. */
  cull(x: number, z: number, range: number): number {
    const reach = range + MAP.chunk * 0.75;
    let shown = 0;
    for (const ch of this.chunks) {
      const on = Math.abs(ch.x - x) < reach && Math.abs(ch.z - z) < reach && Math.hypot(ch.x - x, ch.z - z) < reach;
      if (ch.group.visible !== on) ch.group.visible = on;
      if (on) shown++;
    }
    return shown;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.userData.shared) m.geometry.dispose();
    });
    this.group.removeFromParent();
  }
}

const clampN = (v: number) => Math.max(0, Math.min(NODES - 1.0001, v));

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  s: number;
}

let groundMaterial: THREE.MeshToonMaterial | null = null;
function groundMat(): THREE.MeshToonMaterial {
  groundMaterial ??= toonMat({ vertexColors: true, surface: "snow" });
  return groundMaterial;
}

// ---------------------------------------------------------------------- prop shapes

function treeParts(): StaticPart[] {
  const pine = 0x2f6f86;
  const pineLit = 0x3f8aa0;
  const snow = COLOR.snow;
  return [
    { geo: G.cyl(0.16, 0.22, 0.9, 6), color: 0x5a4a63, pos: [0, 0.45, 0] },
    { geo: G.cone(1.25, 1.7, 7), color: pine, pos: [0, 1.35, 0] },
    { geo: G.cone(0.98, 1.5, 7), color: pineLit, pos: [0, 2.3, 0] },
    { geo: G.cone(0.7, 1.35, 7), color: pine, pos: [0, 3.2, 0] },
    { geo: G.cone(0.4, 0.85, 7), color: pineLit, pos: [0, 4.0, 0] },
    // Snow caps on the tiers.
    { geo: G.cone(0.78, 0.5, 7), color: snow, pos: [0, 4.15, 0], outline: false },
    { geo: G.cone(0.98, 0.4, 7), color: snow, pos: [0, 3.35, 0], outline: false },
    { geo: G.cone(1.18, 0.35, 7), color: snow, pos: [0, 2.5, 0], outline: false },
  ];
}

function rockParts(): StaticPart[] {
  return [
    { geo: G.ico(1, 0), color: 0x66749f, pos: [0, 0.35, 0], scale: [1.3, 0.8, 1.05], flat: true },
    { geo: G.ico(0.6, 0), color: 0x56648f, pos: [0.9, 0.12, 0.35], scale: [1, 0.7, 0.9], flat: true },
    { geo: G.ico(0.8, 0), color: COLOR.snow, pos: [0, 0.78, 0], scale: [1.0, 0.36, 0.8], flat: true, outline: false },
  ];
}

function spireParts(): StaticPart[] {
  return [
    { geo: G.cone(0.55, 3.4, 5), color: 0xa9d8f5, pos: [0, 1.6, 0], flat: true },
    { geo: G.cone(0.38, 2.2, 5), color: 0xcdeaff, pos: [0.6, 1.0, 0.25], rot: [0.0, 0.0, -0.25], flat: true },
    { geo: G.cone(0.3, 1.6, 5), color: 0x7fc0ee, pos: [-0.5, 0.7, -0.2], rot: [0.0, 0.0, 0.3], flat: true },
  ];
}

/**
 * One prop shape shared by every chunk: the geometry and materials exist once, each chunk only
 * makes a small InstancedMesh pair (fill + ink hull) over them, so frustum culling works per chunk.
 */
class PropKit {
  private fill: THREE.BufferGeometry;
  private hull: THREE.BufferGeometry | null;
  private fillMat = toonMat({ vertexColors: true, surface: "snowy" });
  private hullMat = outlineMat(OUTLINE.prop);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(parts: StaticPart[], private baseScale: number) {
    const g = mergeParts(parts);
    this.fill = g.fill;
    this.hull = g.hull;
  }

  place(list: Placement[], into: THREE.Group) {
    if (!list.length) return;
    const fill = new THREE.InstancedMesh(this.fill, this.fillMat, list.length);
    fill.userData.shared = true;
    const hull = this.hull ? new THREE.InstancedMesh(this.hull, this.hullMat, list.length) : null;
    if (hull) hull.userData.shared = true;
    list.forEach((it, i) => {
      this.q.setFromAxisAngle(this.up, it.yaw);
      const s = it.s * this.baseScale;
      this.m.compose(this.p.set(it.x, it.y, it.z), this.q, this.sc.set(s, s, s));
      fill.setMatrixAt(i, this.m);
    });
    fill.instanceMatrix.needsUpdate = true;
    fill.computeBoundingSphere();
    fill.matrixAutoUpdate = false;
    into.add(fill);
    if (hull) {
      hull.instanceMatrix = fill.instanceMatrix;
      hull.boundingSphere = fill.boundingSphere;
      hull.renderOrder = 1;
      hull.matrixAutoUpdate = false;
      into.add(hull);
    }
  }
}

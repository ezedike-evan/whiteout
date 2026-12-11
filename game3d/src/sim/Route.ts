// Route finding for the convoy: the way from where the lead truck is to a spot near a cave, around trees, boulders,
// cave rock, too-steep slopes and (if it can) frozen lakes. A* on a coarse grid, then the path is pulled straight
// wherever a truck can drive the straight line. Pure and deterministic: no random numbers, no clock, no three.js.

export interface RouteWorld {
  heightAt(x: number, z: number): number;
  lakeAt(x: number, z: number): number;
  /** Half the side of the playable square, in meters. */
  limit: number;
  /** Solid circles overlapping the disc (x, z, r), pushed on `out` as flat (x, z, radius) triples (trees, rocks, caves). */
  obstacles(x: number, z: number, r: number, out: number[]): void;
}

export const ROUTE = {
  /** Grid cell in meters. */
  cell: 6,
  /** Keep this far from any solid when pulling the path straight (the truck's body is 1.4 m from its line). */
  clearance: 3.0,
  /** Steepest slope (rise over run) a route may use. The truck climbs 20% easily and stalls near 50%. */
  maxSlope: 0.3,
  /** Frozen lakes cost this many times more than snow (the ice is slick). */
  lakeCost: 4,
} as const;

export interface Pt {
  x: number;
  z: number;
}

/** A path as a polyline, with distances along it. */
export class Polyline {
  readonly x: number[] = [];
  readonly z: number[] = [];
  /** Distance from the start to each point. */
  readonly s: number[] = [];

  constructor(points: Pt[]) {
    let d = 0;
    points.forEach((p, i) => {
      if (i > 0) d += Math.hypot(p.x - this.x[i - 1], p.z - this.z[i - 1]);
      this.x.push(p.x);
      this.z.push(p.z);
      this.s.push(d);
    });
  }

  get length(): number {
    return this.s.length ? this.s[this.s.length - 1] : 0;
  }

  get count(): number {
    return this.x.length;
  }

  /** The point `dist` meters along the path (clamped to its ends). */
  at(dist: number, out: Pt = { x: 0, z: 0 }): Pt {
    const n = this.x.length;
    if (n === 0) return out;
    if (dist <= 0 || n === 1) {
      out.x = this.x[0];
      out.z = this.z[0];
      return out;
    }
    if (dist >= this.length) {
      out.x = this.x[n - 1];
      out.z = this.z[n - 1];
      return out;
    }
    let i = 1;
    while (this.s[i] < dist) i++;
    const t = (dist - this.s[i - 1]) / Math.max(1e-6, this.s[i] - this.s[i - 1]);
    out.x = this.x[i - 1] + (this.x[i] - this.x[i - 1]) * t;
    out.z = this.z[i - 1] + (this.z[i] - this.z[i - 1]) * t;
    return out;
  }

  /**
   * The closest point on the path to (px, pz), looking only a little back from segment `from` and up to `reach` meters
   * ahead, so it never jumps to a far part of a path that doubles back. Gives the distance along the path, how far
   * off it is, and the segment to start from next time.
   */
  closest(px: number, pz: number, from = 0, reach = 60): { s: number; off: number; seg: number } {
    const n = this.x.length;
    if (n < 2) return { s: 0, off: n ? Math.hypot(px - this.x[0], pz - this.z[0]) : 0, seg: 0 };
    let best = Infinity;
    let bs = 0;
    let bseg = from;
    const first = Math.max(0, from - 1);
    for (let i = first; i < n - 1; i++) {
      if (i > from && this.s[i] > this.s[Math.min(from + 1, n - 1)] + reach) break;
      const ax = this.x[i];
      const az = this.z[i];
      const dx = this.x[i + 1] - ax;
      const dz = this.z[i + 1] - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
      const d = Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
      if (d < best) {
        best = d;
        bs = this.s[i] + Math.sqrt(l2) * t;
        bseg = i;
      }
    }
    return { s: bs, off: best, seg: bseg };
  }
}

/** A binary min-heap of (priority, node). */
class Heap {
  private p: number[] = [];
  private n: number[] = [];
  get size() {
    return this.p.length;
  }
  push(pri: number, node: number) {
    let i = this.p.length;
    this.p.push(pri);
    this.n.push(node);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.p[up] <= pri) break;
      this.p[i] = this.p[up];
      this.n[i] = this.n[up];
      i = up;
    }
    this.p[i] = pri;
    this.n[i] = node;
  }
  pop(): number {
    const top = this.n[0];
    const lp = this.p.pop()!;
    const ln = this.n.pop()!;
    const size = this.p.length;
    if (size > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && this.p[c + 1] < this.p[c]) c++;
        if (this.p[c] >= lp) break;
        this.p[i] = this.p[c];
        this.n[i] = this.n[c];
        i = c;
      }
      this.p[i] = lp;
      this.n[i] = ln;
    }
    return top;
  }
}

export interface RouteResult {
  points: Pt[];
  length: number;
  expanded: number;
  /** The spot actually reached (the wanted goal, or the nearest free spot to it). */
  goal: Pt;
}

const SCRATCH: number[] = [];

/** Is a straight line from a to b drivable: clear of solids, no steep step, and not over a lake unless allowed? */
function lineClear(w: RouteWorld, ax: number, az: number, bx: number, bz: number, clear: number, lakes: boolean): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / 2.5));
  let ph = w.heightAt(ax, az);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    SCRATCH.length = 0;
    w.obstacles(x, z, clear, SCRATCH);
    if (SCRATCH.length) return false;
    const h = w.heightAt(x, z);
    if (i > 0 && Math.abs(h - ph) / (len / steps) > ROUTE.maxSlope) return false;
    ph = h;
    if (!lakes && w.lakeAt(x, z) > 0.35) return false;
  }
  return true;
}

/**
 * Find a way from (sx, sz) to (gx, gz). Returns null when none exists. The start is always allowed (the truck may be
 * pressed against a tree); the goal moves to the nearest free spot if it is blocked.
 */
export function findRoute(w: RouteWorld, sx: number, sz: number, gx: number, gz: number): RouteResult | null {
  // First with generous room around obstacles; if the way is tight (forest), again with less.
  return search(w, sx, sz, gx, gz, 3.6) ?? search(w, sx, sz, gx, gz, 2.5);
}

function search(w: RouteWorld, sx: number, sz: number, gx: number, gz: number, room: number): RouteResult | null {
  const C = ROUTE.cell;
  const half = w.limit - 14;
  const N = Math.ceil((half * 2) / C);
  const ox = -half;
  const cellOf = (v: number) => Math.min(N - 1, Math.max(0, Math.floor((v - ox) / C)));
  const cx = (i: number) => ox + (i + 0.5) * C;
  const free = new Int8Array(N * N); // 0 unknown, 1 free, 2 blocked
  const tmp: number[] = [];
  const isFree = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= N || j >= N) return false;
    const k = j * N + i;
    if (free[k]) return free[k] === 1;
    tmp.length = 0;
    w.obstacles(cx(i), cx(j), room, tmp);
    free[k] = tmp.length === 0 ? 1 : 2;
    return free[k] === 1;
  };

  const si = cellOf(sx);
  const sj = cellOf(sz);
  // The nearest free cell to the goal, searching outward in rings.
  let gi = cellOf(gx);
  let gj = cellOf(gz);
  if (!isFree(gi, gj)) {
    let bi = -1;
    let bj = -1;
    for (let r = 1; r <= 8 && bi < 0; r++) {
      let bd = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !isFree(gi + di, gj + dj)) continue;
          const d = Math.hypot(cx(gi + di) - gx, cx(gj + dj) - gz);
          if (d < bd) {
            bd = d;
            bi = gi + di;
            bj = gj + dj;
          }
        }
      }
    }
    if (bi < 0) return null;
    gi = bi;
    gj = bj;
  }
  const goalPt = { x: cx(gi), z: cx(gj) };

  const g = new Float32Array(N * N).fill(Infinity);
  const parent = new Int32Array(N * N).fill(-1);
  const done = new Uint8Array(N * N);
  const heap = new Heap();
  const start = sj * N + si;
  const goal = gj * N + gi;
  g[start] = 0;
  const hGoal = (i: number, j: number) => {
    const dx = Math.abs(i - gi);
    const dz = Math.abs(j - gj);
    return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * C;
  };
  heap.push(hGoal(si, sj), start);
  let expanded = 0;
  const hs = new Float32Array(N * N).fill(NaN);
  const height = (i: number, j: number) => {
    const k = j * N + i;
    if (Number.isNaN(hs[k])) hs[k] = w.heightAt(cx(i), cx(j));
    return hs[k];
  };
  const MOVES: [number, number][] = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];
  while (heap.size) {
    const cur = heap.pop();
    if (done[cur]) continue;
    done[cur] = 1;
    if (cur === goal) break;
    expanded++;
    const ci = cur % N;
    const cj = (cur - ci) / N;
    const ch = height(ci, cj);
    for (const [di, dj] of MOVES) {
      const ni = ci + di;
      const nj = cj + dj;
      if (!isFree(ni, nj)) continue;
      const diag = di !== 0 && dj !== 0;
      // No cutting corners past a blocked cell.
      if (diag && (!isFree(ci + di, cj) || !isFree(ci, cj + dj))) continue;
      const k = nj * N + ni;
      if (done[k]) continue;
      const run = diag ? C * Math.SQRT2 : C;
      const slope = Math.abs(height(ni, nj) - ch) / run;
      if (slope > ROUTE.maxSlope) continue;
      const lake = w.lakeAt(cx(ni), cx(nj)) > 0.35 ? ROUTE.lakeCost : 1;
      const cost = run * (lake + slope * 4);
      const ng = g[cur] + cost;
      if (ng < g[k]) {
        g[k] = ng;
        parent[k] = cur;
        heap.push(ng + hGoal(ni, nj), k);
      }
    }
  }
  if (!done[goal]) return null;

  // Walk back from the goal.
  const cells: Pt[] = [];
  for (let k = goal; k !== -1; k = parent[k]) {
    const i = k % N;
    cells.push({ x: cx(i), z: cx((k - i) / N) });
  }
  cells.reverse();
  cells[0] = { x: sx, z: sz };

  // Pull it straight: from each anchor, jump to the farthest point the truck can drive to in a line.
  const out: Pt[] = [cells[0]];
  let a = 0;
  while (a < cells.length - 1) {
    let b = cells.length - 1;
    while (b > a + 1 && !lineClear(w, cells[a].x, cells[a].z, cells[b].x, cells[b].z, ROUTE.clearance, false)) b--;
    out.push(cells[b]);
    a = b;
  }
  // Round the corners: a truck cannot turn on the spot, and a straight-line follower cuts a sharp corner short and
  // clips whatever stands on the inside of it. Each corner is replaced by two points a little before and after it,
  // wherever that stays clear.
  let pts = out;
  for (const t of [10, 5]) pts = roundCorners(w, pts, t);
  const line = new Polyline(pts);
  return { points: pts, length: line.length, expanded, goal: goalPt };
}

function roundCorners(w: RouteWorld, pts: Pt[], reach: number): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1];
    const v = pts[i];
    const n = pts[i + 1];
    const l1 = Math.hypot(v.x - p.x, v.z - p.z);
    const l2 = Math.hypot(n.x - v.x, n.z - v.z);
    const t = Math.min(reach, l1 / 2.2, l2 / 2.2);
    const turn = Math.abs(Math.atan2(v.x - p.x, v.z - p.z) - Math.atan2(n.x - v.x, n.z - v.z));
    if (t < 1.5 || Math.min(turn, Math.PI * 2 - turn) < 0.15) {
      out.push(v);
      continue;
    }
    const a = { x: v.x - ((v.x - p.x) / l1) * t, z: v.z - ((v.z - p.z) / l1) * t };
    const b = { x: v.x + ((n.x - v.x) / l2) * t, z: v.z + ((n.z - v.z) / l2) * t };
    if (lineClear(w, a.x, a.z, b.x, b.z, ROUTE.clearance, false)) out.push(a, b);
    else out.push(v);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Outposts: the caves out on the map that a patrol goes to fight. They pop up at random places with a difficulty tier,
// a harder one (higher tier) pays more and has tougher enemies. One patrol at a time: a taken outpost cannot be entered
// by another. When one is cleared it sinks into the ground, and after a short wait a new one rises somewhere else.
//
// Pure and deterministic: all randomness comes from one seeded stream, time comes in through step(dt), nothing here
// touches three.js. The same seed and the same calls always give the same outposts.


export const OUTPOST = {
  /** How many are on the map at once. */
  count: 14,
  tiers: 5,
  /** Keep this far apart, in meters (centre to centre). */
  spacing: 130,
  /** Clear ground needed around the cave (no trees or boulders within this), and the flat-ground check radius. */
  clearRadius: 12,
  /** Stay this far from the base in the middle, and from the map's rim. */
  minFromBase: 170,
  minFromRim: 150,
  /** Seconds to rise out of the ground, to sink back, and to wait before a replacement rises. */
  rise: 4,
  sink: 4.5,
  respawnDelay: 6,
  /** Solid radius of the rock around the cave mouth, in meters. */
  solidRadius: 7.5,
} as const;

export type OutpostState = "rising" | "open" | "claimed" | "sinking";

export interface Outpost {
  id: number;
  x: number;
  z: number;
  /** The way the cave mouth faces, in radians (heading 0 = -z, like the trucks). */
  yaw: number;
  tier: number;
  state: OutpostState;
  /** Seconds in the current state. */
  t: number;
  /** Who is fighting here, when claimed. */
  by: number | null;
}

/** What the outposts need to know about the land. */
export interface OutpostWorld {
  heightAt(x: number, z: number): number;
  lakeAt(x: number, z: number): number;
  /** Distance to the map's edge in meters. */
  edgeAt(x: number, z: number): number;
  /** True on the strip kept clear for the convoy. */
  onRoad(x: number, z: number): boolean;
  /** Push solid circles that overlap the disc (x, z, r) onto `out` as flat (x, z, radius) triples. */
  solidsNear(x: number, z: number, r: number, out: number[]): void;
}

export interface OutpostsSnapshot {
  list: Outpost[];
  nextId: number;
  pending: number[];
  rng: number;
}

export class Outposts {
  readonly list: Outpost[] = [];
  /** State of the random stream (the same generator the level art uses), kept as a plain number so it can be saved. */
  private rng = 0;
  private nextId = 1;
  /** Goes up on every change (spawn, claim, release, clear, a state turning over), so drawings know when to refresh. */
  version = 0;
  /** Seconds until each replacement rises. */
  private pending: number[] = [];
  private scratch: number[] = [];

  constructor(
    private world: OutpostWorld,
    seed = 1,
    target: number = OUTPOST.count,
  ) {
    this.rng = (seed ^ 0x6f757470) >>> 0;
    // The map starts populated: everything is already standing.
    for (let i = 0; i < target; i++) {
      const o = this.spawn();
      if (o) {
        o.state = "open";
        o.t = 999;
      }
    }
  }

  private rnd(): number {
    this.rng = (this.rng + 0x6d2b79f5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Everything needed to carry on later (the map page is left for a cave fight and comes back). */
  snapshot(): OutpostsSnapshot {
    return { list: this.list.map((o) => ({ ...o })), nextId: this.nextId, pending: [...this.pending], rng: this.rng };
  }

  /** Put a saved state back. */
  restore(s: OutpostsSnapshot) {
    this.list.length = 0;
    for (const o of s.list) this.list.push({ ...o });
    this.nextId = s.nextId;
    this.pending = [...s.pending];
    this.rng = s.rng;
    this.version++;
  }

  /** The tier is drawn from weights that favour easy outposts near the base and hard ones far out. */
  private drawTier(x: number, z: number): number {
    const u = Math.hypot(x, z) / 250;
    const w: number[] = [];
    let sum = 0;
    for (let t = 1; t <= OUTPOST.tiers; t++) {
      const c = (t - 1) * 0.8;
      const v = Math.exp(-((u - c) * (u - c)) / 0.8) + 0.05;
      w.push(v);
      sum += v;
    }
    let r = this.rnd() * sum;
    for (let t = 1; t <= OUTPOST.tiers; t++) {
      r -= w[t - 1];
      if (r <= 0) return t;
    }
    return OUTPOST.tiers;
  }

  /** Is this a good place for a cave? Dry, level, in the open, away from the others, the base and the rim. */
  valid(x: number, z: number, ignoreId = -1): boolean {
    const w = this.world;
    const O = OUTPOST;
    if (Math.hypot(x, z) < O.minFromBase || w.edgeAt(x, z) < O.minFromRim || w.onRoad(x, z)) return false;
    for (const o of this.list) if (o.id !== ignoreId && Math.hypot(o.x - x, o.z - z) < O.spacing) return false;
    // Level and dry: sample the ground around the spot.
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      for (const rr of [4, 10]) {
        const px = x + Math.cos(a) * rr;
        const pz = z + Math.sin(a) * rr;
        if (w.lakeAt(px, pz) > 0.01) return false;
        const h = w.heightAt(px, pz);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    if (w.lakeAt(x, z) > 0.01 || hi - lo > 4.5) return false;
    // No trees or boulders in the way.
    this.scratch.length = 0;
    w.solidsNear(x, z, O.clearRadius, this.scratch);
    return this.scratch.length === 0;
  }

  /** Raise a new outpost at a random valid spot. Returns it, or null when no spot was found. */
  spawn(): Outpost | null {
    const lim = 800 - OUTPOST.minFromRim;
    for (let tries = 0; tries < 400; tries++) {
      const x = (this.rnd() * 2 - 1) * lim;
      const z = (this.rnd() * 2 - 1) * lim;
      // Draw the rest in a fixed order so the stream stays in step whatever the outcome.
      const yawRoll = this.rnd();
      if (!this.valid(x, z)) continue;
      const o: Outpost = {
        id: this.nextId++,
        x,
        z,
        // Face roughly toward the base, with some variety, so the mouth is easy to see when you come from home.
        yaw: Math.atan2(-(0 - x), -(0 - z)) + (yawRoll - 0.5) * 1.6,
        tier: this.drawTier(x, z),
        state: "rising",
        t: 0,
        by: null,
      };
      this.list.push(o);
      this.version++;
      return o;
    }
    return null;
  }

  get(id: number): Outpost | undefined {
    return this.list.find((o) => o.id === id);
  }

  /** Take an outpost for a patrol. False when it is not open (someone else has it, or it is rising or sinking). */
  claim(id: number, by: number): boolean {
    const o = this.get(id);
    if (!o || o.state !== "open") return false;
    o.state = "claimed";
    o.t = 0;
    o.by = by;
    this.version++;
    return true;
  }

  /** Give a claimed outpost back (the patrol turned round without clearing it). */
  release(id: number) {
    const o = this.get(id);
    if (o && o.state === "claimed") {
      o.state = "open";
      o.t = 999;
      o.by = null;
      this.version++;
    }
  }

  /** The outpost was cleared: it sinks, and a new one rises elsewhere a little later. */
  clear(id: number): boolean {
    const o = this.get(id);
    if (!o || o.state === "sinking") return false;
    o.state = "sinking";
    o.t = 0;
    o.by = null;
    this.pending.push(OUTPOST.sink + OUTPOST.respawnDelay);
    this.version++;
    return true;
  }

  step(dt: number) {
    for (const o of this.list) {
      o.t += dt;
      if (o.state === "rising" && o.t >= OUTPOST.rise) {
        o.state = "open";
        o.t = 0;
        this.version++;
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const o = this.list[i];
      if (o.state === "sinking" && o.t >= OUTPOST.sink) {
        this.list.splice(i, 1);
        this.version++;
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      this.pending[i] -= dt;
      if (this.pending[i] <= 0) {
        this.pending.splice(i, 1);
        if (!this.spawn()) this.pending.push(2); // no room right now: try again shortly
      }
    }
  }

  /** The cave's solid rock as obstacles for the trucks. */
  obstacles(x: number, z: number, r: number, out: number[]) {
    for (const o of this.list) {
      const rr = OUTPOST.solidRadius + r;
      if ((o.x - x) ** 2 + (o.z - z) ** 2 < rr * rr) out.push(o.x, o.z, OUTPOST.solidRadius);
    }
  }

  /** The closest outpost that is not sinking, with its distance. */
  nearest(x: number, z: number): { outpost: Outpost; dist: number } | null {
    let best: Outpost | null = null;
    let bd = Infinity;
    for (const o of this.list) {
      if (o.state === "sinking") continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best ? { outpost: best, dist: bd } : null;
  }
}

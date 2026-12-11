// The convoy: the player's truck in front, and one more truck for every ten soldiers behind it. Each follower
// is a real Truck (same weight, same grip, same slides), driven by a simple autopilot that follows the exact
// path the leader took ("breadcrumbs") and keeps its distance. Like Truck, this is pure and deterministic.
//
// How a follower drives:
//   - The leader drops a breadcrumb about every meter. A follower aims at a point a little ahead of itself on that trail
//     (pure pursuit), so it turns where the leader turned and does not cut corners into the trees.
//   - It measures how far along the trail it is, and speeds up or slows down to keep its slot (a fixed gap behind the truck
//     in front), a little faster or slower than the leader when it is out of place.
//   - Trucks are solid to each other, so a convoy bunching up in a turn pushes apart instead of passing through.

import { angleDiff, clamp } from "../core/math";
import { TRUCK, Truck, type TruckEnv, type TruckInput } from "./Truck";

export const CONVOY = {
  /** Soldiers carried by each truck. */
  perTruck: 10,
  /** Distance between the centers of two trucks in the line, in meters (a truck is 5.6 m long). */
  gap: 10.5,
  /** Most trucks in a convoy (the cost is mostly drawing them). */
  maxTrucks: 30,
} as const;

/** A path of points about a meter apart, with the distance along it. Old points are dropped from the far end. */
export class Trail {
  x: number[] = [];
  z: number[] = [];
  /** Distance along the path at each point, in meters, always growing. */
  s: number[] = [];
  /** How many points have been dropped, so a point's absolute index stays valid. */
  dropped = 0;

  clear() {
    this.x.length = this.z.length = this.s.length = 0;
    this.dropped = 0;
  }

  get length() {
    return this.s.length ? this.s[this.s.length - 1] : 0;
  }

  push(px: number, pz: number) {
    const n = this.x.length;
    let d = 0;
    if (n) {
      d = Math.hypot(px - this.x[n - 1], pz - this.z[n - 1]);
      if (d < 1) return;
    }
    this.x.push(px);
    this.z.push(pz);
    this.s.push((n ? this.s[n - 1] : 0) + d);
    if (this.x.length > 5000) {
      this.x.splice(0, 1500);
      this.z.splice(0, 1500);
      this.s.splice(0, 1500);
      this.dropped += 1500;
    }
  }

  /** The point `dist` meters along the path (clamped to its ends). */
  at(dist: number, out: { x: number; z: number }) {
    const n = this.s.length;
    if (!n) {
      out.x = out.z = 0;
      return out;
    }
    if (dist <= this.s[0]) {
      out.x = this.x[0];
      out.z = this.z[0];
      return out;
    }
    if (dist >= this.s[n - 1]) {
      out.x = this.x[n - 1];
      out.z = this.z[n - 1];
      return out;
    }
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.s[mid] <= dist) lo = mid;
      else hi = mid;
    }
    const t = (dist - this.s[lo]) / (this.s[hi] - this.s[lo]);
    out.x = this.x[lo] + (this.x[hi] - this.x[lo]) * t;
    out.z = this.z[lo] + (this.z[hi] - this.z[lo]) * t;
    return out;
  }

  /**
   * The point on the path closest to (px, pz), searched near the absolute index `hint` (so it costs the same however long
   * the path is). Returns the distance along the path, the new hint and how far off the path the point is.
   */
  closest(px: number, pz: number, hint: number) {
    const n = this.x.length;
    const center = clamp(hint - this.dropped, 0, n - 1);
    let best = center;
    let bd = Infinity;
    for (let i = Math.max(0, center - 30); i <= Math.min(n - 1, center + 90); i++) {
      const d = (this.x[i] - px) ** 2 + (this.z[i] - pz) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return { s: this.s[best], hint: best + this.dropped, off: Math.sqrt(bd) };
  }
}


export class Convoy {
  readonly lead = new Truck();
  readonly followers: Truck[] = [];
  readonly trail = new Trail();
  soldiers = 0;
  private hints: number[] = [];
  private tmp = { x: 0, z: 0 };
  private input: TruckInput = { throttle: 0, steer: 0, handbrake: false };

  get trucks(): number {
    return 1 + this.followers.length;
  }

  /** All trucks, leader first. */
  all(): Truck[] {
    return [this.lead, ...this.followers];
  }

  /** How many trucks carry `n` soldiers: one for every ten, and the leader is always there. */
  static trucksFor(n: number): number {
    return clamp(Math.ceil(n / CONVOY.perTruck), 1, CONVOY.maxTrucks);
  }

  /** Put the leader at (x, z) facing `yaw`, with the rest lined up behind it, standing still or rolling at `speed`. */
  reset(x: number, z: number, yaw: number, soldiers = this.soldiers, speed = 0) {
    this.lead.reset(x, z, yaw, speed);
    this.followers.length = 0;
    this.hints.length = 0;
    this.trail.clear();
    // A straight run of breadcrumbs behind the leader, long enough for the longest convoy.
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const back = CONVOY.gap * (CONVOY.maxTrucks + 1);
    for (let d = back; d >= 0; d -= 1) this.trail.push(x - fx * d, z - fz * d);
    this.soldiers = 0;
    this.setSoldiers(soldiers);
  }

  /** Change the number of soldiers; trucks are added at the back of the line or taken off it. */
  setSoldiers(n: number) {
    this.soldiers = Math.max(0, Math.round(n));
    const want = Convoy.trucksFor(this.soldiers) - 1;
    while (this.followers.length > want) {
      this.followers.pop();
      this.hints.pop();
    }
    while (this.followers.length < want) {
      const i = this.followers.length + 1;
      const t = new Truck();
      // Start in its slot on the trail, pointing along it, rolling at the leader's speed.
      const s = this.trail.length - i * CONVOY.gap;
      const here = this.trail.at(s, { x: 0, z: 0 });
      const ahead = this.trail.at(s + 3, { x: 0, z: 0 });
      const yaw = Math.atan2(-(ahead.x - here.x), -(ahead.z - here.z));
      t.reset(here.x, here.z, yaw, Math.max(0, this.lead.forwardSpeed));
      this.followers.push(t);
      this.hints.push(this.trail.dropped + Math.max(0, this.trail.x.length - 1 - Math.round(i * CONVOY.gap)));
    }
  }

  /** How far a follower is from its slot along the trail, in meters (positive = too far back). */
  gapError(i: number): number {
    const f = this.followers[i - 1];
    const c = this.trail.closest(f.s.x, f.s.z, this.hints[i - 1]);
    return this.trail.length - c.s - i * CONVOY.gap;
  }

  /** How far a follower is from the leader's path, in meters. */
  crossTrack(i: number): number {
    const f = this.followers[i - 1];
    return this.trail.closest(f.s.x, f.s.z, this.hints[i - 1]).off;
  }

  step(dt: number, leadInput: TruckInput, env: TruckEnv) {
    const all = this.all();
    this.lead.step(dt, leadInput, this.solidTo(env, all, 0));
    this.trail.push(this.lead.s.x, this.lead.s.z);
    const leadLen = this.trail.length;
    const leadSpeed = this.lead.forwardSpeed;
    // The truck just ahead of the one being driven: how far ahead along the trail, and how fast.
    let aheadS = leadLen;
    let aheadSpeed = leadSpeed;
    for (let k = 0; k < this.followers.length; k++) {
      const i = k + 1;
      const f = this.followers[k];
      const c = this.trail.closest(f.s.x, f.s.z, this.hints[k]);
      this.hints[k] = c.hint;
      const gapErr = leadLen - c.s - i * CONVOY.gap;
      const speed = f.forwardSpeed;
      // Aim at a crumb a little ahead of where this truck is on the trail, farther ahead the faster it goes.
      const look = Math.min(leadLen, c.s + 4 + 0.3 * Math.abs(speed));
      this.trail.at(look, this.tmp);
      const yawTo = Math.atan2(-(this.tmp.x - f.s.x), -(this.tmp.z - f.s.z));
      const err = angleDiff(f.s.yaw, yawTo); // positive: the aim point is to the left
      const inp = this.input;
      inp.steer = clamp(-err * 2.2, -1, 1);
      // Speed: the leader's, nudged up when behind the slot and down when crowding it. Stand still behind a stopped or reversing leader.
      // Catching up is gentle (a few m/s over the leader at most), because a heavy truck that rushes a bend runs wide.
      let want = leadSpeed > 0.3 ? leadSpeed + clamp(0.35 * gapErr, -leadSpeed, 2.5) : Math.max(0, 0.45 * gapErr);
      // Slow down for a tight bend ahead: the most sideways force the tires can give sets the speed it can be taken at.
      const a = this.trail.at(c.s + 2, this.tmp);
      const ax = a.x;
      const az = a.z;
      const b = this.trail.at(c.s + 10, this.tmp);
      const bx = b.x;
      const bz = b.z;
      const d = this.trail.at(c.s + 18, this.tmp);
      const bend = Math.abs(angleDiff(Math.atan2(bz - az, bx - ax), Math.atan2(d.z - bz, d.x - bx)));
      if (bend > 0.016) want = Math.min(want, Math.sqrt((0.5 * f.grip * TRUCK.g) / (bend / 8)));
      // And if it is drifting off the path anyway, ease off until it is back on it.
      want *= clamp(1 - 0.14 * (c.off - 0.8), 0.35, 1);
      // Never run up the back of the truck in front: match its speed, and brake in good time when it is close.
      const room = aheadS - c.s - 7.5;
      want = Math.min(want, Math.max(0, aheadSpeed + clamp(0.8 * room, -aheadSpeed - 3, 3)));
      aheadS = c.s;
      aheadSpeed = speed;
      want = clamp(want, 0, 24);
      inp.throttle = clamp((want - speed) * 1.1, -1, 1);
      inp.handbrake = want < 0.2 && Math.abs(speed) < 1.5;
      f.step(dt, inp, this.solidTo(env, all, i));
    }
  }

  /** `env` with the other trucks added as solid obstacles, so trucks cannot drive through each other. */
  private solidTo(env: TruckEnv, all: Truck[], self: number): TruckEnv {
    if (all.length === 1) return env;
    return {
      heightAt: env.heightAt,
      gripAt: env.gripAt,
      limit: env.limit,
      obstacles: (x, z, r, out) => {
        env.obstacles(x, z, r, out);
        for (let j = Math.max(0, self - 2); j <= Math.min(all.length - 1, self + 2); j++) {
          if (j === self) continue;
          const o = all[j];
          const fx = -Math.sin(o.s.yaw);
          const fz = -Math.cos(o.s.yaw);
          for (const off of TRUCK.circles) {
            const cx = o.s.x + fx * off;
            const cz = o.s.z + fz * off;
            const rr = TRUCK.radius + r;
            if ((cx - x) ** 2 + (cz - z) ** 2 < rr * rr) out.push(cx, cz, TRUCK.radius);
          }
        }
      },
    };
  }
}


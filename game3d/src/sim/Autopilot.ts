// The autopilot: drives the lead truck (and so the whole convoy) to a spot, by itself, along a route that goes
// around trees, rocks, cave rock and steep ground. It is the seat the Jarvis agent will sit in later: an agent
// only has to say "go to that cave" (go) or "stop" (cancel); everything else is plain, testable driving here.
//
// It reads the truck and gives back pedals and a wheel, like a player would. Pure and deterministic.

import { angleDiff, clamp } from "../core/math";
import { findRoute, Polyline, type Pt, type RouteWorld } from "./Route";
import { TRUCK, type Truck, type TruckInput } from "./Truck";

export const AUTOPILOT = {
  /** Cruise speed in m/s on open snow (about 54 km/h). */
  cruise: 15,
  /** Stop when the truck is this close to the goal, in meters. */
  arrive: 3.5,
  /** Slowest bend it will plan for, as a radius in meters. */
  minRadius: 14,
  /** Braking it plans on, m/s². */
  brake: 3.2,
  /** How long it may sit still before it reverses out and plans again, in seconds. */
  stuckAfter: 2.5,
  backUp: 1.8,
  /** After this many plans in a row that got nowhere, it gives up. */
  maxReplans: 3,
} as const;

export type AutopilotState = "idle" | "driving" | "arrived" | "stuck" | "noRoute";

export class Autopilot {
  state: AutopilotState = "idle";
  path: Polyline | null = null;
  goal: Pt | null = null;
  /** Distance driven along the path, and the segment that is closest. */
  s = 0;
  /** How far off the path the truck is, in meters. */
  off = 0;
  replans = 0;
  /** Bumped whenever a new path is made, so a drawing knows to refresh. */
  version = 0;
  /** Milliseconds the last route search took (for the tests and the overlay). */
  planMs = 0;
  private seg = 0;
  private still = 0;
  private reversing = 0;
  private world: RouteWorld | null = null;
  private tmp = { x: 0, z: 0 };
  private tmp2 = { x: 0, z: 0 };
  private out: TruckInput = { throttle: 0, steer: 0, handbrake: false };

  get driving(): boolean {
    return this.state === "driving";
  }

  /** Meters left on the path. */
  get remaining(): number {
    return this.path ? Math.max(0, this.path.length - this.s) : 0;
  }

  /** Plan a route from where the truck is to the goal and start driving it. Returns false when there is no way. */
  go(world: RouteWorld, truck: Truck, goal: Pt, now: () => number = () => 0): boolean {
    this.world = world;
    this.goal = goal;
    this.replans = 0;
    return this.plan(truck, now);
  }

  private plan(truck: Truck, now: () => number = () => 0): boolean {
    const w = this.world;
    const goal = this.goal;
    if (!w || !goal) return false;
    const t0 = now();
    const r = findRoute(w, truck.s.x, truck.s.z, goal.x, goal.z);
    this.planMs = now() - t0;
    this.still = 0;
    this.reversing = 0;
    if (!r) {
      this.path = null;
      this.state = "noRoute";
      this.version++;
      return false;
    }
    this.path = new Polyline(r.points);
    this.s = 0;
    this.seg = 0;
    this.off = 0;
    this.state = "driving";
    this.version++;
    return true;
  }

  /** Let go of the wheel. */
  cancel() {
    this.state = "idle";
    this.path = null;
    this.goal = null;
    this.version++;
  }

  /**
   * One step. `convoyStretch` is how far the worst follower is behind its place, in meters: past a few meters the
   * lead eases off so the line stays together instead of stringing out over the whole map.
   */
  step(dt: number, truck: Truck, convoyStretch = 0): TruckInput {
    const o = this.out;
    o.throttle = 0;
    o.steer = 0;
    o.handbrake = false;
    if (this.state === "arrived") {
      o.throttle = -clamp(truck.forwardSpeed * 0.8, 0, 1);
      o.handbrake = Math.abs(truck.forwardSpeed) < 1.5;
      return o;
    }
    if (this.state !== "driving" || !this.path) {
      o.handbrake = this.state !== "idle" && Math.abs(truck.forwardSpeed) < 1.5;
      return o;
    }
    const path = this.path;
    const speed = truck.forwardSpeed;
    const c = path.closest(truck.s.x, truck.s.z, this.seg);
    this.seg = c.seg;
    this.s = Math.max(this.s, c.s);
    this.off = c.off;
    const total = path.length;
    const left = total - this.s;
    const goal = this.goal!;
    if (left < AUTOPILOT.arrive || Math.hypot(goal.x - truck.s.x, goal.z - truck.s.z) < AUTOPILOT.arrive) {
      this.state = "arrived";
      this.version++;
      return this.step(dt, truck);
    }

    // Backing out of a spot it is stuck in: straight back for a moment, then plan again from where it ends up.
    if (this.reversing > 0) {
      this.reversing -= dt;
      o.throttle = -1;
      if (this.reversing <= 0 && !this.nextPlan(truck)) return o;
      return o;
    }

    // Steering: pure pursuit toward a point ahead on the path, farther ahead the faster it goes.
    const look = Math.min(total, this.s + 5 + 0.4 * Math.abs(speed));
    const aim = path.at(look, this.tmp);
    const yawTo = Math.atan2(-(aim.x - truck.s.x), -(aim.z - truck.s.z));
    const err = angleDiff(truck.s.yaw, yawTo); // positive: the aim point is to the left
    o.steer = clamp(-err * 2.2, -1, 1);

    // Speed: cruise, less for bends ahead (brake early enough), less near the goal, less when the convoy is stretched.
    const g = TRUCK.g * clamp(truck.grip, 0.2, 0.8);
    let want: number = AUTOPILOT.cruise * clamp(truck.grip / 0.55, 0.5, 1);
    for (let d = 0; d <= 60; d += 5) {
      const p0 = path.at(this.s + d - 5, this.tmp);
      const x0 = p0.x;
      const z0 = p0.z;
      const p1 = path.at(this.s + d, this.tmp2);
      const x1 = p1.x;
      const z1 = p1.z;
      const p2 = path.at(this.s + d + 5, this.tmp);
      const bend = Math.abs(angleDiff(Math.atan2(z1 - z0, x1 - x0), Math.atan2(p2.z - z1, p2.x - x1)));
      if (bend < 0.02) continue;
      const curvature = Math.min(bend / 5, 1 / AUTOPILOT.minRadius);
      const vBend = Math.sqrt((0.5 * g) / curvature);
      want = Math.min(want, Math.sqrt(vBend * vBend + 2 * AUTOPILOT.brake * Math.max(0, d - 2)));
    }
    want = Math.min(want, Math.sqrt(2 * AUTOPILOT.brake * Math.max(0, left - 2)) + 2);
    want *= clamp(1 - (convoyStretch - 5) / 25, 0.25, 1);
    want *= clamp(1 - 0.12 * (c.off - 1.5), 0.4, 1);
    // Taking a bend it is already sliding through: ease off.
    want *= clamp(1 - 0.12 * (Math.abs(truck.slideSpeed) - 1.5), 0.5, 1);
    o.throttle = clamp((want - speed) * 1.1, -1, 1);

    // Stuck: wants to go, but is not moving.
    if (want > 2 && Math.abs(speed) < 0.4) this.still += dt;
    else this.still = Math.max(0, this.still - dt * 2);
    if (this.still > AUTOPILOT.stuckAfter) {
      this.still = 0;
      this.reversing = AUTOPILOT.backUp;
    }
    return o;
  }

  /** Plan again after backing out; give up after a few tries. */
  private nextPlan(truck: Truck): boolean {
    this.replans++;
    if (this.replans > AUTOPILOT.maxReplans) {
      this.state = "stuck";
      this.version++;
      return false;
    }
    const replans = this.replans;
    const ok = this.plan(truck);
    this.replans = replans;
    return ok;
  }
}

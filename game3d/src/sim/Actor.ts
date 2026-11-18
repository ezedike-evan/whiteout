// Port of game/src/entities/Actor.ts, simulation half only: position, velocity, lift, flash.
// No sprites here. Models in src/render read this state every frame.

import { m } from "../config";
import { angleDiff, clamp, lerp, type Vec } from "../core/math";
import { BOUNDS } from "../world/layout";
import type { ActorView } from "./views";
import type { World } from "./World";

/** Base for anything that walks on the ice. */
export abstract class Actor implements ActorView {
  x: number;
  z: number;
  /** Height above the ground (the 2D game's "z" lift). */
  y = 0;
  vx = 0;
  vz = 0;
  r: number;
  mass = 1;
  hp: number;
  maxHp: number;
  dead = false;
  /** Facing angle on the ground. Replaces the 2D left / right `facing` flag. Starts facing north. */
  heading = -Math.PI / 2;
  /** Seconds of white hit-flash remaining. */
  flash = 0;
  /** Color to flash while telegraphing, or null. */
  warn: number | null = null;
  sx = 1;
  sy = 1;
  bob = 0;
  solid = true;

  // State at the previous simulation step, for render interpolation.
  px: number;
  py = 0;
  pz: number;
  pHeading = -Math.PI / 2;

  constructor(
    protected world: World,
    x: number,
    z: number,
    r: number,
    hp: number,
  ) {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.r = r;
    this.hp = this.maxHp = hp;
  }

  /** Remember where we are before a simulation step. Called for every actor at the start of each tick. */
  savePrev() {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    this.pHeading = this.heading;
  }

  /** After a teleport: do not interpolate across the jump. */
  snap() {
    this.savePrev();
  }

  /** Interpolated render position between the last two steps. */
  renderX(alpha: number) {
    return lerp(this.px, this.x, alpha);
  }
  renderY(alpha: number) {
    return lerp(this.py, this.y, alpha);
  }
  renderZ(alpha: number) {
    return lerp(this.pz, this.z, alpha);
  }
  renderHeading(alpha: number) {
    return this.pHeading + angleDiff(this.pHeading, this.heading) * alpha;
  }

  /** Integrate velocity and keep inside the arena. */
  protected integrate(dt: number) {
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.x = clamp(this.x, BOUNDS.minX, BOUNDS.maxX);
    this.z = clamp(this.z, BOUNDS.minZ, BOUNDS.maxZ);
  }

  protected friction(dt: number, f: number) {
    const sp = Math.hypot(this.vx, this.vz);
    if (sp < m(1)) {
      this.vx = this.vz = 0;
      return;
    }
    const k = Math.max(0, sp - f * dt) / sp;
    this.vx *= k;
    this.vz *= k;
  }

  /** Turn toward a ground direction at `rate` radians per second (3D replacement for flipping the sprite). */
  protected faceToward(dir: Vec, dt: number, rate: number) {
    if (Math.abs(dir.x) < 1e-5 && Math.abs(dir.z) < 1e-5) return;
    const want = Math.atan2(dir.z, dir.x);
    const d = angleDiff(this.heading, want);
    const step = rate * dt;
    this.heading = Math.abs(d) <= step ? want : this.heading + Math.sign(d) * step;
  }

  /** Face a direction at once. */
  protected faceNow(dir: Vec) {
    if (Math.abs(dir.x) < 1e-5 && Math.abs(dir.z) < 1e-5) return;
    this.heading = Math.atan2(dir.z, dir.x);
  }
}

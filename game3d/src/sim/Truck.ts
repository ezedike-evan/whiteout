// The snow truck: a heavy four-wheeled vehicle on a fixed 60 Hz step. Pure math: no three.js, no clock, no
// random numbers, so a run can be replayed exactly (the same inputs give the same drive).
//
// What makes it feel heavy and real, not arcade:
//   - Engine force falls off toward top speed, so it takes about 7 seconds to reach 60 km/h.
//   - Everything is limited by grip. Snow is about 0.55 g, ice about 0.25 g, packed ground a bit more.
//   - It steers slowly, with less lock the faster it goes, and it understeers when you ask for more grip than there is.
//   - Sideways speed is only slowly killed by the tires, so it slides, and much more on ice or with the handbrake.
//   - Hills pull on it: a steep climb slows it or stops it, and it rolls back when parked on a slope it cannot hold.
//   - Trees and boulders are solid. Hitting one at speed stops the truck and reports how hard it hit.
//
// Heading 0 faces -z (the 3D convention of the rest of the game): forward = (-sin yaw, -cos yaw).

import { clamp } from "../core/math";

export const TRUCK = {
  /** Wheelbase, track width and overall size in meters. */
  wheelbase: 3.4,
  track: 2.3,
  length: 5.6,
  width: 2.5,
  /** Collision circles along the body, in meters from the center, and their radius. */
  circles: [-1.7, 0, 1.7] as readonly number[],
  radius: 1.38,
  /** Top speeds in m/s (about 21 = 76 km/h, where drag and snow resistance balance the engine). */
  vMax: 21,
  vRev: 6,
  /** The engine's power fades linearly to nothing at this speed. */
  vDrive: 28,
  /** Peak engine acceleration in m/s^2, before the traction limit. */
  engine: 4.0,
  engineRev: 2.2,
  /** Rolling resistance (m/s^2, snow is soft) and air drag (per m/s squared). */
  roll: 0.42,
  drag: 0.0012,
  /** Tire sideways stiffness (1/s): how fast sliding speed is killed. */
  lateralK: 5.2,
  g: 9.81,
} as const;

export interface TruckInput {
  /** -1 (brake / reverse) .. 1 (full throttle). */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  handbrake: boolean;
}

export interface TruckEnv {
  heightAt(x: number, z: number): number;
  /** Tire grip, about 0.25 (ice) .. 0.7 (packed snow). */
  gripAt(x: number, z: number): number;
  /** Half the side of the playable square, in meters. */
  limit: number;
  /** Push solid circles (x, z, radius) that overlap the disc (x, z, r) onto `out` as flat triples. */
  obstacles(x: number, z: number, r: number, out: number[]): void;
}

export interface TruckState {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  /** Front wheel angle in radians, positive = right. */
  steerAngle: number;
  /** Smoothed pedal, -1..1. */
  pedal: number;
  /** Seconds simulated. */
  t: number;
}

export class Truck {
  s: TruckState = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, yawRate: 0, steerAngle: 0, pedal: 0, t: 0 };
  /** Last step, for the view and the HUD. Read-only outside this class. */
  forwardSpeed = 0;
  slideSpeed = 0;
  grip = 0.55;
  /** Longitudinal and lateral acceleration last step (m/s^2), for body lean. */
  accelLong = 0;
  accelLat = 0;
  /** The hardest collision of the last step in m/s (0 when nothing was hit). */
  hit = 0;
  private near: number[] = [];

  reset(x: number, z: number, yawRad: number, speed = 0) {
    const s = this.s;
    s.x = x;
    s.z = z;
    s.yaw = yawRad;
    s.vx = -Math.sin(yawRad) * speed;
    s.vz = -Math.cos(yawRad) * speed;
    s.yawRate = 0;
    s.steerAngle = 0;
    s.pedal = 0;
  }

  /** Unit forward and right on the ground. */
  dirs() {
    const sin = Math.sin(this.s.yaw);
    const cos = Math.cos(this.s.yaw);
    return { fx: -sin, fz: -cos, rx: cos, rz: -sin };
  }

  step(dt: number, inp: TruckInput, env: TruckEnv) {
    const s = this.s;
    const T = TRUCK;
    const { fx, fz, rx, rz } = this.dirs();
    let vl = s.vx * fx + s.vz * fz;
    const vt = s.vx * rx + s.vz * rz;
    const grip = env.gripAt(s.x, s.z);
    this.grip = grip;
    const gripG = grip * T.g;

    // The pedal rises gently and falls fast, so the engine never snaps on.
    const want = clamp(inp.throttle, -1, 1);
    s.pedal += clamp(want - s.pedal, -4 * dt, 1.7 * dt);

    // Pull along the slope (gravity), from the ground's gradient.
    const e = 1.2;
    const gx = (env.heightAt(s.x + e, s.z) - env.heightAt(s.x - e, s.z)) / (2 * e);
    const gz = (env.heightAt(s.x, s.z + e) - env.heightAt(s.x, s.z - e)) / (2 * e);
    const k = T.g / (1 + gx * gx + gz * gz);
    const slopeX = -gx * k;
    const slopeZ = -gz * k;

    // Along the truck: engine or brakes, then resistance.
    let al = 0;
    const p = s.pedal;
    if (p > 0.02) {
      al = vl < -0.5 ? gripG * 0.85 * p : T.engine * p * Math.max(0, 1 - Math.max(0, vl) / T.vDrive);
    } else if (p < -0.02) {
      al = vl > 0.5 ? -gripG * 0.85 * -p : -T.engineRev * -p * Math.max(0, 1 - Math.max(0, -vl) / T.vRev);
    }
    al = clamp(al, -gripG * 0.9, gripG * 0.9);
    if (inp.handbrake) al -= Math.sign(vl) * Math.min(Math.abs(vl) / dt, gripG * 0.55);
    if (Math.abs(vl) > 0.05) {
      const res = T.roll + T.drag * vl * vl;
      al -= Math.sign(vl) * Math.min(res, Math.abs(vl) / dt);
    }

    // Sideways: the tires grab, up to the grip limit. A locked rear (handbrake) lets go much sooner.
    const maxLat = gripG * (inp.handbrake ? 0.34 : 0.92);
    const alat = clamp(-T.lateralK * vt, -maxLat, maxLat);

    const ax = fx * al + rx * alat + slopeX;
    const az = fz * al + rz * alat + slopeZ;
    s.vx += ax * dt;
    s.vz += az * dt;
    this.accelLong = ax * fx + az * fz;
    this.accelLat = ax * rx + az * rz;

    // Parked on a slope the brakes can hold: stay put instead of creeping.
    vl = s.vx * fx + s.vz * fz;
    if (Math.abs(p) < 0.02 && Math.hypot(s.vx, s.vz) < 0.35 && Math.hypot(slopeX, slopeZ) < gripG * 0.7) {
      s.vx = 0;
      s.vz = 0;
      vl = 0;
    }

    // Steering: the wheels turn slowly, and turn less the faster we go.
    const speed = Math.abs(vl);
    const lock = 0.42 / (1 + (speed / 9) * (speed / 9)) + 0.09;
    s.steerAngle += clamp(clamp(inp.steer, -1, 1) * lock - s.steerAngle, -1.5 * dt, 1.5 * dt);
    // Yaw grows toward the left (heading 0 is -z), so a right turn (positive steer) is a negative yaw rate.
    let yr = -(vl / T.wheelbase) * Math.tan(s.steerAngle);
    // Understeer: asking for more sideways force than the snow can give gives less turn.
    const yrMax = (gripG * 0.78) / Math.max(speed, 2);
    yr = clamp(yr, -yrMax, yrMax);
    if (inp.handbrake && speed > 4) yr *= 1.5;
    s.yawRate += clamp(yr - s.yawRate, -5 * dt, 5 * dt);
    s.yaw += s.yawRate * dt;

    s.x += s.vx * dt;
    s.z += s.vz * dt;

    // Keep inside the map.
    const lim = env.limit;
    if (s.x > lim) {
      s.x = lim;
      s.vx = Math.min(0, s.vx);
    } else if (s.x < -lim) {
      s.x = -lim;
      s.vx = Math.max(0, s.vx);
    }
    if (s.z > lim) {
      s.z = lim;
      s.vz = Math.min(0, s.vz);
    } else if (s.z < -lim) {
      s.z = -lim;
      s.vz = Math.max(0, s.vz);
    }

    this.collide(env);
    s.t += dt;
    const d = this.dirs();
    this.forwardSpeed = s.vx * d.fx + s.vz * d.fz;
    this.slideSpeed = s.vx * d.rx + s.vz * d.rz;
  }

  /** Solid trees and boulders: push the body out, and take the speed off what it hit. */
  private collide(env: TruckEnv) {
    const s = this.s;
    const T = TRUCK;
    this.hit = 0;
    for (let pass = 0; pass < 2; pass++) {
      const { fx, fz } = this.dirs();
      for (const off of T.circles) {
        this.near.length = 0;
        env.obstacles(s.x + fx * off, s.z + fz * off, T.radius, this.near);
        for (let i = 0; i < this.near.length; i += 3) {
          const ox = this.near[i];
          const oz = this.near[i + 1];
          const or = this.near[i + 2];
          // From the current position: earlier pushes in this loop moved the truck.
          const dx = s.x + fx * off - ox;
          const dz = s.z + fz * off - oz;
          const d = Math.hypot(dx, dz);
          const pen = T.radius + or - d;
          if (pen <= 0) continue;
          const nx = d > 1e-4 ? dx / d : fx;
          const nz = d > 1e-4 ? dz / d : fz;
          s.x += nx * pen;
          s.z += nz * pen;
          const vn = s.vx * nx + s.vz * nz;
          if (vn < 0) {
            // Mostly inelastic: a heavy truck does not bounce off a pine.
            const kick = -(1 + 0.08) * vn;
            s.vx += nx * kick;
            s.vz += nz * kick;
            s.yawRate *= 0.6;
            this.hit = Math.max(this.hit, -vn);
          }
        }
      }
    }
  }
}

// Lofi, the Cub and the Commander's Yeti: the game's own models, with the small walking logic the base needs.
// A walker goes from place to place and plays the model's own run and idle poses.

import * as THREE from "three";
import { placeModel, type Model } from "../../render/models/types";
import { demo as lofiDemo, LofiModel } from "../../render/models/lofi";
import { demo as cubDemo } from "../../render/models/cub";
import { C } from "./parts";

export const angDiff = (a: number, b: number) => ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

export interface Walker {
  x: number; z: number; heading: number; y: number;
  model: Model<any>; view: any; presets: Record<string, (v: any, t: number) => void>;
  moving: boolean; clock: number; scale: number; actT: number;
  mark: string;
}

function walker(model: Model<any>, view: any, presets: Walker["presets"], scale: number): Walker {
  model.root.scale.setScalar(scale);
  return { x: 0, z: 0, y: 0, heading: 0, model, view, presets, moving: false, clock: Math.random() * 9, scale, actT: 0, mark: "" };
}

export function makeLofi(scale = 1.3) {
  const d = lofiDemo();
  return walker(d.create(), d.view(), d.presets, scale);
}
export function makeCub(scale = 1.3) {
  const d = cubDemo();
  return walker(d.create(), d.view(), d.presets, scale);
}
/** The Commander: Lofi's model in gold trim (a stand-in until a Commander has its own model). */
export function makeCommander(scale = 1.3) {
  const d = lofiDemo();
  return walker(new LofiModel({ trim: C.gold, trimDk: C.goldDk }), d.view(), d.presets, scale);
}

/** Take a step toward (tx, tz); returns the distance left. */
export function stepWalk(w: Walker, tx: number, tz: number, dt: number, top: number) {
  const dx = tx - w.x;
  const dz = tz - w.z;
  const d = Math.hypot(dx, dz);
  if (d > 0.15) {
    const want = Math.atan2(dz, dx);
    w.heading += angDiff(w.heading, want) * Math.min(1, dt * 9);
    const sp = Math.min(top, d * 3);
    w.x += Math.cos(w.heading) * sp * dt;
    w.z += Math.sin(w.heading) * sp * dt;
    w.moving = true;
  } else w.moving = false;
  return d;
}

/** Pose the model for this frame (run if moving, else the named preset) and put it on the ground at `ground`. */
export function drive(w: Walker, dt: number, clock: number, preset: string, ground: number, ox = 0, oz = 0) {
  w.clock += dt;
  if (w.mark !== (w.moving ? "run" : preset)) {
    w.mark = w.moving ? "run" : preset;
    w.actT = 0;
  }
  w.actT += dt;
  const fn = w.presets[w.moving ? "run" : preset] ?? w.presets.idle;
  w.view.heading = w.heading;
  fn(w.view, w.moving ? w.clock : w.actT);
  w.view.heading = w.heading;
  w.view.x = w.x;
  w.view.z = w.z;
  w.model.update(w.view, dt, clock);
  placeModel(w.model.root, w.x + ox, ground + (w.view.y ?? 0) * w.scale, w.z + oz, w.heading);
}

/** A model that holds on a moving platform: wherever the platform goes, it stays. */
export const THREE_ = THREE;

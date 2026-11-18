// Contract between the game and every character model.
//
// The simulation owns the truth (src/sim/views.ts). A model only READS a view each frame and poses
// itself. Models never change sim state.

import type * as THREE from "three";

export interface Model<V> {
  /**
   * Add this to the scene. The game places it every frame with placeModel(): position = the actor's
   * ground point (lift already applied on y), yaw = the actor's heading. Animate only what is INSIDE
   * root (bones, child groups), never root's own position / rotation.
   */
  readonly root: THREE.Object3D;
  /**
   * Pose the model from the view.
   * @param view  live sim state (read-only for the model)
   * @param dt    render seconds since the last call (already slowed by hit-stop / slow-mo; can be 0)
   * @param time  running render clock in seconds, for cycles (breathing, bob, blink)
   */
  update(view: V, dt: number, time: number): void;
  dispose(): void;
}

/**
 * Put a model root where its actor is. Models face +Z in model space; `heading` is the sim's ground
 * angle (direction = (cos, sin) on x / z), so yaw = PI/2 - heading.
 */
export function placeModel(root: THREE.Object3D, x: number, y: number, z: number, heading: number) {
  root.position.set(x, y, z);
  root.rotation.y = Math.PI / 2 - heading;
}

/**
 * What a model file exports for the viewer (viewer.html): a factory, a mock view with idle
 * defaults, and named poses. The viewer shows them alone, as a contact sheet, or as a time strip.
 * This is also what the final art check runs through, so cover every animation state.
 */
export interface Demo<V = unknown> {
  /** Rough height in meters: sets the spacing of the contact sheet and the camera distance. */
  size: number;
  create(): Model<V>;
  /** A fresh mock view with idle defaults. Must satisfy the full view interface. */
  view(): V;
  /**
   * Named poses. Each mutates the mock view for `time` seconds since the pose began (so looping
   * and timed animations play when the viewer advances time).
   */
  presets: Record<string, (v: V, time: number) => void>;
  /** True for models that hang off the camera (first-person arms): the viewer parents root to it. */
  camera?: boolean;
}

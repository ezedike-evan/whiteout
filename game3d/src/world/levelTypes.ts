// Contract between the game and the level art (src/world/level.ts).
// Collision does NOT come from the level: it comes from src/world/layout.ts. The level must be
// drawn to match that file.

import type * as THREE from "three";

export interface Level {
  /** Everything visible that never moves with the fight: ground, rim, cliffs, pillars, gate, peaks, sky, snow. */
  root: THREE.Group;
  /**
   * Ambient animation: falling snow (keep it around the camera), drifting snow puffs, sky.
   * `dt` is real seconds (0 is allowed), `time` a running clock.
   */
  update(dt: number, time: number, camera: THREE.Camera): void;
  /**
   * The ice sealing the gate. 0 = intact, 1 = burst open. The game animates 0 -> 1 over about half a
   * second when RIMEJAW wakes, and resets it to 0 on restart.
   */
  setGateBurst(k: number): void;
  dispose(): void;
}

/** Signature of the factory exported by src/world/level.ts. */
export type CreateLevel = () => Level;

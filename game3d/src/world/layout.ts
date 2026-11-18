// Where things are on the frozen mountain pass. Shared by the sim (collision), the level art and
// the camera, so they can never disagree.
//
// Ground plane: x east (0..45), z south (0..28.125). North (small z) is the far end with the gate.

import { ARENA, m } from "../config";

export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** Where actors can stand: the 2D clamp (margin 96 px, plus 40 px more at the top / north). */
export const BOUNDS = {
  minX: ARENA.margin,
  maxX: ARENA.w - ARENA.margin,
  minZ: ARENA.margin + ARENA.topExtra,
  maxZ: ARENA.h - ARENA.margin,
} as const;

/** Arena middle. */
export const CENTER = { x: ARENA.w / 2, z: ARENA.h / 2 } as const;

/** The 8 ice pillars: 2D fractions of the arena, collision radius 44 px. They block bodies and shards. */
export const PILLAR_RADIUS = m(44); // meters (2D px / 64)
export const PILLARS: Circle[] = (
  [
    [0.27, 0.3],
    [0.73, 0.3],
    [0.27, 0.74],
    [0.73, 0.74],
    [0.1, 0.52],
    [0.9, 0.52],
    [0.5, 0.16],
    [0.5, 0.9],
  ] as const
).map(([fx, fz]) => ({ x: m(Math.round(2880 * fx)), z: m(Math.round(1800 * fz)), r: PILLAR_RADIUS }));

/** Lofi and the Cub start here (2D: center + (0, 80) and center + (-70, 120)). */
export const PLAYER_START = { x: ARENA.w / 2, z: ARENA.h / 2 + m(80) } as const;
export const CUB_START = { x: ARENA.w / 2 - m(70), z: ARENA.h / 2 + m(120) } as const;

/** RIMEJAW rises here: (w/2, 0.28h). */
export const BOSS_SPAWN = { x: ARENA.w / 2, z: m(Math.round(1800 * 0.28)) } as const;

/**
 * The edge of the pass, outside BOUNDS. From the actor clamp outward:
 *   0 .. RIM.band      low snow bank and ice boulders, nothing taller than RIM.height. This is what
 *                      makes the invisible clamp read as a real edge. The camera may float over it.
 *   RIM.band .. beyond the cliff walls (tall). The camera never goes past CAM_BOUNDS.
 */
export const RIM = { band: 2.8, height: 1.1 } as const;

/** The third-person camera is kept inside this box (and above RIM.height once outside BOUNDS). */
export const CAM_BOUNDS = {
  minX: BOUNDS.minX - 2.5,
  maxX: BOUNDS.maxX + 2.5,
  minZ: BOUNDS.minZ - 2.5,
  maxZ: BOUNDS.maxZ + 2.5,
} as const;

/** The frozen gate in the north cliff, on the arena's center line. RIMEJAW's ice. */
export const GATE = { x: ARENA.w / 2, z: BOUNDS.minZ - RIM.band - 0.6, width: 9, height: 8 } as const;

// Lofi, the player: a chibi hero in a fluffy white yeti suit. About 1.5 m tall, the head is close to
// half of that. Seen from BEHIND for most of the game, so the spiky fur outline, the blue mittens and
// feet and the tail tuft carry the read; the sleepy blue face is for the title and the close-ups.
//
// Built once into a shared blueprint (one skinned mesh + one ink hull = 2 draw calls), posed every
// frame from the PlayerView through the pose / puppet layer in yeti-parts.ts.

import type * as THREE from "three";
import { COLOR, TUNE } from "../../config";
import type { PlayerState, PlayerView, SwingPhase } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import type { Demo, Model } from "./types";
import {
  type Blob,
  P,
  PLAYER_PRESETS,
  POSE_N,
  Puppet,
  blobGeo,
  clamp01,
  damp,
  decal,
  easeIn,
  easeOut,
  fur,
  lidShape,
  mirrored,
  mixPose,
  mockPlayer,
  oval,
  pose,
  ribbon,
  smooth,
  span,
  spike,
} from "./yeti-parts";

const SNOW = COLOR.snow;
/** Suit trim (mask, mitts, boots). P1 wears blue; in 2-player mode P2 wears berry pink. */
export interface LofiPalette {
  trim: number;
  trimDk: number;
}
export const LOFI_P1: LofiPalette = { trim: COLOR.lofiBlue, trimDk: COLOR.lofiBlueDk };
export const LOFI_P2: LofiPalette = { trim: COLOR.lofiPink, trimDk: COLOR.lofiPinkDk };
let BLUE: number = LOFI_P1.trim;
let BLUE_DK: number = LOFI_P1.trimDk;
const INK = COLOR.ink;
const SHADE = COLOR.furShade;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- shape

/** Head: wide, a little flat under the middle (a jaw), so the face sits low like in the 2D art. */
const HEAD: Blob = { c: [0, 1.06, 0.02], rx: 0.385, ryUp: 0.36, ryDown: 0.29, rz: 0.36 };
/** Body: a pear, narrower than the head. */
const BODY: Blob = { c: [0, 0.46, 0], rx: 0.295, ryUp: 0.34, ryDown: 0.33, rz: 0.265, taper: 0.2 };

/** Face art heights, in the face plane (meters from the head center). */
const EYE_X = 0.104;
const EYE_Y = 0.0;
const MASK_Y = -0.03;
const MOUTH_Y = -0.137;

const SHOULDER: V3 = [0.25, 0.7, 0];
const ELBOW_Y = 0.51;
const HAND_Y = 0.27;
const HIP: V3 = [0.14, 0.33, 0];
const FOOT: V3 = [0.165, 0, 0.03];
const ANKLE: V3 = [0, 0.1, -0.02];

/**
 * [azimuth, elevation, size] of a fur spike on a ring around the head. `theta` runs round the
 * face-on outline (0 = top, + = the character's left), `back` tilts the ring toward the back.
 */
function ring(theta: number, back: number, k = 1): [number, number, number] {
  const t = theta * DEG;
  const b = back * DEG;
  const x = Math.sin(t) * Math.cos(b);
  const y = Math.cos(t) * Math.cos(b);
  const z = -Math.sin(b);
  return [Math.atan2(x, z) / DEG, Math.asin(y) / DEG, k];
}

const blueprints = new Map<LofiPalette, RigBlueprint>();

function build(palette: LofiPalette): RigBlueprint {
  BLUE = palette.trim;
  BLUE_DK = palette.trimDk;
  const rig = new Rig();
  rig.fur = { color: SNOW, length: 0.05 };
  rig.bone("body", "root", [0, 0.5, 0]);
  rig.bone("torso", "body", BODY.c);
  rig.bone("tail", "body", [0, 0.3, -0.24]);
  rig.bone("head", "body", [0, 0.8, 0]);
  rig.bone("lids", "head", [0, HEAD.c[1] + EYE_Y + 0.064, HEAD.c[2] + HEAD.rz]);
  for (const [n, s] of [["L", 1], ["R", -1]] as const) {
    rig.bone(`arm${n}`, "body", [s * SHOULDER[0], SHOULDER[1], 0]);
    rig.bone(`fore${n}`, "body", [s * SHOULDER[0], ELBOW_Y, 0]);
    rig.bone(`hand${n}`, "body", [s * SHOULDER[0], HAND_Y, 0]);
    rig.bone(`leg${n}`, "body", [s * HIP[0], HIP[1], 0]);
    rig.bone(`foot${n}`, "body", [s * FOOT[0], FOOT[1], FOOT[2]]);
  }

  // ---- body: pear blob, a zigzag hem of fur over the legs, shaggy rings above it
  rig.add(blobGeo(BODY, 18, 12), { bone: "torso", color: SNOW, pos: BODY.c });
  const hem: [number, number, number][] = [];
  for (let i = 0; i < 10; i++) hem.push([18 + i * 36, -38, i % 2 ? 1 : 1.14]);
  fur(rig, BODY, hem, { bone: "torso", color: SNOW, r: 0.086, h: 0.1, lean: [0, -0.85, 0] });
  fur(rig, BODY, [[140, -2], [-140, -2], [118, 30, 0.95], [-118, 30, 0.95], [180, 32, 1.1]], { bone: "torso", color: SNOW, r: 0.066, h: 0.088, lean: [0, -0.5, 0] });
  // fur shading marks (the three strokes of the 2D art) on the belly, and a few on the back
  const mark = (a: [number, number], b: [number, number], back = false) =>
    rig.add(ribbon(BODY, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b], 0.034, { lift: 0.006, back }), { bone: "torso", color: SHADE, pos: BODY.c, outline: false });
  mark([-0.135, -0.02], [-0.075, -0.105]);
  mark([0.07, -0.09], [0.14, 0.0]);
  mark([-0.045, 0.1], [0.02, 0.03]);
  mark([-0.13, 0.08], [-0.07, 0.0], true);
  mark([0.06, 0.02], [0.13, 0.1], true);
  mark([-0.03, -0.12], [0.04, -0.05], true);

  // ---- tail tuft: sticks up and back so it shows from the gameplay camera
  spike(rig, [0, 0.33, -0.25], [0, 0.75, -1], { bone: "tail", color: SNOW, r: 0.092, h: 0.2 });
  spike(rig, [0.075, 0.3, -0.235], [0.75, 0.3, -1], { bone: "tail", color: SNOW, r: 0.062, h: 0.12 });
  spike(rig, [-0.075, 0.3, -0.235], [-0.75, 0.3, -1], { bone: "tail", color: SNOW, r: 0.062, h: 0.12 });

  // ---- head: big blob with fur spikes round the outline and over the back
  rig.add(blobGeo(HEAD, 24, 16), { bone: "head", color: SNOW, pos: HEAD.c });
  fur(
    rig,
    HEAD,
    [
      // the face-on outline (the jagged silhouette of the 2D head)
      ring(0, 0, 1.25), ring(33, 0, 1.1), ring(-33, 0, 1.1), ring(64, 0), ring(-64, 0),
      ring(98, 0, 1.12), ring(-98, 0, 1.12), ring(129, 0), ring(-129, 0),
      // down the middle of the back (the outline seen from the side), and a forelock
      ring(0, 38, 1.1), ring(0, 76, 1.1), ring(180, 62), ring(0, -33, 0.85),
      // the quarters, for three-quarter views
      ring(52, 44), ring(-52, 44), ring(104, 48, 1.05), ring(-104, 48, 1.05), ring(150, 52, 0.95), ring(-150, 52, 0.95),
    ],
    { bone: "head", color: SNOW, r: 0.086, h: 0.108 },
  );
  // fur marks on the back of the hood
  const hmark = (a: [number, number], b: [number, number]) =>
    rig.add(ribbon(HEAD, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b], 0.034, { lift: 0.006, back: true }), { bone: "head", color: SHADE, pos: HEAD.c, outline: false });
  hmark([-0.14, 0.1], [-0.07, 0.02]);
  hmark([0.05, 0.03], [0.13, 0.12]);
  hmark([-0.04, -0.12], [0.03, -0.05]);

  // ---- face: the 2D art painted onto the head, ink underneath each shape as its outline
  const face = (shape: (readonly [number, number])[], color: number, lift: number, bone = "head", bulge = 0, rings = 2) =>
    rig.add(decal(HEAD, shape, { lift, bulge, rings }), { bone, color, pos: HEAD.c, outline: false });
  face(oval(0, MASK_Y, 0.288, 0.208, 2.7, 28), INK, 0.006, "head", 0, 3);
  face(oval(0, MASK_Y, 0.24, 0.16, 2.7, 28), BLUE, 0.013, "head", 0, 3);
  face(oval(0, MOUTH_Y, 0.172, 0.056, 2, 18), INK, 0.018);
  face(oval(0, MOUTH_Y - 0.003, 0.146, 0.033, 2, 18), BLUE_DK, 0.023);
  for (const s of [1, -1]) {
    face(oval(s * EYE_X, EYE_Y, 0.099, 0.089, 2, 18), INK, 0.018);
    face(oval(s * EYE_X, EYE_Y, 0.071, 0.061, 2, 18), SNOW, 0.022, "head", 0.006);
    face(oval(s * EYE_X + 0.012, EYE_Y - 0.026, 0.031, 0.031, 2, 10), INK, 0.033, "head", 0, 1);
    // half-closed eyelids, on their own bone: scaling it down from the top of the eye closes them
    face(lidShape(s * EYE_X, EYE_Y, 0.075, 0.064, 0, 9), BLUE, 0.039, "lids");
    face(
      [
        [s * EYE_X - 0.078, EYE_Y - 0.007],
        [s * EYE_X + 0.078, EYE_Y - 0.007],
        [s * EYE_X + 0.078, EYE_Y + 0.009],
        [s * EYE_X - 0.078, EYE_Y + 0.009],
      ],
      INK,
      0.043,
      "lids",
      0,
      1,
    );
  }

  // ---- arms (modelled hanging straight down; the puppet aims and stretches them), mittens, feet
  for (const [n, s] of [["L", 1], ["R", -1]] as const) {
    const x = s * SHOULDER[0];
    rig.add(G.capsule(0.084, 0.13, 10), { bone: `arm${n}`, color: SNOW, pos: [x, (SHOULDER[1] + ELBOW_Y) / 2, 0] });
    rig.add(G.capsule(0.08, 0.15, 10), { bone: `fore${n}`, color: SNOW, pos: [x, (ELBOW_Y + HAND_Y) / 2 + 0.02, 0] });
    spike(rig, [x + s * 0.06, ELBOW_Y - 0.02, -0.03], [s * 0.7, 0.25, -0.75], { bone: `fore${n}`, color: SNOW, r: 0.05, h: 0.075, seg: 5 });
    // mitten + thumb, and a fluffy cuff of spikes that grows with the fist
    rig.add(G.ball(0.114, 14, 10), { bone: `hand${n}`, color: BLUE, pos: [x, HAND_Y - 0.01, 0], scale: [1, 0.96, 1.08] });
    rig.add(G.ball(0.054, 8, 6), { bone: `hand${n}`, color: BLUE, pos: [x - s * 0.068, HAND_Y + 0.006, 0.064] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.5;
      spike(rig, [x + Math.cos(a) * 0.07, HAND_Y + 0.125, Math.sin(a) * 0.07], [Math.cos(a), -0.45, Math.sin(a)], { bone: `hand${n}`, color: SNOW, r: 0.042, h: 0.05, seg: 5 });
    }
    rig.add(G.capsule(0.086, 0.1, 10), { bone: `leg${n}`, color: SNOW, pos: [s * HIP[0], HIP[1] - 0.115, 0] });
    rig.add(G.ball(1, 14, 10), { bone: `foot${n}`, color: BLUE, pos: [s * FOOT[0], 0.083, FOOT[2] + 0.04], scale: [0.13, 0.083, 0.19] });
  }
  return rig.build();
}

// ---------------------------------------------------------------- key poses
// Hands: body space (relative to the body pivot) unless `model: true` (relative to the ground under
// Lofi). Feet: planted in model space unless `body: true`. +X is Lofi's left, +Z is forward.

const STAND = pose(null, {
  hands: { at: [0.41, -0.17, 0.06] },
  feet: { at: FOOT },
});

/** Low on the legs: where the dodge roll lands. */
const CROUCH = pose(STAND, {
  body: [0, -0.11, 0.02],
  lean: [0.26, 0, 0],
  torso: [1.05, 0.94],
  head: [-0.15, 0, 0],
  hands: { at: [0.38, -0.1, 0.16] },
  feet: { at: [0.2, 0, 0.02] },
});

// Light 1: left-arm swipe. Cocked back and twisted left -> the arm snaps out to full reach on the
// front-left -> sweeps flat across the front (+Z) to the right -> wraps round the body. The wide
// arc keeps the fist outside the body outline for most of the swing, so it reads from behind.
// Light 2 is the mirror image.
const L1_WIND = pose(STAND, {
  body: [0.03, -0.03, -0.06],
  lean: [-0.1, 0.7, 0],
  head: [0, -0.52, 0],
  handL: { at: [0.56, 0.22, -0.26], fist: 1.25 },
  handR: { at: [-0.22, 0.0, 0.26] },
  footL: { at: [0.2, 0, -0.08] },
  footR: { at: [-0.15, 0, 0.12] },
});
const L1_HIT = pose(STAND, {
  body: [0.03, -0.05, 0.1],
  lean: [0.16, 0.12, -0.05],
  torso: [0.96, 1.05],
  head: [-0.1, -0.12, 0],
  handL: { at: [0.82, 0.74, 0.44], model: true, fist: 1.5 },
  handR: { at: [-0.34, -0.02, -0.05] },
  footL: { at: [0.2, 0, 0.18] },
  footR: { at: [-0.18, 0, -0.12], pitch: 0.3 },
  tail: [-0.2, -0.3],
});
const L1_MID = pose(L1_HIT, {
  body: [-0.01, -0.05, 0.17],
  lean: [0.22, -0.5, 0.04],
  head: [-0.12, 0.36, 0],
  handL: { at: [0.0, 0.74, 0.95], model: true, fist: 1.5 },
  handR: { at: [-0.38, -0.04, -0.14] },
  footL: { at: [0.17, 0, 0.27] },
  footR: { at: [-0.18, 0, -0.14], pitch: 0.35 },
  tail: [-0.3, 0.4],
});
const L1_END = pose(L1_MID, {
  body: [-0.03, -0.05, 0.17],
  lean: [0.2, -1.1, 0.06],
  head: [-0.1, 0.62, 0],
  handL: { at: [-0.62, 0.68, 0.5], model: true, fist: 1.35 },
});
const L1_FOLLOW = pose(L1_MID, {
  body: [-0.03, -0.04, 0.12],
  lean: [0.14, -1.2, 0.04],
  torso: [1, 1],
  head: [-0.05, 0.7, 0],
  handL: { at: [-0.64, 0.5, 0.04], model: true, fist: 1.1 },
  handR: { at: [-0.4, -0.08, -0.1] },
});
const L2_WIND = mirrored(L1_WIND);
const L2_HIT = mirrored(L1_HIT);
const L2_MID = mirrored(L1_MID);
const L2_END = mirrored(L1_END);
const L2_FOLLOW = mirrored(L1_FOLLOW);

// Light 3, the finisher: both arms flung wide and back -> both fists smash out front, wide enough
// apart to show either side of the head from behind (the head is 0.5 m to a side with its fur, and
// the gameplay camera looks down over it), then close in.
const L3_WIND = pose(STAND, {
  body: [0, -0.1, -0.08],
  lean: [-0.22, 0, 0],
  torso: [1.07, 0.92],
  head: [0.14, 0, 0],
  hands: { at: [0.66, 0.32, -0.3], fist: 1.4, length: 1.3 },
  feet: { at: [0.21, 0, 0] },
});
const L3_HIT = pose(STAND, {
  body: [0, -0.04, 0.3],
  lean: [0.5, 0, 0],
  torso: [0.95, 1.07],
  head: [-0.45, 0, 0],
  hands: { at: [0.78, 0.74, 0.92], model: true, fist: 1.75, girth: 1.3 },
  footL: { at: [0.18, 0, 0.26] },
  footR: { at: [-0.18, 0.02, -0.2], pitch: 0.5 },
  tail: [-0.55, 0],
});
const L3_END = pose(L3_HIT, {
  body: [0, -0.05, 0.33],
  hands: { at: [0.38, 0.66, 1.2], model: true, fist: 1.7, girth: 1.3 },
});
const L3_MID = pose(L3_HIT, {
  body: [0, -0.045, 0.32],
  hands: { at: [0.62, 0.7, 1.1], model: true, fist: 1.75, girth: 1.3 },
});
const L3_FOLLOW = pose(L3_HIT, {
  body: [0, -0.09, 0.24],
  lean: [0.56, 0, 0],
  torso: [1.03, 0.97],
  hands: { at: [0.44, 0.4, 0.86], model: true, fist: 1.3, girth: 1.15 },
});

// Heavy: crouch -> both fists overhead, back arched (the sim hops) -> over the top -> ground slam.
const HV_LOAD = pose(STAND, {
  body: [0, -0.13, 0],
  lean: [0.22, 0, 0],
  torso: [1.08, 0.9],
  head: [0.2, 0, 0],
  hands: { at: [0.37, 0.3, 0.1], fist: 1.25 },
  feet: { at: [0.21, 0, 0.02] },
});
const HV_RAISED = pose(STAND, {
  body: [0, -0.02, -0.06],
  lean: [-0.36, 0, 0],
  torso: [0.94, 1.08],
  head: [0.3, 0, 0],
  hands: { at: [0.13, 0.99, -0.14], fist: 1.6, girth: 1.3, length: 2.1 },
  feet: { at: [0.19, 0.07, -0.04], pitch: 0.5 },
  tail: [0.3, 0],
});
const HV_OVER = pose(STAND, {
  body: [0, -0.04, 0.03],
  lean: [0.25, 0, 0],
  torso: [0.96, 1.05],
  head: [-0.1, 0, 0],
  hands: { at: [0.3, 0.8, 0.62], fist: 1.65, girth: 1.3, length: 1.9 },
  feet: { at: [0.21, 0.04, -0.03], pitch: 0.3 },
  tail: [-0.2, 0],
});
const HV_SLAM = pose(STAND, {
  body: [0, -0.17, 0.1],
  lean: [0.85, 0, 0],
  torso: [1.08, 0.9],
  head: [-0.55, 0, 0],
  hands: { at: [0.42, 0.14, 0.56], model: true, fist: 1.65, girth: 1.3 },
  feet: { at: [0.23, 0, -0.05] },
  tail: [-0.7, 0],
});

/** Dodge roll: curled round the knees, head pulled down into the body. The puppet spins this about the middle of the ball. */
const TUCK = pose(STAND, {
  body: [0, -0.15, 0],
  lean: [0.35, 0, 0],
  torso: [1.08, 0.88],
  head: [0.8, 0, 0],
  headY: -0.13,
  hands: { at: [0.2, -0.08, 0.3] },
  feet: { at: [0.13, -0.32, 0.2], pitch: -0.3, body: true },
  tail: [0.4, 0],
});
/** Yeti Toss: a tighter cannonball, eyes screwed shut. */
const BALL = pose(TUCK, {
  body: [0, -0.12, 0],
  lean: [0.5, 0, 0],
  torso: [1.1, 0.85],
  head: [0.95, 0, 0],
  headY: -0.16,
  lids: 2.05,
  hands: { at: [0.19, -0.08, 0.3], fist: 1.15 },
  feet: { at: [0.12, -0.3, 0.22], pitch: -0.3, body: true },
});
/** Held up by the Cub: stretched, limbs dangling, startled eyes. */
const GRABBED = pose(STAND, {
  body: [0, 0.1, -0.02],
  lean: [-0.12, 0, 0],
  head: [-0.28, 0, 0.14],
  lids: 0.3,
  hands: { at: [0.37, -0.24, 0.03] },
  feet: { at: [0.12, -0.52, 0.04], pitch: 0.9, body: true },
  tail: [0.5, 0],
});
/** Toss landing: fists into the ground, head up. */
const LAND = pose(STAND, {
  body: [0, -0.2, 0.02],
  lean: [0.55, 0, 0],
  torso: [1.1, 0.88],
  head: [-0.45, 0, 0],
  hands: { at: [0.36, 0.12, 0.42], model: true, fist: 1.45, girth: 1.15 },
  feet: { at: [0.26, 0, -0.06] },
  tail: [-0.6, 0],
});
/** Flinch straight back (the lean is turned toward the knockback in update). */
const HURT = pose(STAND, {
  body: [0, -0.03, -0.07],
  lean: [-0.4, 0, 0.1],
  head: [-0.3, 0, -0.12],
  lids: 2.05,
  handL: { at: [0.52, 0.24, 0.2] },
  handR: { at: [-0.5, 0.3, 0.16] },
  footL: { at: [0.18, 0, -0.1] },
  footR: { at: [-0.17, 0.09, 0.15], pitch: -0.45 },
  tail: [-0.4, 0],
});
/** Down: flat on the back in the snow, arms out, eyes closed. */
const DEAD = pose(STAND, {
  body: [0, -0.2, -0.52],
  lean: [-1.45, 0, 0],
  torso: [1.04, 0.97],
  head: [0.1, 0, 0.14],
  lids: 2.05,
  handL: { at: [0.63, 0.09, -0.58], model: true },
  handR: { at: [-0.6, 0.09, -0.66], model: true },
  footL: { at: [0.22, 0.1, -0.07], pitch: -1.3 },
  footR: { at: [-0.19, 0.1, -0.1], pitch: -1.45 },
});

/** The same, face down: for when the killing blow shoves Lofi forward. */
const DEAD_FRONT = pose(DEAD, {
  body: [0, -0.2, 0.52],
  lean: [1.45, 0, 0],
  head: [-0.16, 0, 0.14],
  handL: { at: [0.63, 0.09, 0.58], model: true },
  handR: { at: [-0.6, 0.09, 0.66], model: true },
  footL: { at: [0.22, 0.1, 0.07], pitch: 1.3 },
  footR: { at: [-0.19, 0.1, 0.1], pitch: 1.45 },
});

const STATE_ID: Record<PlayerState, number> = { free: 0, attack: 1, heavy: 2, dodge: 3, grabbed: 4, tossed: 5, land: 6, hurt: 7, dead: 8 };
const PHASE_ID: Record<SwingPhase, number> = { windup: 0, active: 1, recover: 2 };
const WIND = [L1_WIND, L2_WIND, L3_WIND];
const HIT = [L1_HIT, L2_HIT, L3_HIT];
const MID = [L1_MID, L2_MID, L3_MID];
const END = [L1_END, L2_END, L3_END];
const FOLLOW = [L1_FOLLOW, L2_FOLLOW, L3_FOLLOW];
const TOP = TUNE.player.speed;

// ---------------------------------------------------------------- model

export class LofiModel implements Model<PlayerView> {
  readonly root: THREE.Object3D;
  private rig: RigInstance;
  private pup: Puppet;
  /** The pose on screen, the pose it was in when the current state began, and the state's target. */
  private cur = new Float32Array(POSE_N);
  private from = new Float32Array(POSE_N);
  private tgt = new Float32Array(POSE_N);
  private code = -1;
  private lastT = 0;
  /** Smoothed velocity relative to the heading (forward, to the left), as a fraction of top speed. */
  private velF = 0;
  private velL = 0;
  private stride = 0;
  private opacity = 1;
  /** Which way the body turns and falls when it dies (latched from the knockback of the last hit). */
  private fallYaw = 0;
  private fallFront = false;

  constructor(palette: LofiPalette = LOFI_P1) {
    let blueprint = blueprints.get(palette);
    if (!blueprint) {
      blueprint = build(palette);
      blueprints.set(palette, blueprint);
    }
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
    this.pup = new Puppet(this.rig, { ankle: ANKLE, spinPivot: [0, 0.18, 0.08] });
    this.cur.set(STAND);
    this.from.set(STAND);
    this.pup.apply(this.cur);
  }

  update(v: PlayerView, dt: number, time: number) {
    const cur = this.cur;
    const tgt = this.tgt;
    const pup = this.pup;

    // Velocity relative to where the body faces: the lean and the steps follow it, so strafing and
    // backpedalling look right whatever yaw the game gives the root.
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const vf = (v.vx * ch + v.vz * sh) / TOP;
    const vl = (v.vx * sh - v.vz * ch) / TOP;
    const a = damp(12, dt);
    this.velF += (vf - this.velF) * a;
    this.velL += (vl - this.velL) * a;
    const speed = Math.hypot(this.velF, this.velL);
    this.stride += dt * (5 + 10.5 * Math.min(1.2, speed));

    // A new state (or phase, or combo step) starts from whatever pose is on screen right now.
    const swing = v.state === "attack" || v.state === "heavy";
    const combo = v.combo < 0 ? 0 : v.combo > 2 ? 2 : v.combo | 0;
    const code = STATE_ID[v.state] * 100 + (swing ? PHASE_ID[v.phase] * 10 : 0) + (v.state === "attack" ? combo : 0);
    if (code !== this.code || v.t < this.lastT - 1e-4) {
      this.from.set(cur);
      this.from[P.SPIN] -= TAU * Math.round(this.from[P.SPIN] / TAU);
      this.code = code;
      if (v.state === "dead") {
        // Fall away from the blow: onto the back if it shoved Lofi backward, onto the face if forward.
        const sp = Math.hypot(vf, vl);
        this.fallFront = sp > 0.08 && vf > 0;
        this.fallYaw = sp <= 0.08 ? 0 : this.fallFront ? Math.atan2(vl, vf) : Math.atan2(-vl, -vf);
      }
    }
    this.lastT = v.t;

    pup.spinX = 1;
    pup.spinZ = 0;
    /** How far the pose has moved from the snapshot to the state's own pose. */
    let k = 1;
    switch (v.state) {
      case "free":
        this.free(time, speed);
        k = smooth(v.t / 0.14);
        break;

      case "attack": {
        const d = TUNE.light[combo];
        if (v.phase === "windup") {
          // anticipation: reached well inside the short windup, then held
          tgt.set(WIND[combo]);
          k = easeOut(v.t / Math.min(0.04, d.windup * 0.7));
        } else if (v.phase === "active") {
          // the arm is fully out on the very first active frame, then sweeps across the front
          const r = clamp01(v.t / d.active);
          if (r < 0.5) mixPose(tgt, HIT[combo], MID[combo], r / 0.5);
          else mixPose(tgt, MID[combo], END[combo], (r - 0.5) / 0.5);
        } else {
          const r = v.t / d.recover;
          if (r < 0.34) mixPose(tgt, END[combo], FOLLOW[combo], easeOut(r / 0.34));
          else mixPose(tgt, FOLLOW[combo], STAND, smooth(span(r, 0.34, 1)));
        }
        break;
      }

      case "heavy":
        if (v.phase === "windup") {
          const w = v.t / TUNE.heavy.windup;
          if (w < 0.3) tgt.set(HV_LOAD);
          else if (w < 0.74) {
            mixPose(tgt, HV_LOAD, HV_RAISED, easeOut(span(w, 0.3, 0.55)));
            // keep winding back while it hangs in the air
            tgt[P.PITCH] -= 0.08 * span(w, 0.55, 0.74);
          } else if (w < 0.87) mixPose(tgt, HV_RAISED, HV_OVER, easeIn(span(w, 0.74, 0.87)));
          else mixPose(tgt, HV_OVER, HV_SLAM, span(w, 0.87, 1));
          k = smooth(v.t / 0.07);
        } else {
          // recover t = 0 is the impact frame: hold it, bounce, then get up
          const up = smooth(span(v.t, 0.11, TUNE.heavy.recover));
          mixPose(tgt, HV_SLAM, STAND, up);
          const bounce = Math.exp(-v.t * 22) * Math.sin(v.t * 55);
          tgt[P.BY] -= 0.03 * bounce;
          tgt[P.TP] += 0.5 * bounce;
        }
        break;

      case "dodge": {
        const d = clamp01(v.t / TUNE.player.dodgeTime);
        // The sim's roll is fast, then slows (speed * (1 - 0.65 k^2)): turn with the ground covered.
        const turned = (d - (0.65 * d * d * d) / 3) / (1 - 0.65 / 3);
        if (d < 0.76) tgt.set(TUCK);
        else mixPose(tgt, TUCK, CROUCH, smooth(span(d, 0.76, 1)));
        tgt[P.SPIN] = TAU * turned;
        tgt[P.BY] += 0.05 * Math.sin(Math.PI * d);
        // roll along the dodge direction, whichever way the body happens to face
        const df = v.dodgeDir.x * ch + v.dodgeDir.z * sh;
        const dl = v.dodgeDir.x * sh - v.dodgeDir.z * ch;
        const l = Math.hypot(df, dl);
        if (l > 0.01) {
          pup.spinX = df / l;
          pup.spinZ = -dl / l;
        }
        k = smooth(v.t / 0.05);
        break;
      }

      case "grabbed":
        tgt.set(GRABBED);
        // legs kick while it hangs
        tgt[P.FLZ] += 0.06 * Math.sin(time * 38);
        tgt[P.FRZ] -= 0.06 * Math.sin(time * 38);
        k = smooth(v.t / 0.05);
        break;

      case "tossed":
        tgt.set(BALL);
        tgt[P.SPIN] = 2 * TAU * clamp01(v.tossK);
        k = smooth(v.t / 0.06);
        break;

      case "land": {
        tgt.set(LAND);
        const bounce = Math.exp(-v.t * 24) * Math.sin(v.t * 60);
        tgt[P.BY] -= 0.03 * bounce;
        break;
      }

      case "hurt": {
        // reel away from the hit: the knockback velocity says which way
        const sp = Math.hypot(vf, vl);
        const df = sp > 0.05 ? vf / sp : -1;
        const dl = sp > 0.05 ? vl / sp : 0;
        tgt.set(HURT);
        tgt[P.PITCH] = 0.4 * df;
        tgt[P.ROLL] = -0.4 * dl + 0.1;
        tgt[P.BZ] = 0.07 * df;
        tgt[P.BX] = 0.07 * dl;
        mixPose(tgt, tgt, STAND, smooth(span(v.t, 0.12, 0.2)));
        const shake = Math.sin(v.t * 95) * 0.022 * (1 - clamp01(v.t / 0.2));
        tgt[P.BX] += shake;
        tgt[P.HR] += shake * 4;
        k = easeOut(v.t / 0.035);
        break;
      }

      case "dead": {
        tgt.set(this.fallFront ? DEAD_FRONT : DEAD);
        // a little bounce when the body hits the snow, limbs flopping after it
        const after = v.t - 0.2;
        if (after > 0) {
          const b = Math.exp(-after * 9) * Math.abs(Math.sin(after * 15));
          tgt[P.BY] += 0.05 * b;
          tgt[P.ALY] += 0.09 * b;
          tgt[P.ARY] += 0.07 * b;
          tgt[P.FLY] += 0.08 * b;
          tgt[P.FRY] += 0.06 * b;
          tgt[P.HP] -= 0.25 * b;
        }
        k = easeIn(v.t / 0.2);
        break;
      }
    }
    mixPose(cur, this.from, tgt, k);

    if (v.state === "free") {
      // the sleepy blink: lids drop shut and come back to half-mast
      const bt = time % 3.7;
      const blink = bt < 0.2 ? Math.sin((bt / 0.2) * Math.PI) : 0;
      const droop = 0.1 + 0.1 * Math.sin(time * 0.6);
      cur[P.LIDS] += droop * (1 - clamp01(speed)) + (2.05 - cur[P.LIDS]) * blink;
    }

    pup.apply(cur);
    // squash and stretch from the sim, from the ground up
    const base = this.rig.bones.root;
    base.scale.set(v.sx, v.sy, v.sx);
    base.rotation.y = v.state === "dead" ? this.fallYaw * easeOut(v.t / 0.12) : 0;
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    const op = v.blinking ? 0.45 : 1;
    if (op !== this.opacity) {
      this.opacity = op;
      this.rig.setOpacity(op);
    }
  }

  /** Idle and run, blended by speed. */
  private free(time: number, speed: number) {
    const tgt = this.tgt;
    tgt.set(STAND);
    const r = clamp01(speed);
    const idle = 1 - r;

    // idle: slow breathing, a nodding head, loose arms
    const breath = Math.sin(time * 2.2);
    tgt[P.TSY] = 1 + 0.02 * breath * idle;
    tgt[P.TSX] = 1 - 0.012 * breath * idle;
    tgt[P.HDY] = 0.008 * breath * idle;
    tgt[P.HP] = (0.07 + 0.035 * Math.sin(time * 1.1 + 0.6)) * idle;
    tgt[P.HR] = 0.03 * Math.sin(time * 0.7) * idle;
    tgt[P.ALY] += 0.01 * breath * idle;
    tgt[P.ARY] += 0.01 * breath * idle;
    tgt[P.ALZ] += 0.012 * Math.sin(time * 1.3) * idle;
    tgt[P.ARZ] += 0.012 * Math.sin(time * 1.3 + 2) * idle;
    tgt[P.TP] = 0.12 * Math.sin(time * 1.6) * idle;
    // now and then it dozes off: the head sinks, the lids close, then it jerks awake
    const doze = time % 9.4;
    if (doze > 6) {
      const nod = doze < 7.7 ? smooth((doze - 6) / 1.6) : 0;
      const wake = doze >= 7.7 && doze < 8.2 ? 1 - smooth((doze - 7.7) / 0.5) : 0;
      tgt[P.HP] += (0.3 * nod - 0.14 * wake) * idle;
      tgt[P.HDY] -= 0.012 * nod * idle;
      tgt[P.LIDS] += (0.8 * nod - 0.55 * wake) * idle;
      tgt[P.BY] += 0.015 * wake * idle;
    }
    if (r < 0.02) return;

    // run: steps go along the real direction of travel, the body leans into it
    const df = this.velF / speed;
    const dl = this.velL / speed;
    const s = Math.sin(this.stride);
    const c = Math.cos(this.stride);
    const c2 = Math.cos(2 * this.stride);
    const reach = 0.3 * r;
    const lift = 0.17 * r;
    // a foot is in the air while it travels forward (cos > 0) and kicks its sole up behind as it leaves the ground
    const kickL = Math.max(0, -s) * Math.max(0, c);
    const kickR = Math.max(0, s) * Math.max(0, -c);
    tgt[P.FLX] += dl * reach * s;
    tgt[P.FLZ] += df * reach * s;
    tgt[P.FLY] = lift * Math.max(0, c) + 0.2 * r * kickL;
    tgt[P.FLP] = r * df * (0.7 * Math.max(0, -s) + 1.4 * kickL - 0.45 * Math.max(0, s));
    tgt[P.FRX] -= dl * reach * s;
    tgt[P.FRZ] -= df * reach * s;
    tgt[P.FRY] = lift * Math.max(0, -c) + 0.2 * r * kickR;
    tgt[P.FRP] = r * df * (0.7 * Math.max(0, s) + 1.4 * kickR - 0.45 * Math.max(0, -s));

    tgt[P.BY] += r * (-0.035 + 0.05 * c2);
    tgt[P.PITCH] = 0.27 * this.velF;
    tgt[P.ROLL] = -0.22 * this.velL + 0.06 * r * s;
    tgt[P.YAW] = -0.14 * r * s * df;
    tgt[P.TSY] += 0.035 * r * Math.cos(2 * this.stride + 0.5);
    tgt[P.TSX] -= 0.02 * r * Math.cos(2 * this.stride + 0.5);

    // arms pump against the legs: the fist comes up in front, drops and trails behind
    tgt[P.ALX] -= 0.02 * r;
    tgt[P.ARX] += 0.02 * r;
    tgt[P.ALZ] += r * (0.06 - 0.33 * s * df);
    tgt[P.ARZ] += r * (0.06 + 0.33 * s * df);
    tgt[P.ALY] += r * (0.08 + 0.16 * Math.max(0, -s * df) + 0.04 * Math.max(0, s * df));
    tgt[P.ARY] += r * (0.08 + 0.16 * Math.max(0, s * df) + 0.04 * Math.max(0, -s * df));

    tgt[P.HP] += -0.55 * tgt[P.PITCH] + 0.03 * r * Math.cos(2 * this.stride + 1);
    tgt[P.HR] += -0.5 * tgt[P.ROLL];
    tgt[P.HDY] += 0.012 * r * Math.cos(2 * this.stride - 0.9);
    tgt[P.TP] = -0.45 * r + 0.3 * r * Math.sin(2 * this.stride + 0.8);
    tgt[P.TY] = 0.25 * r * s;
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

export function demo(): Demo<PlayerView> {
  return { size: 1.5, create: () => new LofiModel(), view: mockPlayer, presets: PLAYER_PRESETS };
}

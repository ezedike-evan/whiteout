// RIMEJAW, the Chapter 1 boss. The 2D art (game/src/art/svgs.ts "boss") turned 3D: a huge hunched
// curse beast about 4.5 m tall. A massive dark torso over a lighter belly plate, two big ice horns
// sweeping up and out, ice spikes on the shoulders and down the back, long heavy arms that end in
// ice claws, short thick legs on lighter feet, ember eyes under heavy brows, a wide underbite jaw
// with ice tusks, and ember cracks all over (the glow layer: they burn hotter each phase).
//
// One Rig, 3 draw calls. Every pose is a list of numbers (hips, waist, neck, jaw, where each claw
// and each foot should be); the model eases toward the pose the sim state asks for, and two-bone IK
// puts the claws and feet exactly there. That is what keeps its feet planted while the body coils,
// and its claws stuck in the ice after the leap.

import * as THREE from "three";
import { COLOR, TUNE } from "../../config";
import { cubicOut, damp, lerp, smoothstep } from "../../core/math";
import type { BossView } from "../../sim/views";
import { G, OUTLINE, Rig, setNearFade, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import { alongY, disc, ellipsoid, frame, kick, patch, place, ribbon, sat, span, type P2, type Surface } from "./curse-parts";
import {
  airTime,
  bezier,
  horn,
  landTime,
  limb,
  mockBoss,
  restBoss,
  sequence,
  simAir,
  simBroken,
  simCrouch,
  simDying,
  simFall,
  simFan,
  simIdle,
  simIntro,
  simLand,
  simRing,
  simRoar,
  simSpikes,
  simSwipe,
  simSwipeTwice,
  solveLimb,
  star,
  swipeTwiceTime,
} from "./rimejaw-parts";
import type { Demo, Model } from "./types";

const B = TUNE.boss;
const E = TUNE.enemy.boss;

// ---------------------------------------------------------------- skeleton (rest pose, left side = +X)

const HIPS: V3 = [0, 1.45, 0];
const WAIST: V3 = [0, 2.0, -0.05];
const NECK: V3 = [0, 2.95, 0.3];
/** Centre of the head. */
const SKULL: V3 = [0, 3.12, 0.72];
const SKULL_R: V3 = [0.92, 0.8, 0.86];
/** How much of the ball the skull keeps (from the top), in radians. Below it is the mouth. */
const CUT = 0.6 * Math.PI;
/** Jaw hinge, and the centre of the jaw's rim. */
const HINGE: V3 = [0, 2.92, 0.28];
const JAW: V3 = [0, 2.93, 0.8];
const JAW_R: V3 = [1.04, 0.66, 0.97];
const SHOULDER: V3 = [1.55, 3.15, -0.05];
const ELBOW: V3 = [1.85, 2.0, 0];
const WRIST: V3 = [1.45, 1.3, 0.5];
const HIP: V3 = [0.55, 1.25, 0];
const KNEE: V3 = [0.66, 0.72, 0.16];
const ANKLE: V3 = [0.62, 0.2, 0];
/** The dizzy stars circle this far out from, and this high above, the middle of the head. */
const STAR_R = 1.45;
const STAR_H = 1.35;
/** How far down the intro starts: deep enough to hide it all, raised claws included. */
const DEPTH = 6.1;
/** The mouth: the roof under the skull and the floor of the jaw. */
const MAW = COLOR.night;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a: V3, d: V3, k: number): V3 => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** A left-side point on side `s` (1 = left, -1 = right). */
const mx = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];

// Limbs, index 0 = left, 1 = right.
const ARMS = [limb(SHOULDER, ELBOW, WRIST), limb(mx(SHOULDER, -1), mx(ELBOW, -1), mx(WRIST, -1))];
const LEGS = [limb(HIP, KNEE, ANKLE), limb(mx(HIP, -1), mx(KNEE, -1), mx(ANKLE, -1))];

/**
 * The hand in the rest pose: `f` runs down the forearm, `c` is the side the claws curl to (the inside
 * of the elbow, so they lead when the arm sweeps), `a` the axis the wrist flexes about.
 */
function handFrame(s: number): { f: V3; c: V3; a: V3 } {
  const pole = ARMS[s > 0 ? 0 : 1].pole;
  const f = unit(sub(mx(WRIST, s), mx(ELBOW, s)));
  const inward: V3 = [-pole.x, -pole.y, -pole.z];
  const c = unit(along(inward, f, -dot(inward, f)));
  return { f, c, a: cross(f, c) };
}
const WRIST_AXIS = [1, -1].map((s) => new THREE.Vector3(...handFrame(s).a).normalize());

// ---------------------------------------------------------------- geometry

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  rig.fur = { color: COLOR.curse, length: 0.2 };
  const pt = new THREE.Vector3();
  const nr = new THREE.Vector3();
  /** A point on a surface, raised by `lift` along the normal (which is left in `nr`). */
  const on = (surf: Surface, x: number, y: number, lift = 0): V3 => {
    surf(x, y, pt, nr);
    return [pt.x + nr.x * lift, pt.y + nr.y * lift, pt.z + nr.z * lift];
  };
  const tube = (bone: string, a: V3, b: V3, ra: number, rb: number, color: number = COLOR.curse) => {
    const d = sub(a, b);
    rig.add(new THREE.CylinderGeometry(ra, rb, Math.hypot(d[0], d[1], d[2]), 10, 1, true), {
      bone,
      color,
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: alongY(d[0], d[1], d[2]),
    });
  };
  /** A faceted ice spike standing on `base` (bury the base in the body). */
  const spike = (bone: string, base: V3, dir: V3, len: number, r: number, color: number = COLOR.iceArt, sides = 5) => {
    const u = unit(dir);
    rig.add(G.cone(r, len, sides), { bone, color, pos: along(base, u, len / 2), rot: alongY(u[0], u[1], u[2]), flat: true });
  };
  /** An ember crack painted on a surface, with a hot core. `flip` mirrors it onto the back. */
  const crack = (bone: string, surf: Surface, pts: P2[], w: number, flip = false) => {
    const ws = pts.map((_, i) => (i === 0 || i === pts.length - 1 ? 0 : w));
    const scale: V3 = flip ? [1, 1, -1] : [1, 1, 1];
    rig.add(ribbon(pts, ws, surf, { lift: 0.022, skirt: 0.06, sub: 3 }), { bone, layer: "glow", color: COLOR.ember, scale });
    rig.add(ribbon(pts, ws.map((x) => x * 0.3), surf, { lift: 0.036, skirt: 0, sub: 3 }), { bone, layer: "glow", color: COLOR.emberCore, scale });
  };

  const belly = ellipsoid(0, 1.75, 0, 1.08, 0.95, 0.95);
  const chest = ellipsoid(0, 2.78, -0.15, 1.5, 1.12, 1.02);
  // The two below are mirrored front to back when they are used, so they sit on the back.
  const back = ellipsoid(0, 2.78, 0.15, 1.5, 1.12, 1.02);
  const hump = ellipsoid(0, 3.5, 0.6, 1.05, 0.62, 0.8);
  const skull = ellipsoid(SKULL[0], SKULL[1], SKULL[2], SKULL_R[0], SKULL_R[1], SKULL_R[2]);

  rig.bone("hips", "root", HIPS);
  rig.bone("torso", "hips", WAIST);
  rig.bone("head", "torso", NECK);
  rig.bone("jaw", "head", HINGE);
  rig.bone("stars", "head", SKULL);
  for (const s of [1, -1]) {
    const sd = s > 0 ? "L" : "R";
    rig.bone("arm" + sd, "torso", mx(SHOULDER, s));
    rig.bone("fore" + sd, "arm" + sd, mx(ELBOW, s));
    rig.bone("hand" + sd, "fore" + sd, mx(WRIST, s));
    // The legs hang off the root, not the hips: update() moves them to the hip joints, so the feet
    // can stay planted whatever the body does.
    rig.bone("leg" + sd, "root", mx(HIP, s));
    rig.bone("shin" + sd, "leg" + sd, mx(KNEE, s));
    rig.bone("foot" + sd, "shin" + sd, mx(ANKLE, s));
    rig.bone("brow" + sd, "head", on(skull, 0.43 * s, 0.47));
    rig.bone("eye" + sd, "head", on(skull, 0.4 * s, 0.22));
  }

  // ---- body: belly (hips) under a far wider chest with a hump behind the head (torso)
  rig.add(G.ball(1, 18, 12), { bone: "hips", color: COLOR.curse, pos: [0, 1.75, 0], scale: [1.08, 0.95, 0.95] });
  rig.add(G.ball(1, 20, 14), { bone: "torso", color: COLOR.curse, pos: [0, 2.78, -0.15], scale: [1.5, 1.12, 1.02] });
  rig.add(G.ball(1, 14, 10), { bone: "torso", color: COLOR.curse, pos: [0, 3.5, -0.6], scale: [1.05, 0.62, 0.8] });

  // The lighter plate on the belly, with an ink edge like the drawing's.
  const PLATE: P2[] = [
    [0.6, 0.3],
    [0, 0.46],
    [-0.6, 0.3],
    [-0.7, -0.28],
    [0, -0.66],
    [0.7, -0.28],
  ];
  rig.add(patch(place(PLATE, 1.12, 0, -0.01), belly, { lift: 0.03, skirt: 0.07, rings: 2, sub: 3 }), { bone: "hips", color: COLOR.ink, outline: false });
  rig.add(patch(PLATE, belly, { lift: 0.07, skirt: 0.06, rings: 3, sub: 3 }), { bone: "hips", color: COLOR.curseHi, outline: false });

  // Ice down the spine.
  spike("torso", [0, 3.9, -0.9], [0, 1, -0.45], 0.72, 0.2);
  spike("torso", [0, 3.7, -1.15], [0, 0.65, -0.75], 0.75, 0.19);
  spike("torso", [0, 3.25, -1.2], [0, 0.3, -1], 0.62, 0.17);
  spike("hips", [0, 2.15, -0.8], [0, 0.05, -1], 0.5, 0.15);

  // ---- ember cracks (the svg has three on the front; the rest make it read from every side)
  crack("hips", belly, [[-0.22, 0.3], [0.05, 0.06], [-0.13, -0.2], [0.07, -0.5]], 0.13);
  crack("hips", belly, [[0.9, 0.3], [0.78, 0.04], [0.92, -0.2], [0.78, -0.46]], 0.12);
  crack("hips", belly, [[-0.88, 0.36], [-0.76, 0.1], [-0.92, -0.14], [-0.8, -0.42]], 0.12);
  crack("hips", belly, [[0.15, 0.25], [-0.2, -0.05], [0.12, -0.4]], 0.13, true);
  crack("torso", chest, [[1.2, -0.12], [0.98, -0.32], [1.1, -0.52]], 0.11);
  crack("torso", chest, [[-1.22, -0.1], [-1.0, -0.3], [-1.08, -0.55]], 0.11);
  crack("torso", back, [[-0.75, 0.15], [-0.4, -0.15], [-0.62, -0.45], [-0.3, -0.78]], 0.14, true);
  crack("torso", back, [[0.85, 0.1], [0.5, -0.2], [0.68, -0.55]], 0.13, true);
  crack("torso", hump, [[0.78, 0.18], [0.45, 0.02], [0.62, -0.22], [0.3, -0.44]], 0.12, true);
  crack("torso", hump, [[-0.7, 0.24], [-0.4, 0.04], [-0.55, -0.26]], 0.12, true);

  for (const s of [1, -1]) {
    const sd = s > 0 ? "L" : "R";
    const S = mx(SHOULDER, s);
    const El = mx(ELBOW, s);
    const W = mx(WRIST, s);

    // ---- arm: a boulder of a shoulder, the upper arm, and a forearm that thickens toward the hand
    rig.add(G.ball(0.64, 14, 10), { bone: "arm" + sd, color: COLOR.curse, pos: S });
    tube("arm" + sd, S, El, 0.5, 0.42);
    rig.add(G.ball(0.44, 12, 8), { bone: "fore" + sd, color: COLOR.curse, pos: El });
    tube("fore" + sd, El, W, 0.42, 0.52);
    const ball = ellipsoid(S[0], S[1], S[2], 0.64, 0.64, 0.64);
    crack("arm" + sd, ball, s > 0 ? [[0.14, 0.36], [-0.1, 0.1], [0.14, -0.14], [-0.04, -0.42]] : [[-0.1, 0.4], [0.12, 0.14], [-0.14, -0.1], [0.06, -0.4]], 0.11);

    // ---- hand: a lighter fist with three hooked ice claws
    const h = handFrame(s);
    const palm = along(W, h.f, 0.3);
    rig.add(G.ico(0.53, 1), { bone: "hand" + sd, color: COLOR.curseHi, pos: palm, flat: true });
    for (let i = -1; i <= 1; i++) {
      const len = i === 0 ? 1.12 : 0.98;
      const b0 = along(along(palm, h.a, i * 0.28), h.f, 0.1);
      const b1 = along(along(b0, h.f, 0.5 * len), h.c, -0.1);
      const b2 = along(along(b0, h.f, 0.9 * len), h.c, 0.14);
      const b3 = along(along(b0, h.f, 1.0 * len), h.c, 0.56);
      rig.add(horn(bezier(b0, b1, b2, b3, 5), (t) => 0.18 * Math.pow(1 - t, 0.8), 5), { bone: "hand" + sd, color: COLOR.iceArt, flat: true });
    }
    // An ice spur on the elbow.
    const pole = ARMS[s > 0 ? 0 : 1].pole;
    spike("fore" + sd, along(El, h.f, 0.05), [pole.x * 0.9 - h.f[0] * 0.5, pole.y * 0.9 - h.f[1] * 0.5 + 0.25, pole.z * 0.9 - h.f[2] * 0.5], 0.78, 0.2);

    // ---- ice spikes on the shoulder (they stay with the torso while the arm turns under them)
    spike("torso", [1.5 * s, 3.58, -0.4], [0.3 * s, 1, -0.3], 0.82, 0.22);
    spike("torso", [1.9 * s, 3.42, -0.15], [1 * s, 0.55, -0.05], 0.78, 0.2);
    spike("torso", [1.75 * s, 3.4, -0.55], [0.6 * s, 0.6, -0.7], 0.64, 0.18);

    // ---- leg: short and thick, on a broad lighter foot with ice toes
    const H = mx(HIP, s);
    const K = mx(KNEE, s);
    const A = mx(ANKLE, s);
    rig.add(G.ball(0.47, 12, 8), { bone: "leg" + sd, color: COLOR.curse, pos: H });
    tube("leg" + sd, H, K, 0.47, 0.41);
    rig.add(G.ball(0.42, 12, 8), { bone: "shin" + sd, color: COLOR.curse, pos: K });
    tube("shin" + sd, K, A, 0.39, 0.43);
    rig.add(G.ball(0.5, 14, 8), { bone: "foot" + sd, color: COLOR.curseHi, pos: [A[0], 0.2, 0.2], scale: [1, 0.44, 1.32] });
    for (let i = -1; i <= 1; i++) spike("foot" + sd, [A[0] + i * 0.27, 0.17, 0.7 - Math.abs(i) * 0.08], [i * 0.16, -0.1, 1], 0.4, 0.13);

    // ---- face: an ember eye with a hot core, under a heavy ink brow that cuts across the top of it
    rig.add(patch(disc(0.4 * s, 0.22, 0.18), skull, { lift: 0.025, skirt: 0.06, rings: 2, sub: 1 }), { bone: "eye" + sd, layer: "glow", color: COLOR.ember });
    rig.add(patch(disc(0.38 * s, 0.21, 0.072, 8), skull, { lift: 0.04, skirt: 0, rings: 1, sub: 1 }), { bone: "eye" + sd, layer: "glow", color: COLOR.emberCore });
    rig.add(G.box(0.78, 0.21, 0.46), {
      bone: "brow" + sd,
      color: COLOR.ink,
      pos: on(skull, 0.43 * s, 0.47, 0.05),
      rot: frame([nr.x, nr.y, nr.z], [Math.cos(0.42), s * Math.sin(0.42), 0]),
    });

    // ---- horn: out, then up, the tip curling in
    const curve = bezier(mx([0.42, 3.6, 0.62], s), mx([1.3, 3.5, 0.55], s), mx([2.08, 3.95, 0.6], s), mx([1.8, 4.92, 0.95], s), 7);
    rig.add(horn(curve, (t) => 0.35 * Math.pow(1 - t, 0.75), 6), { bone: "head", color: COLOR.iceArt, flat: true });

    // ---- tusk: up from the corner of the jaw, in front of the cheek
    const tusk = bezier(mx([0.7, 2.84, 1.42], s), mx([0.8, 3.08, 1.62], s), mx([0.78, 3.3, 1.64], s), mx([0.66, 3.52, 1.5], s), 4);
    rig.add(horn(tusk, (t) => 0.155 * Math.pow(1 - t, 0.75), 6), { bone: "jaw", color: COLOR.snow, flat: true });
    // Small teeth: two more in the jaw, two hanging from the skull (they show when the mouth opens).
    rig.add(G.cone(0.1, 0.34, 5), { bone: "jaw", color: COLOR.snow, pos: [0.17 * s, 3.05, 1.65], flat: true });
    rig.add(G.cone(0.1, 0.3, 5), { bone: "jaw", color: COLOR.snow, pos: [0.44 * s, 3.03, 1.57], flat: true });
    const roof = SKULL[1] + SKULL_R[1] * Math.cos(CUT);
    rig.add(G.cone(0.11, 0.38, 5), { bone: "head", color: COLOR.snow, pos: [0.22 * s, roof - 0.15, 1.42], rot: [Math.PI, 0, 0], flat: true });
    rig.add(G.cone(0.1, 0.32, 5), { bone: "head", color: COLOR.snow, pos: [0.53 * s, roof - 0.12, 1.28], rot: [Math.PI, 0, 0], flat: true });
  }

  // ---- head: the top of a ball, closed underneath by the roof of the mouth
  rig.add(new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, CUT), { bone: "head", color: COLOR.curse, pos: SKULL, scale: SKULL_R });
  rig.add(G.disc(1, 18), {
    bone: "head",
    color: MAW,
    pos: [SKULL[0], SKULL[1] + SKULL_R[1] * Math.cos(CUT), SKULL[2]],
    rot: [Math.PI / 2, 0, 0],
    scale: [SKULL_R[0] * Math.sin(CUT), SKULL_R[2] * Math.sin(CUT), 1],
  });
  crack("head", skull, [[0.1, 0.72], [-0.07, 0.6], [0.06, 0.48]], 0.09);

  // ---- jaw: a wide lighter bowl that juts out past the face, with the floor of the mouth on top
  rig.add(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), { bone: "jaw", color: COLOR.curseHi, pos: JAW, scale: JAW_R });
  rig.add(G.disc(1, 16), { bone: "jaw", color: MAW, pos: JAW, rot: [-Math.PI / 2, 0, 0], scale: [JAW_R[0], JAW_R[2], 1] });
  // Embers in the throat: hidden inside the head until the jaw drops.
  rig.add(G.ball(1, 12, 8), { bone: "jaw", layer: "glow", color: COLOR.ember, pos: [0, 2.97, 0.88], scale: [0.7, 0.2, 0.5] });
  rig.add(G.ball(1, 10, 6), { bone: "jaw", layer: "glow", color: COLOR.emberCore, pos: [0, 3.02, 0.78], scale: [0.4, 0.19, 0.3] });

  // ---- dizzy stars (shown only while it is broken)
  const starGeo = star(0.42, 0.18, 0.1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rig.add(starGeo, {
      bone: "stars",
      layer: "glow",
      color: COLOR.gold,
      pos: [SKULL[0] + Math.sin(a) * STAR_R, SKULL[1] + STAR_H + (i % 2 ? 0.14 : 0), SKULL[2] + Math.cos(a) * STAR_R],
      rot: [0, a, 0.4 * i],
      scale: i % 2 ? 0.72 : 1,
    });
  }
  return rig.build();
}

// ---------------------------------------------------------------- the pose

// Body: hips offset and pitch / yaw / roll, waist, neck (pitch + = bowing forward), jaw (radians open).
const HX = 0;
const HY = 1;
const HZ = 2;
const HP = 3;
const HW = 4;
const HR = 5;
const TP = 6;
const TW = 7;
const TR = 8;
const NP = 9;
const NW = 10;
const NR = 11;
const JW = 12;
/** Brow slant (+ = angrier), how open the eyes are, how far below the ground, shake, stars 0..1. */
const FROWN = 13;
const LID = 14;
const SINK = 15;
const SHAKE = 16;
const STAR = 17;
// Arms: `ARM + ...` is the left, `ARM_R + ...` the right.
const ARM = 18;
const ARM_R = 27;
/** Where the wrist is, from the shoulder: out to the side, up, forward (turning with the chest). */
const AO = 0;
const AY = 1;
const AZ = 2;
/** A spot on the ground (out, up, forward from the model's origin) and how firmly the wrist is pinned to it. */
const GO = 3;
const GY = 4;
const GZ = 5;
const PIN = 6;
/** Wrist flex (+ = claws curl in) and how high the elbow is carried. */
const HAND = 7;
const EL = 8;
// Legs: where the ankle is from its rest spot (out, up, forward), and the foot's pitch (+ = toes down).
const LEG = 36;
const LEG_R = 40;
const FO = 0;
const FY = 1;
const FZ = 2;
const FP = 3;
const N = 44;

const REST = new Float32Array(N);
REST[LID] = 1;
for (const A of [ARM, ARM_R]) {
  // Hanging a little higher and wider than the bind pose, so the claws clear the ground.
  REST[A + AO] = 0;
  REST[A + AY] = -1.6;
  REST[A + AZ] = 0.5;
  REST[A + GO] = 1.1;
  REST[A + GY] = 0.3;
  REST[A + GZ] = 1.3;
}

/** Move one arm's wrist toward a spot (from the shoulder), by `k`. */
function armTo(p: Float32Array, A: number, o: number, y: number, z: number, k = 1) {
  p[A + AO] += (o - p[A + AO]) * k;
  p[A + AY] += (y - p[A + AY]) * k;
  p[A + AZ] += (z - p[A + AZ]) * k;
}
function armsTo(p: Float32Array, o: number, y: number, z: number, k = 1) {
  armTo(p, ARM, o, y, z, k);
  armTo(p, ARM_R, o, y, z, k);
}
/** Pin both wrists to mirrored spots on the ground. */
function plant(p: Float32Array, o: number, y: number, z: number, pin: number) {
  for (let A = ARM; A <= ARM_R; A += ARM_R - ARM) {
    p[A + GO] = o;
    p[A + GY] = y;
    p[A + GZ] = z;
    p[A + PIN] = pin;
  }
}
function mix(p: Float32Array, i: number, to: number, k: number) {
  p[i] += (to - p[i]) * k;
}
/** The roar: chest out, head thrown back, jaw wide, arms out and back. `k` blends it in. */
function roarPose(p: Float32Array, k: number) {
  mix(p, HY, 0.1, k);
  mix(p, HP, -0.1, k);
  mix(p, TP, -0.36, k);
  mix(p, NP, -0.72, k);
  mix(p, JW, 1.0, k);
  mix(p, FROWN, 0.25, k);
  mix(p, LID, 1.15, k);
  armsTo(p, 1.3, -0.75, -0.55, k);
  mix(p, ARM + HAND, -0.6, k);
  mix(p, ARM_R + HAND, -0.6, k);
}

/** Cracks and eyes per phase: brightness, pulse speed, breathing speed. */
const GLOW = [1.0, 1.4, 1.9];
const PULSE = [3.0, 5.2, 8.5];
const BREATH = [1.9, 2.5, 3.3];

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Quaternion();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _chest = new THREE.Quaternion();
const _low = new THREE.Quaternion();
const _q = new THREE.Quaternion();

export class RimejawModel implements Model<BossView> {
  private rig: RigInstance;
  readonly root;
  private base: THREE.Bone;
  private hips: THREE.Bone;
  private torso: THREE.Bone;
  private head: THREE.Bone;
  private jaw: THREE.Bone;
  private stars: THREE.Bone;
  private brows: THREE.Bone[];
  private eyes: THREE.Bone[];
  private upper: THREE.Bone[];
  private fore: THREE.Bone[];
  private hand: THREE.Bone[];
  private thigh: THREE.Bone[];
  private shin: THREE.Bone[];
  private foot: THREE.Bone[];
  /** The pose the state asks for, and the pose shown (which eases toward it). */
  private want = new Float32Array(N);
  private pose = new Float32Array(N);
  private fresh = true;
  /** Which arm swipes: 1 = left. It alternates. */
  private side = 1;
  private wasSwipe = false;
  private lastFired = 0;

  /**
   * @param liftScale  how far the game lifts `root` per meter of the sim's `y`. The game draws the
   *                   boss's lift 1.6x (Entities.ts BOSS_LEAP_SCALE); the viewer draws it 1x. Only
   *                   the spike wind-up needs it, to keep the feet on the ground while it rears up.
   */
  constructor(private liftScale = 1.6) {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.prop });
    setNearFade(this.rig.toon, 4.6);
    this.root = this.rig.root;
    const b = this.rig.bones;
    this.base = b.root;
    this.hips = b.hips;
    this.torso = b.torso;
    this.head = b.head;
    this.jaw = b.jaw;
    this.stars = b.stars;
    this.brows = [b.browL, b.browR];
    this.eyes = [b.eyeL, b.eyeR];
    this.upper = [b.armL, b.armR];
    this.fore = [b.foreL, b.foreR];
    this.hand = [b.handL, b.handR];
    this.thigh = [b.legL, b.legR];
    this.shin = [b.shinL, b.shinR];
    this.foot = [b.footL, b.footR];
  }

  update(v: BossView, dt: number, time: number) {
    const p = this.want;
    const c = this.pose;
    const st = v.t;
    const ph = v.phase >= 3 ? 2 : v.phase >= 2 ? 1 : 0;
    p.set(REST);

    // A new swipe uses the other arm, and so does the second swipe of phase 3 (the sim winds `fired`
    // back to 0 for it).
    const swiping = v.bs === "swipe";
    if (swiping && (!this.wasSwipe || (v.fired === 0 && this.lastFired > 0))) this.side = -this.side;
    this.wasSwipe = swiping;
    this.lastFired = v.fired;

    // Underneath everything: hunched, breathing hard, jaw hanging a little open.
    const br = Math.sin(time * BREATH[ph]);
    p[HY] = 0.035 * br;
    p[HP] = 0.07;
    p[TP] = 0.15 + 0.025 * br;
    p[NP] = 0.1 - 0.035 * br;
    p[NW] = 0.07 * Math.sin(time * 0.7);
    p[JW] = 0.13 + 0.06 * br + 0.07 * ph;
    p[FROWN] = 0.08 * ph;
    p[ARM + AY] += 0.04 * br;
    p[ARM_R + AY] += 0.04 * br;

    /** How fast the shown pose chases the wanted one (per second). High = a snap. */
    let rate = 12;
    let glow = GLOW[ph] * (1 + 0.12 * Math.sin(time * PULSE[ph]));
    /** Ember tint on the body between the sim's flicker frames (the ring's charge). */
    let charge = 0;

    switch (v.bs) {
      case "intro": {
        // The sim's sy (0.01 -> 1 over 0.8 s) is how far out of the ice it is.
        p[SINK] = DEPTH * Math.pow(1 - sat(v.sy), 1.6);
        if (st < 0.8) {
          // Bursting up, claws first.
          armsTo(p, 0.45, 1.45, 0.4);
          p[ARM + HAND] = p[ARM_R + HAND] = -0.5;
          p[TP] = -0.12;
          p[NP] = -0.4;
          p[JW] = 0.55;
          p[SHAKE] = 0.07;
          rate = 20;
          glow += 1.2;
        } else if (st < 1.3) {
          // Lands heavy, then draws breath, glaring.
          const g = span(st, 1.0, 1.3);
          p[HY] = -0.42 + 0.17 * g;
          p[HP] = 0.14;
          p[TP] = 0.42 - 0.1 * g;
          p[NP] = 0.14 - 0.12 * g;
          p[JW] = 0.1;
          p[FROWN] = 0.2;
          armsTo(p, 0.35, -1.5, 0.4 - 0.75 * g);
          p[SHAKE] = 0.025 * (1 - g);
          rate = st < 0.95 ? 26 : 12;
        } else {
          const hold = 1 - smoothstep(span(st, 1.95, 2.2));
          roarPose(p, hold);
          p[SHAKE] = 0.05 * hold * (1 - 0.5 * span(st, 1.3, 2.2));
          rate = st < 1.5 ? 34 : 10;
          glow += 1.2 * hold;
        }
        break;
      }

      case "idle": {
        // A stalking walk on the sim's step clock (bob = |sin(t * 6)|): each step, the body rolls
        // over the planted foot and the arms swing against the legs.
        const sp = Math.hypot(v.vx, v.vz);
        const w = sat((sp / E.speed) * 1.5);
        const a = st * 6;
        const s = Math.sin(a);
        const co = Math.cos(a);
        const stride = Math.min(0.62, 0.25 * sp);
        p[HY] += (v.bob * 1.8 - 0.08) * w;
        p[HX] = -0.16 * s * w;
        p[HR] = 0.05 * s * w;
        p[HW] = 0.1 * co * w;
        p[TW] = -0.2 * co * w;
        p[TP] += 0.06 * w;
        p[NW] += 0.1 * co * w;
        p[LEG + FZ] = -stride * co * w;
        p[LEG + FY] = 0.34 * Math.max(0, s) * w;
        p[LEG + FP] = 0.3 * Math.max(0, s) * w;
        p[LEG_R + FZ] = stride * co * w;
        p[LEG_R + FY] = 0.34 * Math.max(0, -s) * w;
        p[LEG_R + FP] = 0.3 * Math.max(0, -s) * w;
        p[ARM + AZ] += 0.45 * co * w;
        p[ARM_R + AZ] -= 0.45 * co * w;
        break;
      }

      case "swipe": {
        const sd = this.side;
        const A = sd > 0 ? ARM : ARM_R;
        const O = sd > 0 ? ARM_R : ARM;
        if (v.fired === 0) {
          // Wind-up: coils away from the blow, the claw drawn far back and up, eyes on the target.
          const e = smoothstep(sat(st / (v.swipeWind * 0.6)));
          p[HW] = 0.25 * sd * e;
          p[TW] = 0.55 * sd * e;
          p[TR] = -0.1 * sd * e;
          p[HY] -= 0.32 * e;
          p[HZ] = -0.18 * e;
          p[TP] += 0.08 * e;
          p[NW] = -0.6 * sd * e;
          p[JW] += 0.3 * e;
          p[FROWN] = 0.25 * e;
          armTo(p, A, 1.55, 1.45, -0.3, e);
          p[A + HAND] = -0.6 * e;
          p[A + EL] = 0.5 * e;
          armTo(p, O, -0.55, -1.25, 0.95, e);
          rate = ph === 2 ? 20 : 13;
          glow += 0.5 * e;
        } else {
          // The sweep: the whole body unwinds and the claw scythes across the front, low. Then it
          // hangs in the follow-through before it straightens.
          const tf = st - v.swipeWind;
          const sw = cubicOut(tf / 0.14);
          const drift = sat((tf - 0.14) / 0.3);
          const hold = 1 - smoothstep(span(tf, 0.42, 0.7));
          const phi = lerp(1.75, -0.55, sw) - 0.3 * drift;
          armTo(p, A, 2.0 * Math.sin(phi), lerp(1.45, -1.3, sw), 2.0 * Math.cos(phi), hold);
          p[A + HAND] = 0.35 * hold;
          armTo(p, O, 0.6, -1.2, -0.75, hold);
          mix(p, HW, lerp(0.25, -0.35, sw) * sd, hold);
          mix(p, TW, (lerp(0.55, -0.8, sw) - 0.15 * drift) * sd, hold);
          mix(p, TR, 0.12 * sd, hold);
          mix(p, TP, 0.48, hold);
          mix(p, HY, -0.3, hold);
          mix(p, HZ, 0.3, hold);
          mix(p, NW, lerp(-0.6, 0.35, sw) * sd, hold);
          mix(p, JW, 0.7, hold);
          p[FROWN] = 0.25 * hold;
          rate = tf < 0.22 ? 42 : 11;
          glow += 0.8 * (1 - sat(tf / 0.3));
        }
        break;
      }

      case "fan": {
        const F = B.fan;
        if (v.fired === 0) {
          // Rears back, chest glowing, both claws spread.
          const e = smoothstep(sat(st / (F.windup * 0.65)));
          const k = sat(st / F.windup);
          mix(p, HZ, -0.22, e);
          mix(p, HP, -0.1, e);
          mix(p, TP, -0.34, e);
          mix(p, NP, -0.15, e);
          mix(p, JW, 0.5, e);
          armsTo(p, 1.4, 0.5, -0.5, e);
          p[ARM + HAND] = p[ARM_R + HAND] = -0.6 * e;
          p[ARM + EL] = p[ARM_R + EL] = 0.3 * e;
          p[SHAKE] = 0.02 * k;
          rate = 11;
          glow += 1.6 * k + 0.5 * k * Math.sin(time * 30);
        } else {
          const tf = st - (F.windup + (v.fired - 1) * 0.32);
          if (v.fired < (v.phase >= 3 ? 2 : 1) && tf > 0.15) {
            // Phase 3: cocks back at once for the second volley.
            mix(p, TP, -0.2, 1);
            mix(p, JW, 0.4, 1);
            armsTo(p, 1.35, 0.3, -0.35);
            p[ARM + HAND] = p[ARM_R + HAND] = -0.5;
            rate = 22;
            glow += 1.2;
          } else {
            // Snaps forward, flinging the shards off both claws.
            const hold = 1 - smoothstep(span(tf, 0.3, 0.6));
            mix(p, HZ, 0.28, hold);
            mix(p, HY, -0.22, hold);
            mix(p, HP, 0.12, hold);
            mix(p, TP, 0.55, hold);
            mix(p, NP, -0.3, hold);
            mix(p, JW, 0.85, hold);
            armsTo(p, 0.1, -1.1, 1.75, hold);
            p[ARM + HAND] = p[ARM_R + HAND] = 0.3 * hold;
            rate = tf < 0.16 ? 45 : 11;
            glow += 1.2 * (1 - sat(tf / 0.35));
          }
        }
        break;
      }

      case "leap": {
        const L = B.leap;
        if (v.leap === "crouch") {
          // Deep and coiled, arms drawn back to throw itself up.
          const e = smoothstep(sat(st / (L.crouch * 0.7)));
          mix(p, HY, -0.5, e);
          mix(p, HP, 0.14, e);
          mix(p, TP, 0.4, e);
          mix(p, NP, -0.35, e);
          mix(p, JW, 0.25, e);
          armsTo(p, 0.5, -0.95, -1.0, e);
          p[FROWN] = 0.25 * e;
          rate = 15;
          glow += 0.6 * e;
        } else if (v.leap === "air") {
          // Launched: stretched out, claws to the sky, legs trailing.
          p[HY] = 0.2;
          p[HP] = -0.06;
          p[TP] = -0.2;
          p[NP] = -0.45;
          p[JW] = 0.65;
          armsTo(p, 0.2, 2.1, 0.25);
          p[ARM + HAND] = p[ARM_R + HAND] = -0.3;
          p[LEG + FY] = p[LEG_R + FY] = -0.6;
          p[LEG + FZ] = p[LEG_R + FZ] = -0.3;
          p[LEG + FP] = p[LEG_R + FP] = 1.0;
          rate = st < 0.15 ? 30 : 12;
        } else if (v.leap === "fall") {
          // Diving back down, claws and feet first.
          p[HP] = 0.3;
          p[TP] = 0.55;
          p[NP] = -0.2;
          p[JW] = 0.9;
          p[FROWN] = 0.3;
          armsTo(p, 0.3, -1.95, 0.75);
          p[ARM + HAND] = p[ARM_R + HAND] = 0.5;
          p[LEG + FY] = p[LEG_R + FY] = 0.3;
          p[LEG + FZ] = p[LEG_R + FZ] = 0.5;
          p[LEG + FP] = p[LEG_R + FP] = -0.35;
          rate = 20;
          glow += 0.8;
        } else {
          // Landed: squashed flat, claws buried in the ice. It heaves at them (and they hold),
          // then wrenches free and stands. This is the player's opening.
          const u = sat(st / landTime(v.phase));
          const stuck = 1 - smoothstep(span(u, 0.68, 0.8));
          const up = smoothstep(span(u, 0.72, 1));
          const heave = stuck * Math.pow(Math.max(0, Math.sin(span(u, 0.14, 0.68) * Math.PI * 3)), 1.5);
          p[HY] = lerp(-0.78, p[HY], up) + 0.2 * heave;
          p[HZ] = -0.12 * heave;
          p[HP] = lerp(0.15, p[HP], up);
          p[TP] = lerp(0.46, p[TP], up) - 0.14 * heave;
          p[NP] = lerp(-0.05, p[NP], up) - 0.35 * heave;
          p[NW] = 0.25 * Math.sin(st * 7) * stuck * (1 - heave);
          p[JW] = lerp(0.3, p[JW], up) + 0.45 * heave;
          p[LID] = 0.65 + 0.35 * up;
          p[SHAKE] = 0.03 * heave;
          plant(p, 1.45, 0.14, 1.85, stuck);
          p[ARM + HAND] = p[ARM_R + HAND] = 0.5 * stuck;
          // Free: the arms fly up and out before they settle.
          const fling = kick(Math.max(0, u - 0.74) * landTime(v.phase), 9, 5);
          p[ARM + AY] += 1.1 * fling;
          p[ARM_R + AY] += 1.1 * fling;
          p[ARM + AO] += 0.6 * fling;
          p[ARM_R + AO] += 0.6 * fling;
          rate = st < 0.1 ? 70 : 14;
          glow *= 0.75 + 0.25 * up;
        }
        break;
      }

      case "spikes": {
        const S = B.spikes;
        if (v.fired === 0) {
          // Rears up on its toes, both fists high over its head.
          const e = cubicOut(sat(st / (S.windup * 0.75)));
          mix(p, HY, 0.26, e);
          mix(p, HP, -0.1, e);
          mix(p, TP, -0.36, e);
          mix(p, NP, -0.3, e);
          mix(p, JW, 0.55, e);
          armsTo(p, -0.85, 2.0, 0.1, e);
          p[ARM + HAND] = p[ARM_R + HAND] = 0.4 * e;
          p[LEG + FY] = p[LEG_R + FY] = 0.2 * e;
          p[LEG + FP] = p[LEG_R + FP] = 0.5 * e;
          p[FROWN] = 0.3 * e;
          rate = 13;
          glow += 0.9 * e;
        } else {
          // The pound: both fists into the ice in front of it. It holds there, then straightens.
          const tf = st - S.windup;
          const hold = 1 - smoothstep(span(tf, 0.42, 0.7));
          const jolt = kick(tf, 24, 9);
          mix(p, HY, -0.52 - 0.1 * jolt, hold);
          mix(p, HZ, 0.1, hold);
          mix(p, HP, 0.18, hold);
          mix(p, TP, 0.52 + 0.08 * jolt, hold);
          mix(p, NP, -0.25, hold);
          mix(p, JW, 0.6, hold);
          plant(p, 0.72, 0.36, 1.95, hold);
          p[ARM + HAND] = p[ARM_R + HAND] = 0.3 * hold;
          p[FROWN] = 0.3 * hold;
          rate = tf < 0.12 ? 60 : 12;
          glow += 1.4 * (1 - sat(tf / 0.3));
        }
        break;
      }

      case "ring": {
        const R = B.ring;
        if (v.fired === 0) {
          // Hunched over its crossed arms, charging: the whole body pulses brighter and faster.
          const k = sat(st / R.windup);
          const e = smoothstep(sat(k / 0.4));
          const pulse = 0.5 + 0.5 * Math.sin(st * (14 + 26 * k));
          mix(p, HY, -0.36, e);
          mix(p, HP, 0.12, e);
          mix(p, TP, 0.5, e);
          mix(p, NP, 0.3, e);
          mix(p, JW, 0.05, e);
          armTo(p, ARM, -1.9, -0.6, 0.75, e);
          armTo(p, ARM_R, -1.9, -0.98, 0.7, e);
          p[ARM + HAND] = p[ARM_R + HAND] = 0.5 * e;
          p[FROWN] = 0.3 * e;
          p[SHAKE] = 0.012 + 0.03 * k;
          rate = 11;
          glow += k * (1.2 + 1.6 * pulse);
          charge = k * (0.12 + 0.3 * pulse);
        } else {
          // Bursts open: arms flung wide, chest out, roaring.
          const tf = st - R.windup;
          const hold = 1 - smoothstep(span(tf, 0.4, 0.8));
          mix(p, HY, 0.12, hold);
          mix(p, HP, -0.1, hold);
          mix(p, TP, -0.4, hold);
          mix(p, NP, -0.5, hold);
          mix(p, JW, 0.95, hold);
          armsTo(p, 1.75, 0.6, -0.5, hold);
          p[ARM + HAND] = p[ARM_R + HAND] = -0.6 * hold;
          p[LID] = 1 + 0.15 * hold;
          rate = tf < 0.16 ? 50 : 10;
          glow += 2.2 * (1 - sat(tf / 0.5));
        }
        break;
      }

      case "roar": {
        if (st < 0.25) {
          // Gathers itself: hunches in over its fists.
          mix(p, HY, -0.3, 1);
          mix(p, TP, 0.45, 1);
          mix(p, NP, 0.3, 1);
          mix(p, JW, 0.05, 1);
          armsTo(p, 0.05, -1.4, 0.6);
          rate = 18;
        } else {
          const hold = 1 - smoothstep(span(st, 1.05, B.roar.time));
          roarPose(p, hold);
          p[SHAKE] = 0.055 * (1 - sat((st - 0.25) / 0.8));
          rate = st < 0.45 ? 40 : 10;
          glow += 1.5 * hold;
        }
        break;
      }

      case "broken": {
        // Down on its knees and claws, head hanging and rolling, stars round it. Near the end it
        // starts to push itself up.
        const up = smoothstep(span(st, B.stun - 0.75, B.stun));
        const reel = 1 - sat(st / 0.16);
        const wob = st * 2.3;
        p[HY] = lerp(-0.52, -0.25, up);
        p[HZ] = -0.15;
        p[HX] = 0.1 * Math.sin(wob) * (1 - up);
        p[HP] = lerp(0.14, 0.1, up);
        p[TP] = lerp(0.36, 0.26, up) - 0.5 * reel;
        p[TR] = 0.09 * Math.sin(wob) * (1 - up);
        p[NP] = lerp(0.34, 0.16, up) + 0.1 * Math.sin(wob * 2) - 0.7 * reel;
        p[NW] = 0.34 * Math.sin(wob) * (1 - 0.6 * up);
        p[NR] = 0.3 * Math.cos(wob) * (1 - 0.6 * up);
        p[JW] = 0.45 + 0.1 * Math.sin(wob);
        p[LID] = 0.32;
        p[FROWN] = -0.32;
        plant(p, 1.6, 0.3, 0.95, 1 - 0.8 * up);
        p[ARM + HAND] = p[ARM_R + HAND] = 0.4;
        p[LEG + FZ] = p[LEG_R + FZ] = -0.13;
        p[LEG + FY] = p[LEG_R + FY] = 0.05;
        p[LEG + FO] = p[LEG_R + FO] = 0.1;
        p[STAR] = st < B.stun - 0.3 ? 1 : 0;
        if (v.flash > 0) p[NP] -= 0.2;
        rate = st < 0.4 ? 24 : 10;
        glow = 1.1;
        break;
      }

      case "dying": {
        // Arched back and shaking itself apart, the cracks flaring brighter and brighter.
        const u = sat(st / 1.8);
        p[HY] = -0.12 * u;
        p[HP] = -0.08;
        p[TP] = -0.3 + 0.08 * Math.sin(st * 6.1);
        p[TW] = 0.16 * Math.sin(st * 7.3);
        p[TR] = 0.12 * Math.sin(st * 9.1);
        p[NP] = -0.62;
        p[NW] = 0.3 * Math.sin(st * 11);
        p[JW] = 0.95;
        p[LID] = 1.2;
        armTo(p, ARM, 1.3, 0.1 + 0.9 * u + 0.25 * Math.sin(st * 13), -0.4);
        armTo(p, ARM_R, 1.3, 0.1 + 0.9 * u + 0.25 * Math.sin(st * 13 + 2), -0.4);
        p[ARM + HAND] = p[ARM_R + HAND] = -0.5;
        p[SHAKE] = 0.045 + 0.1 * u;
        rate = 16;
        glow = 1.6 + 5 * u * u + (0.6 + 2.2 * u) * (Math.sin(st * 47) * Math.sin(st * 31) > 0 ? 1 : 0);
        break;
      }
    }

    // Poise: a hit only makes it flash and shudder.
    if (v.flash > 0 && v.bs !== "broken" && v.bs !== "dying") p[TP] -= 0.06 * Math.min(1, v.flash / 0.08);

    // Ease the shown pose toward the wanted one. (How far underground it is follows the sim exactly.)
    const k = this.fresh ? 1 : damp(rate, dt);
    this.fresh = false;
    for (let i = 0; i < N; i++) c[i] += (p[i] - c[i]) * k;
    c[SINK] = p[SINK];

    // Squash and stretch about the ground point, like the 2D sprite. In the intro the sim's sy is the
    // rise out of the ice instead. Outside the leap, the sim's lift is a rear-up: the pose does that,
    // so the feet stay down.
    const sy = v.bs === "intro" ? 1 : Math.max(0.001, v.sy);
    this.base.scale.set(v.sx, sy, v.sx);
    this.base.position.y = -c[SINK] - (v.bs === "leap" ? 0 : v.y * this.liftScale);

    // Shaking is added on top of the eased pose, or the easing would swallow it.
    const sh = c[SHAKE];
    const jx = sh * Math.sin(time * 83);
    const jz = sh * Math.sin(time * 67 + 1.3);
    const jr = sh * 0.6 * Math.sin(time * 71 + 0.5);
    this.hips.position.set(HIPS[0] + c[HX] + jx, HIPS[1] + c[HY], HIPS[2] + c[HZ] + jz);
    this.hips.rotation.set(c[HP], c[HW], c[HR] + jr);
    this.torso.rotation.set(c[TP], c[TW], c[TR] - jr * 0.6);
    this.head.rotation.set(c[NP], c[NW], c[NR] + jr * 1.4);
    this.jaw.rotation.x = c[JW] + sh * 1.5 * Math.sin(time * 59);
    _chest.copy(this.hips.quaternion).multiply(this.torso.quaternion);
    this.limbs(c);

    // Face.
    const lid = c[LID];
    const eye = 1 + 0.12 * ph;
    for (let i = 0; i < 2; i++) {
      this.brows[i].rotation.z = (i === 0 ? 1 : -1) * c[FROWN];
      this.eyes[i].scale.set(eye, eye * lid, 1);
    }

    // Stars: upright above the head however it hangs, spinning.
    const stars = c[STAR];
    if (stars > 0.004) {
      this.stars.scale.setScalar(stars);
      this.stars.quaternion.copy(_chest).multiply(this.head.quaternion).invert().multiply(_q.setFromAxisAngle(Y_AXIS, time * 3.4));
    } else this.stars.scale.setScalar(1e-4);

    // Tint: the hit flash wins; broken shows gold; otherwise the sim's telegraph flicker.
    const warned = v.flash <= 0 && v.warn !== null && v.bs !== "broken";
    if (v.flash > 0) this.rig.setTint(0xffffff);
    else if (v.bs === "broken") this.rig.setTint(COLOR.gold, 0.36 + 0.12 * Math.sin(time * 7));
    else if (v.warn !== null) this.rig.setTint(v.warn);
    else if (charge > 0) this.rig.setTint(COLOR.ember, charge);
    else this.rig.setTint(null);
    // On the frames the body is filled with ember, the eyes and cracks go white hot so they still show.
    this.rig.setGlow(warned ? Math.max(glow, 4.5) : glow);
  }

  /** Put the claws and the feet where the pose says, by two-bone IK in the root bone's space. */
  private limbs(c: Float32Array) {
    const yaw = c[HW] + c[TW];
    const cy = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const A = i === 0 ? ARM : ARM_R;
      // The shoulder, through the hips and the waist.
      _from
        .set(s * SHOULDER[0] - WAIST[0], SHOULDER[1] - WAIST[1], SHOULDER[2] - WAIST[2])
        .applyQuaternion(this.torso.quaternion)
        .add(this.torso.position)
        .applyQuaternion(this.hips.quaternion)
        .add(this.hips.position);
      const ox = s * c[A + AO];
      const oz = c[A + AZ];
      _to.set(_from.x + ox * cy + oz * sn, _from.y + c[A + AY], _from.z - ox * sn + oz * cy);
      const pin = c[A + PIN];
      if (pin > 0.001) _to.lerp(_spot.set(s * c[A + GO], c[A + GY], c[A + GZ]), Math.min(1, pin));
      const L = ARMS[i];
      _pole.copy(L.pole);
      _pole.y += c[A + EL];
      solveLimb(L, _chest, _from, _to, _pole, this.upper[i], this.fore[i], _low);
      this.hand[i].quaternion.setFromAxisAngle(WRIST_AXIS[i], c[A + HAND]);

      const Lg = i === 0 ? LEG : LEG_R;
      _from
        .set(s * HIP[0] - HIPS[0], HIP[1] - HIPS[1], HIP[2] - HIPS[2])
        .applyQuaternion(this.hips.quaternion)
        .add(this.hips.position);
      this.thigh[i].position.copy(_from);
      _to.set(s * (ANKLE[0] + c[Lg + FO]), ANKLE[1] + c[Lg + FY], ANKLE[2] + c[Lg + FZ]);
      const K = LEGS[i];
      solveLimb(K, IDENTITY, _from, _to, K.pole, this.thigh[i], this.shin[i], _low);
      // The foot stays level whatever the shin does (pitched only when the pose asks).
      this.foot[i].quaternion.copy(_low).invert().multiply(_q.setFromAxisAngle(X_AXIS, c[Lg + FP]));
    }
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

const WIND = B.swipe.windup;
const WIND3 = WIND * 0.8;
const still = simIdle(0);

export function demo(): Demo<BossView> {
  return {
    size: 4.5,
    // The viewer lifts root by the sim's y as it is (the game by 1.6x).
    create: () => new RimejawModel(1),
    view: mockBoss,
    // Each preset is named after the moment it shows at the viewer's default time (0.5 s), and plays
    // on from there: the sim's own timers, sx / sy / y, flicker and `fired` (see rimejaw-parts.ts).
    presets: {
      idle: sequence(1, [600, still]),
      walk: sequence(1, [600, simIdle(E.speed)]),
      "intro-rise": sequence(1, [2.2, simIntro], [0.8, still]),
      "intro-roar": sequence(1, [1.1, simIntro, 1.1], [0.8, still]),
      "swipe-windup": sequence(1, [0.1, still], [WIND + B.swipe.recover, simSwipe]),
      "swipe-hit": sequence(1, [WIND + B.swipe.recover - 0.18, simSwipe, 0.18], [0.3, still]),
      "swipe-recover": sequence(1, [WIND + B.swipe.recover - 0.47, simSwipe, 0.47], [0.5, still]),
      "fan-windup": sequence(1, [B.fan.windup + B.fan.recover - 0.02, simFan, 0.02], [0.4, still]),
      "fan-fire": sequence(1, [B.fan.windup + B.fan.recover - 0.36, simFan, 0.36], [0.4, still]),
      "leap-crouch": sequence(1, [0.09, still], [B.leap.crouch, simCrouch], [airTime(1), simAir], [B.leap.fall, simFall], [landTime(1), simLand]),
      "leap-air": sequence(1, [B.leap.crouch - 0.01, simCrouch, 0.01], [airTime(1), simAir], [B.leap.fall, simFall], [landTime(1), simLand]),
      "leap-fall": sequence(1, [0.23, simAir, airTime(1) - 0.23], [B.leap.fall, simFall], [landTime(1), simLand], [0.4, still]),
      "leap-recover": sequence(1, [0.1, simFall, B.leap.fall - 0.1], [landTime(1), simLand], [0.5, still]),
      "spikes-windup": sequence(2, [0.1, still], [B.spikes.windup + 0.7, simSpikes]),
      "spikes-stomp": sequence(2, [B.spikes.windup + 0.7 - 0.13, simSpikes, 0.13], [0.4, still]),
      "ring-windup": sequence(3, [B.ring.windup + B.ring.recover - 0.02, simRing, 0.02], [0.4, still]),
      "ring-burst": sequence(3, [B.ring.windup + B.ring.recover - 0.48, simRing, 0.48], [0.4, still]),
      roar: sequence(2, [B.roar.time - 0.02, simRoar, 0.02], [0.6, still]),
      broken: sequence(1, [B.stun - 0.5, simBroken, 0.5], [0.6, still]),
      dying: sequence(1, [1.8 - 0.6, simDying, 0.6]),
      "phase2-idle": sequence(2, [600, still]),
      "phase3-idle": sequence(3, [600, still]),
      flash: (v, t) => {
        restBoss(v);
        still(v, t);
        v.flash = Math.max(0, 0.09 - Math.abs((t % 1) - 0.47));
      },
      // Extras: whole moves in one loop, for motion strips.
      "swipe-twice": sequence(3, [0.2, still], [swipeTwiceTime(WIND3), simSwipeTwice], [0.4, still]),
      "fan-twice": sequence(3, [B.fan.windup + 0.32 + B.fan.recover, simFan], [0.4, still]),
      leap: sequence(1, [0.2, still], [B.leap.crouch, simCrouch], [airTime(1), simAir], [B.leap.fall, simFall], [landTime(1), simLand], [0.5, still]),
      "get-up": sequence(1, [1.2, simBroken, B.stun - 1.2], [0.8, still]),
      "walk-fast": sequence(3, [600, simIdle(E.speed * 1.35)]),
    },
  };
}

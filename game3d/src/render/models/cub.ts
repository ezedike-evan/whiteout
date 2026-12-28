// The Yeti Cub: Lofi's companion. About 0.9 m tall, the same family as Lofi but rounder and cuter:
// big shiny eyes, a little smile, and a gold scarf whose loose end trails behind it.
//
// One skinned mesh + ink hull + an unlit glow layer (eye highlights and the revive ring) = 3 draw
// calls. Posed from the CubView through the pose / puppet layer in yeti-parts.ts.

import type * as THREE from "three";
import { COLOR, TUNE, m } from "../../config";
import type { CubState, CubView } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import type { Demo, Model } from "./types";
import {
  type Blob,
  P,
  POSE_N,
  Puppet,
  addPose,
  arcBand,
  blobGeo,
  clamp01,
  damp,
  decal,
  easeIn,
  easeOut,
  fur,
  lidShape,
  mixPose,
  oval,
  overshoot,
  pose,
  ribbon,
  smooth,
  span,
  spike,
  sunlit,
} from "./yeti-parts";

const SNOW = COLOR.snow;
const BLUE = COLOR.lofiBlue;
const GOLD = COLOR.gold;
const INK = COLOR.ink;
const SHADE = COLOR.furShade;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- shape

const HEAD: Blob = { c: [0, 0.6, 0.01], rx: 0.27, ryUp: 0.25, ryDown: 0.215, rz: 0.255 };
const BODY: Blob = { c: [0, 0.24, 0], rx: 0.185, ryUp: 0.2, ryDown: 0.19, rz: 0.17, taper: 0.2 };

const EYE_X = 0.077;
const EYE_Y = -0.018;
const MASK_Y = -0.034;

const SHOULDER: V3 = [0.15, 0.33, 0];
const ELBOW_Y = 0.23;
const HAND_Y = 0.125;
const HIP: V3 = [0.085, 0.15, 0];
const FOOT: V3 = [0.1, 0, 0.02];
const ANKLE: V3 = [0, 0.06, -0.01];

/** The revive ring: this many pips light up one after another round a ring of this radius. */
const PIPS = 16;
const RING_R = 0.62;

function ring(theta: number, back: number, k = 1): [number, number, number] {
  const t = theta * DEG;
  const b = back * DEG;
  const x = Math.sin(t) * Math.cos(b);
  const y = Math.cos(t) * Math.cos(b);
  const z = -Math.sin(b);
  return [Math.atan2(x, z) / DEG, Math.asin(y) / DEG, k];
}

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  rig.fur = { color: COLOR.snow, length: 0.036 };
  rig.bone("body", "root", [0, 0.27, 0]);
  rig.bone("torso", "body", BODY.c);
  rig.bone("tail", "body", [0, 0.17, -0.15]);
  rig.bone("head", "body", [0, 0.42, 0]);
  rig.bone("lids", "head", [0, HEAD.c[1] + EYE_Y + 0.069, HEAD.c[2] + HEAD.rz]);
  for (const [n, s] of [["L", 1], ["R", -1]] as const) {
    rig.bone(`arm${n}`, "body", [s * SHOULDER[0], SHOULDER[1], 0]);
    rig.bone(`fore${n}`, "body", [s * SHOULDER[0], ELBOW_Y, 0]);
    rig.bone(`hand${n}`, "body", [s * SHOULDER[0], HAND_Y, 0]);
    rig.bone(`leg${n}`, "body", [s * HIP[0], HIP[1], 0]);
    rig.bone(`foot${n}`, "body", [s * FOOT[0], FOOT[1], FOOT[2]]);
  }
  // scarf ends: a short one in front (as in the 2D art) and a long one behind that trails
  rig.bone("scarfF", "body", [0.115, 0.345, 0.125]);
  rig.bone("scarfA", "body", [0.1, 0.35, -0.13]);
  rig.bone("scarfB", "scarfA", [0.105, 0.235, -0.155]);
  // revive ring: flat on the ground under the root, one bone per pip so they can pop in
  rig.bone("ring", "root", [0, 0.03, 0]);
  for (let i = 0; i < PIPS; i++) {
    const a = ((i + 0.5) / PIPS) * TAU;
    rig.bone(`pip${i}`, "ring", [Math.sin(a) * RING_R, 0.038, Math.cos(a) * RING_R]);
  }

  // ---- body
  rig.add(blobGeo(BODY, 14, 10), { bone: "torso", color: SNOW, pos: BODY.c });
  const hem: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) hem.push([22.5 + i * 45, -38, i % 2 ? 1 : 1.12]);
  fur(rig, BODY, hem, { bone: "torso", color: SNOW, r: 0.06, h: 0.066, lean: [0, -0.85, 0] });
  fur(rig, BODY, [[128, 18], [-128, 18], [180, 8, 1.1]], { bone: "torso", color: SNOW, r: 0.046, h: 0.06, lean: [0, -0.5, 0] });
  const mark = (a: [number, number], b: [number, number], back = false) =>
    rig.add(ribbon(BODY, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b], 0.024, { lift: 0.005, back }), { bone: "torso", color: SHADE, pos: BODY.c, outline: false });
  mark([-0.07, -0.02], [-0.03, -0.075]);
  mark([0.035, -0.07], [0.08, -0.015]);
  mark([-0.06, -0.03], [-0.015, -0.085], true);
  mark([0.03, -0.08], [0.075, -0.025], true);
  spike(rig, [0, 0.19, -0.16], [0, 0.75, -1], { bone: "tail", color: SNOW, r: 0.062, h: 0.13 });
  spike(rig, [0.05, 0.175, -0.15], [0.75, 0.3, -1], { bone: "tail", color: SNOW, r: 0.042, h: 0.08, seg: 5 });
  spike(rig, [-0.05, 0.175, -0.15], [-0.75, 0.3, -1], { bone: "tail", color: SNOW, r: 0.042, h: 0.08, seg: 5 });

  // ---- gold scarf: a fat band on the shoulders under the head, a knot, and the two loose ends.
  // Every piece is a gold shell with its normals tipped up over a slightly smaller core that carries
  // the ink outline: the scarf keeps a lit gold tone from every side. (Shaded like the fur it turned
  // khaki whenever the Cub's back was in shadow, and stopped reading from behind.)
  const gold = (shell: THREE.BufferGeometry, core: THREE.BufferGeometry, bone: string, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]) => {
    rig.add(sunlit(shell, rot), { bone, color: GOLD, pos, rot, scale, outline: false });
    rig.add(core, { bone, color: GOLD, pos, rot, scale });
  };
  /** A flat strip of scarf: w x h x d. */
  const strip = (bone: string, w: number, h: number, d: number, pos: V3, rot: V3) => gold(G.box(w, h, d), G.box(w - 0.008, h - 0.008, d - 0.008), bone, pos, rot);
  gold(G.torus(0.152, 0.054, 6, 14), G.torus(0.152, 0.049, 6, 14), "body", [0, 0.362, 0], [Math.PI / 2, 0, 0], [1, 1, 0.85]);
  gold(G.ball(0.05, 8, 6), G.ico(0.042), "body", [0.118, 0.352, 0.118]);
  strip("scarfF", 0.085, 0.12, 0.03, [0.127, 0.283, 0.134], [-0.12, 0, 0.14]);
  strip("scarfF", 0.034, 0.05, 0.028, [0.115, 0.205, 0.143], [-0.12, 0, -0.06]);
  strip("scarfF", 0.034, 0.05, 0.028, [0.16, 0.21, 0.143], [-0.12, 0, 0.32]);
  // the end that hangs down the back is the widest: it is what the gameplay camera sees
  gold(G.ball(0.048, 8, 6), G.ico(0.04), "body", [0.1, 0.352, -0.128]);
  strip("scarfA", 0.108, 0.13, 0.032, [0.103, 0.29, -0.146], [0.14, 0, 0.05]);
  strip("scarfB", 0.1, 0.11, 0.03, [0.107, 0.185, -0.161], [0.06, 0, 0.03]);
  // a forked tip, so it reads as a scarf end and not a tag
  strip("scarfB", 0.04, 0.052, 0.028, [0.08, 0.11, -0.164], [0.06, 0, -0.16]);
  strip("scarfB", 0.04, 0.052, 0.028, [0.136, 0.11, -0.164], [0.06, 0, 0.2]);

  // ---- head
  rig.add(blobGeo(HEAD, 18, 12), { bone: "head", color: SNOW, pos: HEAD.c });
  fur(
    rig,
    HEAD,
    [
      ring(0, 0, 1.25), ring(33, 0, 1.1), ring(-33, 0, 1.1), ring(64, 0), ring(-64, 0),
      ring(98, 0, 1.12), ring(-98, 0, 1.12), ring(129, 0, 0.95), ring(-129, 0, 0.95),
      ring(0, 38, 1.1), ring(0, 76, 1.1), ring(180, 62), ring(0, -33, 0.85),
      ring(52, 44), ring(-52, 44), ring(104, 48, 1.05), ring(-104, 48, 1.05), ring(150, 52, 0.95), ring(-150, 52, 0.95),
    ],
    { bone: "head", color: SNOW, r: 0.062, h: 0.076 },
  );
  const hmark = (a: [number, number], b: [number, number]) =>
    rig.add(ribbon(HEAD, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b], 0.025, { lift: 0.005, back: true }), { bone: "head", color: SHADE, pos: HEAD.c, outline: false });
  hmark([-0.1, 0.07], [-0.05, 0.015]);
  hmark([0.035, 0.02], [0.09, 0.085]);

  // ---- face: big round eyes with highlights, a little smile
  const face = (shape: (readonly [number, number])[], color: number, lift: number, bone = "head", bulge = 0, rings = 2, layer: "toon" | "glow" = "toon") =>
    rig.add(decal(HEAD, shape, { lift, bulge, rings }), { bone, color, pos: HEAD.c, outline: false, layer });
  face(oval(0, MASK_Y, 0.214, 0.16, 2.7, 26), INK, 0.005, "head", 0, 3);
  face(oval(0, MASK_Y, 0.178, 0.124, 2.7, 26), BLUE, 0.011, "head", 0, 3);
  rig.add(ribbon(HEAD, [[-0.05, -0.116], [-0.028, -0.134], [0, -0.141], [0.028, -0.134], [0.05, -0.116]], 0.021, { lift: 0.016 }), { bone: "head", color: INK, pos: HEAD.c, outline: false });
  for (const s of [1, -1]) {
    const px = s * EYE_X + 0.007;
    const py = EYE_Y - 0.007;
    face(oval(s * EYE_X, EYE_Y, 0.081, 0.089, 2, 18), INK, 0.015);
    face(oval(s * EYE_X, EYE_Y, 0.058, 0.066, 2, 18), SNOW, 0.019, "head", 0.006);
    face(oval(px, py, 0.041, 0.045, 2, 12), INK, 0.029, "head", 0, 1);
    // the shine: unlit, so the eyes sparkle on the shadow side too
    face(oval(px + 0.016, py + 0.019, 0.015, 0.016, 2, 8), 0xffffff, 0.033, "head", 0, 1, "glow");
    face(oval(px - 0.014, py - 0.02, 0.007, 0.007, 2, 6), 0xffffff, 0.033, "head", 0, 1, "glow");
    // eyelids, folded away at rest; they come down for a blink and when it is knocked out
    face(lidShape(s * EYE_X, EYE_Y, 0.062, 0.07, 0, 9), BLUE, 0.037, "lids");
    face(
      [
        [s * EYE_X - 0.064, EYE_Y - 0.009],
        [s * EYE_X + 0.064, EYE_Y - 0.009],
        [s * EYE_X + 0.064, EYE_Y + 0.009],
        [s * EYE_X - 0.064, EYE_Y + 0.009],
      ],
      INK,
      0.04,
      "lids",
      0,
      1,
    );
  }

  // ---- limbs
  for (const [n, s] of [["L", 1], ["R", -1]] as const) {
    const x = s * SHOULDER[0];
    rig.add(G.capsule(0.057, 0.06, 8), { bone: `arm${n}`, color: SNOW, pos: [x, (SHOULDER[1] + ELBOW_Y) / 2, 0] });
    rig.add(G.capsule(0.054, 0.06, 8), { bone: `fore${n}`, color: SNOW, pos: [x, (ELBOW_Y + HAND_Y) / 2 + 0.012, 0] });
    rig.add(G.ball(0.076, 10, 8), { bone: `hand${n}`, color: BLUE, pos: [x, HAND_Y - 0.006, 0], scale: [1, 0.96, 1.08] });
    rig.add(G.ball(0.033, 6, 4), { bone: `hand${n}`, color: BLUE, pos: [x - s * 0.052, HAND_Y + 0.008, 0.048] });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.5;
      spike(rig, [x + Math.cos(a) * 0.047, HAND_Y + 0.082, Math.sin(a) * 0.047], [Math.cos(a), -0.45, Math.sin(a)], { bone: `hand${n}`, color: SNOW, r: 0.03, h: 0.034, seg: 5 });
    }
    rig.add(G.capsule(0.057, 0.03, 8), { bone: `leg${n}`, color: SNOW, pos: [s * HIP[0], HIP[1] - 0.045, 0] });
    rig.add(G.ball(1, 10, 8), { bone: `foot${n}`, color: BLUE, pos: [s * FOOT[0], 0.056, FOOT[2] + 0.028], scale: [0.086, 0.056, 0.122] });
  }

  // ---- revive ring (glow layer): a dark track with gold pips that fill it
  rig.add(arcBand(RING_R - 0.07, RING_R + 0.07, 0, TAU, 40), { bone: "ring", layer: "glow", color: INK, pos: [0, 0.03, 0] });
  for (let i = 0; i < PIPS; i++) {
    const a0 = ((i + 0.14) / PIPS) * TAU;
    const a1 = ((i + 0.86) / PIPS) * TAU;
    rig.add(arcBand(RING_R - 0.042, RING_R + 0.042, a0, a1, 2), { bone: `pip${i}`, layer: "glow", color: GOLD, pos: [0, 0.038, 0] });
  }
  return rig.build();
}

// ---------------------------------------------------------------- key poses

const STAND = pose(null, {
  lids: 0.02,
  hands: { at: [0.255, -0.1, 0.03] },
  feet: { at: FOOT },
});

// Hop attack: springs off the ground with the right arm cocked -> the swipe -> lands.
const ATK_HOP = pose(STAND, {
  body: [0, 0.07, 0.02],
  lean: [0.28, -0.55, 0],
  torso: [0.94, 1.08],
  head: [-0.18, 0.42, 0],
  handR: { at: [-0.31, 0.13, -0.15], fist: 1.35 },
  handL: { at: [0.2, 0.0, 0.17] },
  feet: { at: [0.085, -0.2, -0.05], pitch: 0.6, body: true },
  tail: [-0.5, 0],
});
const ATK_HIT = pose(STAND, {
  body: [0, 0.03, 0.09],
  lean: [0.42, 0.5, 0],
  torso: [1.04, 0.97],
  head: [-0.3, -0.36, 0],
  handR: { at: [0.04, 0.37, 0.52], model: true, fist: 1.75 },
  handL: { at: [0.25, -0.02, -0.12] },
  footL: { at: [0.1, 0, 0.1] },
  footR: { at: [-0.1, 0.03, -0.09], pitch: 0.5 },
  tail: [-0.6, -0.3],
});
const ATK_END = pose(ATK_HIT, {
  body: [0, -0.02, 0.07],
  lean: [0.34, 0.85, 0],
  head: [-0.2, -0.6, 0],
  handR: { at: [0.32, 0.3, 0.3], model: true, fist: 1.35 },
  footR: { at: [-0.1, 0, -0.07], pitch: 0.2 },
});

// Throw: reaches under Lofi -> leans back hauling them up -> heaves forward and up.
const THR_GRAB = pose(STAND, {
  body: [0, -0.06, 0.04],
  lean: [0.36, 0, 0],
  torso: [1.08, 0.9],
  head: [-0.2, 0, 0],
  hands: { at: [0.16, -0.05, 0.25], fist: 1.2 },
  feet: { at: [0.12, 0, 0.0] },
});
const THR_LIFT = pose(STAND, {
  body: [0, -0.03, -0.03],
  lean: [-0.32, 0, 0],
  torso: [1.04, 0.95],
  head: [-0.25, 0, 0],
  hands: { at: [0.15, 0.3, 0.18], fist: 1.3, length: 1.7 },
  feet: { at: [0.12, 0, 0.02] },
  tail: [0.4, 0],
});
const THR_HEAVE = pose(STAND, {
  body: [0, 0.04, 0.09],
  lean: [0.48, 0, 0],
  torso: [0.92, 1.12],
  head: [-0.42, 0, 0],
  hands: { at: [0.13, 0.4, 0.36], fist: 1.6, length: 2 },
  feet: { at: [0.1, 0.03, -0.05], pitch: 0.6 },
  tail: [-0.7, 0],
});

/** Knocked out: lying on its left side, eyes shut. */
const DOWN = pose(STAND, {
  body: [-0.2, -0.056, 0],
  lean: [0.1, 0, -1.4],
  torso: [1.03, 0.98],
  head: [0.12, 0.1, 0.12],
  lids: 2.05,
  handL: { at: [0.2, 0.02, 0.2] },
  handR: { at: [-0.02, -0.03, 0.25] },
  footL: { at: [0.1, -0.27, 0.03], pitch: 0.5, body: true },
  footR: { at: [-0.05, -0.25, 0.13], pitch: 0.4, body: true },
  tail: [0.3, 0],
});
/** Revive: springs up, arms thrown wide. */
const POP = pose(STAND, {
  body: [0, 0.17, 0],
  torso: [0.9, 1.15],
  head: [-0.28, 0, 0],
  hands: { at: [0.31, 0.3, 0.04], fist: 1.25, length: 1.3 },
  feet: { at: [0.11, 0.08, 0.0], pitch: 0.55 },
  tail: [-0.7, 0],
});
/** Bark: a hop with the right arm waving. */
const BARK = pose(STAND, {
  body: [0, 0.1, 0],
  lean: [-0.14, 0, 0.06],
  torso: [0.95, 1.07],
  head: [-0.3, 0, 0.12],
  handR: { at: [-0.3, 0.34, 0.06], fist: 1.3, length: 1.3 },
  handL: { at: [0.28, -0.04, 0.05] },
  feet: { at: [0.1, 0.06, 0.02], pitch: 0.45 },
  tail: [-0.6, 0],
});

const STATE_ID: Record<CubState, number> = { move: 0, attack: 1, throw: 2, down: 3 };
const TOP = TUNE.cub.speed;
const BARK_TIME = 0.32;
const POP_TIME = 0.5;

// ---------------------------------------------------------------- model

export class CubModel implements Model<CubView> {
  readonly root: THREE.Object3D;
  private rig: RigInstance;
  private pup: Puppet;
  private pips: THREE.Bone[] = [];
  private cur = new Float32Array(POSE_N);
  private from = new Float32Array(POSE_N);
  private tgt = new Float32Array(POSE_N);
  private state = -1;
  private lastT = 0;
  /** Render seconds since the current state began (CubView.t restarts while it moves, so it cannot be used). */
  private segT = 0;
  private velF = 0;
  private velL = 0;
  private stride = 0;
  private barkTick = -1;
  private barkT = 9;
  private popT = 9;
  private ringK = 0;
  private scarf = 0.12;

  constructor() {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
    this.pup = new Puppet(this.rig, { ankle: ANKLE, spinPivot: [0, 0, 0] });
    for (let i = 0; i < PIPS; i++) this.pips.push(this.rig.bones[`pip${i}`]);
    this.cur.set(STAND);
    this.from.set(STAND);
    this.pup.apply(this.cur);
    this.rig.bones.ring.scale.setScalar(0);
  }

  update(v: CubView, dt: number, time: number) {
    const cur = this.cur;
    const tgt = this.tgt;
    const b = this.rig.bones;

    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const a = damp(12, dt);
    this.velF += ((v.vx * ch + v.vz * sh) / TOP - this.velF) * a;
    this.velL += ((v.vx * sh - v.vz * ch) / TOP - this.velL) * a;
    const speed = Math.hypot(this.velF, this.velL);
    this.stride += dt * (6 + 13 * Math.min(1.2, speed));

    // a bark is announced by the tick going up
    if (this.barkTick < 0) this.barkTick = v.barkTick;
    else if (v.barkTick !== this.barkTick) {
      this.barkTick = v.barkTick;
      this.barkT = 0;
    }

    const sid = STATE_ID[v.state];
    const timed = v.state === "attack" || v.state === "throw";
    if (sid !== this.state || (timed && v.t < this.lastT - 1e-4)) {
      if (this.state === STATE_ID.down && sid !== STATE_ID.down) this.popT = 0;
      this.from.set(cur);
      this.state = sid;
      this.segT = 0;
    }
    this.lastT = v.t;
    this.segT += dt;
    this.barkT += dt;
    this.popT += dt;

    let k = 1;
    switch (v.state) {
      case "move": {
        this.free(time, speed);
        if (this.popT < POP_TIME) {
          // revive pop: shoots up stretched, comes down and settles
          const w = this.popT < 0.1 ? easeOut(this.popT / 0.1) : 1 - smooth(span(this.popT, 0.16, POP_TIME));
          addPose(tgt, STAND, POP, w);
          const settle = Math.exp(-Math.max(0, this.popT - 0.3) * 14) * Math.sin(Math.max(0, this.popT - 0.3) * 30);
          tgt[P.TSY] -= 0.1 * settle;
          tgt[P.TSX] += 0.07 * settle;
        } else if (this.barkT < BARK_TIME) {
          const w = Math.sin((this.barkT / BARK_TIME) * Math.PI);
          addPose(tgt, STAND, BARK, w);
          tgt[P.ARX] += 0.07 * Math.sin(this.barkT * 46) * w;
          tgt[P.ARY] += 0.03 * Math.cos(this.barkT * 46) * w;
        }
        k = smooth(this.segT / 0.12);
        break;
      }

      case "attack":
        if (!v.swung) {
          tgt.set(ATK_HOP);
          k = easeOut(v.t / 0.045);
        } else {
          const r = span(v.t, 0.08, 0.26);
          if (r < 0.3) mixPose(tgt, ATK_HIT, ATK_END, easeOut(r / 0.3));
          else mixPose(tgt, ATK_END, STAND, smooth(span(r, 0.3, 1)));
        }
        break;

      case "throw": {
        const t = v.t;
        if (t < 0.05) tgt.set(THR_GRAB);
        else if (t < 0.12) mixPose(tgt, THR_GRAB, THR_LIFT, smooth(span(t, 0.05, 0.12)));
        else if (t < 0.17) mixPose(tgt, THR_LIFT, THR_HEAVE, easeOut(span(t, 0.12, 0.17)));
        else mixPose(tgt, THR_HEAVE, STAND, smooth(span(t, 0.23, 0.35)));
        k = easeOut(t / 0.04);
        break;
      }

      case "down": {
        tgt.set(DOWN);
        // slow breathing; a bounce when it hits the snow
        const breath = Math.sin(time * 1.7);
        tgt[P.TSY] += 0.025 * breath;
        tgt[P.TSX] -= 0.012 * breath;
        const after = this.segT - 0.22;
        if (after > 0) {
          const bounce = Math.exp(-after * 9) * Math.abs(Math.sin(after * 15));
          tgt[P.BY] += 0.04 * bounce;
          tgt[P.FRY] += 0.05 * bounce;
          tgt[P.ARY] += 0.05 * bounce;
        }
        k = easeIn(this.segT / 0.22);
        break;
      }
    }
    mixPose(cur, this.from, tgt, k);

    if (v.state === "move") {
      // a quick blink now and then
      const bt = (time + 1.3) % 2.9;
      if (bt < 0.14) cur[P.LIDS] += (2.05 - cur[P.LIDS]) * Math.sin((bt / 0.14) * Math.PI);
    }

    this.pup.apply(cur);
    b.root.scale.set(v.sx, v.sy, v.sx);
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);

    // ---- scarf: the long end lags behind the motion and flutters; it flips up in hops
    const lively = v.state === "down" ? 0 : 1;
    const want = 0.12 + lively * (1.0 * clamp01(this.velF) + 0.45 * Math.abs(this.velL) + 0.5 * clamp01(-this.velF) + 3 * Math.max(0, cur[P.BY]));
    this.scarf += (want - this.scarf) * damp(9, dt);
    const flutter = lively * Math.min(1, speed + 0.15);
    b.scarfA.rotation.set(this.scarf + 0.05 * Math.sin(time * 2.3) + 0.1 * flutter * Math.sin(time * 15), 0, -0.5 * this.velL * lively);
    b.scarfB.rotation.x = 0.45 * this.scarf + 0.05 * Math.sin(time * 2.3 - 1) + 0.28 * flutter * Math.sin(time * 15 - 1.3);
    b.scarfF.rotation.set(-0.5 * clamp01(this.velF) * lively + 0.05 * Math.sin(time * 2.1 + 1), 0, 0.04 * Math.sin(time * 1.7));

    // ---- revive ring: only while down; the pips fill as reviveT runs out
    const down = v.state === "down";
    this.ringK += ((down ? 1 : 0) - this.ringK) * damp(down ? 12 : 20, dt);
    if (this.ringK < 0.02) b.ring.scale.setScalar(0);
    else {
      b.ring.scale.setScalar(down ? overshoot(this.ringK) : this.ringK);
      b.ring.rotation.y = -time * 0.35;
      const filled = clamp01(1 - v.reviveT / TUNE.cub.revive) * PIPS;
      for (let i = 0; i < PIPS; i++) {
        const f = clamp01(filled - i);
        // the pip being filled right now throbs
        this.pips[i].scale.setScalar(f <= 0 ? 0 : overshoot(f) * (f < 1 ? 1 + 0.18 * Math.sin(time * 16) : 1));
      }
    }
  }

  /** Idle and run, blended by speed. */
  private free(time: number, speed: number) {
    const tgt = this.tgt;
    tgt.set(STAND);
    const r = clamp01(speed);
    const idle = 1 - r;

    // idle: bouncy breathing, a curious head, a wagging tail
    const breath = Math.sin(time * 3);
    tgt[P.TSY] = 1 + 0.03 * breath * idle;
    tgt[P.TSX] = 1 - 0.018 * breath * idle;
    tgt[P.BY] = 0.006 * breath * idle;
    tgt[P.HDY] = 0.006 * breath * idle;
    tgt[P.HY] = 0.2 * Math.sin(time * 0.8) * idle;
    tgt[P.HR] = 0.07 * Math.sin(time * 1.3 + 1) * idle;
    tgt[P.HP] = -0.06 * idle;
    tgt[P.ALY] += 0.008 * breath * idle;
    tgt[P.ARY] += 0.008 * breath * idle;
    tgt[P.TY] = 0.5 * Math.sin(time * 7) * idle;
    tgt[P.TP] = -0.2 * idle;
    if (r < 0.02) return;

    // run: a quick scurry, arms flung back, leaning hard into it
    const df = this.velF / speed;
    const dl = this.velL / speed;
    const s = Math.sin(this.stride);
    const c = Math.cos(this.stride);
    const c2 = Math.cos(2 * this.stride);
    const reach = 0.15 * r;
    const kickL = Math.max(0, -s) * Math.max(0, c);
    const kickR = Math.max(0, s) * Math.max(0, -c);
    tgt[P.FLX] += dl * reach * s;
    tgt[P.FLZ] += df * reach * s;
    tgt[P.FLY] = 0.09 * r * Math.max(0, c) + 0.1 * r * kickL;
    tgt[P.FLP] = r * df * (0.7 * Math.max(0, -s) + 1.3 * kickL - 0.4 * Math.max(0, s));
    tgt[P.FRX] -= dl * reach * s;
    tgt[P.FRZ] -= df * reach * s;
    tgt[P.FRY] = 0.09 * r * Math.max(0, -c) + 0.1 * r * kickR;
    tgt[P.FRP] = r * df * (0.7 * Math.max(0, s) + 1.3 * kickR - 0.4 * Math.max(0, -s));

    tgt[P.BY] += r * (-0.015 + 0.035 * c2);
    tgt[P.PITCH] = 0.34 * this.velF;
    tgt[P.ROLL] = -0.26 * this.velL + 0.07 * r * s;
    tgt[P.YAW] = -0.16 * r * s * df;
    tgt[P.TSY] += 0.04 * r * Math.cos(2 * this.stride + 0.5);
    tgt[P.TSX] -= 0.025 * r * Math.cos(2 * this.stride + 0.5);

    tgt[P.ALX] += 0.03 * r;
    tgt[P.ARX] -= 0.03 * r;
    tgt[P.ALZ] += r * (-0.1 * df - 0.07 * s * df);
    tgt[P.ARZ] += r * (-0.1 * df + 0.07 * s * df);
    tgt[P.ALY] += r * (0.06 + 0.03 * s);
    tgt[P.ARY] += r * (0.06 - 0.03 * s);

    tgt[P.HP] += -0.6 * tgt[P.PITCH];
    tgt[P.HR] += -0.5 * tgt[P.ROLL];
    tgt[P.HDY] += 0.01 * r * Math.cos(2 * this.stride - 0.9);
    tgt[P.TP] = -0.5 * r + 0.3 * r * Math.sin(2 * this.stride + 0.8);
    tgt[P.TY] *= idle;
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo
// Presets mirror game/src/entities/Cub.ts. Offsets put the default still (time 0.5) on the telling frame.

function clear(v: CubView, state: CubState, t: number) {
  v.state = state;
  v.t = t;
  v.y = 0;
  v.vx = v.vz = 0;
  v.sx = v.sy = 1;
  v.bob = 0;
  v.flash = 0;
  v.warn = null;
  v.hp = v.maxHp;
  v.reviveT = 0;
  v.swung = false;
}

function simMove(v: CubView, time: number, vx: number, vz: number) {
  clear(v, "move", time % 0.5);
  v.vx = vx;
  v.vz = vz;
  const sp = Math.hypot(vx, vz) / TOP;
  v.bob = sp > 0.1 ? Math.abs(Math.sin(time * 18)) * m(5) * sp : 0;
}

function simAttack(v: CubView, t: number) {
  clear(v, "attack", t);
  if (t < 0.08) {
    v.sx = 0.9;
    v.sy = 1.1;
    v.vz = m(220);
  } else {
    v.swung = true;
    v.sx = 1.08;
    v.sy = 0.94;
  }
}

function simThrow(v: CubView, t: number) {
  clear(v, "throw", t);
  v.sx = 1.15 - Math.min(0.15, t);
  v.sy = 0.88 + Math.min(0.12, t);
  v.y = Math.max(0, Math.sin(Math.min(1, t / 0.3) * Math.PI) * m(16));
  v.tossCd = TUNE.toss.cd - t;
}

function simDown(v: CubView, t: number, reviveT: number) {
  clear(v, "down", t);
  v.hp = 0;
  v.sy = 0.8;
  v.reviveT = reviveT;
}

export function demo(): Demo<CubView> {
  const R = TUNE.cub.revive;
  return {
    size: 0.9,
    create: () => new CubModel(),
    view: () => ({
      x: 0,
      z: 0,
      y: 0,
      vx: 0,
      vz: 0,
      r: TUNE.cub.radius,
      heading: Math.PI / 2,
      hp: TUNE.cub.hp,
      maxHp: TUNE.cub.hp,
      dead: false,
      flash: 0,
      warn: null,
      sx: 1,
      sy: 1,
      bob: 0,
      state: "move",
      t: 0,
      order: "attack",
      reviveT: 0,
      tossCd: 0,
      swung: false,
      barkTick: 0,
    }),
    presets: {
      idle: (v, t) => simMove(v, t, 0, 0),
      run: (v, t) => simMove(v, t, 0, TOP),
      "run-strafe": (v, t) => simMove(v, t, TOP, 0),
      // the whole hop attack, then a breather
      attack: (v, time) => {
        const t = (time + 0.19) % 0.6;
        if (t < 0.26) simAttack(v, t);
        else simMove(v, time, 0, 0);
      },
      "attack-hop": (v, t) => simAttack(v, t % 0.08),
      throw: (v, time) => {
        const t = (time + 0.36) % 0.7;
        if (t < 0.35) simThrow(v, t);
        else simMove(v, time, 0, 0);
      },
      "throw-grab": (v, t) => simThrow(v, t % 0.05),
      // the revive timer runs out over 6 s and starts again
      down: (v, time) => {
        const t = (time + 3.2) % R;
        simDown(v, t, R - t);
      },
      // just knocked out: falls over, the ring is still empty
      "down-start": (v, time) => {
        const t = time % 3;
        simDown(v, t, R - t);
      },
      // the last second down, then the pop back up
      revive: (v, time) => {
        const p = (time + 0.59) % 2;
        if (p < 1) simDown(v, R - 1 + p, 1 - p);
        else simMove(v, time, 0, 0);
      },
      bark: (v, time) => {
        simMove(v, time, 0, 0);
        v.barkTick = Math.floor((time + 0.52) / 0.9);
      },
      flash: (v, t) => {
        simMove(v, t, 0, 0);
        v.flash = 0.08;
      },
    },
  };
}

// The Brute: big, slow, heavy. The 2D art (game/src/art/svgs.ts "brute") turned 3D: a wide barrel of
// a curse beast about 2.6 m tall, its face on the barrel itself (angry ember eyes under thick
// brows), ember cracks down the belly, small ice horns on top, short legs, and heavy arms that end
// in big lighter fists hanging just above the snow.
//
// One Rig, 3 draw calls. The legs slide in and out of the barrel: that is how it stomps, and how it
// keeps its feet on the ground while the sim lifts it (`y`) for the slam wind-up.

import * as THREE from "three";
import { COLOR, TUNE, m } from "../../config";
import { backOut, clamp, cubicOut, damp, lerp, smoothstep } from "../../core/math";
import type { EnemyView } from "../../sim/views";
import { G, OUTLINE, Rig, setNearFade, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import {
  alongY,
  disc,
  drive,
  flicker,
  frame,
  kick,
  lathe,
  latheGeo,
  mockEnemy,
  patch,
  rest,
  ribbon,
  sat,
  simDying,
  simGone,
  simSpawn,
  simStagger,
  simUnborn,
  span,
  timeline,
  type P2,
  type Step,
} from "./curse-parts";
import type { Demo, Model } from "./types";

const B = TUNE.enemy.brute;

// The barrel: a body of revolution from Y0 to Y1, widest (RB) at chest height YM, squashed front to back.
const Y0 = 0.5;
const Y1 = 2.5;
const YM = 1.72;
const RB = 0.8;
const DEPTH = 0.84;
function barrel(y: number): number {
  const u = y < YM ? (YM - y) / (YM - Y0) : (y - YM) / (Y1 - YM);
  return u >= 1 ? 0 : RB * Math.pow(1 - Math.pow(u, 2.5), 0.4);
}

// Joints of the left side (+X) in the rest pose. The right side is the mirror image.
const HIP_Y = 0.72;
const LEG_X = 0.4;
const SHOULDER: V3 = [0.9, 1.9, 0];
const ELBOW: V3 = [1.06, 1.18, 0.1];
const WRIST: V3 = [0.52, 0.58, 0.27];
const FIST: V3 = [0.48, 0.34, 0.3];
/** Height of the middle of a fist that rests on the ground. */
const FIST_GROUND = 0.3;
/** The game spawns the death burst this high (src/sim/Enemy.ts). */
const BURST_Y = 1.1;
/** How much leg is hidden inside the barrel, ready to slide out. */
const LEG_SPARE = 0.3;

// For planting the fists: the arm as two links in the (y, z) plane.
const SH_Y = SHOULDER[1] - HIP_Y;
const D1Y = ELBOW[1] - SHOULDER[1];
const D1Z = ELBOW[2] - SHOULDER[2];
const D2Y = FIST[1] - ELBOW[1];
const D2Z = FIST[2] - ELBOW[2];

/**
 * Shoulder angle that puts the fists at height `h` (in root space) in front of the body, for a torso
 * pitched forward by `th`, lifted by `ty`, with the elbows bent by `bend`.
 */
function plant(h: number, th: number, ty: number, bend: number): number {
  const cb = Math.cos(bend);
  const sb = Math.sin(bend);
  const dy = D1Y + D2Y * cb - D2Z * sb;
  const dz = D1Z + D2Y * sb + D2Z * cb;
  const reach = Math.hypot(dy, dz);
  const k = clamp((h - HIP_Y - ty - SH_Y * Math.cos(th)) / reach, -1, 1);
  return Math.atan2(-dz, dy) + Math.acos(k) - th;
}

const CRACK_R: P2[] = [
  [-0.44, 1.6],
  [-0.2, 1.36],
  [-0.35, 1.13],
  [-0.2, 0.93],
];
const CRACK_L: P2[] = [
  [0.4, 1.68],
  [0.22, 1.4],
  [0.39, 1.18],
  [0.28, 0.96],
];
const CRACK_BACK: P2[] = [
  [0.05, 2.02],
  [-0.18, 1.72],
  [0.1, 1.44],
  [-0.12, 1.16],
  [0.04, 0.94],
];

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  rig.fur = { color: COLOR.curse, length: 0.12 };
  const skin = lathe(barrel, DEPTH);
  const pt = new THREE.Vector3();
  const nr = new THREE.Vector3();
  const on = (x: number, y: number, lift = 0): V3 => {
    skin(x, y, pt, nr);
    return [pt.x + nr.x * lift, pt.y + nr.y * lift, pt.z + nr.z * lift];
  };
  const limb = (bone: string, a: V3, b: V3, ra: number, rb: number) => {
    const d: V3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    rig.add(new THREE.CylinderGeometry(ra, rb, Math.hypot(d[0], d[1], d[2]), 10, 1, true), {
      bone,
      color: COLOR.curse,
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: alongY(d[0], d[1], d[2]),
    });
  };

  rig.bone("torso", "root", [0, HIP_Y, 0]);
  for (const s of [1, -1]) {
    const sd = s > 0 ? "L" : "R";
    const at = (p: V3): V3 => [p[0] * s, p[1], p[2]];
    rig.bone("arm" + sd, "torso", at(SHOULDER));
    rig.bone("fore" + sd, "arm" + sd, at(ELBOW));
    rig.bone("fist" + sd, "fore" + sd, at(WRIST));
    rig.bone("leg" + sd, "root", [LEG_X * s, HIP_Y, 0]);
    rig.bone("brow" + sd, "torso", on(0.29 * s, 2.02));
    rig.bone("eye" + sd, "torso", on(0.27 * s, 1.87));
  }

  rig.add(latheGeo(barrel, Y0, Y1, 13, 18), { bone: "torso", color: COLOR.curse, scale: [1, 1, DEPTH] });

  for (const s of [1, -1]) {
    const sd = s > 0 ? "L" : "R";
    const at = (p: V3, dx = 0, dy = 0, dz = 0): V3 => [(p[0] + dx) * s, p[1] + dy, p[2] + dz];

    // Arm: shoulder ball, upper arm, elbow, a forearm that thickens toward the wrist, and the fist.
    rig.add(G.ball(0.36, 14, 10), { bone: "arm" + sd, color: COLOR.curse, pos: at(SHOULDER) });
    limb("arm" + sd, at(SHOULDER), at(ELBOW), 0.26, 0.215);
    rig.add(G.ball(0.235, 12, 8), { bone: "fore" + sd, color: COLOR.curse, pos: at(ELBOW) });
    limb("fore" + sd, at(ELBOW), at(WRIST), 0.215, 0.3);
    rig.add(G.ico(0.33, 1), { bone: "fist" + sd, color: COLOR.curseHi, pos: at(FIST), scale: [1.02, 0.88, 1.08], flat: true });
    for (let i = -1; i <= 1; i++) {
      rig.add(G.ico(0.105, 0), { bone: "fist" + sd, color: COLOR.curseHi, pos: at(FIST, i * 0.17, 0.1, 0.27), flat: true });
    }

    // Leg: a column that reaches up into the barrel (rounded on top, a haunch when the barrel
    // tips off it), and a broad foot with three toes.
    rig.add(new THREE.CylinderGeometry(0.25, 0.28, 0.86, 10, 1, true), { bone: "leg" + sd, color: COLOR.curse, pos: [LEG_X * s, 0.48, -0.02] });
    rig.add(G.ball(0.26, 12, 8), { bone: "leg" + sd, color: COLOR.curse, pos: [LEG_X * s, 0.9, -0.02] });
    rig.add(G.ball(0.3, 12, 8), { bone: "leg" + sd, color: COLOR.curseHi, pos: [LEG_X * s, 0.126, 0.1], scale: [0.95, 0.42, 1.25] });
    for (let i = -1; i <= 1; i++) {
      rig.add(G.ball(0.085, 8, 6), { bone: "leg" + sd, color: COLOR.curseHi, pos: [LEG_X * s + i * 0.17, 0.085, 0.43] });
    }

    // Face: an ember eye with a hot core, and a thick ink brow that cuts across the top of it.
    rig.add(patch(disc(0.27 * s, 1.87, 0.13), skin, { lift: 0.02, skirt: 0.05, rings: 2, sub: 1 }), { bone: "eye" + sd, layer: "glow", color: COLOR.ember });
    rig.add(patch(disc(0.255 * s, 1.86, 0.05, 8), skin, { lift: 0.03, skirt: 0, rings: 1, sub: 1 }), { bone: "eye" + sd, layer: "glow", color: COLOR.emberCore });
    skin(0.29 * s, 2.02, pt, nr);
    rig.add(G.box(0.5, 0.13, 0.2), {
      bone: "brow" + sd,
      color: COLOR.ink,
      pos: on(0.29 * s, 2.02, -0.01),
      rot: frame([nr.x, nr.y, nr.z], [Math.cos(0.36), s * Math.sin(0.36), 0]),
    });
  }

  // Small ice horns on top, the left one bigger (as drawn).
  rig.add(G.cone(0.15, 0.54, 5), { bone: "torso", color: COLOR.iceArt, pos: [0.37, 2.54, 0.04], rot: alongY(0.36, 1, 0.05), flat: true });
  rig.add(G.cone(0.125, 0.42, 5), { bone: "torso", color: COLOR.iceArt, pos: [-0.34, 2.5, 0.04], rot: alongY(-0.42, 1, 0.05), flat: true });

  // Ember cracks: two down the belly, one down the back, each with a hot core.
  const crack = (pts: P2[], w: number[], back = false) => {
    const flip = back ? ([1, 1, -1] as V3) : 1;
    rig.add(ribbon(pts, w, skin, { lift: 0.018, skirt: 0.05, sub: 3 }), { bone: "torso", layer: "glow", color: COLOR.ember, scale: flip });
    rig.add(ribbon(pts, w.map((x) => x * 0.24), skin, { lift: 0.028, skirt: 0, sub: 3 }), { bone: "torso", layer: "glow", color: COLOR.emberCore, scale: flip });
  };
  crack(CRACK_R, [0, 0.1, 0.085, 0]);
  crack(CRACK_L, [0, 0.1, 0.085, 0]);
  crack(CRACK_BACK, [0, 0.1, 0.11, 0.09, 0], true);
  return rig.build();
}

export class BruteModel implements Model<EnemyView> {
  private rig: RigInstance;
  readonly root;
  private base: THREE.Bone;
  private torso: THREE.Bone;
  private armL: THREE.Bone;
  private armR: THREE.Bone;
  private foreL: THREE.Bone;
  private foreR: THREE.Bone;
  private legL: THREE.Bone;
  private legR: THREE.Bone;
  private browL: THREE.Bone;
  private browR: THREE.Bone;
  private eyeL: THREE.Bone;
  private eyeR: THREE.Bone;
  private browY: number;
  private walk = 0;
  private stride = 0;
  private step = 0;
  private phase: number;

  /** `phase` offsets the idle cycles so two brutes do not breathe in step. */
  constructor(phase = Math.random() * 60) {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.prop });
    setNearFade(this.rig.toon, 4.2);
    this.root = this.rig.root;
    const b = this.rig.bones;
    this.base = b.root;
    this.torso = b.torso;
    this.armL = b.armL;
    this.armR = b.armR;
    this.foreL = b.foreL;
    this.foreR = b.foreR;
    this.legL = b.legL;
    this.legR = b.legR;
    this.browL = b.browL;
    this.browR = b.browR;
    this.eyeL = b.eyeL;
    this.eyeR = b.eyeR;
    this.browY = b.browL.position.y;
    this.phase = phase;
  }

  update(v: EnemyView, dt: number, time: number) {
    const T = time + this.phase;
    const st = v.t;
    // The slam frame ("act") is one sim step on which the sim still holds the wind-up's stretch
    // (0.9 / 1.12); its squash (1.2 / 0.8) only starts a step later. The hit frame has to look like
    // the hit, so the model squashes here already.
    const slam = v.state === "act";
    const sx = slam ? 1.2 : v.sx;
    const sy = slam ? 0.8 : Math.max(0.001, v.sy);

    // Stomping walk on the sim's step clock (bob = |sin(t * 7)|): one leg slides up into the barrel
    // and slams down while the body rocks over the other. When it stops to wind up, the stride it was
    // in fades out with `walk` instead of snapping to a stand.
    const speed = Math.hypot(v.vx, v.vz) / B.speed;
    this.walk += ((v.state === "chase" ? clamp(speed, 0, 1) : 0) - this.walk) * damp(8, dt);
    if (v.state === "chase") {
      this.stride = st * 7;
      this.step = v.bob;
    }
    const w = v.state === "chase" || v.state === "windup" ? this.walk : 0;
    const s = Math.sin(this.stride);
    const c = Math.cos(this.stride);
    const swing = 0.24 * Math.cos(this.stride - 0.5) * w;
    const flex = 0.12 * Math.cos(this.stride - 1.1) * w;

    // Torso: offset from the hips, and pitch (+ = bowing forward), roll, yaw.
    let tx = -0.07 * s * w;
    let ty = 0.012 * Math.sin(T * 2.2) + (this.step - 0.03) * w;
    let tz = 0;
    let pitch = 0.13;
    let roll = 0.085 * s * w;
    let yaw = 0.1 * c * w;
    // Arms: shoulder swing (- = forward and up), spread (+ = away from the body), elbow bend (- = flexed).
    let shL = 0.03 * Math.sin(T * 2.2 + 1) - swing;
    let shR = 0.03 * Math.sin(T * 2.2 + 1) + swing;
    let spread = 0.04;
    let elL = -0.08 - 0.12 * w - flex;
    let elR = -0.08 - 0.12 * w + flex;
    // Legs: swing at the hip (+ = foot back) and lift.
    let lgL = 0.4 * c * w;
    let lgR = -0.4 * c * w;
    let upL = 0.23 * Math.pow(Math.max(0, s), 0.7) * w;
    let upR = 0.23 * Math.pow(Math.max(0, -s), 0.7) * w;
    // Face: brow slant (+ = angrier), brow height, eye size and how open the eyes are.
    let frown = 0;
    let browUp = 0;
    let eye = 1;
    let lid = 1;
    let glow = 1 + 0.13 * Math.sin(T * 3.1);

    switch (v.state) {
      case "spawn": {
        // Heaves itself up out of the snow (the sim's sy 0 -> 1), hunched, hands first.
        const u = sat(st / 0.55);
        pitch = lerp(0.6, 0.13, backOut(span(u, 0.35, 1)));
        shL = shR = -0.7 * (1 - span(u, 0.3, 0.9));
        spread = 0.04 + 0.35 * (1 - u);
        elL = elR = -0.08 - 0.5 * (1 - u);
        lid = 0.15 + 0.85 * backOut(span(u, 0.55, 0.85));
        glow = 2.2 - 1.2 * u;
        break;
      }
      case "chase": {
        // The stride (above), nodding once per step.
        pitch = 0.14 + 0.04 * Math.cos(2 * this.stride) * w;
        break;
      }
      case "windup": {
        // Rears up: both arms swing out and round to high overhead, then it holds there, shaking.
        const u = sat(st / B.windup);
        const up = cubicOut(span(u, 0, 0.45));
        const hold = span(u, 0.45, 1);
        const shake = span(u, 0.6, 1);
        const raise = -3 * up - 0.2 * hold;
        const bend = -0.35 * Math.sin(Math.PI * up) - 0.12 * up;
        // Added to what is left of the stride, so the walk runs out under the rising arms.
        tx += Math.sin(time * 70) * 0.012 * shake;
        roll += Math.sin(time * 53) * 0.012 * shake;
        pitch = lerp(0.14, -0.24, up) - 0.1 * hold;
        shL += raise;
        shR += raise;
        spread = 0.04 + 0.55 * Math.sin(Math.PI * up) - 0.1 * up;
        elL += bend;
        elR += bend;
        frown = 0.12 * up;
        eye = 1 + 0.2 * u;
        glow = 1.25 + 1.5 * u + 0.4 * Math.sin(time * 36) * u;
        break;
      }
      case "act":
      case "recover": {
        // The slam: both fists are in the ground on the first frame. It stays bowed over them, then
        // slowly straightens, the fists the last thing to leave the ground.
        const t = v.state === "act" ? 0 : st;
        const jolt = kick(t, 22, 9);
        const rise = smoothstep(span(t, 0.42, 0.95));
        const free = smoothstep(span(t, 0.55, 0.92));
        const bend = lerp(-0.85, -0.08, rise);
        pitch = lerp(0.6, 0.13, rise) + 0.1 * jolt;
        ty = lerp(-0.14, 0, rise) - 0.04 * jolt;
        yaw = 0.06 * kick(t, 30, 8);
        shL = shR = lerp(plant(FIST_GROUND / sy, pitch, ty, bend), 0, free);
        elL = elR = bend;
        spread = lerp(-0.12, 0.04, free);
        frown = -0.1 * (1 - rise);
        lid = 0.55 + 0.45 * rise;
        glow = Math.max(0.7 + 0.3 * rise, 2.6 * (1 - span(t, 0, 0.15)));
        break;
      }
      case "stagger": {
        // A big hit: knocked back on its heels, arms thrown forward, one foot stepping back.
        const u = sat(st / 0.45);
        const hit = 1 - cubicOut(u);
        tz = -0.12 * hit;
        pitch = 0.13 - 0.5 * hit;
        roll = 0.1 * kick(st, 20, 6);
        shL = shR = -1.1 * hit;
        spread = 0.04 + 0.5 * hit;
        elL = elR = -0.08 - 0.5 * hit;
        lgR = 0.45 * hit;
        upR = 0.14 * Math.sin(Math.PI * sat(u * 1.6));
        frown = -0.25 * hit;
        browUp = 0.04 * hit;
        lid = 0.5 + 0.5 * u;
        glow = 0.7 + 0.3 * u;
        break;
      }
      case "dying": {
        // Shrinks to nothing (the sim's sx = sy -> 0), thrown back, white hot.
        const u = sat(st / 0.18);
        pitch = 0.13 - 0.7 * u;
        shL = shR = -1.6 * u;
        spread = 0.04 + 0.7 * u;
        glow = 2 + 3 * u;
        break;
      }
    }

    // Poise: a light hit only makes it flash, and shudder a little.
    if (v.flash > 0 && v.state !== "stagger" && v.state !== "dying") pitch -= 0.05 * Math.min(1, v.flash / 0.08);

    // Squash and stretch about the ground point, like the 2D sprite. Dying, it shrinks toward its
    // middle instead, where the game spawns the burst.
    this.base.scale.set(sx, sy, sx);
    this.base.position.y = v.state === "dying" ? BURST_Y * (1 - sy) : 0;
    this.torso.position.set(tx, HIP_Y + ty, tz);
    this.torso.rotation.set(pitch, yaw, roll);
    // The arms hang from the shoulders: they stay plumb while the barrel rocks.
    this.armL.rotation.set(shL, 0, spread - 0.7 * roll);
    this.armR.rotation.set(shR, 0, -spread - 0.7 * roll);
    this.foreL.rotation.x = elL;
    this.foreR.rotation.x = elR;
    // Feet stay on the ground when the sim lifts the body: the legs slide out of the barrel, and the
    // barrel itself only rises part of the way (it rears up, it does not levitate).
    const lift = v.y / sy;
    const out = Math.min(lift * 0.5, LEG_SPARE);
    this.torso.position.y -= lift - out;
    this.legL.position.y = HIP_Y + upL - lift;
    this.legR.position.y = HIP_Y + upR - lift;
    this.legL.rotation.x = lgL;
    this.legR.rotation.x = lgR;
    this.browL.rotation.z = frown;
    this.browR.rotation.z = -frown;
    this.browL.position.y = this.browR.position.y = this.browY + browUp;
    this.eyeL.scale.set(eye, eye * lid, 1);
    this.eyeR.scale.set(eye, eye * lid, 1);

    const warned = v.flash <= 0 && v.warn !== null;
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    // On the frames the body is filled with ember, the eyes and cracks go white hot so they still show.
    this.rig.setGlow(warned ? Math.max(glow, 4.5) : glow);
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

// The brute's states as Enemy.ts runs them (updateBrute), facing where the mock view faces.
const simChase: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, B.speed);
  v.bob = Math.abs(Math.sin(t * 7)) * m(5);
};
const simWindup: Step = (v, t) => {
  const k = Math.min(1, t / B.windup);
  v.state = "windup";
  v.t = t;
  drive(v, Math.max(0, B.speed - m(1200) * t));
  v.y = Math.sin(k * Math.PI * 0.5) * m(30);
  v.sx = 1 - 0.1 * k;
  v.sy = 1 + 0.12 * k;
  v.warn = k > 0.6 ? flicker(t) : null;
};
/**
 * The slam frame ("act") is one sim step: back on the ground (y = 0) but still with the wind-up's
 * stretch. Then "recover" for 1.0 s: sx 1.2 -> 1, sy 0.8 -> 1 over 0.2 s.
 */
const simSlam: Step = (v, t) => {
  if (t < 1 / 60) {
    v.state = "act";
    v.t = 0;
    v.sx = 0.9;
    v.sy = 1.12;
    return;
  }
  v.state = "recover";
  v.t = t;
  v.sx = 1.2 - Math.min(0.2, t);
  v.sy = 0.8 + Math.min(0.2, t);
};

export function demo(): Demo<EnemyView> {
  return {
    size: 3.1,
    // Phase 0, so every copy in a strip is at the same point of its idle cycles.
    create: () => new BruteModel(0),
    view: () => mockEnemy("brute", B.radius, B.hp),
    // Each preset is named after the sim state it shows. Short states get a lead-in (the state the
    // sim comes from), timed so the viewer's default time of 0.5 s lands inside the state.
    presets: {
      chase: (v, t) => {
        rest(v);
        simChase(v, t);
      },
      spawn: timeline([0.22, simUnborn], [0.55, simSpawn], [0.4, simChase]),
      windup: timeline([0.1, simChase], [B.windup, simWindup]),
      // "act" is the slam: the last of the wind-up, then the impact (0.5 s = 0.05 s after it lands).
      act: timeline([0.45, (v, t) => simWindup(v, t + B.windup - 0.45)], [B.recover, simSlam]),
      recover: timeline([B.recover, simSlam], [0.3, simChase]),
      stagger: timeline([0.35, simChase], [0.45, simStagger(m(640) / B.mass)]),
      dying: timeline([0.4, simChase], [0.18, simDying], [0.25, simGone]),
      // Extras: the white hit flash (it keeps walking: poise), standing still, the whole slam in one loop.
      hit: (v, t) => {
        rest(v);
        simChase(v, t);
        v.flash = Math.max(0, 0.09 - Math.abs((t % 1) - 0.47));
      },
      idle: (v) => rest(v),
      attack: timeline([0.6, simChase], [B.windup, simWindup], [B.recover, simSlam]),
    },
  };
}

// The Imp: small, fast, annoying. The 2D star (game/src/art/svgs.ts "imp") turned into a spiky ball
// that floats just above the snow: a dark curse core, fat cone spikes all round, and the svg face
// (lighter diamond panel, slanted ember eyes, ember zigzag mouth) wrapped on the front.
//
// One Rig, 3 draw calls. Every spike has its own bone, so the mane can bristle, sweep back in the
// lunge and droop when it is dazed.

import * as THREE from "three";
import { COLOR, TUNE, m } from "../../config";
import { backOut, clamp, cubicOut, damp, lerp, smoothstep } from "../../core/math";
import type { EnemyView } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance } from "../toon";
import {
  alongY,
  drive,
  ellipsoid,
  flicker,
  kick,
  mirror,
  mockEnemy,
  patch,
  place,
  rest,
  ribbon,
  ring,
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

const I = TUNE.enemy.imp;

/** Height of the middle of the ball: the lowest spikes clear the ground by about 0.2 m. */
const C = 0.66;
/** Core radius, and how far the spike tips reach from the middle (0.94 m across). */
const R = 0.3;
const TIP = 0.47;
/** The svg star's core is about 22 px in radius. The face is drawn a little smaller, to stay off the steep rim of the ball. */
const PXM = R / 24.5;

interface Spike {
  x: number;
  y: number;
  z: number;
  tip: number;
}

/** Spike directions: `a` = angle round the face (90 deg = up), `back` = tilt toward the back. */
const SPIKES: Spike[] = [];
function spikeRing(count: number, a0: number, back: number, tip: number) {
  const b = (back * Math.PI) / 180;
  for (let i = 0; i < count; i++) {
    const a = ((a0 + (i * 360) / count) * Math.PI) / 180;
    SPIKES.push({ x: Math.cos(a) * Math.cos(b), y: Math.sin(a) * Math.cos(b), z: -Math.sin(b), tip });
  }
}
spikeRing(9, 90, 8, TIP); // the star of the 2D art, seen from the front
spikeRing(6, 30, 46, 0.45); // the back of the ball
spikeRing(1, 0, 90, 0.5); // tail

/** Axis that swings spike i toward the back (-Z), and one that lets it sag (-Y). */
const SWEEP: THREE.Vector3[] = [];
const DROOP: THREE.Vector3[] = [];
const PHASE: number[] = [];
SPIKES.forEach((s, i) => {
  const d = new THREE.Vector3(s.x, s.y, s.z);
  const sweep = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 0, -1));
  const droop = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, -1, 0));
  SWEEP.push(sweep.lengthSq() > 1e-6 ? sweep.normalize() : sweep.set(0, 0, 0));
  DROOP.push(droop.lengthSq() > 1e-6 ? droop.normalize() : droop.set(0, 0, 0));
  PHASE.push(i * 2.399);
});

// The face of the svg, in px relative to the middle of the star, y up.
const PANEL: P2[] = [
  [0, 20],
  [-12, 8],
  [-8, -8],
  [0, -16],
  [8, -8],
  [12, 8],
];
/** The eye on the model's right (-X): outer top, outer bottom, inner tip. Bigger than the svg's so it reads at 15 m. */
const EYE: P2[] = [
  [-17.5, 5.5],
  [-16, -7.5],
  [-1.6, -2.6],
];
const EYE_CORE: P2[] = [
  [-10.5, 0.4],
  [-10, -4.6],
  [-3.6, -2.6],
];
const MOUTH: P2[] = [
  [-12, -15.5],
  [-6, -9],
  [0, -16.8],
  [6, -9],
  [12, -15.5],
];

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  const face = ellipsoid(0, C, 0, R, R, R);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const on = (x: number, y: number): [number, number, number] => {
    face(x * PXM, y * PXM, p, n);
    return [p.x, p.y, p.z];
  };

  rig.bone("body", "root", [0, C, 0]);
  rig.bone("mane", "body", [0, C, 0]);
  SPIKES.forEach((s, i) => rig.bone("s" + i, "mane", [s.x * 0.25, C + s.y * 0.25, s.z * 0.25]));
  rig.bone("eyeL", "body", on(11.7, -1.5));
  rig.bone("eyeR", "body", on(-11.7, -1.5));
  rig.bone("mouth", "body", on(0, -13.5));

  rig.add(G.ball(R, 16, 12), { bone: "body", color: COLOR.curse, pos: [0, C, 0] });

  // Fat cones, sunk into the core so neighbours touch at the surface like the points of the star.
  SPIKES.forEach((s, i) => {
    const base = 0.22;
    const len = s.tip - base;
    const mid = base + len / 2;
    rig.add(new THREE.ConeGeometry(0.145, len, 8, 1, true), {
      bone: "s" + i,
      color: COLOR.curse,
      pos: [s.x * mid, C + s.y * mid, s.z * mid],
      rot: alongY(s.x, s.y, s.z),
    });
  });

  // Face: lighter diamond panel, ember eyes with a hot core, zigzag mouth.
  rig.add(patch(place(PANEL, PXM), face, { lift: 0.01, skirt: 0.03, rings: 5, sub: 4 }), { bone: "body", color: COLOR.curseHi, outline: false });
  const eye = place(EYE, PXM);
  const core = place(EYE_CORE, PXM);
  rig.add(patch(eye, face, { lift: 0.022, skirt: 0.04, rings: 3, sub: 3 }), { bone: "eyeR", layer: "glow", color: COLOR.ember });
  rig.add(patch(mirror(eye), face, { lift: 0.022, skirt: 0.04, rings: 3, sub: 3 }), { bone: "eyeL", layer: "glow", color: COLOR.ember });
  rig.add(patch(core, face, { lift: 0.03, skirt: 0 }), { bone: "eyeR", layer: "glow", color: COLOR.emberCore });
  rig.add(patch(mirror(core), face, { lift: 0.03, skirt: 0 }), { bone: "eyeL", layer: "glow", color: COLOR.emberCore });
  rig.add(ribbon(place(MOUTH, PXM), [0.02, 0.042, 0.042, 0.042, 0.02], face, { lift: 0.022, skirt: 0.04, sub: 4 }), {
    bone: "mouth",
    layer: "glow",
    color: COLOR.ember,
  });
  return rig.build();
}

const _axis = new THREE.Vector3();

export class ImpModel implements Model<EnemyView> {
  private rig: RigInstance;
  readonly root;
  private body: THREE.Bone;
  private mane: THREE.Bone;
  private eyeL: THREE.Bone;
  private eyeR: THREE.Bone;
  private mouth: THREE.Bone;
  private spikes: THREE.Bone[] = [];
  private leanF = 0;
  private leanS = 0;
  private phase: number;

  /** `phase` offsets the idle cycles so a pack of imps does not bob in step. */
  constructor(phase = Math.random() * 60) {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
    const b = this.rig.bones;
    this.body = b.body;
    this.mane = b.mane;
    this.eyeL = b.eyeL;
    this.eyeR = b.eyeR;
    this.mouth = b.mouth;
    for (let i = 0; i < SPIKES.length; i++) this.spikes.push(b["s" + i]);
    this.phase = phase;
  }

  update(v: EnemyView, dt: number, time: number) {
    const T = time + this.phase;
    const st = v.t;

    // Ground velocity in model space (forward = +Z, left = +X), in units of its chase speed.
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const k = damp(10, dt);
    this.leanF += (clamp((v.vx * ch + v.vz * sh) / I.speed, -1.6, 1.6) - this.leanF) * k;
    this.leanS += (clamp((v.vx * sh - v.vz * ch) / I.speed, -1.6, 1.6) - this.leanS) * k;
    // The lunge flies along lockDir, wherever the game has turned the root.
    const aim = Math.atan2(v.lockDir.x * sh - v.lockDir.z * ch, v.lockDir.x * ch + v.lockDir.z * sh);

    let x = 0;
    let y = C;
    let z = 0;
    let pitch = 0.16 * this.leanF;
    let roll = -0.3 * this.leanS;
    let yaw = 0;
    let twist = 0;
    let sx = v.sx;
    let sy = Math.max(0.001, v.sy);
    let sz = v.sx;
    let bristle = 1;
    let sweep = 0.25 * Math.max(0, this.leanF);
    let droop = 0;
    let jig = 0.05;
    let eye = 1;
    let eyeA = 1;
    let eyeB = 1;
    let lid = 1;
    let jaw = 1;
    let glow = 1 + 0.14 * Math.sin(T * 5.3);

    switch (v.state) {
      case "spawn": {
        // Rises out of the snow: flat and wide at first (the sim's sy 0 -> 1), then pops off the ground.
        const u = sat(st / 0.55);
        y = TIP * sy + (C - TIP) * smoothstep(span(u, 0.4, 1)) - 0.05 * (1 - u);
        bristle = 0.3 + 0.7 * backOut(span(u, 0.35, 0.95));
        lid = 0.12 + 0.88 * backOut(span(u, 0.55, 0.85));
        jaw = 0.5 + 0.9 * span(u, 0.6, 1);
        roll += Math.sin(u * 17) * 0.14 * (1 - u);
        glow = 2.2 - 1.2 * u;
        break;
      }
      case "chase": {
        y += 0.045 * Math.sin(T * 4.7) + v.bob * 0.6;
        pitch += 0.05 * Math.sin(T * 9.4);
        roll += 0.06 * Math.sin(T * 3.1);
        twist = 0.12 * Math.sin(T * 2.3);
        jaw = 1 + 0.3 * Math.sin(T * 11);
        break;
      }
      case "windup": {
        // Crouches and coils backward, shaking harder and glowing hotter until it lets go.
        const u = sat(st / I.windup);
        const e = cubicOut(span(u, 0, 0.4));
        const shake = u * u;
        x = Math.sin(time * 83) * 0.014 * shake;
        y = C - 0.11 * e;
        z = -0.17 * e;
        pitch -= 0.2 * e;
        roll += Math.sin(time * 61) * 0.035 * shake;
        yaw = aim * e;
        twist = -0.7 * e;
        bristle = 1 + 0.3 * e + 0.06 * Math.sin(time * 47) * shake;
        eye = 1 + 0.45 * e;
        jaw = 1 + e;
        glow = 1.3 + 1.7 * u + 0.5 * Math.sin(time * 40) * u;
        break;
      }
      case "act": {
        // The lunge: a dart. The sim's stretch (sy 1.15) goes along the flight line, not upward.
        const u = sat(st / I.lungeTime);
        const go = cubicOut(span(u, 0, 0.35));
        sz = 1 + (v.sy - 1) * lerp(5, 2.8, u);
        sx = sy = v.sx;
        y = C - 0.11 + 0.05 * go;
        z = lerp(-0.17, 0.22, go);
        pitch = 0.05;
        roll = 0;
        yaw = aim;
        twist = -0.7 + (0.7 + Math.PI * 2) * cubicOut(u);
        sweep = 1;
        bristle = 0.92;
        eye = 1.5;
        jaw = 2.1;
        glow = 3.2;
        break;
      }
      case "recover": {
        // Springs back out of the dart shape, then hangs there dazed.
        const u = sat(st / I.recover);
        const out = 1 - u;
        const s = ring(st, 24, 8);
        sz = 1 + 0.42 * s;
        sx = sy = 1 - 0.15 * s;
        y = C - 0.09 * out + 0.03 * Math.sin(st * 11) * out;
        z = 0.22 * (1 - cubicOut(span(u, 0, 0.5)));
        pitch += 0.18 * out;
        roll += 0.34 * Math.sin(st * 12.5) * out;
        yaw = aim * (1 - span(u, 0, 0.3)) + 0.3 * Math.sin(st * 8.2) * out;
        twist = 0.9 * kick(st, 13, 5);
        droop = 0.5 * out;
        jig = 0.05 + 0.3 * out;
        eyeA = 1 + 0.4 * Math.sin(st * 10) * out;
        eyeB = 1 - 0.4 * Math.sin(st * 10) * out;
        lid = lerp(0.45, 1, smoothstep(span(u, 0.55, 1)));
        jaw = 0.55 + 0.45 * u;
        glow = 0.72 + 0.28 * u * u;
        break;
      }
      case "stagger": {
        // Knocked onto its back, spikes thrown forward by the blow.
        const u = sat(st / 0.3);
        const hit = 1 - cubicOut(u);
        y += 0.05 * hit;
        z -= 0.1 * hit;
        pitch -= 0.75 * hit;
        roll += 0.3 * kick(st, 30, 7);
        sweep = -0.7 * hit;
        jig = 0.05 + 0.25 * hit;
        eye = 1.15;
        lid = 0.22 + 0.78 * smoothstep(span(u, 0.6, 1));
        jaw = 1 + 1.3 * hit;
        glow = 0.6 + 0.4 * u;
        break;
      }
      case "dying": {
        // Implodes, spinning, white hot. The game spawns the burst when it is gone.
        const u = sat(st / 0.18);
        sx = sy = sz = Math.max(0.001, v.sx);
        y = lerp(C, 0.45, u);
        pitch = -0.5 * u;
        yaw = u * u * 7;
        bristle = 1 + 0.5 * u;
        eye = 1 + 0.8 * u;
        jaw = 2;
        glow = 2 + 3 * u;
        break;
      }
    }

    this.body.position.set(x, y, z);
    this.body.rotation.set(pitch, yaw, roll);
    this.body.scale.set(sx, sy, sz);
    this.mane.rotation.z = twist;
    for (let i = 0; i < this.spikes.length; i++) {
      const sp = this.spikes[i];
      const w = Math.sin(T * 6.3 + PHASE[i]) * jig;
      _axis.copy(SWEEP[i]).multiplyScalar(sweep + w).addScaledVector(DROOP[i], droop + w * 0.5);
      const ang = _axis.length();
      if (ang > 1e-4) sp.quaternion.setFromAxisAngle(_axis.multiplyScalar(1 / ang), ang);
      else sp.quaternion.identity();
      sp.scale.setScalar(bristle * (1 + 0.04 * Math.sin(T * 4.1 + PHASE[i])));
    }
    this.eyeL.scale.set(eye * eyeA, eye * eyeA * lid, 1);
    this.eyeR.scale.set(eye * eyeB, eye * eyeB * lid, 1);
    this.mouth.scale.set(1, jaw, 1);

    const warned = v.flash <= 0 && v.warn !== null;
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    // On the frames the body is filled with ember, the eyes go white hot so they still show.
    this.rig.setGlow(warned ? Math.max(glow, 4.5) : glow);
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

// The imp's states as Enemy.ts runs them (updateImp), facing where the mock view faces.
const simChase: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, I.speed);
  v.bob = Math.abs(Math.sin(t * 14)) * m(4);
};
const simWindup: Step = (v, t) => {
  v.state = "windup";
  v.t = t;
  drive(v, Math.max(0, I.speed - m(1600) * t));
  v.warn = flicker(t);
  v.sx = 1.15;
  v.sy = 0.85;
};
const simAct: Step = (v, t) => {
  v.state = "act";
  v.t = t;
  drive(v, I.lungeSpeed);
  v.sx = 0.85;
  v.sy = 1.15;
};
const simRecover: Step = (v, t) => {
  v.state = "recover";
  v.t = t;
  drive(v, Math.max(0, I.lungeSpeed - m(1800) * t));
};

export function demo(): Demo<EnemyView> {
  return {
    size: 1.3,
    // Phase 0, so every copy in a strip is at the same point of its idle cycles.
    create: () => new ImpModel(0),
    view: () => mockEnemy("imp", I.radius, I.hp),
    // Each preset is named after the sim state it shows. Short states get a lead-in (the state the
    // sim comes from), timed so the viewer's default time of 0.5 s lands in the middle of the state.
    presets: {
      chase: (v, t) => {
        rest(v);
        simChase(v, t);
      },
      spawn: timeline([0.22, simUnborn], [0.55, simSpawn], [0.4, simChase]),
      windup: timeline([0.2, simChase], [I.windup, simWindup]),
      act: timeline([I.windup, simWindup], [I.lungeTime, simAct]),
      recover: timeline([I.lungeTime, simAct], [I.recover, simRecover]),
      stagger: timeline([0.35, simChase], [0.3, simStagger(m(230))]),
      dying: timeline([0.4, simChase], [0.18, simDying], [0.25, simGone]),
      // Extras: the white hit flash, standing still, and the whole attack in one loop.
      hit: timeline([0.47, simChase], [0.3, simStagger(m(230))]),
      hover: (v) => rest(v),
      attack: timeline([0.4, simChase], [I.windup, simWindup], [I.lungeTime, simAct], [I.recover, simRecover]),
    },
  };
}

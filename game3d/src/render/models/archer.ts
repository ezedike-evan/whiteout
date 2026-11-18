// The Archer: keeps its distance and shoots. The 2D art (game/src/art/svgs.ts "archer") turned 3D:
// a tall, narrow six-sided curse crystal (pointed hood, waist, flared skirt) that floats above the
// snow, a lighter inner panel down its front face, ONE big ember eye, and ice shards at its sides
// like stubby wings.
//
// Its tell: while it aims, an ember shard forms and grows above its head, pointing where it faces.
//
// One Rig, 3 draw calls.

import * as THREE from "three";
import { COLOR, SHARD_LIFT, TUNE, m } from "../../config";
import { backOut, clamp, cubicOut, damp, lerp, smoothstep } from "../../core/math";
import type { EnemyView } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import {
  crystal,
  drive,
  facet,
  flicker,
  frame,
  kick,
  mockEnemy,
  patch,
  rest,
  ring,
  sat,
  simDying,
  simGone,
  simSpawn,
  simStagger,
  simUnborn,
  span,
  timeline,
  type Step,
} from "./curse-parts";
import type { Demo, Model } from "./types";

const A = TUNE.enemy.archer;

// Heights of the crystal's rings (m): bottom tip, skirt flare, waist, shoulders, top tip.
const YB = 0.18;
const YF = 0.3;
const YW = 0.755;
const YS = 1.245;
const YT = 1.56;
// Corner radius of the hexagon at the flare, the waist and the shoulders.
const RF = 0.28;
const RW = 0.15;
const RS = 0.22;
/** A hexagon's flats are this much nearer the axis than its corners. */
const APO = Math.cos(Math.PI / 6);
/** The eye sits on the front face, just under the shoulders. */
const EYE_Y = 1.13;
const EYE_Z = APO * (RS + ((RW - RS) * (YS - EYE_Y)) / (YS - YW));
const PUPIL_Z = 0.05;
const WING_Y = 1.02;
/** Where the ember shard forms: above the tip of the hood. */
const SHARD_Y = 1.98;

/**
 * The charge glint: a thin four-ray star across the shard, facing where it points. Whoever the shard
 * is aimed at sees the shard itself end-on (its small cross-section), so this is what carries the
 * tell from the front at 15 m. Rays reach rx / ry; `inner` is the radius of the corners between them.
 */
function glintGeo(rx: number, ry: number, inner: number, thick: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const rim = (i: number, out: number[]) => {
    const a = (i * Math.PI) / 4;
    out.push(Math.cos(a) * (i % 2 ? inner : rx), Math.sin(a) * (i % 2 ? inner : ry), 0);
  };
  for (let i = 0; i < 8; i++) {
    pos.push(0, 0, thick);
    rim(i, pos);
    rim(i + 1, pos);
    pos.push(0, 0, -thick);
    rim(i + 1, pos);
    rim(i, pos);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  rig.bone("body", "root", [0, YW, 0]);
  rig.bone("skirt", "body", [0, YW, 0]);
  rig.bone("eye", "body", [0, EYE_Y, EYE_Z]);
  rig.bone("pupil", "eye", [0, EYE_Y, EYE_Z + PUPIL_Z]);
  rig.bone("wingL", "body", [0.17, WING_Y, 0]);
  rig.bone("wingR", "body", [-0.17, WING_Y, 0]);
  rig.bone("shard", "root", [0, SHARD_Y, 0]);
  rig.bone("motes", "root", [0, SHARD_Y, 0]);
  rig.bone("glint", "root", [0, SHARD_Y, 0]);

  // The crystal: four six-sided pieces that share their rings, a flat face to the front.
  const turn = Math.PI / 6;
  const hex = (top: number, bottom: number, h: number) => new THREE.CylinderGeometry(top, bottom, h, 6, 1, false, turn);
  const point = (r: number, h: number) => new THREE.ConeGeometry(r, h, 6, 1, false, turn);
  rig.add(point(RS, YT - YS), { bone: "body", color: COLOR.curse, pos: [0, (YT + YS) / 2, 0], flat: true });
  rig.add(hex(RS, RW, YS - YW), { bone: "body", color: COLOR.curse, pos: [0, (YS + YW) / 2, 0], flat: true });
  rig.add(hex(RW, RF, YW - YF), { bone: "skirt", color: COLOR.curse, pos: [0, (YW + YF) / 2, 0], flat: true });
  rig.add(point(RF, YF - YB), { bone: "skirt", color: COLOR.curse, pos: [0, (YF + YB) / 2, 0], rot: [Math.PI, 0, 0], flat: true });

  // Lighter inner panel: a long kite down the front face, from the hood to just above the waist.
  const hood = facet(YS, APO * RS, YT, 0);
  const chest = facet(YS, APO * RS, YW, APO * RW);
  const panel = { lift: 0.008, skirt: 0.02, rings: 1, sub: 1 };
  rig.add(
    patch(
      [
        [0, 1.43],
        [-0.088, YS],
        [0.088, YS],
      ],
      hood,
      panel,
    ),
    { bone: "body", color: COLOR.curseHi, outline: false },
  );
  rig.add(
    patch(
      [
        [-0.088, YS],
        [-0.092, 1.19],
        [0, 0.78],
        [0.092, 1.19],
        [0.088, YS],
      ],
      chest,
      panel,
    ),
    { bone: "body", color: COLOR.curseHi, outline: false },
  );

  // The eye: an ink socket, a big ember iris and a hot core.
  rig.add(G.ball(0.15, 14, 8), { bone: "body", color: COLOR.ink, pos: [0, EYE_Y, EYE_Z - 0.012], scale: [1, 1, 0.3], outline: false });
  rig.add(G.ball(0.12, 14, 10), { bone: "eye", layer: "glow", color: COLOR.ember, pos: [0, EYE_Y, EYE_Z + 0.008], scale: [1, 1, 0.42] });
  rig.add(G.ball(0.046, 10, 8), { bone: "pupil", layer: "glow", color: COLOR.emberCore, pos: [0, EYE_Y, EYE_Z + PUPIL_Z], scale: [0.9, 1.2, 0.5] });

  // Ice shards at its sides: three crystals fanning out from each shoulder, flat like fins.
  const shards: { dir: V3; rx: number; ry: number; front: number; back: number; drop: number }[] = [
    { dir: [0.82, 0.55, -0.14], rx: 0.085, ry: 0.045, front: 0.34, back: 0.13, drop: 0 },
    { dir: [1, -0.04, -0.1], rx: 0.072, ry: 0.04, front: 0.27, back: 0.11, drop: 0.045 },
    { dir: [0.74, -0.64, -0.08], rx: 0.064, ry: 0.038, front: 0.24, back: 0.1, drop: 0.08 },
  ];
  for (const side of [1, -1]) {
    for (const s of shards) {
      const l = Math.hypot(s.dir[0], s.dir[1], s.dir[2]);
      const d: V3 = [(s.dir[0] / l) * side, s.dir[1] / l, s.dir[2] / l];
      rig.add(crystal(4, s.rx, s.ry, s.front, s.back), {
        bone: side > 0 ? "wingL" : "wingR",
        color: COLOR.iceArt,
        pos: [0.17 * side + d[0] * s.back, WING_Y - s.drop + d[1] * s.back, d[2] * s.back],
        rot: frame(d, [-d[1], d[0], 0]),
        flat: true,
      });
    }
  }

  // The ember shard it charges: a kite along +Z with a white-hot head, and four sparks that spiral in.
  // Big on purpose: seen end-on from the target 15 m away, its cross-section is all there is.
  rig.add(crystal(4, 0.235, 0.145, 0.62, 0.32), { bone: "shard", layer: "glow", color: COLOR.ember, pos: [0, SHARD_Y, 0] });
  rig.add(crystal(4, 0.1, 0.07, 0.27, 0.18), { bone: "shard", layer: "glow", color: COLOR.emberCore, pos: [0, SHARD_Y, 0.46] });
  // Six sparks in a ring around it, pointing in: they start wide (a tell that can be seen from the
  // front the moment the aim begins) and close in as the shard fills out.
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    rig.add(crystal(4, 0.045, 0.045, 0.16, 0.07), {
      bone: "motes",
      layer: "glow",
      color: i % 2 ? COLOR.emberCore : COLOR.ember,
      pos: [Math.cos(a) * 0.34, SHARD_Y + Math.sin(a) * 0.34, 0],
      rot: frame([-Math.cos(a), -Math.sin(a), 0], [0, 0, 1]),
    });
  }
  // The glint across the shard (see glintGeo): the part of the tell that is seen from the front.
  rig.add(glintGeo(0.47, 0.58, 0.115, 0.035), { bone: "glint", layer: "glow", color: COLOR.ember, pos: [0, SHARD_Y, 0] });
  return rig.build();
}

export class ArcherModel implements Model<EnemyView> {
  private rig: RigInstance;
  readonly root;
  private body: THREE.Bone;
  private skirt: THREE.Bone;
  private eye: THREE.Bone;
  private pupil: THREE.Bone;
  private wingL: THREE.Bone;
  private wingR: THREE.Bone;
  private shard: THREE.Bone;
  private motes: THREE.Bone;
  private glint: THREE.Bone;
  private leanF = 0;
  private leanS = 0;
  private dragF = 0;
  private dragS = 0;
  private phase: number;

  /** `phase` offsets the idle cycles so a group does not float in step. */
  constructor(phase = Math.random() * 60) {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
    const b = this.rig.bones;
    this.body = b.body;
    this.skirt = b.skirt;
    this.eye = b.eye;
    this.pupil = b.pupil;
    this.wingL = b.wingL;
    this.wingR = b.wingR;
    this.shard = b.shard;
    this.motes = b.motes;
    this.glint = b.glint;
    this.phase = phase;
  }

  update(v: EnemyView, dt: number, time: number) {
    const T = time + this.phase;
    const st = v.t;

    // Ground velocity in model space (forward = +Z, left = +X), in units of its top speed. The body
    // leans into it at once; the skirt and the wings follow late.
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const f = clamp((v.vx * ch + v.vz * sh) / A.speed, -1.5, 1.5);
    const s = clamp((v.vx * sh - v.vz * ch) / A.speed, -1.5, 1.5);
    const k = damp(8, dt);
    const k2 = damp(3.5, dt);
    this.leanF += (f - this.leanF) * k;
    this.leanS += (s - this.leanS) * k;
    this.dragF += (f - this.dragF) * k2;
    this.dragS += (s - this.dragS) * k2;
    // Where it aims: the locked point, seen from the model.
    const dx = v.lockPoint.x - v.x;
    const dz = v.lockPoint.z - v.z;
    const af = dx * ch + dz * sh;
    const as = dx * sh - dz * ch;
    const aimYaw = clamp(Math.atan2(as, af), -0.7, 0.7);
    const aimPitch = clamp(Math.atan2(SHARD_Y - SHARD_LIFT, Math.hypot(af, as)), 0, 0.3);

    let x = 0;
    let y = YW;
    let z = 0;
    let pitch = 0.28 * this.leanF;
    let roll = -0.32 * this.leanS;
    let yaw = 0;
    let sx = v.sx;
    let sy = Math.max(0.001, v.sy);
    let sz = v.sx;
    let skX = 0.6 * (this.leanF - this.dragF) + 0.04 * Math.sin(T * 2.1 + 1);
    let skZ = -0.6 * (this.leanS - this.dragS);
    let flare = 1;
    let wUp = 0.1 * Math.sin(T * 2.9);
    let wBack = 0.3 * Math.abs(this.dragF) + 0.2 * Math.abs(this.dragS);
    let eye = 1;
    let lid = 1;
    let pupil = 1;
    let px = 0;
    let py = 0;
    let shard = 0;
    let shardY = SHARD_Y;
    let shardZ = 0;
    let shardPitch = 0;
    let smear = 1;
    let spin = 0;
    let motes = 0;
    let glint = 0;
    let glintPitch = 0;
    let glintRoll = 0;
    let glow = 1 + 0.14 * Math.sin(T * 4.1);

    switch (v.state) {
      case "spawn": {
        // Grows out of the snow like an ice spike (the sim's sy 0 -> 1), then the wings snap open.
        const u = sat(st / 0.55);
        y = YW * sy;
        roll += Math.sin(u * 15) * 0.1 * (1 - u);
        wUp = -1.25 * (1 - backOut(span(u, 0.55, 0.95)));
        lid = 0.1 + 0.9 * backOut(span(u, 0.6, 0.9));
        glow = 2.2 - 1.2 * u;
        break;
      }
      case "chase": {
        y += 0.05 * Math.sin(T * 2.6) + v.bob * 0.3;
        roll += 0.035 * Math.sin(T * 1.7);
        lid = T % 3.7 < 0.13 ? 0.12 : 1;
        px = 0.014 * Math.sin(T * 0.83);
        py = 0.008 * Math.sin(T * 1.31);
        break;
      }
      case "windup": {
        // Aims: rises, leans back and lifts its wings while the shard grows. Once the aim is locked
        // (the last 30%) the shard is drawn back and everything shakes.
        const u = sat(st / A.windup);
        const e = cubicOut(span(u, 0, 0.45));
        const lock = span(u, 0.7, 1);
        x = Math.sin(time * 90) * 0.008 * lock;
        y += 0.07 * e + 0.02 * Math.sin(T * 2.6);
        z = -0.05 * e - 0.05 * lock;
        pitch -= 0.16 * e + 0.06 * lock;
        yaw = aimYaw * e;
        flare = 1 + 0.1 * e;
        wUp = 0.7 * e + 0.12 * lock + 0.03 * Math.sin(time * 45) * lock;
        wBack = 0.35 * e + 0.2 * lock;
        eye = 1 + 0.28 * e;
        pupil = 1 + 0.6 * u;
        shard = (0.3 * cubicOut(span(u, 0, 0.12)) + 0.7 * smoothstep(span(u, 0.05, 0.85))) * (1 + 0.06 * Math.sin(time * 55) * lock);
        shardZ = -0.13 * lock * lock;
        shardPitch = aimPitch * e;
        spin = T * 5 + u * u * 14;
        motes = span(u, 0, 0.08) * (1 - span(u, 0.8, 0.97));
        // The glint pops open on the first frames (so the aim reads at once, from any distance),
        // keeps growing with the charge and throbs once the aim is locked.
        glint = backOut(span(u, 0, 0.18)) * (0.55 + 0.45 * u) * (1 + 0.06 * Math.sin(time * 34) + 0.1 * Math.sin(time * 55) * lock);
        glintPitch = shardPitch;
        glintRoll = 0.1 * Math.sin(time * 7);
        glow = 1.2 + 1.2 * u + 0.3 * Math.sin(time * 38) * u;
        break;
      }
      case "act":
      case "recover": {
        // The shot has left: kicked back by the recoil, wings thrown forward, the eye blinking.
        const u = sat(st / 0.4);
        const r1 = ring(st, 16, 9);
        // The game's shard flies from the archer's ground point at SHARD_LIFT. For the first few
        // frames what is left of the charged shard streaks down into it, so the two read as one shot.
        const leave = span(st, 0, 0.09);
        shard = 0.9 * (1 - leave) * (1 - leave);
        shardY = lerp(SHARD_Y, SHARD_LIFT + 0.1, Math.pow(leave, 1.4));
        shardZ = A.shardSpeed * st;
        shardPitch = lerp(0.95, 0.15, leave);
        smear = 1.9;
        // Muzzle flash: the glint snaps to an X where the shard was charged, and is gone in 0.09 s.
        glint = 1.2 * (1 - span(st, 0, 0.09) * span(st, 0, 0.09));
        glintPitch = aimPitch;
        glintRoll = Math.PI / 4;
        y -= 0.04 * kick(st, 13, 7);
        z = -0.14 * r1;
        pitch -= 0.4 * r1;
        skX -= 0.35 * r1;
        wUp = 0.3 * r1;
        wBack = -0.6 * r1;
        eye = 1 + 0.28 * (1 - u);
        lid = 0.3 + 0.7 * smoothstep(span(u, 0.1, 0.7));
        pupil = 0.7 + 0.3 * u;
        glow = Math.max(0.7 + 0.3 * u, 2.2 * (1 - leave));
        break;
      }
      case "stagger": {
        const u = sat(st / 0.3);
        const hit = 1 - cubicOut(u);
        z -= 0.08 * hit;
        pitch -= 0.5 * hit;
        roll += 0.22 * kick(st, 28, 7);
        skX -= 0.4 * hit;
        wUp = 0.9 * hit;
        wBack = -0.4 * hit;
        lid = 0.2 + 0.8 * smoothstep(span(u, 0.55, 1));
        glow = 0.7 + 0.3 * u;
        break;
      }
      case "dying": {
        // Implodes, spinning, white hot. The game spawns the burst when it is gone.
        const u = sat(st / 0.18);
        sx = sy = sz = Math.max(0.001, v.sx);
        y = lerp(YW, 0.5, u);
        yaw = u * u * 8;
        wUp = 1.2 * u;
        eye = 1 + 0.6 * u;
        glow = 2 + 3 * u;
        break;
      }
    }

    this.body.position.set(x, y, z);
    this.body.rotation.set(pitch, yaw, roll);
    this.body.scale.set(sx, sy, sz);
    this.skirt.rotation.set(skX, 0, skZ);
    this.skirt.scale.set(flare, 1, flare);
    this.wingL.rotation.set(0, wBack, wUp);
    this.wingR.rotation.set(0, -wBack, -wUp);
    this.eye.scale.set(eye, eye * lid, 1);
    this.pupil.position.set(px, py, PUPIL_Z);
    this.pupil.scale.setScalar(pupil);
    this.shard.position.set(x, shardY + (y - YW) * 0.6, z + shardZ);
    this.shard.rotation.set(shardPitch, yaw, spin);
    this.shard.scale.set(shard, shard, shard * smear);
    // The sparks start wide and close in on the shard as it fills out.
    const ms = motes * (1.75 - 1.1 * shard);
    this.motes.position.copy(this.shard.position);
    this.motes.rotation.set(shardPitch, yaw, -time * 7);
    this.motes.scale.setScalar(ms);
    this.glint.position.set(x, SHARD_Y + (y - YW) * 0.6, z + Math.min(0, shardZ));
    this.glint.rotation.set(glintPitch, yaw, glintRoll);
    this.glint.scale.setScalar(glint);

    const warned = v.flash <= 0 && v.warn !== null;
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    // On the frames the body is filled with ember, the eye goes white hot so it still shows.
    this.rig.setGlow(warned ? Math.max(glow, 4.5) : glow);
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

// The archer's states as Enemy.ts runs them (updateArcher), facing where the mock view faces.
const bob = (t: number) => Math.abs(Math.sin(t * 14)) * m(4);
/** Inside its keep distance band: strafes at 60% speed, changing side now and then. */
const simStrafe: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, 0, A.speed * 0.6 * (t % 3.2 < 1.6 ? 1 : -1));
  v.bob = bob(t);
};
const simApproach: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, A.speed);
  v.bob = bob(t);
};
const simRetreat: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, -A.speed);
  v.bob = bob(t);
};
const simWindup: Step = (v, t) => {
  v.state = "windup";
  v.t = t;
  drive(v, 0, Math.max(0, A.speed * 0.6 - m(1600) * t));
  v.warn = t > A.windup * 0.6 ? flicker(t) : null;
};
/** The shot kicks it back at 120 px/s. */
const simRecover: Step = (v, t) => {
  v.state = "recover";
  v.t = t;
  drive(v, -Math.max(0, m(120) - m(1400) * t));
};

export function demo(): Demo<EnemyView> {
  return {
    size: 2.1,
    // Phase 0, so every copy in a strip is at the same point of its idle cycles.
    create: () => new ArcherModel(0),
    view: () => mockEnemy("archer", A.radius, A.hp),
    // Each preset is named after the sim state it shows. Short states get a lead-in (the state the
    // sim comes from), timed so the viewer's default time of 0.5 s lands inside the state.
    presets: {
      chase: (v, t) => {
        rest(v);
        simStrafe(v, t);
      },
      spawn: timeline([0.22, simUnborn], [0.55, simSpawn], [0.4, simStrafe]),
      windup: timeline([0.06, simStrafe], [A.windup, simWindup], [0.4, simRecover]),
      recover: timeline([0.35, (v, t) => simWindup(v, t + A.windup - 0.35)], [0.4, simRecover]),
      stagger: timeline([0.35, simStrafe], [0.3, simStagger(m(230))]),
      dying: timeline([0.4, simStrafe], [0.18, simDying], [0.25, simGone]),
      // Extras: the white hit flash, the other ways it moves, standing still, the whole shot in one loop.
      hit: timeline([0.47, simStrafe], [0.3, simStagger(m(230))]),
      approach: (v, t) => {
        rest(v);
        simApproach(v, t);
      },
      retreat: (v, t) => {
        rest(v);
        simRetreat(v, t);
      },
      hover: (v) => rest(v),
      attack: timeline([0.5, simStrafe], [A.windup, simWindup], [0.4, simRecover]),
    },
  };
}

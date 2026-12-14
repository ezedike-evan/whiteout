// The Cinder: a walking coal furnace about to go off. A round shell of cracked coal plates over an
// ember core, two stub legs, little flung arms, a crazed face with a furnace grate for a mouth, and a
// burning fuse on top. Nothing like the imp's spiky star: by shape it is a ball with a flame on a stalk.
//
// Every plate has its own bone. When the sim swells it (view.sx / sy up to 1.45) the plates are pushed
// apart and the core shines through the seams; when it bursts they fly. One Rig, one draw call.

import * as THREE from "three";
import { COLOR, TUNE, m } from "../../config";
import { backOut, clamp, cubicOut, damp, smoothstep } from "../../core/math";
import type { EnemyView } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import {
  alongY,
  disc,
  drive,
  ellipsoid,
  mockEnemy,
  patch,
  rest,
  ribbon,
  sat,
  simSpawn,
  simStagger,
  simUnborn,
  span,
  timeline,
  flicker,
  type P2,
  type Step,
} from "./curse-parts";
import type { Demo, Model } from "./types";

const C_ = TUNE.enemy.bomber;

/** Middle of the ball, and its radius (the collision radius is about the same). */
const C = 0.72;
const R = 0.43;
/** How far apart the plates sit when closed: the glowing seams. */
const SEAM = 0.13;
/** Fuse segments: the joints, from the collar up, in model space. */
const FUSE: V3[] = [
  [0, C + R + 0.09, 0],
  [0.05, C + R + 0.22, -0.04],
  [0.14, C + R + 0.3, -0.07],
  [0.24, C + R + 0.31, -0.08],
];
const SPARKS = 6;

/** Unit directions the shell is cut around: the face plate first, then two rings and the back. */
const SEEDS: THREE.Vector3[] = [new THREE.Vector3(0, 0.02, 1).normalize()];
{
  const ring = (deg: number, n: number, a0: number) => {
    const t = (deg * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      // A little jitter, so the cracks are not a football's.
      const a = a0 + (i * Math.PI * 2) / n + Math.sin(i * 12.9 + deg) * 0.16;
      const tt = t + Math.sin(i * 7.7 + deg * 0.3) * 0.09;
      SEEDS.push(new THREE.Vector3(Math.sin(tt) * Math.cos(a), Math.sin(tt) * Math.sin(a), Math.cos(tt)));
    }
  };
  ring(76, 6, Math.PI / 6);
  ring(128, 5, Math.PI / 2);
  SEEDS.push(new THREE.Vector3(0, 0, -1));
}

/** Cut a faceted ball into one open shard per seed, each drawn back from its neighbours. */
function plates(): THREE.BufferGeometry[] {
  const ball = new THREE.IcosahedronGeometry(1, 5);
  const pos = ball.getAttribute("position") as THREE.BufferAttribute;
  const out: number[][] = SEEDS.map(() => []);
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const mid = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    mid.set(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      tri[k].fromBufferAttribute(pos, i + k);
      mid.add(tri[k]);
    }
    mid.normalize();
    let best = 0;
    for (let s = 1; s < SEEDS.length; s++) if (mid.dot(SEEDS[s]) > mid.dot(SEEDS[best])) best = s;
    for (let k = 0; k < 3; k++) {
      const v = tri[k].lerp(SEEDS[best], SEAM).setLength(R);
      out[best].push(v.x, C + v.y, v.z);
    }
  }
  ball.dispose();
  return out.map((p) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
  });
}

let blueprint: RigBlueprint | null = null;

function build(): RigBlueprint {
  const rig = new Rig();
  rig.bone("all", "root", [0, 0, 0]);
  rig.bone("tumble", "all", [0, C, 0]);
  rig.bone("body", "tumble", [0, C, 0]);
  rig.bone("core", "body", [0, C, 0]);
  SEEDS.forEach((_, i) => rig.bone("p" + i, "body", [SEEDS[i].x * R, C + SEEDS[i].y * R, SEEDS[i].z * R]));

  // The fire inside.
  rig.add(G.ball(R - 0.012, 20, 16), { bone: "core", layer: "glow", color: COLOR.ember, pos: [0, C, 0] });
  plates().forEach((g, i) => {
    rig.add(g, { bone: "p" + i, color: i % 3 === 1 ? COLOR.curseHi : COLOR.curse, flat: true });
    g.dispose();
  });

  // The face rides on the front plate.
  const face = ellipsoid(0, C, 0, R, R, R);
  const at = (x: number, y: number): V3 => {
    const p = new THREE.Vector3();
    face(x, y, p, new THREE.Vector3());
    return [p.x, p.y, p.z];
  };
  // Two round, mismatched pop eyes with pin pupils.
  const eyes: [string, number, number, number][] = [
    ["eyeL", 0.115, 0.075, 0.084],
    ["eyeR", -0.112, 0.09, 0.104],
  ];
  for (const [name, x, y, r] of eyes) {
    rig.bone(name, "p0", at(x, y));
    rig.add(patch(disc(x, y, r, 12), face, { lift: 0.014, skirt: 0.03 }), { bone: name, layer: "glow", color: COLOR.ember });
    rig.add(patch(disc(x, y, r * 0.72, 12), face, { lift: 0.024, skirt: 0 }), { bone: name, layer: "glow", color: COLOR.emberCore });
    rig.add(patch(disc(x * 0.9, y - 0.008, r * 0.27, 8), face, { lift: 0.036, skirt: 0.01 }), { bone: name, color: COLOR.ink, outline: false });
  }
  // The furnace grate: a wide hot grin behind ink bars.
  rig.bone("mouth", "p0", at(0, -0.085));
  const grin: P2[] = [
    [-0.2, -0.045],
    [-0.14, -0.14],
    [0, -0.175],
    [0.14, -0.14],
    [0.2, -0.045],
    [0, -0.075],
  ];
  rig.add(patch(grin, face, { lift: 0.018, skirt: 0.035, rings: 4, sub: 3 }), { bone: "mouth", layer: "glow", color: COLOR.ember });
  for (const x of [-0.1, -0.033, 0.033, 0.1]) {
    const top = -0.066 - (Math.abs(x) < 0.05 ? 0.006 : -0.004);
    rig.add(
      ribbon(
        [
          [x, top + 0.012],
          [x, -0.17 + Math.abs(x) * 0.22],
        ],
        0.024,
        face,
        { lift: 0.032, skirt: 0.02, sub: 3 },
      ),
      { bone: "mouth", color: COLOR.ink, outline: false },
    );
  }

  // Collar on top, with a hot throat.
  rig.bone("cap", "body", [0, C + R, 0]);
  rig.add(G.cyl(0.13, 0.17, 0.13, 8), { bone: "cap", color: COLOR.curseHi, pos: [0, C + R + 0.02, 0], flat: true });
  rig.add(G.torus(0.125, 0.032, 6, 10), { bone: "cap", color: COLOR.curse, pos: [0, C + R + 0.085, 0], rot: [Math.PI / 2, 0, 0] });
  rig.add(G.cyl(0.095, 0.095, 0.02, 8), { bone: "cap", layer: "glow", color: COLOR.ember, pos: [0, C + R + 0.092, 0] });

  // The fuse: a thick pale rope in three joints, then the flame.
  let parent = "cap";
  for (let i = 0; i < FUSE.length - 1; i++) {
    const a = FUSE[i];
    const b = FUSE[i + 1];
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    const name = "f" + i;
    rig.bone(name, parent, a);
    rig.add(G.capsule(0.043, len, 6), {
      bone: name,
      color: i === 2 ? COLOR.furShade : COLOR.iceArt,
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: alongY(d[0], d[1], d[2]),
    });
    parent = name;
  }
  const tip = FUSE[FUSE.length - 1];
  rig.bone("tip", parent, tip);
  rig.bone("flame", "tip", tip);
  const flame = (r: number, h: number, color: number, z: number) => {
    rig.add(G.ball(r, 10, 8), { bone: "flame", layer: "glow", color, pos: [tip[0], tip[1] + r * 0.6, tip[2] + z] });
    rig.add(G.cone(r * 0.96, h, 8), { bone: "flame", layer: "glow", color, pos: [tip[0], tip[1] + r * 0.85 + h / 2, tip[2] + z] });
  };
  flame(0.095, 0.2, COLOR.ember, 0);
  flame(0.055, 0.11, COLOR.emberCore, 0.052);
  for (let i = 0; i < SPARKS; i++) {
    rig.bone("k" + i, "tip", tip);
    rig.add(G.octa(0.045), { bone: "k" + i, layer: "glow", color: i % 2 ? COLOR.emberCore : COLOR.ember, pos: [tip[0], tip[1], tip[2]] });
  }

  // Embers for the burst.
  for (let i = 0; i < SPARKS; i++) {
    rig.bone("x" + i, "all", [0, C, 0]);
    rig.add(G.octa(0.17), { bone: "x" + i, layer: "glow", color: i % 2 ? COLOR.emberCore : COLOR.ember, pos: [0, C, 0], scale: [1, 1.7, 1] });
  }

  // Stub legs under the ball, big flat feet.
  for (const [name, s] of [["legL", 1], ["legR", -1]] as const) {
    const x = s * 0.21;
    rig.bone(name, "tumble", [x, C - R * 0.72, 0]);
    rig.add(G.cyl(0.085, 0.07, 0.34, 7), { bone: name, color: COLOR.curseHi, pos: [x, 0.23, 0] });
    rig.add(G.ball(0.13, 10, 8), { bone: name, color: COLOR.curse, pos: [x * 1.06, 0.075, 0.06], scale: [1, 0.6, 1.4] });
    for (const t of [-0.06, 0.02, 0.1]) {
      rig.add(G.cone(0.03, 0.09, 5), { bone: name, color: COLOR.furShade, pos: [x * 1.06 + t - 0.02, 0.045, 0.25], rot: [Math.PI / 2, 0, 0] });
    }
  }
  // Skinny arms thrown out to the sides.
  for (const [name, s] of [["armL", 1], ["armR", -1]] as const) {
    const sh: V3 = [s * (R - 0.02), C - 0.04, 0.04];
    const hand: V3 = [s * (R + 0.27), C + 0.08, 0.1];
    const d: V3 = [hand[0] - sh[0], hand[1] - sh[1], hand[2] - sh[2]];
    rig.bone(name, "body", sh);
    rig.add(G.capsule(0.038, 0.24, 6), { bone: name, color: COLOR.curseHi, pos: [(sh[0] + hand[0]) / 2, (sh[1] + hand[1]) / 2, 0.07], rot: alongY(d[0], d[1], d[2]) });
    rig.add(G.ball(0.07, 8, 6), { bone: name, color: COLOR.curse, pos: hand });
    for (const a of [-0.8, 0, 0.8]) {
      const dir: V3 = [s * Math.cos(a), Math.sin(a) + 0.35, 0.2];
      const l = Math.hypot(...dir);
      rig.add(G.cone(0.026, 0.11, 5), {
        bone: name,
        color: COLOR.furShade,
        pos: [hand[0] + (dir[0] / l) * 0.09, hand[1] + (dir[1] / l) * 0.09, hand[2] + (dir[2] / l) * 0.09],
        rot: alongY(dir[0], dir[1], dir[2]),
      });
    }
  }
  return rig.build();
}

const _v = new THREE.Vector3();

export class CinderModel implements Model<EnemyView> {
  private rig: RigInstance;
  readonly root;
  private b: Record<string, THREE.Bone>;
  private plate: THREE.Bone[];
  private home: THREE.Vector3[];
  private rest: Record<string, THREE.Vector3> = {};
  private stride = 0;
  private spin = 0;
  private lean = 0;
  private phase: number;

  constructor(phase = Math.random() * 60) {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
    this.b = this.rig.bones;
    this.plate = SEEDS.map((_, i) => this.b["p" + i]);
    this.home = this.plate.map((p) => p.position.clone());
    for (const n of ["cap", "legL", "legR", "armL", "armR", "tumble"]) this.rest[n] = this.b[n].position.clone();
    this.phase = phase;
  }

  update(v: EnemyView, dt: number, time: number) {
    const T = time + this.phase;
    const st = v.t;
    const b = this.b;

    // Ground velocity in model space: forward = +Z, left = +X.
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const vf = v.vx * ch + v.vz * sh;
    const vl = v.vx * sh - v.vz * ch;
    const speed = Math.hypot(vf, vl);
    this.lean += (clamp(vf / C_.speed, -1.2, 1.2) - this.lean) * damp(8, dt);

    let sx = 1; // whole body, about its feet
    let sy = 1;
    let y = 0; // lift of the ball
    let pitch = 0.1 * this.lean;
    let roll = 0;
    let jx = 0;
    let swell = 0; // 0..0.45, straight from the sim
    let open = 0; // plates pushed out, meters
    let step = 0; // 0 = planted
    let legOut = 0;
    let kickLegs = 0;
    let arm = 0; // raise, radians
    let armSwing = 0;
    let eye = 1;
    let jaw = 1;
    let glow = 1 + 0.2 * Math.sin(T * 7);
    let core = 1;
    let flame = 0.85;
    let burn = 0; // how much of the fuse is gone
    let sparks = 0.12;
    let reach = 0.25;
    let tint = 0.14;
    let tilt = 0;
    let tiltX = 0;
    let tiltZ = 0;
    let burst = 0;

    switch (v.state) {
      case "spawn": {
        // Shoves up out of the snow with its plates loose, then they clap shut and the fuse catches.
        const u = sat(st / 0.55);
        sx = v.sx;
        sy = Math.max(0.001, v.sy);
        open = 0.16 * (1 - cubicOut(span(u, 0.35, 0.9)));
        flame = backOut(span(u, 0.7, 1));
        sparks = span(u, 0.75, 1) * (1 - u) * 4;
        glow = 2.4 - 1.4 * u;
        arm = 0.6 * (1 - u);
        break;
      }
      case "chase": {
        // A fast, top-heavy waddle.
        this.stride += dt * (4 + speed * 3.4);
        const s = Math.sin(this.stride);
        step = Math.min(1, speed / 1.2);
        y = Math.abs(s) * 0.07 * step + v.bob * 0.4;
        roll = s * 0.17 * step;
        arm = 0.25 + 0.2 * Math.sin(this.stride * 2) * step;
        armSwing = s * 0.55 * step;
        // The sim's slow ember pulse is its heartbeat.
        const beat = v.warn !== null ? 1 : 0;
        glow = 1 + 0.9 * beat;
        open = 0.012 * beat;
        flame = 0.85 + 0.12 * Math.sin(T * 23);
        break;
      }
      case "windup": {
        const primed = v.hp <= 0;
        const fuse = primed ? C_.shortFuse : C_.fuse;
        const u = sat(st / fuse);
        swell = clamp(v.sx - 1, 0, 0.45);
        // The plates lag a little behind the swelling core, so the seams gape.
        open = swell * R * 0.85 + 0.012 * Math.sin(time * 39) * u;
        core = 1 + swell * 0.62;
        jx = Math.sin(time * 77) * 0.028 * u;
        roll = Math.sin(time * 53) * 0.07 * u;
        y = R * swell * 0.55;
        legOut = 0.09 * smoothstep(span(u, 0, 0.5));
        arm = 0.6 + 0.5 * u + 0.18 * Math.sin(time * 34) * u;
        eye = 1 + 0.28 * u;
        jaw = 1 + 0.35 * u;
        glow = 1.3 + 1.1 * u + 0.3 * Math.sin(time * 44) * u;
        burn = u;
        flame = 1.35 + 0.75 * u + 0.2 * Math.sin(time * 61);
        sparks = 1 + 0.5 * u;
        reach = 0.5 + 0.35 * u;
        tint = 0.45;
        if (primed) {
          // Struck: knocked over, spinning on its side as it slides, feet in the air.
          this.spin += dt * (5 + speed * 3);
          tilt = 0.95 * cubicOut(span(st, 0, 0.12));
          const d = speed > 0.3 ? speed : 1;
          tiltX = speed > 0.3 ? vf / d : -1;
          tiltZ = speed > 0.3 ? vl / d : 0;
          y -= (C - R * 1.08) * cubicOut(span(st, 0, 0.14));
          kickLegs = 1;
          arm = 0.9 + 0.5 * Math.sin(time * 27);
          armSwing = 0.7 * Math.sin(time * 19);
          legOut = 0.14;
        }
        break;
      }
      case "stagger": {
        const u = sat(st / 0.3);
        const hit = 1 - cubicOut(u);
        sx = v.sx;
        sy = v.sy;
        pitch -= 0.55 * hit;
        roll = 0.3 * Math.sin(st * 28) * hit;
        open = 0.06 * hit;
        arm = 1.1 * hit;
        eye = 1 + 0.4 * hit;
        jaw = 1 + hit;
        glow = 0.8 + 1.4 * hit;
        burn = 0;
        flame = 0.5 + 0.35 * u;
        break;
      }
      case "recover":
      case "act":
        break;
      case "dying": {
        // The burst: plates thrown out, the core flashing wide and gone.
        burst = sat(st / 0.18);
        open = 0.2 + 1.5 * cubicOut(burst);
        core = 1.3 * (1 - burst) * (1 - burst);
        y = 0.25 * burst;
        glow = 2.4;
        flame = 0;
        sparks = 0; // thrown from the middle instead, below
        arm = 1.4;
        eye = 1.5;
        jaw = 2;
        tint = 0;
        break;
      }
    }

    b.all.scale.set(sx, sy, sx);
    const tum = b.tumble;
    tum.position.set(this.rest.tumble.x + jx, this.rest.tumble.y + y, this.rest.tumble.z);
    // Top tips toward the way it slides; the spin is about its own fuse.
    tum.rotation.set(tilt * tiltX, tilt > 0 ? this.spin : 0, -tilt * tiltZ);
    b.body.rotation.set(pitch, 0, roll);

    b.core.scale.setScalar(Math.max(0.001, core * (1 + 0.02 * Math.sin(T * 9))));
    const bits = 1 - burst * 0.65;
    for (let i = 0; i < this.plate.length; i++) {
      const p = this.plate[i];
      const d = SEEDS[i];
      p.position.copy(this.home[i]).addScaledVector(d, open);
      p.position.y += burst * d.y * 0.2;
      p.rotation.set(burst * d.z * 5, burst * d.x * 4, burst * d.y * 5);
      p.scale.setScalar(Math.max(0.001, (1 + swell * 0.12) * bits));
    }
    b.cap.position.copy(this.rest.cap);
    b.cap.position.y += R * swell * 0.85 + burst * 0.7;
    b.cap.rotation.z = burst * 3;

    // The fuse whips with the walk and burns down toward the collar.
    for (let i = 0; i < 3; i++) {
      const f = b["f" + i];
      f.rotation.z = Math.sin(T * 6 + i * 1.3) * 0.09 - roll * 0.3 + (tilt > 0 ? Math.sin(time * 31 + i) * 0.2 : 0);
      f.rotation.x = Math.sin(T * 4.3 + i) * 0.07 - this.lean * 0.18;
      const left = sat(3 - burn * 2.4 - i);
      f.scale.setScalar(burst > 0 ? 0.001 : 0.35 + 0.65 * left);
    }
    b.flame.scale.set(
      Math.max(0.001, flame * (1 + 0.14 * Math.sin(T * 31))),
      Math.max(0.001, flame * (1 + 0.28 * Math.sin(T * 19))),
      Math.max(0.001, flame),
    );
    b.flame.rotation.z = 0.16 * Math.sin(T * 13);
    for (let i = 0; i < SPARKS; i++) {
      const k = b["k" + i];
      const age = (((T * (v.state === "windup" ? 3.3 : 1.4) + i / SPARKS) % 1) + 1) % 1;
      const a = i * 2.4 + Math.floor(T * 3.3 + i / SPARKS) * 1.7;
      _v.set(Math.cos(a), 0.9 + 0.5 * Math.sin(i * 5), Math.sin(a)).multiplyScalar(reach * age);
      k.position.set(_v.x, _v.y - reach * 0.9 * age * age + 0.1, _v.z);
      k.scale.setScalar(Math.max(0.001, sat(sparks * 3) * Math.min(1.5, sparks) * (1 - age)));
      k.rotation.y = a + age * 9;
    }
    // Embers thrown out of the burst. Out of sight until then.
    for (let i = 0; i < SPARKS; i++) {
      const k = b["x" + i];
      const a = (i / SPARKS) * Math.PI * 2 + 0.4;
      const d = 0.35 + 1.5 * cubicOut(burst);
      k.position.set(Math.cos(a) * d, C + Math.sin(i * 2.6) * 0.45 * d, Math.sin(a) * d);
      k.scale.setScalar(burst > 0 ? Math.max(0.001, 1 - burst) : 0.001);
      k.rotation.set(a, burst * 7, 0);
    }

    const walk = Math.sin(this.stride);
    for (const [name, s] of [["legL", 1], ["legR", -1]] as const) {
      const leg = b[name];
      const r = this.rest[name];
      const lift = Math.max(0, walk * s) * step;
      leg.position.set(r.x + s * legOut, r.y + lift * 0.13, r.z + Math.cos(this.stride) * s * 0.13 * step);
      leg.rotation.set(Math.cos(this.stride) * s * -0.35 * step + kickLegs * Math.sin(time * 29 + s * 1.6) * 0.8, 0, s * (legOut * 2 + kickLegs * 0.4));
      leg.scale.setScalar(Math.max(0.001, 1 - burst));
    }
    for (const [name, s] of [["armL", 1], ["armR", -1]] as const) {
      const a = b[name];
      const r = this.rest[name];
      a.position.set(r.x + s * (R * swell * 0.9 + open * 0.6), r.y, r.z);
      a.rotation.set(0, s * armSwing * s, s * (arm - 0.25));
      a.scale.setScalar(Math.max(0.001, 1 - burst));
    }
    const blink = v.state === "chase" && T % 2.7 < 0.1 ? 0.15 : 1;
    b.eyeL.scale.set(eye, eye * blink, 1);
    b.eyeR.scale.set(eye * (1 + 0.08 * Math.sin(T * 17)), eye * blink, 1);
    b.mouth.scale.set(1 + 0.08 * (jaw - 1), jaw, 1);

    const hit = v.flash > 0;
    this.rig.setTint(hit ? 0xffffff : v.warn, hit ? 1 : tint);
    this.rig.setGlow(!hit && v.warn !== null && v.state === "windup" ? Math.max(glow, 3) : glow);
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

// The Cinder's states as Enemy.ts runs them (updateBomber, onHit, burst).
const simChase: Step = (v, t) => {
  v.state = "chase";
  v.t = t;
  drive(v, C_.speed);
  v.bob = Math.abs(Math.sin(t * 14)) * m(4);
  v.warn = Math.floor(t * 5) % 2 === 0 ? COLOR.ember : null;
};
const simFuse: Step = (v, t) => {
  v.state = "windup";
  v.t = t;
  drive(v, Math.max(0, C_.speed - m(1800) * t));
  v.sx = v.sy = 1 + 0.45 * Math.min(1, t / C_.fuse);
  v.warn = flicker(t);
};
const simPrimed: Step = (v, t) => {
  v.state = "windup";
  v.t = t;
  v.hp = 0;
  drive(v, -Math.max(0, C_.kb / C_.mass - m(900) * t));
  v.sx = v.sy = 1 + 0.45 * Math.min(1, t / C_.shortFuse);
  v.warn = flicker(t);
  v.flash = Math.max(0, 0.09 - t);
};
const simBurst: Step = (v, t) => {
  v.state = "dying";
  v.t = t;
  v.hp = 0;
  v.sx = v.sy = t <= 0 ? 1.45 : Math.max(0.01, 1 - t / 0.18);
};
const simGone: Step = (v) => {
  v.state = "dying";
  v.t = 0.18;
  v.hp = 0;
  v.dead = true;
  v.sx = v.sy = 0.01;
};

export function demo(): Demo<EnemyView> {
  return {
    size: 1.9,
    create: () => new CinderModel(0),
    view: () => mockEnemy("bomber", C_.radius, C_.hp),
    presets: {
      chase: (v, t) => {
        rest(v);
        simChase(v, t);
      },
      spawn: timeline([0.22, simUnborn], [0.55, simSpawn], [0.4, simChase]),
      // The default viewer time (0.5 s) is about the middle of the fuse.
      windup: timeline([C_.fuse, simFuse]),
      lit: timeline([0.5 - C_.fuse * 0.92, simChase], [C_.fuse, simFuse]),
      primed: timeline([0.3, simChase], [C_.shortFuse, simPrimed]),
      dying: timeline([0.42, simChase], [0.18, simBurst], [0.25, simGone]),
      stagger: timeline([0.35, simChase], [0.3, simStagger(m(230))]),
      hit: timeline([0.47, simChase], [0.3, simStagger(m(230))]),
      hover: (v) => rest(v),
      attack: timeline([0.4, simChase], [C_.fuse, simFuse], [0.18, simBurst], [0.3, simGone]),
    },
  };
}

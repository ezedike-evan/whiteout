// Lofi's arms in first-person: two white furry forearms with blue mittens that come into view from
// the bottom corners. The root hangs off the camera (camera space: -Z forward, +Y up, +X right,
// meters; FOV 60, near plane 0.08), so everything here is authored in camera space.
//
// Each arm is one long rigid forearm + fist. A pose says where the fist is and where the elbow is
// (far off screen), so the forearm always runs out of the frame and its cut end is never seen.
// One skinned mesh + ink hull = 2 draw calls.

import * as THREE from "three";
import { COLOR, TUNE } from "../../config";
import type { PlayerState, PlayerView, SwingPhase } from "../../sim/views";
import { G, Rig, type RigBlueprint, type RigInstance, type V3 } from "../toon";
import type { Demo, Model } from "./types";
import { PLAYER_PRESETS, clamp01, damp, easeIn, easeOut, mockPlayer, smooth, span, spike } from "./yeti-parts";

const SNOW = COLOR.snow;
const BLUE = COLOR.lofiBlue;
const SHADE = COLOR.furShade;
const TAU = Math.PI * 2;

/**
 * Both arms are drawn at this scale (set on the arm bones, about the fist). 0.85 after seeing them in
 * the game: full size, the fists took too much of the lower screen.
 */
const SIZE = 0.85;
/** Forearm length as modelled: on screen (times SIZE) it reaches from a fist anywhere in view to well outside the frame. */
const LEN = 1.7 / SIZE;
/** Ink width as modelled (the bone scale shrinks it too). Thinner than a character's: these are a few hand-widths from the lens. */
const INK = 0.011 / SIZE;

let blueprint: RigBlueprint | null = null;

/** Both arms are modelled at the origin with the fist at (0, 0, 0) and the forearm running back along +Z. */
function build(): RigBlueprint {
  const rig = new Rig();
  // side: -1 = Lofi's left arm (left of the screen), +1 = right
  for (const [n, s] of [["L", -1], ["R", 1]] as const) {
    rig.bone(`arm${n}`, "root", [0, 0, 0]);
    rig.bone(`fist${n}`, `arm${n}`, [0, 0, 0]);

    // Tapers toward the elbow: the far end comes close to the lens, and a straight tube would look
    // fatter than the fist there.
    rig.add(G.cyl(0.05, 0.084, LEN, 10), { bone: `arm${n}`, color: SNOW, pos: [0, 0, 0.06 + LEN / 2], rot: [Math.PI / 2, 0, 0] });
    // fur spikes along the top and the outside of the forearm, combed back toward the elbow
    const tufts: [number, number, number][] = [
      [0.26, 0.5, 1],
      [0.34, -0.9, 0.9],
      [0.5, 1.5, 1.1],
      [0.62, -0.1, 0.9],
      [0.8, 0.8, 1],
      [0.98, -0.6, 1],
    ];
    for (const [z, a, k] of tufts) {
      // `a` is the angle round the arm: 0 = the outside, PI / 2 = on top
      const cx = Math.cos(a) * s;
      const cy = Math.sin(a);
      spike(rig, [cx * 0.072, cy * 0.072, z], [cx, cy, 0.9], { bone: `arm${n}`, color: SNOW, r: 0.046 * k, h: 0.07 * k, seg: 5 });
    }
    // fur shading marks on the top of the forearm
    for (const [z, x] of [[0.3, 0.02], [0.47, -0.03]] as const) {
      rig.add(G.box(0.02, 0.012, 0.085), { bone: `arm${n}`, color: SHADE, pos: [x * -s, 0.076, z], rot: [0, 0.5 * -s, 0], outline: false });
    }

    // mitten: fat ball, thumb on the inside top, knuckle bumps toward the lens end
    rig.add(G.ball(0.105, 16, 12), { bone: `fist${n}`, color: BLUE, pos: [0, 0, 0], scale: [1.05, 0.92, 1.14] });
    rig.add(G.ball(0.05, 10, 8), { bone: `fist${n}`, color: BLUE, pos: [-s * 0.082, 0.03, -0.012] });
    // fluffy cuff: a ring of short spikes round the wrist. It stays on the forearm, so a fist that
    // swells for a hit is not hidden behind its own cuff.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + 0.3;
      spike(rig, [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.15], [Math.cos(a), Math.sin(a), -0.35], { bone: `arm${n}`, color: SNOW, r: 0.042, h: 0.046, seg: 5 });
    }
  }
  return rig.build();
}

// ---------------------------------------------------------------- key poses
// Per arm: fist position, elbow position (only its direction from the fist matters), fist scale.
// Left arm first, then the right arm. Camera space.

const N = 14;
interface Arm {
  at: V3;
  elbow: V3;
  s?: number;
}

function key(l: Arm, r: Arm): Float32Array {
  const k = new Float32Array(N);
  [l, r].forEach((a, i) => {
    k.set([a.at[0], a.at[1], a.at[2], a.elbow[0], a.elbow[1], a.elbow[2], a.s ?? 1], i * 7);
  });
  return k;
}
/** Both arms the same, mirrored: give the LEFT arm (x < 0). */
const both = (a: Arm) => key(a, { at: [-a.at[0], a.at[1], a.at[2]], elbow: [-a.elbow[0], a.elbow[1], a.elbow[2]], s: a.s });
/** Swap the arms (a left swipe becomes a right swipe). */
function mirrored(src: Float32Array): Float32Array {
  const k = new Float32Array(N);
  for (let i = 0; i < 7; i++) {
    const sign = i === 0 || i === 3 ? -1 : 1;
    k[i] = src[7 + i] * sign;
    k[7 + i] = src[i] * sign;
  }
  return k;
}
function mix(out: Float32Array, a: Float32Array, b: Float32Array, k: number) {
  for (let i = 0; i < N; i++) out[i] = a[i] + (b[i] - a[i]) * k;
}

/** Idle: a fist low in each corner, forearms running out through the corners, the middle of the view clear. */
const HOME = both({ at: [-0.385, -0.275, -0.8], elbow: [-0.94, -0.66, -0.6] });
/** Arms dropped out of view (states the game shows in third-person anyway). */
const AWAY = both({ at: [-0.45, -0.8, -0.6], elbow: [-0.8, -1.2, -0.4] });

// Light 1: the left fist pulls back off the left edge, snaps out front-left, sweeps across to the
// right and drops away. Light 2 is the mirror image. Out at full reach the elbow sits almost behind
// the fist, so the fist stays the biggest thing on screen and the forearm is foreshortened.
const L1_WIND = key({ at: [-0.7, -0.16, -0.6], elbow: [-1.2, -0.55, -0.5], s: 1.15 }, { at: [0.36, -0.27, -0.76], elbow: [0.9, -0.64, -0.58] });
const L1_HIT = key({ at: [-0.26, -0.07, -1.0], elbow: [-0.52, -0.52, -0.4], s: 1.5 }, { at: [0.4, -0.32, -0.7], elbow: [0.92, -0.68, -0.52] });
const L1_MID = key({ at: [0.04, -0.09, -1.08], elbow: [-0.4, -0.56, -0.42], s: 1.5 }, { at: [0.42, -0.34, -0.68], elbow: [0.94, -0.7, -0.5] });
const L1_END = key({ at: [0.4, -0.15, -0.92], elbow: [-0.2, -0.62, -0.45], s: 1.35 }, { at: [0.44, -0.36, -0.66], elbow: [0.96, -0.7, -0.5] });
const L1_FOLLOW = key({ at: [0.52, -0.44, -0.66], elbow: [-0.1, -0.8, -0.4], s: 1.1 }, { at: [0.4, -0.3, -0.74], elbow: [0.92, -0.66, -0.56] });
const L2_WIND = mirrored(L1_WIND);
const L2_HIT = mirrored(L1_HIT);
const L2_MID = mirrored(L1_MID);
const L2_END = mirrored(L1_END);
const L2_FOLLOW = mirrored(L1_FOLLOW);

// Light 3: both fists drop back out of view, then thrust out big, side by side.
const L3_WIND = both({ at: [-0.55, -0.46, -0.5], elbow: [-1.0, -0.85, -0.3], s: 1.2 });
const L3_HIT = both({ at: [-0.27, -0.1, -1.05], elbow: [-0.52, -0.56, -0.42], s: 1.75 });
const L3_MID = both({ at: [-0.25, -0.08, -1.12], elbow: [-0.52, -0.56, -0.44], s: 1.75 });
const L3_END = both({ at: [-0.24, -0.08, -1.15], elbow: [-0.52, -0.56, -0.46], s: 1.7 });
const L3_FOLLOW = both({ at: [-0.3, -0.3, -0.92], elbow: [-0.62, -0.7, -0.45], s: 1.3 });

// Heavy: fists gather low, go up and out of the top of the view (the forearms stand like two
// pillars either side of the middle), then come down hard into the bottom of the frame.
const HV_LOAD = both({ at: [-0.27, -0.35, -0.7], elbow: [-0.7, -0.72, -0.5], s: 1.2 });
const HV_UP = both({ at: [-0.26, 0.86, -1.15], elbow: [-0.62, -0.75, -0.95], s: 1.5 });
const HV_OVER = both({ at: [-0.21, 0.16, -1.0], elbow: [-0.56, -0.7, -0.6], s: 1.6 });
const HV_SLAM = both({ at: [-0.2, -0.3, -0.8], elbow: [-0.5, -0.75, -0.38], s: 1.5 });

/** Dodge: arms tucked in tight and low for the dash. */
const TUCK = both({ at: [-0.24, -0.36, -0.5], elbow: [-0.6, -0.8, -0.25], s: 0.95 });
/** Hurt: both fists jerk up and apart. */
const FLINCH = both({ at: [-0.55, -0.1, -0.6], elbow: [-1.0, -0.55, -0.4], s: 1.1 });

const STATE_ID: Record<PlayerState, number> = { free: 0, attack: 1, heavy: 2, dodge: 3, grabbed: 4, tossed: 5, land: 6, hurt: 7, dead: 8 };
const PHASE_ID: Record<SwingPhase, number> = { windup: 0, active: 1, recover: 2 };
const WIND = [L1_WIND, L2_WIND, L3_WIND];
const HIT = [L1_HIT, L2_HIT, L3_HIT];
const MID = [L1_MID, L2_MID, L3_MID];
const END = [L1_END, L2_END, L3_END];
const FOLLOW = [L1_FOLLOW, L2_FOLLOW, L3_FOLLOW];
const TOP = TUNE.player.speed;
const BACK = new THREE.Vector3(0, 0, 1);
const _dir = new THREE.Vector3();

// ---------------------------------------------------------------- model

export class FpArmsModel implements Model<PlayerView> {
  readonly root: THREE.Object3D;
  private rig: RigInstance;
  private arm: THREE.Bone[];
  private fist: THREE.Bone[];
  private cur = new Float32Array(N);
  private from = new Float32Array(N);
  private tgt = new Float32Array(N);
  private code = -1;
  private lastT = 0;
  private speed = 0;
  private stride = 0;
  private opacity = 1;

  constructor() {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: INK });
    this.root = this.rig.root;
    this.arm = [this.rig.bones.armL, this.rig.bones.armR];
    this.fist = [this.rig.bones.fistL, this.rig.bones.fistR];
    for (const arm of this.arm) arm.scale.setScalar(SIZE);
    this.cur.set(HOME);
    this.from.set(HOME);
    this.apply();
  }

  update(v: PlayerView, dt: number, time: number) {
    const cur = this.cur;
    const tgt = this.tgt;

    this.speed += (Math.hypot(v.vx, v.vz) / TOP - this.speed) * damp(10, dt);
    const run = clamp01(this.speed);
    this.stride += dt * (5 + 10.5 * Math.min(1.2, this.speed));

    const swing = v.state === "attack" || v.state === "heavy";
    const combo = v.combo < 0 ? 0 : v.combo > 2 ? 2 : v.combo | 0;
    const code = STATE_ID[v.state] * 100 + (swing ? PHASE_ID[v.phase] * 10 : 0) + (v.state === "attack" ? combo : 0);
    if (code !== this.code || v.t < this.lastT - 1e-4) {
      this.from.set(cur);
      this.code = code;
    }
    this.lastT = v.t;

    let k = 1;
    switch (v.state) {
      case "free": {
        tgt.set(HOME);
        // idle: slow breathing and sway, a little out of step between the hands
        const idle = 1 - run;
        const breath = Math.sin(time * 2.2);
        tgt[1] += 0.009 * breath * idle;
        tgt[8] += 0.009 * Math.sin(time * 2.2 - 0.5) * idle;
        tgt[0] += 0.006 * Math.sin(time * 1.3) * idle;
        tgt[7] += 0.006 * Math.sin(time * 1.3 + 2) * idle;
        tgt[2] += 0.008 * Math.sin(time * 0.9) * idle;
        tgt[9] += 0.008 * Math.sin(time * 0.9 + 1.4) * idle;
        // walk / run: the fists pump in turn, harder with speed
        const s = Math.sin(this.stride);
        const c2 = Math.cos(2 * this.stride);
        tgt[2] -= 0.085 * run * s;
        tgt[9] += 0.085 * run * s;
        tgt[1] += run * (0.045 * Math.max(0, s) - 0.02 * c2);
        tgt[8] += run * (0.045 * Math.max(0, -s) - 0.02 * c2);
        tgt[0] += 0.018 * run * s;
        tgt[7] += 0.018 * run * s;
        k = smooth(v.t / 0.16);
        break;
      }

      case "attack": {
        const d = TUNE.light[combo];
        if (v.phase === "windup") {
          tgt.set(WIND[combo]);
          k = easeOut(v.t / Math.min(0.04, d.windup * 0.7));
        } else if (v.phase === "active") {
          const r = clamp01(v.t / d.active);
          if (r < 0.5) mix(tgt, HIT[combo], MID[combo], r / 0.5);
          else mix(tgt, MID[combo], END[combo], (r - 0.5) / 0.5);
        } else {
          const r = v.t / d.recover;
          if (r < 0.34) mix(tgt, END[combo], FOLLOW[combo], easeOut(r / 0.34));
          else mix(tgt, FOLLOW[combo], HOME, smooth(span(r, 0.34, 1)));
        }
        break;
      }

      case "heavy":
        if (v.phase === "windup") {
          const w = v.t / TUNE.heavy.windup;
          if (w < 0.3) tgt.set(HV_LOAD);
          else if (w < 0.74) mix(tgt, HV_LOAD, HV_UP, easeOut(span(w, 0.3, 0.55)));
          else if (w < 0.87) mix(tgt, HV_UP, HV_OVER, easeIn(span(w, 0.74, 0.87)));
          else mix(tgt, HV_OVER, HV_SLAM, span(w, 0.87, 1));
          k = smooth(v.t / 0.07);
        } else {
          mix(tgt, HV_SLAM, HOME, smooth(span(v.t, 0.12, TUNE.heavy.recover)));
          // the fists bounce off the ground
          const bounce = Math.exp(-v.t * 20) * Math.sin(v.t * 50);
          tgt[1] += 0.035 * bounce;
          tgt[8] += 0.035 * bounce;
        }
        break;

      case "dodge": {
        const d = clamp01(v.t / TUNE.player.dodgeTime);
        mix(tgt, TUCK, HOME, smooth(span(d, 0.72, 1)));
        k = easeOut(v.t / 0.05);
        break;
      }

      case "hurt": {
        mix(tgt, FLINCH, HOME, smooth(span(v.t, 0.1, 0.2)));
        const shake = Math.sin(v.t * 95) * 0.02 * (1 - clamp01(v.t / 0.2));
        tgt[0] += shake;
        tgt[7] += shake;
        tgt[1] -= shake * 0.6;
        tgt[8] += shake * 0.6;
        k = easeOut(v.t / 0.035);
        break;
      }

      case "land":
        // seen in third-person, but if the camera is already back: fists planted low
        tgt.set(HV_SLAM);
        break;

      default:
        // grabbed, tossed, dead: the game shows these in third-person; keep the arms out of view
        tgt.set(AWAY);
        k = smooth(v.t / 0.1);
        break;
    }
    mix(cur, this.from, tgt, k);
    this.apply();

    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    const op = v.blinking ? 0.45 : 1;
    if (op !== this.opacity) {
      this.opacity = op;
      this.rig.setOpacity(op);
    }
  }

  private apply() {
    const p = this.cur;
    for (let i = 0; i < 2; i++) {
      const o = i * 7;
      const arm = this.arm[i];
      arm.position.set(p[o], p[o + 1], p[o + 2]);
      _dir.set(p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]).normalize();
      arm.quaternion.setFromUnitVectors(BACK, _dir);
      this.fist[i].scale.setScalar(p[o + 6]);
    }
  }

  dispose() {
    this.rig.dispose();
  }
}

// ---------------------------------------------------------------- viewer demo

/** The states the first-person view is used in (the game switches to third-person for the toss and for death). */
const SHOWN = [
  "idle",
  "run",
  "dodge",
  "light1-windup",
  "light1-hit",
  "light1-recover",
  "light2-windup",
  "light2-hit",
  "light2-recover",
  "light3-windup",
  "light3-hit",
  "light3-recover",
  "heavy-windup",
  "heavy-warn",
  "heavy-slam",
  "hurt",
  "blinking",
  "flash",
  "combo",
  "heavy",
];

export function demo(): Demo<PlayerView> {
  const presets: Demo<PlayerView>["presets"] = {};
  for (const name of SHOWN) presets[name] = PLAYER_PRESETS[name];
  return { size: 1.5, create: () => new FpArmsModel(), view: mockPlayer, presets, camera: true };
}

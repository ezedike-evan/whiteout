// Draws the archers of a cave fight: the rock ledges they stand on, the soldiers, their bows, and
// every arrow (nocked, flying, stuck in the snow). Reads src/sim/Bowmen.ts and changes nothing in it.
//
// Four instanced props, so the whole squad costs 8 draw calls however many soldiers there are.

import * as THREE from "three";
import { aim, BOWMEN, VOLLEY, type Bowman, type Bowmen, type BowTarget } from "../sim/Bowmen";
import { LEDGE, LEDGES } from "../world/layout";
import { ROCK, SNOW } from "../world/level-rock";
import { G, InstancedProp, OUTLINE, type StaticPart } from "./toon";

const PARKA = 0x3f66b5;
const PARKA_DK = 0x2f4e92;
const SCARF = 0xff9a4a;
const FUR = 0xe9f0ff;
const WOOD = 0x9a6a3a;
const DARK = 0x232a4a;
/** Height of the shoulder, where the bow pivots (m). */
export const SHOULDER = 0.85;

/** A rock shelf jutting out of the wall. +X points into the arena, Z runs along the wall, Y is up. */
function ledgeParts(): StaticPart[] {
  const top = LEDGE.top;
  const d = LEDGE.depth;
  const w = LEDGE.half * 2;
  return [
    // The shelf: a slab, and a heavier foot under it that reaches into the wall.
    { geo: G.box(d, 0.9, w), pos: [0, top - 0.45, 0], color: ROCK[2], flat: true },
    { geo: G.box(d * 0.82, 2.4, w * 0.8), pos: [-0.2, top - 2.1, 0], color: ROCK[1], flat: true },
    { geo: G.ico(1.5, 0), pos: [-0.35, 1.7, 0.1], scale: [0.85, 1.35, 0.95], color: ROCK[0], flat: true },
    { geo: G.ico(1.1, 0), pos: [-0.1, 0.4, -0.5], scale: [0.9, 0.9, 1.0], color: ROCK[3], flat: true },
    // A rough lip on the front edge and a snow cap on top.
    { geo: G.ico(0.6, 0), pos: [d / 2 - 0.15, top - 0.9, 0.55], scale: [1, 0.7, 1.1], color: ROCK[3], flat: true },
    { geo: G.ico(0.5, 0), pos: [d / 2 - 0.1, top - 1.2, -0.6], scale: [1, 0.8, 1.0], color: ROCK[2], flat: true },
    { geo: G.box(d + 0.12, 0.2, w + 0.12), pos: [0, top - 0.1, 0], color: SNOW[1], flat: true },
    { geo: G.ico(0.55, 0), pos: [d / 2 - 0.05, top - 0.12, 0.2], scale: [1.2, 0.35, 1.5], color: SNOW[2], flat: true },
    { geo: G.ico(0.45, 0), pos: [-d / 2 + 0.2, top - 0.05, -0.5], scale: [1.2, 0.4, 1.4], color: SNOW[2], flat: true },
  ];
}

/** A soldier in a blue parka, facing +X, feet at the origin. */
export function soldierParts(): StaticPart[] {
  return [
    { geo: G.cyl(0.07, 0.07, 0.34, 6), pos: [0, 0.17, 0.09], color: DARK },
    { geo: G.cyl(0.07, 0.07, 0.34, 6), pos: [0, 0.17, -0.09], color: DARK },
    { geo: G.capsule(0.2, 0.34, 8), pos: [0, 0.6, 0], scale: [1, 1, 1.1], color: PARKA },
    { geo: G.torus(0.2, 0.05, 6, 12), pos: [0, 0.83, 0], rot: [Math.PI / 2, 0, 0], color: SCARF },
    { geo: G.ball(0.19, 10, 8), pos: [0, 1.04, 0], color: PARKA_DK },
    { geo: G.torus(0.14, 0.045, 6, 12), pos: [0.1, 1.04, 0], rot: [0, Math.PI / 2, 0], color: FUR },
    { geo: G.ball(0.09, 8, 6), pos: [0.12, 1.03, 0], color: DARK },
    // Quiver on the back, with two feathers.
    { geo: G.cyl(0.05, 0.05, 0.5, 6), pos: [-0.17, 0.72, 0.1], rot: [0.25, 0, 0.35], color: WOOD },
    { geo: G.ball(0.045, 6, 4), pos: [-0.26, 0.98, 0.05], color: FUR },
    { geo: G.ball(0.045, 6, 4), pos: [-0.23, 0.98, 0.13], color: SCARF },
  ];
}

/** The bow and the arm that holds it, modelled around the shoulder (posed at SHOULDER height). */
export function bowParts(): StaticPart[] {
  return [
    { geo: G.capsule(0.055, 0.28, 6), pos: [0.17, 0, 0], rot: [0, 0, Math.PI / 2], color: PARKA },
    { geo: G.torus(0.36, 0.028, 5, 14, Math.PI), pos: [0.2, 0, 0], rot: [0, 0, -Math.PI / 2], color: WOOD },
    { geo: G.box(0.012, 0.72, 0.012), pos: [0.2, 0, 0], color: FUR, outline: false },
  ];
}

/** An arrow along +X, about a meter long, centered on its middle. */
export function arrowParts(): StaticPart[] {
  return [
    { geo: G.cyl(0.026, 0.026, 0.9, 5), rot: [0, 0, Math.PI / 2], color: 0xf2c366 },
    { geo: G.cone(0.07, 0.2, 5), pos: [0.55, 0, 0], rot: [0, 0, -Math.PI / 2], color: 0xf4f8ff },
    { geo: G.box(0.18, 0.012, 0.14), pos: [-0.42, 0, 0], color: SCARF, outline: false },
    { geo: G.box(0.18, 0.14, 0.012), pos: [-0.42, 0, 0], color: FUR, outline: false },
  ];
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);
const _Z = new THREE.Vector3(0, 0, 1);

/** Pose a model whose +X is its front: at (x, y, z), turned to ground `heading`, raised by `pitch`. */
function pose(out: THREE.Matrix4, x: number, y: number, z: number, heading: number, pitch: number, scale = 1) {
  _qy.setFromAxisAngle(_Y, -heading);
  _qz.setFromAxisAngle(_Z, pitch);
  _q.copy(_qy).multiply(_qz);
  return out.compose(_p.set(x, y, z), _q, _s.set(scale, scale, scale));
}

export class BowmenRender {
  readonly group = new THREE.Group();
  private ledges: InstancedProp;
  private men: InstancedProp;
  private bows: InstancedProp;
  private arrows: InstancedProp;
  private key = "";

  constructor() {
    const slots = 40;
    this.ledges = new InstancedProp(ledgeParts(), LEDGES.length, { outline: OUTLINE.prop });
    this.men = new InstancedProp(soldierParts(), slots, { outline: OUTLINE.character });
    this.bows = new InstancedProp(bowParts(), slots, { outline: OUTLINE.thin });
    this.arrows = new InstancedProp(arrowParts(), BOWMEN.maxArrows + slots, { outline: OUTLINE.thin });
    this.group.add(this.ledges.group, this.men.group, this.bows.group, this.arrows.group);
    this.group.visible = false;
  }

  /** Place the ledges for these archers, once per change. */
  private build(b: Bowmen) {
    const used = [...new Set(b.men.map((m) => m.slot.ledge))].sort((x, y) => x - y);
    used.forEach((li, i) => {
      const l = LEDGES[li];
      this.ledges.setAt(i, pose(_m, l.x, 0, l.z, l.heading, 0));
    });
    this.ledges.count = used.length;
    this.ledges.commit();
  }

  /** Draw this frame. `alpha` is the share of a step between the last two (for arrows); `time` is the animation clock. */
  update(b: Bowmen<any>, alpha: number, time: number) {
    const n = b.men.length;
    this.group.visible = n > 0;
    if (n === 0) return;
    const key = b.men.map((m) => m.slot.ledge).join(",");
    if (key !== this.key) {
      this.key = key;
      this.build(b);
    }

    let na = 0;
    for (let i = 0; i < n; i++) {
      const m = b.men[i];
      const s = m.slot;
      // A soldier breathes a little, and sways a touch faster while drawing.
      const idle = Math.sin(time * 1.6 + i * 1.9) * 0.012;
      pose(_m, s.x, s.y + idle, s.z, m.heading, 0);
      this.men.setAt(i, _m);

      let pitch = 0;
      let back = 0;
      if (m.state === "draw" && m.target) {
        pitch = this.pitchOf(m, m.target);
        back = Math.max(0, Math.min(1, m.t / (b.held ? VOLLEY.draw : BOWMEN.draw)));
      }
      pose(_m, s.x, s.y + SHOULDER + idle, s.z, m.heading, pitch);
      this.bows.setAt(i, _m);

      if (m.state === "draw" && m.target) {
        // The arrow on the string, drawn back as the bow fills.
        const c = Math.cos(m.heading);
        const sn = Math.sin(m.heading);
        const reach = 0.5 - 0.3 * back;
        const cp = Math.cos(pitch);
        pose(_m, s.x + c * reach * cp, s.y + SHOULDER + Math.sin(pitch) * reach + idle, s.z + sn * reach * cp, m.heading, pitch);
        this.arrows.setAt(na++, _m);
      }
    }
    this.men.count = this.bows.count = n;
    this.men.commit();
    this.bows.commit();

    const cap = this.arrows.fill.instanceMatrix.count;
    for (const a of b.arrows) {
      if (na >= cap) break;
      const x = a.px + (a.x - a.px) * alpha;
      const y = a.py + (a.y - a.py) * alpha;
      const z = a.pz + (a.z - a.pz) * alpha;
      const h = Math.hypot(a.vx, a.vz) || 1e-6;
      const heading = Math.atan2(a.vz, a.vx);
      const pitch = Math.atan2(a.vy, h);
      // A stuck arrow shrinks away in its last moments.
      const fade = a.state === "stuck" ? Math.min(1, (BOWMEN.linger - a.t) / 0.4) : 1;
      if (fade <= 0.01) continue;
      pose(_m, x, y, z, heading, pitch, fade);
      // In the air they are drawn oversized, so a volley reads across the whole cave.
      if (a.state === "fly") _m.scale(_s.set(1.8, 1.8, 1.8));
      this.arrows.setAt(na++, _m);
    }
    this.arrows.count = na;
    this.arrows.commit();
  }

  /** How far up the bow points to put an arrow into `t`. */
  private pitchOf(m: Bowman<any>, t: BowTarget) {
    const sy = m.slot.y + LEDGE.eye;
    const a = aim(m.slot.x, sy, m.slot.z, t);
    return Math.atan2(a.vy, Math.hypot(a.vx, a.vz));
  }

  dispose() {
    this.ledges.dispose();
    this.men.dispose();
    this.bows.dispose();
    this.arrows.dispose();
  }
}


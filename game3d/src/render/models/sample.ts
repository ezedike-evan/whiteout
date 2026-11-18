// Reference model: the smallest complete example of the model contract. Not used by the game.
// Open /viewer.html?m=sample&sheet to see it. Copy the shape of this file for real characters.

import { COLOR } from "../../config";
import type { ActorView } from "../../sim/views";
import { G, OUTLINE, Rig, type RigBlueprint, type RigInstance } from "../toon";
import type { Demo, Model } from "./types";

let blueprint: RigBlueprint | null = null;

/** Build the shared geometry once. Model space: +Y up, faces +Z, feet on y = 0, meters. */
function build(): RigBlueprint {
  const rig = new Rig();
  rig.bone("body", "root", [0, 0.5, 0]);
  rig.bone("head", "body", [0, 0.95, 0]);
  rig.bone("armL", "body", [0.34, 0.8, 0]);
  rig.bone("armR", "body", [-0.34, 0.8, 0]);

  rig.add(G.ball(0.42), { bone: "body", color: COLOR.snow, pos: [0, 0.5, 0], scale: [1, 1.1, 0.9] });
  rig.add(G.ball(0.34), { bone: "head", color: COLOR.snow, pos: [0, 1.2, 0] });
  rig.add(G.ball(0.25, 12, 8), { bone: "head", color: COLOR.lofiBlue, pos: [0, 1.18, 0.16], scale: [1, 0.8, 0.7] });
  for (const side of [1, -1]) {
    rig.add(G.cone(0.1, 0.3, 6), { bone: "head", color: COLOR.snow, pos: [side * 0.2, 1.5, 0], rot: [0, 0, -side * 0.5] });
    rig.add(G.capsule(0.09, 0.3), { bone: side > 0 ? "armL" : "armR", color: COLOR.snow, pos: [side * 0.42, 0.6, 0] });
    rig.add(G.ball(0.12, 10, 8), { bone: side > 0 ? "armL" : "armR", color: COLOR.lofiBlue, pos: [side * 0.42, 0.36, 0] });
    // Eyes sit on the unlit glow layer so they stay bright in shadow.
    rig.add(G.ball(0.05, 8, 6), { bone: "head", layer: "glow", color: COLOR.ember, pos: [side * 0.1, 1.22, 0.33] });
  }
  rig.add(G.ico(0.16), { bone: "body", color: COLOR.iceArt, pos: [0, 0.55, -0.4], flat: true });
  return rig.build();
}

export class SampleModel implements Model<ActorView> {
  private rig: RigInstance;
  readonly root;

  constructor() {
    blueprint ??= build();
    this.rig = blueprint.spawn({ outline: OUTLINE.character });
    this.root = this.rig.root;
  }

  update(v: ActorView, _dt: number, time: number) {
    const b = this.rig.bones;
    const speed = Math.hypot(v.vx, v.vz);
    // Squash & stretch from the sim on the body bone; bob and swing from the render clock.
    b.body.scale.set(v.sx, v.sy, v.sx);
    b.body.position.y = 0.5 + Math.sin(time * 3) * 0.02 + (speed > 0.2 ? Math.abs(Math.sin(time * 12)) * 0.06 : 0);
    const swing = speed > 0.2 ? Math.sin(time * 12) * 0.9 : Math.sin(time * 2) * 0.08;
    b.armL.rotation.x = swing;
    b.armR.rotation.x = -swing;
    b.head.rotation.y = Math.sin(time * 1.3) * 0.25;
    this.rig.setTint(v.flash > 0 ? 0xffffff : v.warn);
    this.rig.setGlow(1 + 0.4 * Math.sin(time * 6));
  }

  dispose() {
    this.rig.dispose();
  }
}

export function demo(): Demo<ActorView> {
  return {
    size: 1.6,
    create: () => new SampleModel(),
    view: () => ({ x: 0, z: 0, y: 0, vx: 0, vz: 0, r: 0.4, heading: Math.PI / 2, hp: 10, maxHp: 10, dead: false, flash: 0, warn: null, sx: 1, sy: 1, bob: 0 }),
    presets: {
      idle: () => {},
      run: (v) => {
        v.vz = 4;
      },
      squash: (v, t) => {
        v.sx = 1 + 0.25 * Math.sin(t * 8);
        v.sy = 1 - 0.2 * Math.sin(t * 8);
      },
      flash: (v) => {
        v.flash = 0.08;
      },
      warn: (v, t) => {
        v.warn = Math.floor(t * 18) % 2 === 0 ? COLOR.ember : null;
      },
      turned: (v) => {
        v.heading = Math.PI / 2 + 2.2;
      },
      lifted: (v, t) => {
        v.y = 0.8 + 0.3 * Math.sin(t * 4);
      },
    },
  };
}

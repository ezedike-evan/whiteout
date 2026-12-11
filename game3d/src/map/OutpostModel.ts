// The outpost: a cave mouth in a rock arch, built in code like every other model. It faces -z at yaw 0.
// Its tier shows three ways, so it reads from far and from close: a tall light beacon in the tier color
// (visible through the fog, so you can steer toward it), torches in the tier color either side of the mouth,
// and one crystal on the lintel for each tier. Every outpost shares the same geometry and materials; a new one
// only makes a small group that points at them, so fourteen caves cost a few draw calls each.

import * as THREE from "three";
import { G, staticMesh, type StaticPart } from "../render/toon";
import { OUTPOST, type Outpost } from "../sim/Outposts";

/** Tier 1 (easy) to 5 (deadly): green, yellow, orange, red, violet. */
export const TIER_COLOR: readonly number[] = [0x6fe39a, 0xf5d95c, 0xf5983f, 0xec4f58, 0xb866f0];
export const tierColor = (tier: number) => TIER_COLOR[Math.min(TIER_COLOR.length, Math.max(1, tier)) - 1];
export const tierCss = (tier: number) => `#${tierColor(tier).toString(16).padStart(6, "0")}`;

const ROCK = 0x6c78a8;
const ROCK_DK = 0x525d8a;
const ROCK_LT = 0x8a96c4;
const SNOW = 0xf4f8ff;
const MOUTH = 0x0a0d1c;
const WOOD = 0x4a3d52;

/** The cave itself: the same for every outpost (they differ in tier marks and in how they are turned). */
function rockParts(): StaticPart[] {
  const part = (geo: THREE.BufferGeometry, color: number, pos: [number, number, number], scale: number | [number, number, number], rot?: [number, number, number], outline = true): StaticPart => ({
    geo,
    color,
    pos,
    scale,
    rot,
    flat: true,
    outline,
  });
  return [
    // The big mass behind the mouth.
    part(G.ico(5.6, 1), ROCK, [0, 3.0, 8.0], [1.35, 1.1, 1.0], [0.1, 0.4, 0]),
    part(G.ico(3.4, 1), ROCK_DK, [-5.6, 1.8, 3.4], [1, 1.2, 1], [0.3, 1.1, 0.2]),
    part(G.ico(3.4, 1), ROCK_DK, [5.8, 1.7, 3.2], [1, 1.15, 1], [0.2, 2.1, 0.1]),
    // Pillars either side of the mouth, and the lintel across the top.
    part(G.ico(2.5, 1), ROCK, [-4.1, 2.5, -0.4], [0.85, 1.5, 1], [0.1, 0.7, 0]),
    part(G.ico(2.5, 1), ROCK, [4.1, 2.5, -0.5], [0.85, 1.5, 1], [0.1, 2.4, 0]),
    part(G.ico(2.6, 1), ROCK_LT, [0, 5.4, -0.6], [1.85, 0.6, 0.95], [0.05, 0.1, 0.04]),
    // Boulders at the feet.
    part(G.ico(1.5, 1), ROCK_LT, [-6.4, 0.7, -2.6], [1.1, 0.8, 1], [0, 0.5, 0]),
    part(G.ico(1.1, 1), ROCK, [6.2, 0.5, -3.0], [1, 0.8, 1.1], [0, 1.8, 0]),
    part(G.ico(0.9, 1), ROCK_DK, [-2.8, 0.4, -4.4], 1, [0, 2.4, 0]),
    // Snow caps.
    part(G.ico(2.7, 1), SNOW, [0, 8.2, 7.6], [1.3, 0.5, 1], [0, 0.2, 0], false),
    part(G.ico(1.5, 1), SNOW, [0, 6.6, -0.6], [1.8, 0.4, 0.85], [0, 0, 0], false),
    part(G.ico(1.4, 1), SNOW, [-4.1, 4.5, -0.4], [0.8, 0.5, 0.9], [0, 0, 0], false),
    part(G.ico(1.4, 1), SNOW, [4.1, 4.4, -0.5], [0.8, 0.5, 0.9], [0, 0, 0], false),
    // The dark mouth: a recess between the pillars, with a floor of trampled snow leading out of it.
    { geo: G.box(5.0, 4.3, 3.0), color: MOUTH, pos: [0, 2.1, 1.0], outline: false },
    { geo: G.box(3.0, 0.1, 5.2), color: 0xdfe9f7, pos: [0, 0.08, -3.1], outline: false },
    // Wooden supports framing the mouth.
    { geo: G.box(0.34, 4.0, 0.34), color: WOOD, pos: [-2.3, 2.0, -1.3] },
    { geo: G.box(0.34, 4.0, 0.34), color: WOOD, pos: [2.3, 2.0, -1.3] },
    { geo: G.box(4.9, 0.36, 0.36), color: WOOD, pos: [0, 4.05, -1.3] },
  ];
}

/** The marks for one tier: torches in its color either side of the mouth and a crystal on the lintel for each step. */
function tierParts(tier: number): StaticPart[] {
  const c = tierColor(tier);
  const out: StaticPart[] = [];
  for (const sx of [-1, 1]) {
    out.push({ geo: G.cyl(0.1, 0.14, 1.9, 6), color: WOOD, pos: [sx * 3.4, 0.95, -3.6] });
    out.push({ geo: G.ico(0.4, 0), color: c, pos: [sx * 3.4, 2.15, -3.6], scale: [1, 1.5, 1], outline: false, flat: true });
  }
  const w = 0.9;
  for (let i = 0; i < tier; i++) {
    const x = (i - (tier - 1) / 2) * w;
    out.push({ geo: G.octa(0.42), color: c, pos: [x, 6.7, -1.6], scale: [0.8, 1.6, 0.8], flat: true });
  }
  return out;
}

export interface OutpostView {
  root: THREE.Group;
  /** The ground height it stands on, found once. */
  base: number;
  /** Position it for this moment: rises out of the ground, sinks back, and dims the beacon while a patrol is inside. */
  pose(o: Outpost, near: boolean): void;
}

interface Kit {
  rock: THREE.Group;
  marks: THREE.Group[];
  beacon: THREE.BufferGeometry;
  beaconMats: THREE.MeshBasicMaterial[];
}
let kit: Kit | null = null;

function getKit(): Kit {
  if (kit) return kit;
  const beacon = new THREE.CylinderGeometry(0.35, 1.1, 1, 10, 1, true);
  beacon.translate(0, 0.5, 0);
  kit = {
    rock: staticMesh(rockParts()),
    marks: [1, 2, 3, 4, 5].map((t) => staticMesh(tierParts(t))),
    beacon,
    beaconMats: [1, 2, 3, 4, 5].map(
      (t) => new THREE.MeshBasicMaterial({ color: tierColor(t), transparent: true, opacity: 0.38, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    ),
  };
  return kit;
}

const BEACON_HEIGHT = 90;

/** Make the drawn cave for an outpost, standing on the ground at its spot (`ground` is the lowest ground around it). */
export function createOutpostView(o: Outpost, ground: number): OutpostView {
  const k = getKit();
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.add(k.rock.clone(), k.marks[o.tier - 1].clone());
  // Share geometry and materials: clone() on a Group shares them, only the Object3D nodes are new.
  const light = new THREE.Mesh(k.beacon, k.beaconMats[o.tier - 1]);
  light.renderOrder = 2;
  light.frustumCulled = false;
  body.rotation.y = o.yaw;
  // The beacon rises from the back of the cave, so it does not show through the mouth.
  light.position.set(Math.sin(o.yaw) * 6.5, 0, Math.cos(o.yaw) * 6.5);
  root.add(body, light);
  root.position.set(o.x, ground, o.z);

  const view: OutpostView = {
    root,
    base: ground,
    pose(s, near) {
      // 0 = buried, 1 = standing. Smoothstep so it eases out of and into the ground.
      const raw = s.state === "rising" ? s.t / OUTPOST.rise : s.state === "sinking" ? 1 - s.t / OUTPOST.sink : 1;
      const k01 = Math.min(1, Math.max(0, raw));
      const e = k01 * k01 * (3 - 2 * k01);
      body.position.y = -11 * (1 - e);
      body.visible = near && e > 0.001;
      // The beacon grows up out of the cave, and is thin while a patrol is inside.
      const w = s.state === "claimed" ? 0.35 : 1;
      light.scale.set(w, BEACON_HEIGHT * e, w);
      light.visible = e > 0.001;
    },
  };
  return view;
}

// The snow truck, built in code like every other model: chunky blue cab, a bed with crates, a gold plow, and
// four big lugged wheels. The front faces -z at yaw 0. Up close a truck is 14 draw calls (body, cab, plow and
// 4 wheels, each with its ink outline). Far away it is one merged mesh (2 draw calls), so a long convoy stays cheap.
// All trucks share the same geometry and materials; a new truck only makes small groups that point at them.

import * as THREE from "three";
import { COLOR } from "../config";
import { G, staticMesh, type StaticPart } from "../render/toon";
import { CINE } from "../render/look";
import { TRUCK } from "../sim/Truck";
import { cineBody, cineCab, cinePlow, cineWheel } from "./cineTruck";

export const WHEEL = { radius: 0.64, width: 0.58 };
/** Wheel centers relative to the truck center: [x, z]. Front wheels (z < 0) steer. */
export const WHEEL_POS: readonly (readonly [number, number])[] = [
  [-TRUCK.track / 2, -TRUCK.wheelbase / 2], // front left
  [TRUCK.track / 2, -TRUCK.wheelbase / 2], // front right
  [-TRUCK.track / 2, TRUCK.wheelbase / 2], // rear left
  [TRUCK.track / 2, TRUCK.wheelbase / 2], // rear right
];

const BLUE = COLOR.lofiBlue;
const BLUE_DK = COLOR.lofiBlueDk;
const STEEL = 0x39467a;
const TIRE = 0x1b2038;

function bodyParts(): StaticPart[] {
  if (CINE) return cineBody(TRUCK.wheelbase / 2);
  return [
    // Frame and floor.
    { geo: G.box(2.2, 0.4, 5.3), color: STEEL, pos: [0, 0.82, 0] },
    // Engine hood.
    { geo: G.box(2.1, 0.78, 1.75), color: BLUE, pos: [0, 1.4, -1.65] },
    { geo: G.box(1.9, 0.14, 1.5), color: BLUE_DK, pos: [0, 1.84, -1.65] },
    // Grille and lights.
    { geo: G.box(1.5, 0.5, 0.1), color: 0x232a4a, pos: [0, 1.28, -2.55] },
    { geo: G.box(0.36, 0.24, 0.12), color: 0xfff2d0, pos: [-0.72, 1.55, -2.56], outline: false },
    { geo: G.box(0.36, 0.24, 0.12), color: 0xfff2d0, pos: [0.72, 1.55, -2.56], outline: false },
    // Bumper.
    { geo: G.box(2.45, 0.3, 0.32), color: STEEL, pos: [0, 0.82, -2.72] },
    // Fender arches over the wheels.
    { geo: G.box(0.78, 0.18, 1.35), color: BLUE_DK, pos: [-1.2, 1.34, -1.7] },
    { geo: G.box(0.78, 0.18, 1.35), color: BLUE_DK, pos: [1.2, 1.34, -1.7] },
    { geo: G.box(0.78, 0.18, 1.35), color: BLUE_DK, pos: [-1.2, 1.34, 1.7] },
    { geo: G.box(0.78, 0.18, 1.35), color: BLUE_DK, pos: [1.2, 1.34, 1.7] },
    // Bed: floor, rails and cargo.
    { geo: G.box(2.2, 0.16, 2.0), color: STEEL, pos: [0, 1.1, 1.75] },
    { geo: G.box(0.12, 0.55, 2.0), color: BLUE, pos: [-1.04, 1.4, 1.75] },
    { geo: G.box(0.12, 0.55, 2.0), color: BLUE, pos: [1.04, 1.4, 1.75] },
    { geo: G.box(2.2, 0.55, 0.12), color: BLUE, pos: [0, 1.4, 2.7] },
    { geo: G.box(0.9, 0.7, 0.9), color: COLOR.gold, pos: [-0.45, 1.58, 1.9] },
    { geo: G.box(0.8, 0.55, 0.8), color: COLOR.ember, pos: [0.5, 1.5, 1.55] },
    { geo: G.box(0.7, 0.45, 0.7), color: COLOR.gold, pos: [0.5, 1.45, 2.3] },
    // Exhaust.
    { geo: G.cyl(0.07, 0.07, 1.5, 6), color: 0x8a96bd, pos: [-1.0, 2.6, 0.9] },
    // Tail lights.
    { geo: G.box(0.28, 0.2, 0.08), color: COLOR.danger, pos: [-0.9, 1.0, 2.72], outline: false },
    { geo: G.box(0.28, 0.2, 0.08), color: COLOR.danger, pos: [0.9, 1.0, 2.72], outline: false },
  ];
}

function cabParts(): StaticPart[] {
  if (CINE) return cineCab();
  return [
    { geo: G.box(2.15, 1.25, 1.9), color: BLUE, pos: [0, 2.25, 0.05] },
    // Roof.
    { geo: G.box(2.3, 0.14, 2.05), color: BLUE_DK, pos: [0, 2.94, 0.05] },
    // Windshield and side windows.
    { geo: G.box(1.8, 0.78, 0.06), color: 0x9fd0f0, pos: [0, 2.38, -0.93], outline: false },
    { geo: G.box(0.06, 0.62, 1.2), color: 0x9fd0f0, pos: [-1.09, 2.4, 0.05], outline: false },
    { geo: G.box(0.06, 0.62, 1.2), color: 0x9fd0f0, pos: [1.09, 2.4, 0.05], outline: false },
    // Light bar.
    { geo: G.box(1.4, 0.16, 0.3), color: COLOR.gold, pos: [0, 3.1, -0.45], outline: false },
    // A white stripe down the side.
    { geo: G.box(2.2, 0.18, 0.12), color: COLOR.snow, pos: [0, 1.6, 0.9], outline: false },
  ];
}

function plowParts(): StaticPart[] {
  if (CINE) return cinePlow();
  return [
    { geo: G.box(2.7, 0.8, 0.16), color: COLOR.gold, pos: [0, 0.78, -3.0], rot: [0.25, 0, 0] },
    { geo: G.box(0.14, 0.14, 0.7), color: STEEL, pos: [-0.8, 0.8, -2.85] },
    { geo: G.box(0.14, 0.14, 0.7), color: STEEL, pos: [0.8, 0.8, -2.85] },
  ];
}

/** One wheel: a fat tire with lugs around it and a pale hub. Spins about its x axis. */
function wheelParts(): StaticPart[] {
  if (CINE) return cineWheel(WHEEL.radius, WHEEL.width);
  const parts: StaticPart[] = [
    { geo: G.cyl(WHEEL.radius, WHEEL.radius, WHEEL.width, 14), color: TIRE, rot: [0, 0, Math.PI / 2] },
    { geo: G.cyl(0.34, 0.34, WHEEL.width + 0.08, 10), color: 0xbfe6ff, rot: [0, 0, Math.PI / 2], outline: false },
  ];
  const lugs = 10;
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * Math.PI * 2;
    parts.push({
      geo: G.box(WHEEL.width + 0.04, 0.14, 0.2),
      color: 0x2c3556,
      pos: [0, Math.cos(a) * (WHEEL.radius + 0.03), Math.sin(a) * (WHEEL.radius + 0.03)],
      rot: [-a, 0, 0],
      outline: false,
    });
  }
  return parts;
}

export interface TruckView {
  /** Moves and tilts with the truck. Add this to the scene. */
  root: THREE.Group;
  /** The cab, hidden in the first-person view. */
  cab: THREE.Group;
  /** Wheel pivots in WHEEL_POS order. Set `rotation.y` to steer (front only) and the spinner's `rotation.x` to roll. */
  steerPivots: THREE.Group[];
  spinners: THREE.Group[];
  /** Switch between the detailed model (close) and the cheap merged one (far). */
  setNear(on: boolean): void;
}

/** The shared pieces, built once. */
interface Kit {
  body: THREE.Group;
  cab: THREE.Group;
  plow: THREE.Group;
  wheel: THREE.Group;
  far: THREE.Group;
}
let kit: Kit | null = null;

function getKit(): Kit {
  if (kit) return kit;
  // The far model: everything in one mesh, wheels frozen in place.
  const farWheels: StaticPart[] = [];
  for (const [x, z] of WHEEL_POS) {
    farWheels.push({ geo: G.cyl(WHEEL.radius, WHEEL.radius, WHEEL.width, 10), color: TIRE, pos: [x, WHEEL.radius, z], rot: [0, 0, Math.PI / 2] });
    farWheels.push({ geo: G.cyl(0.34, 0.34, WHEEL.width + 0.08, 6), color: 0xbfe6ff, pos: [x, WHEEL.radius, z], rot: [0, 0, Math.PI / 2], outline: false });
  }
  kit = {
    body: staticMesh(bodyParts()),
    cab: staticMesh(cabParts()),
    plow: staticMesh(plowParts()),
    wheel: staticMesh(wheelParts()),
    far: staticMesh([...bodyParts(), ...cabParts(), ...plowParts(), ...farWheels]),
  };
  return kit;
}

export function createTruckView(): TruckView {
  const k = getKit();
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  const near = new THREE.Group();
  const cab = k.cab.clone();
  near.add(k.body.clone(), cab, k.plow.clone());
  const steerPivots: THREE.Group[] = [];
  const spinners: THREE.Group[] = [];
  for (const [x, z] of WHEEL_POS) {
    const pivot = new THREE.Group();
    pivot.position.set(x, WHEEL.radius, z);
    const spin = new THREE.Group();
    spin.add(k.wheel.clone());
    pivot.add(spin);
    near.add(pivot);
    steerPivots.push(pivot);
    spinners.push(spin);
  }
  const far = k.far.clone();
  far.visible = false;
  root.add(near, far);
  let isNear = true;
  return {
    root,
    cab,
    steerPivots,
    spinners,
    setNear(on) {
      if (on === isNear) return;
      isNear = on;
      near.visible = on;
      far.visible = !on;
    },
  };
}

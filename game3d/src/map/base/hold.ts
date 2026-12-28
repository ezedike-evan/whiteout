// The hold: the working half of the base, a hollowed-out mountain under the yard seen side-on, three levels around one lift.
//   level 1 (top, by the lift to the surface):  Record chamber | Commander hall
//   level 2:                                     Training ground (archers' lane | three lanes still locked)
//   level 3:                                     Factory | Vault with five banks
// The cut-away look, the lift and the lamps are sample C; the rooms are new. Everything is built from the game's own toon helpers.

import * as THREE from "three";
import { G, InstancedProp, OUTLINE, mergeParts, staticMesh, type StaticPart } from "../../render/toon";
import { createTruckView } from "../TruckModel";
import { instancedFar } from "./trucks";
import { PIECES } from "../SceneryParts";
import { soldierParts, bowParts, arrowParts } from "../../render/BowmenRender";
import { POWERS } from "../../sim/Commander";
import { COLOR } from "../../config";
import { CINE } from "../../render/look";
import { placeModel } from "../../render/models/types";
import { demo as cubDemo } from "../../render/models/cub";
import { HATCH } from "./layout";
import { CAR_TOP } from "./hatch";
import { ARRIVE, BATCH, GRAD_TIME, LANES, type BaseModel, type Snap } from "./model";
import { angDiff, drive, makeCub, makeLofi, stepWalk, type Walker } from "./actors";

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const RH = 7.4;
export const FL = [0, 1, 2].map((i) => -2 - RH - i * (RH + 2));
export const CEIL = FL.map((f) => f + RH);

const C = {
  cut: 0x6479bd, cutDk: 0x44538f, lip: 0x93a8e6, snow: 0xeef4ff, rock: 0x1a2147, rockLt: 0x232c58,
  wood: 0x9a6a3a, woodDk: 0x5a3b33, steel: 0x39467a, steelLt: 0x8a96bd, navy: 0x2f4e92, navyDk: 0x232a4a,
  gold: COLOR.gold, goldDk: 0xd9a441, ember: COLOR.ember, ice: COLOR.ice, iceDeep: COLOR.iceDeep, void: 0x0a0d1c, mist: 0xbfd3f3, ink: 0x14182b,
};
const B = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, o: Partial<StaticPart> = {}): StaticPart =>
  ({ geo: G.box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], color, ...o });
const S = (parts: StaticPart[], w: number = OUTLINE.prop) => staticMesh(parts, { outline: w });
const unlit = (parts: StaticPart[]) => new THREE.Mesh(mergeParts(parts).fill, new THREE.MeshBasicMaterial({ vertexColors: true }));

let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rseed = (n: number) => (seed = n);

/** A room's rebuildable group, with the ticks that animate it. */
class Dyn {
  group = new THREE.Group();
  ticks: ((dt: number, t: number) => void)[] = [];
  glows: { m: THREE.Mesh; base: number; ph: number }[] = [];
  flames: { g: THREE.Group; ph: number }[] = [];
  constructor(parent: THREE.Object3D) { parent.add(this.group); }
  clear() {
    this.group.traverse((o: any) => {
      if (o.geometry && o.userData.keep !== true) o.geometry.dispose?.();
      if (o.material && o.userData.keep !== true && !Array.isArray(o.material)) o.material.dispose?.();
    });
    this.group.clear();
    this.ticks.length = 0;
    this.glows.length = 0;
    this.flames.length = 0;
  }
}

export interface HoldFrame { x: number; y: number; w: number; h: number; px: number; pw: number }

export class Hold {
  readonly group = new THREE.Group();
  /** The lift car and its cable: they come up into the yard, so they are not part of the hold's visibility. */
  readonly lift = new THREE.Group();
  readonly hits: THREE.Mesh[] = [];
  readonly frames: THREE.Mesh[] = [];
  /** Anchors for the labels, in hold-local space. */
  readonly anchors: Record<string, THREE.Vector3> = {};
  lofi: Walker;
  cub: Walker;
  /** Floor height of the car (where a soldier's feet are). */
  carFloor = FL[0];
  /** Set by the camera director while it carries the car along with the camera (null otherwise). */
  override: number | null = null;
  private car = new THREE.Group();
  private cable!: THREE.Object3D;
  private gang!: THREE.Object3D;
  private gy: number;
  private s!: Snap;
  private prev = { level: -1, gold: -1, cash: -1, gems: -1, log: "", cmd: -2, trucks: -1 };
  // In the cine look light falls off over several rings; one ring fades in a straight line and shows its edge.
  private disc: THREE.BufferGeometry = CINE ? new THREE.RingGeometry(0, 1, 28, 9) : new THREE.CircleGeometry(1, 28);
  private mat4 = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private qa = new THREE.Quaternion();
  private AY = new THREE.Vector3(0, 1, 0);
  private AX = new THREE.Vector3(1, 0, 0);
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private ONE = new THREE.Vector3(1, 1, 1);
  private dyn!: Record<"commander" | "record" | "training" | "factory" | "vault", Dyn>;
  private glows: { m: THREE.Mesh; base: number; ph: number }[] = [];
  private flames: { g: THREE.Group; ph: number }[] = [];
  private flameGeo = [new THREE.ConeGeometry(0.2, 0.75, 6).translate(0, 0.375, 0), new THREE.ConeGeometry(0.14, 0.5, 6).translate(0, 0.25, 0)];
  private flameMats = [new THREE.MeshBasicMaterial({ color: C.ember }), new THREE.MeshBasicMaterial({ color: C.gold }), new THREE.MeshBasicMaterial({ color: COLOR.emberCore })];
  private shaftSnow: { pts: THREE.Points; v: number[] } | null = null;
  // The people of the hold.
  private trainees!: InstancedProp;
  private traineeBows!: InstancedProp;
  private traineeArrows!: InstancedProp;
  private gradMen!: InstancedProp;
  private traineeLevel = 1;
  private targets: { x: number; z: number }[] = [];
  private bar: { fill: THREE.Mesh; len: number } | null = null;
  private gears: THREE.Object3D[] = [];
  private trolley: THREE.Group | null = null;
  /** The truck on the assembly bay, the crane, the welding arm and its sparks (made again whenever the factory is). */
  private factoryT = { truck: null as ReturnType<typeof createTruckView> | null, parts: [] as THREE.Object3D[], spark: null as THREE.InstancedMesh | null, arm: null as THREE.Group | null };
  private fbar: { fill: THREE.Mesh; len: number } | null = null;
  private readyTrucks = instancedFar(10);
  private doors: { pivot: THREE.Group; open: number; goal: number; inner: THREE.Mesh }[] = [];
  private crystal = new THREE.Group();
  // Lofi's travel between levels.
  private lofiGo = { lvl: 0, riding: false };
  private wantCar = false;
  private keepRide = false;
  /** Ask Lofi to stand on the car (the way up to the yard). */
  askCar() { this.wantCar = true; }
  /** True when Lofi stands on the car at its level, ready to go up. */
  get lofiRides() { return this.lofiGo.riding && this.keepRide && this.override === null; }
  private lofiTo = { lvl: 0, x: -0.8, z: 1.2, h: Math.PI / 2 };
  /** True when Lofi stands on the car in the lift well. */
  get lofiOnCar() { return this.lofiGo.riding; }
  /** True when the car could take the next batch up. */
  liftIdle = true;

  constructor(private game: BaseModel, gy: number, private world: { gy: (x: number, z: number) => number }) {
    this.gy = gy;
    this.group.position.set(HATCH.x, 0, HATCH.z);
    this.group.visible = false;
    this.lift.position.set(HATCH.x, 0, HATCH.z);
    void this.world;
    this.buildShell();
    this.buildLamps();
    this.buildLift();
    this.buildSurface();
    this.buildShaftSnow();
    this.dyn = { commander: new Dyn(this.group), record: new Dyn(this.group), training: new Dyn(this.group), factory: new Dyn(this.group), vault: new Dyn(this.group) };
    this.lofi = makeLofi(1.4);
    this.cub = makeCub(1.4);
    this.lift.add(this.lofi.model.root, this.cub.model.root);
    this.lofi.model.root.position.set(0, 0, 0);
    // People who train, march and ride: instanced soldiers.
    this.trainees = new InstancedProp(soldierParts(), 12, { outline: OUTLINE.character });
    this.traineeBows = new InstancedProp(bowParts(), 12, { outline: OUTLINE.thin });
    this.traineeArrows = new InstancedProp(arrowParts(), 24, { outline: OUTLINE.thin });
    this.gradMen = new InstancedProp(soldierParts(), 24, { outline: OUTLINE.character });
    this.group.add(this.trainees.group, this.traineeBows.group, this.traineeArrows.group, this.gradMen.group, this.readyTrucks.group);
    this.buildHits();
  }

  // ---------------------------------------------------------------- shared bits (lights, flames)

  private glow(parent: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, op = 0.22, flicker = true, d?: Dyn) {
    const disc = this.disc;
    if (!(disc.getAttribute("color"))) {
      const n = disc.getAttribute("position").count;
      const a = new Float32Array(n * 4).fill(1);
      const at = disc.getAttribute("position");
      for (let i = CINE ? 0 : 1; i < n; i++) a[i * 4 + 3] = CINE ? (1 - Math.min(1, Math.hypot(at.getX(i), at.getY(i)))) ** 2.4 : 0;
      disc.setAttribute("color", new THREE.BufferAttribute(a, 4));
    }
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, vertexColors: true });
    if (CINE) {
      // Lamplight adds to the wall behind it, is closer to white than the ember orange, and reaches further.
      mat.blending = THREE.AdditiveBlending;
      if (color === C.ember) mat.color.set(0xffa050);
      op *= 3.4;
      r *= 1.7;
    }
    const m = new THREE.Mesh(disc, mat);
    m.position.set(x, y, z);
    m.scale.setScalar(r);
    m.renderOrder = 3;
    m.userData.keep = false;
    parent.add(m);
    if (flicker) (d ? d.glows : this.glows).push({ m, base: op, ph: rand() * 6 });
    return m;
  }
  private flame(parent: THREE.Object3D, x: number, y: number, z: number, k = 1, d?: Dyn) {
    const g = new THREE.Group();
    const a = new THREE.Mesh(this.flameGeo[0], this.flameMats[0]);
    const b = new THREE.Mesh(this.flameGeo[0], this.flameMats[1]);
    b.scale.set(0.7, 0.75, 0.7);
    const c = new THREE.Mesh(this.flameGeo[1], this.flameMats[2]);
    c.scale.set(0.6, 0.6, 0.6);
    for (const m of [a, b, c]) m.userData.keep = true;
    g.add(a, b, c);
    g.position.set(x, y, z);
    g.scale.setScalar(k);
    parent.add(g);
    (d ? d.flames : this.flames).push({ g, ph: rand() * 6 });
    return g;
  }

  // ---------------------------------------------------------------- the shell: rock, floors, back walls, the lift well

  static ROOMS = [
    { id: "record", x0: -34, x1: -4, lvl: 0, wall: 0x141c46 },
    { id: "commander", x0: 4, x1: 34, lvl: 0, wall: 0x1a2155 },
    { id: "training", x0: -34, x1: -4, lvl: 1, wall: 0x16204c },
    { id: "locked", x0: 4, x1: 34, lvl: 1, wall: 0x131a3f },
    { id: "factory", x0: -34, x1: -4, lvl: 2, wall: 0x111838 },
    { id: "vault", x0: 4, x1: 34, lvl: 2, wall: 0x131738 },
  ];

  private buildShell() {
    const hold = this.group;
    const p: StaticPart[] = [];
    p.push(B(-56, -34, -62, 2, -5, 5, C.cut), B(34, 56, -62, 2, -5, 5, C.cut));
    p.push(B(-56, 56, -62, 2, -9, -5.05, C.rock));
    p.push(B(-56, -2.4, -2, 2, -5, 5, C.cut), B(2.4, 56, -2, 2, -5, 5, C.cut));
    p.push(B(-56, -2.4, 1.1, 2.1, -5.3, 5.3, C.snow), B(2.4, 56, 1.1, 2.1, -5.3, 5.3, C.snow));
    FL.forEach((f, i) => {
      p.push(B(-34, -4, f - 2, f, -5, 5, C.cut), B(4, 34, f - 2, f, -5, 5, C.cut));
      p.push(B(-34, -4, f - 0.3, f, 4.2, 5.2, C.lip, { outline: false }), B(4, 34, f - 0.3, f, 4.2, 5.2, C.lip, { outline: false }));
      if (i === 2) p.push(B(-34, 34, f - 2, f, -5, 5, C.cut));
    });
    p.push(B(-56, 56, -62, FL[2] - 2, -5, 5, C.cutDk));
    for (const r of Hold.ROOMS) {
      const f = FL[r.lvl];
      const c = CEIL[r.lvl];
      p.push(B(r.x0, r.x1, f, c, -5.05, -4.7, r.wall));
      p.push(B(r.x0, r.x1, f, f + 1.5, -4.7, -4.6, C.rockLt, { outline: false }));
      for (let x = r.x0 + 2; x < r.x1 - 1; x += 3) p.push(B(x - 0.07, x + 0.07, f + 1.5, c, -4.7, -4.64, 0x1f2a55, { outline: false }));
      for (let x = r.x0 + 1; x < r.x1; x += 7.5) p.push(B(x, x + 0.7, c - 0.9, c, -5, 5, C.cutDk));
    }
    FL.forEach((f, i) => {
      const c = CEIL[i];
      for (const s of [-1, 1]) {
        p.push(B(s * 4.4 - 0.45, s * 4.4 + 0.45, f, c, -5, -2.4, C.cutDk));
        p.push(B(s * 4.4 - 1.3, s * 4.4 + 1.3, c - 2.1, c - 1.3, -5, 5, C.cut));
      }
      p.push(B(-4, 4, f, c, -5.05, -4.8, 0x111634));
      p.push(B(-3.4, -3.1, f, c, -4.8, -4.3, C.steel), B(3.1, 3.4, f, c, -4.8, -4.3, C.steel));
    });
    p.push(B(-2.4, 2.4, -2, 2, -5.05, -4.7, 0x0e1330));
    p.push(B(-0.6, -0.45, -2, 2, -4.7, -4.5, C.steelLt), B(0.45, 0.6, -2, 2, -4.7, -4.5, C.steelLt));
    for (let y = -1.6; y < 2; y += 0.7) p.push(B(-0.5, 0.5, y, y + 0.1, -4.7, -4.55, C.steelLt, { outline: false }));
    hold.add(S(p));

    // Strata and ice veins in the rock, so it is never one flat colour.
    rseed(5);
    const strata: StaticPart[] = [];
    for (let i = 0; i < 34; i++) {
      const x = -52 + rand() * 104;
      const y = -58 + rand() * 58;
      const w = 3 + rand() * 12;
      strata.push(B(x, x + w, y, y + 0.35 + rand() * 0.5, -5.1, -4.96, rand() < 0.25 ? 0x2d3b7a : 0x141a3b, { outline: false }));
    }
    for (let i = 0; i < 14; i++) {
      const x = -54 + rand() * 108;
      const y = -60 + rand() * 56;
      strata.push({ geo: G.octa(0.5), pos: [x, y, -4.9], scale: [0.7, 1.5 + rand(), 0.4], color: i % 3 ? C.iceDeep : C.ice, flat: true, outline: false });
    }
    for (let i = 0; i < 40; i++) {
      const left = i % 2 === 0;
      const x = left ? -55 + rand() * 20 : 35 + rand() * 20;
      const y = -60 + rand() * 60;
      strata.push(B(x, x + 2 + rand() * 9, y, y + 0.2 + rand() * 0.25, 5.01, 5.04, rand() < 0.5 ? 0x4a5b9b : 0x6b80c3, { outline: false }));
    }
    for (let i = 0; i < 12; i++) {
      const x = (i % 2 ? 1 : -1) * (36 + rand() * 18);
      const y = -60 + rand() * 56;
      strata.push({ geo: G.octa(0.5), pos: [x, y, 5.1], scale: [0.6, 1.4 + rand() * 1.2, 0.35], rot: [0, 0, (rand() - 0.5) * 0.6], color: i % 3 ? C.ice : 0xe9f6ff, flat: true, outline: false });
    }
    hold.add(unlit(strata));
  }

  /** Lamps hung from the beams: bright unlit globes, so each room has warm pools in a cold mountain. */
  private buildLamps() {
    const bulbs: StaticPart[] = [];
    const chains: StaticPart[] = [];
    for (const r of Hold.ROOMS) {
      const c = CEIL[r.lvl];
      for (let x = r.x0 + 4; x < r.x1; x += 7.5) {
        const y = c - 2.2;
        chains.push(B(x + 0.3 - 0.03, x + 0.3 + 0.03, y, c - 0.9, -0.03, 0.03, C.steel, { outline: false }));
        bulbs.push({ geo: G.ball(0.28, 8, 6), pos: [x + 0.3, y - 0.1, 0], color: C.gold });
        this.glow(this.group, x + 0.3, y - 0.1, -0.5, 3.2, C.ember, 0.13);
      }
    }
    this.group.add(S(chains, OUTLINE.thin), unlit(bulbs));
  }

  private buildLift() {
    const parts: StaticPart[] = [
      B(-2.2, 2.2, 0, 0.32, -2.3, 2.3, C.steelLt), B(-2.4, 2.4, -0.4, 0, -2.5, 2.5, C.steel),
      // Low rails on three sides, a gold bar at the front, two tall posts at the back with a lamp.
      B(-2.3, -2.1, 0.3, 1.25, 2.0, 2.3, C.steel), B(2.1, 2.3, 0.3, 1.25, 2.0, 2.3, C.steel),
      B(-2.3, -2.1, 0.3, 1.1, -2.3, -0.4, C.steel), B(2.1, 2.3, 0.3, 1.1, -2.3, -0.4, C.steel),
      B(-2.3, -2.1, 0, 2.6, -2.4, -2.2, C.steel), B(2.1, 2.3, 0, 2.6, -2.4, -2.2, C.steel), B(-2.3, 2.3, 2.5, 2.7, -2.4, -2.2, C.steel),
    ];
    this.car.add(S(parts));
    // Gangways that reach the floor on both sides, only when the car is level with one.
    this.gang = S([B(-4.05, -2.2, 0, 0.32, -1.6, 2.1, C.steelLt), B(2.2, 4.05, 0, 0.32, -1.6, 2.1, C.steelLt)], OUTLINE.thin);
    this.car.add(this.gang);
    this.car.add(unlit([{ geo: G.ball(0.26, 8, 6), pos: [0, 2.3, -2.3], color: C.gold }]));
    this.glow(this.car, 0, 2.2, -1.9, 3.8, C.ember, 0.12);
    this.lift.add(this.car);
    const cable = S([B(-0.04, 0.04, 0, 1, -0.04, 0.04, C.steelLt, { outline: false })], OUTLINE.thin);
    this.cable = cable;
    this.lift.add(cable);
  }

  /** The strip of the surface above the cut: pines, a signpost, drifts and stars. */
  private buildSurface() {
    const hold = this.group;
    const pine: StaticPart[] = [
      { geo: G.cyl(0.18, 0.24, 0.7, 6), pos: [0, 0.35, 0], color: 0x4a3a52 },
      { geo: G.cone(1.25, 1.9, 8), pos: [0, 1.55, 0], color: 0x2f5f78, flat: true },
      { geo: G.cone(0.95, 1.6, 8), pos: [0, 2.45, 0], color: 0x376d86, flat: true },
      { geo: G.cone(0.65, 1.3, 8), pos: [0, 3.3, 0], color: 0x3f7a92, flat: true },
      { geo: G.cone(0.36, 0.6, 8), pos: [0, 3.75, 0], color: C.snow, flat: true },
    ];
    const pines = new InstancedProp(pine, 24, { outline: OUTLINE.prop });
    rseed(31);
    for (let i = 0; i < 20; i++) {
      const x = (i < 10 ? -1 : 1) * (9 + rand() * 40);
      const k = 0.9 + rand() * 0.9;
      this.mat4.compose(this.v1.set(x, 2, -3 + rand() * 4.5), this.quat.setFromAxisAngle(this.AY, rand() * 6), this.v2.set(k, k, k));
      pines.setAt(i, this.mat4);
    }
    pines.count = 20;
    pines.commit();
    hold.add(pines.group);
    const sign = S(PIECES.sign.parts());
    sign.position.set(-7, 2, 3);
    hold.add(sign);
    const drifts = S([{ geo: G.ico(2.2, 0), pos: [-14, 1.6, 2], scale: [1.8, 0.4, 0.8], color: C.snow, flat: true }, { geo: G.ico(2, 0), pos: [20, 1.6, 2.5], scale: [1.8, 0.4, 0.7], color: C.snow, flat: true }], OUTLINE.thin);
    hold.add(drifts);
    const pos: number[] = [];
    rseed(99);
    for (let i = 0; i < 160; i++) pos.push(-150 + rand() * 300, 8 + rand() * 90, -40);
    const starGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    hold.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, fog: false })));
  }

  private buildShaftSnow() {
    const n = 70;
    const pos = new Float32Array(n * 3);
    const v: number[] = [];
    rseed(8);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rand() - 0.5) * 4.4;
      pos[i * 3 + 1] = 18 - rand() * 56;
      pos[i * 3 + 2] = (rand() - 0.5) * 4;
      v.push(0.8 + rand() * 1.2);
    }
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 3, sizeAttenuation: false }));
    pts.frustumCulled = false;
    this.group.add(pts);
    this.shaftSnow = { pts, v };
  }

  // ---------------------------------------------------------------- clicks

  /** Anchors for the room chips and the labels inside the rooms. */
  private buildHits() {
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const rooms: { id: string; x0: number; x1: number; lvl: number }[] = [
      { id: "record", x0: -34, x1: -4, lvl: 0 },
      { id: "commander", x0: 4, x1: 34, lvl: 0 },
      { id: "training", x0: -34, x1: 34, lvl: 1 },
      { id: "factory", x0: -34, x1: -4, lvl: 2 },
      { id: "vault", x0: 4, x1: 34, lvl: 2 },
    ];
    for (const r of rooms) {
      const x0 = r.x0 - 0.3;
      const x1 = r.x1 + 0.3;
      const yTop = CEIL[r.lvl] + 0.4;
      const yBot = FL[r.lvl] - 0.3;
      const h = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, yTop - yBot, 10), hitMat);
      h.position.set((x0 + x1) / 2, (yTop + yBot) / 2, 0);
      h.userData.stop = r.id;
      this.group.add(h);
      this.hits.push(h);
      // A frame of four thin bars, in front of the cut, shown on hover.
      const t = 0.28;
      const fr = new THREE.Mesh(mergeParts([B(x0, x1, yTop - t, yTop, 5.1, 5.4, 0), B(x0, x1, yBot, yBot + t, 5.1, 5.4, 0), B(x0, x0 + t, yBot, yTop, 5.1, 5.4, 0), B(x1 - t, x1, yBot, yTop, 5.1, 5.4, 0)]).fill, new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      fr.renderOrder = 6;
      fr.userData.stop = r.id;
      this.group.add(fr);
      this.frames.push(fr);
    }
    const v = (x: number, y: number) => new THREE.Vector3(x, y, 0);
    this.anchors.record = v(-19, CEIL[0] + 0.3);
    this.anchors.commander = v(19, CEIL[0] + 0.3);
    this.anchors.training = v(-19, CEIL[1] + 0.3);
    this.anchors.locked = v(19, CEIL[1] + 0.3);
    this.anchors.factory = v(-19, CEIL[2] + 0.3);
    this.anchors.vault = v(19, CEIL[2] + 0.3);
    this.anchors.lift = v(0, CEIL[0] + 1.5);
  }

  // ---------------------------------------------------------------- the rooms, rebuilt when their numbers change

  apply(s: Snap) {
    this.s = s;
    const pv = this.prev;
    const trucks = this.game.trucks;
    const logKey = s.log.map((e) => `${e.tier}${e.result}`).join() + s.cleared;
    if (pv.level !== s.level) { this.buildTraining(); pv.level = s.level; }
    if (pv.gold !== s.gold || pv.cash !== s.cash || pv.gems !== s.gems) { this.buildVault(); pv.gold = s.gold; pv.cash = s.cash; pv.gems = s.gems; }
    if (pv.log !== logKey) { this.buildRecord(); pv.log = logKey; }
    if (pv.cmd !== (s.commander ?? -1)) { this.buildCommander(); pv.cmd = s.commander ?? -1; }
    if (pv.trucks !== trucks || !this.dyn.factory.group.children.length) { this.buildFactory(); pv.trucks = trucks; }
  }

  // ---- Training ground: the archers' lane on the left, three lanes still locked on the right.

  private recolor(parts: StaticPart[], map: Record<number, number>): StaticPart[] {
    return parts.map((p) => (map[p.color] !== undefined ? { ...p, color: map[p.color] } : p));
  }
  private archerParts(L: number): StaticPart[] {
    let parts = soldierParts();
    if (L >= 2) parts = this.recolor(parts, { 0xff9a4a: C.gold });
    if (L >= 3) parts.push({ geo: G.ball(0.1, 8, 6), pos: [0, 0.84, 0.21], scale: [1, 0.7, 1], color: C.gold }, { geo: G.ball(0.1, 8, 6), pos: [0, 0.84, -0.21], scale: [1, 0.7, 1], color: C.gold });
    if (L >= 4) parts.push({ geo: G.cone(0.07, 0.28, 6), pos: [0, 1.36, 0], color: C.gold }, { geo: G.torus(0.19, 0.035, 5, 12), pos: [0, 1.15, 0], rot: [Math.PI / 2, 0, 0], color: C.gold });
    if (L >= 5) parts.push({ geo: G.box(0.05, 0.62, 0.5), pos: [-0.2, 0.6, 0], color: C.gold }, { geo: G.box(0.052, 0.12, 0.52), pos: [-0.2, 0.3, 0], color: C.ember, outline: false });
    return parts;
  }
  /** Where trainee i stands on the firing line. */
  private traineeSpot(i: number) {
    return { x: -5.2 - i * 0.92, z: -3.1 + (i * 6.2) / (BATCH - 1) };
  }

  private buildTraining() {
    const d = this.dyn.training;
    d.clear();
    const L = this.s.level;
    const f = FL[1];
    const p: StaticPart[] = [];
    // Banners on the back wall of the archers' lane: one lit for every level, empty poles for the rest.
    for (let i = 0; i < 5; i++) {
      const x = -30 + i * 5.6;
      p.push(B(x - 1.1, x + 1.1, f + 6.85, f + 7.05, -4.6, -4.4, C.woodDk));
      if (i < L) {
        p.push(B(x - 0.85, x + 0.85, f + 3.9, f + 6.85, -4.58, -4.5, C.navy));
        p.push(B(x - 0.12, x + 0.12, f + 4.1, f + 6.7, -4.5, -4.46, C.gold, { outline: false }));
        p.push({ geo: G.octa(0.38), pos: [x, f + 5.6, -4.42], scale: [1, 1, 0.3], color: C.gold, flat: true, outline: false });
        p.push({ geo: G.cone(0.85, 0.7, 3), pos: [x, f + 3.6, -4.54], rot: [Math.PI, 0, 0], color: C.navy });
      }
    }
    for (let z = -4; z <= 4; z += 2) p.push(B(-33, -4.6, f, f + 0.03, z - 0.04, z + 0.04, 0x3b4a85, { outline: false }));
    p.push(B(-4.4, -4.2, f, f + 0.04, -4.6, 4.6, C.gold, { outline: false }));
    for (let x = -10; x > -33; x -= 4.2) p.push(B(x - 0.15, x + 0.15, f, f + 0.55, 4.3, 4.6, C.wood), B(x - 0.2, x + 0.2, f + 0.55, f + 0.65, 4.25, 4.65, C.gold, { outline: false }));
    // Targets: straw discs on stands, further out for every level.
    this.targets = [];
    for (let i = 0; i < L; i++) {
      const x = -(17.5 + i * 3.1);
      const z = -3 + i * 1.5;
      this.targets.push({ x, z });
      p.push(B(x - 0.12, x + 0.12, f, f + 1.3, z - 0.55, z - 0.4, C.wood), B(x - 0.12, x + 0.12, f, f + 1.3, z + 0.4, z + 0.55, C.wood));
      const ring = (r: number, col: number, o: number) => ({ geo: G.cyl(r, r, 0.22, 16), pos: [x + o * 0.77, f + 1.95, z + o * 0.64] as [number, number, number], rot: [0, -0.7, Math.PI / 2] as [number, number, number], color: col, outline: o === 0 });
      p.push(ring(1.08, C.woodDk, 0), ring(0.95, C.snow, 0.02), ring(0.72, C.ember, 0.04), ring(0.48, C.snow, 0.06), ring(0.24, C.gold, 0.08));
    }
    for (let i = 0; i < Math.min(L, 4); i++) {
      const x = -4.6 + i * 0.0 - i * 0.0;
      void x;
    }
    // A rack of spare bows and a hay stack at the far end.
    p.push(B(-33, -29.6, f, f + 1.1, -4.4, -2.6, C.wood), B(-32.7, -29.9, f + 1.1, f + 2.0, -4.2, -2.8, C.wood));
    p.push(B(-5.2, -3.8, f, f + 1.0, -4.5, -3.2, C.wood), B(-5.0, -4.0, f + 1.0, f + 1.1, -4.4, -3.3, C.woodDk, { outline: false }));
    for (let k = 0; k < 4; k++) p.push({ geo: G.torus(0.4, 0.03, 4, 10, Math.PI), pos: [-4.9 + k * 0.28, f + 1.55, -3.9], rot: [0, 0, Math.PI / 2], color: 0x9a6a3a, outline: false });
    // The progress board above the lane: a frame with a bar that fills.
    const bx0 = -27;
    const bx1 = -11;
    p.push(B(bx0 - 0.4, bx1 + 0.4, f + 6.0, f + 6.9, -4.45, -4.25, C.navyDk), B(bx0, bx1, f + 6.25, f + 6.65, -4.2, -4.1, C.rock, { outline: false }));
    d.group.add(S(p));
    const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 0.12).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: C.gold }));
    fill.position.set(bx0, f + 6.45, -4.05);
    d.group.add(fill);
    this.bar = { fill, len: bx1 - bx0 };
    // Trainees with the gear the level has earned.
    this.trainees.dispose?.();
    d.group.add(this.hold_noop());
    // The locked lanes on the right: a grate, a lock, a dim hint of what will be trained there.
    this.buildLockedLanes(d, f);
    // Torches.
    d.group.add(S([B(-33.4, -33.2, f + 3.0, f + 4.2, -4.4, -4.2, C.woodDk)], OUTLINE.thin));
    this.flame(d.group, -33.3, f + 4.2, -4.3, 0.9, d);
    this.glow(d.group, -33.3, f + 4.5, -4.2, 3.4, C.ember, 0.16, true, d);
    // The trainees' meshes depend on the level (gear), so remake the prop.
    this.remakeTrainees(L);
    d.ticks.push((dt, t) => this.trainTick(dt, t, f));
  }
  private hold_noop() { return new THREE.Group(); }

  private remakeTrainees(L: number) {
    this.group.remove(this.trainees.group, this.traineeBows.group);
    this.trainees.dispose();
    this.traineeBows.dispose();
    this.trainees = new InstancedProp(this.archerParts(L), 12, { outline: OUTLINE.character });
    this.traineeBows = new InstancedProp(this.recolor(bowParts(), L >= 5 ? { 0x9a6a3a: C.gold } : {}), 12, { outline: OUTLINE.thin });
    this.group.add(this.trainees.group, this.traineeBows.group);
    this.traineeLevel = L;
  }

  private buildLockedLanes(d: Dyn, f: number) {
    const names = LANES.slice(1);
    const p: StaticPart[] = [];
    const hint: StaticPart[] = [];
    names.forEach((_n, k) => {
      const x0 = 4 + k * 10;
      const x1 = x0 + 10;
      const cx = (x0 + x1) / 2;
      // The bay: a dark inset, with a dim picture of what the lane will hold.
      p.push(B(x0 + 0.35, x1 - 0.35, f, f + 5.6, -4.64, -4.5, 0x10163a));
      if (k === 0) {
        // Bombers: round black bombs with gold fuses, in a pyramid.
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3 - r; c++) {
          const bx = cx - 1.3 + c * 1.3 + r * 0.65;
          const by = f + 0.55 + r * 1.0;
          hint.push({ geo: G.ball(0.55, 10, 8), pos: [bx, by, -3.6], color: 0x232a4a }, { geo: G.cone(0.08, 0.3, 5), pos: [bx + 0.1, by + 0.65, -3.6], color: C.gold, outline: false });
        }
      } else if (k === 1) {
        // Shield wall: big round shields leaning on the wall.
        for (let c = 0; c < 4; c++) hint.push({ geo: G.cyl(0.85, 0.85, 0.16, 14), pos: [cx - 3.0 + c * 2.0, f + 1.3, -3.7 + (c % 2) * 0.4], rot: [Math.PI / 2 - 0.25, 0, 0], color: c % 2 ? C.navy : C.steelLt }, { geo: G.ball(0.22, 6, 5), pos: [cx - 3.0 + c * 2.0, f + 1.3, -3.4 + (c % 2) * 0.4], color: C.gold, outline: false });
      } else {
        // Frost scouts: skis and poles leaning on the wall.
        for (let c = 0; c < 3; c++) {
          hint.push(B(cx - 2.0 + c * 1.5, cx - 1.8 + c * 1.5, f, f + 3.6, -3.7, -3.55, C.steelLt, { rot: [0, 0, 0.06] } as never));
          hint.push({ geo: G.cyl(0.05, 0.05, 3.0, 5), pos: [cx + 1.9 + c * 0.5, f + 1.5, -3.5], rot: [0, 0, -0.1], color: C.woodDk, outline: false });
        }
      }
      // The grate in front: bars, rails, a name board and a gold lock.
      for (let b = 0; b <= 20; b++) p.push(B(x0 + 0.5 + b * 0.45 - 0.04, x0 + 0.5 + b * 0.45 + 0.04, f, f + 5.2, 2.35, 2.45, C.steelLt, { outline: false }));
      for (const y of [0.1, 1.1, 2.9, 4.9]) p.push(B(x0 + 0.35, x1 - 0.35, f + y, f + y + 0.16, 2.3, 2.5, C.steel));
      for (const x of [x0 + 0.35, x1 - 0.55]) p.push(B(x, x + 0.2, f, f + 5.3, 2.28, 2.52, C.steel));
      p.push(B(x0 + 1.0, x1 - 1.0, f + 5.3, f + 6.5, 2.3, 2.55, C.navyDk));
      p.push(B(cx - 0.55, cx + 0.55, f + 2.1, f + 2.95, 2.5, 2.85, C.gold), { geo: G.torus(0.3, 0.07, 5, 10, Math.PI), pos: [cx, f + 2.95, 2.65], color: C.goldDk });
      p.push(B(cx - 0.06, cx + 0.06, f + 2.3, f + 2.65, 2.85, 2.9, C.navyDk, { outline: false }));
    });
    d.group.add(S(p));
    // The hint goes in an unlit-dim material so it reads as "not yet".
    const hm = S(hint, OUTLINE.thin);
    hm.traverse((o: any) => { if (o.material && o.material.color && !o.material.vertexColors) o.material.opacity = 1; });
    d.group.add(hm);
  }

  private trainTick(dt: number, t: number, f: number) {
    const g = this.game;
    const on = g.batchOn;
    const n = on ? BATCH : 0;
    const L = this.s.level;
    const m = this.mat4;
    // The bar.
    if (this.bar) {
      const prog = on ? g.batchFrac : 0;
      this.bar.fill.scale.x = Math.max(0.001, this.bar.len * prog);
      this.bar.fill.visible = on;
    }
    // Ten trainees: shooting on their own beat, with a few jogging on the spot at the back.
    for (let i = 0; i < n; i++) {
      const sp = this.traineeSpot(i);
      const bob = Math.sin(t * 1.6 + i * 1.9) * 0.012;
      this.pose(m, sp.x, f + bob, sp.z, Math.PI, 1.15);
      this.trainees.setAt(i, m);
      this.pose(m, sp.x, f + 0.98 + bob, sp.z, Math.PI, 1.15);
      this.traineeBows.setAt(i, m);
    }
    this.trainees.count = this.traineeBows.count = n;
    this.trainees.commit();
    this.traineeBows.commit();
    let k = 0;
    if (this.targets.length) for (let i = 0; i < n; i++) {
      const sp = this.traineeSpot(i);
      const tg = this.targets[i % this.targets.length];
      const period = 2.7 + (i % 5) * 0.31;
      const ph = ((t + i * 0.9) % period) / 0.7;
      this.v1.set(sp.x - 0.9, f + 1.5, sp.z);
      this.v2.set(tg.x + 0.2, f + 1.95 + Math.sin(i * 2.1) * 0.35, tg.z + Math.cos(i * 1.7) * 0.4);
      if (ph < 1) {
        this.v3.lerpVectors(this.v1, this.v2, ph);
        this.v3.y += Math.sin(Math.PI * ph) * 1.1;
        const a = this.v1.clone().lerp(this.v2, Math.min(1, ph + 0.03));
        a.y += Math.sin(Math.PI * Math.min(1, ph + 0.03)) * 1.1;
        this.qa.setFromUnitVectors(this.AX, a.sub(this.v3).normalize());
        m.compose(this.v3, this.qa, this.ONE);
      } else {
        this.qa.setFromUnitVectors(this.AX, this.v1.set(-1, -0.02, 0).normalize());
        m.compose(this.v2.addScaledVector(this.AX, 0.25), this.qa, this.ONE);
      }
      this.traineeArrows.setAt(k++, m);
    }
    this.traineeArrows.count = k;
    this.traineeArrows.commit();
    void dt; void L;
  }

  /** A model that faces +x at a spot, turned to a ground heading (0 = +x, PI = -x, PI/2 = toward the camera). */
  private pose(out: THREE.Matrix4, x: number, y: number, z: number, heading: number, k = 1) {
    this.quat.setFromAxisAngle(this.AY, -heading);
    return out.compose(this.v1.set(x, y, z), this.quat, this.v2.set(k, k, k));
  }

  // ---- Factory: the assembly bay (waiting for Phase 2, where trucks get built) and the lane of the convoy's real trucks.

  private buildFactory() {
    const d = this.dyn.factory;
    d.clear();
    const f = FL[2];
    const p: StaticPart[] = [];
    // The assembly bay: a steel plate with gold lines, jack stands, rails on the ceiling for the crane.
    p.push(B(-33, -14.5, f, f + 0.32, -4.4, 4.2, C.steel), B(-33, -14.5, f + 0.32, f + 0.35, -4.4, -4.2, C.gold, { outline: false }), B(-33, -14.5, f + 0.32, f + 0.35, 4.0, 4.2, C.gold, { outline: false }));
    for (const x of [-28.5, -21]) for (const z of [-1.9, 1.9]) p.push(B(x - 0.3, x + 0.3, f + 0.35, f + 0.75, z - 0.3, z + 0.3, C.steelLt));
    p.push(B(-33, -14, f + 6.15, f + 6.4, -3.3, -3.0, C.steelLt), B(-33, -14, f + 6.15, f + 6.4, 3.0, 3.3, C.steelLt));
    for (const x of [-33, -14]) p.push(B(x - 0.15, x + 0.15, f + 6.1, f + 6.45, -3.3, 3.3, C.steel));
    // A truck's outline painted on the plate: the place where the first built truck will stand.
    for (const [x0, x1, z0, z1] of [[-29.4, -19.6, -1.9, -1.7], [-29.4, -19.6, 1.7, 1.9], [-29.4, -29.2, -1.9, 1.9], [-19.8, -19.6, -1.9, 1.9]] as const) p.push(B(x0, x1, f + 0.35, f + 0.4, z0, z1, 0xffe9a0, { outline: false }));
    // Pegboard of tools on the back wall.
    p.push(B(-32, -22, f + 2.3, f + 6.0, -4.62, -4.5, C.woodDk));
    for (let i = 0; i < 8; i++) p.push(B(-31.4 + i * 1.2, -31.2 + i * 1.2, f + 3.0 + (i % 3) * 0.5, f + 4.6 + (i % 3) * 0.4, -4.5, -4.38, i % 2 ? C.steelLt : C.gold, { outline: false }));
    // A tunnel mouth at the far left, where finished trucks will leave for the gate.
    p.push(B(-35.4, -33.4, f, f + 5.4, -5, 5, C.cutDk), B(-34, -33, f, f + 4.6, -4.7, 4.6, C.void));
    for (let i = 0; i < 4; i++) p.push(B(-33.6, -33.35, f + 0.04, f + 0.12, -3.6 + i * 2.2, -3.0 + i * 2.2, C.gold, { outline: false }));
    // The ready line on the right of the bay: a painted lane for the convoy's trucks.
    p.push(B(-14, -4.6, f, f + 0.06, -4.2, 4.0, 0x34428a, { outline: false }));
    for (let i = 0; i < 6; i++) p.push(B(-13.6 + i * 1.5, -13.2 + i * 1.5, f + 0.06, f + 0.09, -3.9, 3.8, C.gold, { outline: false }));
    d.group.add(S(p));
    // Gears on the wall behind (turning).
    const gearParts = (r: number, teeth: number, color: number): StaticPart[] => {
      const out: StaticPart[] = [{ geo: G.cyl(r, r, 0.4, 16), pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0], color }, { geo: G.cyl(r * 0.35, r * 0.35, 0.5, 10), pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0], color: C.void, outline: false }];
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2;
        out.push({ geo: G.box(r * 0.36, r * 0.3, 0.4), pos: [Math.cos(a) * r * 1.06, Math.sin(a) * r * 1.06, 0], rot: [0, 0, a], color });
      }
      return out;
    };
    this.gears = [];
    for (const [x, y, r, tn, col, dir] of [[-17.5, f + 4.5, 1.7, 10, C.steelLt, 1], [-13.6, f + 5.7, 1.1, 7, C.gold, -1]] as const) {
      const gear = S(gearParts(r, tn, col), OUTLINE.thin);
      gear.position.set(x, y, -4.4);
      gear.userData.dir = dir;
      d.group.add(gear);
      this.gears.push(gear);
    }
    // The truck on the bay: the game's own truck, its parts lowered into place as the build goes.
    const tv = createTruckView();
    tv.setNear(true);
    tv.root.scale.setScalar(0.74);
    tv.root.rotation.y = -Math.PI / 2;
    tv.root.position.set(-24.5, f + 0.75, 0.2);
    d.group.add(tv.root);
    this.factoryT.truck = tv;
    this.factoryT.parts = [...(tv.root.children[0] as THREE.Group).children];
    // The crane: a trolley on the rails with a hook line, drifting over the bay (and bringing each part over while a truck is built).
    const trolley = new THREE.Group();
    trolley.add(S([B(-0.7, 0.7, -0.25, 0.25, -0.7, 0.7, C.gold), B(-0.05, 0.05, -5, 0, -0.05, 0.05, C.steelLt, { outline: false }), B(-0.3, 0.3, -5.3, -5.0, -0.3, 0.3, C.steel)], OUTLINE.thin));
    trolley.position.set(-24, f + 6.3, 0);
    d.group.add(trolley);
    this.trolley = trolley;
    // The welding arm: two segments and a torch; it folds away when nothing is being built, and sparks fly while it works.
    const arm = new THREE.Group();
    arm.add(S([B(-0.5, 0.5, 0, 0.4, -0.5, 0.5, C.steel), B(-0.14, 0.14, 0.4, 2.2, -0.14, 0.14, C.steelLt)], OUTLINE.thin));
    const arm2 = new THREE.Group();
    arm2.position.set(0, 2.2, 0);
    arm2.add(S([B(-0.12, 0.12, 0, 1.7, -0.12, 0.12, C.gold), { geo: G.cone(0.1, 0.35, 5), pos: [0, 1.85, 0], rot: [Math.PI, 0, 0], color: C.steelLt }], OUTLINE.thin));
    arm.add(arm2);
    arm.position.set(-18.4, f, 3.3);
    arm.rotation.set(0, Math.PI * 0.82, -0.35);
    arm2.rotation.z = 1.1;
    arm.userData.arm2 = arm2;
    d.group.add(arm);
    this.factoryT.arm = arm;
    const spark = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xfff2c4 }), 10);
    spark.frustumCulled = false;
    spark.count = 0;
    d.group.add(spark);
    this.factoryT.spark = spark;
    this.glow(d.group, -24, f + 3.5, 0, 6, C.gold, 0.1, true, d);
    // The progress board above the bay: a bar that fills as the truck is built.
    d.group.add(S([B(-31.4, -17.6, f + 6.6, f + 7.2, -2.9, -2.7, C.navyDk), B(-31.0, -18.0, f + 6.75, f + 7.05, -2.68, -2.62, C.rock, { outline: false })], OUTLINE.thin));
    const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 0.08).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: C.gold }));
    fill.position.set(-31.0, f + 6.9, -2.6);
    d.group.add(fill);
    this.fbar = { fill, len: 13 };
    // The trucks of the convoy line, parked small in the ready lane: the real count, one for every ten soldiers.
    const total = Math.min(10, this.game.trucks);
    const m = this.mat4;
    for (let i = 0; i < total; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      this.quat.setFromAxisAngle(this.AY, Math.PI / 2);
      m.compose(this.v1.set(-12.2 + col * 1.5, f + 0.1, row ? -2.2 : 1.7), this.quat, this.v2.set(0.4, 0.4, 0.4));
      this.readyTrucks.set(i, m);
    }
    this.readyTrucks.count(total);
    this.readyTrucks.commit();
    this.readyTrucks.group.position.y = 0;
    d.group.add(unlit([{ geo: G.ball(0.26, 8, 6), pos: [-14, f + 5.6, 3.0], color: C.gold }, { geo: G.ball(0.26, 8, 6), pos: [-33, f + 5.6, 3.0], color: C.gold }]));
    this.glow(d.group, -9, f + 5, -4.3, 4, C.ember, 0.12, true, d);
    d.ticks.push((dt, t) => this.factoryTick(dt, t));
  }

  /** What the bay shows right now, for the checks: whether a truck stands on it, how many of its parts are down, the sparks, the progress bar. */
  factoryInfo() {
    const F = this.factoryT;
    return {
      truck: !!F.truck && F.truck.root.visible,
      parts: F.parts.filter((o) => o.visible).length,
      partCount: F.parts.length,
      sparks: F.spark ? F.spark.count : 0,
      x: F.truck ? F.truck.root.position.x : 0,
      bar: this.fbar && this.fbar.fill.visible ? this.fbar.fill.scale.x / this.fbar.len : 0,
      lane: this.readyTrucks.mesh.count,
    };
  }

  private factoryTick(dt: number, t: number) {
    const g = this.game;
    const f = FL[2];
    const on = g.truckOn;
    const prog = on ? clamp(g.truckFrac, 0, 1) : 0;
    const F = this.factoryT;
    // The truck that is driving off the bay is already counted: it joins the ready lane when it has left.
    this.readyTrucks.count(Math.min(10, Math.max(0, g.trucks - (g.truckOut > 0 ? 1 : 0))));
    for (const gear of this.gears) gear.rotation.z += dt * (on ? 1.6 : 0.8) * (gear.userData.dir ?? 1);
    if (this.fbar) {
      this.fbar.fill.scale.x = Math.max(0.001, this.fbar.len * prog);
      this.fbar.fill.visible = on;
    }
    // The truck: wheels at once, then the body, the cab and the plow come down one after another; a finished truck drives off left.
    const tv = F.truck;
    const out = g.truckOut;
    const parts = F.parts;
    if (tv) {
      tv.root.visible = on || out > 0;
      const steps = [0, 0.14, 0.4, 0.66, 0.86];
      // The first parts of a truck are children 0 body, 1 cab, 2 plow, then the four wheel pivots.
      const drop = (obj: THREE.Object3D | undefined, from: number, to: number, hy: number) => {
        if (!obj) return;
        const k = on ? clamp((prog - from) / (to - from), 0, 1) : 1;
        obj.visible = k > 0.001 || !on;
        obj.position.y = (1 - ease(k)) * hy;
      };
      for (let i = 3; i < parts.length; i++) {
        const k = on ? clamp((prog - 0.02 - (i - 3) * 0.025) / 0.1, 0, 1) : 1;
        parts[i].visible = k > 0.001 || !on;
        parts[i].scale.setScalar(Math.max(0.01, ease(k)));
      }
      drop(parts[0], steps[1], steps[2], 5);
      drop(parts[1], steps[2] + 0.04, steps[3] + 0.04, 6);
      if (parts[2]) {
        const k = on ? clamp((prog - steps[3] - 0.06) / (steps[4] - steps[3] - 0.06), 0, 1) : 1;
        parts[2].visible = k > 0.001 || !on;
        parts[2].position.z = (1 - ease(k)) * -6;
      }
      if (out > 0 && !on) {
        // Off it goes, into the tunnel.
        const u = 1 - out / ARRIVE.tunnel;
        tv.root.position.x = lerp(-24.5, -37, ease(clamp(u, 0, 1)));
        for (const sp of tv.spinners) sp.rotation.x -= dt * 8;
      } else tv.root.position.x = -24.5;
      tv.root.position.y = f + 0.75;
    }
    // The crane goes over the bay while a truck is built, and wanders when nothing is.
    if (this.trolley) {
      const tx = on ? -24.5 + Math.sin(t * 0.8) * 2.6 * (1 - 0.7 * smooth(0, 1, prog)) : -26 + Math.sin(t * 0.5) * 3;
      this.trolley.position.x += (tx - this.trolley.position.x) * Math.min(1, dt * 3);
    }
    if (F.arm) {
      const a2 = F.arm.userData.arm2 as THREE.Object3D;
      const w = on ? 1 : 0;
      F.arm.rotation.y = Math.PI * 0.82 + Math.sin(t * 1.6) * 0.2 * w;
      F.arm.rotation.z = -0.35 - w * 0.18;
      a2.rotation.z = 1.1 + Math.sin(t * 2.3) * 0.25 * w;
    }
    if (F.spark) {
      const n = on ? 8 : 0;
      const m = this.mat4;
      for (let i = 0; i < n; i++) {
        const k = (t * 2.2 + i / n) % 1;
        m.compose(this.v1.set(-21.5 + Math.sin(i * 5.3) * 0.5 + k * Math.sin(i * 2) * 0.8, f + 1.6 + k * 1.2 - k * k * 1.6 + Math.sin(i) * 0.15, 1.3 + Math.cos(i * 2.7) * 0.4), this.quat.identity(), this.v2.setScalar(1 - k));
        F.spark.setMatrixAt(i, m);
      }
      F.spark.count = n;
      F.spark.instanceMatrix.needsUpdate = true;
    }
  }

  // ---- Vault: five banks along the back wall, each with its own door and its own heap.

  private heapProps: { gold: InstancedProp | null; cash: InstancedProp | null; gems: InstancedProp | null } = { gold: null, cash: null, gems: null };
  static BANK_X = [7.4, 13.2, 19, 24.8, 30.6];
  /** What fills a bank: past this much the heap stops growing. */
  static MAX = { gold: 1000, cash: 500, gems: 60 };

  private buildVault() {
    const d = this.dyn.vault;
    d.clear();
    this.doors = [];
    const f = FL[2];
    const s = this.s;
    const DY = f + 3.7;
    const p: StaticPart[] = [];
    const amounts = [s.gold, s.cash, s.gems, 0, 0];
    const maxes = [Hold.MAX.gold, Hold.MAX.cash, Hold.MAX.gems, 1, 1];
    const glows = [C.gold, C.mist, C.ice, 0x232a4a, 0x232a4a];
    const innerGlow: THREE.Mesh[] = [];
    Hold.BANK_X.forEach((DX, i) => {
      const locked = i >= 3;
      // The recess, the ring around the door (fixed in the wall) and its bolts.
      p.push({ geo: G.disc(2.2, 24), pos: [DX, DY, -4.66], color: 0x0b0f22, outline: false });
      p.push({ geo: G.torus(2.25, 0.3, 6, 22), pos: [DX, DY, -4.5], color: C.steelLt });
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        p.push({ geo: G.ball(0.15, 6, 4), pos: [DX + Math.cos(a) * 2.25, DY + Math.sin(a) * 2.25, -4.1], color: C.gold, outline: false });
      }
      // A plaque under each door.
      p.push(B(DX - 1.5, DX + 1.5, f + 0.6, f + 1.2, -4.55, -4.35, C.navyDk), B(DX - 1.3, DX + 1.3, f + 0.75, f + 1.05, -4.33, -4.28, locked ? C.steel : C.gold, { outline: false }));
      if (locked) {
        // Chains and a padlock across the door; a dull heap of crates in front.
        p.push({ geo: G.box(5.4, 0.16, 0.16), pos: [DX, DY + 0.3, -3.3], rot: [0, 0, 0.5], color: C.steelLt }, { geo: G.box(5.4, 0.16, 0.16), pos: [DX, DY - 0.3, -3.3], rot: [0, 0, -0.5], color: C.steelLt });
        p.push(B(DX - 0.5, DX + 0.5, DY - 0.5, DY + 0.5, -3.3, -2.9, C.gold), { geo: G.torus(0.3, 0.07, 5, 10, Math.PI), pos: [DX, DY + 0.5, -3.1], color: C.goldDk });
        for (const [cx, cz, w, h] of [[-0.8, -1.6, 1.3, 1.0], [0.7, -1.4, 1.1, 0.8], [-0.1, -0.5, 1.0, 0.7]] as const) p.push(B(DX + cx - w / 2, DX + cx + w / 2, f, f + h, cz - 0.55, cz + 0.55, 0x2a3566));
      } else {
        p.push(B(DX - 1.7, DX + 1.7, f, f + 0.12, -3.0, -0.2, 0x2c3a78, { outline: false }));
      }
    });
    d.group.add(S(p));
    // Door leaves: a steel disc with a wheel, swung out on its left hinge by how full the bank is.
    Hold.BANK_X.forEach((DX, i) => {
      const locked = i >= 3;
      const leaf = S([
        { geo: G.cyl(2.0, 2.0, 0.45, 20), pos: [2.0, 0, 0], rot: [Math.PI / 2, 0, 0], color: locked ? C.steel : C.steel },
        { geo: G.torus(1.55, 0.13, 5, 20), pos: [2.0, 0, 0.27], color: locked ? C.steelLt : C.gold },
        { geo: G.box(2.9, 0.22, 0.18), pos: [2.0, 0, 0.3], color: locked ? C.steelLt : C.gold, outline: false },
        { geo: G.box(0.22, 2.9, 0.18), pos: [2.0, 0, 0.3], color: locked ? C.steelLt : C.gold, outline: false },
        { geo: G.ball(0.32, 8, 6), pos: [2.0, 0, 0.4], color: locked ? C.steelLt : C.gold },
      ]);
      const pivot = new THREE.Group();
      pivot.position.set(DX - 2.0, DY, -4.15);
      pivot.add(leaf);
      d.group.add(pivot);
      const inner = this.glow(d.group, DX, DY, -4.6, 2.2, glows[i], 0.0, false, d);
      innerGlow.push(inner);
      this.doors.push({ pivot, open: 0, goal: 0, inner });
    });
    // The heaps: gold coins, bundles of cash, cut gems, each its own prop.
    const kinds: [keyof typeof this.heapProps, number, number][] = [["gold", 0, 320], ["cash", 1, 130], ["gems", 2, 100]];
    this.heapProps = { gold: null, cash: null, gems: null };
    for (const [kind, bi, max] of kinds) {
      const r = clamp(amounts[bi] / maxes[bi], 0, 1);
      const n = Math.floor(max * Math.pow(r, 0.8));
      const parts: StaticPart[] =
        kind === "gold"
          ? [{ geo: G.cyl(0.4, 0.4, 0.12, 10), color: C.gold }, { geo: G.cyl(0.28, 0.28, 0.14, 8), pos: [0, 0.01, 0], color: 0xffe9a0, outline: false }]
          : kind === "cash"
            ? [{ geo: G.box(0.62, 0.2, 0.36), color: C.mist }, { geo: G.box(0.14, 0.22, 0.38), color: C.navy, outline: false }, { geo: G.box(0.64, 0.04, 0.38), pos: [0, 0.1, 0], color: C.snow, outline: false }]
            : [{ geo: G.octa(0.26), scale: [0.8, 1.4, 0.8], color: C.ice, flat: true }, { geo: G.octa(0.15), pos: [0.2, -0.05, 0.12], scale: [0.8, 1.3, 0.8], color: C.iceDeep, flat: true, outline: false }];
      const prop = new InstancedProp(parts, max, { outline: OUTLINE.thin });
      const R = 1.0 + 1.9 * Math.pow(r, 0.55);
      const Hh = 0.15 + 1.9 * r;
      rseed(77 + bi);
      for (let k = 0; k < n; k++) {
        const a = rand() * Math.PI * 2;
        const rr = R * Math.sqrt(rand());
        const x = Hold.BANK_X[bi] + Math.cos(a) * rr * 1.15;
        const z = -1.5 + Math.sin(a) * rr * 0.62;
        const y = f + (kind === "gems" ? 0.25 : 0.1) + Hh * Math.pow(1 - rr / R, 1.1) + rand() * 0.1;
        this.quat.setFromEuler(new THREE.Euler(kind === "cash" ? 0 : (rand() - 0.5) * 0.9, rand() * 6, kind === "cash" ? 0 : (rand() - 0.5) * 0.9));
        this.mat4.compose(this.v1.set(x, y, z), this.quat, this.ONE);
        prop.setAt(k, this.mat4);
      }
      prop.count = n;
      prop.commit();
      d.group.add(prop.group);
      this.heapProps[kind] = prop;
      if (n > 0) this.glow(d.group, Hold.BANK_X[bi], f + 1.3 + Hh * 0.5, -2.0, 2.2 + 1.2 * r, glows[bi], 0.06 + 0.1 * r, true, d);
    }
    // Sparkles over the gold.
    const sparkN = s.gold > 150 ? Math.min(7, 2 + Math.floor(s.gold / 150)) : 0;
    const spark = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.15), new THREE.MeshBasicMaterial({ color: 0xfff2c4 }), 8);
    spark.count = sparkN;
    spark.frustumCulled = false;
    d.group.add(spark);
    d.ticks.push((dt, t) => {
      for (let i = 0; i < sparkN; i++) {
        const k = 0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7);
        this.mat4.compose(this.v1.set(Hold.BANK_X[0] - 1.3 + ((i * 1.1) % 2.8), f + 1.0 + Math.min(1, s.gold / Hold.MAX.gold) * 1.4 + ((i * 0.77) % 1.2), -1.3 + Math.sin(i * 3) * 0.8), this.quat.identity(), this.v2.set(k * 1.2, k * 1.6, k * 1.2));
        spark.setMatrixAt(i, this.mat4);
      }
      spark.instanceMatrix.needsUpdate = true;
      this.doors.forEach((dr, i) => {
        const r = i >= 3 ? 0 : clamp(amounts[i] / maxes[i], 0, 1);
        dr.goal = i >= 3 ? 0 : amounts[i] <= 0 ? 0.05 : 0.35 + r * 1.1;
        dr.open += (dr.goal - dr.open) * Math.min(1, dt * 3);
        dr.pivot.rotation.y = -dr.open;
        (dr.inner.material as THREE.MeshBasicMaterial).opacity = i >= 3 ? 0 : (0.06 + 0.4 * smooth(0.05, 0.6, dr.open)) * (0.9 + 0.1 * Math.sin(t * 3 + i));
      });
    });
    d.group.add(unlit([{ geo: G.ball(0.26, 8, 6), pos: [4.8, f + 5.9, -4.3], color: C.gold }, { geo: G.ball(0.26, 8, 6), pos: [33.4, f + 5.9, -4.3], color: C.gold }]));
    // Where the labels hang: above each door.
    Hold.BANK_X.forEach((x, i) => (this.anchors[`bank${i}`] = new THREE.Vector3(x, f + 6.3, 0)));
  }

  // ---- Commander hall: a seat under a banner, empty (dust sheet, cold braziers) or held by the Yeti Commander.

  private buildCommander() {
    const d = this.dyn.commander;
    d.clear();
    const f = FL[0];
    const has = this.s.commander !== null;
    const cmd = this.s.commander ?? -1;
    const p: StaticPart[] = [];
    p.push(B(19, 29, f, f + 0.7, -4.5, 1.8, C.cutDk), B(18.8, 29.2, f + 0.7, f + 0.8, -4.5, 2.0, C.lip, { outline: false }));
    p.push(B(4.5, 19, f, f + 0.06, -0.4, 2.2, C.navy, { outline: false }), B(4.5, 19, f + 0.065, f + 0.08, -0.4, -0.2, C.gold, { outline: false }), B(4.5, 19, f + 0.065, f + 0.08, 2.0, 2.2, C.gold, { outline: false }));
    p.push(B(9.4, 14.4, f + 1.1, f + 1.3, -3.8, -1.2, C.wood), B(9.8, 10.0, f, f + 1.1, -3.6, -3.4, C.woodDk), B(13.8, 14.0, f, f + 1.1, -3.6, -3.4, C.woodDk), B(9.8, 10.0, f, f + 1.1, -1.6, -1.4, C.woodDk), B(13.8, 14.0, f, f + 1.1, -1.6, -1.4, C.woodDk));
    p.push(B(9.7, 14.1, f + 1.3, f + 1.35, -3.6, -1.4, 0x9fb6e4, { outline: false }));
    for (const [x, z] of [[10.6, -3.0], [12.0, -2.3], [13.2, -3.2]]) p.push({ geo: G.cone(0.14, 0.4, 5), pos: [x, f + 1.55, z], color: C.ember, outline: false });
    p.push(B(11.2, 11.26, f + 1.35, f + 2.2, -2.6, -2.55, C.woodDk, { outline: false }), B(11.26, 11.8, f + 1.9, f + 2.2, -2.6, -2.55, C.gold, { outline: false }));
    const TX = 24;
    p.push(B(TX - 1.6, TX + 1.6, f + 0.8, f + 1.9, -3.4, -1.2, C.steel), B(TX - 1.7, TX - 1.35, f + 1.9, f + 2.9, -3.4, -1.2, C.steel), B(TX + 1.35, TX + 1.7, f + 1.9, f + 2.9, -3.4, -1.2, C.steel));
    p.push(B(TX - 1.5, TX + 1.5, f + 1.9, f + 5.1, -3.7, -3.4, C.steel), { geo: G.cone(1.5, 1.2, 3), pos: [TX, f + 5.7, -3.55], scale: [1.1, 1, 0.16], color: C.steel });
    p.push(B(TX - 1.2, TX + 1.2, f + 2.1, f + 4.9, -3.4, -3.3, C.navy, { outline: false }), B(TX - 1.55, TX - 1.35, f + 1.9, f + 5.1, -3.45, -3.2, C.gold, { outline: false }), B(TX + 1.35, TX + 1.55, f + 1.9, f + 5.1, -3.45, -3.2, C.gold, { outline: false }));
    p.push({ geo: G.ball(0.3, 8, 6), pos: [TX, f + 6.55, -3.55], color: C.gold });
    p.push(B(TX - 4.4, TX + 4.4, f + 6.8, f + 7.05, -4.5, -4.3, C.woodDk));
    p.push(B(TX - 4.0, TX + 4.0, f + 2.9, f + 6.8, -4.58, -4.5, 0x2a3a86));
    p.push({ geo: G.cone(4.0, 1.6, 3), pos: [TX, f + 2.1, -4.54], rot: [Math.PI, 0, 0], scale: [1, 1, 0.1], color: 0x2a3a86 });
    p.push({ geo: G.ico(1.2, 0), pos: [TX, f + 4.9, -4.42], scale: [1, 1, 0.12], color: has ? C.gold : 0x5b6aa0, flat: true, outline: false });
    for (const bx of [16.8, 31.2]) p.push({ geo: G.cyl(0.18, 0.28, 1.6, 6), pos: [bx, f + 0.8, -2.2], color: C.steel }, { geo: G.cyl(0.62, 0.4, 0.4, 8), pos: [bx, f + 1.8, -2.2], color: C.steelLt });
    for (let i = 0; i < POWERS.length; i++) {
      const x = 6.5 + i * 2.6;
      const on = has && cmd === i;
      p.push(B(x - 1.0, x + 1.0, f + 4.6, f + 6.6, -4.6, -4.45, on ? C.gold : C.cutDk));
      const col = on ? C.navyDk : 0x6f84c4;
      if (i === 0) p.push(B(x - 0.7, x + 0.7, f + 5.55, f + 5.65, -4.45, -4.38, col, { outline: false }), { geo: G.cone(0.2, 0.4, 3), pos: [x + 0.8, f + 5.6, -4.4], rot: [0, 0, -Math.PI / 2], color: col, outline: false });
      if (i === 1) p.push(B(x - 0.3, x + 0.1, f + 5.5, f + 6.2, -4.45, -4.38, col, { outline: false }), B(x - 0.1, x + 0.3, f + 5.0, f + 5.7, -4.45, -4.38, col, { outline: false }));
      if (i === 2) p.push({ geo: G.cyl(0.55, 0.55, 0.08, 14), pos: [x, f + 5.6, -4.42], rot: [Math.PI / 2, 0, 0], color: col, outline: false });
      if (i === 3) p.push(B(x - 0.15, x + 0.15, f + 5.0, f + 6.2, -4.45, -4.38, col, { outline: false }), B(x - 0.6, x + 0.6, f + 5.45, f + 5.75, -4.45, -4.38, col, { outline: false }));
    }
    if (!has) {
      p.push({ geo: G.ico(1.9, 0), pos: [TX, f + 2.3, -2.4], scale: [1, 1.15, 0.9], color: 0xdbe6fb, flat: true });
      p.push(B(19.5, 21.5, f + 0.7, f + 1.7, 0.2, 1.4, C.wood));
    }
    d.group.add(S(p));
    for (const bx of [16.8, 31.2]) if (has) {
      this.flame(d.group, bx, f + 2.0, -2.2, 1.1, d);
      this.glow(d.group, bx, f + 2.6, -2.0, 4, C.ember, 0.2, true, d);
    }
    if (has) {
      const dm = cubDemo();
      const m = dm.create();
      const v = dm.view();
      m.root.scale.setScalar(2.4);
      const circlet = S([{ geo: G.torus(0.2, 0.035, 5, 14), pos: [0, 0.8, 0.01], rot: [Math.PI / 2, 0, 0], color: C.gold }, { geo: G.cone(0.05, 0.14, 4), pos: [0, 0.92, 0.2], color: C.gold }, { geo: G.cone(0.05, 0.14, 4), pos: [0.16, 0.9, 0.12], color: C.gold }, { geo: G.cone(0.05, 0.14, 4), pos: [-0.16, 0.9, 0.12], color: C.gold }], OUTLINE.thin);
      const cape = S([B(-0.28, 0.28, 0.0, 0.5, -0.27, -0.2, C.navy), B(-0.3, 0.3, 0.46, 0.52, -0.27, -0.19, C.gold, { outline: false })], OUTLINE.thin);
      m.root.add(circlet, cape);
      d.group.add(m.root);
      d.ticks.push((dt, t) => {
        dm.presets[Math.floor(t / 4) % 3 === 2 ? "bark" : "idle"](v, t % 4);
        v.heading = Math.PI / 2 + Math.sin(t * 0.4) * 0.15;
        m.update(v, dt, t);
        placeModel(m.root, TX, f + 0.8, -0.4, v.heading);
      });
    }
    this.anchors.throne = new THREE.Vector3(TX, f + 7.4, 0);
  }

  // ---- Record chamber: a plaque for every fight, a cup for every win, rank stars, a ledger, the chain crystal.

  private buildRecord() {
    const d = this.dyn.record;
    d.clear();
    const f = FL[0];
    const s = this.s;
    // A plaque for each of the last fights on the real log, the newest nearest the lift; a cup for every cave cleared so far.
    const lg = s.log.slice(0, 5);
    const wins = Math.min(12, s.cleared);
    const p: StaticPart[] = [];
    const emblem: StaticPart[] = [];
    for (let i = 0; i < 5; i++) {
      const x = -8.5 - i * 5.2;
      const e = lg[i];
      p.push(B(x - 1.3, x + 1.3, f + 2.9, f + 6.3, -4.6, -4.4, C.wood), B(x - 1.1, x + 1.1, f + 3.1, f + 6.1, -4.4, -4.34, e ? 0x1b2244 : 0x151a36, { outline: false }));
      if (!e) continue;
      const z = -4.28;
      if (e.result === "won") {
        emblem.push({ geo: G.cyl(0.8, 0.8, 0.1, 14), pos: [x, f + 4.8, z], rot: [Math.PI / 2, 0, 0], color: C.gold, outline: false });
        emblem.push({ geo: G.octa(0.5), pos: [x, f + 4.8, z + 0.08], scale: [1, 1, 0.25], color: C.navyDk, flat: true, outline: false });
      } else if (e.result === "lost") {
        emblem.push({ geo: G.cyl(0.8, 0.8, 0.1, 14), pos: [x, f + 4.8, z], rot: [Math.PI / 2, 0, 0], color: 0x5b6aa0, outline: false });
        emblem.push(B(x - 0.1, x + 0.1, f + 4.2, f + 5.5, z + 0.05, z + 0.12, 0x151a36, { outline: false }));
      } else {
        emblem.push(B(x - 0.5, x - 0.4, f + 4.0, f + 5.7, z, z + 0.1, C.steelLt, { outline: false }), { geo: G.cone(0.5, 0.9, 3), pos: [x + 0.2, f + 5.15, z + 0.04], rot: [0, 0, -Math.PI / 2], scale: [1, 1, 0.1], color: C.snow, outline: false });
      }
      for (let t = 0; t < e.tier; t++) emblem.push(B(x - 0.8 + t * 0.4, x - 0.55 + t * 0.4, f + 3.3, f + 3.55, z, z + 0.08, C.gold, { outline: false }));
    }
    p.push(B(-33, -7, f + 1.9, f + 2.1, -4.6, -3.7, C.wood));
    for (let w = 0; w < wins; w++) {
      const x = -9 - w * 1.6;
      p.push({ geo: G.cyl(0.35, 0.18, 0.6, 8), pos: [x, f + 2.4, -4.1], color: C.gold }, B(x - 0.25, x + 0.25, f + 2.1, f + 2.2, -4.35, -3.85, C.gold, { outline: false }));
    }
    // The ledger desk with a candle, and an archive cabinet of scroll tubes.
    p.push(B(-16, -11, f + 1.1, f + 1.3, 0.2, 2.4, C.wood), B(-15.8, -15.6, f, f + 1.1, 0.4, 0.6, C.woodDk), B(-11.4, -11.2, f, f + 1.1, 0.4, 0.6, C.woodDk), B(-15.8, -15.6, f, f + 1.1, 2.0, 2.2, C.woodDk), B(-11.4, -11.2, f, f + 1.1, 2.0, 2.2, C.woodDk));
    p.push(B(-15.0, -13.0, f + 1.3, f + 1.42, 0.7, 1.9, C.snow, { outline: false }), B(-14.1, -13.9, f + 1.42, f + 1.46, 0.7, 1.9, C.navyDk, { outline: false }));
    p.push({ geo: G.cyl(0.1, 0.1, 0.4, 6), pos: [-11.8, f + 1.5, 1.2], color: C.snow });
    p.push(B(-26, -21, f, f + 2.6, -3.6, -2.2, C.woodDk), B(-25.8, -21.2, f + 0.2, f + 2.4, -2.2, -2.1, 0x151a36, { outline: false }));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) p.push({ geo: G.cyl(0.2, 0.2, 0.9, 6), pos: [-25.2 + c * 1.2, f + 0.6 + r * 0.8, -2.0], rot: [0, 0, Math.PI / 2], color: (r + c) % 2 ? C.snow : C.mist, outline: false });
    // The chain crystal on a plinth: it stands for Jarvis, who keeps the record.
    p.push(B(-33.2, -30.4, f, f + 0.9, 0.2, 3.2, C.cutDk), B(-33.4, -30.2, f + 0.9, f + 1.05, 0.1, 3.3, C.lip, { outline: false }));
    d.group.add(S(p), S(emblem, OUTLINE.thin));
    this.flame(d.group, -11.8, f + 1.7, 1.2, 0.3, d);
    const rank = 1 + Math.floor(wins / 2);
    const stars: StaticPart[] = [];
    for (let i = 0; i < Math.max(1, rank); i++) stars.push({ geo: G.octa(0.42), pos: [-19.5 + (i - (Math.max(1, rank) - 1) / 2) * 1.25, f + 6.75, -4.3], scale: [1, 1, 0.25], color: C.gold, flat: true });
    d.group.add(unlit(stars));
    this.crystal = new THREE.Group();
    this.crystal.position.set(-31.8, f + 3.2, 1.7);
    const cr = S([{ geo: G.octa(0.9), scale: [0.8, 1.7, 0.8], color: C.iceDeep, flat: true }, { geo: G.octa(0.35), pos: [0.9, -0.3, 0.2], scale: [0.7, 1.6, 0.7], color: C.ice, flat: true }, { geo: G.octa(0.3), pos: [-0.85, -0.5, -0.2], scale: [0.7, 1.4, 0.7], color: C.ice, flat: true }], OUTLINE.thin);
    const ring = S([{ geo: G.torus(1.5, 0.07, 5, 24), rot: [Math.PI / 2, 0, 0], color: C.gold }], OUTLINE.thin);
    this.crystal.add(cr, ring);
    d.group.add(this.crystal);
    this.glow(d.group, -31.8, f + 3.2, 0.5, 3.4, C.iceDeep, 0.2, true, d);
    d.ticks.push((_dt, t) => {
      this.crystal.position.y = f + 3.2 + Math.sin(t * 1.3) * 0.18;
      cr.rotation.y = t * 0.6;
      ring.rotation.z = t * 0.5;
      ring.rotation.x = Math.sin(t * 0.7) * 0.3;
    });
  }

  // ---------------------------------------------------------------- the lift and the people

  /** Where Lofi stands for each stop (hold-local x, z, heading) and which level it is on. */
  static STATION: Record<string, { lvl: number; x: number; z: number; h: number }> = {
    hold: { lvl: 0, x: -5.8, z: 2.6, h: Math.PI / 2 },
    record: { lvl: 0, x: -8.2, z: 3.2, h: Math.PI },
    commander: { lvl: 0, x: 12.5, z: 3.3, h: 0 },
    training: { lvl: 1, x: -5.4, z: 3.6, h: Math.PI },
    locked: { lvl: 1, x: 9, z: 3.9, h: 0 },
    factory: { lvl: 2, x: -9, z: 3.4, h: Math.PI },
    vault: { lvl: 2, x: 9, z: 2.2, h: 0 },
  };

  /** Which stop Lofi should go to (set by the director). */
  goStop(_id: string) {
    // Lofi's station follows the stop given to tick(); nothing to remember here.
  }
  /** Put Lofi and the Cub on the car at its top (they came down the shaft), or at the level the camera lands on. */
  boardCar(riding: boolean) {
    this.lofiGo.riding = riding;
    this.keepRide = false;
    this.wantCar = false;
    this.lofiGo.lvl = 0;
    this.lofi.x = -0.8; this.lofi.z = 1.2; this.lofi.heading = Math.PI / 2;
    this.cub.x = 0.9; this.cub.z = 1.5; this.cub.heading = Math.PI / 2;
  }
  teleportTo(id: string) {
    const st = Hold.STATION[id] ?? Hold.STATION.hold;
    this.keepRide = false;
    this.wantCar = false;
    this.lofiGo = { lvl: st.lvl, riding: false };
    this.lofi.x = st.x; this.lofi.z = st.z; this.lofi.heading = st.h;
    this.cub.x = st.x - 1.5; this.cub.z = st.z + 0.7;
    this.carFloor = FL[st.lvl];
  }
  carFloorTo(y: number) { this.carFloor = y; }
  /** Lofi steps off the car where it is (the car stays up; it goes back down by itself). */
  dismount() {
    this.keepRide = false;
    this.wantCar = false;
    this.lofiGo = { lvl: 0, riding: false };
    this.lofi.x = -0.8; this.lofi.z = 1.2; this.lofi.heading = Math.PI / 2;
    this.cub.x = 0.9; this.cub.z = 1.5; this.cub.heading = Math.PI / 2;
  }
  /** True when Lofi is at the lift (so the camera may go up the shaft). */
  get lofiAtLift() {
    return !this.lofiGo.riding && this.lofiGo.lvl === 0 && Math.hypot(this.lofi.x + 0.8, this.lofi.z - 1.2) < 0.4;
  }

  /** The lift: always runs (the surface reads the car's height), but the people only move while the hold is on screen. */
  tickLift(dt: number) {
    const g = this.game;
    const top = this.gy + CAR_TOP;
    const grad = g.grads[0];
    let busy = false;
    if (this.override !== null) {
      this.carFloor = this.override;
      busy = true;
    } else if (grad && (grad.st === "walk" || grad.st === "rise" || grad.st === "exit")) {
      busy = true;
      if (grad.st === "walk") this.carFloor += (FL[1] - this.carFloor) * Math.min(1, dt * 5);
      else if (grad.st === "rise") this.carFloor = lerp(FL[1], top, ease(clamp(grad.t / GRAD_TIME.rise, 0, 1)));
      else this.carFloor = top;
    } else {
      // Wait where Lofi wants it.
      const want = this.lofiGo.riding ? FL[this.lofiTo.lvl] : FL[this.lofiGo.lvl];
      const d = want - this.carFloor;
      const step = Math.sign(d) * Math.min(Math.abs(d), 10 * dt);
      this.carFloor += step;
    }
    this.liftIdle = !busy;
    g.liftFree = !busy && !this.lofiGo.riding;
    this.car.position.y = this.carFloor - 0.3;
    this.gang.visible = FL.some((f) => Math.abs(this.carFloor - f) < 0.07) && this.override === null;
    const cableTop = -1.0;
    this.cable.position.y = this.carFloor + 2.7;
    this.cable.scale.y = Math.max(0.01, cableTop - (this.carFloor + 2.7));
    this.lift.visible = this.group.visible || this.carFloor > this.gy - 1.5;
  }

  /** Hold-local to world, for troops that stand on the car in the yard. */
  get carWorldY() { return this.carFloor; }

  /** Per-frame: rooms, lights and people. Called only while the hold is on screen. */
  tick(dt: number, clock: number, stop: string, hover: string | null, atOverview: boolean) {
    const g = this.game;
    // Lofi and the Cub.
    this.walkers(dt, clock, stop);
    // Rooms.
    for (const d of Object.values(this.dyn)) {
      for (const fn of d.ticks) fn(dt, clock);
      for (const f of d.flames) this.flicker(f, clock);
      for (const gl of d.glows) this.flickerGlow(gl, clock);
    }
    for (const f of this.flames) this.flicker(f, clock);
    for (const gl of this.glows) this.flickerGlow(gl, clock);
    this.gradTick(clock);
    this.readyTrucks.commit();
    if (this.shaftSnow) {
      const a = this.shaftSnow.pts.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        let y = a.getY(i) - this.shaftSnow.v[i] * dt;
        if (y < -34) y += 54;
        a.setY(i, y);
        a.setX(i, a.getX(i) + Math.sin(clock + i) * dt * 0.1);
      }
      a.needsUpdate = true;
    }
    // Hover frames.
    for (const f of this.frames) {
      const want = atOverview && hover === f.userData.stop ? 0.9 : 0;
      const m = f.material as THREE.MeshBasicMaterial;
      m.opacity += (want - m.opacity) * Math.min(1, dt * 10);
      f.visible = m.opacity > 0.01;
    }
    void g;
  }
  private flicker(f: { g: THREE.Group; ph: number }, clock: number) {
    f.g.scale.y = 1 + Math.sin(clock * 11 + f.ph) * 0.2 + Math.sin(clock * 17 + f.ph * 3) * 0.1;
    f.g.scale.x = f.g.scale.z = 1 + Math.sin(clock * 9 + f.ph) * 0.08;
  }
  private flickerGlow(g: { m: THREE.Mesh; base: number; ph: number }, clock: number) {
    (g.m.material as THREE.MeshBasicMaterial).opacity = g.base * (0.88 + 0.12 * Math.sin(clock * 8 + g.ph) + 0.05 * Math.sin(clock * 13 + g.ph * 2));
  }

  private walkers(dt: number, clock: number, stop: string) {
    const st = Hold.STATION[stop] ?? Hold.STATION.hold;
    this.lofiTo = { lvl: st.lvl, x: st.x, z: st.z, h: st.h };
    const L = this.lofi;
    const C2 = this.cub;
    const liftX = -0.8;
    let walking = false;
    if (this.override !== null) {
      // The camera is carrying the car: they ride it.
      this.lofiGo.riding = true;
      L.x = liftX; L.z = 1.2; L.heading = Math.PI / 2;
      C2.x = 0.9; C2.z = 1.5; C2.heading = Math.PI / 2;
    } else if ((this.lofiGo.lvl !== st.lvl || this.wantCar) && !this.lofiGo.riding) {
      // Wait at the edge of the well until the car is at this level, then walk onto it.
      const carHere = Math.abs(this.carFloor - FL[this.lofiGo.lvl]) < 0.12 && this.game.liftFree;
      const tx = carHere ? liftX : -5.8;
      const tz = carHere ? 1.2 : 2.6;
      const d = stepWalk(L, tx, tz, dt * 1.6, 5.2);
      walking = d > 0.12;
      L.moving = walking;
      if (!walking && carHere) {
        this.lofiGo.riding = true;
        this.keepRide = this.wantCar;
        this.wantCar = false;
        L.heading = Math.PI / 2;
      } else if (!walking) L.heading += angDiff(L.heading, Math.PI / 2) * Math.min(1, dt * 6);
    } else if (this.lofiGo.riding) {
      // Waiting for the car to arrive (it moves in tickLift).
      L.x = liftX; L.z = 1.2;
      if (!this.keepRide && Math.abs(this.carFloor - FL[st.lvl]) < 0.06) { this.lofiGo.lvl = st.lvl; this.lofiGo.riding = false; }
    } else {
      walking = stepWalk(L, st.x, st.z, dt, 5.2) > 0.1;
      L.moving = walking;
      if (!walking) L.heading += angDiff(L.heading, st.h) * Math.min(1, dt * 6);
    }
    const ground = this.lofiGo.riding ? this.carFloor : FL[this.lofiGo.lvl];
    // The Cub stays close.
    const side = this.lofiGo.riding ? 1.6 : Math.cos(L.heading) >= 0.1 ? -1.5 : Math.cos(L.heading) <= -0.1 ? 1.5 : 1.6;
    const cx = this.lofiGo.riding ? liftX + 1.6 : L.x + side;
    const cz = this.lofiGo.riding ? 1.6 : L.z + 0.7;
    if (this.override === null) {
      const dx = cx - C2.x;
      const dz = cz - C2.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.15) {
        const m = Math.min(dist, (dist > 2.5 ? 7.5 : 4.6) * dt);
        C2.x += (dx / dist) * m;
        C2.z += (dz / dist) * m;
        if (Math.abs(dx) > 0.08) C2.heading = dx > 0 ? 0 : Math.PI;
        C2.moving = true;
      } else {
        C2.moving = false;
        C2.heading += angDiff(C2.heading, L.heading) * Math.min(1, dt * 4);
      }
    } else { C2.moving = false; L.moving = false; }
    drive(L, dt, clock, !L.moving && stop === "training" && clock % 6 > 4.2 ? "combo" : "idle", ground);
    drive(C2, dt, clock, C2.moving ? "run" : clock % 5 > 3.8 ? "bark" : "idle", ground);
    // The two models live in the lift's frame (hold-local x, z are the same as the lift's).
    void walking;
  }

  /** The troops of a finished batch in the hold: they walk to the car, ride up, and walk out along the top. */
  private gradTick(clock: number) {
    const m = this.mat4;
    let k = 0;
    const top = this.gy + CAR_TOP;
    for (const g of this.game.grads) {
      for (let j = 0; j < g.n; j++) {
        const cs = { x: -1.5 + (j % 5) * 0.75, z: -0.7 + Math.floor(j / 5) * 1.3 };
        const sp = this.traineeSpot(j);
        let x: number, y: number, z: number, h: number;
        const bob = Math.abs(Math.sin(clock * 7 + j)) * 0.06;
        if (g.st === "wait") { x = sp.x; y = FL[1]; z = sp.z; h = Math.PI; }
        else if (g.st === "walk") {
          const u = ease(clamp((g.t - j * 0.12) / (GRAD_TIME.walk - 1.2), 0, 1));
          x = lerp(sp.x, cs.x, u); z = lerp(sp.z, cs.z, u); y = FL[1] + (u < 1 ? bob : 0);
          h = Math.atan2(cs.z - sp.z, cs.x - sp.x);
          if (u >= 1) h = Math.PI / 2;
        } else if (g.st === "rise") { x = cs.x; z = cs.z; y = this.carFloor; h = Math.PI / 2; }
        else {
          // Out along the top of the cap, toward the parade ground (to the left).
          const te = (g.st === "exit" ? g.t : GRAD_TIME.exit + g.t) - 0.3 * j;
          const u = Math.max(0, te);
          x = cs.x - u * 3.0;
          z = lerp(cs.z, 3.4, clamp(u / 1.2, 0, 1));
          y = lerp(top, this.gy + 0.1, clamp(u / 1.0, 0, 1)) + (u > 0 ? bob : 0);
          h = u > 0 ? Math.PI : Math.PI / 2;
          if (x < -46) continue;
        }
        this.gradMen.setAt(k++, this.pose(m, x, y, z, h, 1.15));
      }
    }
    this.gradMen.count = k;
    this.gradMen.commit();
    void this.traineeLevel;
  }

  /** Where the labels of the stops hang, in hold-local space. */
  anchor(id: string) {
    return this.anchors[id];
  }
}

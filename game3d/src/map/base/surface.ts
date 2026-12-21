// The surface base, in the village at the start of the map: the guard hall and the parade ground where the trained troops stand, the
// tavern, the scout tower with its map table, the base gate, the depot for the convoy, a fire in the yard and the hatch down to the hold.
// Buildings are merged meshes that are thrown away and made again when the numbers they show change (never recoloured); people are the
// game's models or instanced soldiers.

import * as THREE from "three";
import { G, InstancedProp, OUTLINE, type StaticPart } from "../../render/toon";
import { PIECES } from "../SceneryParts";
import { soldierParts } from "../../render/BowmenRender";
import * as P from "./parts";
import * as BP from "./bparts";
import { Fx, type Ground, type Source, type Spot } from "./fx";
import { CAR_TOP } from "./hatch";
import { FIRE, GATE_Z, HALL, HATCH, PARADE, TABLE, TAVERN, TOWER, bay, gradRoute, paradeSlot, routeLength, WALK } from "./layout";
import { GRAD_TIME, MAX_BAYS, MAX_SOLDIERS, type BaseModel, type Grad, type Snap } from "./model";
import { ECON } from "../../sim/Economy";
import { angDiff, drive, makeCub, makeLofi, stepWalk, type Walker } from "./actors";

const UP = new THREE.Vector3(0, 1, 0);
const ZAXIS = new THREE.Vector3(0, 0, 1);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** One merged building that can be thrown away and made again. */
class Part {
  readonly group = new THREE.Group();
  private key = "";
  constructor(x: number, z: number, yaw: number, world: Ground, lift = 0, parent: THREE.Object3D) {
    this.group.position.set(x, world.gy(x, z) + lift, z);
    this.group.rotation.y = yaw;
    parent.add(this.group);
  }
  set(key: string, make: () => StaticPart[], outline: number = OUTLINE.prop) {
    if (key === this.key) return;
    this.key = key;
    P.disposeGroup(this.group);
    this.group.add(P.mergedGroup(make(), outline));
  }
}

/** Tavern-local to world, for places and headings. */
const tavWorld = (lx: number, lz: number) => {
  const c = Math.cos(TAVERN.yaw);
  const s = Math.sin(TAVERN.yaw);
  return { x: TAVERN.x + lx * c + lz * s, z: TAVERN.z - lx * s + lz * c };
};
const tavHeading = (h: number) => h - TAVERN.yaw;

/** The polyline the scouts walk: from the map table, through the gap in the depot, down the road and out of the gate. */
const SQUAD_PATH: [number, number][] = [[18, -13.5], [14.5, -10], [-3.4, -10], [-3.4, 19], [-3.4, 30], [-3.2, 60], [-3.2, 96]];
const pathLen = SQUAD_PATH.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - SQUAD_PATH[i - 1][0], p[1] - SQUAD_PATH[i - 1][1]) : 0), 0);
function squadAt(s: number): { x: number; z: number; hx: number; hz: number } {
  s = clamp(s, 0, pathLen);
  let acc = 0;
  for (let i = 1; i < SQUAD_PATH.length; i++) {
    const [x0, z0] = SQUAD_PATH[i - 1];
    const [x1, z1] = SQUAD_PATH[i];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (s <= acc + l || i === SQUAD_PATH.length - 1) {
      const u = clamp((s - acc) / l, 0, 1);
      return { x: lerp(x0, x1, u), z: lerp(z0, z1, u), hx: (x1 - x0) / l, hz: (z1 - z0) / l };
    }
    acc += l;
  }
  return { x: 0, z: 0, hx: 0, hz: 1 };
}

export class Surface {
  readonly group = new THREE.Group();
  readonly fx: Fx;
  lofi: Walker;
  cub: Walker;
  /** Clickable regions, and where each stop's label hangs. */
  readonly hits: THREE.Mesh[] = [];
  readonly anchors: Record<string, THREE.Vector3> = {};
  private hall: Part;
  private parade: Part;
  private tavern: Part;
  private pavilion: Part;
  private tower: THREE.Group;
  private towerExtra: Part;
  private gate: Part;
  private bays: Part;
  private lamps: InstancedProp;
  private seats: InstancedProp;
  private crowd: InstancedProp;
  private merry: InstancedProp;
  private mugs: InstancedProp;
  private barrels: InstancedProp;
  private gradMen: InstancedProp;
  private squadMen: InstancedProp;
  private s!: Snap;
  private shownTroops = 0;
  /** How many soldiers stand in the ranks now (for the checks). */
  get shown() {
    return this.shownTroops;
  }
  private mm = new THREE.Matrix4();
  private qq = new THREE.Quaternion();
  private pp = new THREE.Vector3();
  private ss = new THREE.Vector3();
  /** A fixed walk (to the lift, or off it) that comes before anything else Lofi does. */
  private route: { x: number; z: number }[] = [];
  private routeDone: (() => void) | null = null;
  /** True while Lofi and the Cub are not here (they are in the lift or the hold). */
  away = false;
  walkRoute(pts: { x: number; z: number }[], done: (() => void) | null = null) {
    this.route = pts.slice();
    this.routeDone = done;
  }
  /** Height of the walkway above the snow at a spot: the ramp up to the lift car, and the car's own floor. */
  liftAt(x: number, z: number) {
    const dx = x - HATCH.x;
    const dz = z - HATCH.z;
    if (Math.abs(dx) > 2.3) return 0;
    if (dz < -2.6) return CAR_TOP * clamp((dz + 5.4) / 2.8, 0, 1);
    if (dz < 2.4) return CAR_TOP;
    return 0;
  }
  /** Where Lofi is asked to go (a stop is open), if anywhere. */
  visit: { x: number; z: number; face: number } | null = null;
  private plan: { x: number; z: number; face: number; t: number }[] = [];
  private planAt = 0;
  private planWait = 0;
  lanterns = 0;

  constructor(private world: Ground, private game: BaseModel) {
    const g = this.group;
    const gy = world.gy;
    this.fx = new Fx(world);
    g.add(this.fx.group);

    this.hall = new Part(HALL.x, HALL.z, HALL.yaw, world, 0.3, g);
    this.parade = new Part(PARADE.x, PARADE.z, 0, world, 0, g);
    this.tavern = new Part(TAVERN.x, TAVERN.z, TAVERN.yaw, world, 0.1, g);
    this.pavilion = new Part(TABLE.x, TABLE.z, TABLE.yaw, world, 0.1, g);
    this.gate = new Part(0, GATE_Z, 0, world, 0, g);
    this.bays = new Part(0, 0, 0, world, 0.0, g);
    // The scout tower: the real bell tower, what the gold rebuilds on top of it, and a signal flag that is always there.
    this.tower = P.mergedGroup(PIECES.bellTower.parts(), OUTLINE.prop);
    this.tower.position.set(TOWER.x, gy(TOWER.x, TOWER.z) - 0.06, TOWER.z);
    this.tower.rotation.y = TOWER.yaw;
    g.add(this.tower);
    this.towerExtra = new Part(TOWER.x, TOWER.z, TOWER.yaw, world, -0.06, g);

    this.lamps = new InstancedProp(P.lampPost(), 16, { outline: OUTLINE.thin });
    this.seats = new InstancedProp(P.logSeat(), 8, { outline: OUTLINE.thin });
    this.crowd = new InstancedProp(P.rankSoldier(), MAX_SOLDIERS + 8, { outline: OUTLINE.character });
    this.merry = new InstancedProp(soldierParts(), 16, { outline: OUTLINE.character });
    this.mugs = new InstancedProp(BP.mug(), 16, { outline: false });
    this.barrels = new InstancedProp(BP.tavernBarrel(), 8, { outline: OUTLINE.thin });
    this.gradMen = new InstancedProp(soldierParts(), 24, { outline: OUTLINE.character });
    this.squadMen = new InstancedProp(soldierParts(), 14, { outline: OUTLINE.character });
    g.add(this.lamps.group, this.seats.group, this.crowd.group, this.merry.group, this.mugs.group, this.barrels.group, this.gradMen.group, this.squadMen.group);

    // Log seats round the fire.
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const x = FIRE.x + Math.cos(a) * 2.6;
      const z = FIRE.z + Math.sin(a) * 2.6;
      q.setFromAxisAngle(UP, -a + Math.PI / 2);
      this.seats.setAt(i, m.compose(new THREE.Vector3(x, gy(x, z) + 0.2, z), q, new THREE.Vector3(1, 1, 1)));
    }
    this.seats.count = 5;
    this.seats.commit();

    this.lofi = makeLofi(1.3);
    this.cub = makeCub(1.3);
    this.lofi.x = FIRE.x + 1.4; this.lofi.z = FIRE.z + 1.6; this.lofi.heading = -2.4;
    this.cub.x = FIRE.x + 2.6; this.cub.z = FIRE.z + 2.4; this.cub.heading = -2.4;
    g.add(this.lofi.model.root, this.cub.model.root);

    // Where the stops' labels hang, and the boxes that take their clicks.
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, gy(x, z) + y, z);
    this.anchors.tavern = at(TAVERN.x, 7.6, TAVERN.z);
    this.anchors.tower = at(TOWER.x - 1, 13.2, TOWER.z);
    this.anchors.parade = at(PARADE.x, 6.6, PARADE.z - PARADE.d / 2 - 1);
    this.anchors.hatch = at(HATCH.x, 4.8, HATCH.z);
    this.anchors.table = at(TABLE.x, 4.9, TABLE.z + 0.5);
    { const w = tavWorld(4.4, BP.TAV.D / 2 + 1.7); this.anchors.stock = at(w.x, 3.6, w.z); }
    this.anchors.gate = at(0, 9.6, GATE_Z);
    const box = (stop: string, x: number, z: number, w: number, d: number, h: number, yaw = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
      mesh.position.set(x, gy(x, z) + h / 2, z);
      mesh.rotation.y = yaw;
      mesh.userData.stop = stop;
      g.add(mesh);
      this.hits.push(mesh);
    };
    box("tavern", TAVERN.x, TAVERN.z, 11, 9, 7, TAVERN.yaw);
    box("tower", TOWER.x, TOWER.z, 5, 5, 14, TOWER.yaw);
    box("tower", TABLE.x, TABLE.z, 7, 6, 4.5, TABLE.yaw);
    box("parade", PARADE.x, PARADE.z, PARADE.w + 1, PARADE.d + 1, 3);
    box("hatch", HATCH.x, HATCH.z, 8, 8, 2.5);
  }

  // ---------------------------------------------------------------- state

  apply(s: Snap) {
    this.s = s;
    const gy = this.world.gy;
    const gold = s.gold;
    this.hall.set(`h${s.level}`, () => P.hallParts(s.level));
    this.parade.set("pm", () => BP.PARADE_MARK(PARADE.w, PARADE.d), OUTLINE.thin);
    const tl = BP.tavernLevel(s.soldiers);
    this.tavern.set(`tv${tl}`, () => BP.tavernParts(tl));
    this.pavilion.set("mp", () => BP.mapPavilion());
    this.towerExtra.set(`te${gold >= 250}${gold >= 500}${gold >= 1000}${gold >= 2000}`, () => [
      ...P.vaultRebuild(gold),
      // The signal flag on the belfry's corner pier, always there.
      { geo: G.box(0.1, 2.4, 0.1), color: P.C.woodDk, pos: [1.45, 11.3, 1.45], outline: false },
      { geo: G.box(0.05, 0.7, 1.0), color: P.C.parka, pos: [1.45, 12.0, 1.97] },
      { geo: G.box(0.06, 0.14, 1.0), color: P.C.gold, pos: [1.45, 12.3, 1.97], outline: false },
    ]);
    this.gate.set(`g${gold >= 300}${gold >= 1000}`, () => BP.gateArch(gold));
    const n = Math.min(MAX_BAYS, this.game.trucks);
    this.bays.set(`b${n}`, () => BP.bayLines(n, bay), OUTLINE.thin);
    this.bays.group.position.y = gy(0, 0) + 0.02;

    // Lamp posts on the west side of the road: one more for every 250 gold.
    const lampAt: [number, number][] = [[-4.6, 9], [-4.6, -6], [-4.6, -14], [-4.6, -22], [-4.6, -30], [-4.6, -38], [-4.6, 17], [-4.6, -45]];
    const lamps = Math.min(lampAt.length, Math.floor(gold / 250));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
    for (let i = 0; i < lamps; i++) this.lamps.setAt(i, m.compose(new THREE.Vector3(lampAt[i][0], gy(lampAt[i][0], lampAt[i][1]), lampAt[i][1]), q, new THREE.Vector3(1, 1, 1)));
    this.lamps.count = lamps;
    this.lamps.commit();
    this.lanterns = lamps;
    this.layBarrels();
    this.fxRefresh();
    this.layTroops();
  }

  private fxRefresh() {
    const gy = this.world.gy;
    const rot = (px: number, pz: number, yaw: number, lx: number, lz: number) => [px + lx * Math.cos(yaw) + lz * Math.sin(yaw), pz - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
    const src: Source[] = [{ x: FIRE.x, y: gy(FIRE.x, FIRE.z) + 1.7, z: FIRE.z, rate: 1.4 }];
    const spots: Spot[] = [{ x: FIRE.x, y: gy(FIRE.x, FIRE.z), z: FIRE.z, r: 4.2 }];
    const tl = BP.tavernLevel(this.s.soldiers);
    const hy = gy(TAVERN.x, TAVERN.z) + 0.1;
    const c1 = tavWorld(BP.TAV_SPOT.fireplace.x, -BP.TAV.D / 2 + 0.95);
    src.push({ x: c1.x, y: hy + BP.TAV.F + 6.8, z: c1.z, rate: 1.2 });
    if (tl >= 3) {
      const c2 = tavWorld(3.6, -BP.TAV.D / 2 + 1.3);
      src.push({ x: c2.x, y: hy + BP.TAV.F + 6.5, z: c2.z, rate: 0.9 });
    }
    for (const lx of [-4.2, 4.2]) {
      const [x, z] = rot(HALL.x, HALL.z, HALL.yaw, lx, -2.2);
      src.push({ x, y: gy(x, z) + 6.3, z, rate: 1 });
    }
    // Warm pools: in front of the tavern, the hall's door, the tower's table, the gate.
    const door = tavWorld(0, BP.TAV.D / 2 + 1.8);
    spots.push({ x: door.x, y: gy(door.x, door.z), z: door.z, r: 3.6 });
    const side = tavWorld(-BP.TAV.L / 2 - 1.8, -0.8);
    spots.push({ x: side.x, y: gy(side.x, side.z), z: side.z, r: 2.1 });
    for (const lx of [-1.5, 1.5]) {
      const [x, z] = rot(HALL.x, HALL.z, HALL.yaw, lx, 3.8);
      spots.push({ x, y: gy(x, z), z, r: 1.6 });
    }
    spots.push({ x: TABLE.x, y: gy(TABLE.x, TABLE.z), z: TABLE.z + 1.6, r: 3 });
    for (const sx of [-1, 1]) spots.push({ x: sx * 4.5, y: gy(0, GATE_Z), z: GATE_Z + 1.8, r: 1.9 });
    const lampAt: [number, number][] = [[-4.6, 9], [-4.6, -6], [-4.6, -14], [-4.6, -22], [-4.6, -30], [-4.6, -38], [-4.6, 17], [-4.6, -45]];
    for (let i = 0; i < this.lanterns; i++) spots.push({ x: lampAt[i][0] + 0.7, y: gy(lampAt[i][0], lampAt[i][1]), z: lampAt[i][1], r: 1.7 });
    this.fx.refresh(src, spots);
    const hp = tavWorld(BP.TAV_SPOT.fireplace.x, BP.TAV_SPOT.fireplace.z);
    this.fx.setHearth(hp.x, hy + BP.TAV.F + 0.12, hp.z, -TAVERN.yaw);
  }

  /** The tavern's barrels, stacked in the yard in front of it: one for every seventh of the real supplies. The top ones go first. */
  private layBarrels() {
    const n = Math.ceil(clamp(this.s?.stock ?? 0, 0, 100) / (100 / 7));
    const slots: [number, number, number][] = [];
    for (let c = 0; c < 4; c++) slots.push([2.2 + c * 1.25, BP.TAV.D / 2 + 1.7, 0]);
    for (let c = 0; c < 3; c++) slots.push([2.82 + c * 1.25, BP.TAV.D / 2 + 1.7, 1]);
    let k = 0;
    for (let i = 0; i < Math.min(n, slots.length); i++) {
      const [lx, lz, row] = slots[i];
      const w = tavWorld(lx, lz);
      this.qq.setFromAxisAngle(UP, TAVERN.yaw + i * 0.7);
      this.barrels.setAt(k++, this.mm.compose(this.pp.set(w.x, this.world.gy(w.x, w.z) + 0.55 + row * 1.12, w.z), this.qq, this.ss.set(1.4, 1.4, 1.4)));
    }
    this.barrels.count = k;
    this.barrels.commit();
  }

  /** The ranks on the parade ground. */
  private layTroops() {
    const gy = this.world.gy;
    this.shownTroops = this.game.ranks;
    this.qq.setFromAxisAngle(UP, -Math.PI / 2 + Math.PI); // facing the viewer (+z)
    const m = this.mm;
    for (let i = 0; i < this.shownTroops; i++) {
      const p = paradeSlot(i);
      this.qq.setFromAxisAngle(UP, -Math.PI / 2);
      this.crowd.setAt(i, m.compose(this.pp.set(p.x, gy(p.x, p.z) + 0.05, p.z), this.qq, this.ss.set(1.2, 1.2, 1.2)));
    }
    this.crowd.count = this.shownTroops;
    this.crowd.commit();
  }

  // ---------------------------------------------------------------- the stops

  /** Where Lofi goes to greet a stop. */
  visitStop(stop: string | null) {
    const spots: Record<string, { x: number; z: number; face: number }> = {
      tavern: { x: tavWorld(-1.2, BP.TAV.D / 2 + 3.2).x, z: tavWorld(-1.2, BP.TAV.D / 2 + 3.2).z, face: -Math.PI / 2 },
      tower: { x: TABLE.x + 2.8, z: TABLE.z + 3.6, face: -Math.PI / 2 + 0.3 },
      parade: { x: PARADE.x + PARADE.w / 2 + 1.8, z: PARADE.z + 2, face: Math.PI },
      hatch: { x: HATCH.x + 4.8, z: HATCH.z + 3, face: Math.PI },
    };
    this.visit = stop ? spots[stop] ?? null : null;
  }

  /** Lofi and the Cub step out of the hatch (they came up in the lift). */
  placeAtHatch() {
    const gy = this.world.gy;
    this.lofi.x = HATCH.x - 0.8; this.lofi.z = HATCH.z + 1.2; this.lofi.heading = -Math.PI / 2;
    this.cub.x = HATCH.x + 0.9; this.cub.z = HATCH.z + 1.5; this.cub.heading = -Math.PI / 2;
    this.walkRoute([{ x: HATCH.x - 0.4, z: HATCH.z - 3 }, { x: HATCH.x, z: HATCH.z - 6.2 }, { x: HATCH.x + 2.2, z: HATCH.z - 7.4 }]);
    void gy;
  }

  private planLofi() {
    const tw = tavWorld(-1.2, BP.TAV.D / 2 + 3.2);
    this.plan = [
      { x: FIRE.x + 1.3, z: FIRE.z + 1.4, face: -2.4, t: 3 },
      { x: PARADE.x + PARADE.w / 2 + 2, z: PARADE.z + 4, face: Math.PI, t: 3 },
      { x: tw.x, z: tw.z, face: -Math.PI / 2, t: 3 },
      { x: TABLE.x + 2.8, z: TABLE.z + 3.6, face: -Math.PI / 2, t: 3 },
      { x: HATCH.x + 4.8, z: HATCH.z + 3.4, face: Math.PI, t: 2.5 },
    ];
  }

  // ---------------------------------------------------------------- per frame

  private pose(out: THREE.Matrix4, x: number, y: number, z: number, heading: number, pitch = 0, scale = 1) {
    this.qq.setFromAxisAngle(UP, -heading);
    if (pitch) this.qq.multiply(new THREE.Quaternion().setFromAxisAngle(ZAXIS, pitch));
    return out.compose(this.pp.set(x, y, z), this.qq, this.ss.set(scale, scale, scale));
  }

  /** Cars's world height right now (set by the hold), for troops standing on it. */
  carY = -30;

  update(dt: number, clock: number) {
    const gy = this.world.gy;
    const s = this.s;
    if (!s) return;
    if (!this.plan.length) this.planLofi();
    if (this.shownTroops !== this.game.ranks) this.layTroops();

    // Lofi: a fixed walk first (onto or off the lift), then his round, or the stop that is open.
    const L = this.lofi;
    this.lofi.model.root.visible = this.cub.model.root.visible = !this.away;
    if (this.route.length) {
      const r = this.route[0];
      const dr = stepWalk(L, r.x, r.z, dt, 3.6);
      if (dr <= 0.3) {
        this.route.shift();
        if (!this.route.length && this.routeDone) { const f = this.routeDone; this.routeDone = null; f(); }
      }
    } else {
      const target = this.visit ?? this.plan[this.planAt];
      const d = stepWalk(L, target.x, target.z, dt, 3.2);
      if (d <= 0.15) {
        L.heading += angDiff(L.heading, target.face) * Math.min(1, dt * 6);
        if (!this.visit) {
          this.planWait += dt;
          if (this.planWait > ((target as unknown as { t?: number }).t ?? 3)) {
            this.planAt = (this.planAt + 1) % this.plan.length;
            this.planWait = 0;
          }
        }
      } else this.planWait = 0;
    }
    drive(L, dt, clock, "idle", gy(L.x, L.z) + this.liftAt(L.x, L.z));
    const C2 = this.cub;
    const fx = L.x - Math.cos(L.heading) * 1.9 + Math.sin(L.heading) * 0.7;
    const fz = L.z - Math.sin(L.heading) * 1.9 - Math.cos(L.heading) * 0.7;
    stepWalk(C2, fx, fz, dt, 3.8);
    if (!C2.moving) C2.heading += angDiff(C2.heading, L.heading) * Math.min(1, dt * 4);
    drive(C2, dt, clock, Math.floor(clock / 4 + 3) % 5 === 0 ? "bark" : "idle", gy(C2.x, C2.z) + this.liftAt(C2.x, C2.z));

    this.updateRanks(clock);
    this.updateTavern(clock);
    this.updateGrads();
    this.updateSquad(clock);
    this.fx.update(clock);
  }

  private updateRanks(clock: number) {
    // A faint sway so the ranks breathe.
    const gy = this.world.gy;
    const m = this.mm;
    const n = this.shownTroops;
    for (let i = 0; i < n; i++) {
      const p = paradeSlot(i);
      this.qq.setFromAxisAngle(UP, -Math.PI / 2);
      const bob = Math.sin(clock * 1.5 + i * 1.7) * 0.012;
      this.crowd.setAt(i, m.compose(this.pp.set(p.x, gy(p.x, p.z) + 0.05 + bob, p.z), this.qq, this.ss.set(1.2, 1.2, 1.2)));
    }
    this.crowd.commit();
  }

  /** The tavern's people: soldiers dancing in pairs, two at each table with mugs that go up and down, a barkeep. */
  private updateTavern(clock: number) {
    const s = this.s;
    const gy = this.world.gy(TAVERN.x, TAVERN.z) + 0.1 + BP.TAV.F;
    const m = this.mm;
    let k = 0;
    let mk = 0;
    const put = (lx: number, lz: number, y: number, h: number, sc = 1.15, pitch = 0) => {
      const w = tavWorld(lx, lz);
      this.merry.setAt(k++, this.pose(m, w.x, gy + y, w.z, tavHeading(h), pitch, sc));
    };
    const mugAt = (lx: number, lz: number, y: number) => {
      const w = tavWorld(lx, lz);
      this.qq.identity();
      this.mugs.setAt(mk++, m.compose(this.pp.set(w.x, gy + y, w.z), this.qq, this.ss.set(1.4, 1.4, 1.4)));
    };
    const pairs = clamp(Math.round(s.soldiers / 70) + 1, 1, 3);
    const D = BP.TAV_SPOT.dance;
    const centres = [[D.x - 0.9, D.z - 0.2], [D.x + 0.9, D.z + 0.4], [D.x, D.z - 0.8]];
    for (let p = 0; p < pairs; p++) {
      const [cx, cz] = centres[p];
      const a = clock * (1.6 + p * 0.25) + p * 2.1;
      for (const side of [0, 1]) {
        const aa = a + side * Math.PI;
        const hop = Math.abs(Math.sin(clock * 5.2 + p * 1.3 + side * 1.7)) * 0.13;
        const x = cx + Math.cos(aa) * 0.5;
        const z = cz + Math.sin(aa) * 0.5;
        put(x, z, hop, aa + Math.PI, 1.15, Math.sin(clock * 5.2 + side) * 0.08);
        // A mug raised high on every other dancer.
        if (side === 0) mugAt(x + Math.cos(aa + Math.PI) * 0.3, z + Math.sin(aa + Math.PI) * 0.3, 1.5 + hop + Math.sin(clock * 5.2 + p) * 0.06);
      }
    }
    // Drinkers on the stools, facing the table; the mug goes up to the mouth every few seconds.
    const sitters = clamp(Math.round(s.soldiers / 50), 1, 4);
    let si = 0;
    for (let t = 0; t < BP.TAV_SPOT.tables.length; t++) {
      const tb = BP.TAV_SPOT.tables[t];
      for (let j = 0; j < 2 && si < sitters; j++, si++) {
        const a = t * 2.4 + j * 2.7 + 0.5;
        const x = tb.x + Math.cos(a) * 1.25;
        const z = tb.z + Math.sin(a) * 1.25;
        const face = Math.atan2(tb.z - z, tb.x - x);
        put(x, z, -0.22 + Math.sin(clock * 1.3 + si) * 0.01, face, 1.15);
        const cyc = (clock * 0.34 + si * 0.37) % 1;
        const up = cyc < 0.28 ? Math.sin((cyc / 0.28) * Math.PI) : 0;
        mugAt(lerp(tb.x + Math.cos(a) * 0.45, x + Math.cos(face) * 0.25, up), lerp(tb.z + Math.sin(a) * 0.45, z + Math.sin(face) * 0.25, up), 1.08 + up * 0.6);
      }
    }
    // The barkeep, behind the bar, pouring.
    const bt = BP.TAV_SPOT.bartender;
    put(bt.x, bt.z + Math.sin(clock * 0.5) * 0.4, Math.abs(Math.sin(clock * 3)) * 0.02, 0, 1.2);
    mugAt(bt.x + 0.5, bt.z + Math.sin(clock * 0.5) * 0.4, 1.2 + Math.max(0, Math.sin(clock * 1.7)) * 0.25);
    this.merry.count = k;
    this.mugs.count = mk;
    this.merry.commit();
    this.mugs.commit();
    this.lastMerry = k;
  }
  lastMerry = 0;

  /** The troops walking up from the training ground, on the surface side: standing on the rising car, down the ramp, to their slots. */
  private updateGrads() {
    const gy = this.world.gy;
    const m = this.mm;
    let k = 0;
    for (const g of this.game.grads) {
      for (let j = 0; j < g.n; j++) {
        const car = this.carSlot(j);
        let x: number, y: number, z: number, h = Math.PI / 2;
        if (g.st === "wait" || g.st === "walk") continue;
        if (g.st === "rise") {
          const cy = this.carY;
          if (cy < gy(HATCH.x, HATCH.z) - 0.4) continue;
          x = HATCH.x + car.x; z = HATCH.z + car.z; y = cy + 0.05;
        } else {
          const te = (g.st === "exit" ? g.t : GRAD_TIME.exit + g.t) - 0.3 * j;
          const route = gradRoute(g.slot0 + j);
          const start = { x: HATCH.x + car.x, z: HATCH.z + car.z };
          const pts = [start, ...route];
          const total = routeLength(pts);
          const sd = Math.min(Math.max(0, te) * WALK, total);
          if (sd >= total - 0.02) continue; // counted into the ranks by now (or about to be)
          let acc = 0;
          x = start.x; z = start.z; y = 0;
          for (let i = 1; i < pts.length; i++) {
            const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
            if (sd <= acc + l || i === pts.length - 1) {
              const u = l > 0 ? clamp((sd - acc) / l, 0, 1) : 1;
              x = lerp(pts[i - 1].x, pts[i].x, u);
              z = lerp(pts[i - 1].z, pts[i].z, u);
              h = Math.atan2(pts[i].z - pts[i - 1].z, pts[i].x - pts[i - 1].x);
              // On the car's floor for the first leg, down the ramp on the second, on the snow after.
              y = i === 1 ? CAR_TOP : i === 2 ? lerp(CAR_TOP, 0, u) : 0;
              break;
            }
            acc += l;
          }
          y += gy(x, z) + (sd < total - 0.05 ? Math.abs(Math.sin(this.game.clock * 7 + j)) * 0.06 : 0);
        }
        this.gradMen.setAt(k++, this.pose(m, x, y, z, h, 0, 1.2));
      }
    }
    this.gradMen.count = k;
    this.gradMen.commit();
  }

  /** How many barrels stand in the yard (for the checks). */
  get barrelCount() {
    return this.barrels.count;
  }
  /** How many scouts are on the road in the picture (for the checks). */
  get squadShown() {
    return this.squadMen.count;
  }

  /** The scouts, by the clock: out of the tower's table, down the road and through the gate; and back the same way. */
  private updateSquad(clock: number) {
    const run = this.game.mission;
    const trip = this.game.trip;
    const m = this.mm;
    const gy = this.world.gy;
    const outLeg = trip?.leg === "out";
    const backLeg = trip?.leg === "back";
    if (!run || !trip || !(outLeg || backLeg)) {
      if (this.squadMen.count) {
        this.squadMen.count = 0;
        this.squadMen.commit();
      }
      return;
    }
    // Fractions of the leg by the clock (in seconds from the start), so a player who walks in half way sees them half way.
    const u = outLeg ? trip.t / ECON.scoutOutMs : 1 - (trip.t - ECON.scoutOutMs - ECON.scoutAwayMs) / ECON.scoutBackMs;
    const s0 = clamp(u, 0, 1) * pathLen;
    const dir = outLeg ? 1 : -1;
    let k = 0;
    const n = Math.min(run.troops, 14);
    for (let j = 0; j < n; j++) {
      const row = Math.floor(j / 3);
      const col = j % 3;
      const at = s0 - dir * row * 1.1;
      // The ones that have not left the table yet, or have gone past the gate, drop out of the picture.
      if (at < 0 || at > pathLen) continue;
      const lead = squadAt(at);
      const x = lead.x - lead.hz * (col - 1) * 0.95;
      const z = lead.z + lead.hx * (col - 1) * 0.95;
      const h = Math.atan2(lead.hz * dir, lead.hx * dir);
      const bob = Math.abs(Math.sin(clock * 7 + j * 0.9)) * 0.07;
      this.squadMen.setAt(k++, this.pose(m, x, gy(x, z) + bob, z, h, 0, 1.2));
    }
    this.squadMen.count = k;
    this.squadMen.commit();
  }

  /** Where the front of the squad is on the road right now (for the camera), or null when it is not on the road. */
  squadPoint(): { x: number; z: number } | null {
    const trip = this.game.trip;
    if (!trip || (trip.leg !== "out" && trip.leg !== "back")) return null;
    const u = trip.leg === "out" ? trip.t / ECON.scoutOutMs : 1 - (trip.t - ECON.scoutOutMs - ECON.scoutAwayMs) / ECON.scoutBackMs;
    const p = squadAt(clamp(u, 0, 1) * pathLen);
    return { x: p.x, z: p.z };
  }

  /** Where a soldier stands on the lift car (relative to its middle). */
  carSlot(j: number) {
    return { x: -1.5 + (j % 5) * 0.75, z: -0.7 + Math.floor(j / 5) * 1.3 };
  }

  /** Everything visible only on the surface. */
  setVisible(v: boolean) {
    this.group.visible = v;
  }

  gradsOf(): Grad[] {
    return this.game.grads;
  }
}

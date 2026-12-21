// The convoy in the base: the map's own truck models, moved. Out on the road they stand in a line; in the base the first ten park in the
// depot's bays and the rest wait in line on the road at the gate. `blend` is 0 on the road and 1 parked: in between the trucks roll
// along the road, through the gate and into their bays, the lead truck first (it takes the deepest bay, so nobody has to pass anybody).
// There are no copies of the truck: the map's rigs are posed here while the base is on screen, and MapView poses them again when the
// player drives out.

import * as THREE from "three";
import { createTruckView, type TruckView } from "../TruckModel";
import { angleDiff, clamp, lerp } from "../../core/math";
import { GATE_Z, LINE_Z, TRUCK_GAP, bay } from "./layout";
import { ARRIVE, MAX_BAYS, type Arrival } from "./model";
import { instancedFar } from "./trucks";

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

/** Where truck i stands in the line on the road at the gate: the lead nearest the gate, the others behind it (to the south). */
export const roadSlot = (i: number): Pose => ({ x: 0, z: LINE_Z - 1 + i * TRUCK_GAP, yaw: 0 });

/** Where truck i rests in the base (of `n` trucks): the lead in the deepest bay, or its place in the waiting line just outside the gate. */
export const parkedSlot = (i: number, n: number): Pose => {
  const inBays = Math.min(n, MAX_BAYS);
  if (i < inBays) return { ...bay(inBays - 1 - i), yaw: 0 };
  return { x: 0, z: LINE_Z + 1 + (i - inBays) * TRUCK_GAP, yaw: 0 };
};

/**
 * Where the k-th spare truck rests: the trucks the convoy does not need stay parked in the bays behind the convoy's own, deeper in the
 * depot (the convoy's trucks drive in and out through the bays in front of them). With more than ten trucks the rest are not drawn.
 */
export const spareSlot = (k: number, rigs: number): Pose | null => {
  const b = Math.min(rigs, MAX_BAYS) + k;
  return b < MAX_BAYS ? { ...bay(b), yaw: 0 } : null;
};

export class Depot {
  /** The trucks the convoy leaves at home, as cheap instanced models, and the one truck that is driving in from the factory. */
  readonly group = new THREE.Group();
  private spares = instancedFar(MAX_BAYS);
  private arriver: TruckView | null = null;
  private arrivePrev: { x: number; z: number } | null = null;
  private sparesKey = "";
  private mm = new THREE.Matrix4();
  private qq = new THREE.Quaternion();
  private pp = new THREE.Vector3();
  private ss = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  /** True while the truck that was just built is driving in at the gate (for the checks). */
  get arriverShown() {
    return !!this.arriver && this.arriver.root.visible;
  }
  /** How many spare trucks stand in the depot now (for the checks). */
  get sparesShown() {
    return this.spares.mesh.count;
  }
  /** Hidden while the new truck is still on its way: the rig (index) or the spare it will become. */
  hideRig = -1;
  constructor() {
    this.group.add(this.spares.group);
  }

  /**
   * Park the spare trucks (`total` owned, `rigs` of them are the convoy's own models) and drive the one that was just built in from the
   * gate. The arriving truck is a real truck model; when it parks, the cheap or convoy model takes its place.
   */
  parkSpares(total: number, rigs: number, arrival: Arrival | null, gy: (x: number, z: number) => number, eye: { x: number; z: number }, dt: number) {
    const spare = Math.max(0, total - rigs);
    // While a spare truck is arriving, its slot stays empty until it has parked.
    const arriving = !!arrival && !arrival.rig && arrival.t < ARRIVE.drive;
    const hidden = arriving ? spare - 1 : -1;
    this.hideRig = arrival && arrival.rig && arrival.t < ARRIVE.drive ? rigs - 1 : -1;
    const key = `${spare}:${rigs}:${hidden}`;
    if (key !== this.sparesKey) {
      this.sparesKey = key;
      let n = 0;
      for (let k = 0; k < spare; k++) {
        const slot = spareSlot(k, rigs);
        if (!slot || k === hidden) continue;
        this.qq.identity();
        this.spares.set(n++, this.mm.compose(this.pp.set(slot.x, gy(slot.x, slot.z), slot.z), this.qq, this.ss));
      }
      this.spares.count(n);
      this.spares.commit();
    }
    // The truck rolling in: down the road from the north end of the village, through the gate and into its bay.
    const slot = arrival ? (arrival.rig ? parkedSlot(rigs - 1, rigs) : spareSlot(Math.max(0, spare - 1), rigs)) : null;
    if (!arrival || !slot || arrival.t < 0 || arrival.t >= ARRIVE.drive) {
      if (this.arriver) this.arriver.root.visible = false;
      this.arrivePrev = null;
      return;
    }
    if (!this.arriver) {
      this.arriver = createTruckView();
      this.group.add(this.arriver.root);
    }
    const v = this.arriver;
    const u = clamp(arrival.t / (ARRIVE.drive - 0.6), 0, 1);
    const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
    const startZ = GATE_Z + 26;
    // Up the road to the row of the bay, then sideways in.
    const leg1 = Math.abs(startZ - slot.z);
    const leg2 = Math.abs(slot.x);
    const d = e * (leg1 + leg2);
    let x = 0;
    let z = startZ;
    if (d <= leg1) z = lerp(startZ, slot.z, d / Math.max(1e-3, leg1));
    else {
      z = slot.z;
      x = lerp(0, slot.x, (d - leg1) / Math.max(1e-3, leg2));
    }
    const prev = this.arrivePrev ?? { x, z: z + 1 };
    const moved = Math.hypot(x - prev.x, z - prev.z);
    if (moved > 0.01) v.root.rotation.y += angleDiff(v.root.rotation.y, Math.atan2(-(x - prev.x), -(z - prev.z))) * Math.min(1, Math.max(dt, 0.016) * 8);
    else v.root.rotation.y += angleDiff(v.root.rotation.y, 0) * 0.2;
    this.arrivePrev = { x, z };
    v.root.visible = true;
    v.root.position.set(x, gy(x, z), z);
    v.root.rotation.x = 0;
    for (const s of v.spinners) s.rotation.x -= moved / 0.64;
    v.setNear(Math.hypot(x - eye.x, z - eye.z) < 38);
    void this.up;
  }

  /** Where each truck is at blend 0 (the road). */
  private road: Pose[] = [];
  private last: Pose[] = [];
  private pitch: number[] = [];

  /** Remember where the trucks are now as the road end of the journey (the map's rigs). */
  captureFrom(rigs: { view: TruckView }[]) {
    this.road = rigs.map((r) => ({ x: r.view.root.position.x, z: r.view.root.position.z, yaw: r.view.root.rotation.y }));
    this.last = this.road.map((p) => ({ ...p }));
  }
  /** The road end is the line at the gate (a truck leaving the base ends up here). */
  lineUp(n: number) {
    this.road = Array.from({ length: n }, (_, i) => roadSlot(i));
    this.last = this.road.map((p) => ({ ...p }));
  }

  /** The way truck i takes from the road to its place: up the road to the row of its bay, then in. */
  private path(i: number, n: number): { x: number; z: number }[] {
    const r = this.road[i] ?? roadSlot(i);
    const b = parkedSlot(i, n);
    const pts = [{ x: r.x, z: r.z }];
    if (Math.abs(r.x) > 0.5) pts.push({ x: 0, z: Math.max(b.z, Math.min(r.z, GATE_Z + 30)) });
    pts.push({ x: 0, z: b.z });
    if (Math.abs(b.x) > 0.01) pts.push({ x: b.x, z: b.z });
    return pts;
  }

  /**
   * Put every truck where `blend` says. `coming` is the direction of the journey: true while blend rises from the road to the
   * bays, false while it falls. Either way the lead truck moves first.
   */
  pose(rigs: { view: TruckView }[], blend: number, coming: boolean, dt: number, gy: (x: number, z: number) => number, eye: { x: number; z: number }) {
    const n = rigs.length;
    for (let i = 0; i < n; i++) {
      const v = rigs[i].view;
      const road = this.road[i] ?? roadSlot(i);
      const rest = parkedSlot(i, n);
      const last = this.last[i] ?? road;
      const start = n > 1 ? (0.5 * i) / (n - 1) : 0;
      const k = coming ? ease(clamp((blend - start) / 0.5, 0, 1)) : 1 - ease(clamp((1 - blend - start) / 0.5, 0, 1));
      const pts = this.path(i, n);
      let len = 0;
      for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z);
      let d = k * len;
      let x = pts[pts.length - 1].x;
      let z = pts[pts.length - 1].z;
      for (let j = 1; j < pts.length; j++) {
        const l = Math.hypot(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z);
        if (d <= l || j === pts.length - 1) {
          const u = l > 0 ? clamp(d / l, 0, 1) : 1;
          x = lerp(pts[j - 1].x, pts[j].x, u);
          z = lerp(pts[j - 1].z, pts[j].z, u);
          break;
        }
        d -= l;
      }
      const dx = x - last.x;
      const dz = z - last.z;
      const moved = Math.hypot(dx, dz);
      let yaw = last.yaw;
      if (moved > 0.02 && dt > 0) yaw += angleDiff(yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 7);
      else yaw += angleDiff(yaw, k >= 0.999 ? rest.yaw : k <= 0.001 ? road.yaw : yaw) * Math.min(1, dt * 4);
      this.last[i] = { x, z, yaw };
      v.root.position.set(x, gy(x, z), z);
      v.root.rotation.y = yaw;
      // Nose up or down with the slope along the way it faces.
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const target = clamp(Math.atan2(gy(x + fx * 3, z + fz * 3) - gy(x - fx * 3, z - fz * 3), 6), -0.4, 0.4);
      const had = this.pitch[i] ?? target;
      this.pitch[i] = had + (target - had) * Math.min(1, dt * 10);
      v.root.rotation.x = this.pitch[i];
      v.root.rotation.z = 0;
      if (dt > 0) for (const s of v.spinners) s.rotation.x -= moved / 0.64;
      v.setNear(Math.hypot(x - eye.x, z - eye.z) < 38);
      v.cab.visible = true;
      v.root.visible = i !== this.hideRig;
    }
  }
}

// Edge-of-screen threat arrows: ember chevrons that point at attackers winding up outside the
// view. They matter most in first-person, where an imp can coil up right behind you.
// Also: projecting world points to the 1280x720 overlay.

import * as THREE from "three";
import { TUNE, VIEW } from "../config";
import { Boss } from "../sim/Boss";
import type { ScreenPt, ThreatArrow, WorldPt } from "../ui/contract";
import type { Arena } from "../world/Arena";

const MARGIN = 64;
const TOP = 96;
const BOTTOM = 150;
const _v = new THREE.Vector3();
const B = TUNE.boss;

/** World point -> overlay pixels. `visible` is false behind the camera. */
export function projectToScreen(camera: THREE.Camera, p: WorldPt, out: ScreenPt): ScreenPt {
  _v.set(p.x, p.y, p.z).project(camera);
  out.x = (_v.x * 0.5 + 0.5) * VIEW.w;
  out.y = (-_v.y * 0.5 + 0.5) * VIEW.h;
  out.visible = _v.z > -1 && _v.z < 1;
  return out;
}

export class Threats {
  /** The arrows to draw this frame (objects are reused). */
  readonly list: ThreatArrow[] = [];
  private pool: ThreatArrow[] = [];

  collect(arena: Arena, camera: THREE.Camera) {
    this.list.length = 0;
    if (arena.state !== "fight") return;
    for (const e of arena.enemies) {
      let urgency = -1;
      let h = e.r;
      let big = false;
      if (e instanceof Boss) {
        big = true;
        h = 2;
        if (e.bs === "swipe" && e.fired === 0) urgency = e.t / e.swipeWind;
        else if (e.bs === "fan" && e.fired === 0) urgency = e.t / B.fan.windup;
        else if (e.bs === "spikes" && e.fired === 0) urgency = e.t / B.spikes.windup;
        else if (e.bs === "ring" && e.fired === 0) urgency = e.t / B.ring.windup;
        else if (e.bs === "leap") {
          if (e.leap === "crouch") urgency = (e.t / B.leap.crouch) * 0.3;
          else if (e.leap === "air") {
            // Point at where it will land.
            urgency = 0.3 + 0.5 * Math.min(1, e.t / e.leapTrack);
            h = 0.3;
          } else if (e.leap === "fall") {
            urgency = 1;
            h = 0.3;
          }
        }
      } else if (e.state === "windup") {
        const d = TUNE.enemy[e.kind as "imp" | "archer" | "brute"];
        urgency = e.t / d.windup;
      } else if (e.state === "act" && e.kind === "imp") urgency = 1;
      if (urgency < 0) continue;
      this.add(camera, e.x, h, e.z, Math.min(1, urgency), big);
    }
  }

  private add(camera: THREE.Camera, x: number, y: number, z: number, urgency: number, big: boolean) {
    _v.set(x, y, z).project(camera);
    const behind = _v.z > 1 || _v.z < -1;
    if (!behind && Math.abs(_v.x) < 0.94 && Math.abs(_v.y) < 0.9) return; // on screen: the telegraph itself is the warning
    // Screen-space direction from the center toward the attacker (mirrored when it is behind us).
    let dx = _v.x * (VIEW.w / 2);
    let dy = -_v.y * (VIEW.h / 2);
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const l = Math.hypot(dx, dy);
    if (l < 1e-3) {
      dx = 0;
      dy = 1;
    } else {
      dx /= l;
      dy /= l;
    }
    // Keep the arrows inside a frame clear of the HUD: the bars at the top, the hint line and the
    // boss bar at the bottom.
    const hw = VIEW.w / 2 - MARGIN;
    const hh = dy > 0 ? VIEW.h / 2 - BOTTOM : VIEW.h / 2 - TOP;
    const t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity);
    const i = this.list.length;
    const a = (this.pool[i] ??= { x: 0, y: 0, angle: 0, urgency: 0, big: false });
    a.x = VIEW.w / 2 + dx * t;
    a.y = VIEW.h / 2 + dy * t;
    a.angle = Math.atan2(dy, dx);
    a.urgency = urgency;
    a.big = big;
    this.list.push(a);
  }
}

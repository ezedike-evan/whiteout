// The camera: third-person over-the-shoulder orbit (default), first-person through Lofi's eyes,
// lock-on framing, pull-in against the cliffs and pillars, and the scripted moments (title orbit,
// boss intro, room clear, boss death, defeat).
//
// Angles: `yaw` is a ground angle like the sim's headings (forward = (cos, sin) on x / z; -PI/2 is
// north). `pitch` is positive when looking down.

import * as THREE from "three";
import { CAM, TUNE } from "../config";
import type { Fx } from "../core/Fx";
import { CINE } from "../render/look";
import type { Input } from "../core/Input";
import { angleDiff, approach, clamp, damp, lerp, smoothstep, type Vec } from "../core/math";
import { Boss } from "../sim/Boss";
import type { CamMode, Settings } from "../ui/contract";
import type { Arena, ViewLink } from "../world/Arena";
import { BOSS_SPAWN, BOUNDS, CAM_BOUNDS, PILLARS, RIM } from "../world/layout";

/** The boom passes over a pillar if it is higher than this where they would meet. */
const PILLAR_TOP = 4.2;
const TITLE_RADIUS = 6.6;

/**
 * 2-player shared camera: looks north from high behind, at the middle of the two Lofis, and pulls
 * back as they spread apart. Distance limits in meters; pitch in radians (looking down).
 */
const COOP = { near: 7, far: 13, spreadK: 0.55, pitch: 0.74, pitchMax: 1.12, aim: 0.9 } as const;

export class CamRig implements ViewLink {
  readonly camera = new THREE.PerspectiveCamera(CAM.fov, 16 / 9, CAM.near, CAM.far);
  yaw = -Math.PI / 2;
  pitch: number = CAM.pitchDefault;
  /** What the player chose (C / L3). */
  mode: CamMode = "third";
  /** True while the view really is first-person. The Yeti Toss and defeat force third-person. */
  private first = false;
  /** 0 = third-person pose, 1 = first-person pose. */
  private fpK = 0;
  private holdThird = 0;
  private boom: number = CAM.dist;
  private shoulder: number = CAM.shoulder;
  private follow = new THREE.Vector3();
  private followReady = false;
  private cineK = 0;
  private enterK = 0;
  private titleK = 1;
  private titleA = -Math.PI / 2 + 0.55;
  private kick = 0;
  /** 0..1: how much a big enemy fills the view, which pulls the camera back and up (cine look). */
  private crowd = 0;
  private fov: number = CAM.fov;
  private lookIn = { mouseX: 0, mouseY: 0, rateX: 0, rateY: 0, keyX: 0, keyY: 0 };
  private shake = { yaw: 0, pitch: 0 };
  private helper = new THREE.PerspectiveCamera();
  private v0 = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  /** 2-player camera state. */
  private coopOn = false;
  private coopReady = false;
  private coopFollow = new THREE.Vector3();
  private coopDist: number = COOP.near;
  private coopPitch: number = COOP.pitch;

  constructor() {
    this.camera.rotation.order = "YXZ";
  }

  // ---- ViewLink (what the simulation asks) ----

  forward(): Vec {
    return { x: Math.cos(this.yaw), z: Math.sin(this.yaw) };
  }

  firstPerson() {
    return this.first;
  }

  /** True when Lofi's body should not be drawn: first-person, or the camera is pressed right against them. */
  get hideLofi() {
    return !this.coopOn && (this.fpK > 0.5 || this.boom < 0.95);
  }

  /** True when the first-person arms should be drawn. */
  get showArms() {
    return this.fpK > 0.5;
  }

  /** New run: look north again. */
  reset() {
    this.yaw = -Math.PI / 2;
    this.pitch = CAM.pitchDefault;
    this.boom = CAM.dist;
    this.followReady = false;
    this.holdThird = 0;
    this.cineK = 0;
    this.enterK = 0;
    this.coopReady = false;
  }

  /**
   * Once per rendered frame.
   * @param dt     real seconds (0 while paused)
   * @param alpha  interpolation between the last two simulation steps
   */
  update(dt: number, arena: Arena, alpha: number, input: Input, settings: Settings, screen: "title" | "play", paused: boolean, fx: Fx) {
    const p = arena.player;
    const cam = this.camera;
    const look = input.look(this.lookIn);
    const playing = screen === "play" && !paused;
    const cine = arena.cine;
    const free = playing && !(cine && cine.locksInput);
    // 2 players share one camera that turns on its own: no mouse / stick look, no first-person.
    const coop = arena.coop && screen === "play";
    this.coopOn = coop;
    if (coop) this.yaw = -Math.PI / 2;

    // ---- which view ----
    this.mode = settings.camMode;
    const tossing = p.state === "grabbed" || p.state === "tossed" || p.state === "land";
    if (tossing) this.holdThird = 0.45;
    else this.holdThird = Math.max(0, this.holdThird - dt);
    const bossCine = !!cine && cine.kind === "boss";
    this.first = screen === "play" && !coop && this.mode === "first" && !p.dead && !tossing && this.holdThird <= 0 && !bossCine;
    this.fpK = approach(this.fpK, this.first ? 1 : 0, dt / 0.18);

    // ---- look input ----
    if (free && !coop) {
      const s = settings.sens;
      const inv = settings.invertY ? -1 : 1;
      this.yaw += look.mouseX * CAM.mouseRad * s + (look.rateX * CAM.stickRad + look.keyX * CAM.keyRad) * s * dt;
      this.pitch += (look.mouseY * CAM.mouseRad * s + (look.rateY * CAM.stickRad * 0.7 + look.keyY * CAM.keyRad * 0.7) * s * dt) * inv;
    }

    // Lock-on: keep Lofi and the target framed.
    const lock = arena.lock;
    let want: number = CAM.dist;
    if (playing && lock && !coop) {
      // (Not while the target is on top of Lofi: RIMEJAW's leap shadow sits exactly on them, and
      // there is no direction to turn to.)
      const ldx = lock.x - p.x;
      const ldz = lock.z - p.z;
      if (ldx * ldx + ldz * ldz > 0.36) this.yaw += angleDiff(this.yaw, Math.atan2(ldz, ldx)) * damp(8, dt);
      if (!this.first) this.pitch += ((lock instanceof Boss ? 0.14 : 0.3) - this.pitch) * damp(3, dt);
      if (lock instanceof Boss) want *= 1.2;
    }
    // Boss death: turn to watch it come apart.
    const boss = arena.boss;
    if (playing && !coop && boss && boss.bs === "dying" && !boss.dead) {
      this.yaw += angleDiff(this.yaw, Math.atan2(boss.z - p.z, boss.x - p.x)) * damp(3.5, dt);
      want *= 1.3;
    }
    // Defeat: drift around Lofi.
    if (screen === "play" && !coop && p.dead) {
      this.yaw += 0.22 * dt;
      this.pitch += (0.5 - this.pitch) * damp(2, dt);
      want = 6.2;
    }
    if (tossing) want *= 1.25;
    // Something three times Lofi's size at arm's length would be all there is to see: step back and look down on it.
    let crowd = 0;
    if (CINE && playing && !coop)
      for (const e of arena.enemies) {
        if (e.r < 0.75 || e.dead) continue;
        const near = clamp((e.r + 5.2 - Math.hypot(e.x - p.x, e.z - p.z)) / 3, 0, 1);
        crowd = Math.max(crowd, near * (e instanceof Boss ? 1 : 0.5));
      }
    this.crowd += (crowd - this.crowd) * damp(crowd > this.crowd ? 3 : 1.4, dt);
    want *= 1 + 0.75 * this.crowd;
    // Room clear: a slow push-in while time is slowed.
    if (cine && cine.kind === "clear") want *= lerp(1, 0.74, Math.sin(Math.PI * clamp(cine.t / cine.dur, 0, 1)));

    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    else if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
    const fpClamp = this.fpK > 0.5;
    this.pitch = clamp(this.pitch, fpClamp ? CAM.fpPitchMin : CAM.pitchMin, fpClamp ? CAM.fpPitchMax : CAM.pitchMax);

    // ---- gameplay pose ----
    const px = p.renderX(alpha);
    const py = p.renderY(alpha);
    const pz = p.renderZ(alpha);
    if (!this.followReady) {
      this.follow.set(px, py, pz);
      this.followReady = true;
    } else this.follow.lerp(this.v0.set(px, py, pz), damp(18, dt));

    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const pitch = this.first ? this.pitch : Math.min(CAM.pitchMax, this.pitch + 0.2 * this.crowd);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    // Third-person: pivot above Lofi, pushed to the right shoulder, boom out the back.
    let wantShoulder: number = CAM.shoulder;
    const pivX0 = this.follow.x - sy * CAM.shoulder;
    const pivZ0 = this.follow.z + cy * CAM.shoulder;
    for (const c of PILLARS) {
      if (Math.hypot(pivX0 - c.x, pivZ0 - c.z) < c.r + 0.4) wantShoulder = 0;
    }
    this.shoulder += (wantShoulder - this.shoulder) * damp(10, dt);
    const pivot = this.v1.set(this.follow.x - sy * this.shoulder, CAM.height + this.follow.y * 0.5, this.follow.z + cy * this.shoulder);
    const hit = this.cast(pivot, -cy * cp, sp, -sy * cp, want);
    this.boom = hit < this.boom ? hit : this.boom + (hit - this.boom) * damp(4, dt);
    const tp = this.v2.set(pivot.x - cy * cp * this.boom, pivot.y + sp * this.boom, pivot.z - sy * cp * this.boom);
    tp.y = Math.max(tp.y, minHeight(tp.x, tp.z));

    // First-person: Lofi's eyes.
    const k = smoothstep(this.fpK);
    cam.position.set(lerp(tp.x, px + cy * 0.14, k), lerp(tp.y, py + CAM.eye, k), lerp(tp.z, pz + sy * 0.14, k));

    // Screen shake: the 2D game shifted the picture; the same shift here is a small rotation.
    const vfov = (this.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
    fx.shakeAngles(hfov, vfov, this.shake);
    if (paused) this.shake.yaw = this.shake.pitch = 0;
    cam.rotation.set(-lerp(pitch, this.pitch, k) + this.shake.pitch, -this.yaw - Math.PI / 2 + this.shake.yaw, 0);
    if (coop) this.coopPose(dt, arena, alpha);

    // ---- scripted poses blended over the gameplay pose ----
    this.cineK = approach(this.cineK, cine && cine.kind === "boss" ? 1 : 0, dt / (cine ? 0.5 : 0.45));
    if (this.cineK > 0.001) {
      // Swing to the gate and hold on RIMEJAW, creeping closer. A crane shot from the south:
      // high enough that Lofi, if standing in front of it, is under the frame, and aimed so the
      // horn tips (about 5 m up) stay just below the middle of the screen. That keeps the name
      // card (upper third) over the gate arch instead of over RIMEJAW's face, with its feet and
      // the breaking ice still in view.
      const t = cine ? cine.t : 0;
      const back = 11 - 0.4 * t;
      const camY = 3.4;
      this.helper.position.set(BOSS_SPAWN.x + 2.2, camY, BOSS_SPAWN.z + back);
      this.helper.lookAt(BOSS_SPAWN.x, camY + back * Math.tan(Math.atan((5.1 - camY) / back) + 0.035), BOSS_SPAWN.z);
      this.helper.rotateY(this.shake.yaw);
      this.helper.rotateX(this.shake.pitch);
      const c = smoothstep(this.cineK);
      cam.position.lerp(this.helper.position, c);
      cam.quaternion.slerp(this.helper.quaternion, c);
    }

    // Entering a cave: a low dolly in from the mouth, rising up to Lofi's shoulder as the first wave is called.
    // It swings past the side of the pillar that stands behind Lofi, and ends in front of it.
    this.enterK = approach(this.enterK, cine && cine.kind === "enter" ? 1 : 0, dt / (cine ? 0.25 : 0.7));
    if (this.enterK > 0.001) {
      const u = smoothstep(clamp((cine ? cine.t : cine === null ? 1 : 0) / (cine ? cine.dur : 1), 0, 1));
      this.helper.position.set(px + 3.6 - 1.6 * u, 0.9 + 2.2 * u, pz + 20 - 14 * u);
      this.helper.lookAt(px, 1.1 + 0.4 * u, pz - 6 + 2 * u);
      this.helper.rotateY(this.shake.yaw);
      this.helper.rotateX(this.shake.pitch);
      const c = smoothstep(this.enterK);
      cam.position.lerp(this.helper.position, c);
      cam.quaternion.slerp(this.helper.quaternion, c);
    }

    this.titleK = approach(this.titleK, screen === "title" ? 1 : 0, dt / 0.9);
    if (this.titleK > 0.001) {
      // Slow orbit of the pass around Lofi and the Cub, with them on the right for the logo.
      this.titleA += dt * 0.085;
      const cx = (px + arena.cub.x) / 2;
      const cz = (pz + arena.cub.z) / 2;
      const ax = Math.cos(this.titleA);
      const az = Math.sin(this.titleA);
      this.helper.position.set(cx + ax * TITLE_RADIUS, 2.25, cz + az * TITLE_RADIUS);
      // Aim to the left of the heroes (the camera's left), so they sit right of center.
      this.helper.lookAt(cx - az * 2.1, 1.05, cz + ax * 2.1);
      const c = smoothstep(this.titleK);
      cam.position.lerp(this.helper.position, c);
      cam.quaternion.slerp(this.helper.quaternion, c);
    }

    // ---- field of view: a kick on the dodge (the first-person dodge is a dash, not a spin) ----
    const kickWant = !coop && p.state === "dodge" ? (this.fpK > 0.5 ? CAM.fovKick : 3) * Math.sin(Math.PI * clamp(p.t / TUNE.player.dodgeTime, 0, 1)) : 0;
    this.kick += (kickWant - this.kick) * damp(22, dt);
    const fov = CAM.fov + this.kick;
    if (Math.abs(fov - this.fov) > 0.01) {
      this.fov = fov;
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  /** 2 players: frame both Lofis (the ones still standing, if any) from high behind, looking north. */
  private coopPose(dt: number, arena: Arena, alpha: number) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const standing = arena.players.some((q) => !q.dead);
    for (const q of arena.players) {
      if (standing && q.dead) continue;
      const x = q.renderX(alpha);
      const z = q.renderZ(alpha);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    // Depth on screen is foreshortened: spread along z counts for more than along x.
    const spread = Math.max(maxX - minX, (maxZ - minZ) * 1.6);
    const want = clamp(COOP.near + spread * COOP.spreadK, COOP.near, COOP.far) * (standing ? 1 : 0.8);
    if (!this.coopReady) {
      this.coopReady = true;
      this.coopFollow.set(cx, 0, cz);
      this.coopDist = want;
      this.coopPitch = COOP.pitch;
    } else {
      this.coopFollow.lerp(this.v0.set(cx, 0, cz), damp(6, dt));
      this.coopDist += (want - this.coopDist) * damp(2.5, dt);
    }
    // Near the south cliffs the camera would end up inside them: look more steeply down instead.
    const room = CAM_BOUNDS.maxZ + 2 - this.coopFollow.z;
    const d = this.coopDist;
    let pitch: number = COOP.pitch;
    if (d * Math.cos(pitch) > room) pitch = Math.min(COOP.pitchMax, Math.acos(clamp(room / d, 0, 1)));
    this.coopPitch += (pitch - this.coopPitch) * damp(4, dt);
    const f = this.coopFollow;
    this.camera.position.set(f.x, COOP.aim + Math.sin(this.coopPitch) * d, f.z + Math.cos(this.coopPitch) * d);
    this.camera.rotation.set(-this.coopPitch + this.shake.pitch, this.shake.yaw, 0);
  }

  /**
   * How far the boom can reach from `o` along (dx, dy, dz) before it leaves the pass or hits a
   * pillar. Colliders are simple: the box and 8 circles of layout.ts. RIMEJAW and brutes do not
   * stop it: they turn see-through near the lens instead (setNearFade), so Lofi stays in view.
   */
  private cast(o: THREE.Vector3, dx: number, dy: number, dz: number, max: number): number {
    let t = max;
    if (dx > 1e-6) t = Math.min(t, (CAM_BOUNDS.maxX - o.x) / dx);
    else if (dx < -1e-6) t = Math.min(t, (CAM_BOUNDS.minX - o.x) / dx);
    if (dz > 1e-6) t = Math.min(t, (CAM_BOUNDS.maxZ - o.z) / dz);
    else if (dz < -1e-6) t = Math.min(t, (CAM_BOUNDS.minZ - o.z) / dz);
    const a = dx * dx + dz * dz;
    if (a > 1e-8) {
      for (const c of PILLARS) t = this.hitCircle(o, dx, dy, dz, a, c.x, c.z, c.r + 0.35, PILLAR_TOP, t);
    }
    // Keep a little air between the camera and whatever it hit. Nothing hit: the full length.
    return t < max ? Math.max(0.7, t - 0.25) : max;
  }

  /**
   * Shorten the ray at a standing circle of radius R and height `top`. When the ray starts inside
   * the pillar's margin the pillar is ignored.
   */
  private hitCircle(o: THREE.Vector3, dx: number, dy: number, dz: number, a: number, cx: number, cz: number, R: number, top: number, t: number): number {
    const ox = o.x - cx;
    const oz = o.z - cz;
    const cc = ox * ox + oz * oz - R * R;
    const b = ox * dx + oz * dz;
    if (cc <= 0) return t;
    const disc = b * b - a * cc;
    if (disc <= 0) return t;
    const th = (-b - Math.sqrt(disc)) / a;
    if (th <= 0 || th >= t) return t;
    if (o.y + dy * th > top) return t;
    return th;
  }
}

/** Lowest the camera may sit at a ground point: just above the snow inside the pass, above the rim outside. */
function minHeight(x: number, z: number): number {
  const out = Math.max(BOUNDS.minX - x, x - BOUNDS.maxX, BOUNDS.minZ - z, z - BOUNDS.maxZ, 0);
  return lerp(0.4, RIM.height + 0.45, clamp(out / 0.7, 0, 1));
}

// ?map: the overworld on its own, with a debug overlay (fps, position, biome, minimap), so the map and the
// vehicle can be looked at and tested before the convoy and outposts exist.
//
// Default: drive the snow truck. W / S gas and brake (reverse), A / D steer, Space handbrake, C chase / cab / overview
// camera, mouse wheel zooms, mouse looks around (it drifts back), R puts the truck back on the plateau.
// V switches to a free-fly camera (WASD, Space / E up, C / Q down, Shift fast, wheel speed, F walk). ?fly starts there.
// 1-5 jump to a place, P hides the overlay. A gamepad drives too: left stick steers, RT gas, LT brake, A handbrake, Y camera.

import * as THREE from "three";
import { fitStage } from "../core/fit";
import { angleDiff, clamp } from "../core/math";
import { createStage, type Stage } from "../render/stage";
import { CONVOY, Convoy } from "../sim/Convoy";
import { OUTPOST, Outposts, type OutpostWorld } from "../sim/Outposts";
import { Truck, TRUCK, type TruckEnv, type TruckInput } from "../sim/Truck";
import { createSky } from "../world/level-sky";
import { createWeather } from "../world/level-weather";
import { createOutpostView, tierCss, type OutpostView } from "./OutpostModel";
import { MAP, Terrain, type Biome } from "./Terrain";
import { WHEEL, WHEEL_POS, createTruckView, type TruckView } from "./TruckModel";

/** Fog and view range in meters. The map is 1600 m across; the fog hides everything beyond ~420 m. */
const VIEW_RANGE = { fogNear: 150, fogFar: 470, far: 1100 };
/** Haze color: close to the sky's horizon band so far mountains melt into the evening instead of a dark wall. */
const HAZE = 0x6a73ad;
const EYE = 1.7;

interface Place {
  name: string;
  x: number;
  z: number;
  /** Camera height above the ground in meters, and the heading (degrees, 0 = looking toward -z). */
  up: number;
  yaw: number;
  pitch: number;
  /** Where the truck goes instead, when driving (the camera spot above can be a long way off). */
  drive?: { x: number; z: number; yaw: number };
}

export class MapView {
  ready = false;
  readonly stage: Stage;
  readonly terrain: Terrain;
  readonly camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.2, VIEW_RANGE.far);
  readonly places: Place[] = [];

  /** What the keys do: drive the truck, or fly the camera. */
  private control: "drive" | "fly" = "drive";
  private mode: "fly" | "walk" = "fly";
  /** The player's truck and the trucks behind it, one more for every ten soldiers. */
  readonly convoy = new Convoy();
  /** The lead truck (the one you drive). */
  readonly truck = this.convoy.lead;
  /** One drawn model per truck, with its own body lean. */
  private rigs: { view: TruckView; y: number; pitch: number; roll: number; spin: number }[] = [];
  private get truckView(): TruckView {
    return this.rigs[0].view;
  }
  private env: TruckEnv;
  /** The caves out on the map: they rise at random places, can be claimed by one patrol, and sink when cleared. */
  readonly outposts: Outposts;
  private outpostViews = new Map<number, OutpostView>();
  private marks: HTMLCanvasElement;
  private marksVersion = -1;
  private acc = 0;
  /** 0 chase, 1 cab, 2 overview. */
  camMode = 0;
  private camYaw = 0;
  private yawOff = 0;
  private pitchOff = 0;
  private lastLook = -10;
  private zoom = 1;
  private camPos = new THREE.Vector3();
  private snapCam = true;
  private fov = 66;
  private pad = { camHeld: false };
  private pos = new THREE.Vector3(0, 30, 70);
  private yaw = 0;
  private pitch = -0.28;
  private speed = 34;
  private keys = new Set<string>();
  private overlay: HTMLElement;
  private panel: HTMLElement;
  private hint: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniDot: HTMLElement;
  private sky = createSky();
  private weather = createWeather();
  private time = 0;
  private last = performance.now();
  private hud = { frames: 0, ms: 0, fps: 0, avg: 0, shown: 0 };
  private quality = { auto: !new URLSearchParams(location.search).has("noauto"), scale: 1, bad: 0, frames: 0, ms: 0 };
  private showOverlay = true;
  private shotMode = false;

  constructor(canvas: HTMLCanvasElement, stageEl: HTMLElement, ui: HTMLElement) {
    const q = new URLSearchParams(location.search);
    this.stage = createStage(canvas);
    fitStage(stageEl, ui);
    const { scene } = this.stage;
    scene.fog = new THREE.Fog(HAZE, VIEW_RANGE.fogNear, VIEW_RANGE.fogFar);
    scene.background = new THREE.Color(HAZE);
    this.terrain = new Terrain(Number(q.get("seed") ?? 7) | 0);
    this.sky.mesh.renderOrder = 3;
    scene.add(this.terrain.group, this.sky.mesh, this.weather.snow);
    this.outposts = new Outposts(this.outpostWorld(), this.terrain.seed, Math.max(0, Number(q.get("outposts") ?? OUTPOST.count) | 0));
    this.env = {
      heightAt: (x, z) => this.terrain.heightAt(x, z),
      gripAt: (x, z) => this.terrain.gripAt(x, z),
      limit: MAP.size / 2 - 8,
      obstacles: (x, z, r, out) => {
        this.terrain.solidsNear(x, z, r, out);
        this.outposts.obstacles(x, z, r, out);
      },
    };
    this.control = q.has("fly") ? "fly" : "drive";
    this.convoy.reset(0, 24, 0, Math.max(0, Number(q.get("soldiers") ?? 30) | 0));
    this.syncRigs();

    this.findPlaces();
    this.overlay = document.createElement("div");
    this.panel = document.createElement("div");
    this.hint = document.createElement("div");
    this.mini = document.createElement("canvas");
    this.miniDot = document.createElement("div");
    this.marks = document.createElement("canvas");
    this.buildOverlay(ui);
    this.bind(canvas);
    this.goTo(this.places[0] ?? { name: "start", x: 0, z: 70, up: 28, yaw: 0, pitch: -0.28 });
    // Optional start: ?at=x,z,up,yaw,pitch (meters and degrees), used by the screenshot checks.
    const at = q.get("at");
    if (at) {
      const [x, z, up = 30, yaw = 0, pitch = -15] = at.split(",").map(Number);
      this.goTo({ name: "at", x, z, up, yaw, pitch: (pitch * Math.PI) / 180 });
    }
    if (q.has("walk")) this.mode = "walk";
    this.shotMode = q.has("clean");
    if (this.shotMode) this.setOverlay(false);

    // Compile every shader before the first frame so there is no hitch.
    this.stage.renderer.compile(scene, this.camera);
    this.ready = true;
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ outposts

  /** What the outpost spawner needs to know about the land. */
  private outpostWorld(): OutpostWorld {
    const t = this.terrain;
    return {
      heightAt: (x, z) => t.heightAt(x, z),
      lakeAt: (x, z) => t.lakeAt(x, z),
      edgeAt: (x, z) => t.edgeAt(x, z),
      onRoad: (x, z) => t.onRoad(x, z),
      solidsNear: (x, z, r, out) => t.solidsNear(x, z, r, out),
    };
  }

  /** Keep one drawn cave per outpost: add the new ones, remove the sunk ones, and animate the rest. */
  private syncOutposts() {
    const scene = this.stage.scene;
    const live = new Set<number>();
    const cam = this.camera.position;
    for (const o of this.outposts.list) {
      live.add(o.id);
      let v = this.outpostViews.get(o.id);
      if (!v) {
        // Stand on the lowest ground around the cave, so no side hangs in the air.
        let low = this.terrain.heightAt(o.x, o.z);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          low = Math.min(low, this.terrain.heightAt(o.x + Math.cos(a) * 6, o.z + Math.sin(a) * 6));
        }
        v = createOutpostView(o, low - 0.3);
        this.outpostViews.set(o.id, v);
        scene.add(v.root);
      }
      const near = Math.hypot(o.x - cam.x, o.z - cam.z) < VIEW_RANGE.fogFar + 30;
      v.pose(o, near);
    }
    for (const [id, v] of this.outpostViews) {
      if (!live.has(id)) {
        v.root.removeFromParent();
        this.outpostViews.delete(id);
      }
    }
  }

  /** Put the truck (or the camera) in front of an outpost's mouth, facing it. */
  goToOutpost(id?: number) {
    const o = id === undefined ? this.outposts.nearest(this.truck.s.x, this.truck.s.z)?.outpost : this.outposts.get(id);
    if (!o) return;
    const fx = -Math.sin(o.yaw);
    const fz = -Math.cos(o.yaw);
    const x = o.x + fx * 38;
    const z = o.z + fz * 38;
    const yaw = o.yaw + Math.PI;
    this.goTo({ name: "outpost", x, z, up: 14, yaw: (yaw * 180) / Math.PI, pitch: -0.18, drive: { x, z, yaw } });
  }

  /** The nearest outpost that is still standing is cleared: it sinks, and another rises elsewhere a little later. */
  clearNearest() {
    const n = this.outposts.nearest(this.truck.s.x, this.truck.s.z);
    if (n) this.outposts.clear(n.outpost.id);
  }

  // ------------------------------------------------------------------ places worth looking at

  /** Find the lake, peak and forest by scanning the map once, so the shortcut keys always land somewhere real. */
  private findPlaces() {
    const t = this.terrain;
    let lake = { v: 0, x: 0, z: 0 };
    let peak = { v: -1e9, x: 0, z: 0 };
    let forest = { v: 0, x: 0, z: 0 };
    for (let z = -700; z <= 700; z += 20) {
      for (let x = -700; x <= 700; x += 20) {
        const l = t.lakeAt(x, z);
        if (l > lake.v + 1e-6) lake = { v: l, x, z };
        const h = t.heightAt(x, z);
        if (h > peak.v && Math.hypot(x, z) > 150) peak = { v: h, x, z };
        // Forest: count how many neighbours are forest by sampling.
        if (t.biomeAt(x, z) === "pine forest") {
          let n = 0;
          for (let dz = -40; dz <= 40; dz += 20) for (let dx = -40; dx <= 40; dx += 20) if (t.biomeAt(x + dx, z + dz) === "pine forest") n++;
          if (n > forest.v) forest = { v: n, x, z };
        }
      }
    }
    // Look toward the middle of the map from each place.
    const face = (x: number, z: number) => (Math.atan2(-x, -z) * 180) / Math.PI;
    this.places.push(
      { name: "plateau", x: 0, z: 70, up: 26, yaw: 0, pitch: -0.3, drive: { x: 0, z: 24, yaw: 0 } },
      { name: "frozen lake", x: lake.x * 0.9, z: lake.z * 0.9 + 40, up: 18, yaw: face(lake.x, lake.z + 40) + 180, pitch: -0.2 },
      { name: "highest peak", x: peak.x * 0.85, z: peak.z * 0.85, up: 40, yaw: face(peak.x, peak.z), pitch: -0.1 },
      { name: "pine forest", x: forest.x, z: forest.z, up: 6, yaw: 30, pitch: -0.05 },
      { name: "the rim", x: 0, z: 520, up: 90, yaw: 180, pitch: -0.25 },
    );
  }

  private goTo(p: Place) {
    this.pos.set(p.x, this.terrain.heightAt(p.x, p.z) + p.up, p.z);
    this.yaw = (p.yaw * Math.PI) / 180;
    this.pitch = p.pitch;
    if (this.control === "drive") {
      // Put the truck there instead, with the same heading, and let the camera catch up at once.
      const d = p.drive ?? { x: p.x, z: p.z, yaw: this.yaw };
      this.convoy.reset(d.x, d.z, d.yaw);
      this.syncRigs();
      this.snapCam = true;
    }
  }

  // ------------------------------------------------------------------ input

  private bind(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Minus" || e.code === "Equal") this.setSoldiers(this.convoy.soldiers + (e.code === "Equal" ? 1 : -1) * (e.shiftKey ? 1 : CONVOY.perTruck));
      else if (e.code === "KeyV") this.toggleControl();
      else if (e.code === "KeyO") this.goToOutpost();
      else if (e.code === "KeyK") this.clearNearest();
      else if (e.code === "KeyC" && this.control === "drive") this.camMode = (this.camMode + 1) % 3;
      else if (e.code === "KeyR" && this.control === "drive") {
        this.convoy.reset(0, 24, 0);
        this.syncRigs();
        this.snapCam = true;
      } else if (e.code === "KeyF" && this.control === "fly") this.mode = this.mode === "fly" ? "walk" : "fly";
      else if (e.code === "KeyP") this.setOverlay(!this.showOverlay);
      else if (/^Digit[1-5]$/.test(e.code)) {
        const p = this.places[Number(e.code.slice(5)) - 1];
        if (p) this.goTo(p);
      }
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
    canvas.addEventListener("click", () => {
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    });
    window.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement !== canvas) return;
      if (this.control === "drive") {
        // Look around the truck; the view drifts back behind it when the mouse is still.
        const lim = this.camMode === 1 ? 2.2 : Math.PI;
        this.yawOff = clamp(this.yawOff - e.movementX * 0.0022, -lim, lim);
        this.pitchOff = clamp(this.pitchOff - e.movementY * 0.0022, -0.6, 0.9);
        this.lastLook = this.time;
        return;
      }
      this.yaw -= e.movementX * 0.0022;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022, -1.5, 1.5);
    });
    window.addEventListener(
      "wheel",
      (e) => {
        const k = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        if (this.control === "drive") this.zoom = clamp(this.zoom / k, 0.45, 4);
        else this.speed = clamp(this.speed * k, 4, 400);
      },
      { passive: true },
    );
  }

  private toggleControl() {
    if (this.control === "drive") {
      // Fly: start from where the camera is now.
      this.control = "fly";
      this.fov = 66;
      this.camera.fov = 66;
      this.camera.updateProjectionMatrix();
      this.pos.copy(this.camera.position);
      this.pitch = this.camera.rotation.x;
      this.yaw = this.camera.rotation.y;
    } else {
      this.control = "drive";
      this.snapCam = true;
    }
  }

  private setOverlay(on: boolean) {
    this.showOverlay = on;
    this.overlay.style.display = on ? "block" : "none";
  }

  // ------------------------------------------------------------------ frame

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(real, 0.1);
    this.time += dt;
    this.stepTruck(dt);
    this.poseTruck(dt);
    this.syncOutposts();
    if (this.control === "drive") this.driveCamera(dt);
    else {
      this.move(dt);
      this.updateCamera();
    }
    const t = this.terrain;
    this.hud.shown = t.cull(this.pos.x, this.pos.z, VIEW_RANGE.fogFar + 20);
    this.weather.update(this.time);
    this.sky.setTime(this.time);
    const r = this.stage.renderer;
    r.info.reset();
    r.render(this.stage.scene, this.camera);
    this.measure(real);
    this.updateOverlay();
  };

  /** Pedals and wheel from the keyboard or a gamepad. */
  private readDriveInput(): TruckInput {
    const k = this.keys;
    const key = (...codes: string[]) => codes.some((c) => k.has(c));
    let throttle = (key("KeyW", "ArrowUp") ? 1 : 0) - (key("KeyS", "ArrowDown") ? 1 : 0);
    let steer = (key("KeyD", "ArrowRight") ? 1 : 0) - (key("KeyA", "ArrowLeft") ? 1 : 0);
    let handbrake = key("Space");
    const pad = navigator.getGamepads?.().find((g) => g?.connected);
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
      steer = steer || dz(pad.axes[0] ?? 0);
      throttle = throttle || (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
      handbrake = handbrake || !!pad.buttons[0]?.pressed;
      const y = !!pad.buttons[3]?.pressed;
      if (y && !this.pad.camHeld) this.camMode = (this.camMode + 1) % 3;
      this.pad.camHeld = y;
    }
    // Only the truck when it is being driven.
    if (this.control !== "drive") return { throttle: 0, steer: 0, handbrake: false };
    return { throttle, steer, handbrake };
  }

  /** Run the truck on a fixed 60 Hz step, whatever the frame rate. */
  private stepTruck(dt: number) {
    const STEP = 1 / 60;
    this.acc = Math.min(this.acc + dt, 0.25);
    const inp = this.readDriveInput();
    while (this.acc >= STEP) {
      this.convoy.step(STEP, inp, this.env);
      this.outposts.step(STEP);
      this.acc -= STEP;
    }
  }

  /** Make one drawn model per truck in the convoy (added to or taken from the scene as the soldier count changes). */
  private syncRigs() {
    const scene = this.stage.scene;
    const want = this.convoy.trucks;
    while (this.rigs.length < want) {
      const view = createTruckView();
      scene.add(view.root);
      this.rigs.push({ view, y: 0, pitch: 0, roll: 0, spin: 0 });
    }
    while (this.rigs.length > want) this.rigs.pop()!.view.root.removeFromParent();
    // New trucks start flat on the ground where they are.
    this.convoy.all().forEach((tr, i) => {
      const r = this.rigs[i];
      if (r.y === 0 && r.pitch === 0) r.y = this.terrain.heightAt(tr.s.x, tr.s.z);
    });
  }

  /** Change how many soldiers are on patrol: one truck for every ten. */
  setSoldiers(n: number) {
    this.convoy.setSoldiers(Math.max(0, n));
    this.syncRigs();
  }

  /** Put every truck model where the sim says, resting on the ground at each wheel, leaning with its weight. */
  private poseTruck(dt: number) {
    const k = Math.min(1, dt * 8);
    const cam = this.camera.position;
    this.convoy.all().forEach((tr, idx) => {
      const rig = this.rigs[idx];
      const v = rig.view;
      const s = tr.s;
      const { fx, fz, rx, rz } = tr.dirs();
      // Far away: the cheap model, no wheel work.
      const near = (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2 < 55 * 55;
      v.setNear(near);
      const h: number[] = [];
      for (const [lx, lz] of WHEEL_POS) h.push(this.terrain.heightAt(s.x + rx * lx - fx * lz, s.z + rz * lx - fz * lz));
      const front = (h[0] + h[1]) / 2;
      const rear = (h[2] + h[3]) / 2;
      const left = (h[0] + h[2]) / 2;
      const right = (h[1] + h[3]) / 2;
      // The ground's slope under the wheels, then the weight shift: nose dives under braking, leans out in a turn.
      const pitch = Math.atan2(front - rear, TRUCK.wheelbase) + clamp(tr.accelLong * 0.011, -0.07, 0.07);
      const roll = Math.atan2(right - left, TRUCK.track) - clamp(tr.accelLat * 0.011, -0.08, 0.08);
      rig.y += ((front + rear) / 2 - rig.y) * Math.min(1, dt * 14);
      rig.pitch += (pitch - rig.pitch) * k;
      rig.roll += (roll - rig.roll) * k;
      rig.spin -= (tr.forwardSpeed / WHEEL.radius) * dt;
      v.root.position.set(s.x, rig.y, s.z);
      v.root.rotation.set(rig.pitch, s.yaw, rig.roll);
      if (near) {
        v.steerPivots.forEach((p, i) => {
          if (i < 2) p.rotation.y = -s.steerAngle;
        });
        v.spinners.forEach((sp) => (sp.rotation.x = rig.spin));
        v.cab.visible = !(idx === 0 && this.control === "drive" && this.camMode === 1);
      }
    });
  }

  /** Chase, cab and overview cameras. They follow with some lag, which is most of what makes the truck feel heavy. */
  private driveCamera(dt: number) {
    const tr = this.truck;
    const s = tr.s;
    const c = this.camera;
    const speed = Math.abs(tr.forwardSpeed);
    if (this.time - this.lastLook > 1.4) {
      const d = Math.exp(-dt * 2.2);
      this.yawOff *= d;
      this.pitchOff *= d;
    }
    // Heading with a lag; a snap after a teleport.
    this.camYaw = this.snapCam ? s.yaw : this.camYaw + angleDiff(this.camYaw, s.yaw) * Math.min(1, dt * 2.8);
    const fovTarget = 66 + Math.min(speed, 24) * 0.35;
    this.fov += (fovTarget - this.fov) * Math.min(1, dt * 3);
    if (Math.abs(c.fov - this.fov) > 0.05) {
      c.fov = this.fov;
      c.updateProjectionMatrix();
    }
    const ground = this.truckView.root.position.y;

    if (this.camMode === 1) {
      // In the cab: the view is bolted to the body, so it rocks over bumps.
      this.truckView.root.updateMatrixWorld();
      const eye = this.truckView.root.localToWorld(new THREE.Vector3(0, 2.85, -0.3));
      const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitchOff, this.yawOff, 0, "YXZ"));
      c.position.copy(eye);
      c.quaternion.copy(this.truckView.root.quaternion).multiply(look);
      this.camPos.copy(eye);
      this.snapCam = false;
      return;
    }

    const yawTotal = this.camYaw + this.yawOff;
    const back = { x: Math.sin(yawTotal), z: Math.cos(yawTotal) };
    let want: THREE.Vector3;
    let aim: THREE.Vector3;
    if (this.camMode === 2) {
      // Look at the middle of the convoy (not just the leader), from high enough to see all of it.
      const half = Math.min(this.convoy.followers.length * CONVOY.gap * 0.5, 90);
      const H = (62 + this.convoy.followers.length * 5) * this.zoom;
      aim = new THREE.Vector3(s.x + back.x * (half - 4), ground + 1, s.z + back.z * (half - 4));
      want = new THREE.Vector3(aim.x + back.x * H * 0.5, ground + H, aim.z + back.z * H * 0.5);
    } else {
      // Close and high enough to look down over the truck behind (its roof is 3.2 m up, and it sits 10 m back).
      const dist = (7.6 + speed * 0.12) * this.zoom;
      const height = (4.6 + speed * 0.04 + this.pitchOff * 8) * Math.sqrt(this.zoom);
      want = new THREE.Vector3(s.x + back.x * dist, ground + height, s.z + back.z * dist);
      aim = new THREE.Vector3(s.x - back.x * (3 + speed * 0.2), ground + 1.9 + this.pitchOff * 2, s.z - back.z * (3 + speed * 0.2));
    }
    if (this.snapCam) this.camPos.copy(want);
    else this.camPos.lerp(want, Math.min(1, dt * (this.camMode === 2 ? 4 : 6.5)));
    this.snapCam = false;
    // Never under the snow.
    this.camPos.y = Math.max(this.camPos.y, this.terrain.heightAt(this.camPos.x, this.camPos.z) + 1.1);
    c.position.copy(this.camPos);
    c.lookAt(aim);
  }

  private move(dt: number) {
    const k = this.keys;
    const key = (...codes: string[]) => codes.some((c) => k.has(c));
    // Keyboard look for people without a mouse.
    const turn = (key("ArrowLeft") ? 1 : 0) - (key("ArrowRight") ? 1 : 0);
    const tilt = (key("ArrowUp") ? 1 : 0) - (key("ArrowDown") ? 1 : 0);
    this.yaw += turn * 1.7 * dt;
    this.pitch = clamp(this.pitch + tilt * 1.2 * dt, -1.5, 1.5);

    const fwd = (key("KeyW") ? 1 : 0) - (key("KeyS") ? 1 : 0);
    const side = (key("KeyD") ? 1 : 0) - (key("KeyA") ? 1 : 0);
    const mult = key("ShiftLeft", "ShiftRight") ? 4 : key("ControlLeft", "ControlRight") ? 0.25 : 1;
    const sp = (this.mode === "fly" ? this.speed : 7) * mult;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // Heading 0 looks toward -z. Flying also follows the pitch; walking stays level.
    const cp = this.mode === "fly" ? Math.cos(this.pitch) : 1;
    const dx = -sin * fwd * cp + cos * side;
    const dz = -cos * fwd * cp - sin * side;
    this.pos.x += dx * sp * dt;
    this.pos.z += dz * sp * dt;
    if (this.mode === "fly") {
      this.pos.y += Math.sin(this.pitch) * fwd * sp * dt;
      this.pos.y += ((key("Space", "KeyE") ? 1 : 0) - (key("KeyC", "KeyQ") ? 1 : 0)) * sp * dt;
    }
    // Stay inside the map.
    const lim = MAP.size / 2 - 6;
    this.pos.x = clamp(this.pos.x, -lim, lim);
    this.pos.z = clamp(this.pos.z, -lim, lim);
    const ground = this.terrain.heightAt(this.pos.x, this.pos.z);
    if (this.mode === "walk") this.pos.y += (ground + EYE - this.pos.y) * Math.min(1, dt * 12);
    else this.pos.y = clamp(this.pos.y, ground + 1.2, 420);
  }

  private updateCamera() {
    const c = this.camera;
    c.position.copy(this.pos);
    c.rotation.order = "YXZ";
    c.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Frame-time bookkeeping, and the same automatic resolution drop the game uses on a weak GPU. */
  private measure(real: number) {
    const h = this.hud;
    h.frames++;
    h.ms += real * 1000;
    if (h.ms >= 500) {
      h.avg = h.ms / h.frames;
      h.fps = 1000 / h.avg;
      h.frames = 0;
      h.ms = 0;
    }
    const ql = this.quality;
    if (!ql.auto || real > 0.05) return;
    ql.frames++;
    ql.ms += real * 1000;
    if (ql.frames < 90) return;
    const avg = ql.ms / ql.frames;
    ql.frames = 0;
    ql.ms = 0;
    ql.bad = avg > 19.5 ? ql.bad + 1 : 0;
    if (ql.bad >= 3 && ql.scale > 0.6) {
      ql.scale = Math.max(0.6, ql.scale - 0.15);
      ql.bad = 0;
      this.stage.resize(ql.scale);
    }
  }

  // ------------------------------------------------------------------ overlay

  private buildOverlay(ui: HTMLElement) {
    const css = document.createElement("style");
    css.textContent = `
      .mp { position:absolute; inset:0; pointer-events:none; font:600 13px/1.45 ui-monospace,Menlo,Consolas,monospace; color:#eaf2ff; }
      .mp .panel { position:absolute; left:14px; top:14px; padding:10px 12px; border-radius:10px; background:rgba(13,17,36,.72); border:1px solid rgba(191,230,255,.25); min-width:250px; white-space:pre; }
      .mp .panel b { color:#ffd166; font-weight:700; }
      .mp .hint { position:absolute; left:14px; bottom:12px; padding:6px 10px; border-radius:8px; background:rgba(13,17,36,.6); color:#bfd3f3; font-weight:500; }
      .mp .mini { position:absolute; right:14px; bottom:14px; width:176px; height:176px; border-radius:10px; border:1px solid rgba(191,230,255,.35); overflow:hidden; background:#0d1124; }
      .mp .mini canvas { width:100%; height:100%; display:block; image-rendering:pixelated; }
      .mp .mini canvas.marks { position:absolute; left:0; top:0; }
      .mp .mini i { position:absolute; width:9px; height:9px; margin:-4.5px 0 0 -4.5px; border-radius:50%; background:#ffd166; border:2px solid #14182b; }
    `;
    document.head.append(css);
    this.overlay.className = "mp";
    this.panel.className = "panel";
    this.hint.className = "hint";
    this.hint.textContent = "W/S gas·brake · A/D steer · Space handbrake · C camera · wheel zoom · click+mouse look · -/= soldiers · O go to nearest cave · K clear it · R reset · V fly · 1-5 places · P hide";
    const wrap = document.createElement("div");
    wrap.className = "mini";
    this.mini.width = 176;
    this.mini.height = 176;
    this.marks.className = "marks";
    this.marks.width = 176;
    this.marks.height = 176;
    wrap.append(this.mini, this.marks, this.miniDot);
    this.overlay.append(this.panel, this.hint, wrap);
    ui.append(this.overlay);
    this.drawMinimap();
  }

  private drawMinimap() {
    const n = 176;
    const ctx = this.mini.getContext("2d")!;
    const img = ctx.createImageData(n, n);
    const colors: Record<Biome, [number, number, number]> = {
      plateau: [247, 226, 160],
      "frozen lake": [120, 190, 235],
      lakeshore: [200, 225, 245],
      "pine forest": [47, 111, 134],
      snowfield: [236, 243, 255],
      ridge: [150, 165, 205],
      "high peaks": [120, 135, 180],
      "rim mountains": [78, 88, 135],
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1) - 0.5) * MAP.size;
        const z = (j / (n - 1) - 0.5) * MAP.size;
        const [r, g, b] = colors[this.terrain.biomeAt(x, z)];
        // A little relief shading so ridges read.
        const shade = clampShade((this.terrain.heightAt(x + 12, z + 12) - this.terrain.heightAt(x - 12, z - 12)) * 0.5);
        const k = (j * n + i) * 4;
        img.data[k] = clamp(r + shade, 0, 255);
        img.data[k + 1] = clamp(g + shade, 0, 255);
        img.data[k + 2] = clamp(b + shade, 0, 255);
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /** The caves on the minimap: a dot in each tier color, hollow while a patrol is inside, redrawn only when something changed. */
  private drawMarks() {
    if (this.marksVersion === this.outposts.version) return;
    this.marksVersion = this.outposts.version;
    const ctx = this.marks.getContext("2d")!;
    const n = this.marks.width;
    ctx.clearRect(0, 0, n, n);
    for (const o of this.outposts.list) {
      const x = (o.x / MAP.size + 0.5) * n;
      const y = (o.z / MAP.size + 0.5) * n;
      ctx.beginPath();
      ctx.arc(x, y, o.state === "rising" || o.state === "sinking" ? 2.5 : 4, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#14182b";
      ctx.stroke();
      ctx.fillStyle = tierCss(o.tier);
      if (o.state === "claimed") {
        ctx.strokeStyle = tierCss(o.tier);
        ctx.stroke();
      } else ctx.fill();
    }
  }

  private updateOverlay() {
    if (!this.showOverlay) return;
    this.drawMarks();
    const p = this.control === "drive" ? this.truckView.root.position : this.pos;
    const t = this.terrain;
    const yawNow = this.control === "drive" ? this.truck.s.yaw : this.yaw;
    const heading = ((((-yawNow * 180) / Math.PI) % 360) + 360) % 360;
    const info = this.stage.renderer.info.render;
    const h = this.hud;
    this.panel.textContent =
      `WHITEOUT MAP · seed ${t.seed}\n` +
      `fps ${h.fps.toFixed(0).padStart(3)}  (${h.avg.toFixed(1)} ms)  res ${(this.quality.scale * 100).toFixed(0)}%\n` +
      `calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k  chunks ${h.shown}/${(MAP.size / MAP.chunk) ** 2}\n` +
      `x ${p.x.toFixed(0)}  y ${p.y.toFixed(0)}  z ${p.z.toFixed(0)}  hdg ${heading.toFixed(0)}°\n` +
      `${t.biomeAt(p.x, p.z)} · ground ${t.heightAt(p.x, p.z).toFixed(0)} m\n` +
      (this.control === "drive"
        ? `truck ${(Math.abs(this.truck.forwardSpeed) * 3.6).toFixed(0)} km/h${this.truck.forwardSpeed < -0.5 ? " R" : ""}  grip ${(this.truck.grip * 100).toFixed(0)}%  slide ${this.truck.slideSpeed.toFixed(1)}\n` +
          `soldiers ${this.convoy.soldiers} (- / = to change) · ${this.convoy.trucks} truck${this.convoy.trucks === 1 ? "" : "s"}  camera ${["chase", "cab", "overview"][this.camMode]}`
        : `${this.mode} · speed ${this.speed.toFixed(0)} m/s`) +
      this.outpostLine();
    const k = this.mini.parentElement!.clientWidth || 176;
    this.miniDot.style.left = `${((p.x / MAP.size + 0.5) * k).toFixed(1)}px`;
    this.miniDot.style.top = `${((p.z / MAP.size + 0.5) * k).toFixed(1)}px`;
  }

  private outpostLine(): string {
    const list = this.outposts.list;
    const n = this.outposts.nearest(this.truck.s.x, this.truck.s.z);
    const open = list.filter((o) => o.state === "open").length;
    return `\ncaves ${list.length} (${open} open)` + (n ? ` · nearest tier ${n.outpost.tier} ${n.outpost.state} ${n.dist.toFixed(0)} m` : "");
  }

  // ------------------------------------------------------------------ test hooks (window.map)

  /**
   * Test hook: run a fresh outpost spawner on this map (own seed, count) through a script, and report what it did.
   * `steps` is a list of [seconds to run, how many open outposts to clear first]. Cleared ones are the lowest ids.
   */
  outpostsRun(seed: number, count: number, steps: [number, number][] = []) {
    const op = new Outposts(this.outpostWorld(), seed, count);
    const snap = () => op.list.map((o) => ({ id: o.id, x: +o.x.toFixed(2), z: +o.z.toFixed(2), yaw: +o.yaw.toFixed(3), tier: o.tier, state: o.state }));
    const first = snap();
    const log: { t: number; n: number; states: string }[] = [];
    let t = 0;
    for (const [secs, clearN] of steps) {
      const open = op.list.filter((o) => o.state === "open").sort((a, b) => a.id - b.id);
      for (let i = 0; i < clearN && i < open.length; i++) op.clear(open[i].id);
      for (let i = 0; i < Math.round(secs * 60); i++) op.step(1 / 60);
      t += secs;
      log.push({ t, n: op.list.length, states: op.list.map((o) => o.state[0]).join("") });
    }
    // Check every outpost against the real land, from outside the spawner's own code.
    const bad: string[] = [];
    const sol: number[] = [];
    for (const o of op.list) {
      sol.length = 0;
      this.terrain.solidsNear(o.x, o.z, OUTPOST.clearRadius, sol);
      if (sol.length) bad.push(`#${o.id} has ${sol.length / 3} trees/rocks within ${OUTPOST.clearRadius} m`);
      if (this.terrain.lakeAt(o.x, o.z) > 0.01) bad.push(`#${o.id} is on a lake`);
      if (this.terrain.onRoad(o.x, o.z)) bad.push(`#${o.id} is on the convoy road`);
      if (Math.hypot(o.x, o.z) < OUTPOST.minFromBase) bad.push(`#${o.id} is ${Math.hypot(o.x, o.z).toFixed(0)} m from the base`);
      if (this.terrain.edgeAt(o.x, o.z) < OUTPOST.minFromRim) bad.push(`#${o.id} is near the rim`);
    }
    let closest = Infinity;
    for (let i = 0; i < op.list.length; i++) for (let j = i + 1; j < op.list.length; j++) closest = Math.min(closest, Math.hypot(op.list[i].x - op.list[j].x, op.list[i].z - op.list[j].z));
    return { first, last: snap(), log, bad, closest, version: op.version };
  }


  /** Put the camera (or, when driving, the truck) somewhere: meters for x / z / up (height above ground), degrees for yaw / pitch. */
  tp(x: number, z: number, up = 30, yawDeg = 0, pitchDeg = -15) {
    this.goTo({ name: "tp", x, z, up, yaw: yawDeg, pitch: (pitchDeg * Math.PI) / 180 });
  }

  info() {
    const r = this.stage.renderer.info;
    return {
      fps: this.hud.fps,
      ms: this.hud.avg,
      calls: r.render.calls,
      tris: r.render.triangles,
      chunksShown: this.hud.shown,
      caves: this.outposts.list.length,
      cavesDrawn: this.outpostViews.size,
      seed: this.terrain.seed,
      trees: this.terrain.stats.trees,
      rocks: this.terrain.stats.rocks,
      spires: this.terrain.stats.spires,
      verts: this.terrain.stats.verts,
      buildMs: this.terrain.buildMs,
      timing: this.terrain.timing,
      pos: this.control === "drive" ? { x: this.truck.s.x, y: this.truckView.root.position.y, z: this.truck.s.z } : { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      control: this.control,
      soldiers: this.convoy.soldiers,
      trucks: this.convoy.trucks,
      cam: this.camMode,
      truck: { speed: this.truck.forwardSpeed, slide: this.truck.slideSpeed, yaw: this.truck.s.yaw, grip: this.truck.grip, hit: this.truck.hit, t: this.truck.s.t },
      mode: this.mode,
      res: this.quality.scale,
    };
  }

  /**
   * Test hook: drive a fresh truck for `seconds` without drawing and report where it ended. `env` is the real map,
   * or a flat plain / ramp with a chosen grip and solid circles ([x, z, radius, ...]), so the physics can be tested alone.
   */
  simulate(
    o: { x?: number; z?: number; yawDeg?: number; speed?: number; env?: "map" | { grip?: number; slope?: number; solids?: number[] } },
    input: TruckInput | ((t: number, tr: Truck) => TruckInput),
    seconds: number,
  ) {
    const e = o.env ?? "map";
    const env: TruckEnv =
      e === "map"
        ? this.env
        : {
            heightAt: (x) => (e.slope ?? 0) * x,
            gripAt: () => e.grip ?? 0.55,
            limit: 1e6,
            obstacles: (x, z, r, out) => {
              const sol = e.solids ?? [];
              for (let i = 0; i < sol.length; i += 3) {
                const dx = sol[i] - x;
                const dz = sol[i + 1] - z;
                const rr = sol[i + 2] + r;
                if (dx * dx + dz * dz < rr * rr) out.push(sol[i], sol[i + 1], sol[i + 2]);
              }
            },
          };
    const tr = new Truck();
    tr.reset(o.x ?? 0, o.z ?? 0, ((o.yawDeg ?? 0) * Math.PI) / 180, o.speed ?? 0);
    const x0 = tr.s.x;
    const z0 = tr.s.z;
    let path = 0;
    let hit = 0;
    let top = 0;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      const px = tr.s.x;
      const pz = tr.s.z;
      tr.step(1 / 60, typeof input === "function" ? input(tr.s.t, tr) : input, env);
      path += Math.hypot(tr.s.x - px, tr.s.z - pz);
      hit = Math.max(hit, tr.hit);
      top = Math.max(top, Math.abs(tr.forwardSpeed));
    }
    const s = tr.s;
    return { x: s.x, z: s.z, yaw: s.yaw, speed: tr.forwardSpeed, slide: tr.slideSpeed, yawRate: s.yawRate, hit, top, path, dx: s.x - x0, dz: s.z - z0, t: s.t };
  }

  /**
   * Test hook: drive a fresh convoy for `seconds` without drawing, and report how well the followers kept their places.
   * Measured after `warmup` seconds: the worst distance from a slot, the worst distance from the leader's path, and the
   * closest two neighbours came after `settle` seconds (centre to centre; the start can have trucks pushed out of trees).
   */
  simulateConvoy(
    o: { soldiers: number; x?: number; z?: number; yawDeg?: number; speed?: number; warmup?: number; settle?: number; env?: "map" | { grip?: number } },
    input: (t: number, tr: Truck) => TruckInput,
    seconds: number,
  ) {
    const e = o.env ?? "map";
    const env: TruckEnv =
      e === "map" ? this.env : { heightAt: () => 0, gripAt: () => e.grip ?? 0.55, limit: 1e6, obstacles: () => {} };
    const cv = new Convoy();
    cv.reset(o.x ?? 0, o.z ?? 0, ((o.yawDeg ?? 0) * Math.PI) / 180, o.soldiers, o.speed ?? 0);
    const warm = o.warmup ?? 6;
    let gap = 0;
    let off = 0;
    let minSep = Infinity;
    let minAt = "";
    let minCircle = Infinity;
    const samples: string[] = [];
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      cv.step(1 / 60, input(cv.lead.s.t, cv.lead), env);
      if (i % 120 === 0 && cv.followers.length) samples.push(`t${cv.lead.s.t.toFixed(0)} lead ${cv.lead.forwardSpeed.toFixed(1)} m/s; followers (gap error m / speed m/s / off path m): ` + cv.followers.map((f, k) => `${cv.gapError(k + 1).toFixed(0)}/${f.forwardSpeed.toFixed(0)}/${cv.crossTrack(k + 1).toFixed(0)}`).join("  "));
      const all = cv.all();
      if (cv.lead.s.t >= (o.settle ?? 0)) {
        for (let k = 1; k < all.length; k++) {
          const d = Math.hypot(all[k].s.x - all[k - 1].s.x, all[k].s.z - all[k - 1].s.z);
          // The closest two collision circles of neighbouring trucks (they should never sink into each other).
          for (const oa of TRUCK.circles) {
            for (const ob of TRUCK.circles) {
              const ax = all[k - 1].s.x - Math.sin(all[k - 1].s.yaw) * oa;
              const az = all[k - 1].s.z - Math.cos(all[k - 1].s.yaw) * oa;
              const bx = all[k].s.x - Math.sin(all[k].s.yaw) * ob;
              const bz = all[k].s.z - Math.cos(all[k].s.yaw) * ob;
              minCircle = Math.min(minCircle, Math.hypot(ax - bx, az - bz));
            }
          }
          if (d < minSep) {
            minSep = d;
            minAt = `t${cv.lead.s.t.toFixed(1)} pair ${k - 1}-${k} at ${all[k].s.x.toFixed(0)},${all[k].s.z.toFixed(0)} speeds ${all[k - 1].forwardSpeed.toFixed(1)}/${all[k].forwardSpeed.toFixed(1)}`;
          }
        }
      }
      if (cv.lead.s.t > warm) {
        for (let k = 1; k < all.length; k++) {
          gap = Math.max(gap, Math.abs(cv.gapError(k)));
          off = Math.max(off, cv.crossTrack(k));
        }
      }
    }
    const all = cv.all();
    return {
      trucks: all.length,
      gap,
      off,
      minSep,
      finite: all.every((t) => Number.isFinite(t.s.x) && Number.isFinite(t.s.z) && Number.isFinite(t.s.yaw)),
      lastBehind: all.length > 1 ? Math.hypot(all[all.length - 1].s.x - cv.lead.s.x, all[all.length - 1].s.z - cv.lead.s.z) : 0,
      state: JSON.stringify(all.map((t) => [t.s.x, t.s.z, t.s.yaw])),
      samples,
      minAt,
      minCircle,
    };
  }

  clean(on: boolean) {
    this.shotMode = on;
    this.setOverlay(!on);
  }
}

function clampShade(v: number) {
  return Math.max(-30, Math.min(30, v));
}

// ?map: the overworld on its own. A free-fly camera over the terrain, with a debug overlay (fps, position,
// biome, minimap), so the map can be looked at and tested before the truck, convoy and outposts exist.
//
// Controls: click the view to capture the mouse, WASD move, Space / E up, C / Q down, Shift fast, Ctrl slow,
// mouse wheel changes speed, arrow keys look (touchpad), F fly / walk, 1-5 jump to a place, P hides the overlay.

import * as THREE from "three";
import { fitStage } from "../core/fit";
import { clamp } from "../core/math";
import { createStage, type Stage } from "../render/stage";
import { createSky } from "../world/level-sky";
import { createWeather } from "../world/level-weather";
import { MAP, Terrain, type Biome } from "./Terrain";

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
}

export class MapView {
  ready = false;
  readonly stage: Stage;
  readonly terrain: Terrain;
  readonly camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.2, VIEW_RANGE.far);
  readonly places: Place[] = [];

  private mode: "fly" | "walk" = "fly";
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

    this.findPlaces();
    this.overlay = document.createElement("div");
    this.panel = document.createElement("div");
    this.hint = document.createElement("div");
    this.mini = document.createElement("canvas");
    this.miniDot = document.createElement("div");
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
      { name: "plateau", x: 0, z: 70, up: 26, yaw: 0, pitch: -0.3 },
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
  }

  // ------------------------------------------------------------------ input

  private bind(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "KeyF") this.mode = this.mode === "fly" ? "walk" : "fly";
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
      this.yaw -= e.movementX * 0.0022;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022, -1.5, 1.5);
    });
    window.addEventListener(
      "wheel",
      (e) => {
        this.speed = clamp(this.speed * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 4, 400);
      },
      { passive: true },
    );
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
    this.move(dt);
    this.updateCamera();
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
      .mp .mini i { position:absolute; width:9px; height:9px; margin:-4.5px 0 0 -4.5px; border-radius:50%; background:#ffd166; border:2px solid #14182b; }
    `;
    document.head.append(css);
    this.overlay.className = "mp";
    this.panel.className = "panel";
    this.hint.className = "hint";
    this.hint.textContent = "click to look · WASD move · Space/E up · C/Q down · Shift fast · wheel speed · F walk · 1-5 places · P hide";
    const wrap = document.createElement("div");
    wrap.className = "mini";
    this.mini.width = 176;
    this.mini.height = 176;
    wrap.append(this.mini, this.miniDot);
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

  private updateOverlay() {
    if (!this.showOverlay) return;
    const p = this.pos;
    const t = this.terrain;
    const heading = ((((-this.yaw * 180) / Math.PI) % 360) + 360) % 360;
    const info = this.stage.renderer.info.render;
    const h = this.hud;
    this.panel.textContent =
      `WHITEOUT MAP · seed ${t.seed}\n` +
      `fps ${h.fps.toFixed(0).padStart(3)}  (${h.avg.toFixed(1)} ms)  res ${(this.quality.scale * 100).toFixed(0)}%\n` +
      `calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k  chunks ${h.shown}/${(MAP.size / MAP.chunk) ** 2}\n` +
      `x ${p.x.toFixed(0)}  y ${p.y.toFixed(0)}  z ${p.z.toFixed(0)}  hdg ${heading.toFixed(0)}°\n` +
      `${t.biomeAt(p.x, p.z)} · ground ${t.heightAt(p.x, p.z).toFixed(0)} m\n` +
      `${this.mode} · speed ${this.speed.toFixed(0)} m/s`;
    const k = this.mini.parentElement!.clientWidth || 176;
    this.miniDot.style.left = `${((p.x / MAP.size + 0.5) * k).toFixed(1)}px`;
    this.miniDot.style.top = `${((p.z / MAP.size + 0.5) * k).toFixed(1)}px`;
  }

  // ------------------------------------------------------------------ test hooks (window.map)

  /** Put the camera somewhere: meters for x / z / up (height above ground), degrees for yaw / pitch. */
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
      seed: this.terrain.seed,
      trees: this.terrain.stats.trees,
      rocks: this.terrain.stats.rocks,
      spires: this.terrain.stats.spires,
      verts: this.terrain.stats.verts,
      buildMs: this.terrain.buildMs,
      timing: this.terrain.timing,
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      mode: this.mode,
      res: this.quality.scale,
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

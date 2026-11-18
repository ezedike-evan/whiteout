// Dev tool (not part of the shipped game): look at models, poses and the level on their own.
//
//   /viewer.html?m=lofi                       one model, first preset
//   /viewer.html?m=lofi&pose=run&time=0.3     a named pose at a time
//   /viewer.html?m=lofi&sheet                 every preset in a labelled grid (cols=6, from=0, count=...)
//   /viewer.html?m=lofi&strip=run&n=8&dt=0.05 one pose at n moments, left to right
//   /viewer.html?m=lofi,cub,imp               line-up, to compare sizes
//   /viewer.html?level                        the mountain pass instead of the flat test floor
//   camera: az (deg, 0 = front), el (deg), dist (m), ty (target height), fov; &play animates
//
// Scripts drive it through window.viewer (see the bottom of this file).

import "@fontsource/lilita-one";
import * as THREE from "three";
import { CAM, SKY } from "./config";
import { placeModel, type Demo, type Model } from "./render/models/types";
import { createStage } from "./render/stage";

interface LevelLike {
  root: THREE.Object3D;
  update(dt: number, time: number, camera: THREE.Camera): void;
}

interface Item {
  name: string;
  demo: Demo<any>;
  model: Model<any>;
  view: any;
  preset: string;
  /** Animation time this item has been advanced to. */
  time: number;
  /** Time this item should show (strip mode offsets it). */
  offset: number;
  cell: THREE.Vector3;
  label: HTMLElement | null;
}

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) && q.get(k) !== "" ? Number(q.get(k)) : d);

// Files are imported by URL at run time (not through import.meta.glob), so a model file created
// while the dev server is running is found without restarting it.
const load = <T>(path: string) => import(/* @vite-ignore */ `/src/${path}.ts?t=${Date.now()}`) as Promise<T>;

const canvas = document.getElementById("view") as HTMLCanvasElement;
const labels = document.getElementById("labels") as HTMLElement;
const info = document.getElementById("info") as HTMLElement;
const stage = createStage(canvas);
const { scene, renderer } = stage;
const camera = new THREE.PerspectiveCamera(num("fov", 40), 16 / 9, CAM.near, CAM.far);
scene.add(camera);

const items: Item[] = [];
let level: LevelLike | null = null;
let clock = 0;
const errors: string[] = [];
window.addEventListener("error", (e) => errors.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));

function testFloor() {
  scene.fog = null;
  scene.background = new THREE.Color(SKY.fog);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x4a5c94 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
}

function blob(x: number, z: number, r: number) {
  const d = new THREE.Mesh(
    new THREE.CircleGeometry(r, 24),
    new THREE.MeshBasicMaterial({ color: 0x0d1124, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  d.rotation.x = -Math.PI / 2;
  d.position.set(x, 0.01, z);
  scene.add(d);
}

async function loadDemo(name: string): Promise<Demo<any>> {
  let mod: { demo?: () => Demo<any> };
  try {
    mod = await load<{ demo?: () => Demo<any> }>(`render/models/${name}`);
  } catch (err) {
    throw new Error(`viewer: could not load src/render/models/${name}.ts (${String((err as Error)?.message ?? err)})`);
  }
  if (!mod.demo) throw new Error(`viewer: ${name}.ts has no demo() export`);
  return mod.demo();
}

function addItem(name: string, demo: Demo<any>, preset: string, cell: THREE.Vector3, offset: number, labelText: string | null) {
  const model = demo.create();
  const view = demo.view();
  if (demo.camera) camera.add(model.root);
  else {
    scene.add(model.root);
    blob(cell.x, cell.z, Math.max(0.25, demo.size * 0.22));
  }
  let label: HTMLElement | null = null;
  if (labelText) {
    label = document.createElement("div");
    label.className = "lbl";
    label.textContent = labelText;
    labels.appendChild(label);
  }
  items.push({ name, demo, model, view, preset, time: 0, offset, cell, label });
}

/** Step an item's pose forward to `to` seconds in sim-sized steps, so smoothing inside models settles. */
function advance(it: Item, to: number) {
  const fn = it.demo.presets[it.preset];
  if (!fn) throw new Error(`viewer: ${it.name} has no preset "${it.preset}"`);
  if (to < it.time) {
    it.time = 0;
    it.view = it.demo.view();
  }
  const STEP = 1 / 60;
  let guard = 0;
  do {
    const dt = Math.min(STEP, Math.max(0, to - it.time));
    it.time += dt;
    fn(it.view, it.time);
    it.model.update(it.view, dt, it.time);
    if (dt <= 0) break;
  } while (it.time < to - 1e-6 && ++guard < 6000);
  if (!it.demo.camera) placeModel(it.model.root, it.cell.x, it.view.y ?? 0, it.cell.z, it.view.heading ?? Math.PI / 2);
}

const target = new THREE.Vector3();
function setCam(az: number, el: number, dist: number, ty?: number, tx?: number, tz?: number) {
  if (tx !== undefined) target.x = tx;
  if (ty !== undefined) target.y = ty;
  if (tz !== undefined) target.z = tz;
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  camera.position.set(target.x + Math.sin(a) * Math.cos(e) * dist, target.y + Math.sin(e) * dist, target.z + Math.cos(a) * Math.cos(e) * dist);
  camera.lookAt(target);
}

function look(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
  camera.position.set(px, py, pz);
  target.set(tx, ty, tz);
  camera.lookAt(target);
}

const v = new THREE.Vector3();
function frame() {
  renderer.info.reset();
  level?.update(0, clock, camera);
  renderer.render(scene, camera);
  for (const it of items) {
    if (!it.label) continue;
    v.set(it.cell.x, -0.05, it.cell.z + it.demo.size * 0.3).project(camera);
    it.label.style.left = `${(v.x * 0.5 + 0.5) * 1280}px`;
    it.label.style.top = `${(-v.y * 0.5 + 0.5) * 720}px`;
  }
  const r = renderer.info.render;
  info.textContent = `calls ${r.calls}  tris ${r.triangles}${errors.length ? `\nERR ${errors[0]}` : ""}`;
}

function setTime(t: number) {
  clock = t;
  for (const it of items) advance(it, t + it.offset);
}

async function boot() {
  await document.fonts.load('16px "Lilita One"').catch(() => {});
  const wantLevel = q.has("level");
  if (wantLevel) {
    const mod = await load<{ createLevel?: () => LevelLike }>("world/level");
    if (!mod.createLevel) throw new Error("viewer: level.ts has no createLevel() export");
    level = mod.createLevel();
    scene.add(level.root);
  } else testFloor();

  const names = (q.get("m") ?? "").split(",").filter(Boolean);
  const origin = wantLevel ? new THREE.Vector3(22.5, 0, 15.3) : new THREE.Vector3();
  let width = 4;
  let height = 2;
  let depth = 0;

  if (names.length === 1 && (q.has("sheet") || q.has("strip"))) {
    const demo = await loadDemo(names[0]);
    const all = Object.keys(demo.presets);
    const strip = q.get("strip");
    const n = strip ? num("n", 8) : 0;
    const list = strip ? Array.from({ length: n }, () => strip) : all.slice(num("from", 0), num("from", 0) + num("count", all.length));
    const cols = Math.min(list.length, strip ? n : num("cols", 6));
    const rows = Math.ceil(list.length / cols);
    const gap = demo.size * num("gap", 1.45);
    list.forEach((preset, i) => {
      const cx = (i % cols) - (cols - 1) / 2;
      const cz = Math.floor(i / cols) - (rows - 1) / 2;
      const cell = new THREE.Vector3(origin.x + cx * gap, 0, origin.z + cz * gap * 1.25);
      const off = strip ? i * num("dt", 0.05) : 0;
      addItem(names[0], demo, preset, cell, off, strip ? `${preset} +${off.toFixed(2)}s` : preset);
    });
    width = cols * gap;
    depth = (rows - 1) * gap * 1.25;
    height = demo.size;
  } else if (names.length) {
    const demos = await Promise.all(names.map(loadDemo));
    const total = demos.reduce((s, d) => s + d.size * 1.3, 0);
    let x = -total / 2;
    demos.forEach((demo, i) => {
      const w = demo.size * 1.3;
      const preset = q.get("pose") ?? Object.keys(demo.presets)[0];
      addItem(names[i], demo, preset, new THREE.Vector3(origin.x + x + w / 2, 0, origin.z), 0, names.length > 1 ? names[i] : null);
      x += w;
      height = Math.max(height, demo.size);
    });
    width = Math.max(total, height * 1.2);
  }

  // Frame everything, unless the URL says otherwise.
  const hfov = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * (16 / 9));
  const fitW = (width / 2 / Math.tan(hfov / 2)) * 1.12;
  const fitH = ((height * 1.25 + depth * 0.6) / 2 / Math.tan((camera.fov * Math.PI) / 360)) * 1.12;
  target.set(origin.x, height * 0.5, origin.z);
  if (wantLevel && !names.length) look(22.5, 16, 44, 22.5, 0, 11);
  else setCam(num("az", 20), num("el", depth > 0 ? 22 : 12), num("dist", Math.max(fitW, fitH) + depth * 0.5), num("ty", height * 0.5));

  const cam1 = items.find((it) => it.demo.camera);
  if (cam1) {
    scene.fog = null;
    look(0, CAM.eye, 0, 0, CAM.eye - 0.12, -6);
    camera.fov = CAM.fov;
    camera.updateProjectionMatrix();
  }

  setTime(num("time", 0.5));
  frame();

  const play = q.has("play");
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (api.playing) setTime(clock + dt * api.speed);
    frame();
    requestAnimationFrame(loop);
  };
  api.playing = play;
  requestAnimationFrame(loop);
  api.ready = true;
}

const api = {
  THREE,
  scene,
  camera,
  renderer,
  stage,
  items,
  errors,
  ready: false,
  playing: false,
  speed: 1,
  /** Orbit the camera: azimuth / elevation in degrees, distance in meters, optional target. */
  setCam,
  /** Free camera: position and look-at point. */
  look,
  /** Jump every item to animation time `t` (seconds). */
  setTime,
  /** Change the pose of item `i` (default 0) and restart it at time `t`. */
  setPose(preset: string, t = 0.5, i = 0) {
    const it = items[i];
    it.preset = preset;
    it.time = 0;
    it.view = it.demo.view();
    advance(it, t);
    frame();
  },
  /** Render one frame now. */
  frame,
  /** Draw calls / triangles of the last frame. */
  info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  get level() {
    return level;
  },
};
(window as unknown as { viewer: typeof api }).viewer = api;

boot().catch((err) => {
  console.error(err);
  errors.push(String(err?.message ?? err));
  info.textContent = `ERR ${String(err?.message ?? err)}`;
  api.ready = true;
});

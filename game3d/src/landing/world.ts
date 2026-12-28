// The landing page's world: one snow country seen side on, four places along it, the camera gliding sideways from
// one to the next. Everything that moves is a model from the game.

import * as THREE from "three";
import { createStage } from "../render/stage";
import { createLevel } from "../world/level";
import { placeModel, type Demo } from "../render/models/types";
import { demo as lofiDemo } from "../render/models/lofi";
import { demo as cubDemo } from "../render/models/cub";
import { demo as bossDemo } from "../render/models/rimejaw";
import { demo as impDemo } from "../render/models/imp";
import { demo as bruteDemo } from "../render/models/brute";
import { demo as cinderDemo } from "../render/models/cinder";
import { createTruckView } from "../map/TruckModel";
import { PIECES, type PieceKind } from "../map/SceneryParts";
import { arrowParts, bowParts, SHOULDER, soldierParts } from "../render/BowmenRender";
import { G, InstancedProp, OUTLINE, staticMesh, toonMat, type StaticPart } from "../render/toon";
import { CINE } from "../render/look";
import { ARENA } from "../config";

export interface World {
  go(place: number): void;
  readonly at: number;
}

/**
 * Build the world on `canvas` and run it. The panels, buttons and gestures that move it are found under `root`
 * (see page.ts). Throws when the browser cannot draw it.
 */
export function startWorld(root: HTMLElement, canvas: HTMLCanvasElement): World {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stage = createStage(canvas);
  const { scene, renderer } = stage;
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 500);
  (scene.fog as THREE.Fog).near = 24;
  (scene.fog as THREE.Fog).far = 130;

  const portrait = () => innerWidth / innerHeight < 0.9;
  const CX = ARENA.w / 2;
  const GAP = 70;

  // ---------------------------------------------------------------- the land

  const level = createLevel();
  level.setGateBurst(1);
  scene.add(level.root);
  const mountains = level.root.getObjectByName("level-backdrop");

  const snowfield = new THREE.Mesh(new THREE.PlaneGeometry(GAP * 6, 180, CINE ? 210 : 1, CINE ? 90 : 1), CINE ? toonMat({ color: 0xd6dcec, surface: "snow" }) : new THREE.MeshBasicMaterial({ color: 0x4d5f98 }));
  if (CINE) {
    // Real drifts: level where people stand, rolling behind them, nothing under the cave.
    const at = snowfield.geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i) + GAP * 1.8, z = -at.getY(i);
      const back = Math.min(1, Math.max(0, (-z - 5) / 16)), out = Math.min(1, Math.max(0, (x - 40) / 14));
      at.setZ(i, back * out * (1.7 + Math.sin(x * 0.17 + z * 0.09) * 0.7 + Math.sin(x * 0.07 - z * 0.21 + 2) * 0.9));
    }
    snowfield.geometry.computeVertexNormals();
  }
  snowfield.rotation.x = -Math.PI / 2;
  snowfield.position.set(CX + GAP * 1.8, -0.04, 0);
  scene.add(snowfield);

  function place(parts: StaticPart[], x: number, z: number, turn = 0, scale = 1) {
    const mesh = staticMesh(parts, { outline: OUTLINE.prop, surface: CINE ? "snowy" : undefined });
    mesh.position.set(x, 0, z);
    mesh.rotation.y = turn;
    mesh.scale.setScalar(scale);
    scene.add(mesh);
    return mesh;
  }
  const piece = (kind: PieceKind, x: number, z: number, turn = 0, scale = 1) => place(PIECES[kind].parts(), x, z, turn, scale);
  const crystal = (x: number, z: number, h: number) =>
    place([{ geo: G.cyl(0.55, 0.75, h, 6), pos: [0, h / 2, 0], color: 0x8fc4f0, flat: true }, { geo: G.cone(0.6, 1.1, 6), pos: [0, h + 0.5, 0], color: 0xf4f8ff, flat: true }], x, z);
  const boulder = (x: number, z: number, r: number) =>
    place([{ geo: G.ico(r, 0), pos: [0, r * 0.5, 0], color: 0x5b6aa0, flat: true }, { geo: G.ico(r * 0.75, 0), pos: [0, r * 1.05, 0], scale: [1.2, 0.45, 1.2], color: 0xf4f8ff, flat: true }], x, z);

  // Patches of windblown and packed snow, so the ground is never one flat color.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const flat = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  for (const [color, n, y] of CINE ? [] : ([[0x5a6da8, 170, -0.025], [0x46578e, 130, -0.02], [0x6b7fbb, 70, -0.015]] as const)) {
    const patches = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ color }), n);
    const mm = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = 50 + rand() * (GAP * 3 + 20);
      const z = -34 + rand() * 54;
      mm.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(1 + rand() * 4.5, 1, 0.2 + rand() * 0.7));
      patches.setMatrixAt(i, mm);
    }
    scene.add(patches);
  }
  const PINE: StaticPart[] = [
    { geo: G.cyl(0.18, 0.24, 0.7, 6), pos: [0, 0.35, 0], color: 0x4a3a52 },
    { geo: G.cone(1.25, 1.9, 8), pos: [0, 1.55, 0], color: 0x2f5f78, flat: true },
    { geo: G.cone(0.95, 1.6, 8), pos: [0, 2.45, 0], color: 0x376d86, flat: true },
    { geo: G.cone(0.65, 1.3, 8), pos: [0, 3.3, 0], color: 0x3f7a92, flat: true },
    { geo: G.cone(0.36, 0.6, 8), pos: [0, 3.75, 0], color: 0xf4f8ff, flat: true },
  ];
  const pines = new InstancedProp(PINE, 260, { outline: OUTLINE.prop, ...(CINE ? { material: toonMat({ vertexColors: true, surface: "snowy" }) } : {}) });
  for (let i = 0; i < 260; i++) {
    // Thick behind, a few between the places; never where someone stands.
    const x = 62 + rand() * (GAP * 3 - 2);
    const z = -15 - rand() * rand() * 30;
    const k = 0.7 + rand() * 0.8;
    pines.setAt(i, new THREE.Matrix4().makeScale(k, k, k).setPosition(x, 0, z));
  }
  pines.count = 260;
  pines.commit();
  scene.add(pines.group);

  // ---------------------------------------------------------------- the living

  interface Actor { x: number; z: number; heading: number; update(dt: number, clock: number): void; root: THREE.Object3D }

  /** A game model playing its own poses in turn, for ever. */
  function actor(demo: Demo<any>, x: number, z: number, heading: number, script: [string, number][], delay = 0): Actor {
    const model = demo.create();
    let step = 0;
    let t = delay;
    let view = demo.view();
    scene.add(model.root);
    const me: Actor = {
      x, z, heading, root: model.root,
      update(dt, clock) {
        t += dt;
        if (t > script[step][1]) {
          step = (step + 1) % script.length;
          t = 0;
          view = demo.view();
        }
        (demo.presets[script[step][0]] ?? demo.presets.idle ?? demo.presets.chase)(view, t);
        view.heading = me.heading;
        model.update(view, dt, clock + delay);
        placeModel(model.root, me.x, view.y ?? 0, me.z, me.heading);
      },
    };
    return me;
  }

  /** Ground angle from one spot to another, in the game's sense. */
  const toward = (x: number, z: number, tx: number, tz: number) => Math.atan2(tz - z, tx - x);
  const SOUTH = Math.PI / 2; // facing the camera

  interface Place {
    x: number;
    /** Look-at height and depth, camera elevation (deg), and the half width / half height that must fit. */
    y: number; z: number; el: number; w: number; h: number;
    actors: Actor[];
    update?(dt: number, clock: number): void;
    layout?(tall: boolean): void;
  }

  // 1. The gate: the two Keepers, and Lofi squaring up to them.
  const beastA = actor(bossDemo(), CX - 7, 3.6, SOUTH, [["idle", 3.2], ["intro-roar", 1.8], ["idle", 2.4], ["swipe-windup", 0.8], ["swipe-hit", 0.3], ["swipe-recover", 0.9]]);
  const beastB = actor(bossDemo(), CX + 7, 3.6, SOUTH, [["idle", 4.6], ["roar", 1.6], ["idle", 2], ["spikes-windup", 0.9], ["spikes-stomp", 0.6]], 1.4);
  const gateLofi = actor(lofiDemo(), CX - 1.5, 6.2, SOUTH, [["idle", 3], ["combo", 1.6], ["idle", 2.2], ["heavy", 1.3]]);
  const gateCub = actor(cubDemo(), CX + 1.5, 6.6, SOUTH, [["idle", 2.4], ["bark", 1], ["idle", 3], ["attack-hop", 0.9]], 0.6);
  const gate: Place = {
    x: CX, y: 2.1, z: 3, el: 10, w: 12, h: 7.6,
    actors: [beastA, beastB, gateLofi, gateCub],
    layout(tall) {
      const spread = tall ? 3.3 : 7.2;
      beastA.x = CX - spread; beastB.x = CX + spread;
      beastA.heading = toward(beastA.x, beastA.z, CX, 20); beastB.heading = toward(beastB.x, beastB.z, CX, 20);
      gate.w = tall ? 5.6 : 12;
      gate.y = tall ? 3.4 : 2.1;
    },
  };

  gateLofi.root.scale.setScalar(1.35);
  gateCub.root.scale.setScalar(1.35);

  // 2. Lofi and the Yeti, up close.
  const DX = CX + GAP;
  const campLofi = actor(lofiDemo(), DX + 0.2, 0, SOUTH - 0.25, [["idle", 2.2], ["combo", 1.6], ["run", 1.4], ["heavy", 1.3], ["idle", 1.2], ["toss", 2.2]]);
  const campCub = actor(cubDemo(), DX + 2.4, 0.6, SOUTH + 0.35, [["idle", 1.8], ["attack-hop", 1], ["run", 1.2], ["bark", 1], ["throw", 1.2]], 0.4);
  for (const [x, z, h] of [[-7, -4.5, 1.7], [-6.2, -4, 1.1], [7, -5, 2], [7.8, -4.6, 1.2]]) crystal(DX + x, z, h);
  for (const [x, z, r] of [[-4.6, -5, 0.7], [4, -6, 1], [9, -1, 0.6], [-9, -1, 0.9]]) boulder(DX + x, z, r).rotation.set(0.25, x, 0.15);
  for (const [x, z, k] of [[-9, -9, 1.3], [-6.8, -10, 1], [8, -9, 1.2], [10.4, -7, 0.9], [-12, -6, 1], [4.6, -11, 1.1]]) place(PINE, DX + x, z, x, k);
  // The camp fire.
  const FX = DX - 1.9;
  for (const turn of [0.3, 1.9, -0.9]) place([{ geo: G.cyl(0.13, 0.13, 1.1, 7), pos: [0, 0.13, 0], rot: [0, 0, Math.PI / 2], color: 0x5a3b33 }], FX, 0.9, turn);
  const flames = ([[0xff7a3d, 0.2, 0.75, -0.16, 0], [0xff7a3d, 0.18, 0.62, 0.2, 0.05], [0xff9a4a, 0.22, 0.9, 0.02, -0.08], [0xffd166, 0.15, 0.55, -0.02, 0.14], [0xfff1c4, 0.08, 0.3, 0.02, 0.22]] as const).map(([color, r, h, x, z]) => {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6).translate(0, h / 2, 0), new THREE.MeshBasicMaterial({ color }));
    flame.position.set(FX + x, 0.18, 0.9 + z);
    flame.rotation.z = -x * 0.8;
    scene.add(flame);
    return flame;
  });
  const glow = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ color: 0xff9a4a, transparent: true, opacity: 0.22, depthWrite: false }));
  // A real fire lights what stands round it.
  const fire = CINE ? new THREE.PointLight(0xff8a3c, 13, 13, 1.8) : null;
  if (fire) {
    fire.position.set(FX, 0.95, 1.1);
    scene.add(fire);
    glow.visible = false;
    for (const f of flames) (f.material as THREE.MeshBasicMaterial).color.multiplyScalar(1.25);
  }
  glow.position.set(FX, 0.02, 0.9);
  scene.add(glow);
  piece("woodpile", DX + 4.6, -2.6, -0.5);
  const camp: Place = {
    x: DX, y: 0.9, z: 0, el: 10, w: 4.2, h: 2.4,
    actors: [campLofi, campCub],
    update(_dt, clock) {
      flames.forEach((f, i) => f.scale.set(1 + Math.sin(clock * 11 + i * 2) * 0.12, 1 + Math.sin(clock * 8 + i) * 0.22 + Math.sin(clock * 17 + i * 3) * 0.1, 1));
      glow.scale.setScalar(1.7 + Math.sin(clock * 9) * 0.12);
      if (fire) fire.intensity = 13 * (1 + Math.sin(clock * 11) * 0.12 + Math.sin(clock * 17.3) * 0.08);
    },
    layout(tall) { camp.w = tall ? 2.6 : 4.2; camp.h = tall ? 4 : 2.4; camp.x = tall ? DX + 1.2 : DX; },
  };

  // 3. The road: the convoy rolling through the old village.
  const RX = CX + GAP * 2;
  for (const [kind, x, z, turn] of [
    ["gable", -13, -8, 0.2], ["wallHigh", -9, -7, 0], ["bellTower", -3, -12, 0.3], ["wallMid", 3, -8, -0.2], ["gable", 9, -9, -0.4],
    ["chimney", 13, -7, 0], ["wallLow", 16, -6, 0.5], ["roof", -17, -6, 0.6], ["beams", 6, -6, 0.1], ["well", -6, -5.5, 0], ["cart", 11, -5, 0.8],
    ["fence", -12, -4, 0], ["fenceBroken", -9.5, -4, 0.1], ["fence", 3, -4.2, 0], ["sign", -1, -4, 0.3], ["barrel", -4, -4.4, 0], ["pole", -14, -5, 0], ["pole", 0, -5, 0], ["pole", 14, -5, 0],
    ["fenceBroken", -15, 6, 0.1], ["cairn", 12, 5.5, 0], ["heap", -7, 6.5, 0],
  ] as [PieceKind, number, number, number][]) piece(kind, RX + x, z, turn, 1.15);
  for (const z of [-0.95, 0.95]) {
    const rut = new THREE.Mesh(new THREE.PlaneGeometry(44, 0.62).rotateX(-Math.PI / 2), CINE ? toonMat({ color: 0xaebbdc }) : new THREE.MeshBasicMaterial({ color: 0x8294c8 }));
    rut.position.set(RX, 0.012, z);
    scene.add(rut);
  }
  const trucks = [0, 1, 2].map((i) => {
    const view = createTruckView();
    view.setNear(true);
    view.root.position.set(RX - 16 + i * 11.5, 0, 0);
    view.root.rotation.y = Math.PI / 2;
    scene.add(view.root);
    return view;
  });
  const road: Place = {
    x: RX, y: 1.6, z: -1, el: 14, w: 12, h: 5.4,
    actors: [],
    update(dt, clock) {
      trucks.forEach((truck, i) => {
        const p = truck.root.position;
        p.x += dt * 4.2;
        if (p.x > RX + 19) p.x -= 34.5;
        p.y = Math.abs(Math.sin(clock * 7 + i * 2)) * 0.035;
        truck.root.rotation.z = Math.sin(clock * 3 + i) * 0.012;
        for (const s of truck.spinners) s.rotation.x += dt * 8;
      });
    },
    layout(tall) { road.w = tall ? 6 : 12; },
  };

  // 4. The volley: Lofi holds the beasts while the ledge fills the sky.
  const VX = CX + GAP * 3;
  const foes = [
    actor(bruteDemo(), VX + 4.6, -0.6, Math.PI, [["chase", 2.6], ["windup", 0.8], ["act", 0.5], ["recover", 0.8], ["hit", 0.3]]),
    actor(impDemo(), VX + 2.3, 1.6, Math.PI - 0.3, [["chase", 1.8], ["attack", 1.2], ["stagger", 0.6]], 0.3),
    actor(impDemo(), VX + 3, -2.6, Math.PI + 0.3, [["hover", 1.4], ["windup", 0.6], ["act", 0.4], ["recover", 0.7]], 0.9),
    actor(cinderDemo(), VX + 6.6, 1.8, Math.PI - 0.2, [["chase", 2.4], ["lit", 1.1], ["primed", 1], ["chase", 1]], 0.7),
  ];
  const hero = actor(lofiDemo(), VX - 0.6, 0.6, 0.1, [["combo", 1.6], ["idle", 0.6], ["heavy", 1.3], ["combo", 1.6], ["dodge", 0.3]]);
  const helper = actor(cubDemo(), VX - 1.8, 2.2, -0.2, [["attack", 0.9], ["idle", 1], ["attack-hop", 0.9]]);

  // The ledge and its archers (the same shapes the game draws them with).
  place([
    { geo: G.box(4.6, 2.2, 3), pos: [0, 1.1, 0], color: 0x3c4a80, flat: true },
    { geo: G.box(4.9, 0.3, 3.3), pos: [0, 2.3, 0], color: 0xe9f0ff, flat: true },
    { geo: G.ico(1.4, 0), pos: [-2.2, 0.7, 0.8], color: 0x333f70, flat: true },
    { geo: G.ico(1.1, 0), pos: [2.3, 0.5, 0.9], color: 0x46558f, flat: true },
  ], VX - 7.6, -1.4);
  const soldier: StaticPart[] = [...soldierParts(), ...bowParts().map((p) => ({ ...p, pos: [(p.pos?.[0] ?? 0) + 0.1, (p.pos?.[1] ?? 0) + SHOULDER - 0.1, p.pos?.[2] ?? 0] as const }))];
  const SPOTS = [[-9, -2], [-7.9, -2.3], [-6.8, -1.9], [-5.9, -2.2], [-8.5, -0.8], [-7.3, -0.6], [-6.2, -0.9]];
  const men = new InstancedProp(soldier, SPOTS.length, { outline: OUTLINE.character });
  const shafts = new InstancedProp(arrowParts(), 21, { outline: OUTLINE.thin });
  scene.add(men.group, shafts.group);
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.75, 48), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(VX + 3.8, 0.06, -0.2);
  scene.add(ring);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const now = new THREE.Vector3();
  const next = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const X = new THREE.Vector3(1, 0, 0);
  const arc = (a: THREE.Vector3, b: THREE.Vector3, k: number, out: THREE.Vector3) => {
    out.lerpVectors(a, b, k);
    out.y += Math.sin(Math.PI * k) * 3.2;
    return out;
  };
  const volley: Place = {
    x: VX - 1, y: 2, z: 0, el: 14, w: 9, h: 4.4,
    actors: [...foes, hero, helper],
    update(_dt, clock) {
      SPOTS.forEach(([x, z], i) => men.setAt(i, m4.makeTranslation(VX + x, 2.45 + Math.max(0, Math.sin(clock * 5 + i)) * 0.03, z)));
      men.count = SPOTS.length;
      men.commit();
      const beat = clock % 3.2;
      let n = 0;
      for (let wave = 0; wave < 3; wave++) {
        SPOTS.forEach(([x, z], i) => {
          const k = (beat - wave * 0.26 - i * 0.04) / 0.85;
          if (k <= 0 || k >= 1) return;
          from.set(VX + x + 0.3, 3.3, z);
          to.set(VX + 3.8 + Math.cos(i * 2.4 + wave) * 1.9, 0.2, -0.2 + Math.sin(i * 2.4 + wave) * 1.9);
          arc(from, to, k, now);
          arc(from, to, Math.min(1, k + 0.02), next);
          q.setFromUnitVectors(X, next.sub(now).normalize());
          shafts.setAt(n++, m4.compose(now, q, one));
        });
      }
      shafts.count = n;
      shafts.commit();
      (ring.material as THREE.MeshBasicMaterial).opacity = beat < 1.8 ? 0.95 : 0.25;
    },
    layout(tall) { volley.w = tall ? 7.2 : 9; volley.x = tall ? VX - 1.6 : VX - 1; },
  };

  const places = [gate, camp, road, volley];

  // What you pass on the way from one place to the next.
  for (const x of [CX + GAP * 0.62, CX + GAP * 1.42, CX + GAP * 2.45]) {
    for (const [dx, z, k] of [[-7, -5, 1.1], [-4.5, -9, 1.4], [-1, -3.5, 0.8], [2.5, -7, 1.2], [6, -4, 0.9], [8, -11, 1.5], [-9, 4, 0.7], [5, 6, 0.6]]) place(PINE, x + dx, z, dx, k);
    piece("sign", x - 2.5, 0.5, 0.4, 1.3);
    piece("fenceBroken", x + 2, -1.5, 0.1, 1.2);
    boulder(x + 4.5, 1.5, 0.8).rotation.set(0.2, x, 0.1);
  }

  // ---------------------------------------------------------------- the camera and the way along

  let at = 0;
  let fromAt = 0;
  let slide = 1;
  const look = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const mouse = { x: 0, y: 0 };

  function shot(p: Place, outLook: THREE.Vector3, outEye: THREE.Vector3) {
    const t = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(p.h / t, p.w / (t * camera.aspect));
    const el = (p.el * Math.PI) / 180;
    outLook.set(p.x, p.y, p.z);
    outEye.set(p.x, p.y + Math.sin(el) * dist, p.z + Math.cos(el) * dist);
  }

  const panels = [...root.querySelectorAll<HTMLElement>("[data-panel]")];
  const stops = [...root.querySelectorAll<HTMLButtonElement>("[data-go]")];
  const prev = root.querySelector<HTMLButtonElement>("[data-prev]")!;
  const onward = root.querySelector<HTMLButtonElement>("[data-next]")!;
  function go(to: number, jump = false) {
    to = Math.max(0, Math.min(places.length - 1, to));
    if (to === at && !jump) return;
    fromAt = at;
    at = to;
    slide = jump || still ? 1 : 0;
    panels.forEach((p, i) => p.classList.toggle("on", i === at));
    stops.forEach((b, i) => b.setAttribute("aria-current", String(i === at)));
    prev.disabled = at === 0;
    onward.disabled = at === places.length - 1;
  }

  stops.forEach((b, i) => b.addEventListener("click", () => go(i)));
  prev.addEventListener("click", () => go(at - 1));
  onward.addEventListener("click", () => go(at + 1));
  addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight") go(at + 1);
    if (e.key === "ArrowLeft") go(at - 1);
  });
  let wheel = 0;
  let locked = 0;
  addEventListener("wheel", (e) => {
    e.preventDefault();
    if (performance.now() < locked) return;
    wheel += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(wheel) > 40) {
      go(at + Math.sign(wheel));
      wheel = 0;
      locked = performance.now() + 900;
    }
  }, { passive: false });
  let downX: number | null = null;
  addEventListener("pointerdown", (e) => { downX = (e.target as Element).closest("button, a, input") ? null : e.clientX; });
  addEventListener("pointerup", (e) => {
    if (downX !== null && Math.abs(e.clientX - downX) > 50) go(at + (e.clientX < downX ? 1 : -1));
    downX = null;
  });
  addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; });
  let padHeld = false;
  function pad() {
    const p = navigator.getGamepads?.().find(Boolean);
    if (!p) return;
    const dir = p.buttons[15]?.pressed || p.axes[0] > 0.6 ? 1 : p.buttons[14]?.pressed || p.axes[0] < -0.6 ? -1 : 0;
    if (dir && !padHeld) go(at + dir);
    padHeld = dir !== 0;
  }

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // On a tall screen the words sit at both ends, so the places are lifted into the middle.
    camera.updateProjectionMatrix();
    for (const p of places) p.layout?.(portrait());
  }
  addEventListener("resize", resize);
  resize();
  go(0, true);

  let last = performance.now();
  let clock = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();
  function frame(t: number) {
    // The first frame can be stamped before the slow build finished, so never step backwards.
    const passed = Math.max(0, (t - last) / 1000);
    const dt = Math.min(0.05, passed);
    last = t;
    const live = still ? 0 : dt;
    clock += live;
    pad();

    // The glide takes the same time on a slow machine as on a fast one.
    slide = Math.min(1, slide + Math.min(0.25, passed) / 1.5);
    const e = slide < 0.5 ? 4 * slide ** 3 : 1 - (-2 * slide + 2) ** 3 / 2;
    shot(places[fromAt], a, b);
    shot(places[at], c, d);
    look.lerpVectors(a, c, e);
    eye.lerpVectors(b, d, e);
    // A level glide sideways; only leaving the cave does the camera rise, to clear its cliffs.
    const cliffs = Math.min(at, fromAt) === 0 && at !== fromAt;
    const over = Math.sin(Math.PI * e) * (at === fromAt ? 0 : 1);
    eye.y += over * (cliffs ? 17 : 2.5);
    eye.z += over * (cliffs ? 12 : 4);
    if (!still) {
      eye.x += mouse.x * 0.9 + Math.sin(clock * 0.35) * 0.18;
      eye.y += -mouse.y * 0.5;
    }
    camera.position.copy(eye);
    camera.lookAt(look);

    // The far mountains stay far, wherever on the land the camera is.
    if (mountains) mountains.position.x = eye.x - CX;
    level.update(live, clock, camera);
    for (const p of places) {
      if (Math.abs(p.x - look.x) > GAP * 0.9) continue;
      for (const who of p.actors) who.update(live || (clock === 0 ? 1 / 60 : 0), clock);
      p.update?.(live, clock);
    }
    stage.shadeAround(look.x, 0, look.z, 21);
    renderer.info.reset();
    stage.draw(camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    go: (place) => go(place),
    get at() {
      return at;
    },
  };
}

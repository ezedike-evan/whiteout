// The player's base: a place on the map, not a menu. One scene and one camera, no cuts, three places that are really one world:
//   the map      (the driving camera of MapView, with a "where is my base" pointer),
//   the surface  (the village rebuilt: parade ground, guard hall, tavern, scout tower, depot, gate, the hatch),
//   the hold     (a cut-away mountain under the yard: training ground, factory, vault, record chamber, Commander hall).
// While the base is on screen this file owns the camera, the convoy's truck models (parked in the depot) and the keys; MapView drives
// again when the player leaves. Everything the rooms show is the real Profile (see model.ts); the cards are in cards.ts.
//
// This class also keeps the names the old lodge screen had (`open`, `close`, `toggle`, `isOpen`, `room`, `records`, `onChange`), so the
// map, the Sui checks and the links that open the Commander hall (`?bought`) keep working.

import * as THREE from "three";
import { clamp, lerp } from "../../core/math";
import { ECON, SUPPLY_NAME, type Profile } from "../../sim/Economy";
import { POWERS } from "../../sim/Commander";
import { CommanderRoom } from "../CommanderRoom";
import { RecordRoom } from "../RecordRoom";
import type { TruckView } from "../TruckModel";
import { CARD_STOPS, cardHtml, liveUpdate, type CardCtx } from "./cards";
import { Depot } from "./depot";
import { createHatch } from "./hatch";
import { FL, Hold } from "./hold";
import { GATE_Z, HATCH, LINE_Z } from "./layout";
import { BANKS, BATCH, LANES, MAX_BAYS, BaseModel, fmtTime, num, type Snap } from "./model";
import { CSS } from "./style";
import { Surface } from "./surface";
import { CAR_TOP } from "./hatch";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const smoother = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export type Layer = "map" | "surface" | "hold";
export interface Shot {
  eye: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
}

/** What the base needs from the map around it. */
export interface BaseHost {
  /** The 16:9 box the picture lives in (the HUD of the base is laid over it). */
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  profile(): Profile;
  gy(x: number, z: number): number;
  /** The convoy's drawn trucks, leader first. */
  rigs(): { view: TruckView }[];
  /** The lead truck now. */
  lead(): { x: number; z: number; yaw: number };
  /** Put the convoy in its line on the road at the gate, facing north, and pose the truck models there. */
  lineUp(): void;
  /** Where the driving camera sits behind a lead truck at (x, z) facing `yaw`, standing still. */
  chase(x: number, z: number, yaw: number): Shot;
  /** Show or hide everything that belongs to the map (the ground, the sky, the caves, the trucks): underground there is none of it. */
  mapVisible(on: boolean): void;
  /** Stop the autopilot and any cave lock, and let go of the mouse. */
  halt(): void;
  setFov(f: number): void;
  say(text: string, seconds?: number): void;
  /** The map HUD may show its pointer to the base (not in a clean shot, not while flying free). */
  pointerAllowed(): boolean;
}

const SURF: Record<string, Shot> = {
  overview: { eye: v3(22, 40, 70), look: v3(2, 0, -4), fov: 50 },
  tavern: { eye: v3(12, 9.5, 23), look: v3(26.5, 2.8, 1), fov: 50 },
  tower: { eye: v3(8, 12, -2), look: v3(24, 6.5, -22), fov: 52 },
  parade: { eye: v3(-17, 11, 15), look: v3(-24, 1.2, -10), fov: 52 },
  hatch: { eye: v3(-1, 8, 16), look: v3(-8, 0.5, 0), fov: 50 },
  gate: { eye: v3(9, 8.5, 37), look: v3(-1, 2, 22), fov: 54 },
};

const PLACES: { id: string; layer: Layer; label: string; key: string }[] = [
  { id: "training", layer: "hold", label: "TRAINING", key: "1" },
  { id: "factory", layer: "hold", label: "FACTORY", key: "2" },
  { id: "vault", layer: "hold", label: "VAULT", key: "3" },
  { id: "record", layer: "hold", label: "RECORD", key: "4" },
  { id: "commander", layer: "hold", label: "COMMANDER", key: "5" },
  { id: "tavern", layer: "surface", label: "TAVERN", key: "6" },
  { id: "tower", layer: "surface", label: "SCOUT TOWER", key: "7" },
  { id: "parade", layer: "surface", label: "PARADE", key: "8" },
];
const layerOfStop = (id: string): Layer => (["training", "locked", "factory", "vault", "record", "commander"].includes(id) ? "hold" : "surface");

/** The old lodge screen's tab names, mapped onto the new places. */
const TAB_STOP: Record<string, string> = { mansion: "training", barracks: "training", training: "training", vault: "vault", commander: "commander", record: "record", factory: "factory" };

/** A lead truck this close to the gate flies straight in; farther away the convoy is put at the gate behind a short fade. */
const NEAR_GATE = 80;
const BASE_FOG = { near: 110, far: 340 };

interface Leg {
  /** Wait legs follow a target until done; timed legs run for `dur` seconds. */
  kind: "wait" | "timed";
  name: string;
  t: number;
  dur: number;
  begin?: () => void;
  pose: (u: number) => Shot;
  done?: () => boolean;
  tick?: (u: number, shot: Shot) => void;
  end?: () => void;
  started: boolean;
  /** Convoy blend over the leg (road 0, parked 1). */
  blend?: (u: number) => number;
}

export class Base {
  readonly model: BaseModel;
  readonly room: CommanderRoom;
  readonly records: RecordRoom;
  /** Called after the profile changed (spent, trained, a Commander joined, restored), so the map can save it and update the convoy. */
  onChange: () => void = () => {};

  readonly surface: Surface;
  readonly hold: Hold;
  private readonly hatch: ReturnType<typeof createHatch>;
  private readonly depot = new Depot();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: THREE.Scene;
  private readonly fog: THREE.Fog | null;
  private readonly fogBase = { near: 0, far: 0 };
  private readonly bg: THREE.Color | THREE.Texture | null;
  private readonly GY: number;

  layer: Layer = "map";
  stop: string | null = null;
  private uiLayer: Layer = "map";
  private trip: { legs: Leg[]; i: number } | null = null;
  private pending: { layer: Layer; stop: string | null } | null = null;
  private finalStop: string | null = null;
  private cur: Shot = { eye: v3(0, 10, 40), look: v3(0, 0, 0), fov: 66 };
  private from: Shot | null = null;
  private clock = 0;
  private blend = 0;
  private coming = true;
  private posed = "";
  private carry = false;
  private boarded = false;
  private holdOpen = 0;
  private laneSel = 1;
  private cardMsg = "";
  private lastCard = "";
  private lastSnap = "";
  private hover: string | null = null;
  private panelShift = 0;
  private lastLayout = 0;
  private cardAcc = 0;
  private gateUntil = 0;
  private tall = false;
  private stageBox = { l: 0, t: 0, w: 1280, h: 720 };

  // ---- the screen furniture
  private readonly root = document.createElement("div");
  private readonly st = document.createElement("div");
  private readonly fade = document.createElement("div");
  private readonly cardEl = document.createElement("section");
  private readonly barEl = document.createElement("nav");
  private readonly tagsEl = document.createElement("div");
  private readonly chipEls = { gold: document.createElement("b"), cash: document.createElement("b"), gems: document.createElement("b") };
  private readonly ptr = document.createElement("div");
  private readonly ptrLabel = document.createElement("b");
  private readonly ptrArrow = document.createElement("i");
  private ptrText = "";
  private tagPool = new Map<string, HTMLElement>();
  private tagUsed = new Set<string>();
  private proj = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(private host: BaseHost) {
    this.camera = host.camera;
    this.scene = host.scene;
    this.fog = host.scene.fog instanceof THREE.Fog ? host.scene.fog : null;
    if (this.fog) this.fogBase = { near: this.fog.near, far: this.fog.far };
    this.bg = host.scene.background as THREE.Color | THREE.Texture | null;
    const gy = host.gy;
    this.GY = gy(HATCH.x, HATCH.z);
    this.model = new BaseModel(() => host.profile());
    this.model.onToast = (m) => {
      this.cardMsg = "";
      host.say(m, 5);
    };
    this.model.onChange = () => this.changed();
    // Watching a trip leave: the camera goes to the gate while the squad walks out, then back to the tower. Jarvis' own trips do not move it.
    this.model.onSent = (_m, auto) => {
      if (auto || this.layer !== "surface" || this.trip) return;
      this.gateUntil = this.clock + ECON.scoutOutMs / 1000 + 1.5;
      this.setStop("gate");
    };
    this.room = new CommanderRoom(
      () => host.profile(),
      () => this.changed(),
      () => this.refresh(),
    );
    this.records = new RecordRoom(
      () => host.profile(),
      () => this.changed(),
      () => this.refresh(),
      () => this.open("commander"),
    );
    const ground = { gy };
    this.surface = new Surface(ground, this.model);
    this.hatch = createHatch(this.GY);
    this.hold = new Hold(this.model, this.GY, ground);
    this.surface.group.add(this.hatch.group, this.depot.group);
    this.scene.add(this.surface.group, this.hold.group, this.hold.lift);
    this.buildUi();
    this.bindPointer();
    this.apply();
    // Let the people settle before the first look.
    for (let i = 0; i < 30; i++) this.surface.update(0.05, i * 0.05);
    this.visibility();
  }

  // ------------------------------------------------------------------ the old lodge's names

  /** True while the player is in the base (on the surface, in the hold, or flying between places and the map). */
  get active() {
    return this.layer !== "map" || !!this.trip || this.instant;
  }
  get isOpen() {
    return this.active;
  }
  private instant = false;

  /** Go to a place in the hold by the old tab names (`commander`, `record`, `vault`, `mansion`...). `now` skips the journey. */
  open(tab?: string, now = false) {
    const stop = (tab && TAB_STOP[tab]) || null;
    if (stop) this.go("hold", stop, now);
    else this.go("surface", null, now);
  }
  /** Leave for the map. */
  close() {
    if (this.active) this.go("map", null);
  }
  /** B: go home, or back out to the map. */
  toggle() {
    if (this.active) this.go("map", null);
    else this.home();
  }
  /** Go home from wherever the convoy is on the map. */
  home(now = false) {
    this.go("surface", null, now);
  }

  /** The profile (or a Commander, or the soldiers) changed: save, and let the map keep the convoy in step. */
  private changed() {
    this.onChange();
    this.apply();
    this.renderCard(true);
  }

  /** Called when something outside changed the profile (a fight came back, a test set a number). */
  refresh() {
    this.apply();
    if (this.stop && CARD_STOPS.has(this.stop)) this.renderCard(true);
  }

  // ------------------------------------------------------------------ what the rooms show

  private apply() {
    const s = this.model.snap();
    // The barrels shrink in sevenths of the supplies, so the surface is not made again for every unit that is drunk.
    const key = `${s.gold}:${s.cash}:${s.gems}:${s.level}:${s.soldiers}:${s.commander}:${s.cleared}:${s.log.map((e) => `${e.tier}${e.result}${e.loot}`).join()}:${this.model.trucks}:${Math.ceil(s.stock / (100 / 7))}:${s.away}`;
    if (key === this.lastSnap) return;
    this.lastSnap = key;
    this.surface.apply(s);
    this.hold.apply(s);
    this.chipEls.gold.textContent = num(s.gold);
    this.chipEls.cash.textContent = num(s.cash);
    this.chipEls.gems.textContent = num(s.gems);
  }

  // ------------------------------------------------------------------ places and their camera shots

  private narrow() {
    return this.tall;
  }
  private cardOpen() {
    return !!this.stop && CARD_STOPS.has(this.stop) && !this.trip;
  }

  /** A side-on shot of a part of the hold: centre, size, and how much of the picture the card leaves. */
  private holdShot(cx: number, cy: number, w: number, h: number): Shot {
    const fov = 48;
    const t = 2 * Math.tan((fov * Math.PI) / 360);
    const cardW = this.cardOpen() && !this.narrow() ? 0.7 : 1;
    const d = Math.max((w + 3) / (t * (16 / 9) * cardW), (h + 1.5) / t, 14);
    return { eye: v3(HATCH.x + cx, cy, HATCH.z + d), look: v3(HATCH.x + cx, cy, HATCH.z), fov };
  }
  private holdShots(stop: string | null): Shot {
    switch (stop) {
      case "record":
        return this.holdShot(-15, FL[0] + 3.7, 38, 9.6);
      case "commander":
        return this.holdShot(16, FL[0] + 3.7, 38, 9.6);
      case "training":
        return this.holdShot(-15, FL[1] + 3.7, 38, 9.6);
      case "locked":
        return this.holdShot(9 + 10 * (this.laneSel - 1), FL[1] + 3.7, 17, 9.6);
      case "factory":
        return this.holdShot(-15, FL[2] + 3.7, 38, 9.6);
      case "vault":
        return this.holdShot(16, FL[2] + 3.7, 38, 9.6);
      default:
        return this.holdShot(0, -14.2, 76, 34);
    }
  }
  private poseOf(layer: Layer, stop: string | null): Shot {
    if (layer === "surface") {
      // The gate shot follows the squad while it walks out (or home), and waits at the gate otherwise.
      if (stop === "gate") {
        const sq = this.surface.squadPoint();
        if (sq) {
          const y = this.host.gy(sq.x, sq.z);
          return { eye: v3(sq.x + 11, y + 7.5, sq.z + 15), look: v3(sq.x, y + 1.4, sq.z), fov: 52 };
        }
      }
      const s = SURF[stop ?? "overview"] ?? SURF.overview;
      return { eye: s.eye.clone(), look: s.look.clone(), fov: s.fov };
    }
    if (layer === "hold") return this.holdShots(stop);
    return this.host.chase(0, LINE_Z - 1, 0);
  }

  // ------------------------------------------------------------------ the way between places

  private shaftPath(a: Shot, b: Shot, rev: boolean) {
    const GY = this.GY;
    const HX = HATCH.x;
    const HZ = HATCH.z;
    const eyes = [a.eye, v3(HX, GY + 10, HZ + 16), v3(HX, GY + 4.6, HZ + 4.4), v3(HX, GY - 4.4, HZ + 0.25), v3(HX, FL[0] + 3.2, HZ + 8), b.eye];
    const looks = [a.look, v3(HX, GY, HZ), v3(HX, GY - 3, HZ - 0.5), v3(HX, GY - 14, HZ - 0.7), v3(HX, FL[0] + 2.4, HZ), b.look];
    const e = (rev ? eyes.slice().reverse() : eyes).map((v) => v.clone());
    const l = (rev ? looks.slice().reverse() : looks).map((v) => v.clone());
    if (rev) {
      e[0] = a.eye.clone();
      l[0] = a.look.clone();
      e[e.length - 1] = b.eye.clone();
      l[l.length - 1] = b.look.clone();
    }
    const eT = new THREE.Vector3();
    const lT = new THREE.Vector3();
    return (u: number): Shot => {
      const s = smoother(u) * (e.length - 1);
      return { eye: catmull(e, s, eT).clone(), look: catmull(l, s, lT).clone(), fov: lerp(a.fov, b.fov, smoother(u)) };
    };
  }

  private legs(toLayer: Layer, toStop: string | null): Leg[] {
    const out: Leg[] = [];
    const order: Layer[] = ["map", "surface", "hold"];
    const GY = this.GY;
    const CAR_TOP_Y = GY + CAR_TOP;
    const wait = (name: string, target: () => Shot, done: () => boolean, begin?: () => void, end?: () => void, timeout = 9): Leg => ({ kind: "wait", name, t: 0, dur: timeout, pose: () => target(), done, begin, end, started: false });
    const last = (l: Layer) => (l === toLayer ? toStop : null);
    let at: Layer = this.layer;
    while (at !== toLayer) {
      const next = order[order.indexOf(at) + (order.indexOf(toLayer) > order.indexOf(at) ? 1 : -1)];
      if (at === "map" && next === "surface") {
        const far = this.leadDistance() > NEAR_GATE;
        if (far) {
          // Too far to fly: a short fade, the convoy is put at the gate, and the fade lifts on the way in.
          out.push({ kind: "timed", name: "fadeOut", t: 0, dur: 0.4, started: false, begin: () => this.setFade(1), pose: () => this.shotNow(), });
          out.push({
            kind: "timed", name: "fadeIn", t: 0, dur: 0.4, started: false,
            begin: () => {
              this.host.lineUp();
              this.cur = this.host.chase(0, LINE_Z - 1, 0);
              this.setFade(0);
            },
            pose: () => this.host.chase(0, LINE_Z - 1, 0),
          });
        }
        out.push({
          kind: "timed", name: "fly", t: 0, dur: 2.6, started: false,
          begin: () => {
            this.depot.captureFrom(this.host.rigs());
            this.coming = true;
            this.blend = 0;
          },
          pose: (u) => {
            const to = this.poseOf("surface", next === toLayer ? last("surface") : "hatch");
            const e = ease(u);
            const arc = Math.sin(Math.PI * e);
            const eye = this.from!.eye.clone().lerp(to.eye, e);
            eye.y += arc * 15;
            eye.x += arc * 4;
            return { eye, look: this.from!.look.clone().lerp(to.look, e), fov: lerp(this.from!.fov, to.fov, e) };
          },
          blend: (u) => u,
        });
      } else if (at === "surface" && next === "map") {
        out.push({
          kind: "timed", name: "flyBack", t: 0, dur: 2.5, started: false,
          begin: () => {
            this.surface.visitStop(null);
            this.uiLayer = "map";
            this.syncUi();
            this.depot.lineUp(this.host.rigs().length);
            this.coming = false;
          },
          pose: (u) => {
            const to = this.host.chase(0, LINE_Z - 1, 0);
            const e = ease(u);
            const arc = Math.sin(Math.PI * e);
            const eye = this.from!.eye.clone().lerp(to.eye, e);
            eye.y += arc * 12;
            return { eye, look: this.from!.look.clone().lerp(to.look, e), fov: lerp(this.from!.fov, to.fov, e) };
          },
          blend: (u) => 1 - u,
          end: () => {
            this.host.lineUp();
            this.blend = 0;
            this.host.setFov(66);
          },
        });
      } else if (at === "surface" && next === "hold") {
        const target = () => this.poseOf("hold", last("hold"));
        out.push(
          wait("board", () => this.poseOf("surface", "hatch"), () => this.boarded, () => {
            this.boarded = false;
            this.surface.visitStop(null);
            this.surface.walkRoute([{ x: HATCH.x, z: HATCH.z - 6.4 }, { x: HATCH.x, z: HATCH.z - 3.2 }, { x: HATCH.x - 0.8, z: HATCH.z + 1.2 }], () => { this.boarded = true; });
            this.hold.override = null;
          }, () => {
            this.carry = true;
            this.surface.away = true;
            this.hold.boardCar(true);
            this.hold.override = CAR_TOP_Y;
          }, 9),
        );
        out.push({
          kind: "timed", name: "dive", t: 0, dur: 3.4, started: false,
          pose: (u) => this.shaftPath(this.from!, target(), false)(u),
          tick: (_u, s) => { this.hold.override = clamp(s.eye.y - 5.4, FL[0], CAR_TOP_Y); },
          end: () => {
            this.hold.override = null;
            this.carry = false;
            this.hold.carFloorTo(FL[0]);
          },
          blend: () => 1,
        });
      } else if (at === "hold" && next === "surface") {
        out.push(
          wait("pre", () => this.poseOf("hold", null), () => this.hold.lofiRides && Math.abs(this.hold.carFloor - FL[0]) < 0.25, () => { this.hold.goStop("hold"); this.hold.askCar(); }, () => {
            if (!(this.hold.lofiRides && Math.abs(this.hold.carFloor - FL[0]) < 0.25)) this.hold.teleportTo("hold");
            this.carry = true;
            this.hold.boardCar(true);
            this.hold.override = this.hold.carFloor;
          }, 12),
        );
        const target = () => this.poseOf("surface", next === toLayer ? last("surface") : "hatch");
        out.push({
          kind: "timed", name: "rise", t: 0, dur: 3.4, started: false,
          pose: (u) => this.shaftPath(this.from!, target(), true)(u),
          tick: (_u, s) => { this.hold.override = clamp(s.eye.y - 5.4, FL[0], CAR_TOP_Y); },
          end: () => {
            this.hold.override = null;
            this.hold.dismount();
            this.carry = false;
            this.surface.away = false;
            this.surface.placeAtHatch();
          },
          blend: () => 1,
        });
      }
      at = next;
    }
    return out;
  }

  private shotNow(): Shot {
    return { eye: this.cur.eye.clone(), look: this.cur.look.clone(), fov: this.cur.fov };
  }
  private setFade(on: number) {
    this.fade.style.opacity = String(on);
  }

  /** How far the lead truck is from the base gate (metres). */
  leadDistance() {
    const l = this.host.lead();
    return Math.hypot(l.x, l.z - GATE_Z);
  }

  /** Travel to a layer and a place in it. A trip is a list of legs run one after another; `now` jumps there behind a short fade instead. */
  go(toLayer: Layer, toStop: string | null, now = false) {
    if (this.trip || this.instant) {
      this.pending = { layer: toLayer, stop: toStop };
      return;
    }
    const wasMap = this.layer === "map";
    if (toLayer === this.layer) {
      this.setStop(toStop);
      return;
    }
    if (wasMap) {
      this.host.halt();
      this.cur = this.camNow();
    }
    const l = this.legs(toLayer, toStop);
    this.uiLayer = toLayer === "map" ? this.layer : toLayer;
    this.syncUi();
    if (now || reduced()) {
      // A short fade instead of the journey.
      this.instant = true;
      this.setStop(null, true);
      this.setFade(1);
      window.setTimeout(() => {
        for (const lg of l) {
          this.from = this.shotNow();
          lg.begin?.();
          lg.end?.();
        }
        this.layer = toLayer;
        this.uiLayer = toLayer;
        this.blend = toLayer === "map" ? 0 : 1;
        this.coming = true;
        this.posed = "";
        if (toLayer === "hold") this.hold.teleportTo(toStop ?? "hold");
        this.syncUi();
        this.setStop(toStop);
        this.cur = this.poseOf(this.layer, this.stop);
        this.instant = false;
        this.setFade(0);
        if (toLayer === "map") this.host.setFov(66);
        const p = this.pending;
        this.pending = null;
        if (p) this.go(p.layer, p.stop);
      }, 280);
      return;
    }
    this.trip = { legs: l, i: 0 };
    this.from = null;
    this.stop = null;
    this.renderCard(true);
    this.syncBar();
    this.finalStop = toStop;
  }

  private camNow(): Shot {
    const c = this.camera;
    const dir = new THREE.Vector3();
    c.getWorldDirection(dir);
    return { eye: c.position.clone(), look: c.position.clone().addScaledVector(dir, 40), fov: c.fov };
  }

  private setStop(s: string | null, quiet = false) {
    this.stop = s;
    if (!quiet) {
      if (this.layer === "surface") this.surface.visitStop(s === "tavern" || s === "tower" || s === "parade" || s === "hatch" ? s : null);
      if (this.layer === "hold") this.hold.goStop(s ?? "hold");
    }
    this.cardMsg = "";
    this.cardEl.classList.remove("folded");
    this.renderCard(true);
    this.syncBar();
  }

  private goPlace(id: string) {
    if (id === "yard") return this.go("surface", null);
    if (id === "holdview") return this.go("hold", null);
    if (id === "map") return this.go("map", null);
    this.go(layerOfStop(id), id);
  }

  private finishLeg(leg: Leg) {
    leg.end?.();
    const trip = this.trip!;
    trip.i++;
    this.from = null;
    if (leg.name === "fly") this.layer = "surface";
    else if (leg.name === "flyBack") this.layer = "map";
    else if (leg.name === "dive") this.layer = "hold";
    else if (leg.name === "rise") this.layer = "surface";
    if (trip.i >= trip.legs.length) {
      this.trip = null;
      this.stop = null;
      this.setStop(this.finalStop);
      this.finalStop = null;
      this.syncBar();
      this.uiLayer = this.layer;
      this.syncUi();
      const p = this.pending;
      this.pending = null;
      if (p) this.go(p.layer, p.stop);
    }
  }

  // ------------------------------------------------------------------ every frame

  /**
   * Called every frame by MapView, after it has set the camera for the map. While the base is on screen this takes the camera over.
   * `dt` is in seconds.
   */
  frame(dt: number) {
    dt = Math.min(0.05, dt);
    this.clock += dt;
    this.model.watching = this.layer !== "map" && !(this.trip && this.trip.legs[this.trip.i]?.name === "flyBack");
    this.model.update(dt);
    this.apply();
    if (this.stop === "gate" && this.layer === "surface" && !this.trip && this.clock > this.gateUntil) this.setStop("tower");
    const reduce = reduced();
    let blend = this.blend;
    if (this.active) {
      if (this.instant) {
        // Waiting out the fade: the camera stays where it was.
      } else if (this.trip) {
        const trip = this.trip;
        const leg = trip.legs[trip.i];
        if (!leg.started) {
          leg.started = true;
          this.from = this.shotNow();
          leg.begin?.();
        }
        leg.t += dt;
        if (leg.kind === "wait") {
          const target = leg.pose(0);
          const f = 1 - Math.exp(-dt * (this.layer === "map" ? 7 : 4));
          this.cur.eye.lerp(target.eye, f);
          this.cur.look.lerp(target.look, f);
          this.cur.fov += (target.fov - this.cur.fov) * f;
          leg.tick?.(0, this.cur);
          if ((leg.done && leg.done() && leg.t > 0.4) || leg.t > leg.dur) this.finishLeg(leg);
        } else {
          const u = clamp(leg.t / leg.dur, 0, 1);
          const sh = leg.pose(u);
          this.cur = sh;
          if (leg.blend) blend = leg.blend(ease(u));
          leg.tick?.(u, sh);
          if (u >= 1) this.finishLeg(leg);
        }
      } else {
        const target = this.poseOf(this.layer, this.stop);
        const f = 1 - Math.exp(-dt * 3.6);
        this.cur.eye.lerp(target.eye, f);
        this.cur.look.lerp(target.look, f);
        this.cur.fov += (target.fov - this.cur.fov) * f;
        blend = this.layer === "map" ? 0 : 1;
      }
      this.blend = blend;
      this.placeCamera(dt, reduce);
    }
    this.visibility();
    this.animate(dt, reduce);
    this.hud(dt);
  }

  /** The card pushes the picture to the right of it (a wide window), and the camera sways a little when nothing is happening. */
  private placeCamera(dt: number, reduce: boolean) {
    const c = this.camera;
    const want = this.cardOpen() && !reduce && !this.tall ? -0.155 : 0;
    this.panelShift += (want - this.panelShift) * (1 - Math.exp(-dt * 5));
    c.position.copy(this.cur.eye);
    if (!reduce && !this.trip && this.layer !== "map") c.position.x += Math.sin(this.clock * 0.35) * (this.layer === "hold" ? 0.12 : 0.25);
    c.lookAt(this.cur.look);
    if (Math.abs(c.fov - this.cur.fov) > 0.001) c.fov = this.cur.fov;
    c.updateProjectionMatrix();
    if (Math.abs(this.panelShift) > 0.001) {
      const W = 1280;
      const H = 720;
      c.setViewOffset(W, H, this.panelShift * W, 0, W, H);
    } else c.clearViewOffset();
  }

  /** What is on screen: the hold only when the camera is in or under the yard, the map and village only above it. */
  private visibility() {
    const cam = this.camera.position;
    const GY = this.GY;
    const active = this.active;
    const under = active && cam.y < GY + 0.6;
    const holdVis = active && (cam.y < GY + 1.8 || this.layer === "hold");
    const nearBase = Math.hypot(cam.x, cam.z) < 420;
    this.host.mapVisible(!under);
    this.surface.group.visible = !under && nearBase;
    this.hatch.group.visible = this.surface.group.visible;
    this.hold.group.visible = holdVis;
    this.hold.lofi.model.root.visible = this.hold.cub.model.root.visible = holdVis || this.carry;
    if (this.fog) {
      // A closer fog in the base keeps the picture small: the ground beyond it is not drawn at all.
      const k = active ? (this.layer === "map" ? clamp(this.blend, 0, 1) : 1) : 0;
      this.fog.near = lerp(this.fogBase.near, BASE_FOG.near, k);
      this.fog.far = lerp(this.fogBase.far, BASE_FOG.far, k);
      this.scene.fog = under ? null : this.fog;
      this.scene.background = under ? this.under : this.bg;
    }
  }
  private under = new THREE.Color(0x0a0d1c);

  /** How far the map should draw the ground around the camera. */
  cullRange() {
    return this.active ? 360 : this.fogBase.far + 20;
  }
  /** True when the sky and the snow are worth updating this frame. */
  get underground() {
    return this.active && this.camera.position.y < this.GY + 0.6;
  }

  private animate(dt: number, reduce: boolean) {
    const cam = this.camera.position;
    const GY = this.GY;
    const holdVis = this.hold.group.visible;
    const dts = reduce ? 0 : dt;
    // The convoy's trucks in the depot (while the base is on screen).
    if (this.active) {
      const rigs = this.host.rigs();
      const key = `${rigs.length}:${this.blend.toFixed(3)}:${this.coming}:${this.depot.hideRig}`;
      if (this.trip || key !== this.posed || this.blend > 0 && this.blend < 1) {
        this.posed = key;
        this.depot.pose(rigs, this.blend, this.coming, dts, this.host.gy, cam);
      }
      // The trucks the convoy does not need stay parked behind it; a truck that was just built rolls in at the gate.
      if (this.surface.group.visible) this.depot.parkSpares(this.host.profile().trucks, rigs.length, this.model.arrival, this.host.gy, cam, dt);
      if (this.depot.hideRig >= 0 && !this.model.arrival) this.depot.hideRig = -1;
    } else if (this.depot.hideRig >= 0) {
      this.depot.hideRig = -1;
      for (const r of this.host.rigs()) r.view.root.visible = true;
    }
    this.surface.carY = this.hold.carFloor;
    this.hold.tickLift(dt);
    const step = this.trip?.legs[this.trip.i]?.name;
    const lift = this.hold.carFloor > GY - 3 || step === "dive" || step === "rise" || step === "board";
    const toOpen = lift || (this.stop === "hatch" && this.layer === "surface") ? 1 : 0;
    this.holdOpen += (toOpen - this.holdOpen) * (1 - Math.exp(-dt * 4));
    this.hatch.setOpen(this.holdOpen, this.clock, 1);
    if (this.surface.group.visible && Math.hypot(cam.x, cam.z) < (this.active ? 420 : 220)) this.surface.update(dts, this.clock);
    if (holdVis) this.hold.tick(dts, this.clock, this.stop ?? "hold", this.hover, this.layer === "hold" && !this.stop && !this.trip);
    this.hold.lift.visible = holdVis || this.hold.carFloor > GY - 1.5;
  }

  // ------------------------------------------------------------------ keys

  /** Returns true when the key belongs to the base (the map must not act on it). */
  onKey(e: KeyboardEvent): boolean {
    if (e.target instanceof HTMLInputElement) return false;
    if (e.code === "KeyB") {
      this.toggle();
      return true;
    }
    if (!this.active) return false;
    if (e.code === "KeyP") return false;
    const layerNow = this.layer;
    if (e.code === "Escape") {
      if (this.trip || this.instant) return true;
      if (this.stop) this.setStop(null);
      else if (layerNow === "hold") this.go("surface", null);
      else if (layerNow === "surface") this.go("map", null);
    } else if (/^Digit[1-8]$/.test(e.code)) this.goPlace(PLACES[Number(e.code.slice(5)) - 1].id);
    else if (e.code === "Digit9") this.goPlace("holdview");
    else if (e.code === "Digit0") this.goPlace("yard");
    else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
      const order = PLACES.map((p) => p.id);
      const cs = this.stop === "locked" ? "training" : this.stop;
      const i = cs ? order.indexOf(cs) : e.code === "ArrowRight" ? -1 : 0;
      this.goPlace(order[(i + (e.code === "ArrowRight" ? 1 : -1) + order.length) % order.length]);
    }
    if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    return true;
  }

  // ------------------------------------------------------------------ picking buildings and rooms

  private bindPointer() {
    const canvas = this.host.canvas;
    canvas.addEventListener("pointermove", (ev) => {
      if (!this.active) return;
      this.hover = this.pick(ev);
      document.body.classList.toggle("base-pick", !!this.hover && !(this.stop && this.layer === "hold" && this.hover === this.stop));
    });
    canvas.addEventListener("click", (ev) => {
      if (!this.active) return;
      const p = this.pick(ev);
      if (!p) {
        if (this.stop && !this.trip) this.setStop(null);
        return;
      }
      if (p === "hatch") return this.goPlace("holdview");
      if (p === this.stop) return;
      this.goPlace(p);
    });
  }

  private pick(ev: PointerEvent | MouseEvent): string | null {
    if (this.trip || this.layer === "map") return null;
    const r = this.host.canvas.getBoundingClientRect();
    this.ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hits = this.layer === "hold" ? this.hold.hits : this.surface.hits;
    const hit = this.ray.intersectObjects(hits, false)[0];
    return hit ? (hit.object.userData.stop as string) : null;
  }

  // ------------------------------------------------------------------ screen furniture

  private buildUi() {
    const css = document.createElement("style");
    // On a phone the account panel would cover the picture: it waits behind the base (the Commander hall has its own sign-in buttons).
    css.textContent = CSS + "body.base-on.base-tall .wa { display:none !important; } body.base-pick canvas { cursor:pointer; }";
    document.head.append(css);
    const root = this.root;
    root.className = "bv";
    root.dataset.layer = "map";
    this.st.className = "st";
    // Gold, cash and gems.
    const chips = document.createElement("div");
    chips.className = "chips in base-only";
    for (const [k, label] of [["gold", "Gold"], ["cash", "Cash"], ["gems", "Gems"]] as const) {
      const chip = document.createElement("span");
      chip.className = `chip ${k}`;
      chip.title = label;
      chip.innerHTML = `<i class="ico"></i>`;
      chip.append(this.chipEls[k]);
      chips.append(chip);
    }
    this.barEl.className = "bar in base-only calm";
    this.barEl.setAttribute("aria-label", "The places of your base");
    this.barEl.innerHTML =
      `<button type="button" class="home" data-go="map">MAP</button><span class="sep home" style="display:none"></span>` +
      PLACES.map((p, i) => `${i === 5 ? '<span class="sep"></span>' : ""}<button type="button" data-go="${p.id}" aria-pressed="false"><em>${p.key}</em>${p.label}</button>`).join("");
    this.barEl.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-go]");
      if (!b) return;
      const id = b.dataset.go!;
      if (this.stop === id && !this.trip) this.setStop(null);
      else this.goPlace(id);
    });
    this.tagsEl.className = "tags in base-only";
    this.tagsEl.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
      if (b) this.goPlace(b.dataset.go!);
    });
    this.cardEl.className = "card in base-only off";
    this.cardEl.setAttribute("role", "dialog");
    this.cardEl.setAttribute("aria-label", "Place");
    this.cardEl.tabIndex = -1;
    this.cardEl.addEventListener("click", (e) => this.cardClick(e));
    // The pointer to the base, for the map.
    this.ptr.className = "ptr hide";
    this.ptr.setAttribute("aria-hidden", "true");
    this.ptrLabel.textContent = "Base";
    this.ptr.append(this.ptrLabel, this.ptrArrow);
    this.st.append(chips, this.tagsEl, this.barEl, this.cardEl, this.ptr);
    root.append(this.st);
    document.body.append(root);
    this.fade.className = "bv-fade";
    document.body.append(this.fade);
    window.addEventListener("resize", () => this.layoutUi());
    this.layoutUi();
    this.syncBar();
  }

  /** Lay the HUD over the 16:9 picture, and decide whether the window is tall enough to put the card below it. */
  private layoutUi() {
    const r = this.host.stage.getBoundingClientRect();
    this.stageBox = { l: r.left, t: r.top, w: r.width, h: r.height };
    const st = this.st.style;
    st.left = `${r.left}px`;
    st.top = `${r.top}px`;
    st.width = `${r.width}px`;
    st.height = `${r.height}px`;
    const free = window.innerHeight - r.bottom;
    const tall = free >= 200 && window.innerWidth < 900;
    if (tall !== this.tall) {
      this.tall = tall;
      this.root.classList.toggle("tall", tall);
      document.body.classList.toggle("base-tall", tall);
      this.lastCard = "";
    }
    this.root.style.setProperty("--sb", `${r.bottom}px`);
  }

  private syncUi() {
    this.root.dataset.layer = this.uiLayer;
    this.syncBar();
  }

  private syncBar() {
    for (const b of this.barEl.querySelectorAll<HTMLButtonElement>("button"))
      b.setAttribute("aria-pressed", String(b.dataset.go === this.stop || (this.stop === "locked" && b.dataset.go === "training")));
    this.root.dataset.busy = this.trip && this.trip.legs[this.trip.i]?.name !== "board" ? "1" : "0";
  }

  private ctx(): CardCtx {
    return { stop: this.stop ?? "", lane: this.laneSel, model: this.model, room: this.room, records: this.records, msg: esc(this.cardMsg) };
  }

  private renderCard(force = false) {
    const el = this.cardEl;
    const h = this.stop && CARD_STOPS.has(this.stop) ? cardHtml(this.ctx()) : "";
    el.classList.toggle("off", !h || !!this.trip);
    if (!h) {
      this.lastCard = "";
      return;
    }
    if (!force && h === this.lastCard) return;
    const scroll = el.scrollTop;
    this.lastCard = h;
    el.innerHTML = h;
    el.scrollTop = scroll;
    if (this.stop === "commander") this.room.bind(el);
    if (this.stop === "record") this.records.bind(el);
  }

  private cardClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act],[data-go]");
    if (!b) return;
    if (b.dataset.lane && Number(b.dataset.lane) > 0) this.laneSel = Number(b.dataset.lane);
    if (b.dataset.go) {
      if (b.dataset.go === this.stop) {
        this.lastCard = "";
        this.renderCard(true);
        return;
      }
      return this.goPlace(b.dataset.go);
    }
    const a = b.dataset.act;
    if (a === "close") this.setStop(null);
    else if (a === "fold") {
      const folded = this.cardEl.classList.toggle("folded");
      b.textContent = folded ? "Show" : "Hide";
    } else if (a === "train") {
      this.cardMsg = this.model.trainArchers();
      this.renderCard(true);
    } else if (a === "batch") {
      this.cardMsg = this.model.startBatch();
      this.renderCard(true);
    } else if (a === "truck") {
      this.cardMsg = this.model.startTruck();
      this.renderCard(true);
    } else if (a === "send") {
      this.cardMsg = this.model.sendScouts();
      this.renderCard(true);
    } else if (a === "auto") {
      this.model.setAuto((b as HTMLInputElement).checked);
      this.cardMsg = this.model.p.jarvisAuto ? "Jarvis will send trips by himself." : "Jarvis will wait for your word.";
      this.renderCard(true);
    }
  }

  // ------------------------------------------------------------------ tags on things in the world

  private tag(id: string, html: string, at: THREE.Vector3, cls = "", stopTo: string | null = null) {
    let el = this.tagPool.get(id);
    if (!el) {
      el = document.createElement(stopTo ? "button" : "div");
      el.className = "tag";
      this.tagsEl.appendChild(el);
      this.tagPool.set(id, el);
    }
    const c = `tag ${cls}${stopTo ? " spot" : ""}`;
    if (el.className !== c && !el.className.startsWith(c)) el.className = c;
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
    if (stopTo !== null) el.dataset.go = stopTo;
    const { w, h } = this.stageBox;
    this.proj.copy(at).project(this.camera);
    const x = (this.proj.x * 0.5 + 0.5) * w - this.panelShift * w * 0;
    const y = (-this.proj.y * 0.5 + 0.5) * h;
    const on = this.proj.z < 1 && x > 20 && x < w - 20 && y > 40 && y < h - 40;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.classList.toggle("out", !on);
    this.tagUsed.add(id);
  }

  private hw(x: number, y: number, z = 0) {
    return v3(HATCH.x + x, y, HATCH.z + z);
  }

  private updateTags() {
    this.tagUsed.clear();
    const m = this.model;
    const p = m.p;
    const show = !this.trip && this.uiLayer !== "map" && this.layer !== "map";
    const stop = this.stop;
    if (show && this.layer === "surface") {
      const a = this.surface.anchors;
      if (!stop) {
        this.tag("s-tavern", `TAVERN<small>${Math.round(m.stock)} of ${ECON.stockMax} ${SUPPLY_NAME}</small>`, a.tavern, "", "tavern");
        this.tag("s-tower", m.mission ? `SCOUT TOWER<small>squad of ${m.mission.troops} out, ${fmtTime(m.tripSecs)}</small>` : "SCOUT TOWER", a.tower, "", "tower");
        this.tag("s-parade", `PARADE GROUND<small>${m.ranks} troops</small>`, a.parade, "", "parade");
        this.tag("s-hatch", "THE HOLD<small>way down</small>", a.hatch, "gold", "holdview");
      }
      if (stop === "tower") this.tag("s-table", m.mission ? `MAP TABLE<small>squad of ${m.mission.troops} is out</small>` : `MAP TABLE<small>Jarvis plans here</small>`, a.table, "");
      if (stop === "tavern") this.tag("s-stock", `${SUPPLY_NAME[0].toUpperCase()}${SUPPLY_NAME.slice(1)}<small>${Math.round(m.stock)} of ${ECON.stockMax}</small>`, a.stock, m.stock < 25 ? "dim" : "gold");
      if (stop === "gate") this.tag("s-gate", m.mission && m.trip?.leg === "out" ? `SQUAD OF ${m.mission.troops}<small>heading for a tier ${m.mission.tier} cave</small>` : m.mission && m.trip?.leg === "back" ? `SQUAD<small>back from the cave</small>` : `BASE GATE`, a.gate, "");
      if (stop === "parade") this.tag("s-parade2", `${m.ranks} troops<small>archers, level ${p.level}${m.waiting ? `, ${m.waiting} wait for a truck` : ""}</small>`, a.parade, "gold");
    }
    if (show && this.layer === "hold") {
      if (!stop) {
        const h = this.hold.anchors;
        this.tag("h-record", "RECORD", h.record, "", "record");
        this.tag("h-cmd", "COMMANDER", h.commander, "", "commander");
        this.tag("h-train", `TRAINING GROUND<small>${m.batchOn ? `${fmtTime(m.batchSecs)} left` : "ready"}</small>`, h.training, "", "training");
        this.tag("h-locked", "THREE LANES<small>Coming</small>", h.locked, "dim", "locked");
        this.tag("h-fac", `FACTORY<small>${m.truckOn ? `truck ${fmtTime(m.truckSecs)} left` : `${m.trucks} truck${m.trucks === 1 ? "" : "s"}`}</small>`, h.factory, "", "factory");
        this.tag("h-vault", "VAULT", h.vault, "", "vault");
        this.tag("h-lift", "UP TO THE YARD", h.lift, "gold", "yard");
      }
      if (stop === "training" || stop === "locked") {
        if (stop === "training") this.tag("h-archers", m.batchOn ? `ARCHERS<small>batch of ${BATCH}, ${fmtTime(m.batchSecs)} left</small>` : `ARCHERS<small>level ${p.level}, no batch running</small>`, this.hw(-19, FL[1] + 8.3), "gold");
        LANES.slice(1).forEach((l, k) => this.tag(`h-lane${k}`, `${l.name.toUpperCase()}<small>Coming</small>`, this.hw(9 + k * 10, FL[1] + 7.4), "dim"));
      }
      if (stop === "factory") this.tag("h-fbar", m.truckOn ? `BUILDING A TRUCK<small>${fmtTime(m.truckSecs)} left</small>` : `FACTORY<small>${m.trucks} truck${m.trucks === 1 ? "" : "s"}, nothing on the bay</small>`, this.hw(-24.5, FL[2] + 8.5), "gold");
      if (stop === "vault") {
        const amounts = [p.loot, p.cash, p.gems];
        Hold.BANK_X.forEach((x, i) => this.tag(`h-bank${i}`, i < 3 ? `${BANKS[i].name.toUpperCase()}<small>${num(amounts[i])}</small>` : `${BANKS[i].name.toUpperCase()}<small>locked</small>`, this.hw(x, FL[2] + 7.0), i < 3 ? "gold" : "dim"));
      }
      if (stop === "commander") this.tag("h-cmdn", p.commander ? `COMMANDER<small>${POWERS[p.commander.power].name}</small>` : `NO COMMANDER<small>the hall is empty</small>`, this.hw(24, FL[0] + 8.2), p.commander ? "gold" : "dim");
      if (stop === "record") this.tag("h-jar", `JARVIS<small>keeps the record</small>`, this.hw(-31.8, FL[0] + 6.2), "");
    }
    for (const [id, el] of this.tagPool) if (!this.tagUsed.has(id)) el.classList.add("out");
  }

  // ------------------------------------------------------------------ the map's pointer to the base

  private updatePointer() {
    const l = this.host.lead();
    const dist = Math.round(Math.hypot(l.x, l.z - GATE_Z));
    const ptr = this.ptr;
    if (this.active || !this.host.pointerAllowed() || dist < 30) {
      ptr.classList.add("hide");
      return;
    }
    ptr.classList.remove("hide");
    const text = `Base, ${num(dist)} m`;
    if (text !== this.ptrText) {
      this.ptrLabel.textContent = text;
      this.ptrText = text;
    }
    const { w: W, h: H } = this.stageBox;
    this.proj.set(0, this.GY + 9, -2).project(this.camera);
    const behind = this.proj.z > 1;
    let nx = this.proj.x;
    let ny = this.proj.y;
    if (behind) {
      nx = -nx;
      ny = -ny;
    }
    const sx = (nx * 0.5 + 0.5) * W;
    const sy = (-ny * 0.5 + 0.5) * H;
    // The parts of the picture the HUD already uses: the goal panel (top left), the loot and BASE button (top right), the minimap (bottom right).
    const m = { l: W * 0.04, r: W * 0.04, t: H * 0.2, b: H * 0.16 };
    const inside = !behind && sx > m.l && sx < W - m.r && sy > m.t && sy < H - m.b && !(sx > W * 0.78 && sy < H * 0.2) && !(sx > W * 0.82 && sy > H * 0.68);
    const w = ptr.offsetWidth || 120;
    if (inside) {
      ptr.classList.remove("edge");
      ptr.style.transform = `translate(${(sx - w / 2).toFixed(1)}px, ${(sy - 62).toFixed(1)}px)`;
      this.ptrArrow.style.transform = "none";
      return;
    }
    // Off screen: sit on the edge, with the arrow turned toward the base.
    const cx = W / 2;
    const cy = H / 2;
    let dx = sx - cx;
    let dy = sy - cy;
    let ex: number;
    let ey: number;
    if (behind) {
      // Behind the camera: low on the screen, left of the minimap, pointing back.
      ex = cx + W * 0.22;
      ey = H * 0.78;
      dx = dx < 0 ? -0.15 : 0.15;
      dy = 1;
    } else {
      const k = Math.min((W / 2 - m.r) / Math.max(1e-3, Math.abs(dx)), (H / 2 - (dy < 0 ? m.t : m.b)) / Math.max(1e-3, Math.abs(dy)));
      ex = cx + dx * k;
      ey = cy + dy * k;
      // Keep clear of the minimap and the top right corner.
      if (ex > W * 0.8 && ey > H * 0.66) ey = H * 0.66;
      if (ex > W * 0.76 && ey < H * 0.2) ey = H * 0.2;
    }
    ptr.classList.add("edge");
    ptr.style.transform = `translate(${(ex - w / 2).toFixed(1)}px, ${(ey - 22).toFixed(1)}px)`;
    this.ptrArrow.style.transform = `rotate(${(Math.atan2(dy, dx) - Math.PI / 2).toFixed(3)}rad)`;
  }

  private hud(dt: number) {
    this.lastLayout += dt;
    if (this.lastLayout > 0.5) {
      this.lastLayout = 0;
      this.layoutUi();
    }
    this.updatePointer();
    if (!this.active) return;
    this.updateTags();
    liveUpdate(this.cardEl, this.ctx());
    this.cardAcc += dt;
    if (this.cardAcc > 0.4) {
      this.cardAcc = 0;
      this.renderCard();
    }
  }

  // ------------------------------------------------------------------ test hooks

  info() {
    return {
      layer: this.layer,
      stop: this.stop,
      active: this.active,
      leg: this.trip ? this.trip.legs[this.trip.i]?.name ?? null : null,
      legs: this.trip ? this.trip.legs.length : 0,
      carFloor: this.hold.carFloor,
      eye: this.camera.position.toArray(),
      batchOn: this.model.batchOn,
      grads: this.model.grads.map((g) => ({ n: g.n, st: g.st })),
      ranks: this.model.ranks,
      shown: this.surface.shown,
      barrels: this.surface.barrelCount,
      squad: this.surface.squadShown,
      deployed: this.model.deployed,
      waiting: this.model.waiting,
      away: this.model.away,
      trucks: this.model.trucks,
      truckOn: this.model.truckOn,
      truckOut: this.model.truckOut,
      arrival: this.model.arrival ? { ...this.model.arrival } : null,
      stock: this.model.stock,
      morale: this.model.morale.name,
      trip: this.model.trip ? this.model.trip.leg : null,
      bays: Math.min(this.host.rigs().length, MAX_BAYS),
      spares: Math.max(0, Math.min(this.model.trucks, MAX_BAYS) - Math.min(this.host.rigs().length, MAX_BAYS)),
      parked: this.depot.sparesShown,
      arriver: this.depot.arriverShown,
      factory: this.hold.factoryInfo(),
      gold: this.model.p.loot,
      tall: this.tall,
    };
  }
  /** Where the lead truck model stands, for the checks. */
  rigAt(i: number) {
    const r = this.host.rigs()[i]?.view.root.position;
    return r ? { x: r.x, y: r.y, z: r.z } : null;
  }
  /** Page position of a place's tag or a card button, for the checks. */
  box(sel: string) {
    const el = this.root.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }
  /** Skip the walking and finishing animations: everyone in the ranks, the lift at the top (for checks). */
  settle() {
    this.model.settle();
  }
}

function catmull(pts: THREE.Vector3[], s: number, out: THREE.Vector3) {
  const n = pts.length - 1;
  const i = Math.min(n - 1, Math.floor(s));
  const t = s - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[i + 1];
  const p3 = pts[Math.min(n, i + 2)];
  const t2 = t * t;
  const t3 = t2 * t;
  for (const k of ["x", "y", "z"] as const) out[k] = 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
  return out;
}

export type { Snap };

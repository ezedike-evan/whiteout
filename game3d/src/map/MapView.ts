// ?map: the overworld. The player sees the loot count, a line saying what to do next and the minimap; ?debug (or P) adds
// the developer panel (fps, position, biome) and the full list of keys.
//
// Default: drive the snow truck. W / S gas and brake (reverse), A / D steer, Space handbrake, C chase / cab / overview
// camera, mouse wheel zooms, mouse looks around (it drifts back), R puts the truck back on the plateau.
// V switches to a free-fly camera (WASD, Space / E up, C / Q down, Shift fast, wheel speed, F walk). ?fly starts there.
// 1-5 jump to a place, P shows the developer panel. A gamepad drives too: left stick steers, RT gas, LT brake, A handbrake,
// Y camera, X to drive to the nearest cave and to go in.

import * as THREE from "three";
import { VIEW } from "../config";
import { fitStage } from "../core/fit";
import { caveSpec } from "../sim/CaveSpec";
import { PHONE } from "../ui/touch/phone";
import { TouchDrive, type Goal } from "../ui/touch/drive";
import { Talk, type Look } from "../ui/jarvis/Talk";
import { angleDiff, clamp } from "../core/math";
import { createStage, type Stage } from "../render/stage";
import { CONVOY, Convoy } from "../sim/Convoy";
import { Autopilot } from "../sim/Autopilot";
import { OUTPOST, Outposts, type OutpostWorld } from "../sim/Outposts";
import type { RouteWorld } from "../sim/Route";
import { Truck, TRUCK, type TruckEnv, type TruckInput } from "../sim/Truck";
import { createSky } from "../world/level-sky";
import { createWeather } from "../world/level-weather";
import { clearCampaign, loadCampaign, saveCampaign, takeCaveResult } from "./Campaign";
import { Base, type BaseHost, type Shot } from "./base/Base";
import { GATE_Z, LINE_Z } from "./base/layout";
import { applyResult, archerStats, awayOf, batchDone, batchLeft, casualties, collectBatch, collectTruck, deployedOf, ECON, homeOf, moraleOf, newProfile, sanitize, soldiersSoon, startBatch, startTruck, stockNow, tickStock, trucksFor, truckDone, truckLeft, upgrade, waitingOf, type Profile } from "../sim/Economy";
import * as Scouting from "../sim/Scouting";
import { loadProfile, profileOff, saveProfile } from "./Profile";
import { ACCOUNT_EVENT, loadAccount } from "../chain/config";
import { AccountPanel } from "../ui/account";
import { createOutpostView, tierColor, tierCss, type OutpostView } from "./OutpostModel";
import { Places } from "./places/Places";
import { findSites, SITE_KEEP_OUT } from "./places/sites";
import { Scenery } from "./Scenery";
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
  private account?: AccountPanel;
  ready = false;
  readonly stage: Stage;
  readonly terrain: Terrain;
  /** The ruins, fences and drifts: looks only, nothing the truck can hit. */
  readonly scenery: Scenery;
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
  /** The waterfall, mine and forest that players hold (map/places). */
  private holdings!: Places;
  private marks: HTMLCanvasElement;
  private marksKey = "";
  /** Drives the lead truck to a cave by itself. Jarvis will give it orders later; for now the player (or a click) does. */
  readonly pilot = new Autopilot();
  /** The cave the convoy has locked on to (claimed for this patrol), if any. */
  private lockedId: number | null = null;
  /** The base: loot in the vault, soldiers, archer level. Saved in the browser (see Profile.ts). */
  profile!: Profile;
  base!: Base;
  /** Everything that belongs to the map (ground, sky, caves, trucks): hidden while the camera is in the hold under the base. */
  private readonly mapRoot = new THREE.Group();
  private stageEl!: HTMLElement;
  private canvasEl!: HTMLCanvasElement;
  /** Whether the base had the screen last frame (the driving camera snaps back behind the truck when it lets go). */
  private baseWas = false;
  private saveAcc = 0;
  /** The base's rules as plain functions, for the checks in tools/basecheck.mjs. */
  readonly econ = {
    ECON, newProfile, upgrade, startBatch, collectBatch, batchLeft, batchDone, soldiersSoon, casualties, applyResult, archerStats, sanitize,
    startTruck, collectTruck, truckLeft, truckDone, trucksFor, deployedOf, awayOf, homeOf, waitingOf, stockNow, tickStock, moraleOf, Scouting,
  };
  /** Loot in the vault, and caves cleared so far. */
  get loot() {
    return this.profile.loot;
  }
  get cleared() {
    return this.profile.cleared;
  }
  /** Tests set this to look at where a cave would send the page instead of going there. */
  noNavigate = false;
  lastCaveUrl = "";
  private prompt!: HTMLElement;
  private toast!: HTMLElement;
  private toastUntil = 0;
  private route: { mesh: THREE.Mesh; starts: number[]; version: number } | null = null;
  private acc = 0;
  /** 0 chase, 1 cab, 2 overview. */
  camMode = 0;
  private camYaw = 0;
  private yawOff = 0;
  private pitchOff = 0;
  private lastLook = -10;
  private zoom = 1;
  private camPos = new THREE.Vector3();
  private lookDir = new THREE.Vector3();
  private snapCam = true;
  private fov = 66;
  private pad = { camHeld: false, goHeld: false };
  private pos = new THREE.Vector3(0, 30, 70);
  private yaw = 0;
  private pitch = -0.28;
  private speed = 34;
  private keys = new Set<string>();
  /** The thumbs' controls, on a phone, and what they ask of the truck. */
  private touch: TouchDrive | null = null;
  private readonly thumbs = { throttle: 0, steer: 0, handbrake: false };
  /** Driving on its own to the named place on the stage (not to a cave). */
  private toPlace = false;
  /** Jarvis, whom the player can talk to. */
  talk?: Talk;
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
  private quality = { auto: !new URLSearchParams(location.search).has("noauto"), scale: PHONE ? 0.8 : 1, bad: 0, frames: 0, ms: 0 };
  private showOverlay = false;
  private shotMode = false;

  constructor(canvas: HTMLCanvasElement, stageEl: HTMLElement, overlay: HTMLElement) {
    const q = new URLSearchParams(location.search);
    this.stage = createStage(canvas);
    fitStage(stageEl, overlay, () => {
      this.camera.aspect = VIEW.w / VIEW.h;
      this.camera.updateProjectionMatrix();
      this.stage.resize(this.quality.scale);
    });
    // On a phone the overlay's scaled-down letters would be too small to read: the map's words and cards go in a
    // layer of their own instead, in real pixels, above the thumbs' controls.
    let ui = overlay;
    if (PHONE) {
      ui = document.createElement("div");
      ui.className = "map-ui";
      document.body.append(ui);
    }
    const { scene } = this.stage;
    this.stageEl = stageEl;
    this.canvasEl = canvas;
    scene.add(this.mapRoot);
    scene.fog = new THREE.Fog(HAZE, VIEW_RANGE.fogNear, VIEW_RANGE.fogFar);
    scene.background = new THREE.Color(HAZE);
    this.terrain = new Terrain(Number(q.get("seed") ?? 7) | 0);
    this.sky.mesh.renderOrder = 3;
    this.scenery = new Scenery(this.terrain);
    this.mapRoot.add(this.terrain.group, this.scenery.group, this.sky.mesh, this.weather.snow);
    // The named places are found before the caves rise, so the caves keep clear of them.
    const sites = findSites(this.outpostWorld());
    const world = this.outpostWorld();
    this.holdings = new Places(
      {
        scene: this.mapRoot,
        ui,
        profile: () => this.profile,
        halt: () => {
          this.keys.clear();
          this.cancelLock();
          if (document.pointerLockElement) document.exitPointerLock?.();
        },
        fight: () => this.enterSiege(),
        travel: (key) => this.travelTo(key),
        picked: (name) => this.talk?.about(name),
        worldClosed: () => this.talk?.mapClosed(),
      },
      world,
      sites,
    );
    world.onRoad = (x, z) => this.terrain.onRoad(x, z) || sites.some((s) => Math.hypot(s.x - x, s.z - z) < SITE_KEEP_OUT);
    this.outposts = new Outposts(world, this.terrain.seed, Math.max(0, Number(q.get("outposts") ?? OUTPOST.count) | 0));
    this.env = {
      heightAt: (x, z) => this.terrain.heightAt(x, z),
      gripAt: (x, z) => this.terrain.gripAt(x, z),
      limit: MAP.size / 2 - 8,
      obstacles: (x, z, r, out) => {
        this.terrain.solidsNear(x, z, r, out);
        this.outposts.obstacles(x, z, r, out);
        this.holdings.obstacles(x, z, r, out);
      },
    };
    this.control = q.has("fly") ? "fly" : "drive";
    this.profile = loadProfile(q);
    // ?soldiers=N sets the convoy for a check; otherwise it is the soldiers the barracks have.
    if (q.has("soldiers")) {
      this.profile.soldiers = Math.max(0, Number(q.get("soldiers")) | 0);
      this.profile.trucks = trucksFor(this.profile.soldiers);
    }
    this.convoy.reset(0, 24, 0, deployedOf(this.profile));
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
    this.buildHud(ui);
    this.clean(this.shotMode);
    if (q.has("debug") && !this.shotMode) this.setOverlay(true);
    this.resume(q);
    // From Discord: open Jarvis (`?map&talk`, `?map&talk=orders`), or ask whether that Discord name is theirs (`&discord=`).
    if (q.has("talk") || q.has("discord")) {
      const [look, link] = [q.get("talk") === "orders" ? "orders" : "say", q.get("discord") ?? undefined] as const;
      history.replaceState(null, "", "/?map");
      this.openTalk(look, link);
    }
    // Back from a card payment (`?map&bought`): open the Commander room and wait for it to be minted.
    if (q.has("bought")) {
      this.base.open("commander", true);
      void this.base.room.awaitPurchase();
      history.replaceState(null, "", "?map");
    }

    // Compile every shader before the first frame so there is no hitch.
    this.stage.warm(this.camera);
    this.ready = true;
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ going into a cave and coming back

  /** The HUD that belongs to the game itself (not the debug overlay): the cave prompt, a message line and the loot count. */
  private buildHud(ui: HTMLElement) {
    const css = document.createElement("style");
    css.textContent = `
      .mh { position:absolute; inset:0; pointer-events:none; font:400 26px/1.1 var(--game-font,"Lilita One"),system-ui,sans-serif; color:#f4f8ff; letter-spacing:.03em; }
      .mh .prompt { position:absolute; left:50%; bottom:92px; transform:translateX(-50%); padding:12px 22px; border-radius:14px; background:rgba(13,17,36,.82); border:3px solid var(--tier,#ffd166); pointer-events:auto; cursor:pointer; display:none; text-align:center; text-shadow:0 2px 0 #14182b; }
      .mh .prompt small { display:block; margin-top:4px; font:600 14px/1.2 system-ui,sans-serif; color:#bfd3f3; letter-spacing:0; }
      .mh .goal { position:absolute; left:14px; top:14px; width:min(330px,46vw); padding:12px 16px 13px; border-radius:12px; background:rgba(13,17,36,.82); }
      .mh .goal.under { top:232px; }
      .mh .goal b { display:block; font-weight:400; font-size:22px; color:#ffd166; text-shadow:0 2px 0 #14182b; }
      .mh .goal p { margin:6px 0 0; font:600 15px/1.45 system-ui,sans-serif; color:#f4f8ff; letter-spacing:0; }
      .mh .goal .keys { display:flex; flex-wrap:wrap; gap:4px 12px; margin-top:9px; font:600 13px/1.4 system-ui,sans-serif; color:#bfd3f3; letter-spacing:0; }
      .mh .goal kbd { font:inherit; padding:0 6px; border-radius:5px; background:#1b2244; color:#f4f8ff; }
      .mh .toast { position:absolute; left:50%; top:70px; transform:translateX(-50%); padding:10px 20px; border-radius:12px; background:rgba(13,17,36,.85); border:3px solid #ffd166; display:none; text-shadow:0 2px 0 #14182b; }
      .mh .basebtn { position:absolute; right:16px; top:56px; padding:6px 14px; border-radius:12px; border:2px solid #ffd166; background:rgba(13,17,36,.78); color:#ffd166; font:inherit; font-size:18px; cursor:pointer; pointer-events:auto; text-shadow:0 2px 0 #14182b; }
      .mh .clanbtn { right:150px; }
      .mh .worldbtn { right:236px; }
      .mh .jarvisbtn { right:334px; }
      .base-on .mh .clanbtn, .base-on .mh .worldbtn, .base-on .mh .jarvisbtn { display:none; }
      .mh .basebtn:hover { background:#ffd166; color:#14182b; text-shadow:none; }
      .base-on .mh .toast { left:calc(50% + 150px); max-width:520px; text-align:center; }
      .base-on .mh .goal, .base-on .mh .prompt, .base-on .mh .loot, .base-on .mp .mini { display:none !important; }
      .mh .loot { position:absolute; right:16px; top:14px; padding:6px 14px; border-radius:12px; background:rgba(13,17,36,.7); font-size:20px; color:#ffd166; text-shadow:0 2px 0 #14182b; }
    `;
    document.head.append(css);
    const root = document.createElement("div");
    root.className = "mh";
    this.goal = document.createElement("div");
    this.goal.className = "goal";
    this.prompt = document.createElement("div");
    this.prompt.className = "prompt";
    this.prompt.addEventListener("click", () => this.enterCave());
    this.toast = document.createElement("div");
    this.toast.className = "toast";
    this.lootPill = document.createElement("div");
    this.lootPill.className = "loot";
    this.baseBtn = document.createElement("button");
    this.baseBtn.className = "basebtn";
    this.baseBtn.textContent = "BASE (B)";
    // It never takes the focus, so Space (the handbrake) cannot press it again.
    this.baseBtn.tabIndex = -1;
    this.baseBtn.addEventListener("pointerdown", (e) => e.preventDefault());
    this.baseBtn.addEventListener("click", () => {
      this.keys.clear();
      this.base.toggle();
    });
    this.baseBtn.title = "Go to your base, or back to the map";
    this.base = new Base(this.baseHost());
    this.base.onChange = () => {
      // Recruits join the convoy at once; training shows in the next cave.
      if (this.convoy.soldiers !== deployedOf(this.profile)) {
        this.convoy.setSoldiers(deployedOf(this.profile));
        this.syncRigs();
      }
      saveProfile(this.profile);
      this.updateHud(true);
    };
    // The account panel sits under the loot and the BASE button. A signed-in player gets their Commander straight away.
    this.account = PHONE ? new AccountPanel(72) : new AccountPanel(104, this.baseBtn);
    if (PHONE) this.buildTouch();
    if (new URLSearchParams(location.search).has("clean")) this.account.show(false);
    window.addEventListener(ACCOUNT_EVENT, () => this.base.room.accountChanged());
    if (loadAccount()) queueMicrotask(() => this.base.room.accountChanged());
    const clanBtn = document.createElement("button");
    clanBtn.className = "basebtn clanbtn";
    clanBtn.textContent = "CLAN";
    clanBtn.tabIndex = -1;
    clanBtn.addEventListener("pointerdown", (e) => e.preventDefault());
    clanBtn.addEventListener("click", () => {
      this.keys.clear();
      if (this.holdings.isOpen) this.holdings.close();
      else this.holdings.openClan();
    });
    clanBtn.title = "Your clan: invite, join, send troops";
    const worldBtn = document.createElement("button");
    worldBtn.className = "basebtn worldbtn";
    worldBtn.textContent = "WORLD";
    worldBtn.tabIndex = -1;
    worldBtn.addEventListener("pointerdown", (e) => e.preventDefault());
    worldBtn.addEventListener("click", () => {
      this.keys.clear();
      if (this.holdings.isOpen) this.holdings.close();
      else this.holdings.openWorld();
    });
    worldBtn.title = "The world map: every place, and travel to it (M)";
    const jarvisBtn = document.createElement("button");
    jarvisBtn.className = "basebtn jarvisbtn";
    jarvisBtn.textContent = "JARVIS";
    jarvisBtn.tabIndex = -1;
    jarvisBtn.addEventListener("pointerdown", (e) => e.preventDefault());
    jarvisBtn.addEventListener("click", () => this.openTalk());
    jarvisBtn.title = "Ask Jarvis what to do (J)";
    root.append(this.goal, this.prompt, this.toast, this.lootPill, this.baseBtn, clanBtn, worldBtn, jarvisBtn);
    ui.append(root);
    this.updateHud(true);
  }

  /** What the base needs from the map: the scene, the convoy's drawn trucks and the few things it must stop or restore. */
  private baseHost(): BaseHost {
    return {
      stage: this.stageEl,
      canvas: this.canvasEl,
      scene: this.stage.scene,
      camera: this.camera,
      profile: () => this.profile,
      gy: (x, z) => this.terrain.heightAt(x, z),
      rigs: () => this.rigs,
      lead: () => ({ x: this.truck.s.x, z: this.truck.s.z, yaw: this.truck.s.yaw }),
      lineUp: () => {
        // The convoy just outside the gate, facing north, ready to drive.
        this.convoy.reset(0, LINE_Z - 1, 0, deployedOf(this.profile));
        this.syncRigs();
        this.poseTruck(1);
      },
      chase: (x, z, yaw) => this.chaseShot(x, z, yaw),
      mapVisible: (on) => (this.mapRoot.visible = on),
      halt: () => {
        this.keys.clear();
        this.cancelLock();
        if (document.pointerLockElement) document.exitPointerLock?.();
        if (this.control !== "drive") this.toggleControl();
        this.yawOff = this.pitchOff = 0;
      },
      setFov: (f) => {
        this.fov = f;
        this.camera.fov = f;
        this.camera.updateProjectionMatrix();
      },
      say: (t, s) => this.say(t, s),
      pointerAllowed: () => !this.shotMode && this.control === "drive",
    };
  }

  /** Where the driving camera sits for a truck standing at (x, z) facing `yaw` (the same place driveCamera settles on at rest). */
  private chaseShot(x: number, z: number, yaw: number): Shot {
    const g = this.terrain.heightAt(x, z);
    const bx = Math.sin(yaw);
    const bz = Math.cos(yaw);
    return { eye: new THREE.Vector3(x + bx * 7.6, g + 4.6, z + bz * 7.6), look: new THREE.Vector3(x - bx * 3, g + 1.9, z - bz * 3), fov: 66 };
  }

  private lootPill!: HTMLElement;
  private baseBtn!: HTMLButtonElement;
  private goal!: HTMLElement;
  private hudKey = "";

  private say(text: string, seconds = 4) {
    this.toast.textContent = text;
    this.toast.style.display = "block";
    this.toastUntil = this.time + seconds;
  }

  private updateHud(force = false) {
    if (this.time > this.toastUntil) this.toast.style.display = "none";
    const locked = this.lockedId !== null ? this.outposts.get(this.lockedId) : undefined;
    const ready = this.pilot.state === "arrived" && !!locked;
    const pad = !!navigator.getGamepads?.().find((g) => g?.connected);
    const key = `${ready}:${locked?.tier}:${this.loot}:${this.cleared}:${this.pilot.state}:${pad}`;
    if (key === this.hudKey && !force) return;
    this.hudKey = key;
    this.showGoal(pad, locked?.tier);
    this.prompt.style.display = ready ? "block" : "none";
    if (ready && locked) {
      this.prompt.style.setProperty("--tier", tierCss(locked.tier));
      this.prompt.innerHTML = PHONE ? `Go into the tier ${locked.tier} cave` : `ENTER · go into the tier ${locked.tier} cave<small>X to leave it for now</small>`;
    }
    this.lootPill.textContent = `LOOT ${this.loot} · CAVES CLEARED ${this.cleared}`;
    this.base?.refresh();
  }

  /** One sentence on what to do next, and only the keys that matter. */
  private showGoal(pad: boolean, tier: number | undefined) {
    const k = (s: string) => `<kbd>${s}</kbd>`;
    const go = pad ? k("X") : k("O");
    const state = this.pilot.state;
    const next =
      state === "driving" && tier
        ? `Driving to a tier ${tier} cave. Steer or brake to take the wheel back.`
        : state === "arrived" && tier
          ? `You are at the cave. Go in with ${pad ? k("X") : k("Enter")}.`
          : state === "stuck" || state === "noRoute"
            ? `No way through to that cave. Pick another with ${go}.`
            : this.cleared === 0
              ? `Snowbeasts hold the caves. Press ${go} to drive to the nearest one${pad ? "." : ", or click a dot on the small map."}`
              : `Press ${go} for the next cave. Higher tiers pay more loot.`;
    const keys = pad ? [`${k("RT")} drive`, `${k("Y")} camera`] : [`${k("W A S D")} drive`, `${k("B")} your base`, `${k("J")} Jarvis`, `${k("C")} camera`];
    this.goal.innerHTML = `<b>CLEAR THE CAVES</b><p>${next}</p><div class="keys">${keys.map((x) => `<span>${x}</span>`).join("")}</div>`;
  }

  private persist() {
    const t = this.truck.s;
    saveCampaign({
      seed: this.terrain.seed,
      soldiers: this.convoy.soldiers,
      truck: { x: t.x, z: t.z, yaw: t.yaw },
      outposts: this.outposts.snapshot(),
      caveId: this.lockedId,
      loot: this.loot,
      cleared: this.cleared,
      profile: this.profile,
    });
  }

  /**
   * At the cave and ready: save where everything is and go into the fight. The cave page sends the player back here with
   * the result. Returns the address it goes to (tests read it with `noNavigate`).
   */
  enterCave(): string | null {
    if (this.base.active || this.pilot.state !== "arrived" || this.lockedId === null) return null;
    const o = this.outposts.get(this.lockedId);
    if (!o) return null;
    // The supplies as they are now: the cave reads them to know how the soldiers feel.
    saveProfile(this.profile);
    this.persist();
    const back = new URLSearchParams(location.search);
    back.delete("cave");
    back.set("resume", "");
    const url = `?cave=${o.tier}&return=${encodeURIComponent("?" + back.toString())}`;
    this.lastCaveUrl = url;
    if (!this.noNavigate) location.assign(url);
    return url;
  }

  /** Put a place of the world on the stage and land the truck at its gate. */
  private travelTo(key: string) {
    const s = this.holdings.travel(key);
    if (!s) return;
    this.cancelLock();
    this.convoy.reset(s.x + Math.sin(s.yaw) * 24, s.z + Math.cos(s.yaw) * 24, s.yaw, deployedOf(this.profile));
    this.syncRigs();
    this.snapCam = true;
    this.holdings.open(s);
  }

  /** Into the fight for a named place (Places left what to fight in the tab's storage). */
  private enterSiege() {
    saveProfile(this.profile);
    this.persist();
    const back = new URLSearchParams(location.search);
    back.delete("siege");
    back.set("resume", "");
    const url = `?siege&return=${encodeURIComponent("?" + back.toString())}`;
    this.lastCaveUrl = url;
    if (!this.noNavigate) location.assign(url);
  }

  /** Back from a cave (`?map&resume`): the convoy is where it was, and the result of the fight is applied. */
  private resume(q: URLSearchParams) {
    if (!q.has("resume")) {
      clearCampaign();
      return;
    }
    const c = loadCampaign();
    if (!c || c.seed !== this.terrain.seed) return;
    this.outposts.restore(c.outposts);
    this.convoy.reset(c.truck.x, c.truck.z, c.truck.yaw, c.soldiers);
    this.syncRigs();
    this.snapCam = true;
    // The base as it was when the convoy went in (the page that goes into a cave may have saving off).
    this.profile = c.profile ? sanitize(c.profile) : this.profile;
    const r = takeCaveResult();
    if (c.caveId !== null) {
      if (r?.result === "won") this.outposts.clear(c.caveId);
      else this.outposts.release(c.caveId);
      if (r) {
        // The fighters were the convoy that went in (`c.soldiers`); their losses come out of the army.
        const e = applyResult(this.profile, { ...r, deployed: c.soldiers });
        if (this.convoy.soldiers !== deployedOf(this.profile)) {
          this.convoy.setSoldiers(deployedOf(this.profile));
          this.syncRigs();
        }
        const lostText = e.lost ? ` · ${e.lost} SOLDIER${e.lost === 1 ? "" : "S"} LOST` : "";
        if (r.result === "won") this.say(`CAVE CLEARED · +${e.loot} LOOT${lostText}`, 6);
        else this.say((r.result === "lost" ? "LOFI FELL · THE CAVE STANDS" : "BACK FROM THE CAVE · IT STANDS") + lostText, 5);
      }
    }
    saveProfile(this.profile);
    this.lockedId = null;
    this.persist();
    this.updateHud(true);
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
        this.mapRoot.add(v.root);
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

  /** How far the worst follower is behind its place, so the autopilot can wait for the line. */
  private convoyStretch(): number {
    let worst = 0;
    for (let i = 1; i <= this.convoy.followers.length; i++) worst = Math.max(worst, this.convoy.gapError(i));
    return worst;
  }

  private routeWorld(): RouteWorld {
    return {
      heightAt: this.env.heightAt,
      lakeAt: (x, z) => this.terrain.lakeAt(x, z),
      limit: this.env.limit,
      obstacles: this.env.obstacles,
    };
  }

  /** Where the convoy parks for a cave: in front of its mouth, clear of the rock. */
  stagingPoint(o: { x: number; z: number; yaw: number }) {
    const d = OUTPOST.solidRadius + 17;
    return { x: o.x - Math.sin(o.yaw) * d, z: o.z - Math.cos(o.yaw) * d };
  }

  /**
   * Lock on to a cave (the given one, or the nearest open one) and let the autopilot drive the convoy there.
   * The cave is claimed for this patrol, so nobody else can take it. Returns false when there is no free cave or no way.
   */
  lockCave(id?: number): boolean {
    if (this.control !== "drive" || this.base.active) return false;
    let o = id === undefined ? undefined : this.outposts.get(id);
    if (id === undefined) {
      let bd = Infinity;
      for (const c of this.outposts.list) {
        if (c.state !== "open") continue;
        const d = Math.hypot(c.x - this.truck.s.x, c.z - this.truck.s.z);
        if (d < bd) {
          bd = d;
          o = c;
        }
      }
    }
    if (!o || o.state !== "open") return false;
    this.cancelLock();
    if (!this.outposts.claim(o.id, 1)) return false;
    if (!this.pilot.go(this.routeWorld(), this.truck, this.stagingPoint(o), () => performance.now())) {
      this.outposts.release(o.id);
      return false;
    }
    this.lockedId = o.id;
    return true;
  }

  /** Let go: the autopilot stops, and the cave is free for a patrol again. */
  cancelLock() {
    if (this.lockedId !== null) this.outposts.release(this.lockedId);
    this.lockedId = null;
    this.toPlace = false;
    this.pilot.cancel();
  }

  /** Let the autopilot drive to the gate of the named place on the stage. */
  private driveToPlace() {
    const s = this.holdings.sites[0];
    if (!s || this.control !== "drive" || this.base.active) return;
    this.cancelLock();
    this.toPlace = this.pilot.go(this.routeWorld(), this.truck, { x: s.x + Math.sin(s.yaw) * 24, z: s.z + Math.cos(s.yaw) * 24 }, () => performance.now());
  }

  private openTalk(look: Look = "say", link?: string) {
    if (this.base.active) return;
    this.holdings.close();
    this.talk ??= new Talk({
      stage: this.stageEl,
      halt: () => {
        this.keys.clear();
        this.cancelLock();
        if (document.pointerLockElement) document.exitPointerLock?.();
      },
      accept: (o, step) => this.holdings.carryOut(o, step),
      map: (on) => (on ? this.holdings.openWorld() : this.holdings.world.close()),
      trip: (to, note) => this.holdings.world.trip(to, note),
      signIn: () => this.account?.show(true),
      news: async (address) => {
        const t = await import("../chain/territory");
        const base = t.open() ? await t.readBase(address) : null;
        if (!base) return "You have no base yet. Go to any place, open it, and set one up there. Then I can help.";
        const [{ clanNews }, o] = await Promise.all([import("../chain/clanNews"), import("../chain/orders")]);
        const [{ report, places }, orders] = await Promise.all([clanNews(address, base, base.clan ? await t.readClan(base.clan) : null), o.readOrders(address).catch(() => null)]);
        const did = o.deedsSince(address, orders);
        if (did) return [did, report.find((r) => r.level === 3)?.text].filter(Boolean).join(" ");
        if (report.length) return [report[0].text, report[0].advice].filter(Boolean).join(" ");
        return places ? `Quiet since you last looked. Nobody has marched on your ${places === 1 ? "place" : `${places} places`}. What do you need?` : null;
      },
    });
    if (link) void this.talk.linkTo(link);
    else this.talk.open(look);
  }

  /** The thumbs' controls: they press the same things the keys do. */
  private buildTouch() {
    const account = this.account!;
    account.show(false);
    let panel = false;
    this.touch = new TouchDrive({
      drive: this.thumbs,
      look: (dx, dy) => this.lookBy(dx * 2.2, dy * 1.6),
      tap: (x, y) => {
        if (panel) return account.show((panel = false));
        const r = this.canvasEl.getBoundingClientRect();
        this.pickCaveOnScreen(((x - r.left) / r.width) * 2 - 1, -(((y - r.top) / r.height) * 2 - 1));
      },
      goals: () => this.goals(),
      go: (id) => (id === "place" ? this.driveToPlace() : this.lockCave(Number(id))),
      nearest: () => this.lockCave(),
      camera: () => (this.camMode = (this.camMode + 1) % 3),
      world: () => this.holdings.openWorld(),
      clan: () => this.holdings.openClan(),
      base: () => this.base.toggle(),
      jarvis: () => this.openTalk(),
      account: () => account.show((panel = !panel)),
      line: () => this.touchLine(),
      gold: () => `${this.loot} gold`,
      who: () => loadAccount()?.name ?? (loadAccount() ? "You" : "Sign in"),
    });
  }

  /** Layout C's list: the two nearest caves, and the named place. */
  private goals(): Goal[] {
    const { x, z } = this.truck.s;
    const far = (o: { x: number; z: number }) => Math.hypot(o.x - x, o.z - z);
    const meters = (d: number) => `${Math.max(10, Math.round(d / 10) * 10)} m`;
    const caves = this.outposts.list
      .filter((o) => o.state === "open" || o.id === this.lockedId)
      .sort((a, b) => Number(b.id === this.lockedId) - Number(a.id === this.lockedId) || far(a) - far(b))
      .slice(0, 2);
    const out: Goal[] = caves.map((o) => {
      const c = caveSpec(o.tier);
      return { id: String(o.id), name: `Cave, tier ${o.tier}`, about: `${c.loot} gold`, far: meters(far(o)), color: tierCss(o.tier), on: o.id === this.lockedId };
    });
    const s = this.holdings.sites[0];
    if (s) out.push({ id: "place", name: s.name, about: s.resource, far: meters(far(s)), on: this.toPlace });
    return out;
  }

  private touchLine() {
    const st = this.pilot.state;
    const tier = this.lockedId === null ? undefined : this.outposts.get(this.lockedId)?.tier;
    if (st === "driving") return tier ? `Driving to the tier ${tier} cave. Steer to take over.` : `Driving to ${this.holdings.sites[0]?.name}. Steer to take over.`;
    if (st === "stuck" || st === "noRoute") return "No way through. Pick another place.";
    if (st === "arrived" || this.holdings.canOpen) return "";
    return this.cleared ? "" : "Snowbeasts hold the caves. Drive to one and clear it.";
  }

  /** Turn the view round the truck; it drifts back behind it when left alone. */
  private lookBy(dx: number, dy: number) {
    const lim = this.camMode === 1 ? 2.2 : Math.PI;
    this.yawOff = clamp(this.yawOff - dx * 0.0022, -lim, lim);
    this.pitchOff = clamp(this.pitchOff - dy * 0.0022, -0.6, 0.9);
    this.lastLook = this.time;
  }

  /** Tap on the map or the minimap: lock the nearest open cave to that spot (within `maxPx` of it). */
  private pickCaveOnScreen(nx: number, ny: number, maxPx = 48) {
    const v = new THREE.Vector3();
    const w = this.stage.renderer.domElement.clientWidth;
    const h = this.stage.renderer.domElement.clientHeight;
    let best: number | null = null;
    let bd = maxPx;
    for (const o of this.outposts.list) {
      if (o.state !== "open") continue;
      v.set(o.x, this.terrain.heightAt(o.x, o.z) + 3, o.z).project(this.camera);
      if (v.z > 1) continue;
      const d = Math.hypot(((v.x - nx) * w) / 2, ((v.y - ny) * h) / 2);
      if (d < bd) {
        bd = d;
        best = o.id;
      }
    }
    if (best !== null) this.lockCave(best);
  }

  /** Test hook: where a cave appears on the screen, in CSS pixels from the top left of the page. */
  screenOf(id: number): { x: number; y: number } | null {
    const o = this.outposts.get(id);
    if (!o) return null;
    const v = new THREE.Vector3(o.x, this.terrain.heightAt(o.x, o.z) + 3, o.z).project(this.camera);
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Test hook: how a planned route fares, without driving it. */
  routeCheck(id: number) {
    const o = this.outposts.get(id);
    if (!o) return null;
    const g = this.stagingPoint(o);
    const pilot = new Autopilot();
    const truck = new Truck();
    truck.reset(0, 24, 0);
    const ok = pilot.go(this.routeWorld(), truck, g, () => performance.now());
    if (!ok || !pilot.path) return { ok: false };
    const path = pilot.path;
    const sol: number[] = [];
    let blocked = 0;
    let steepest = 0;
    let ph = this.terrain.heightAt(path.x[0], path.z[0]);
    const p = { x: 0, z: 0 };
    for (let d = 0; d <= path.length; d += 2) {
      path.at(d, p);
      sol.length = 0;
      this.env.obstacles(p.x, p.z, TRUCK.radius + 0.4, sol);
      if (sol.length) blocked++;
      const h = this.terrain.heightAt(p.x, p.z);
      if (d > 0) steepest = Math.max(steepest, Math.abs(h - ph) / 2);
      ph = h;
    }
    return { ok: true, length: path.length, straight: Math.hypot(g.x, g.z - 24), blocked, steepest, ms: pilot.planMs, points: path.count, end: Math.hypot(path.x[path.count - 1] - g.x, path.z[path.count - 1] - g.z) };
  }

  /** A tap on the minimap, in its own 176-pixel coordinates. */
  pickCaveOnMinimap(mx: number, my: number) {
    let best: number | null = null;
    let bd = 12;
    for (const o of this.outposts.list) {
      if (o.state !== "open") continue;
      const d = Math.hypot((o.x / MAP.size + 0.5) * 176 - mx, (o.z / MAP.size + 0.5) * 176 - my);
      if (d < bd) {
        bd = d;
        best = o.id;
      }
    }
    if (best !== null) this.lockCave(best);
  }

  /** Put the truck (or the camera) in front of an outpost's mouth, facing it. (A test and debug helper: no key does this.) */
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
      // While the base is on screen it owns the keys (B goes home or back out; Esc steps back).
      if (this.base.onKey(e)) {
        this.keys.clear();
        return;
      }
      // The card at a place's gate owns the keys while it is open.
      if (this.holdings.isOpen) {
        if (e.code === "Escape") this.holdings.close();
        return;
      }
      if (this.talk?.isOpen) {
        if (e.code === "Escape") this.talk.close();
        return;
      }
      if (e.code === "KeyJ") {
        this.openTalk();
        return;
      }
      if (e.code === "KeyM") {
        this.holdings.openWorld();
        return;
      }
      if (e.code === "Enter" && this.holdings.canOpen && this.pilot.state !== "arrived") {
        this.holdings.open();
        return;
      }
      this.keys.add(e.code);
      // Free soldiers from the keyboard would make the barracks pointless: only in a test setup, which saves nothing.
      if ((e.code === "Minus" || e.code === "Equal") && profileOff()) this.setSoldiers(this.convoy.soldiers + (e.code === "Equal" ? 1 : -1) * (e.shiftKey ? 1 : CONVOY.perTruck));
      else if (e.code === "KeyV") this.toggleControl();
      else if (e.code === "KeyO") this.lockCave();
      else if (e.code === "KeyX") this.cancelLock();
      else if (e.code === "Enter") this.enterCave();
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
    canvas.addEventListener("click", (e) => {
      if (this.base.active || PHONE) return;
      // From the overview camera a tap picks a cave; otherwise a click grabs the mouse for looking around.
      if (this.control === "drive" && this.camMode === 2) {
        const r = canvas.getBoundingClientRect();
        this.pickCaveOnScreen(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
        return;
      }
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    });
    window.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement !== canvas) return;
      if (this.control === "drive") {
        this.lookBy(e.movementX, e.movementY);
        return;
      }
      this.yaw -= e.movementX * 0.0022;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022, -1.5, 1.5);
    });
    window.addEventListener(
      "wheel",
      (e) => {
        if (this.base.active) return;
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

  /** The developer panel and the long key list. The minimap is part of the game and stays. */
  private setOverlay(on: boolean) {
    this.showOverlay = on;
    this.panel.style.display = this.hint.style.display = on ? "block" : "none";
    this.goal?.classList.toggle("under", on);
  }

  // ------------------------------------------------------------------ frame

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(real, 0.1);
    this.time += dt;
    const inBase = this.base.active;
    this.stepTruck(dt);
    if (!inBase) this.poseTruck(dt);
    this.syncOutposts();
    this.syncRoute();
    this.updateHud();
    if (inBase) {
      // The base flies the camera; the driving camera starts again from behind the truck when it lets go.
    } else if (this.control === "drive") this.driveCamera(dt);
    else {
      this.move(dt);
      this.updateCamera();
    }
    this.base.frame(dt);
    this.holdings.frame(this.camera, this.truck.s, !inBase && !this.shotMode);
    this.touch?.update(!inBase && !this.shotMode && !this.holdings.isOpen && !this.talk?.isOpen);
    // The tavern's supplies run down by the clock, so the saved number is brought up now and then (a cave reads it when the convoy walks in).
    this.saveAcc += dt;
    if (this.saveAcc > 15) {
      this.saveAcc = 0;
      saveProfile(this.profile);
    }
    if (inBase !== this.baseWas) {
      this.baseWas = inBase;
      document.body.classList.toggle("base-on", inBase);
      this.baseBtn.textContent = PHONE ? "Back to the map" : inBase ? "BACK TO MAP (B)" : "BASE (B)";
      document.documentElement.classList.toggle("upright-ok", inBase);
      if (!inBase) this.snapCam = true;
    }
    const t = this.terrain;
    // The ground is drawn around the camera (not around the fly camera's last spot).
    const cam = this.camera.position;
    this.hud.shown = this.mapRoot.visible ? t.cull(cam.x, cam.z, this.base.cullRange()) : 0;
    this.stage.indoors(this.base.underground);
    if (!this.base.underground) {
      this.scenery.update(dt, cam, this.convoy.all(), [...this.outposts.list, ...this.holdings.sites], this.outposts.version);
      this.weather.update(this.time);
      this.sky.setTime(this.time);
    }
    const r = this.stage.renderer;
    r.info.reset();
    // The sun's shadows follow whoever is being looked at: the truck, the fly camera or the base.
    const eye = this.camera.position;
    const f = this.control === "drive" && !this.base.active ? this.truckView.root.position : eye;
    const look = this.camera.getWorldDirection(this.lookDir);
    const wide = this.base.active || this.camMode === 2 || this.control === "fly" ? 95 : 46;
    this.stage.shadeAround(f.x + look.x * wide * 0.6, t.heightAt(f.x, f.z), f.z + look.z * wide * 0.6, wide);
    this.stage.draw(this.camera);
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
      const x = !!pad.buttons[2]?.pressed;
      if (x && !this.pad.goHeld && !this.base.isOpen) {
        if (this.pilot.state === "arrived") this.enterCave();
        else if (this.pilot.state !== "driving") this.lockCave();
      }
      this.pad.goHeld = x;
    }
    throttle = throttle || this.thumbs.throttle;
    steer = steer || this.thumbs.steer;
    handbrake = handbrake || this.thumbs.handbrake;
    // Only the truck when it is being driven.
    if (this.control !== "drive") return { throttle: 0, steer: 0, handbrake: false };
    return { throttle, steer, handbrake };
  }

  /** Run the truck on a fixed 60 Hz step, whatever the frame rate. */
  private stepTruck(dt: number) {
    const STEP = 1 / 60;
    this.acc = Math.min(this.acc + dt, 0.25);
    if (this.base.active) {
      // At the base the convoy stands still (its trucks are parked by the base); the caves out on the map go on rising and sinking.
      while (this.acc >= STEP) {
        this.outposts.step(STEP);
        this.acc -= STEP;
      }
      return;
    }
    const manual = this.readDriveInput();
    // Any touch of the pedals, wheel or handbrake takes the wheel back from the autopilot.
    const hands = manual.throttle !== 0 || manual.steer !== 0 || manual.handbrake;
    if (hands && (this.lockedId !== null || this.toPlace)) this.cancelLock();
    while (this.acc >= STEP) {
      const auto = this.pilot.state === "driving" || this.pilot.state === "arrived";
      this.convoy.step(STEP, auto ? this.pilot.step(STEP, this.truck, this.convoyStretch()) : manual, this.env);
      this.outposts.step(STEP);
      // The cave was cleared (or taken away) while we were heading there: stop.
      if (this.lockedId !== null && this.outposts.get(this.lockedId)?.state !== "claimed") {
        this.lockedId = null;
        this.pilot.cancel();
      }
      this.acc -= STEP;
    }
  }

  /** Make one drawn model per truck in the convoy (added to or taken from the scene as the soldier count changes). */
  private syncRigs() {
    const want = this.convoy.trucks;
    while (this.rigs.length < want) {
      const view = createTruckView();
      this.mapRoot.add(view.root);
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
    // Only a test setup can do this (see the keys). The convoy is what the trucks carry, so the test army and its trucks change together.
    this.profile.soldiers = Math.max(0, Math.min(ECON.maxSoldiers, Math.round(n)));
    this.profile.trucks = Math.max(this.profile.trucks, trucksFor(this.profile.soldiers));
    this.convoy.setSoldiers(deployedOf(this.profile));
    this.syncRigs();
    saveProfile(this.profile);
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
    if (!ql.auto || real > (PHONE ? 0.25 : 0.05)) return;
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
      .mp .mini { pointer-events:auto; cursor:pointer; }
      .mp .mini i { position:absolute; width:9px; height:9px; margin:-4.5px 0 0 -4.5px; border-radius:50%; background:#ffd166; border:2px solid #14182b; }
    `;
    document.head.append(css);
    this.overlay.className = "mp";
    this.panel.className = "panel";
    this.hint.className = "hint";
    this.hint.textContent = "W/S gas·brake · A/D steer · Space handbrake · C camera · wheel zoom · click+mouse look · B base · M world map · O lock nearest cave (autopilot) · X stop · K clear it · R reset · V fly · 1-5 places · P hide";
    const wrap = document.createElement("div");
    wrap.className = "mini";
    this.mini.width = 176;
    this.mini.height = 176;
    this.marks.className = "marks";
    this.marks.width = 176;
    this.marks.height = 176;
    wrap.append(this.mini, this.marks, this.miniDot);
    // Tap a cave on the minimap to send the convoy there.
    wrap.addEventListener("click", (e) => {
      const r = wrap.getBoundingClientRect();
      this.pickCaveOnMinimap(((e.clientX - r.left) / r.width) * 176, ((e.clientY - r.top) / r.height) * 176);
    });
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

  /** The caves on the minimap: a dot in each tier color, hollow while a patrol is inside, the locked one ringed, and the route. Redrawn only when something changed. */
  private drawMarks() {
    const key = `${this.outposts.version}:${this.pilot.version}:${this.lockedId}:${this.holdings.version}`;
    if (this.marksKey === key) return;
    this.marksKey = key;
    const ctx = this.marks.getContext("2d")!;
    const n = this.marks.width;
    ctx.clearRect(0, 0, n, n);
    const px = (x: number) => (x / MAP.size + 0.5) * n;
    // The base: a gold diamond at the gate.
    {
      const x = px(0);
      const y = px(GATE_Z);
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 7);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fillStyle = "#ffd166";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#14182b";
      ctx.stroke();
    }
    // The named places: squares, white unclaimed, red held, gold yours.
    for (const s of this.holdings.sites) {
      const stand = this.holdings.standing(s.key);
      ctx.fillStyle = stand === "mine" ? "#ffd166" : stand === "held" ? "#d9554b" : "#f4f8ff";
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#14182b";
      ctx.fillRect(px(s.x) - 4.5, px(s.z) - 4.5, 9, 9);
      ctx.strokeRect(px(s.x) - 4.5, px(s.z) - 4.5, 9, 9);
    }
    const path = this.pilot.path;
    if (path && path.count > 1) {
      ctx.beginPath();
      path.x.forEach((x, i) => (i ? ctx.lineTo(px(x), px(path.z[i])) : ctx.moveTo(px(x), px(path.z[i]))));
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const o of this.outposts.list) {
      const x = px(o.x);
      const y = px(o.z);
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
      if (o.id === this.lockedId) {
        ctx.beginPath();
        ctx.arc(x, y, 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  /** The route on the ground: dashes in the cave's tier color from the truck to the stop, drawn as a thin ribbon that follows the land. */
  private syncRoute() {
    const path = this.pilot.path;
    const r = this.route;
    if (!path || this.lockedId === null) {
      if (r) r.mesh.visible = false;
      return;
    }
    if (!r || r.version !== this.pilot.version) {
      if (r) {
        r.mesh.removeFromParent();
        r.mesh.geometry.dispose();
      }
      const o = this.outposts.get(this.lockedId);
      const pos: number[] = [];
      const idx: number[] = [];
      const starts: number[] = [];
      const p = { x: 0, z: 0 };
      const q = { x: 0, z: 0 };
      const DASH = 5;
      const GAP = 4;
      const HALF = 0.75;
      for (let d = 0; d < path.length; d += DASH + GAP) {
        const e = Math.min(path.length, d + DASH);
        path.at(d, p);
        path.at(e, q);
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const l = Math.hypot(dx, dz) || 1;
        const nx = (-dz / l) * HALF;
        const nz = (dx / l) * HALF;
        const base = pos.length / 3;
        for (const [x, z, sx] of [[p.x, p.z, -1], [p.x, p.z, 1], [q.x, q.z, 1], [q.x, q.z, -1]] as const) {
          const wx = x + nx * sx;
          const wz = z + nz * sx;
          pos.push(wx, this.terrain.heightAt(wx, wz) + 0.45, wz);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        starts.push(d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: o ? tierColor(o.tier) : 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.mapRoot.add(mesh);
      this.route = { mesh, starts, version: this.pilot.version };
    }
    const cur = this.route!;
    cur.mesh.visible = true;
    // Hide the dashes already driven past.
    let first = 0;
    while (first < cur.starts.length && cur.starts[first] + 5 < this.pilot.s) first++;
    cur.mesh.geometry.setDrawRange(first * 6, (cur.starts.length - first) * 6);
  }

  private updateOverlay() {
    if (this.shotMode) return;
    this.drawMarks();
    const p = this.control === "drive" ? this.truckView.root.position : this.pos;
    const k = this.mini.parentElement!.clientWidth || 176;
    this.miniDot.style.left = `${((p.x / MAP.size + 0.5) * k).toFixed(1)}px`;
    this.miniDot.style.top = `${((p.z / MAP.size + 0.5) * k).toFixed(1)}px`;
    if (!this.showOverlay) return;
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
          `soldiers ${this.convoy.soldiers}${profileOff() ? " (- / = to change)" : ""} · ${this.convoy.trucks} truck${this.convoy.trucks === 1 ? "" : "s"}  camera ${["chase", "cab", "overview"][this.camMode]}`
        : `${this.mode} · speed ${this.speed.toFixed(0)} m/s`) +
      this.outpostLine();
  }

  private outpostLine(): string {
    const list = this.outposts.list;
    const n = this.outposts.nearest(this.truck.s.x, this.truck.s.z);
    const open = list.filter((o) => o.state === "open").length;
    let line = `\ncaves ${list.length} (${open} open)` + (n ? ` · nearest tier ${n.outpost.tier} ${n.outpost.state} ${n.dist.toFixed(0)} m` : "");
    const p = this.pilot;
    const locked = this.lockedId !== null ? this.outposts.get(this.lockedId) : undefined;
    if (p.state === "driving" && locked) line += `\nAUTOPILOT → tier ${locked.tier} cave · ${p.remaining.toFixed(0)} m to go (any key to take over)`;
    else if (p.state === "arrived" && locked) line += `\nARRIVED at tier ${locked.tier} cave (X to leave, K to clear)`;
    else if (p.state === "stuck") line += "\nAUTOPILOT stuck: gave up";
    else if (p.state === "noRoute") line += "\nAUTOPILOT: no way through";
    return line;
  }

  // ------------------------------------------------------------------ test hooks (window.map)

  /**
   * Test hook: let the autopilot drive a fresh convoy to a cave on the real map (no drawing) and report how it went.
   * Stops when the convoy has arrived and settled, or after `maxSeconds`.
   */
  simulateAutopilot(o: { soldiers: number; caveId: number; x?: number; z?: number; yawDeg?: number; maxSeconds?: number }) {
    const cave = this.outposts.get(o.caveId);
    if (!cave) return { ok: false, state: "no such cave" };
    const cv = new Convoy();
    cv.reset(o.x ?? 0, o.z ?? 24, ((o.yawDeg ?? 0) * Math.PI) / 180, o.soldiers);
    const pilot = new Autopilot();
    const goal = this.stagingPoint(cave);
    const ok = pilot.go(this.routeWorld(), cv.lead, goal, () => performance.now());
    const straight = Math.hypot(goal.x - cv.lead.s.x, goal.z - cv.lead.s.z);
    if (!ok) return { ok: false, state: pilot.state, straight, planMs: pilot.planMs };
    const path = pilot.path!;
    const plan = { points: path.count, length: path.length, planMs: pilot.planMs };
    const total = Math.round((o.maxSeconds ?? 240) * 60);
    let hit = 0;
    let maxStretch = 0;
    let maxOff = 0;
    let minCircle = Infinity;
    let minRock = Infinity;
    let slowest = Infinity;
    let calm = 0;
    let finite = true;
    let i = 0;
    const trace: string[] = [];
    for (; i < total; i++) {
      let stretch = 0;
      for (let k = 1; k <= cv.followers.length; k++) stretch = Math.max(stretch, cv.gapError(k));
      cv.step(1 / 60, pilot.step(1 / 60, cv.lead, stretch), this.env);
      const all = cv.all();
      for (let k = 0; k < all.length; k++) {
        hit = Math.max(hit, all[k].hit);
        if (!Number.isFinite(all[k].s.x + all[k].s.z + all[k].s.yaw)) finite = false;
        minRock = Math.min(minRock, Math.hypot(all[k].s.x - cave.x, all[k].s.z - cave.z));
      }
      for (let k = 1; k < all.length; k++) {
        for (const oa of TRUCK.circles) {
          for (const ob of TRUCK.circles) {
            const ax = all[k - 1].s.x - Math.sin(all[k - 1].s.yaw) * oa;
            const az = all[k - 1].s.z - Math.cos(all[k - 1].s.yaw) * oa;
            const bx = all[k].s.x - Math.sin(all[k].s.yaw) * ob;
            const bz = all[k].s.z - Math.cos(all[k].s.yaw) * ob;
            minCircle = Math.min(minCircle, Math.hypot(ax - bx, az - bz));
          }
        }
      }
      for (let k = 0; k < all.length; k++) {
        if (all[k].hit > 3 && trace.length < 12) trace.push(`t${(i / 60).toFixed(1)} truck ${k} hit ${all[k].hit.toFixed(1)} at ${all[k].s.x.toFixed(0)},${all[k].s.z.toFixed(0)} v ${all[k].forwardSpeed.toFixed(1)} lead at ${cv.lead.s.x.toFixed(0)},${cv.lead.s.z.toFixed(0)} v ${cv.lead.forwardSpeed.toFixed(1)} s ${pilot.s.toFixed(0)}/${path.length.toFixed(0)} off ${k ? cv.crossTrack(k).toFixed(1) : pilot.off.toFixed(1)} others ${all.map((q, m) => (m === k ? '-' : Math.hypot(q.s.x - all[k].s.x, q.s.z - all[k].s.z).toFixed(1) + '/' + q.forwardSpeed.toFixed(1))).join(' ')} trees ${(() => { const o: number[] = []; this.terrain.solidsNear(all[k].s.x, all[k].s.z, 3, o); return o.length / 3; })()}`);
      }
      maxStretch = Math.max(maxStretch, stretch);
      // The first turn off the starting heading is allowed to run wide; after that it must hold the path.
      if (pilot.s > 40) maxOff = Math.max(maxOff, pilot.off);
      if (pilot.state === "arrived" && Math.abs(cv.lead.forwardSpeed) < 0.4) calm += 1 / 60;
      else calm = 0;
      if (calm > 1 || pilot.state === "stuck" || pilot.state === "noRoute") break;
      slowest = Math.min(slowest, cv.lead.forwardSpeed);
    }
    return {
      ok: true,
      state: pilot.state,
      t: i / 60,
      toGoal: Math.hypot(goal.x - cv.lead.s.x, goal.z - cv.lead.s.z),
      toEnd: Math.hypot(path.x[path.count - 1] - cv.lead.s.x, path.z[path.count - 1] - cv.lead.s.z),
      toCave: Math.hypot(cv.lead.s.x - cave.x, cv.lead.s.z - cave.z),
      closestToCave: minRock,
      straight,
      ...plan,
      replans: pilot.replans,
      hit,
      maxStretch,
      maxOff,
      minCircle,
      slowest,
      finite,
      trucks: cv.trucks,
      trace,
      route: path.x.map((x, k) => `${x.toFixed(0)},${path.z[k].toFixed(0)}`).join(" "),
      end: JSON.stringify(cv.all().map((t) => [t.s.x.toFixed(3), t.s.z.toFixed(3)])),
    };
  }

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
      pilot: this.pilot.state,
      locked: this.lockedId,
      toGo: this.pilot.remaining,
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
      base: this.base.info(),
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

  /** Screenshots: nothing on screen but the game's loot count and messages. */
  clean(on: boolean) {
    this.account?.show(!on && !PHONE);
    this.shotMode = on;
    this.setOverlay(false);
    this.overlay.style.display = on ? "none" : "block";
    this.goal.style.display = on || PHONE ? "none" : "block";
  }
}

function clampShade(v: number) {
  return Math.max(-30, Math.min(30, v));
}

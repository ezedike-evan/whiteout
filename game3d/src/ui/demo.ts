// Test page for the overlay (not part of the shipped game): http://localhost:5200/ui-demo.html
//
// Mounts the overlay over a flat mid-blue stage with mock data and keeps calling update() from
// requestAnimationFrame, so every animation runs.
//
//   uiDemo.set("boss-broken")        switch scenario (uiDemo.names lists them)
//   uiDemo.set("labels", true)       same, then freeze time on that frame (for screenshots)
//   uiDemo.hold(false)               let time run again
//   uiDemo.nav("up")                 drive the pause menu; uiDemo.log lists what the menu told the game
//   /ui-demo.html?s=pause            open on a scenario (&hold freezes it)
//
// Keys: [ and ] step through the scenarios, Esc pauses, arrows and Enter drive the pause menu,
// T sends a toast, F toggles the perf readout.
//
// The mock project() maps a world point straight to screen pixels: x -> x, z -> y, height lifts it.
// The "stress" scenario also slides that mapping around, like a camera that never stops moving.

import "@fontsource/lilita-one";
import { CSS, TUNE } from "../config";
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from "../core/bindings";
import { fitStage } from "../core/fit";
import type { Capture, HudState, NavAction, PerfInfo, ScreenPt, Settings, UI, UIDeps, WorldPt } from "./contract";
import { createUI } from "./index";

interface Scenario {
  /** Set the mock state and fire events. run(seconds) plays the overlay forward, as if that time had passed. */
  setup(run: (seconds: number) => void): void;
  /** Called every frame while the scenario runs live, to keep things moving. */
  tick?(dt: number, time: number): void;
}

/** Seconds into the title screen at which the pulsing prompt is fully lit. */
const TITLE_LIT = 2.04;
const PERF: PerfInfo = { fps: 60, ms: 16.7, calls: 92, triangles: 61234, buffer: "1280x720" };
const BOSS_HP = TUNE.enemy.boss.hp;

function base(): HudState {
  return {
    screen: "play",
    state: "fight",
    device: "kbm",
    camMode: "third",
    player: { hp: TUNE.player.hp, maxHp: TUNE.player.hp, dead: false },
    players: 1,
    player2: { hp: TUNE.player.hp, maxHp: TUNE.player.hp, dead: false, reviveK: 0 },
    lockOn2: null,
    cub: { hp: TUNE.cub.hp, maxHp: TUNE.cub.hp, down: false, order: "attack", tossCd: 0, healCd: 0 },
    keys: { toss: "E" },
    volley: { on: false, charge: 0, key: "F" },
    hints: [],
    title: { phase: "pick", slots: [null, null] },
    wave: 0,
    totalWaves: 3,
    bossStage: false,
    enemiesLeft: 4,
    impsLeft: 0,
    kills: 0,
    elapsed: 0,
    combo: 0,
    bestCombo: 0,
    hurtTick: 0,
    comboTick: 0,
    boss: null,
    lockOn: null,
    threats: [],
    pointerLocked: true,
  };
}

let state = base();
let settings: Settings = { sens: 1, invertY: false, camMode: "third", music: 0.6 };
let scenario: Scenario | null = null;
let time = 0;
let perfOn = false;
/** Mock camera pan in px, added to every projected point. */
let camX = 0;
let camY = 0;

const stage = document.getElementById("stage") as HTMLElement;
const root = document.getElementById("ui") as HTMLElement;
/** Dots that show where the labels' world points are. Under the overlay, scaled with it. */
const marks = document.createElement("div");
root.appendChild(marks);

let bindings: Bindings = cloneBindings(DEFAULT_BINDINGS);
/** A rebind waiting for its key (the demo has no pads: a "pad" capture only ends with Esc). */
let capturing: { kind: "key" | "pad"; done: (r: Capture) => void } | null = null;
function endCapture(r: Capture): void {
  const c = capturing;
  capturing = null;
  c?.done(r);
}

const log: string[] = [];
const deps: UIDeps = {
  bindings: () => bindings,
  onBindings(next) {
    bindings = next;
    log.push(`bindings ${JSON.stringify(next)}`);
  },
  capture(kind, done) {
    endCapture({ kind: "cancel" });
    capturing = { kind, done };
    log.push(`capture ${kind}`);
  },
  cancelCapture() {
    endCapture({ kind: "cancel" });
  },
  players: () => state.players,
  onExit() {
    state.screen = "title";
    state.state = "between";
    log.push("exit");
  },
  settings: () => settings,
  onSettings(next) {
    settings = next;
    state.camMode = next.camMode;
    log.push(`settings ${JSON.stringify(next)}`);
  },
  onResume() {
    state.state = "fight";
    log.push("resume");
  },
  project(p: WorldPt, out: ScreenPt): ScreenPt {
    out.x = p.x + camX;
    out.y = p.z - p.y + camY;
    out.visible = p.x > -9000;
    return out;
  },
};
const ui: UI = createUI(root, deps);
fitStage(stage, root);

const at = (x: number, z: number): WorldPt => ({ x, y: 0, z });

function mark(x: number, z: number): void {
  const d = document.createElement("div");
  d.style.cssText = `position:absolute;left:${x - 4}px;top:${z - 4}px;width:8px;height:8px;border-radius:50%;background:${CSS.ink};opacity:.45`;
  marks.appendChild(d);
}

/** The Cub's bark follows this point; it drifts sideways while the scenario runs live. */
const cubPt: WorldPt = { x: 640, y: 0, z: 452 };
const followCub = () => cubPt;

function spawnLabels(): void {
  marks.textContent = "";
  ui.labels.clear();
  const num = (x: number, z: number, v: number, big: boolean, color: string) => {
    mark(x, z);
    ui.labels.number(at(x, z), v, big, color);
  };
  num(452, 318, 9, false, CSS.snow);
  num(530, 286, 17, false, CSS.snow);
  num(700, 262, 34, true, CSS.gold);
  num(792, 300, 13, false, CSS.gold);
  num(560, 548, 12, false, CSS.danger);
  num(735, 560, 7, false, CSS.ice);
  mark(cubPt.x, cubPt.z);
  ui.labels.say(followCub, "Throw me... I mean, I throw YOU!", CSS.gold, 1705);
  mark(960, 356);
  ui.labels.say(at(960, 356), "BROKEN!", CSS.gold, 1600, 44);
  mark(330, 452);
  ui.labels.say(at(330, 452), "PARRY!", CSS.ice, 500);
}

const boss = (hp: number, breakMeter: number, revealed = true) => ({ revealed, dead: false, hp, maxHp: BOSS_HP, broken: false, breakMeter });

const THREATS = () => [
  { x: 44, y: 392, angle: Math.PI, urgency: 0.25, big: false },
  { x: 1236, y: 228, angle: 0, urgency: 0.9, big: false },
  { x: 610, y: 672, angle: Math.PI / 2, urgency: 0.6, big: true },
];

// Stress scenario bookkeeping.
const hitPt: WorldPt = { x: 0, y: 0, z: 0 };
const BARKS = ["On it!", "Got your back.", "NOW, LOFI! HIT IT!", "Big hits break it, Lofi!", "Throw me... I mean, I throw YOU!"];
let hits = 0;
let barks = 0;

const SCENARIOS: Record<string, Scenario> = {
  "title-kbm": {
    setup(run) {
      state.screen = "title";
      run(TITLE_LIT);
    },
  },
  "title-pad": {
    setup(run) {
      state.screen = "title";
      state.device = "pad";
      run(TITLE_LIT);
    },
  },
  "hud-start": {
    setup(run) {
      run(0.3);
    },
  },
  "hud-click": {
    setup(run) {
      state.pointerLocked = false;
      run(0.5);
    },
  },
  "hud-fight-kbm": {
    setup(run) {
      state.wave = 1;
      state.enemiesLeft = 3;
      state.kills = 6;
      state.player.hp = 86;
      state.cub.hp = 61;
      state.cub.order = "guard";
      run(15);
      state.player.hp = 68;
      state.cub.hp = 52;
      state.combo = 4;
      state.bestCombo = 6;
      state.comboTick++;
      run(0.2);
    },
  },
  "hud-fight-pad": {
    setup(run) {
      state.device = "pad";
      state.wave = 2;
      state.enemiesLeft = 5;
      state.kills = 11;
      state.player.hp = 41;
      state.cub.hp = 44;
      state.cub.tossCd = 2.6;
      run(15);
      state.player.hp = 22;
      state.hurtTick++;
      state.combo = 7;
      state.bestCombo = 7;
      state.comboTick++;
      state.cub.tossCd = 2.5;
      run(0.06);
    },
    tick(dt, t) {
      // Live: the cooldown runs out and restarts, hits keep landing, Lofi gets hurt now and then.
      const c = state.cub;
      c.tossCd = c.tossCd > -1.5 ? c.tossCd - dt : TUNE.toss.cd;
      const hits = Math.floor(t / 0.45);
      if (hits !== state.comboTick - 1) {
        state.comboTick = hits + 1;
        state.combo = hits % 14 === 13 ? 0 : (hits % 14) + 7;
      }
      const hurts = Math.floor(t / 2.4);
      if (hurts !== state.hurtTick - 1) state.hurtTick = hurts + 1;
    },
  },
  "hud-cub-down": {
    setup(run) {
      state.wave = 1;
      state.enemiesLeft = 2;
      state.cub.hp = 26;
      run(15);
      state.cub.hp = 0;
      state.cub.down = true;
      run(0.25);
    },
  },
  "banner-wave": {
    setup(run) {
      state.wave = 2;
      state.enemiesLeft = 6;
      run(15);
      ui.banner("WAVE 3", "The Brute wakes up", false);
      run(0.5);
    },
    tick(_dt, t) {
      if (t % 2.4 < 0.02) ui.banner("WAVE 3", "The Brute wakes up", false);
    },
  },
  "banner-lose": {
    setup(run) {
      state.wave = 2;
      state.enemiesLeft = 3;
      state.player.hp = 14;
      state.cub.hp = 30;
      run(15);
      state.player.hp = 0;
      state.player.dead = true;
      state.hurtTick++;
      state.state = "lost";
      run(0.5);
      ui.banner("LOFI IS DOWN", "Press A / Enter to try again", true);
      run(0.6);
    },
  },
  "banner-win": {
    setup(run) {
      state.bossStage = true;
      state.enemiesLeft = 1;
      state.boss = boss(60, 30);
      run(15);
      state.boss.hp = 0;
      state.boss.dead = true;
      state.state = "won";
      state.enemiesLeft = 0;
      state.kills = 16;
      state.elapsed = 12.3;
      state.bestCombo = 14;
      run(0.9);
      ui.banner("RIMEJAW FALLS", "The pass is open. Press A / Enter to go again", true);
      run(0.6);
    },
  },
  "boss-reveal": {
    setup(run) {
      state.bossStage = true;
      state.enemiesLeft = 1;
      state.boss = boss(BOSS_HP, 0, false);
      run(15);
      state.boss.revealed = true;
      ui.banner("RIMEJAW", "Keeper of the Frozen Pass", false);
      run(0.5);
    },
  },
  "boss-broken": {
    setup(run) {
      state.bossStage = true;
      state.enemiesLeft = 3;
      state.impsLeft = 2;
      state.player.hp = 74;
      state.cub.hp = 58;
      state.cub.tossCd = 3.4;
      state.boss = boss(452, 80);
      run(15);
      state.boss.hp = 372;
      state.boss.broken = true;
      state.boss.breakMeter = 100;
      state.combo = 5;
      state.bestCombo = 9;
      state.comboTick++;
      run(0.2);
    },
  },
  "first-person": {
    setup(run) {
      state.camMode = "first";
      state.wave = 1;
      state.enemiesLeft = 4;
      run(15);
      state.lockOn = { x: 742, y: 318, visible: true };
      state.threats = THREATS();
      run(0.5);
    },
    tick(_dt, t) {
      // Live: each wind-up runs from 0 to 1 and starts over; the locked target drifts.
      for (let i = 0; i < state.threats.length; i++) state.threats[i].urgency = (t * 0.5 + i * 0.37) % 1;
      if (state.lockOn) state.lockOn.x = 742 + Math.sin(t * 0.8) * 60;
    },
  },
  labels: {
    setup(run) {
      state.wave = 1;
      state.enemiesLeft = 3;
      run(15);
      cubPt.x = 640;
      spawnLabels();
      run(0.2);
    },
    tick(_dt, t) {
      cubPt.x = 640 + Math.sin(t * 1.3) * 40;
      if (t % 2.3 < 0.017) spawnLabels();
    },
  },
  pause: {
    setup(run) {
      state.wave = 1;
      state.enemiesLeft = 3;
      state.player.hp = 68;
      state.cub.hp = 52;
      run(15);
      state.state = "paused";
      run(0.2);
    },
  },
  "pause-pad": {
    setup(run) {
      state.device = "pad";
      state.bossStage = true;
      state.enemiesLeft = 1;
      state.boss = boss(610, 42);
      settings = { sens: 1.6, invertY: true, camMode: "first", music: 0.6 };
      state.camMode = "first";
      run(15);
      state.state = "paused";
      run(0.1);
      ui.nav("up");
      ui.nav("up");
      ui.nav("up");
      ui.nav("up");
      run(0.1);
    },
  },
  // Everything at once, with a camera that never rests: the heaviest frames the overlay will be asked for.
  // Values change the way the game changes them: HP in steps when someone is hit, the rest smoothly.
  stress: {
    setup(run) {
      state.device = "pad";
      state.bossStage = true;
      state.enemiesLeft = 4;
      state.impsLeft = 3;
      state.boss = boss(BOSS_HP, 0);
      state.lockOn = { x: 700, y: 300, visible: true };
      state.threats = THREATS();
      hits = barks = 0;
      run(15);
    },
    tick(dt, t) {
      camX = 60 * Math.sin(t * 1.9);
      camY = 18 * Math.sin(t * 2.7);
      cubPt.x = 560 + 50 * Math.sin(t * 0.8);
      state.cub.tossCd = Math.max(0, 5 - (t % 6.5));
      const b = state.boss;
      if (b) {
        // The break meter drains at 6 a second, as in the game, and every hit adds to it.
        b.breakMeter = b.broken ? b.breakMeter : Math.max(0, b.breakMeter - TUNE.boss.breakDecay * dt);
        if (b.broken && t % 6 < 0.02) {
          b.broken = false;
          b.breakMeter = 0;
        }
      }
      if (state.lockOn) {
        state.lockOn.x = 700 + camX + 40 * Math.sin(t * 1.1);
        state.lockOn.y = 300 + camY;
      }
      for (let i = 0; i < state.threats.length; i++) state.threats[i].urgency = (t * 0.5 + i * 0.37) % 1;
      // A hit lands every 0.16 s: damage number, combo, boss HP and break.
      const n = Math.floor(t / 0.16);
      if (n !== hits) {
        hits = n;
        const big = n % 5 === 0;
        state.comboTick++;
        state.combo = n % 40 === 39 ? 0 : (n % 40) + 1;
        state.bestCombo = Math.max(state.bestCombo, state.combo);
        if (b) {
          b.hp = b.hp > 40 ? b.hp - (big ? 26 : 9) : BOSS_HP;
          b.breakMeter = Math.min(100, b.breakMeter + (big ? 20 : 3));
          if (b.breakMeter >= 100) b.broken = true;
        }
        hitPt.x = 420 + (n % 7) * 70;
        hitPt.z = 250 + (n % 3) * 60;
        ui.labels.number(hitPt, big ? 26 : 9, big, big ? CSS.gold : CSS.snow);
        // Lofi and the Cub take a hit now and then.
        if (n % 9 === 0) {
          state.hurtTick++;
          state.player.hp = state.player.hp > 30 ? state.player.hp - 14 : TUNE.player.hp;
          state.cub.hp = state.cub.hp > 20 ? state.cub.hp - 10 : TUNE.cub.hp;
        }
      }
      const k = Math.floor(t / 2.4);
      if (k !== barks) {
        barks = k;
        ui.labels.say(followCub, BARKS[k % BARKS.length], CSS.gold, 1500);
      }
    },
  },
  toast: {
    setup(run) {
      run(15);
      state.camMode = "first";
      ui.toast("CAMERA: FIRST PERSON");
      run(0.3);
    },
  },
  perf: {
    setup(run) {
      perfOn = true;
      ui.setPerf(PERF);
      run(0.3);
    },
  },
};

const STEP = 1 / 60;
/** Play the overlay forward in fixed steps, with no scenario tick (used by setup scripts). */
function run(seconds: number): void {
  for (let i = Math.round(seconds / STEP); i > 0; i--) ui.update(STEP, state);
}

const api = {
  ready: false,
  names: Object.keys(SCENARIOS),
  current: "",
  /** True while time is frozen (see set / hold). */
  held: false,
  /** What the pause menu told the game: "settings {...}" and "resume". */
  log,
  ui,
  get state(): HudState {
    return state;
  },
  get settings(): Settings {
    return settings;
  },
  get bindings(): Bindings {
    return bindings;
  },
  /** Switch scenario. With `hold`, time stops on the frame the scenario was built for. */
  set(name: string, hold = false): string {
    const next = SCENARIOS[name];
    if (!next) throw new Error(`uiDemo: no scenario "${name}". Try one of: ${api.names.join(", ")}`);
    state = base();
    settings = { sens: 1, invertY: false, camMode: "third", music: 0.6 };
    bindings = cloneBindings(DEFAULT_BINDINGS);
    endCapture({ kind: "cancel" });
    marks.textContent = "";
    perfOn = false;
    camX = camY = 0;
    cubPt.x = 640;
    ui.reset();
    ui.setPerf(null);
    ui.toast("");
    // One frame of a plain fight first, so every scenario starts from the same place.
    ui.update(0, state);
    scenario = next;
    time = 0;
    api.current = name;
    api.held = false;
    next.setup(run);
    api.held = hold;
    document.title = `overlay: ${name}`;
    return name;
  },
  hold(on: boolean): void {
    api.held = on;
  },
  nav(action: NavAction): void {
    ui.nav(action);
  },
};
(window as unknown as { uiDemo: typeof api }).uiDemo = api;

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (api.held) ui.update(0, state);
  else {
    time += dt;
    if (scenario?.tick) scenario.tick(dt, time);
    ui.update(dt, state);
  }
  requestAnimationFrame(frame);
}

window.addEventListener("keydown", (e) => {
  // A rebind waiting: Esc cancels, any other key answers a key capture. Nothing else hears it.
  if (capturing) {
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === "Escape") endCapture({ kind: "cancel" });
    else if (capturing.kind === "key") endCapture({ kind: "key", code: e.code });
    return;
  }
  const k = e.key;
  if (k === "[" || k === "]") {
    const i = api.names.indexOf(api.current) + (k === "]" ? 1 : -1);
    api.set(api.names[(i + api.names.length) % api.names.length]);
  } else if (k === "Escape") {
    if (state.screen === "play") state.state = state.state === "paused" ? "fight" : "paused";
  } else if (k === "ArrowUp") ui.nav("up");
  else if (k === "ArrowDown") ui.nav("down");
  else if (k === "ArrowLeft") ui.nav("left");
  else if (k === "ArrowRight") ui.nav("right");
  else if (k === "Enter") ui.nav("confirm");
  else if (k === "t") ui.toast(`CAMERA: ${state.camMode === "first" ? "FIRST" : "THIRD"} PERSON`);
  else if (k === "f") {
    perfOn = !perfOn;
    ui.setPerf(perfOn ? PERF : null);
  } else return;
  e.preventDefault();
});

async function boot(): Promise<void> {
  // Wait for the font so the first frame (and every screenshot) has the real letters.
  await document.fonts.load('16px "Lilita One"').catch(() => undefined);
  const q = new URLSearchParams(location.search);
  const wanted = q.get("s");
  api.set(wanted && SCENARIOS[wanted] ? wanted : "hud-start", q.has("hold"));
  last = performance.now();
  requestAnimationFrame(frame);
  api.ready = true;
}
void boot();

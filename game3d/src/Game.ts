// The game loop: fixed 60 Hz simulation, interpolated render, title / play / pause, and the glue
// between the simulation (world/Arena), the cameras (cam/Rig), the models and effects (render/*),
// the level art and the HTML overlay.

import * as THREE from "three";
import { STEP, VIEW } from "./config";
import { CamRig } from "./cam/Rig";
import { projectToScreen, Threats } from "./cam/threats";
import { fitStage } from "./core/fit";
import { PHONE } from "./ui/touch/phone";
import { TouchFight } from "./ui/touch/fight";
import { keyName, loadBindings, padName, saveBindings, type Bindings, type ButtonAct, type KeyScheme } from "./core/bindings";
import { Input, sameDev, type Actions, type Dev } from "./core/Input";
import { clamp } from "./core/math";
import { loadSettings, saveSettings } from "./core/settings";
import { music, type Mood } from "./core/Music";
import { sfx } from "./core/Sfx";
import { Decals, Walls } from "./render/Decals";
import { BowmenRender } from "./render/BowmenRender";
import { JarvisOverlay } from "./render/JarvisOverlay";
import { BOWMEN, closestToFocus } from "./sim/Bowmen";
import { Recorder, RULES, setupArena, startRun, type RunSetup } from "./sim/Replay";
import { saveRun } from "./chain/runs";
import { archerStats, moraleOf, stockNow } from "./sim/Economy";
import { loadProfile } from "./map/Profile";
import { jarvis, rank, scoreTarget } from "./sim/Jarvis";
import { Entities } from "./render/Entities";
import { FxRender } from "./render/FxRender";
import { createStage, type Stage } from "./render/stage";
import { CINE } from "./render/look";
import { drawShadows, drawTelegraphs, drawVolleyRing } from "./render/Telegraphs";
import type { CreateUI, HudState, ScreenPt, Settings, UI } from "./ui/contract";
import { Boss } from "./sim/Boss";
import { caveSpec, TIER_COLOR, type CaveSpec } from "./sim/CaveSpec";
import { siegeSpec } from "./sim/Siege";
import { loadSiege, saveSiegeRun } from "./chain/siege";
import { loadCampaign } from "./map/Campaign";
import { Arena } from "./world/Arena";
import type { CreateLevel, Level } from "./world/levelTypes";
import { AccountPanel } from "./ui/account";

const q = new URLSearchParams(location.search);

const PLAYERS_KEY = "whiteout3d.players";
/** How many players the title starts with: ?coop forces 2, else the last choice (storage may be blocked). */
function savedPlayers(): 1 | 2 {
  if (q.has("coop")) return 2;
  try {
    return localStorage.getItem(PLAYERS_KEY) === "2" ? 2 : 1;
  } catch {
    return 1;
  }
}

const NO_INPUT = (): Actions => ({
  move: { x: 0, z: 0 },
  stick: { x: 0, y: 0 },
  light: false,
  heavy: false,
  dodge: false,
  toss: false,
  order: false,
  volley: false,
  pause: false,
  camera: false,
  lock: false,
  confirm: false,
  any: false,
});

export class Game {
  readonly stage: Stage;
  readonly input: Input;
  readonly rig = new CamRig();
  readonly arena: Arena;
  /** ?cave=1..5: this run is the inside of a cave from the map (tougher with the tier), and it ends by going back there. */
  /** ?siege: this run is a fight for a named place; the map left what to fight in the tab's storage. It plays like a cave. */
  private readonly siege = q.has("siege") ? loadSiege() : null;
  readonly cave: CaveSpec | null = this.siege ? siegeSpec(this.siege.setup.garrison!) : q.has("cave") ? caveSpec(Number(q.get("cave")) || 1) : null;
  private recorder: Recorder | null = null;
  private setup: RunSetup | null = null;
  /** How the soldiers feel as they walk in (the tavern's supplies now), or ?mood=0|1|2 for a check. It scales the arrows, and goes into the recorded setup so the replay plays the same fight. */
  private moodNow(base: ReturnType<typeof loadProfile>, q: URLSearchParams): number {
    if (q.has("mood")) return Math.max(0, Math.min(2, Number(q.get("mood")) | 0));
    return moraleOf(stockNow(base, Date.now())).mood;
  }
  /** The fight's numbers at the moment it was won or lost: the archers keep shooting afterwards. */
  private decided: { kills: number; seconds: number } | null = null;
  readonly level: Level;
  readonly entities: Entities;
  readonly decals = new Decals();
  readonly walls = new Walls();
  readonly fxRender = new FxRender();
  readonly bowRender = new BowmenRender();
  /** Debug overlay of Jarvis's choices (F3, or ?jarvis). Built once the stage exists. */
  jarvisView!: JarvisOverlay;
  /** Jarvis's scoring functions, for the checks in tools/archercheck.mjs. */
  readonly jarvisApi = { jarvis, rank, scoreTarget };
  readonly ui: UI;
  readonly threats = new Threats();
  settings: Settings = loadSettings();
  bindings: Bindings = loadBindings();

  screen: "title" | "play" = "title";
  paused = false;
  /** Title screen choice: 1 or 2 players. */
  players: 1 | 2 = savedPlayers();
  /** Title screen step: choosing 1 / 2 players, or (2 players) each player joining on their own device. */
  private readonly account: AccountPanel;
  titlePhase: "pick" | "join" = "pick";
  /** 2 players: the device each player joined with (kept for restarts, cleared on exit to title). */
  joined: [Dev | null, Dev | null] = [null, null];
  /** True once the first frame can be drawn. Tests wait on this. */
  ready = false;
  /** Rendered frames so far. */
  frames = 0;

  /** Test / debug switches (see tools/). */
  readonly debug = {
    /** Simulation speed multiplier: > 1 runs several steps per frame. */
    speed: 1,
    /** Stop the simulation clock (rendering continues). Use step() to advance. */
    freeze: false,
    /** Lofi cannot be hurt. */
    god: false,
    /** Pretend the pointer is captured, so headless screenshots do not show the "click to look" hint. */
    fakeLock: false,
    /**
     * Checked after every simulation step: when it returns true the simulation freezes on that
     * exact step (and the hook is cleared). This is how screenshots catch a precise frame.
     */
    freezeWhen: null as null | (() => boolean),
    /** Leaving a cave saves the result but does not navigate (tests read it). */
    stay: false,
  };
  /** Set when the cave fight is over and the page is going back to the map. */
  leaving = false;

  private last = performance.now();
  private titleAt = performance.now();
  private acc = 0;
  private alpha = 1;
  /** Animation clock for models: slowed by slow-mo, stopped in hit-stop and pause. */
  private animTime = 0;
  /** Clock for effects and pulses: real time, stopped in pause. */
  private fxTime = 0;
  private gate = -1;
  private hud: HudState;
  private lockPt: ScreenPt = { x: 0, y: 0, visible: false };
  private lockPt2: ScreenPt = { x: 0, y: 0, visible: false };
  private hintKey = "";
  private bossHud = { revealed: false, dead: false, hp: 0, maxHp: 1, broken: false, breakMeter: 0, left: 1 };
  private perf = { on: q.has("fps"), frames: 0, time: 0, fps: 0, ms: 0 };
  /** The thumbs' controls, on a phone. */
  readonly touch: TouchFight | null = null;
  private quality = { auto: !q.has("noauto"), scale: PHONE ? 0.85 : 1, bad: 0, frames: 0, ms: 0 };

  /** How long start-up took, in ms (level art, character models, shader warm-up). */
  readonly bootMs = { level: 0, models: 0, warm: 0 };

  constructor(canvas: HTMLCanvasElement, stageEl: HTMLElement, uiRoot: HTMLElement, createLevel: CreateLevel, createUI: CreateUI) {
    this.stage = createStage(canvas);
    const { scene } = this.stage;
    const camera = this.rig.camera;
    // The picture is as wide as the phone; everywhere else it stays 16:9 and this changes nothing.
    fitStage(stageEl, uiRoot, () => {
      camera.aspect = VIEW.w / VIEW.h;
      camera.updateProjectionMatrix();
      this.stage.resize(this.quality.scale);
    });

    this.input = new Input(canvas);
    this.input.bindings = this.bindings;
    // A cave fight is recorded so it can be checked and put on record later (sim/Replay.ts).
    this.recorder = this.cave ? new Recorder(this.rig) : null;
    this.arena = new Arena(this.input, this.recorder ?? this.rig);
    // A cave is set up by the same function the replay uses, from the army that walked in.
    const base = this.cave ? loadProfile() : null;
    if (this.cave) {
      this.setup = this.siege?.setup ?? { seed: 0, tier: this.cave.tier, soldiers: loadCampaign()?.soldiers ?? 0, level: base!.level, power: base!.commander?.power ?? null, mood: this.moodNow(base!, q) };
      setupArena(this.arena, this.setup);
      this.tintForCave(this.cave.tier);
    }
    // Soldiers on the ledges: ?archers=N, else (in a cave) the convoy's soldiers, else none. ?cooldown=S sets the seconds between shots.
    const soldiers = q.has("archers") ? Number(q.get("archers")) || 0 : (this.setup?.soldiers ?? 0);
    // ?targeting=nearest: the archers use the plain "closest to Lofi" chooser instead of Jarvis (to compare).
    if (q.get("targeting") === "nearest") this.arena.bowmen.choose = closestToFocus;
    // Archer level: ?archerlevel=N, else the one trained at the base (a cave opened from the map), else 1. The Commander's power applies too.
    const level = archerStats(q.has("archerlevel") ? Number(q.get("archerlevel")) || 1 : (base?.level ?? 1), base?.commander?.power, this.setup?.mood ?? 0);
    const overridden = q.has("archers") || q.has("archerlevel") || q.has("cooldown");
    if (this.setup ? overridden : soldiers > 0) this.arena.setArchers(soldiers, (Number(q.get("cooldown")) || BOWMEN.cooldown) * level.cooldownMul, level.damageMul);
    this.arena.fx.sink = this.fxRender;
    // The title shows both Lofis when 2 players was the last choice.
    if (this.players === 2) this.arena.setCoop(true);

    let t = performance.now();
    this.level = createLevel();
    this.bootMs.level = Math.round(performance.now() - t);
    t = performance.now();
    this.entities = new Entities(camera);
    this.bootMs.models = Math.round(performance.now() - t);
    // The camera is in the scene so things parented to it (the first-person arms) are drawn.
    scene.add(this.level.root, this.entities.group, this.decals.mesh, this.walls.group, this.fxRender.group, this.bowRender.group, camera);
    this.jarvisView = new JarvisOverlay(uiRoot);
    scene.add(this.jarvisView.group);
    if (q.has("jarvis")) this.jarvisView.toggle(true);
    window.addEventListener("keydown", (e) => {
      if (e.code === "F3") {
        e.preventDefault();
        this.jarvisView.toggle();
      }
    });

    // Sign in with a passkey from the first screen.
    this.account = new AccountPanel(16);

    this.ui = createUI(uiRoot, {
      settings: () => this.settings,
      onSettings: (s) => {
        this.settings = s;
        saveSettings(s);
        music.setVolume(s.music);
      },
      onResume: () => this.setPaused(false),
      project: (p, out) => projectToScreen(camera, p, out),
      bindings: () => this.bindings,
      onBindings: (b) => {
        this.bindings = b;
        this.input.bindings = b;
        saveBindings(b);
      },
      capture: (kind, done) => this.input.capture(kind, done),
      cancelCapture: () => this.input.cancelCapture(),
      players: () => this.arena.players.length,
      onExit: () => (this.cave ? this.leaveCave() : this.exitToTitle()),
    });
    this.fxRender.labels = this.ui.labels;
    music.setVolume(this.settings.music);
    this.arena.onBanner = (title, sub, persistent) => this.ui.banner(title, sub, persistent);

    if (PHONE) {
      // One phone is one player: two share a screen only with controllers in hand.
      if (this.players === 2) {
        this.players = 1;
        this.arena.setCoop(false);
      }
      this.touch = new TouchFight({
        input: this.input,
        settings: () => this.settings,
        onSettings: (s) => {
          this.settings = s;
          saveSettings(s);
          music.setVolume(s.music);
        },
        resume: () => this.setPaused(false),
        leave: () => (this.cave ? this.leaveCave() : this.exitToTitle()),
        after: this.cave ? "Back to the map" : "Fight again",
        wantsLock: () => this.arena.state === "fight" && !this.arena.lock && this.arena.enemies.some((e) => e.targetable),
      });
      // Phones only let sound start from a finished touch.
      const wake = () => {
        sfx.unlock();
        music.unlock();
      };
      window.addEventListener("pointerup", wake);
      // Leaving the page (a call, another app) is a pause.
      document.addEventListener("visibilitychange", () => document.hidden && this.pausable && this.setPaused(true));
    }

    // The browser took the pointer back (Esc): that is the pause button for mouse players.
    this.input.onUnlock = () => {
      if (this.screen === "play" && !this.paused && this.pausable) this.setPaused(true);
    };

    this.hud = {
      screen: "title",
      state: "between",
      device: this.input.device,
      camMode: this.settings.camMode,
      player: { hp: 1, maxHp: 1, dead: false },
      players: 1,
      player2: { hp: 1, maxHp: 1, dead: false, reviveK: 0 },
      lockOn2: null,
      cub: { hp: 1, maxHp: 1, down: false, order: "attack", tossCd: 0, healCd: 0 },
      keys: { toss: "E" },
      volley: { on: false, charge: 0, key: "F" },
      hints: [],
      title: { phase: "pick", slots: [null, null] },
      wave: 0,
      totalWaves: this.arena.totalWaves,
      bossStage: false,
      enemiesLeft: 0,
      impsLeft: 0,
      kills: 0,
      elapsed: 0,
      combo: 0,
      bestCombo: 0,
      hurtTick: 0,
      comboTick: 0,
      boss: null,
      lockOn: null,
      threats: this.threats.list,
      pointerLocked: false,
    };

    // Build and compile everything up front so nothing hitches mid-fight.
    t = performance.now();
    this.rig.update(0, this.arena, 1, this.input, this.settings, this.screen, false, this.arena.fx);
    this.entities.sync(this.arena, 1, 0, 0, false, false);
    this.entities.prewarm(this.stage.warm, camera);
    this.bootMs.warm = Math.round(performance.now() - t);

    // The title's 350 ms guard counts from now, when the title can first be seen, and anything
    // pressed while loading is dropped (as the 2D title does).
    this.input.poll();
    this.titleAt = performance.now();
    this.ready = true;
    requestAnimationFrame(this.frame);
    // A cave fight has no title screen: it starts at once.
    if (this.cave) this.start(1);
  }

  // ------------------------------------------------------------ state (window.game, for tests)

  get player() {
    return this.arena.player;
  }
  get cub() {
    return this.arena.cub;
  }
  get enemies() {
    return this.arena.enemies;
  }
  get boss() {
    return this.arena.boss;
  }
  /** "title", "paused", or the arena state: fight / between / won / lost. */
  get state() {
    return this.screen === "title" ? "title" : this.paused ? "paused" : this.arena.state;
  }
  get wave() {
    return this.arena.wave;
  }
  get camMode() {
    return this.settings.camMode;
  }
  /** Draw calls and triangles of the last rendered frame. */
  info() {
    const r = this.stage.renderer.info;
    const b = this.stage.bufferSize();
    return { calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, buffer: `${b.w}x${b.h}`, fps: this.perf.fps };
  }

  private get pausable() {
    return this.arena.state === "fight" || this.arena.state === "between";
  }

  // ------------------------------------------------------------ flow

  get coop() {
    return this.arena.coop;
  }

  /** Leave the title screen and start the run with `players` Lofis (default: the title's choice). */
  start(players: 1 | 2 = this.players) {
    if (this.screen !== "title") return;
    this.players = players;
    try {
      localStorage.setItem(PLAYERS_KEY, String(players));
    } catch {
      /* ignore */
    }
    const coop = players === 2;
    if (coop !== this.arena.coop) this.arena.setCoop(coop);
    this.input.coop = coop;
    if (coop) {
      // Anyone who did not join on a device of their own gets a half of the keyboard.
      const j = this.joined;
      const fallback: Dev[] = [
        { kind: "keys", scheme: "left" },
        { kind: "keys", scheme: "right" },
      ];
      for (let i = 0; i < 2; i++) if (!j[i]) j[i] = fallback.find((d) => !j.some((x) => sameDev(x, d))) ?? null;
      this.input.devs = [j[0], j[1]];
    } else {
      // 1 player: the pad that started the game owns Lofi (or, from the keyboard, the first pad pressed in play).
      this.input.soloPad = this.input.device === "pad" ? this.input.activePadIndex : null;
      this.input.claimSolo = true;
    }
    this.titlePhase = "pick";
    this.screen = "play";
    sfx.unlock();
    music.unlock();
    sfx.wave();
    if (this.recorder && !coop) {
      this.recorder.clear(this.siege ? this.siege.setup.seed : crypto.getRandomValues(new Uint32Array(1))[0]);
      startRun(this.arena, this.recorder.seed);
    } else this.arena.begin();
    // 2 players: the camera turns on its own, so the mouse is never captured.
    this.input.wantLock = !coop;
    if (!coop && this.input.device === "kbm") this.input.requestLock();
  }

  /** Pause menu "Exit to title": drop the run and go back to the title screen. */
  exitToTitle() {
    if (this.screen !== "play") return;
    this.input.cancelCapture();
    this.paused = false;
    this.screen = "title";
    this.titlePhase = "pick";
    this.joined = [null, null];
    this.input.devs = [null, null];
    this.input.coop = false;
    this.input.claimSolo = false;
    this.input.soloPad = null;
    this.input.wantLock = false;
    this.input.exitLock();
    this.arena.reset();
    this.rig.reset();
    this.ui.reset();
    this.acc = 0;
    this.alpha = 1;
    this.titleAt = performance.now();
    sfx.ui();
  }

  /** Title screen, 2 players: `dev` joins as the next free player. Returns true if it did. */
  join(dev: Dev): boolean {
    if (this.joined.some((d) => sameDev(d, dev))) return false;
    const i = this.joined.indexOf(null);
    if (i < 0) return false;
    this.joined[i] = dev;
    sfx.ui();
    return true;
  }

  /** Title screen: pick 1 or 2 players. */
  choosePlayers(n: 1 | 2) {
    if (this.screen !== "title" || this.players === n) return;
    this.players = n;
    // Re-stage the title scene with one or two Lofis.
    this.arena.setCoop(n === 2);
    sfx.ui();
  }

  /** The light inside a cave takes on the color of its tier, so a deadly one looks different from an easy one. */
  private tintForCave(tier: number) {
    const c = new THREE.Color(TIER_COLOR[tier - 1]);
    const { ambient, key, scene } = this.stage;
    if (CINE) {
      // The air takes the color, and the sky light a little of it. Tinting the sun turned white fur pink and green.
      (scene.getObjectByName("sky-light") as THREE.HemisphereLight).color.lerp(c, 0.22);
      if (scene.fog) (scene.fog as THREE.Fog).color.lerp(c.multiplyScalar(0.35), 0.45);
      return;
    }
    ambient.color.lerp(c, 0.4);
    key.color.lerp(c, 0.5);
    if (scene.fog) (scene.fog as THREE.Fog).color.lerp(c, 0.5);
    if (scene.background instanceof THREE.Color) scene.background.lerp(c, 0.5);
  }

  /** How the cave fight stands: won, lost, or still going (a retreat). */
  caveResult(): { tier: number; result: "won" | "lost" | "retreat"; kills: number; seconds: number; loot: number } | null {
    const c = this.cave;
    if (!c) return null;
    const st = this.arena.state;
    const result = st === "won" ? "won" : st === "lost" ? "lost" : "retreat";
    return { tier: c.tier, result, kills: this.decided?.kills ?? this.arena.kills, seconds: this.decided?.seconds ?? Math.round(this.arena.elapsed), loot: result === "won" ? c.loot : 0 };
  }

  /** Back to the map, with the result saved for it to pick up. */
  leaveCave() {
    const r = this.caveResult();
    if (!r) return;
    try {
      // A fight for a place is kept apart: the map sends it to be judged, and it pays no loot.
      if (this.siege) {
        if (this.recorder && !this.coop && r.result !== "retreat") saveSiegeRun(this.siege.place, { rules: RULES, setup: { ...this.setup!, seed: this.recorder.seed }, inputs: this.recorder.encode() });
      } else sessionStorage.setItem("whiteout.caveResult", JSON.stringify(r));
      if (this.recorder && !this.siege && !this.coop && r.result !== "retreat") saveRun({ rules: RULES, setup: { ...this.setup!, seed: this.recorder.seed }, inputs: this.recorder.encode(), tier: r.tier, result: r.result });
    } catch {
      /* storage blocked: the map just sees a retreat */
    }
    const back = q.get("return") ?? "?map&resume";
    this.leaving = true;
    if (!this.debug.stay) location.assign(back);
  }

  /** Win / lose screen confirmed: straight into a new run, as the 2D game does. */
  restart() {
    this.arena.reset();
    this.rig.reset();
    this.ui.reset();
    this.acc = 0;
    this.alpha = 1;
    this.arena.begin();
  }

  setPaused(on: boolean) {
    if (this.paused === on || this.screen !== "play") return;
    this.paused = on;
    this.input.wantLock = !on && !this.coop;
    if (on) this.input.exitLock();
    else {
      this.input.cancelCapture();
      // Capture the mouse again. Chrome refuses for about a second after Esc released it; in that
      // case the next click on the game captures it (the "click to look" hint says so).
      this.input.retryLock();
      if (!this.coop && this.input.device === "kbm" && this.input.sinceUnlock > 1300) this.input.requestLock();
    }
    sfx.ui();
  }

  setCamMode(mode: Settings["camMode"]) {
    if (this.settings.camMode === mode || this.coop) return;
    this.settings = { ...this.settings, camMode: mode };
    saveSettings(this.settings);
    this.ui.toast(mode === "first" ? "CAMERA: FIRST PERSON" : "CAMERA: THIRD PERSON");
    sfx.ui();
  }

  /** Advance the simulation by `n` steps right now with no input (tests; works while frozen). */
  step(n = 1) {
    for (let i = 0; i < n && this.screen === "play"; i++) this.tick(this.coop ? [NO_INPUT(), NO_INPUT()] : NO_INPUT());
    this.alpha = 1;
  }

  /** One simulation step. Returns false when the loop should stop stepping this frame. */
  private tick(input: Actions | Actions[]): boolean {
    const acts = Array.isArray(input) ? input : [input];
    if (acts.some((a) => a.any)) {
      sfx.unlock();
      music.unlock();
    }
    if (acts.some((a) => a.pause) && this.pausable && !this.input.justUnlocked) {
      this.setPaused(true);
      return false;
    }
    if (acts[0].camera) this.setCamMode(this.settings.camMode === "third" ? "first" : "third");
    if (this.debug.god) for (const p of this.arena.players) p.iframes = 9999;
    this.arena.tick(this.recorder && !this.coop && !this.decided ? this.recorder.next(acts[0]) : acts);
    if (this.cave && !this.decided && (this.arena.state === "won" || this.arena.state === "lost")) this.decided = { kills: this.arena.kills, seconds: Math.round(this.arena.elapsed) };
    if (this.arena.wantsRestart) {
      if (this.cave) {
        if (!this.leaving) this.leaveCave();
      } else this.restart();
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------ loop

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const real = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    this.input.sample();

    if (this.screen === "title") {
      const dir = this.input.menuDir();
      const dev = this.input.joinPress();
      const back = this.input.backPressed();
      const a = this.input.poll();
      if (a.any) {
        sfx.unlock();
        music.unlock();
      }
      // A short guard so a key still held from loading the page does not skip the title.
      const armed = now - this.titleAt > 350;
      if (this.titlePhase === "pick") {
        // Up / down (or left / right) picks 1 or 2 players; any other press goes on.
        if (dir) this.choosePlayers(dir === "up" || dir === "left" ? 1 : 2);
        else if (a.any && !a.stick.x && !a.stick.y && armed) {
          if (this.players === 1) this.start(1);
          else {
            // 2 players: on to joining, and whoever pressed is already in as P1.
            this.titlePhase = "join";
            this.joined = [null, null];
            if (dev) this.join(dev);
            sfx.ui();
          }
        }
      } else if (back) {
        this.titlePhase = "pick";
        this.joined = [null, null];
        sfx.ui();
      } else if (armed) {
        const full = this.joined.every(Boolean);
        // Each player presses a button on their own pad or half of the keyboard. Both in: a press
        // from either of them (or Enter) starts.
        if (dev && !this.join(dev) && full) this.start(2);
        else if (full && a.confirm && !dev) this.start(2);
      }
    } else if (this.paused) {
      const dir = this.input.menuDir();
      const a = this.input.poll();
      // While the controls page waits for a key, the menu takes nothing else.
      if (!this.input.isCapturing) {
        if (dir) this.ui.nav(dir);
        // Esc / START steps out of the CONTROLS page first, and resumes from the main menu.
        if (a.pause && !this.input.justUnlocked) {
          if (!this.ui.back()) this.setPaused(false);
        }
        else if (a.confirm) this.ui.nav("confirm");
      }
    } else {
      if (!this.debug.freeze) this.acc += real * this.debug.speed;
      const max = this.debug.speed > 1 ? Math.ceil(7 * this.debug.speed) : 5;
      let n = 0;
      while (this.acc >= STEP && n < max) {
        this.acc -= STEP;
        n++;
        if (!this.tick(this.coop ? this.input.pollCoop() : this.input.poll())) break;
        const hook = this.debug.freezeWhen;
        if (hook && hook()) {
          this.debug.freezeWhen = null;
          this.debug.freeze = true;
          this.acc = 0;
          this.alpha = 1;
          break;
        }
      }
      // Fell too far behind (a long stall): drop the backlog instead of spiralling.
      if (n === max) this.acc = 0;
      if (!this.debug.freeze) this.alpha = clamp(this.acc / STEP, 0, 1);
    }

    this.render(real);
    this.frames++;
  };

  private render(real: number) {
    const arena = this.arena;
    const camera = this.rig.camera;
    const play = this.screen === "play";
    const frozen = this.paused || this.debug.freeze;
    const fxDt = frozen ? 0 : real;
    const animDt = !play ? real : frozen || arena.fx.hitstop > 0 ? 0 : real * arena.fx.timeScale;
    this.animTime += animDt;
    this.fxTime += fxDt;
    const alpha = this.alpha;

    this.rig.update(fxDt, arena, alpha, this.input, this.settings, this.screen, this.paused, arena.fx);
    this.entities.sync(arena, alpha, animDt, this.animTime, this.rig.hideLofi, this.rig.showArms);

    // Flat things, back to front: shadows, telegraphs, then rings / slashes / after-images.
    const d = this.decals;
    d.billboard.copy(camera.quaternion);
    d.begin();
    this.walls.begin();
    drawShadows(arena, d, alpha);
    if (play) drawVolleyRing(arena, d, this.fxTime, alpha);
    if (play) drawTelegraphs(arena, d, this.walls, this.fxTime, alpha);
    this.fxRender.update(fxDt, d, camera);
    d.end();
    this.walls.end();
    this.fxRender.drawShards(arena.shards, alpha);
    this.fxRender.drawIcicles(arena.icicles);
    this.bowRender.update(arena.bowmen, alpha, this.animTime);
    this.jarvisView.update(arena.bowmen, this.fxTime);

    // RIMEJAW waking up bursts the ice in the gate.
    const gate = arena.bossWake < 0 ? 0 : clamp(arena.bossWake / 0.65, 0, 1);
    if (gate !== this.gate) {
      this.gate = gate;
      this.level.setGateBurst(gate);
    }
    this.level.update(fxDt, this.fxTime, camera);

    const renderer = this.stage.renderer;
    renderer.info.reset();
    const eye = camera.position;
    const p0 = arena.player;
    this.stage.shadeAround((p0.x + eye.x) / 2, 0, (p0.z + eye.z) / 2 - 3, 24);
    this.stage.draw(camera);

    this.fillHud();
    this.ui.update(real, this.hud);
    this.touch?.update(this.hud);
    this.account.show(this.screen === "title");
    music.setMood(this.mood());
    music.setPaused(this.paused);
    this.meter(real);
  }

  private fillHud() {
    const a = this.arena;
    const h = this.hud;
    const p = a.player;
    const c = a.cub;
    h.screen = this.screen;
    h.state = this.paused ? "paused" : a.state;
    h.device = this.input.device;
    // The view really shown: the toss and defeat force third-person, and the crosshair follows that.
    h.camMode = this.rig.firstPerson() ? "first" : "third";
    h.player.hp = p.hp;
    h.player.maxHp = p.maxHp;
    h.player.dead = p.dead;
    h.players = this.screen === "title" ? this.players : a.players.length;
    const p2 = a.players[1];
    if (p2) {
      h.player2.hp = p2.hp;
      h.player2.maxHp = p2.maxHp;
      h.player2.dead = p2.dead;
      h.player2.reviveK = p2.reviveK;
    }
    // (P1's revive meter, for the HUD.)
    h.player.reviveK = p.reviveK;
    h.cub.hp = c.hp;
    h.cub.maxHp = c.maxHp;
    h.cub.down = c.down;
    h.cub.order = c.order;
    h.cub.tossCd = c.tossCd;
    h.cub.healCd = c.healCd;
    h.volley.on = a.bowmen.count > 0;
    h.volley.charge = a.charge;
    this.fillControls(h);
    h.wave = a.wave;
    h.bossStage = a.bossStage;
    let left = 0;
    let imps = 0;
    for (const e of a.enemies) {
      if (!e.targetable) continue;
      left++;
      if (!(e instanceof Boss)) imps++;
    }
    h.enemiesLeft = left;
    h.impsLeft = imps;
    h.kills = a.kills;
    h.elapsed = a.elapsed;
    h.combo = a.combo;
    h.bestCombo = a.bestCombo;
    h.hurtTick = a.hurtTick;
    h.comboTick = a.comboTick;
    const b = a.boss;
    if (b) {
      const bh = this.bossHud;
      bh.revealed = b.revealed;
      bh.dead = b.dead;
      bh.hp = b.hp;
      bh.maxHp = b.maxHp;
      bh.broken = b.broken;
      bh.breakMeter = b.breakMeter;
      bh.left = a.bossesLeft;
      h.boss = bh;
    } else h.boss = null;

    const camera = this.rig.camera;
    const lock = a.lock;
    if (lock && this.screen === "play") {
      h.lockOn = projectToScreen(camera, { x: lock.renderX(this.alpha), y: lock.y + (lock === b ? 2.3 : lock.r * 1.3), z: lock.renderZ(this.alpha) }, this.lockPt);
    } else h.lockOn = null;
    const lock2 = p2?.lock;
    if (lock2 && this.screen === "play") {
      h.lockOn2 = projectToScreen(camera, { x: lock2.renderX(this.alpha), y: lock2.y + (lock2 === b ? 2.3 : lock2.r * 1.3), z: lock2.renderZ(this.alpha) }, this.lockPt2);
    } else h.lockOn2 = null;

    if (this.screen === "play" && !this.paused) this.threats.collect(a, this.rig.camera);
    else this.threats.list.length = 0;
    // 2 players never capture the mouse, so there is no "click to look" hint.
    h.pointerLocked = this.input.locked || this.debug.fakeLock || this.coop;
  }

  /** Device each player uses right now: their joined device (2 players), or "solo". */
  private playerDevs(): Array<Dev | "solo"> {
    if (!this.arena.coop) return ["solo"];
    return [this.input.devs[0] ?? this.joined[0] ?? "solo", this.input.devs[1] ?? this.joined[1] ?? "solo"];
  }

  /** Badge labels and hint lines, from the bindings and the devices in use. */
  private fillControls(h: HudState) {
    const b = this.bindings;
    const pad = this.input.device === "pad";
    const label = (d: Dev | "solo", act: ButtonAct) => {
      if (d === "solo") return pad ? padName(b.pad[act]) : keyName(b.keys.solo[act]);
      return d.kind === "pad" ? padName(b.pad[act]) : keyName(b.keys[d.scheme][act]);
    };
    const devs = this.playerDevs();
    const both = (act: ButtonAct) => [...new Set(devs.map((d) => label(d, act)))].join("/");
    h.keys.toss = both("toss");
    h.volley.key = both("volley");
    h.title.phase = this.titlePhase;
    h.title.slots[0] = this.joined[0] ? this.input.devName(this.joined[0]) : null;
    h.title.slots[1] = this.joined[1] ? this.input.devName(this.joined[1]) : null;

    // Rebuilt only when something it depends on changes.
    const key = `${JSON.stringify(b)}|${pad}|${devs.map((d) => (d === "solo" ? d : d.kind === "pad" ? "pad" : d.scheme)).join()}`;
    if (key === this.hintKey) return;
    this.hintKey = key;
    const moveKeys = (sc: KeyScheme) => {
      const k = b.keys[sc];
      if (k.up === "ArrowUp" && k.left === "ArrowLeft" && k.down === "ArrowDown" && k.right === "ArrowRight") return "ARROWS";
      const names = [k.up, k.left, k.down, k.right].map(keyName);
      return names.every((n) => n.length === 1) ? names.join("") : names.join("/");
    };
    const padLine = (prefix: string, look: boolean) =>
      `${prefix}LEFT STICK move   ${look ? "RIGHT STICK look   " : ""}${padName(b.pad.dodge)} dodge   ${padName(b.pad.light)} attack   ${padName(b.pad.heavy)} heavy   ${padName(b.pad.toss)} yeti toss   ${padName(b.pad.order)} order   ${padName(b.pad.volley)} volley   ${look ? `${padName(b.pad.camera)} camera   ` : ""}${padName(b.pad.lock)} lock   START pause`;
    const keyLine = (prefix: string, sc: KeyScheme) => {
      const k = b.keys[sc];
      const n = (a: ButtonAct) => keyName(k[a]);
      const solo = sc === "solo";
      return `${prefix}${moveKeys(sc)} move   ${solo ? "MOUSE look   " : ""}${n("dodge")} dodge   ${solo ? "CLICK/" : ""}${n("light")} attack   ${solo ? "RIGHT CLICK/" : ""}${n("heavy")} heavy   ${n("toss")} toss   ${n("order")} order   ${n("volley")} volley   ${solo ? `${n("camera")} camera   ` : ""}${n("lock")} lock   ESC pause`;
    };
    h.hints = devs.map((d, i) => {
      const prefix = this.arena.coop ? `P${i + 1}   ` : "";
      if (d === "solo") return pad ? padLine(prefix, true) : keyLine(prefix, "solo");
      return d.kind === "pad" ? padLine(prefix, false) : keyLine(prefix, d.scheme);
    });
  }

  /** Which music fits the moment: title, between waves, a wave, the boss, the end screens. */
  private mood(): Mood {
    const a = this.arena;
    if (this.screen === "title") return "title";
    if (a.state === "won") return "won";
    if (a.state === "lost") return "lost";
    if (a.bossStage) return "boss";
    return a.state === "fight" ? "fight" : "calm";
  }

  /** The ?fps overlay, and the safety net that lowers the render resolution if frames are being dropped. */
  private meter(real: number) {
    const pf = this.perf;
    pf.frames++;
    pf.time += real;
    if (pf.time >= 0.5) {
      pf.fps = pf.frames / pf.time;
      pf.ms = (pf.time / pf.frames) * 1000;
      pf.frames = 0;
      pf.time = 0;
      if (pf.on) {
        const r = this.stage.renderer.info.render;
        const b = this.stage.bufferSize();
        this.ui.setPerf({ fps: pf.fps, ms: pf.ms, calls: r.calls, triangles: r.triangles, buffer: `${b.w}x${b.h}` });
      }
    }

    const ql = this.quality;
    if (!ql.auto || this.screen !== "play" || this.paused || this.debug.freeze || this.debug.speed !== 1) return;
    if (real > (PHONE ? 0.25 : 0.05)) return; // a stall (tab switch, shader compile), not a slow GPU
    ql.frames++;
    ql.ms += real * 1000;
    if (ql.frames < 90) return;
    const avg = ql.ms / ql.frames;
    ql.frames = 0;
    ql.ms = 0;
    // Under 51 fps for three windows in a row: drop the resolution one notch (never below 60%).
    ql.bad = avg > 19.5 ? ql.bad + 1 : 0;
    if (ql.bad >= 3 && ql.scale > 0.6) {
      ql.scale = Math.max(0.6, ql.scale - 0.15);
      ql.bad = 0;
      this.stage.resize(ql.scale);
    }
  }
}

/** Some browsers / drivers report WebGL but refuse to create a context. Test for real. */
export function webglWorks(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}


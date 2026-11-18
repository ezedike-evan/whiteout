// The game loop: fixed 60 Hz simulation, interpolated render, title / play / pause, and the glue
// between the simulation (world/Arena), the cameras (cam/Rig), the models and effects (render/*),
// the level art and the HTML overlay.

import { STEP } from "./config";
import { CamRig } from "./cam/Rig";
import { projectToScreen, Threats } from "./cam/threats";
import { fitStage } from "./core/fit";
import { Input, type Actions } from "./core/Input";
import { clamp } from "./core/math";
import { loadSettings, saveSettings } from "./core/settings";
import { sfx } from "./core/Sfx";
import { Decals, Walls } from "./render/Decals";
import { Entities } from "./render/Entities";
import { FxRender } from "./render/FxRender";
import { createStage, type Stage } from "./render/stage";
import { drawShadows, drawTelegraphs } from "./render/Telegraphs";
import type { CreateUI, HudState, ScreenPt, Settings, UI } from "./ui/contract";
import { Arena } from "./world/Arena";
import type { CreateLevel, Level } from "./world/levelTypes";

const q = new URLSearchParams(location.search);

const NO_INPUT = (): Actions => ({
  move: { x: 0, z: 0 },
  stick: { x: 0, y: 0 },
  light: false,
  heavy: false,
  dodge: false,
  toss: false,
  order: false,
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
  readonly level: Level;
  readonly entities: Entities;
  readonly decals = new Decals();
  readonly walls = new Walls();
  readonly fxRender = new FxRender();
  readonly ui: UI;
  readonly threats = new Threats();
  settings: Settings = loadSettings();

  screen: "title" | "play" = "title";
  paused = false;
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
  };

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
  private bossHud = { revealed: false, dead: false, hp: 0, maxHp: 1, broken: false, breakMeter: 0 };
  private perf = { on: q.has("fps"), frames: 0, time: 0, fps: 0, ms: 0 };
  private quality = { auto: !q.has("noauto"), scale: 1, bad: 0, frames: 0, ms: 0 };

  /** How long start-up took, in ms (level art, character models, shader warm-up). */
  readonly bootMs = { level: 0, models: 0, warm: 0 };

  constructor(canvas: HTMLCanvasElement, stageEl: HTMLElement, uiRoot: HTMLElement, createLevel: CreateLevel, createUI: CreateUI) {
    this.stage = createStage(canvas);
    fitStage(stageEl, uiRoot);
    const { scene, renderer } = this.stage;
    const camera = this.rig.camera;

    this.input = new Input(canvas);
    this.arena = new Arena(this.input, this.rig);
    this.arena.fx.sink = this.fxRender;

    let t = performance.now();
    this.level = createLevel();
    this.bootMs.level = Math.round(performance.now() - t);
    t = performance.now();
    this.entities = new Entities(camera);
    this.bootMs.models = Math.round(performance.now() - t);
    // The camera is in the scene so things parented to it (the first-person arms) are drawn.
    scene.add(this.level.root, this.entities.group, this.decals.mesh, this.walls.group, this.fxRender.group, camera);

    this.ui = createUI(uiRoot, {
      settings: () => this.settings,
      onSettings: (s) => {
        this.settings = s;
        saveSettings(s);
      },
      onResume: () => this.setPaused(false),
      project: (p, out) => projectToScreen(camera, p, out),
    });
    this.fxRender.labels = this.ui.labels;
    this.arena.onBanner = (title, sub, persistent) => this.ui.banner(title, sub, persistent);

    // The browser took the pointer back (Esc): that is the pause button for mouse players.
    this.input.onUnlock = () => {
      if (this.screen === "play" && !this.paused && this.pausable) this.setPaused(true);
    };

    this.hud = {
      screen: "title",
      state: "between",
      device: "kbm",
      camMode: this.settings.camMode,
      player: { hp: 1, maxHp: 1, dead: false },
      cub: { hp: 1, maxHp: 1, down: false, order: "attack", tossCd: 0 },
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
    this.entities.prewarm(renderer, scene, camera);
    this.bootMs.warm = Math.round(performance.now() - t);

    // The title's 350 ms guard counts from now, when the title can first be seen, and anything
    // pressed while loading is dropped (as the 2D title does).
    this.input.poll();
    this.titleAt = performance.now();
    this.ready = true;
    requestAnimationFrame(this.frame);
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

  /** Leave the title screen and start the run. */
  start() {
    if (this.screen !== "title") return;
    this.screen = "play";
    sfx.unlock();
    sfx.wave();
    this.arena.begin();
    this.input.wantLock = true;
    if (this.input.device === "kbm") this.input.requestLock();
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
    this.input.wantLock = !on;
    if (on) this.input.exitLock();
    else {
      // Capture the mouse again. Chrome refuses for about a second after Esc released it; in that
      // case the next click on the game captures it (the "click to look" hint says so).
      this.input.retryLock();
      if (this.input.device === "kbm" && this.input.sinceUnlock > 1300) this.input.requestLock();
    }
    sfx.ui();
  }

  setCamMode(mode: Settings["camMode"]) {
    if (this.settings.camMode === mode) return;
    this.settings = { ...this.settings, camMode: mode };
    saveSettings(this.settings);
    this.ui.toast(mode === "first" ? "CAMERA: FIRST PERSON" : "CAMERA: THIRD PERSON");
    sfx.ui();
  }

  /** Advance the simulation by `n` steps right now with no input (tests; works while frozen). */
  step(n = 1) {
    for (let i = 0; i < n && this.screen === "play"; i++) this.tick(NO_INPUT());
    this.alpha = 1;
  }

  /** One simulation step. Returns false when the loop should stop stepping this frame. */
  private tick(a: Actions): boolean {
    if (a.any) sfx.unlock();
    if (a.pause && this.pausable && !this.input.justUnlocked) {
      this.setPaused(true);
      return false;
    }
    if (a.camera) this.setCamMode(this.settings.camMode === "third" ? "first" : "third");
    if (this.debug.god) this.arena.player.iframes = 9999;
    this.arena.tick(a);
    if (this.arena.wantsRestart) {
      this.restart();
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
      const a = this.input.poll();
      if (a.any) {
        sfx.unlock();
        // A short guard so a key still held from loading the page does not skip the title.
        if (now - this.titleAt > 350) this.start();
      }
    } else if (this.paused) {
      const dir = this.input.menuDir();
      const a = this.input.poll();
      if (dir) this.ui.nav(dir);
      if (a.pause && !this.input.justUnlocked) this.setPaused(false);
      else if (a.confirm) this.ui.nav("confirm");
    } else {
      if (!this.debug.freeze) this.acc += real * this.debug.speed;
      const max = this.debug.speed > 1 ? Math.ceil(7 * this.debug.speed) : 5;
      let n = 0;
      while (this.acc >= STEP && n < max) {
        this.acc -= STEP;
        n++;
        if (!this.tick(this.input.poll())) break;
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
    if (play) drawTelegraphs(arena, d, this.walls, this.fxTime, alpha);
    this.fxRender.update(fxDt, d, camera);
    d.end();
    this.walls.end();
    this.fxRender.drawShards(arena.shards, alpha);

    // RIMEJAW waking up bursts the ice in the gate.
    const gate = arena.bossWake < 0 ? 0 : clamp(arena.bossWake / 0.65, 0, 1);
    if (gate !== this.gate) {
      this.gate = gate;
      this.level.setGateBurst(gate);
    }
    this.level.update(fxDt, this.fxTime, camera);

    const renderer = this.stage.renderer;
    renderer.info.reset();
    renderer.render(this.stage.scene, camera);

    this.fillHud();
    this.ui.update(real, this.hud);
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
    h.cub.hp = c.hp;
    h.cub.maxHp = c.maxHp;
    h.cub.down = c.down;
    h.cub.order = c.order;
    h.cub.tossCd = c.tossCd;
    h.wave = a.wave;
    h.bossStage = a.bossStage;
    let left = 0;
    let imps = 0;
    for (const e of a.enemies) {
      if (!e.targetable) continue;
      left++;
      if (e !== a.boss) imps++;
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
      h.boss = bh;
    } else h.boss = null;

    const lock = a.lock;
    if (lock && this.screen === "play") {
      const camera = this.rig.camera;
      h.lockOn = projectToScreen(camera, { x: lock.renderX(this.alpha), y: lock.y + (lock === b ? 2.3 : lock.r * 1.3), z: lock.renderZ(this.alpha) }, this.lockPt);
    } else h.lockOn = null;

    if (this.screen === "play" && !this.paused) this.threats.collect(a, this.rig.camera);
    else this.threats.list.length = 0;
    h.pointerLocked = this.input.locked || this.debug.fakeLock;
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
    if (real > 0.05) return; // a stall (tab switch, shader compile), not a slow GPU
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


// Contract between the game and the HTML/CSS overlay (HUD, title, pause menu, floating labels).
//
// The overlay is a 1280x720 logical layer (VIEW in config.ts) scaled to the stage with CSS, so all
// coordinates here are logical pixels: x 0..1280, y 0..720, origin top-left. It is a port of the 2D
// game's HudScene.ts / TitleScene.ts. The game calls update() once per rendered frame.

import type { Bindings } from "../core/bindings";
import type { Order } from "../sim/views";

export type Device = "pad" | "kbm" | "touch";
export type CamMode = "third" | "first";
/** fight / between = playing; won / lost = end banners; paused = pause menu. */
export type ArenaState = "fight" | "between" | "won" | "lost" | "paused";

/** Player settings, shown in the pause menu and saved by the game (localStorage, try/catch). */
export interface Settings {
  /** Mouse / stick look sensitivity multiplier, 0.2 .. 3. Default 1. */
  sens: number;
  invertY: boolean;
  camMode: CamMode;
  /** Music volume, 0..1. Default 0.6. */
  music: number;
}

export interface ScreenPt {
  x: number;
  y: number;
  /** False when the point is behind the camera (do not draw). */
  visible: boolean;
}

export interface WorldPt {
  x: number;
  y: number;
  z: number;
}

/** Edge-of-screen warning: an attacker winding up outside the view. */
export interface ThreatArrow {
  /** Where to draw the chevron (already clamped to just inside the screen edge). */
  x: number;
  y: number;
  /** Rotation in radians; 0 points right, PI/2 points down (screen space). Points at the attacker. */
  angle: number;
  /** 0..1 wind-up progress: pulse harder as it nears 1. */
  urgency: number;
  /** True for the boss (draw bigger). */
  big: boolean;
}

export interface PerfInfo {
  fps: number;
  /** Average frame time in ms. */
  ms: number;
  calls: number;
  triangles: number;
  /** Drawing buffer, e.g. "1280x720". */
  buffer: string;
}

/** Everything the overlay reads each frame. */
export interface HudState {
  /** "title" = title screen; "play" = HUD. */
  screen: "title" | "play";
  state: ArenaState;
  /** Last input device used: switches hint wording and key badges. */
  device: Device;
  camMode: CamMode;
  /** P1. `reviveK` is the 0..1 revive meter while down in 2-player mode. */
  player: { hp: number; maxHp: number; dead: boolean; reviveK?: number };
  /** 1 or 2. On the title screen: the current choice. In play: Lofis in the run. */
  players: number;
  /** P2 (only meaningful when players === 2). */
  player2: { hp: number; maxHp: number; dead: boolean; reviveK: number };
  /** P2's lock-on reticle, or null. */
  lockOn2: ScreenPt | null;
  cub: { hp: number; maxHp: number; down: boolean; order: Order; tossCd: number; healCd: number };
  /** Label of the toss button for its cooldown badge (from the bindings and devices in use). */
  keys: { toss: string };
  /** The archers' volley meter (0..1); `on` only when there are archers. `key` calls it. */
  volley: { on: boolean; charge: number; key: string };
  /** Controls hint lines (one per player in 2-player mode), already worded for the devices in use. */
  hints: string[];
  /**
   * Title screen: "pick" = choosing 1 or 2 players; "join" = 2 players pressing a button on their
   * own device. `slots` names the device each player joined with, or null while waiting.
   */
  title: { phase: "pick" | "join"; slots: [string | null, string | null] };
  /** 0-based wave index while in waves. */
  wave: number;
  totalWaves: number;
  /** True from the boss intro on: the wave text reads "BOSS". */
  bossStage: boolean;
  /** Targetable enemies ("N left"). */
  enemiesLeft: number;
  /** Targetable enemies that are not the boss ("+N imps" during the boss fight). */
  impsLeft: number;
  kills: number;
  /** Seconds played this run. */
  elapsed: number;
  combo: number;
  bestCombo: number;
  /** Goes up by one each time Lofi is hurt (red flash). */
  hurtTick: number;
  /** Goes up by one on each combo hit (counter pop). */
  comboTick: number;
  /**
   * The RIMEJAW shown in the boss panel (the locked one, else the nearest still standing). `left` is
   * how many are still standing in the final stage (two at the start).
   */
  boss: null | { revealed: boolean; dead: boolean; hp: number; maxHp: number; broken: boolean; breakMeter: number; left?: number };
  /** Lock-on reticle position, or null when nothing is locked. */
  lockOn: ScreenPt | null;
  threats: ThreatArrow[];
  /** Whether the pointer is captured (kbm). When false in play on kbm, show a "click to look" hint. */
  pointerLocked: boolean;
}

/** Text that lives at a point in the 3D world (damage numbers, barks). */
export interface WorldLabels {
  /** Damage number: pops, then drifts up and fades (2D Fx.number). `big` = 40 px instead of 28 px. */
  number(at: WorldPt, value: number, big: boolean, color: string): void;
  /**
   * Floating line of text (2D Fx.say): pops in, holds `ms`, drifts up and fades.
   * `at` may be a function for text that follows something (the Cub's speech bubble).
   * `size` is the font size in px (default 22). Returns a handle to remove it early.
   */
  say(at: WorldPt | (() => WorldPt), text: string, color: string, ms: number, size?: number): { remove(): void };
  /** Remove everything (restart). */
  clear(): void;
}

export type NavAction = "up" | "down" | "left" | "right" | "confirm";

export interface UI {
  /** Once per rendered frame. `dt` is real seconds (not slowed by slow-mo). */
  update(dt: number, s: HudState): void;
  /** Big center banner (2D HudScene.banner). Non-persistent ones fade after 1.1 s. */
  banner(title: string, sub: string, persistent: boolean): void;
  /** Short top-center notice, e.g. "CAMERA: FIRST PERSON". Fades after 1.5 s. */
  toast(text: string): void;
  readonly labels: WorldLabels;
  /** Show (or hide with null) the ?fps overlay. */
  setPerf(p: PerfInfo | null): void;
  /** Drive the pause menu from keyboard / pad. No-op when not paused. */
  nav(action: NavAction): void;
  /**
   * Esc / START in the pause menu: steps back out of a sub-page (CONTROLS). Returns true if it did,
   * false when there is nothing to step back from (then the game resumes).
   */
  back(): boolean;
  /** New run: clear banners, labels, bar trails, the hint timer. */
  reset(): void;
}

/** What a rebind capture got: a key, a pad button, or nothing (Esc / START / closed). */
export type Capture = { kind: "key"; code: string } | { kind: "pad"; button: number } | { kind: "cancel" };

export interface UIDeps {
  /** Current control bindings. Call onBindings with a new object when the player changes one. */
  bindings(): Bindings;
  onBindings(next: Bindings): void;
  /**
   * Wait for the next key ("key") or pad button ("pad") and hand it to `done` instead of the game.
   * Esc or START (or closing the menu) cancels. Only one capture at a time.
   */
  capture(kind: "key" | "pad", done: (r: Capture) => void): void;
  cancelCapture(): void;
  /** 1 or 2: which keyboard schemes matter right now (the controls page opens on those). */
  players(): number;
  /** The player chose Exit to title in the pause menu. */
  onExit(): void;
  /** Current settings. Call onSettings with a changed copy when the player edits one. */
  settings(): Settings;
  onSettings(next: Settings): void;
  /** The player chose Resume in the pause menu. */
  onResume(): void;
  /** World point -> logical screen point. Writes into and returns `out`. */
  project(p: WorldPt, out: ScreenPt): ScreenPt;
}

/** Signature of the overlay factory exported by src/ui/index.ts. */
export type CreateUI = (root: HTMLElement, deps: UIDeps) => UI;

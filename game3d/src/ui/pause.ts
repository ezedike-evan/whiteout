// Pause menu: dim layer, PAUSED, four settings, CONTROLS, Resume, Exit to title, and the controls list.
//
// It works with the mouse (this is the only part of the overlay that takes pointer events) and
// through nav() for keyboard and pad. Every change goes to deps.onSettings as a new Settings object;
// what is drawn always comes back from deps.settings(), so the game stays the owner of the values.
// CONTROLS opens the rebinding page (controls.ts) in place of the settings and the controls list.
// The controls list reads deps.bindings(), so a rebound key shows there too.

import { DEFAULT_BINDINGS, keyName, padName, type Bindings } from "../core/bindings";
import { ControlsPage } from "./controls";
import type { CamMode, HudState, NavAction, Settings, UIDeps } from "./contract";
import { Cls, Show, Txt, clamp, el, label } from "./dom";
import { WEDGE } from "./icons";

const SENS_MIN = 0.2;
const SENS_MAX = 3;
/** Slider track size in px (ui.css draws it with the same numbers). */
const SLIDER_W = 180;
const SLIDER_H = 12;

const ROW_SENS = 0;
const ROW_INVERT = 1;
const ROW_CAMERA = 2;
const ROW_MUSIC = 3;
const ROW_CONTROLS = 4;
const ROW_RESUME = 5;
const ROW_EXIT = 6;
const ROWS = 7;

/** The keys of the four move actions as one word: "WASD", "ARROWS", or the names in a row. */
function moveKeys(k: Record<"up" | "left" | "down" | "right", string>): string {
  if (k.up === "ArrowUp" && k.left === "ArrowLeft" && k.down === "ArrowDown" && k.right === "ArrowRight") return "ARROWS";
  const n = [keyName(k.up), keyName(k.left), keyName(k.down), keyName(k.right)];
  return n.every((x) => x.length === 1) ? n.join("") : n.join(" ");
}

/**
 * The controls list (the "Controls" table of docs/3D_SPEC.md), from the current bindings.
 * 1 player: the solo keyboard scheme with its fixed mouse extras. 2 players: the two halves of the
 * keyboard as "P1 / P2", and no camera controls (the camera turns on its own).
 */
function controlsList(b: Bindings, two: boolean): Array<readonly [string, string, string]> {
  const s = b.keys.solo;
  const p = b.pad;
  const k = (a: keyof typeof s) => (two ? `${keyName(b.keys.left[a])} / ${keyName(b.keys.right[a])}` : keyName(s[a]));
  const move = two ? `${moveKeys(b.keys.left)} / ${moveKeys(b.keys.right)}` : moveKeys(s);
  const pKey = Object.values(s).includes("KeyP") ? "" : " / P";
  return [
    ["Move", "Left stick / D-pad", move],
    ["Camera", two ? "Automatic" : "Right stick", two ? "Automatic" : "Mouse, arrow keys"],
    ["Attack (3-hit combo)", padName(p.light), two ? k("light") : `Left click / ${k("light")}`],
    ["Heavy", padName(p.heavy), two ? k("heavy") : `Right click / ${k("heavy")}`],
    ["Dodge roll", padName(p.dodge), k("dodge")],
    ["Yeti Toss", padName(p.toss), k("toss")],
    ["Yeti order", padName(p.order), k("order")],
    ["Camera mode", two ? "-" : padName(p.camera), two ? "-" : k("camera")],
    ["Lock-on", padName(p.lock), two ? k("lock") : `${k("lock")} / middle click`],
    ["Pause", "START", two ? "Esc" : `Esc${pKey}`],
    ["Confirm", "A / START", "Enter / Space"],
  ];
}
/** Rows in the controls list (the same in 1- and 2-player wording). */
const CONTROLS_ROWS = controlsList(DEFAULT_BINDINGS, false).length;
/** Controls list layout: left edge of the three columns, heading height, row height (px). */
const KEY_COLS = [0, 176, 342];
const KEY_HEAD = 34;
const KEY_ROW = 27;

/** Two-choice control: the picked side is filled. */
class Pair {
  private readonly first: Cls;
  private readonly second: Cls;
  private readonly a: HTMLElement;
  private readonly b: HTMLElement;

  constructor(parent: HTMLElement, labelA: string, labelB: string, pick: (second: boolean) => void) {
    const root = el(parent, "div", "wo-pair");
    root.setAttribute("role", "group");
    this.a = el(root, "div", "wo-pair-o", labelA);
    this.b = el(root, "div", "wo-pair-o", labelB);
    this.a.setAttribute("role", "button");
    this.b.setAttribute("role", "button");
    this.a.addEventListener("click", () => pick(false));
    this.b.addEventListener("click", () => pick(true));
    this.first = new Cls(this.a, "is-on");
    this.second = new Cls(this.b, "is-on");
    this.set(false);
  }

  set(second: boolean): void {
    this.first.set(!second);
    this.second.set(second);
    this.a.setAttribute("aria-pressed", second ? "false" : "true");
    this.b.setAttribute("aria-pressed", second ? "true" : "false");
  }
}

/** Horizontal slider in the bar style: a track, a fill and a round knob. Drag, click or nav(). */
class Slider {
  private readonly root: HTMLElement;
  private readonly track: HTMLElement;
  private readonly fill: CSSStyleDeclaration;
  private readonly knob: CSSStyleDeclaration;
  private readonly val: Txt;
  private dragging = false;

  constructor(
    row: HTMLElement,
    aria: string,
    private readonly min: number,
    private readonly max: number,
    pick: (v: number) => void,
  ) {
    this.root = el(row, "div", "wo-slider");
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", aria);
    this.root.setAttribute("aria-valuemin", String(min));
    this.root.setAttribute("aria-valuemax", String(max));
    const bar = el(this.root, "div", "wo-bar wo-slider-bar");
    this.track = el(bar, "div", "wo-bar-track");
    this.fill = el(this.track, "div", "wo-bar-fill").style;
    this.knob = el(this.root, "div", "wo-knob").style;
    this.val = new Txt(label(row, "wo-val t-r t-m").text);

    // The slider follows the pointer while it is held, also outside the track.
    const drag = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      if (r.width > 0) pick(min + clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min));
    };
    const drop = () => {
      this.dragging = false;
    };
    this.root.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // No capture (a synthetic pointer): the drag still works while the pointer is over the slider.
      }
      drag(e);
    });
    this.root.addEventListener("pointermove", (e) => {
      if (this.dragging) drag(e);
    });
    this.root.addEventListener("pointerup", drop);
    this.root.addEventListener("pointercancel", drop);
    this.root.addEventListener("lostpointercapture", drop);
  }

  /** Stop a drag (the menu closed). */
  release(): void {
    this.dragging = false;
  }

  /** Draw value `v`, shown as the text `shown`. */
  set(v: number, shown: string): void {
    const f = clamp((v - this.min) / (this.max - this.min), 0, 1);
    this.knob.transform = `translateX(${Math.round(f * SLIDER_W * 10) / 10}px)`;
    this.fill.transform = `translateX(${Math.round((Math.max(SLIDER_H, f * SLIDER_W) - SLIDER_W) * 10) / 10}px)`;
    this.val.set(shown);
    this.root.setAttribute("aria-valuenow", shown);
  }
}

export class PauseMenu {
  private open = false;
  private focus = -1;
  // Last values drawn.
  private sens = NaN;
  private music = NaN;
  private invertY: boolean | null = null;
  private camMode: CamMode | null = null;

  private readonly deps: UIDeps;
  private readonly shown: Show;
  private readonly sub: Txt;
  private readonly rows: Cls[] = [];
  private readonly sensSlider: Slider;
  private readonly musicSlider: Slider;
  private readonly invert: Pair;
  private readonly camera: Pair;
  private readonly keysPad: Cls;
  private readonly keysKbmHead: Txt;
  private readonly keyCells: Array<[Txt, Txt]> = [];
  /** Bindings and player count the controls list was last drawn for. */
  private keysFor: Bindings | null = null;
  private keysTwo = false;
  private readonly menuShown: Show;
  private readonly keysShown: Show;
  private readonly page: ControlsPage;
  private onPage = false;

  constructor(parent: HTMLElement, deps: UIDeps) {
    this.deps = deps;
    const root = el(parent, "div", "wo-pause");
    this.shown = new Show(root, false);
    el(root, "div", "wo-dim");
    label(root, "wo-pause-t t-c t-m", "PAUSED");
    this.sub = new Txt(label(root, "wo-pause-s t-c t-m").text);

    // Left column: settings.
    const menu = el(root, "div", "wo-menu");
    this.menuShown = new Show(menu, true);
    label(menu, "wo-head t-m", "SETTINGS");

    this.sensSlider = new Slider(this.row(menu, "MOUSE SENSITIVITY", ROW_SENS), "Mouse sensitivity", SENS_MIN, SENS_MAX, (v) => this.setSens(v));
    this.invert = new Pair(this.row(menu, "INVERT Y", ROW_INVERT), "OFF", "ON", (on) => this.setInvert(on));
    this.camera = new Pair(this.row(menu, "CAMERA", ROW_CAMERA), "THIRD PERSON", "FIRST PERSON", (first) => this.setCamera(first ? "first" : "third"));
    this.musicSlider = new Slider(this.row(menu, "MUSIC VOLUME", ROW_MUSIC), "Music volume", 0, 1, (v) => this.setMusic(v));
    const controls = this.row(menu, "CONTROLS", ROW_CONTROLS);
    controls.setAttribute("role", "button");
    el(el(controls, "div", "wo-pair"), "div", "wo-pair-o wo-go", "REMAP");
    controls.addEventListener("click", () => this.openPage());

    this.button(menu, "wo-resume", "RESUME", ROW_RESUME, () => this.deps.onResume());
    this.button(menu, "wo-resume wo-small wo-exit", "EXIT TO TITLE", ROW_EXIT, () => this.deps.onExit());

    // Right column: the controls list. Fixed columns, so every text is simply placed.
    const keys = el(root, "div", "wo-keys");
    this.keysShown = new Show(keys, true);
    this.keysPad = new Cls(keys, "is-pad");
    const cell = (col: number, y: number, cls: string, str: string) => {
      const l = label(keys, `t-m ${cls}`, str);
      l.box.style.left = `${KEY_COLS[col]}px`;
      l.box.style.top = `${y}px`;
      return l.text;
    };
    cell(0, KEY_HEAD / 2, "wo-head", "CONTROLS");
    cell(1, KEY_HEAD / 2, "wo-head c-pad", "GAMEPAD");
    this.keysKbmHead = new Txt(cell(2, KEY_HEAD / 2, "wo-head c-kbm", ""));
    // The action names never change; the two device columns are filled in by drawKeys().
    const names = controlsList(DEFAULT_BINDINGS, false);
    for (let i = 0; i < CONTROLS_ROWS; i++) {
      const y = KEY_HEAD + KEY_ROW * (i + 0.5);
      cell(0, y, "wo-key", names[i][0]);
      this.keyCells.push([new Txt(cell(1, y, "wo-key c-pad", "")), new Txt(cell(2, y, "wo-key c-kbm", ""))]);
    }

    // The CONTROLS page: takes the place of the settings and the list until BACK.
    this.page = new ControlsPage(root, deps, () => this.closePage());

    // Keep keyboard focus where the game has it (a click must not move it off the canvas),
    // and keep the browser's own menu out of the game.
    root.addEventListener("mousedown", (e) => e.preventDefault());
    root.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  update(s: HudState): void {
    const open = s.screen === "play" && s.state === "paused";
    if (open !== this.open) {
      this.open = open;
      this.shown.set(open);
      this.sensSlider.release();
      this.musicSlider.release();
      // Every open starts on the settings page, and a rebind still waiting is dropped on close.
      this.closePage();
      this.deps.cancelCapture();
      // Resume is focused first: confirm leaves the menu at once.
      if (open) this.setFocus(ROW_RESUME);
      this.keysFor = null;
    }
    if (!open) return;
    const pad = s.device === "pad";
    this.sub.set(pad ? "Press START to resume" : "Press ESC to resume");
    if (this.onPage) {
      this.page.update();
      return;
    }
    this.draw(this.deps.settings());
    this.keysPad.set(pad);
    this.drawKeys();
  }

  nav(action: NavAction): void {
    if (!this.open) return;
    if (this.onPage) {
      this.page.nav(action);
      return;
    }
    const row = this.focus;
    if (action === "up") this.setFocus((row + ROWS - 1) % ROWS);
    else if (action === "down") this.setFocus((row + 1) % ROWS);
    else if (action === "confirm") {
      const cur = this.deps.settings();
      if (row === ROW_INVERT) this.setInvert(!cur.invertY);
      else if (row === ROW_CAMERA) this.setCamera(cur.camMode === "first" ? "third" : "first");
      else if (row === ROW_CONTROLS) this.openPage();
      else if (row === ROW_RESUME) this.deps.onResume();
      else if (row === ROW_EXIT) this.deps.onExit();
    } else {
      const right = action === "right";
      if (row === ROW_SENS) this.setSens(this.deps.settings().sens + (right ? 0.1 : -0.1));
      else if (row === ROW_MUSIC) this.setMusic(this.deps.settings().music + (right ? 0.1 : -0.1));
      else if (row === ROW_INVERT) this.setInvert(right);
      else if (row === ROW_CAMERA) this.setCamera(right ? "first" : "third");
    }
  }

  /** Esc / START: leave the CONTROLS page if it is open. True if it was. */
  back(): boolean {
    if (!this.open || !this.onPage) return false;
    this.closePage();
    return true;
  }

  private row(menu: HTMLElement, text: string, index: number): HTMLElement {
    const r = el(menu, "div", "wo-row");
    el(r, "i", "wo-art wo-row-mark").innerHTML = WEDGE;
    label(r, "wo-row-l t-m", text);
    this.rows.push(new Cls(r, "is-focus"));
    // pointermove, not pointerenter: a mouse that is only lying there must not steal the focus from the pad.
    r.addEventListener("pointermove", () => this.setFocus(index));
    return r;
  }

  /** A full-width pill button (Resume, Exit to title) as menu row `index`. */
  private button(menu: HTMLElement, cls: string, text: string, index: number, act: () => void): void {
    const b = el(menu, "div", cls);
    b.setAttribute("role", "button");
    el(b, "span", "", text);
    this.rows.push(new Cls(b, "is-focus"));
    b.addEventListener("pointermove", () => this.setFocus(index));
    b.addEventListener("click", act);
  }

  private openPage(): void {
    if (this.onPage) return;
    this.onPage = true;
    this.sensSlider.release();
    this.musicSlider.release();
    this.menuShown.set(false);
    this.keysShown.set(false);
    this.page.open();
  }

  private closePage(): void {
    if (!this.onPage) return;
    this.onPage = false;
    this.page.close();
    this.menuShown.set(true);
    this.keysShown.set(true);
    // Back where the page was opened from.
    this.setFocus(ROW_CONTROLS);
    this.keysFor = null;
  }

  /** The controls list, redrawn only when the bindings or the player count changed. */
  private drawKeys(): void {
    const b = this.deps.bindings();
    const two = this.deps.players() === 2;
    if (b === this.keysFor && two === this.keysTwo) return;
    this.keysFor = b;
    this.keysTwo = two;
    this.keysKbmHead.set(two ? "KEYBOARD P1 / P2" : "KEYBOARD / MOUSE");
    const list = controlsList(b, two);
    for (let i = 0; i < CONTROLS_ROWS; i++) {
      this.keyCells[i][0].set(list[i][1]);
      this.keyCells[i][1].set(list[i][2]);
    }
  }

  private setFocus(index: number): void {
    if (index === this.focus) return;
    this.focus = index;
    for (let i = 0; i < ROWS; i++) this.rows[i].set(i === index);
  }

  private setSens(v: number): void {
    const cur = this.deps.settings();
    const sens = clamp(Math.round(v * 10) / 10, SENS_MIN, SENS_MAX);
    if (Math.abs(sens - cur.sens) < 1e-6) return;
    this.commit({ ...cur, sens });
  }

  private setMusic(v: number): void {
    const cur = this.deps.settings();
    const music = clamp(Math.round(v * 20) / 20, 0, 1);
    if (Math.abs(music - cur.music) < 1e-6) return;
    this.commit({ ...cur, music });
  }

  private setInvert(on: boolean): void {
    const cur = this.deps.settings();
    if (on === cur.invertY) return;
    this.commit({ ...cur, invertY: on });
  }

  private setCamera(mode: CamMode): void {
    const cur = this.deps.settings();
    if (mode === cur.camMode) return;
    this.commit({ ...cur, camMode: mode });
  }

  private commit(next: Settings): void {
    this.deps.onSettings(next);
    this.draw(next);
  }

  private draw(st: Settings): void {
    if (st.sens !== this.sens) {
      this.sens = st.sens;
      this.sensSlider.set(st.sens, st.sens.toFixed(1));
    }
    if (st.music !== this.music) {
      this.music = st.music;
      this.musicSlider.set(st.music, `${Math.round(st.music * 100)}%`);
    }
    if (st.invertY !== this.invertY) {
      this.invertY = st.invertY;
      this.invert.set(st.invertY);
    }
    if (st.camMode !== this.camMode) {
      this.camMode = st.camMode;
      this.camera.set(st.camMode === "first");
    }
  }
}

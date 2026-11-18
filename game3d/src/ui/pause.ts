// Pause menu: dim layer, PAUSED, three settings, Resume and the controls list.
//
// It works with the mouse (this is the only part of the overlay that takes pointer events) and
// through nav() for keyboard and pad. Every change goes to deps.onSettings as a new Settings object;
// what is drawn always comes back from deps.settings(), so the game stays the owner of the values.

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
const ROW_RESUME = 3;
const ROWS = 4;

/** The table in the "Controls" section of docs/3D_SPEC.md. */
const CONTROLS: ReadonlyArray<readonly [string, string, string]> = [
  ["Move", "Left stick / D-pad", "WASD"],
  ["Camera", "Right stick", "Mouse, arrow keys"],
  ["Attack (3-hit combo)", "X", "Left click / J"],
  ["Heavy", "Y", "Right click / K"],
  ["Dodge roll", "A or B", "Space / Shift"],
  ["Yeti Toss", "RB / RT", "E / L"],
  ["Yeti order", "LB / LT", "Q"],
  ["Camera mode", "L3", "C"],
  ["Lock-on", "R3", "Tab / middle click"],
  ["Pause", "START", "Esc / P"],
  ["Confirm", "A / START", "Enter / Space"],
];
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

export class PauseMenu {
  private open = false;
  private focus = -1;
  private dragging = false;
  // Last values drawn.
  private sens = NaN;
  private invertY: boolean | null = null;
  private camMode: CamMode | null = null;

  private readonly deps: UIDeps;
  private readonly shown: Show;
  private readonly sub: Txt;
  private readonly rows: Cls[] = [];
  private readonly slider: HTMLElement;
  private readonly track: HTMLElement;
  private readonly fill: CSSStyleDeclaration;
  private readonly knob: CSSStyleDeclaration;
  private readonly val: Txt;
  private readonly invert: Pair;
  private readonly camera: Pair;
  private readonly keysPad: Cls;

  constructor(parent: HTMLElement, deps: UIDeps) {
    this.deps = deps;
    const root = el(parent, "div", "wo-pause");
    this.shown = new Show(root, false);
    el(root, "div", "wo-dim");
    label(root, "wo-pause-t t-c t-m", "PAUSED");
    this.sub = new Txt(label(root, "wo-pause-s t-c t-m").text);

    // Left column: settings.
    const menu = el(root, "div", "wo-menu");
    label(menu, "wo-head t-m", "SETTINGS");

    const sensRow = this.row(menu, "MOUSE SENSITIVITY", ROW_SENS);
    this.slider = el(sensRow, "div", "wo-slider");
    this.slider.setAttribute("role", "slider");
    this.slider.setAttribute("aria-label", "Mouse sensitivity");
    this.slider.setAttribute("aria-valuemin", String(SENS_MIN));
    this.slider.setAttribute("aria-valuemax", String(SENS_MAX));
    const bar = el(this.slider, "div", "wo-bar wo-slider-bar");
    this.track = el(bar, "div", "wo-bar-track");
    this.fill = el(this.track, "div", "wo-bar-fill").style;
    this.knob = el(this.slider, "div", "wo-knob").style;
    this.val = new Txt(label(sensRow, "wo-val t-r t-m").text);

    this.invert = new Pair(this.row(menu, "INVERT Y", ROW_INVERT), "OFF", "ON", (on) => this.setInvert(on));
    this.camera = new Pair(this.row(menu, "CAMERA", ROW_CAMERA), "THIRD PERSON", "FIRST PERSON", (first) => this.setCamera(first ? "first" : "third"));

    const resume = el(menu, "div", "wo-resume");
    resume.setAttribute("role", "button");
    el(resume, "span", "", "RESUME");
    this.rows.push(new Cls(resume, "is-focus"));
    resume.addEventListener("pointermove", () => this.setFocus(ROW_RESUME));
    resume.addEventListener("click", () => this.deps.onResume());

    // Right column: the controls list. Fixed columns, so every text is simply placed.
    const keys = el(root, "div", "wo-keys");
    this.keysPad = new Cls(keys, "is-pad");
    const cell = (col: number, y: number, cls: string, str: string) => {
      const st = label(keys, `t-m ${cls}`, str).box.style;
      st.left = `${KEY_COLS[col]}px`;
      st.top = `${y}px`;
    };
    cell(0, KEY_HEAD / 2, "wo-head", "CONTROLS");
    cell(1, KEY_HEAD / 2, "wo-head c-pad", "GAMEPAD");
    cell(2, KEY_HEAD / 2, "wo-head c-kbm", "KEYBOARD / MOUSE");
    for (let i = 0; i < CONTROLS.length; i++) {
      const y = KEY_HEAD + KEY_ROW * (i + 0.5);
      cell(0, y, "wo-key", CONTROLS[i][0]);
      cell(1, y, "wo-key c-pad", CONTROLS[i][1]);
      cell(2, y, "wo-key c-kbm", CONTROLS[i][2]);
    }

    // The slider follows the pointer while it is held, also outside the track.
    const drag = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      if (r.width > 0) this.setSens(SENS_MIN + clamp((e.clientX - r.left) / r.width, 0, 1) * (SENS_MAX - SENS_MIN));
    };
    const drop = () => {
      this.dragging = false;
    };
    this.slider.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      try {
        this.slider.setPointerCapture(e.pointerId);
      } catch {
        // No capture (a synthetic pointer): the drag still works while the pointer is over the slider.
      }
      drag(e);
    });
    this.slider.addEventListener("pointermove", (e) => {
      if (this.dragging) drag(e);
    });
    this.slider.addEventListener("pointerup", drop);
    this.slider.addEventListener("pointercancel", drop);
    this.slider.addEventListener("lostpointercapture", drop);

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
      this.dragging = false;
      // Resume is focused first: confirm leaves the menu at once.
      if (open) this.setFocus(ROW_RESUME);
    }
    if (!open) return;
    this.draw(this.deps.settings());
    const pad = s.device === "pad";
    this.keysPad.set(pad);
    this.sub.set(pad ? "Press START to resume" : "Press ESC to resume");
  }

  nav(action: NavAction): void {
    if (!this.open) return;
    const row = this.focus;
    if (action === "up") this.setFocus((row + ROWS - 1) % ROWS);
    else if (action === "down") this.setFocus((row + 1) % ROWS);
    else if (action === "confirm") {
      const cur = this.deps.settings();
      if (row === ROW_INVERT) this.setInvert(!cur.invertY);
      else if (row === ROW_CAMERA) this.setCamera(cur.camMode === "first" ? "third" : "first");
      else if (row === ROW_RESUME) this.deps.onResume();
    } else {
      const right = action === "right";
      if (row === ROW_SENS) this.setSens(this.deps.settings().sens + (right ? 0.1 : -0.1));
      else if (row === ROW_INVERT) this.setInvert(right);
      else if (row === ROW_CAMERA) this.setCamera(right ? "first" : "third");
    }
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

  private setFocus(index: number): void {
    if (index === this.focus) return;
    this.focus = index;
    for (let i = 0; i < ROWS; i++) this.rows[i].set(i === index);
  }

  private setSens(v: number): void {
    const cur = this.deps.settings();
    const sens = clamp(Math.round(v * 10) / 10, SENS_MIN, SENS_MAX);
    if (Math.abs(sens - cur.sens) < 1e-6) return;
    this.commit({ sens, invertY: cur.invertY, camMode: cur.camMode });
  }

  private setInvert(on: boolean): void {
    const cur = this.deps.settings();
    if (on === cur.invertY) return;
    this.commit({ sens: cur.sens, invertY: on, camMode: cur.camMode });
  }

  private setCamera(mode: CamMode): void {
    const cur = this.deps.settings();
    if (mode === cur.camMode) return;
    this.commit({ sens: cur.sens, invertY: cur.invertY, camMode: mode });
  }

  private commit(next: Settings): void {
    this.deps.onSettings(next);
    this.draw(next);
  }

  private draw(st: Settings): void {
    if (st.sens !== this.sens) {
      this.sens = st.sens;
      const f = clamp((st.sens - SENS_MIN) / (SENS_MAX - SENS_MIN), 0, 1);
      this.knob.transform = `translateX(${Math.round(f * SLIDER_W * 10) / 10}px)`;
      this.fill.transform = `translateX(${Math.round((Math.max(SLIDER_H, f * SLIDER_W) - SLIDER_W) * 10) / 10}px)`;
      const shown = st.sens.toFixed(1);
      this.val.set(shown);
      this.slider.setAttribute("aria-valuenow", shown);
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

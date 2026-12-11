// Pause menu CONTROLS page: rebind the keys of one keyboard scheme, or the pad buttons.
//
// It takes the place of the settings list (pause.ts hides the settings and the key reference while
// it is open) and is driven the same way: mouse, or nav() from keyboard and pad. A row asks the game
// to capture the next key or button (deps.capture); the answer goes through bindKey / bindPad and
// back to the game as a new Bindings object (deps.onBindings). Like the settings rows, what is drawn
// always comes back from deps.bindings(): the game owns the values.
//
// Layout: a tab row, then the actions in two columns (column-major), then RESET and BACK under the
// two columns. Focus is a (row, column) pair over that grid.

import {
  ACT_NAME,
  DEFAULT_BINDINGS,
  KEY_ACTS,
  PAD_ACTS,
  bindKey,
  bindPad,
  cloneBindings,
  keyName,
  padName,
  schemeActs,
  type Bindings,
  type ButtonAct,
  type KeyAct,
  type KeyScheme,
} from "../core/bindings";
import type { Capture, NavAction, UIDeps } from "./contract";
import { Cls, Show, Txt, el, label } from "./dom";
import { WEDGE } from "./icons";

type Tab = KeyScheme | "pad";

const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ["solo", "KEYBOARD"],
  ["left", "KEYBOARD P1 (LEFT)"],
  ["right", "KEYBOARD P2 (RIGHT)"],
  ["pad", "CONTROLLER"],
];
/** Most actions a scheme has (the solo keyboard). */
const MAX_ACTS = KEY_ACTS.length;
/** How long "KEY RESERVED" stays on a row (ms). */
const FLASH_MS = 1100;

const HINT_IDLE = "PICK AN ACTION, THEN PRESS ITS NEW KEY";
const HINT_KEY = "ESC CANCELS";
const HINT_PAD = "START CANCELS";

interface ActRow {
  show: Show;
  focus: Cls;
  wait: Cls;
  bad: Cls;
  name: Txt;
  bind: Txt;
  style: CSSStyleDeclaration;
}

export class ControlsPage {
  private tab: Tab = "solo";
  private acts: readonly KeyAct[] = KEY_ACTS;
  /** Rows per column for the current tab. */
  private half = MAX_ACTS / 2;
  /** Focus: row 0 = tabs, 1..half = actions, half + 1 = RESET / BACK. Column 0 or 1. */
  private fr = 0;
  private fc = 0;
  /** Action row waiting for a key / button, or -1. */
  private waiting = -1;
  /** Bumped on every capture start and cancel, so a stale answer is dropped. */
  private token = 0;
  /** Action row showing "KEY RESERVED", and until when. */
  private flash = -1;
  private flashUntil = 0;
  /** Last bindings drawn (the game hands out a new object on every change). */
  private drawn: Bindings | null = null;

  private readonly shown: Show;
  private readonly tabRow: Cls;
  private readonly tabOn: Cls[] = [];
  private readonly rows: ActRow[] = [];
  private readonly reset: Cls;
  private readonly back: Cls;
  private readonly hint: Txt;

  constructor(
    parent: HTMLElement,
    private readonly deps: UIDeps,
    private readonly onBack: () => void,
  ) {
    const root = el(parent, "div", "wo-ctl");
    this.shown = new Show(root, false);
    label(root, "wo-head wo-ctl-head t-m", "CONTROLS");
    this.hint = new Txt(label(root, "wo-head wo-ctl-hint t-r t-m").text, "");

    // Tabs: the scheme being edited.
    const tabs = el(root, "div", "wo-row wo-ctl-tabs");
    el(tabs, "i", "wo-art wo-row-mark").innerHTML = WEDGE;
    const pair = el(tabs, "div", "wo-pair");
    pair.setAttribute("role", "tablist");
    this.tabRow = new Cls(tabs, "is-focus");
    tabs.addEventListener("pointermove", () => this.setFocus(0, this.fc));
    TABS.forEach(([id, name]) => {
      const t = el(pair, "div", "wo-pair-o", name);
      t.setAttribute("role", "tab");
      this.tabOn.push(new Cls(t, "is-on"));
      t.addEventListener("click", () => this.setTab(id));
    });

    // Action rows: made once for the longest scheme, placed in the grid per tab.
    const grid = el(root, "div", "wo-ctl-grid");
    for (let i = 0; i < MAX_ACTS; i++) {
      const r = el(grid, "div", "wo-row wo-ctl-row");
      r.setAttribute("role", "button");
      el(r, "i", "wo-art wo-row-mark").innerHTML = WEDGE;
      const name = new Txt(label(r, "wo-row-l t-m").text);
      const bind = el(r, "div", "wo-pair wo-bind");
      const cap = el(bind, "div", "wo-pair-o");
      this.rows.push({
        show: new Show(r, true),
        focus: new Cls(r, "is-focus"),
        wait: new Cls(r, "is-wait"),
        bad: new Cls(r, "is-bad"),
        name,
        bind: new Txt(cap),
        style: r.style,
      });
      r.addEventListener("pointermove", () => {
        const [row, col] = this.cell(i);
        this.setFocus(row, col);
      });
      r.addEventListener("click", () => this.startCapture(i));
    }

    // RESET under the left column, BACK under the right one.
    const foot = el(root, "div", "wo-ctl-foot");
    const button = (text: string, col: number, act: () => void): Cls => {
      const b = el(foot, "div", "wo-resume wo-small");
      b.setAttribute("role", "button");
      el(b, "span", "", text);
      b.addEventListener("pointermove", () => this.setFocus(this.half + 1, col));
      b.addEventListener("click", act);
      return new Cls(b, "is-focus");
    };
    this.reset = button("RESET TO DEFAULTS", 0, () => this.resetTab());
    this.back = button("BACK", 1, () => this.onBack());

    // While a rebind waits, a click anywhere on the pause menu cancels it (and does nothing else).
    parent.addEventListener(
      "click",
      (e) => {
        if (this.waiting < 0) return;
        e.stopPropagation();
        this.cancel();
      },
      true,
    );
  }

  /** True while a rebind waits for its key or button: the menu ignores nav() meanwhile. */
  get busy(): boolean {
    return this.waiting >= 0;
  }

  open(): void {
    this.shown.set(true);
    this.flash = -1;
    this.fr = 0;
    this.fc = 0;
    this.setTab(this.deps.players() === 2 ? "left" : "solo");
  }

  /** Leave the page (BACK, or the pause menu closed). Any capture in flight is dropped. */
  close(): void {
    this.cancel();
    this.shown.set(false);
  }

  /** Once per frame while the page is open. */
  update(): void {
    if (this.flash >= 0 && performance.now() >= this.flashUntil) {
      this.flash = -1;
      this.drawn = null;
    }
    if (this.deps.bindings() !== this.drawn) this.draw();
  }

  nav(action: NavAction): void {
    if (this.busy) return;
    const last = this.half + 1;
    if (action === "up" || action === "down") {
      const step = action === "up" ? -1 : 1;
      let r = this.fr;
      // Skip the empty cell at the bottom of a short right column.
      do r = (r + step + last + 1) % (last + 1);
      while (!this.exists(r, this.fc));
      this.setFocus(r, this.fc);
    } else if (action === "left" || action === "right") {
      if (this.fr === 0) {
        const i = TABS.findIndex(([id]) => id === this.tab);
        const n = (i + (action === "right" ? 1 : TABS.length - 1)) % TABS.length;
        this.setTab(TABS[n][0]);
      } else {
        const c = action === "right" ? 1 : 0;
        if (this.exists(this.fr, c)) this.setFocus(this.fr, c);
        else if (c === 1) this.setFocus(this.fr - 1, 1);
      }
    } else if (this.fr === 0) {
      const i = TABS.findIndex(([id]) => id === this.tab);
      this.setTab(TABS[(i + 1) % TABS.length][0]);
    } else if (this.fr === last) {
      if (this.fc === 0) this.resetTab();
      else this.onBack();
    } else {
      this.startCapture(this.fc * this.half + this.fr - 1);
    }
  }

  /** Whether grid cell (r, c) holds something (the right column can be one short). */
  private exists(r: number, c: number): boolean {
    if (r === 0 || r === this.half + 1) return true;
    return c * this.half + r - 1 < this.acts.length;
  }

  /** Grid cell of action row `i`. */
  private cell(i: number): [number, number] {
    const c = i < this.half ? 0 : 1;
    return [i - c * this.half + 1, c];
  }

  private setFocus(r: number, c: number): void {
    if (this.busy) return;
    this.fr = r;
    this.fc = c;
    this.tabRow.set(r === 0);
    for (let i = 0; i < MAX_ACTS; i++) {
      const [ri, ci] = this.cell(i);
      this.rows[i].focus.set(i < this.acts.length && ri === r && ci === c);
    }
    const foot = r === this.half + 1;
    this.reset.set(foot && c === 0);
    this.back.set(foot && c === 1);
  }

  private setTab(tab: Tab): void {
    if (this.busy) return;
    this.tab = tab;
    this.acts = tab === "pad" ? PAD_ACTS : schemeActs(tab);
    this.half = Math.ceil(this.acts.length / 2);
    this.flash = -1;
    TABS.forEach(([id], i) => this.tabOn[i].set(id === tab));
    for (let i = 0; i < MAX_ACTS; i++) {
      const row = this.rows[i];
      const on = i < this.acts.length;
      row.show.set(on);
      if (!on) continue;
      const [r, c] = this.cell(i);
      row.name.set(ACT_NAME[this.acts[i]]);
      row.style.gridRow = String(r);
      row.style.gridColumn = String(c + 1);
    }
    // Keep the focus on a cell that still exists (the footer moved, columns got shorter).
    let r = this.fr;
    if (r > this.half) r = this.half + 1;
    while (!this.exists(r, this.fc)) r--;
    this.setFocus(r, this.fc);
    this.drawn = null;
    this.draw();
  }

  private startCapture(i: number): void {
    if (this.busy || i < 0 || i >= this.acts.length) return;
    const [r, c] = this.cell(i);
    this.setFocus(r, c);
    const tab = this.tab;
    const act = this.acts[i];
    const token = ++this.token;
    this.waiting = i;
    this.flash = -1;
    this.drawn = null;
    this.draw();
    this.deps.capture(tab === "pad" ? "pad" : "key", (res: Capture) => {
      if (token !== this.token) return;
      this.waiting = -1;
      let next: Bindings | null = null;
      let tried = false;
      if (res.kind === "key" && tab !== "pad") {
        tried = true;
        next = bindKey(this.deps.bindings(), tab, act, res.code);
      } else if (res.kind === "pad" && tab === "pad") {
        tried = true;
        next = bindPad(this.deps.bindings(), act as ButtonAct, res.button);
      }
      if (next) this.deps.onBindings(next);
      else if (tried) {
        this.flash = i;
        this.flashUntil = performance.now() + FLASH_MS;
      }
      this.drawn = null;
      this.draw();
    });
  }

  /** Drop a capture in flight (the game also hears about it). */
  private cancel(): void {
    this.deps.cancelCapture();
    if (this.waiting < 0) return;
    this.token++;
    this.waiting = -1;
    this.drawn = null;
  }

  /** The tab's scheme back to its defaults. A 2-player half also frees its keys in the other half. */
  private resetTab(): void {
    if (this.busy) return;
    const next = cloneBindings(this.deps.bindings());
    const tab = this.tab;
    if (tab === "pad") next.pad = { ...DEFAULT_BINDINGS.pad };
    else {
      next.keys[tab] = { ...DEFAULT_BINDINGS.keys[tab] };
      if (tab !== "solo") {
        // Both halves are held at once: a key the other half took from this one goes back to that
        // half's own default, or is left unbound when this half uses that too.
        const mine = next.keys[tab];
        const other = next.keys[tab === "left" ? "right" : "left"];
        const used = new Set(Object.values(mine).filter(Boolean));
        for (const a of KEY_ACTS) {
          if (!used.has(other[a])) continue;
          const d = DEFAULT_BINDINGS.keys[tab === "left" ? "right" : "left"][a];
          other[a] = d && !used.has(d) && !Object.values(other).includes(d) ? d : "";
        }
      }
    }
    this.flash = -1;
    this.deps.onBindings(next);
    this.drawn = null;
    this.draw();
  }

  private draw(): void {
    const b = this.deps.bindings();
    this.drawn = b;
    const pad = this.tab === "pad";
    for (let i = 0; i < this.acts.length; i++) {
      const row = this.rows[i];
      const wait = i === this.waiting;
      const bad = i === this.flash;
      row.wait.set(wait);
      row.bad.set(bad);
      const act = this.acts[i];
      if (wait) row.bind.set(pad ? "PRESS A BUTTON…" : "PRESS A KEY…");
      else if (bad) row.bind.set(pad ? "BUTTON RESERVED" : "KEY RESERVED");
      else row.bind.set(pad ? padName(b.pad[act as ButtonAct]) : keyName(b.keys[this.tab as KeyScheme][act]));
    }
    this.hint.set(this.waiting < 0 ? HINT_IDLE : pad ? HINT_PAD : HINT_KEY);
  }
}

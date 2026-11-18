// Damage numbers and floating text that live at points of the 3D world (2D game: Fx.number / Fx.say).
//
// A fixed pool of elements, made once. Each live label is re-projected through deps.project() every
// frame and moved with a transform; nothing is created or measured while the game runs.
//
// These texts change many times a second, so they are plain HTML text with the "hot" outline of
// ui.css (.wo-o), which is about three times cheaper to lay out than the SVG text of the rest of the HUD.

import type { ScreenPt, UIDeps, WorldLabels, WorldPt } from "./contract";
import { Anchor, Fade, backOut, el } from "./dom";

/** Pool size. A heavy slam into a full wave makes about ten numbers at once. */
const MAX = 28;
/** Label text is laid out at 2x and drawn at half scale, so it stays sharp while it pops (see ui.css). */
const SS = 2;

const NUMBER = 0;
const SAY = 1;

// Fx.number: 28 px (40 px big), stroke 7. Scale 0.4 -> 1 (1.15 big) in 110 ms, Back.easeOut; after
// 260 ms it rises 50 px (70 big) and fades over 420 ms, Quad.easeIn.
const NUM_SIZE = 28;
const NUM_BIG = 40;
const NUM_STROKE = 7;
const NUM_POP = 0.11;
const NUM_HOLD = 0.26;
const NUM_OUT = 0.42;
// Fx.say: stroke 6, at most 380 px wide (ui.css). Scale 0.6 -> 1 in 140 ms, Back.easeOut; holds; then
// rises 24 px and fades in 300 ms, linear.
const SAY_STROKE = 6;
const SAY_POP = 0.14;
const SAY_OUT = 0.3;

class Slot implements WorldPt {
  // World point, copied at spawn (the caller may reuse its vector).
  x = 0;
  y = 0;
  z = 0;
  follow: (() => WorldPt) | null = null;
  alive = false;
  kind = NUMBER;
  big = false;
  /** Goes up at every spawn, so an old handle cannot remove a newer label in the same slot. */
  gen = 0;
  /** Sideways jitter in px, set once at spawn (numbers only). */
  jx = 0;
  age = 0;
  /** Seconds the line stays before it fades (say only). */
  hold = 0;

  readonly text: Text;
  readonly pos: Anchor;
  readonly fade: Fade;
  private readonly root: HTMLElement;
  private readonly span: HTMLElement;
  private say = false;
  private color = "";
  private size = 0;
  private stroke = 0;

  constructor(parent: HTMLElement) {
    this.root = el(parent, "div", "wo-pop wo-lab");
    this.span = el(this.root, "span", "wo-o");
    this.text = document.createTextNode("");
    this.span.appendChild(this.text);
    this.pos = new Anchor(this.root, 1 / SS);
    this.fade = new Fade(this.root);
    this.fade.set(0);
  }

  /** Font size and stroke in logical px. A `say` line wraps and sits on top of its point; a number is centered on it. */
  look(say: boolean, size: number, stroke: number, color: string): void {
    if (say !== this.say) {
      this.say = say;
      this.root.className = say ? "wo-pop wo-lab is-say" : "wo-pop wo-lab";
    }
    if (size !== this.size) {
      this.size = size;
      this.span.style.fontSize = `${size * SS}px`;
    }
    if (stroke !== this.stroke) {
      this.stroke = stroke;
      // The outline is a ring of radius stroke / 2, drawn at 2x.
      this.span.style.setProperty("--r", `${(stroke / 2) * SS}px`);
    }
    if (color !== this.color) {
      this.color = color;
      this.span.style.color = color;
    }
  }
}

class Handle {
  private readonly owner: Labels;
  private readonly slot: Slot;
  private readonly gen: number;
  constructor(owner: Labels, slot: Slot) {
    this.owner = owner;
    this.slot = slot;
    this.gen = slot.gen;
  }
  remove(): void {
    if (this.slot.alive && this.slot.gen === this.gen) this.owner.release(this.slot);
  }
}

export class Labels implements WorldLabels {
  private readonly slots: Slot[] = [];
  private readonly project: UIDeps["project"];
  private readonly pt: ScreenPt = { x: 0, y: 0, visible: false };
  private live = 0;

  constructor(parent: HTMLElement, project: UIDeps["project"]) {
    this.project = project;
    const layer = el(parent, "div", "wo-labels");
    for (let i = 0; i < MAX; i++) this.slots.push(new Slot(layer));
  }

  number(at: WorldPt, value: number, big: boolean, color: string): void {
    const s = this.take();
    s.kind = NUMBER;
    s.big = big;
    s.follow = null;
    s.x = at.x;
    s.y = at.y;
    s.z = at.z;
    s.jx = Math.floor(Math.random() * 29) - 14; // Phaser.Math.Between(-14, 14)
    s.hold = 0;
    s.look(false, big ? NUM_BIG : NUM_SIZE, NUM_STROKE, color);
    s.text.data = String(Math.round(value));
  }

  say(at: WorldPt | (() => WorldPt), text: string, color: string, ms: number, size = 22): { remove(): void } {
    const s = this.take();
    s.kind = SAY;
    s.big = false;
    if (typeof at === "function") s.follow = at;
    else {
      s.follow = null;
      s.x = at.x;
      s.y = at.y;
      s.z = at.z;
    }
    s.jx = 0;
    s.hold = ms / 1000;
    s.look(true, size, SAY_STROKE, color);
    s.text.data = text;
    return new Handle(this, s);
  }

  clear(): void {
    for (let i = 0; i < MAX; i++) if (this.slots[i].alive) this.release(this.slots[i]);
  }

  release(s: Slot): void {
    if (!s.alive) return;
    s.alive = false;
    s.follow = null;
    s.fade.set(0);
    this.live--;
  }

  /** `frozen` = the game is paused: labels stay where they are in their animation (2D paused its tweens). */
  update(dt: number, frozen: boolean): void {
    if (this.live === 0) return;
    const step = frozen ? 0 : dt;
    for (let i = 0; i < MAX; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      const age = s.age;
      s.age = age + step;
      let scale = 1;
      let rise = 0;
      let alpha = 1;
      if (s.kind === NUMBER) {
        const k = (age - NUM_HOLD) / NUM_OUT;
        if (k >= 1) {
          this.release(s);
          continue;
        }
        const end = s.big ? 1.15 : 1;
        scale = age >= NUM_POP ? end : 0.4 + (end - 0.4) * backOut(age / NUM_POP);
        if (k > 0) {
          const e = k * k;
          rise = (s.big ? 70 : 50) * e;
          alpha = 1 - e;
        }
      } else {
        const k = (age - s.hold) / SAY_OUT;
        if (k >= 1) {
          this.release(s);
          continue;
        }
        scale = age >= SAY_POP ? 1 : 0.6 + 0.4 * backOut(age / SAY_POP);
        if (k > 0) {
          rise = 24 * k;
          alpha = 1 - k;
        }
      }
      const p = this.project(s.follow !== null ? s.follow() : s, this.pt);
      if (!p.visible) {
        s.fade.set(0);
        continue;
      }
      s.pos.set(p.x + s.jx, p.y - rise, scale, 0);
      s.fade.set(alpha);
    }
  }

  /** A free slot, or when the pool is full the damage number that is furthest along. */
  private take(): Slot {
    const slots = this.slots;
    let pick = slots[0];
    let free = false;
    for (let i = 0; i < MAX; i++) {
      if (!slots[i].alive) {
        pick = slots[i];
        free = true;
        break;
      }
    }
    if (!free) {
      let best = -1;
      for (let i = 0; i < MAX; i++) {
        const s = slots[i];
        const score = s.kind === NUMBER ? 1000 + s.age : s.age;
        if (score > best) {
          best = score;
          pick = s;
        }
      }
      this.release(pick);
    }
    pick.alive = true;
    pick.gen++;
    pick.age = 0;
    this.live++;
    return pick;
  }
}

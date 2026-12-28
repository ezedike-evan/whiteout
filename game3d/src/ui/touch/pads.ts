// The parts every touch layout is made of: buttons, the floating stick, the half of the screen that turns the camera.
// Sizes are real screen pixels (this layer is not scaled with the picture), so a thumb always finds the same button.

import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./touch.css";
import { buzz } from "./phone";

/** How far the thumb travels for full speed. */
const REACH = 46;

interface Hold {
  down?(e: PointerEvent): void;
  move?(e: PointerEvent): void;
  up?(e: PointerEvent, cancelled: boolean): void;
}

export class Pads {
  readonly root = document.createElement("div");
  /** The stick now: x right, y forward, 0..1. */
  readonly stick = { x: 0, y: 0 };
  /** True while a finger is on the stick, or on the looking half. */
  steering = false;
  looking = false;
  private timers = new Set<number>();
  /** Lets go of everything held, when the controls go away under the fingers. */
  private letGo = new Set<() => void>();

  constructor(cls: string) {
    this.root.className = `tc ${cls}`;
    this.root.addEventListener("contextmenu", (e) => e.preventDefault());
    document.body.append(this.root);
  }

  /** Take everything off, ready for another layout. */
  clear() {
    this.release();
    this.letGo.clear();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.root.replaceChildren();
  }

  release() {
    for (const fn of this.letGo) fn();
  }

  show(on: boolean) {
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    if (!on) this.release();
  }

  later(fn: () => void, ms: number) {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
    return () => {
      clearTimeout(t);
      this.timers.delete(t);
    };
  }

  add<T extends HTMLElement>(html: string): T {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    const e = t.content.firstElementChild as T;
    this.root.append(e);
    return e;
  }

  /** One finger on one control. It ends on up, on cancel and on lost capture, so nothing can stay stuck down. */
  hold(el: HTMLElement, h: Hold) {
    let id: number | null = null;
    const end = (e: PointerEvent | null, cancelled: boolean) => {
      if (id === null || (e && e.pointerId !== id)) return;
      id = null;
      el.classList.remove("on");
      h.up?.(e ?? new PointerEvent("pointercancel"), cancelled);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (id !== null) return;
      id = e.pointerId;
      try {
        el.setPointerCapture(id);
      } catch {
        /* a scripted finger has nothing to capture */
      }
      el.classList.add("on");
      h.down?.(e);
    });
    el.addEventListener("pointermove", (e) => e.pointerId === id && h.move?.(e));
    el.addEventListener("pointerup", (e) => end(e, false));
    el.addEventListener("pointercancel", (e) => end(e, true));
    el.addEventListener("lostpointercapture", (e) => end(e, true));
    this.letGo.add(() => end(null, true));
  }

  /** A round button at `right`, `bottom` from the safe corner. */
  key(name: string, icon: string, size: number, right: number, bottom: number, h: Hold & { main?: boolean; ring?: boolean } = {}) {
    const b = this.add<HTMLButtonElement>(
      `<button type="button" class="k${h.main ? " main" : ""}" tabindex="-1" aria-label="${name}" style="width:${size}px;height:${size}px;right:calc(var(--r) + ${right}px);bottom:calc(var(--b) + ${bottom}px)">${
        h.ring ? `<svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.9" stroke-dashoffset="0"/></svg>` : ""
      }${icon}</button>`,
    );
    this.hold(b, {
      ...h,
      down: (e) => {
        buzz(8);
        h.down?.(e);
      },
    });
    return b;
  }

  /** The ring round a button: 0 just used, 1 ready again. */
  ready(b: HTMLElement, k: number) {
    const q = Math.round(Math.max(0, Math.min(1, k)) * 50) / 50;
    if (b.dataset.k === String(q)) return;
    b.dataset.k = String(q);
    b.classList.toggle("wait", q < 1);
    b.querySelector<SVGElement>(".ring circle")!.style.strokeDashoffset = String(100 - q * 100);
  }

  /** The stick: it starts wherever the left thumb lands. */
  addStick() {
    const zone = this.add(`<div class="zone zl"></div>`);
    const s = this.add(`<div class="st"><i></i></div>`);
    const dot = s.firstElementChild as HTMLElement;
    let ox = 0;
    let oy = 0;
    this.hold(zone, {
      down: (e) => {
        ox = e.clientX;
        oy = e.clientY;
        s.style.cssText = `left:${ox - 62}px;top:${oy - 62}px;bottom:auto`;
        s.classList.add("on");
        this.steering = true;
      },
      move: (e) => {
        const x = e.clientX - ox;
        const y = e.clientY - oy;
        const d = Math.hypot(x, y);
        const k = d > REACH ? REACH / d : 1;
        dot.style.transform = `translate(${x * k}px,${y * k}px)`;
        // A little slack in the middle, so a resting thumb does not creep.
        const m = Math.min(1, Math.max(0, d / REACH - 0.12) / 0.88);
        this.stick.x = d ? (x / d) * m : 0;
        this.stick.y = d ? (-y / d) * m : 0;
      },
      up: () => {
        s.style.cssText = "";
        dot.style.transform = "";
        s.classList.remove("on");
        this.stick.x = this.stick.y = 0;
        this.steering = false;
      },
    });
  }

  /** The right half: drag to look. `tap` hears a touch that never moved. */
  addLook(look: (dx: number, dy: number) => void, tap?: (x: number, y: number) => void) {
    const zone = this.add(`<div class="zone zr"></div>`);
    let x = 0;
    let y = 0;
    let far = 0;
    this.hold(zone, {
      down: (e) => {
        x = e.clientX;
        y = e.clientY;
        far = 0;
        this.looking = true;
      },
      move: (e) => {
        far += Math.abs(e.clientX - x) + Math.abs(e.clientY - y);
        look(e.clientX - x, e.clientY - y);
        x = e.clientX;
        y = e.clientY;
      },
      up: (_e, cancelled) => {
        this.looking = false;
        if (!cancelled && far < 10) tap?.(x, y);
      },
    });
  }
}

/** Shown over a fight or a drive while the phone is upright. */
export function turnNote() {
  const e = document.createElement("div");
  e.className = "tc-turn";
  e.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="22" width="48" height="27" rx="5"/><path d="M22 12a22 22 0 0 1 20 0M42 12l-7-3M42 12l-3 6"/></svg><b>Turn your phone sideways</b>`;
  document.body.append(e);
}

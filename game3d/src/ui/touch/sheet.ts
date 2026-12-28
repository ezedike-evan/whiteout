// The settings sheet of a phone: which touch controls, how fast the camera turns, the music. In a fight it is also the
// pause menu. It says what is chosen and hands every change straight back; nothing is kept here.

import type { Settings } from "../contract";
import { LAYOUTS, setTouchLayout, touchLayout, type Layout } from "./phone";

export interface SheetHost {
  title: string;
  /** The big button. */
  done: { label: string; act(): void };
  /** The quiet one, if there is one. */
  leave?: { label: string; act(): void };
  /** The fight's settings; the map has none of its own. */
  settings?(): Settings;
  onSettings?(next: Settings): void;
}

export class Sheet {
  private readonly el = document.createElement("div");

  constructor(private host: SheetHost) {
    this.el.className = "tc-sheet";
    this.el.hidden = true;
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-label", host.title);
    document.body.append(this.el);
    this.el.addEventListener("click", (e) => this.click(e));
    this.el.addEventListener("input", (e) => {
      const i = e.target as HTMLInputElement;
      const s = this.host.settings?.();
      if (s && (i.name === "sens" || i.name === "music")) this.host.onSettings?.({ ...s, [i.name]: Number(i.value) });
    });
  }

  get open() {
    return !this.el.hidden;
  }

  show(on: boolean) {
    if (on === this.open) return;
    if (on) this.draw();
    this.el.hidden = !on;
  }

  private draw() {
    const s = this.host.settings?.();
    const two = (name: string, key: string, a: string, b: string, second: boolean) =>
      `<div class="two" role="radiogroup" aria-label="${name}"><span>${name}</span><div><button type="button" role="radio" data-${key}="0" aria-checked="${!second}">${a}</button><button type="button" role="radio" data-${key}="1" aria-checked="${second}">${b}</button></div></div>`;
    const right = s
      ? `<label>Look speed<input type="range" name="sens" min="0.2" max="3" step="0.1" value="${s.sens}"></label>
        <label>Music<input type="range" name="music" min="0" max="1" step="0.05" value="${s.music}"></label>
        ${two("Camera", "cam", "Behind Lofi", "Lofi's eyes", s.camMode === "first")}
        ${two("Look up", "inv", "Drag up", "Drag down", s.invertY)}`
      : "";
    this.el.innerHTML = `<div class="in"><section><h2>Controls</h2><div class="pick" role="radiogroup" aria-label="Controls">${LAYOUTS.map(
      (l) => `<button type="button" role="radio" data-pad="${l.id}" aria-checked="${l.id === touchLayout()}">${l.name}<small>${l.about}</small></button>`,
    ).join("")}</div></section><section><h2>${this.host.title}</h2>${right}<div class="end">${
      this.host.leave ? `<button type="button" class="quiet" data-leave>${this.host.leave.label}</button>` : ""
    }<button type="button" class="main" data-done>${this.host.done.label}</button></div></section></div>`;
  }

  private click(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    const s = this.host.settings?.();
    if (b.dataset.pad) setTouchLayout(b.dataset.pad as Layout);
    else if (b.dataset.cam && s) this.host.onSettings?.({ ...s, camMode: b.dataset.cam === "1" ? "first" : "third" });
    else if (b.dataset.inv && s) this.host.onSettings?.({ ...s, invertY: b.dataset.inv === "1" });
    else if ("done" in b.dataset) return this.host.done.act();
    else if ("leave" in b.dataset) return this.host.leave?.act();
    this.draw();
  }
}

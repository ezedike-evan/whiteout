// Center banner, top toast and the ?fps readout.

import type { PerfInfo } from "./contract";
import { Cls, Fade, Scale, Show, Txt, backOut, el, label, popLabel } from "./dom";

/** The 2D game colors exactly this title red. */
const LOSE_TITLE = "LOFI IS DOWN";

/**
 * HudScene.banner(): an 84 px title that pops in from scale 1.6 (260 ms, Back.easeOut) over a gold
 * 26 px subtitle. Non-persistent banners fade after 1.1 s, in 0.4 s.
 */
export class Banner {
  private t = 0;
  private on = false;
  private persistent = false;
  private hasSub = false;
  private readonly title: Txt;
  private readonly sub: Txt;
  private readonly danger: Cls;
  private readonly scale: Scale;
  private readonly titleFade: Fade;
  private readonly subFade: Fade;

  constructor(parent: HTMLElement) {
    const title = popLabel(parent, "wo-banner-t", "t-c t-m");
    const sub = label(parent, "wo-banner-s t-c t-m");
    this.title = new Txt(title.text);
    this.sub = new Txt(sub.text);
    this.danger = new Cls(title.box, "is-danger");
    this.scale = new Scale(title.box);
    this.titleFade = new Fade(title.box);
    this.subFade = new Fade(sub.box);
    this.titleFade.set(0);
    this.subFade.set(0);
  }

  show(title: string, sub: string, persistent: boolean): void {
    this.title.set(title);
    this.sub.set(sub);
    this.danger.set(title === LOSE_TITLE);
    this.hasSub = sub !== "";
    this.persistent = persistent;
    this.t = 0;
    this.on = true;
  }

  clear(): void {
    this.on = false;
    this.titleFade.set(0);
    this.subFade.set(0);
  }

  update(dt: number): void {
    if (!this.on) return;
    const t = this.t;
    this.t = t + dt;
    let a = 1;
    if (!this.persistent && t > 1.1) {
      a = 1 - (t - 1.1) / 0.4;
      if (a <= 0) {
        this.clear();
        return;
      }
    }
    this.scale.set(t < 0.26 ? 1.6 - 0.6 * backOut(t / 0.26) : 1);
    this.titleFade.set(a);
    this.subFade.set(this.hasSub ? a : 0);
  }
}

/** Short top-center notice (camera mode). Stays 1.5 s, fades in 0.4 s. */
export class Toast {
  private t = 0;
  private on = false;
  private readonly txt: Txt;
  private readonly fade: Fade;

  constructor(parent: HTMLElement) {
    const e = label(parent, "wo-toast t-c");
    this.txt = new Txt(e.text);
    this.fade = new Fade(e.box);
    this.fade.set(0);
  }

  show(text: string): void {
    this.txt.set(text);
    this.t = 0;
    this.on = true;
  }

  update(dt: number): void {
    if (!this.on) return;
    const t = this.t;
    this.t = t + dt;
    let a = 1;
    if (t > 1.5) {
      a = 1 - (t - 1.5) / 0.4;
      if (a <= 0) {
        this.on = false;
        a = 0;
      }
    }
    this.fade.set(a);
  }
}

/** "60 fps  16.7 ms  92 calls  61k tris  1280x720". The text is rebuilt only when a shown number changes. */
export class Perf {
  private fps = -1;
  private ms = -1;
  private calls = -1;
  private tris = -1;
  private buffer = "";
  private readonly shown: Show;
  private readonly txt: Txt;

  constructor(parent: HTMLElement) {
    const e = el(parent, "div", "wo-perf");
    this.shown = new Show(e, false);
    this.txt = new Txt(e);
  }

  set(p: PerfInfo | null): void {
    this.shown.set(p !== null);
    if (p === null) return;
    const fps = Math.round(p.fps);
    const ms = Math.round(p.ms * 10);
    const tris = p.triangles >= 1000 ? Math.round(p.triangles / 1000) * 1000 : Math.round(p.triangles);
    if (fps === this.fps && ms === this.ms && p.calls === this.calls && tris === this.tris && p.buffer === this.buffer) return;
    this.fps = fps;
    this.ms = ms;
    this.calls = p.calls;
    this.tris = tris;
    this.buffer = p.buffer;
    this.txt.set(`${fps} fps  ${(ms / 10).toFixed(1)} ms  ${p.calls} calls  ${tris >= 1000 ? `${tris / 1000}k` : tris} tris  ${p.buffer}`);
  }
}

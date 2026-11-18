// Title screen: text over the live 3D scene, laid out like the 2D TitleScene (everything on the left,
// the right half left clear for Lofi and the Cub).

import type { HudState } from "./contract";
import { Fade, Scale, Show, Txt, backOut, clamp, el, label, popLabel } from "./dom";

/** TitleScene: the logo goes from scale 0.8 / alpha 0 to 1 in 500 ms, Back.easeOut. */
const POP = 0.5;

const TAGLINE = "A Lofi the Yeti adventure";
const BLURB_1 = "The mountain froze. You and your Yeti are";
const BLURB_2 = "the only ones still standing.";
const BEST = "Best with a controller";

export class Title {
  private t = 0;
  private on = false;
  /** The player asked the system for less motion: the prompt stays lit instead of pulsing. */
  private readonly still: boolean;
  private readonly shown: Show;
  private readonly logoScale: Scale;
  private readonly logoFade: Fade;
  private readonly prompt: Txt;
  private readonly promptFade: Fade;

  constructor(parent: HTMLElement) {
    this.still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = el(parent, "div", "wo-title");
    this.shown = new Show(root, false);
    el(root, "div", "wo-title-shade");
    const logo = popLabel(root, "wo-logo", "t-m", "WHITEOUT");
    this.logoScale = new Scale(logo.box);
    this.logoFade = new Fade(logo.box);
    label(root, "wo-tag t-m", TAGLINE);
    label(root, "wo-blurb wo-blurb-1", BLURB_1);
    label(root, "wo-blurb wo-blurb-2", BLURB_2);
    const prompt = label(root, "wo-prompt t-m");
    this.prompt = new Txt(prompt.text);
    this.promptFade = new Fade(prompt.box);
    label(root, "wo-best t-m", BEST);
  }

  update(dt: number, s: HudState): void {
    const show = s.screen === "title";
    if (show !== this.on) {
      this.on = show;
      this.shown.set(show);
      this.t = 0;
    }
    if (!show) return;
    const t = this.t;
    this.t = t + dt;
    const e = t >= POP ? 1 : backOut(t / POP);
    this.logoScale.set(0.8 + 0.2 * e);
    this.logoFade.set(clamp(e, 0, 1));
    this.prompt.set(s.device === "pad" ? "Press A" : "Press Enter");
    // TitleScene: alpha 0.55 + 0.45 * sin(time / 260 ms).
    this.promptFade.set(this.still ? 1 : 0.55 + 0.45 * Math.sin((t * 1000) / 260));
  }
}

// Title screen: text over the live 3D scene, laid out like the 2D TitleScene (everything on the left,
// the right half left clear for Lofi and the Cub).

import type { HudState } from "./contract";
import { Cls, Fade, Scale, Show, Txt, backOut, clamp, el, label, popLabel } from "./dom";

/** TitleScene: the logo goes from scale 0.8 / alpha 0 to 1 in 500 ms, Back.easeOut. */
const POP = 0.5;

const TAGLINE = "A Lofi the Yeti adventure";
const BLURB_1 = "The mountain froze. You and your Yeti are";
const BLURB_2 = "the only ones still standing.";
const BEST = "Best with a controller";
const COOP_HINT = "Then each player presses a button on their own controller or half of the keyboard";
const JOIN_HINT = "Controller, or keyboard left (WASD side) / right (arrows side)     ESC back";
/** The player picker's marker slides between the two rows (px apart) in this many seconds. */
const ROW_GAP = 46;
const MARK_TIME = 0.12;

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
  private readonly best: Txt;
  private readonly rows: Cls[] = [];
  private readonly rowText: Txt[] = [];
  private readonly rowJoined: Cls[] = [];
  private readonly mark: CSSStyleDeclaration;
  private readonly markShown: Show;
  private markY = 0;
  private markQ = -1;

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
    // 1 / 2 players: two rows and a gold marker that slides to the chosen one.
    const pick = el(root, "div", "wo-pick");
    const mark = el(pick, "div", "wo-pick-mark");
    this.mark = mark.style;
    this.markShown = new Show(mark, true);
    for (const [i, str] of [[1, "1 PLAYER"], [2, "2 PLAYERS"]] as const) {
      const row = label(pick, `wo-pick-row wo-pick-${i} t-m`);
      this.rowText.push(new Txt(row.text, str));
      this.rows.push(new Cls(row.box, "is-on"));
      this.rowJoined.push(new Cls(row.box, `is-p${i}`));
    }
    const prompt = label(root, "wo-prompt t-m");
    this.prompt = new Txt(prompt.text);
    this.promptFade = new Fade(prompt.box);
    this.best = new Txt(label(root, "wo-best t-m").text, BEST);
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
    const two = s.players === 2;
    const join = s.title.phase === "join";
    const slots = s.title.slots;
    if (join) {
      // Each player's slot: the device they joined with, or a waiting line.
      for (let i = 0; i < 2; i++) {
        const d = slots[i];
        this.rowText[i].set(d ? `P${i + 1}   ${d}` : `P${i + 1}   press a button...`);
        this.rows[i].set(!!d);
        this.rowJoined[i].set(!!d);
      }
    } else {
      this.rowText[0].set("1 PLAYER");
      this.rowText[1].set("2 PLAYERS");
      this.rows[0].set(!two);
      this.rows[1].set(two);
      this.rowJoined[0].set(false);
      this.rowJoined[1].set(false);
    }
    this.markShown.set(!join);
    // Slide the marker to the chosen row (transform only).
    const want = two ? 1 : 0;
    this.markY = this.still ? want : this.markY + clamp(want - this.markY, -dt / MARK_TIME, dt / MARK_TIME);
    const y = Math.round(this.markY * ROW_GAP * 4) / 4;
    if (y !== this.markQ) {
      this.markQ = y;
      this.mark.transform = `translateY(${y}px)`;
    }
    const full = !!slots[0] && !!slots[1];
    if (s.device === "touch") this.prompt.set("Tap to start");
    else if (join) this.prompt.set(full ? (s.device === "pad" ? "Both in! Press A to start" : "Both in! Press Enter to start") : "Join: press any button");
    else this.prompt.set(s.device === "pad" ? (two ? "Press A" : "Press A to start") : two ? "Press Enter" : "Press Enter to start");
    this.best.set(join ? JOIN_HINT : two ? COOP_HINT : BEST);
    // TitleScene: alpha 0.55 + 0.45 * sin(time / 260 ms).
    this.promptFade.set(this.still ? 1 : 0.55 + 0.45 * Math.sin((t * 1000) / 260));
  }
}

// A fight under two thumbs. The three layouts press the same buttons a controller would (Input.inject), so the fight,
// its recording and its replay on the server know nothing about touch.

import { TUNE } from "../../config";
import type { Input } from "../../core/Input";
import type { HudState, Settings } from "../contract";
import { LOFI_HEAD } from "../icons";
import { I } from "./icons";
import { Pads, turnNote } from "./pads";
import { buzz, onTouchLayout, touchLayout } from "./phone";
import { Sheet } from "./sheet";

/** Holding the hit button this long makes it a heavy hit. */
const HOLD_MS = 320;
const HOLD_MS_B = 280;
/** A finger that travels this far on the right half is a swipe. */
const SWIPE = 34;

export interface TouchFightHost {
  input: Input;
  settings(): Settings;
  onSettings(s: Settings): void;
  resume(): void;
  leave(): void;
  /** What the end of the fight leads to: back to the map, or another run. */
  after: string;
  /** Something stands that could be locked on to, and nothing is. */
  wantsLock(): boolean;
}

export class TouchFight {
  private readonly pads = new Pads("tc-fight");
  private readonly sheet: Sheet;
  private built = "";
  private draw: (s: HudState) => void = () => {};
  /** A swipe pushes the stick its way for a moment, so the roll goes where the finger went. */
  private flick: { x: number; y: number; until: number } | null = null;
  private lockAt = 0;
  private hurt = 0;

  constructor(private host: TouchFightHost) {
    turnNote();
    this.sheet = new Sheet({
      title: "Paused",
      done: { label: "Keep fighting", act: () => host.resume() },
      leave: { label: "Leave", act: () => host.leave() },
      settings: () => host.settings(),
      onSettings: (s) => host.onSettings(s),
    });
    onTouchLayout(() => (this.built = ""));
  }

  /** Every frame, after the HUD state is filled in. */
  update(s: HudState) {
    const { input } = this.host;
    const over = s.state === "won" || s.state === "lost";
    this.sheet.show(s.screen === "play" && s.state === "paused");
    // A controller in use hides the buttons; the next touch brings them back.
    const want = s.screen === "title" ? "title" : s.state === "paused" ? "" : over ? "over" : `play-${touchLayout()}-${s.volley.on}`;
    this.pads.show(!!want && s.device !== "pad");
    if (want && want !== this.built) this.build(want, s);
    if (!want.startsWith("play")) {
      input.virtualStick = null;
      input.turn = 0;
      return;
    }
    const now = performance.now();
    if (this.flick && now > this.flick.until) this.flick = null;
    input.virtualStick = this.flick ?? this.pads.stick;
    // No thumb on the camera: it swings round gently after the way Lofi runs.
    input.turn = this.pads.looking ? 0 : this.pads.stick.x * 0.32;
    if (touchLayout() === "b" && now - this.lockAt > 500 && this.host.wantsLock()) {
      this.lockAt = now;
      input.inject("lock");
    }
    if (s.hurtTick !== this.hurt) {
      if (s.hurtTick > this.hurt) buzz(35);
      this.hurt = s.hurtTick;
    }
    this.draw(s);
  }

  private build(want: string, s: HudState) {
    this.built = want;
    const p = this.pads;
    const press = (n: Parameters<Input["inject"]>[0]) => this.host.input.inject(n);
    p.clear();
    this.draw = () => {};
    if (want === "title" || want === "over") {
      const b = want === "title" ? p.add(`<button type="button" class="all" aria-label="Start"></button>`) : p.add(`<button type="button" class="answer">${this.host.after}</button>`);
      b.addEventListener("click", () => press("confirm"));
      return;
    }
    const layout = touchLayout();
    const look = (dx: number, dy: number) => this.host.input.addLook(dx * 1.9, dy * 1.5);
    const rings: Array<(s: HudState) => void> = [];
    const toss = (s: HudState) => (s.cub.down ? 0 : 1 - Math.max(0, s.cub.tossCd) / TUNE.toss.cd);
    const order = (b: HTMLElement) => rings.push((s) => b.setAttribute("aria-label", s.cub.order === "attack" ? "Cub attacks. Tap to call it back" : "Cub stays close. Tap to send it in"));

    if (layout === "b") this.gestures();
    else p.addLook(look);
    p.addStick();

    if (layout === "a") {
      p.key("Hit", I.hit, 88, 4, 6, { main: true, down: () => press("light") });
      p.key("Heavy hit", I.heavy, 60, 104, 4, { down: () => press("heavy") });
      p.key("Dodge", I.dodge, 60, 90, 78, { down: () => press("dodge") });
      const t = p.key("Toss the Cub", I.toss, 60, 18, 110, { ring: true, down: () => press("toss") });
      rings.push((s) => p.ready(t, toss(s)));
      if (s.volley.on) {
        const v = p.key("Archers, fire", I.volley, 50, 172, 38, { ring: true, down: () => press("volley") });
        rings.push((s) => p.ready(v, s.volley.charge));
      }
      order(p.key("Cub", I.order, 50, 158, 106, { down: () => press("order") }));
      p.key("Lock on", I.lock, 50, 94, 154, { down: () => press("lock") });
    } else if (layout === "b") {
      const t = p.key("Toss the Cub", I.toss, 58, 0, 160, { ring: true, down: () => press("toss") });
      rings.push((s) => p.ready(t, toss(s)));
      if (s.volley.on) {
        const v = p.key("Archers, fire", I.volley, 58, 0, 90, { ring: true, down: () => press("volley") });
        rings.push((s) => p.ready(v, s.volley.charge));
      }
      order(p.key("Cub", I.order, 58, 0, 20, { down: () => press("order") }));
    } else {
      let stop = () => {};
      p.key("Hit. Hold for a heavy hit", I.hit, 96, 6, 8, {
        main: true,
        down: () => {
          press("light");
          stop = p.later(() => {
            press("heavy");
            buzz(18);
          }, HOLD_MS);
        },
        up: () => stop(),
      });
      p.key("Dodge", I.dodge, 78, 116, 8, { down: () => press("dodge") });
      const card = (name: string, icon: string, bottom: number, act: "toss" | "volley", ready: (s: HudState) => boolean) => {
        const c = p.add(`<button type="button" class="ready off" tabindex="-1" style="bottom:calc(var(--b) + ${bottom}px)">${icon}${name}</button>`);
        p.hold(c, {
          down: () => {
            press(act);
            buzz(8);
          },
        });
        rings.push((s) => c.classList.toggle("off", !ready(s)));
      };
      card("Toss the Cub", I.toss, 122, "toss", (s) => !s.cub.down && s.cub.tossCd <= 0);
      card("Archers, fire", I.volley, 180, "volley", (s) => s.volley.on && s.volley.charge >= 1);
    }

    const me = p.add(`<div class="me">${LOFI_HEAD}<div class="bar"><i></i></div><div class="bar cub"><i></i></div></div>`);
    me.setAttribute("aria-hidden", "true");
    const [mine, cub] = [...me.querySelectorAll<HTMLElement>(".bar")];
    const top = p.add(`<div class="top"><span></span><small></small></div>`);
    const pz = p.add<HTMLButtonElement>(`<button type="button" class="k pz" aria-label="Pause">${I.pause}</button>`);
    pz.addEventListener("click", () => press("pause"));
    const set = (e: Element, t: string) => e.textContent !== t && (e.textContent = t);
    const fill = (b: HTMLElement, k: number) => ((b.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.max(0, Math.min(1, k)).toFixed(3)})`);
    this.draw = (s) => {
      for (const r of rings) r(s);
      fill(mine, s.player.hp / s.player.maxHp);
      mine.classList.toggle("low", s.player.hp / s.player.maxHp < 0.3);
      fill(cub, s.cub.hp / s.cub.maxHp);
      cub.classList.toggle("down", s.cub.down);
      set(top.firstElementChild!, s.bossStage ? "Rimejaw" : `Wave ${Math.min(s.wave + 1, s.totalWaves)} of ${s.totalWaves}`);
      set(top.lastElementChild!, s.bossStage ? (s.impsLeft ? `${s.impsLeft} imps` : "") : s.enemiesLeft ? `${s.enemiesLeft} left` : "");
    };
  }

  /** Layout B: tap to hit, hold for heavy, swipe to roll that way. The camera follows the locked enemy. */
  private gestures() {
    const p = this.pads;
    const { input } = this.host;
    const zone = p.add(`<div class="zone zr"></div>`);
    const ring = (x: number, y: number, big = false) => {
      const r = p.add(`<i class="trail${big ? " big" : ""}" style="left:${x}px;top:${y}px"></i>`);
      p.later(() => r.remove(), 380);
    };
    let x = 0;
    let y = 0;
    let done = false;
    let stop = () => {};
    p.hold(zone, {
      down: (e) => {
        x = e.clientX;
        y = e.clientY;
        done = false;
        stop = p.later(() => {
          done = true;
          input.inject("heavy");
          ring(x, y, true);
          buzz(18);
        }, HOLD_MS_B);
      },
      move: (e) => {
        const dx = e.clientX - x;
        const dy = e.clientY - y;
        const d = Math.hypot(dx, dy);
        if (done || d < SWIPE) return;
        done = true;
        stop();
        this.flick = { x: dx / d, y: -dy / d, until: performance.now() + 90 };
        input.inject("dodge");
        buzz(8);
      },
      up: (_e, cancelled) => {
        stop();
        if (done || cancelled) return;
        input.inject("light");
        ring(x, y);
        buzz(8);
      },
    });
    let used = false;
    try {
      used = localStorage.getItem("whiteout.touchTip") === "1";
    } catch {
      /* show it again */
    }
    if (used) return;
    const tip = p.add(`<div class="tip"><span><b></b>Tap to hit</span><span><b class="h"></b>Hold for heavy</span><span><b class="s"></b>Swipe to dodge</span></div>`);
    zone.addEventListener(
      "pointerdown",
      () => {
        try {
          localStorage.setItem("whiteout.touchTip", "1");
        } catch {
          /* fine */
        }
        p.later(() => (tip.style.opacity = "0"), 2500);
      },
      { once: true },
    );
  }
}

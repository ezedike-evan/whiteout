// WHITEOUT overlay: HUD, title screen, pause menu and floating world labels as plain HTML/CSS over the
// 3D canvas. The whole API between the game and this folder is contract.ts.
//
//   hud.ts      the 2D HudScene, ported, plus crosshair / lock-on reticle / threat arrows
//   title.ts    title screen
//   pause.ts    pause menu (the only part that takes the mouse)
//   labels.ts   damage numbers and barks at 3D points
//   notices.ts  center banner, toast, ?fps readout
//   ui.css      every position, size and color

import "./ui.css";
import { CSS, FONT } from "../config";
import type { CreateUI, HudState, NavAction, PerfInfo, UI } from "./contract";
import { el } from "./dom";
import { Hud } from "./hud";
import { Labels } from "./labels";
import { Banner, Perf, Toast } from "./notices";
import { PauseMenu } from "./pause";
import { Title } from "./title";

/** A frame longer than this (tab was in the background) is treated as this long. */
const MAX_DT = 0.25;

export const createUI: CreateUI = (root, deps) => {
  const wrap = el(root, "div", "wo");
  const st = wrap.style;
  st.fontFamily = FONT;
  st.setProperty("--ink", CSS.ink);
  st.setProperty("--night", CSS.night);
  st.setProperty("--snow", CSS.snow);
  st.setProperty("--gold", CSS.gold);
  st.setProperty("--ember", CSS.ember);
  st.setProperty("--danger", CSS.danger);
  st.setProperty("--ice", CSS.ice);
  st.setProperty("--p1", CSS.lofiBlue);
  st.setProperty("--p2", CSS.lofiPink);
  st.setProperty("--heal", CSS.heal);

  // Paint order, bottom to top. World labels sit under the HUD, as the arena did under the 2D HUD scene.
  const labels = new Labels(wrap, deps.project);
  const hud = new Hud(wrap);
  const banner = new Banner(wrap);
  const title = new Title(wrap);
  const pause = new PauseMenu(wrap, deps);
  const toast = new Toast(wrap);
  const perf = new Perf(wrap);

  // Moving parts are compositor layers that keep the resolution they were first drawn at. When the
  // window changes size the overlay is scaled by a new factor, so drop the layers for two frames and
  // let the browser draw them again at the new size.
  let flat = false;
  const restore = () => {
    flat = false;
    wrap.classList.remove("is-flat");
  };
  const wait = () => requestAnimationFrame(restore);
  window.addEventListener("resize", () => {
    if (flat) return;
    flat = true;
    wrap.classList.add("is-flat");
    requestAnimationFrame(wait);
  });

  const ui: UI = {
    update(dt: number, s: HudState): void {
      const step = dt > 0 ? (dt < MAX_DT ? dt : MAX_DT) : 0;
      hud.update(step, s);
      title.update(step, s);
      labels.update(step, s.screen === "play" && s.state === "paused");
      banner.update(step);
      toast.update(step);
      pause.update(s);
    },
    banner(titleText: string, sub: string, persistent: boolean): void {
      banner.show(titleText, sub, persistent);
    },
    toast(text: string): void {
      toast.show(text);
    },
    labels,
    setPerf(p: PerfInfo | null): void {
      perf.set(p);
    },
    nav(action: NavAction): void {
      pause.nav(action);
    },
    back(): boolean {
      return pause.back();
    },
    reset(): void {
      hud.reset();
      banner.clear();
      labels.clear();
    },
  };
  return ui;
};

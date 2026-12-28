import { VIEW } from "../config";
import { PHONE } from "../ui/touch/phone";

/**
 * Keep `stage` as the largest 16:9 box that fits the window and scale the 1280x720 overlay `ui`
 * to match it. A phone held sideways is wider than 16:9: there the box and the overlay take the whole window (VIEW.w
 * grows, the height stays 720). Returns a function that stops listening.
 */
export function fitStage(stage: HTMLElement, ui: HTMLElement | null, onResize?: (cssW: number, cssH: number) => void): () => void {
  const apply = () => {
    const wide = window.innerWidth / Math.max(1, window.innerHeight);
    VIEW.w = PHONE ? Math.round(VIEW.h * Math.min(2.4, Math.max(16 / 9, wide))) : 1280;
    const k = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
    // (On a phone rounded up: a dark line down the edge would show.)
    const round = PHONE ? Math.ceil : Math.floor;
    const w = Math.max(1, round(VIEW.w * k));
    const h = Math.max(1, round(VIEW.h * k));
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    if (ui) {
      ui.style.transform = `scale(${w / VIEW.w})`;
      ui.style.width = `${VIEW.w}px`;
      ui.style.setProperty("--vw", `${VIEW.w}px`);
    }
    onResize?.(w, h);
  };
  if (PHONE) document.documentElement.classList.add("phone");
  apply();
  window.addEventListener("resize", apply);
  return () => window.removeEventListener("resize", apply);
}

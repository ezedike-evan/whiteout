import { VIEW } from "../config";

/**
 * Keep `stage` as the largest 16:9 box that fits the window and scale the 1280x720 overlay `ui`
 * to match it. Returns a function that stops listening.
 */
export function fitStage(stage: HTMLElement, ui: HTMLElement | null, onResize?: (cssW: number, cssH: number) => void): () => void {
  const apply = () => {
    const k = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
    const w = Math.max(1, Math.floor(VIEW.w * k));
    const h = Math.max(1, Math.floor(VIEW.h * k));
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    if (ui) ui.style.transform = `scale(${w / VIEW.w})`;
    onResize?.(w, h);
  };
  apply();
  window.addEventListener("resize", apply);
  return () => window.removeEventListener("resize", apply);
}

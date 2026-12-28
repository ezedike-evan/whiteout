import "@fontsource/lilita-one";
import type { Game } from "./Game";
import type { MapView } from "./map/MapView";

/** Address settings the game reads. With none of them, the visitor gets the landing page. */
const GAME_KEYS = ["play", "map", "cave", "siege", "boss", "wave", "coop", "stub", "nolevel", "nohud", "noauto", "quiet", "fps", "hd", "noaa", "jarvis", "archers", "archerlevel", "targeting", "cooldown", "debug", "bought", "resume", "return", "seed", "soldiers", "clean"];

function showError(msg: string) {
  const el = document.getElementById("stage");
  if (el) el.innerHTML = `<div style="position:absolute;inset:0;display:grid;place-content:center;justify-items:center;padding:16px"><p style="font:20px/1.4 system-ui;color:#f4f8ff;max-width:560px;margin:0;text-align:center">${msg}</p></div>`;
}

/** A file of the game did not arrive (the browsers word it differently): the connection, or an update since the page opened. */
const lost = (err: unknown) => /dynamically imported module|preload CSS|module script failed/i.test(String(err));
const TRIED = "whiteout.reload";
const tried = (set?: boolean) => {
  try {
    if (set === undefined) return sessionStorage.getItem(TRIED) !== null;
    if (set) sessionStorage.setItem(TRIED, "1");
    else sessionStorage.removeItem(TRIED);
    return true;
  } catch {
    return set === undefined; // no storage: count as tried, or it could reload for ever
  }
};

async function boot() {
  await document.fonts.load('40px "Lilita One"').catch(() => {});
  const q = new URLSearchParams(location.search);
  // The game and the landing page are loaded apart, so neither pays for the other.
  if (!GAME_KEYS.some((key) => q.has(key))) return (await import("./landing/page")).startLanding();
  const { Game, webglWorks } = await import("./Game");
  if ((await import("./render/look")).CINE) {
    await import("./ui/cine");
    document.documentElement.classList.add("cine");
    await document.fonts.load('600 40px "Barlow Condensed"').catch(() => {});
  }
  if (!webglWorks()) throw new Error("no WebGL2");
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  const stage = document.getElementById("stage") as HTMLElement;
  const ui = document.getElementById("ui") as HTMLElement;
  // ?stub: bare floor and no HUD, for logic tests that should not depend on the art.
  // ?nolevel / ?nohud switch off one of the two (used to measure what each costs).
  // ?map: the overworld on its own (free-fly camera and a debug overlay), no fight.
  if (q.has("map")) {
    // Building the mountains takes a couple of seconds: show a line first, so the page is not blank.
    const note = document.createElement("div");
    note.textContent = "Raising the mountains…";
    note.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;font:30px var(--game-font,'Lilita One'),system-ui;color:#f4f8ff;letter-spacing:.04em";
    ui.append(note);
    await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 20)));
    const { MapView } = await import("./map/MapView");
    (window as unknown as { map: MapView }).map = new MapView(canvas, stage, ui);
    note.remove();
    return;
  }
  const [{ createUI }, { createStubUI }, { createLevel }, { createLevelStub }] = await Promise.all([import("./ui"), import("./ui/stub"), import("./world/level"), import("./world/levelStub")]);
  const stub = q.has("stub");
  const game = new Game(canvas, stage, ui, stub || q.has("nolevel") ? createLevelStub : createLevel, stub || q.has("nohud") ? () => createStubUI() : createUI);
  // Sim state and test hooks: window.game.player / cub / enemies / boss / state / wave / camMode ...
  (window as unknown as { game: Game }).game = game;
}

boot()
  .then(() => tried(false))
  .catch((err) => {
    console.error(err);
    if (!lost(err)) return showError("WHITEOUT could not start its graphics. Turn on hardware acceleration in your browser settings, then reload.");
    // Once by itself, then the player decides.
    if (!tried() && tried(true)) return location.reload();
    showError(`The connection dropped while WHITEOUT was loading.<br><button type="button" style="font:inherit;margin-top:20px;min-height:48px;padding:10px 28px;border:0;border-radius:12px;background:#ffd166;color:#14182b;cursor:pointer;pointer-events:auto">Try again</button>`);
    document.querySelector("#stage button")?.addEventListener("click", () => location.reload());
  });

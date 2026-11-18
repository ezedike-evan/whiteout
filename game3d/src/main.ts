import "@fontsource/lilita-one";
import { Game, webglWorks } from "./Game";
import { createUI } from "./ui";
import { createStubUI } from "./ui/stub";
import { createLevel } from "./world/level";
import { createLevelStub } from "./world/levelStub";

function showError(msg: string) {
  const el = document.getElementById("stage");
  if (el) el.innerHTML = `<p style="font:20px system-ui;color:#f4f8ff;max-width:560px;margin:auto;text-align:center;padding:16px">${msg}</p>`;
}

async function boot() {
  await document.fonts.load('40px "Lilita One"').catch(() => {});
  if (!webglWorks()) throw new Error("no WebGL2");
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  const stage = document.getElementById("stage") as HTMLElement;
  const ui = document.getElementById("ui") as HTMLElement;
  // ?stub: bare floor and no HUD, for logic tests that should not depend on the art.
  // ?nolevel / ?nohud switch off one of the two (used to measure what each costs).
  const q = new URLSearchParams(location.search);
  const stub = q.has("stub");
  const game = new Game(canvas, stage, ui, stub || q.has("nolevel") ? createLevelStub : createLevel, stub || q.has("nohud") ? () => createStubUI() : createUI);
  // Sim state and test hooks: window.game.player / cub / enemies / boss / state / wave / camMode ...
  (window as unknown as { game: Game }).game = game;
}

boot().catch((err) => {
  console.error(err);
  showError("WHITEOUT could not start its graphics. Turn on hardware acceleration in your browser settings, then reload.");
});

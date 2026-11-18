import "@fontsource/lilita-one";
import Phaser from "phaser";
import { loadArt } from "./art/svgs";
import { COLOR, VIEW } from "./config";
import { ArenaScene } from "./scenes/ArenaScene";
import { BootScene } from "./scenes/BootScene";
import { HudScene } from "./scenes/HudScene";
import { TitleScene } from "./scenes/TitleScene";

/** Some browsers/drivers report WebGL but refuse to create a context. Test for real. */
function webglWorks(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    if (!gl) return false;
    (gl as WebGLRenderingContext).getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function makeGame(type: number) {
  return new Phaser.Game({
    type,
    parent: "game",
    width: VIEW.w,
    height: VIEW.h,
    backgroundColor: COLOR.night,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    render: { antialias: true, roundPixels: false },
    scene: [BootScene, TitleScene, ArenaScene, HudScene],
  });
}

function showError(msg: string) {
  const el = document.getElementById("game");
  if (el) el.innerHTML = `<p style="font:20px system-ui;color:#f4f8ff;max-width:560px;text-align:center;padding:16px">${msg}</p>`;
}

async function boot() {
  await Promise.all([document.fonts.load('40px "Lilita One"'), loadArt(1)]);

  let game: Phaser.Game;
  const gl = webglWorks();
  try {
    game = makeGame(gl ? Phaser.WEBGL : Phaser.CANVAS);
  } catch (err) {
    if (!gl) throw err;
    console.warn("WebGL failed, falling back to Canvas", err);
    document.getElementById("game")!.innerHTML = "";
    game = makeGame(Phaser.CANVAS);
  }
  if (game.config.renderType === Phaser.CANVAS) {
    console.warn("WHITEOUT is running without WebGL (Canvas mode). Turn on hardware acceleration in your browser for the full experience.");
  }
  // Handy for debugging in the browser console.
  (window as unknown as { game: Phaser.Game }).game = game;
}

boot().catch((err) => {
  console.error(err);
  showError("WHITEOUT could not start its graphics. Turn on hardware acceleration in your browser settings, then reload.");
});

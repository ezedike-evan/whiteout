import Phaser from "phaser";
import { ART } from "../art/svgs";
import { ARENA, COLOR } from "../config";
import { Input } from "../core/Input";

let shared: Input | null = null;
/** One input instance for the whole game. */
export function controls(game: Phaser.Game): Input {
  if (!shared) shared = new Input(game.canvas);
  return shared;
}

export class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  create() {
    for (const [key, img] of Object.entries(ART)) {
      if (!this.textures.exists(key)) this.textures.addImage(key, img);
    }
    this.makeParticles();
    this.makeFloor();
    controls(this.game);
    this.scene.start("title");
  }

  private makeParticles() {
    const g = this.make.graphics({}, false);
    g.fillStyle(0xffffff, 1).fillCircle(5, 5, 5);
    g.generateTexture("flake", 10, 10);
    g.clear();
    g.fillStyle(0xffffff, 1).fillTriangle(6, 0, 12, 6, 6, 12).fillTriangle(6, 0, 0, 6, 6, 12);
    g.generateTexture("bit", 12, 12);
    g.destroy();
  }

  /** Icy cave floor, generated once into a texture. */
  private makeFloor() {
    const { w, h, margin } = ARENA;
    const g = this.make.graphics({}, false);
    const rnd = new Phaser.Math.RandomDataGenerator(["whiteout"]);
    // Keep detail density the same however big the arena gets.
    const k = (w * h) / (1920 * 1200);

    g.fillStyle(COLOR.night, 1).fillRect(0, 0, w, h);
    g.fillStyle(COLOR.floor, 1).fillRoundedRect(margin - 30, margin + 10, w - margin * 2 + 60, h - margin * 2 + 20, 60);

    // Ice sheen patches.
    for (let i = 0; i < 26 * k; i++) {
      g.fillStyle(COLOR.floorHi, rnd.realInRange(0.25, 0.6));
      g.fillEllipse(rnd.between(margin, w - margin), rnd.between(margin, h - margin), rnd.between(120, 380), rnd.between(50, 140));
    }
    // Cracks.
    g.lineStyle(3, 0x2c3c6a, 0.9);
    for (let i = 0; i < 22 * k; i++) {
      let x = rnd.between(margin, w - margin);
      let y = rnd.between(margin, h - margin);
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += rnd.between(-60, 60);
        y += rnd.between(-30, 30);
        g.lineTo(x, y);
      }
      g.strokePath();
    }
    // Glints.
    g.lineStyle(3, 0x6d8cc4, 0.5);
    for (let i = 0; i < 40 * k; i++) {
      const x = rnd.between(margin, w - margin);
      const y = rnd.between(margin, h - margin);
      g.lineBetween(x - 8, y, x + 8, y);
    }
    // Snow drifts along the walls.
    g.fillStyle(0xdfe9f7, 1);
    for (let x = margin - 40; x < w - margin + 40; x += 46) {
      g.fillCircle(x + rnd.between(-10, 10), margin + 10 + rnd.between(-12, 6), rnd.between(30, 46));
      g.fillCircle(x + rnd.between(-10, 10), h - margin + 26 + rnd.between(-6, 12), rnd.between(26, 40));
    }
    for (let y = margin; y < h - margin + 20; y += 46) {
      g.fillCircle(margin - 40 + rnd.between(-8, 8), y, rnd.between(28, 42));
      g.fillCircle(w - margin + 40 + rnd.between(-8, 8), y, rnd.between(28, 42));
    }
    // Wall outline.
    g.lineStyle(6, COLOR.ink, 1).strokeRoundedRect(margin - 30, margin + 10, w - margin * 2 + 60, h - margin * 2 + 20, 60);

    g.generateTexture("floor", w, h);
    g.destroy();
  }
}

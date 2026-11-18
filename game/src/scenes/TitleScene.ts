import Phaser from "phaser";
import { COLOR, CSS, FONT, VIEW } from "../config";
import { sfx } from "../core/Sfx";
import { controls } from "./BootScene";

export class TitleScene extends Phaser.Scene {
  private prompt!: Phaser.GameObjects.Text;
  private lofi!: Phaser.GameObjects.Image;
  private cub!: Phaser.GameObjects.Image;
  private ready = false;

  constructor() {
    super("title");
  }

  create() {
    this.ready = false;
    this.cameras.main.setBackgroundColor(COLOR.night);
    this.add.image(VIEW.w / 2, VIEW.h / 2, "floor").setScale(0.9).setAlpha(0.55);

    this.add.particles(0, 0, "flake", {
      emitZone: { type: "random", source: new Phaser.Geom.Rectangle(0, -20, VIEW.w, 40) } as unknown as Phaser.Types.GameObjects.Particles.EmitZoneData,
      frequency: 30,
      speedY: { min: 40, max: 110 },
      speedX: { min: -40, max: 10 },
      scale: { min: 0.3, max: 1 },
      alpha: { start: 0.9, end: 0.2 },
      lifespan: 7000,
    });

    this.lofi = this.add.image(VIEW.w * 0.68, VIEW.h * 0.7, "lofi").setScale(2.1).setOrigin(0.5, 1);
    this.cub = this.add.image(VIEW.w * 0.86, VIEW.h * 0.74, "cub").setScale(1.6).setOrigin(0.5, 1);

    const title = this.add
      .text(80, VIEW.h * 0.24, "WHITEOUT", { fontFamily: FONT, fontSize: "120px", color: CSS.snow, stroke: CSS.ink, strokeThickness: 16 })
      .setOrigin(0, 0.5);
    this.add
      .text(86, VIEW.h * 0.24 + 84, "A Lofi the Yeti adventure", { fontFamily: FONT, fontSize: "30px", color: CSS.gold, stroke: CSS.ink, strokeThickness: 8 })
      .setOrigin(0, 0.5);
    this.add
      .text(86, VIEW.h * 0.24 + 150, "The mountain froze. You and your Yeti are\nthe only ones still standing.", {
        fontFamily: FONT,
        fontSize: "22px",
        color: CSS.ice,
        stroke: CSS.ink,
        strokeThickness: 6,
        lineSpacing: 6,
      })
      .setOrigin(0, 0);
    this.prompt = this.add
      .text(86, VIEW.h * 0.78, "Press any button", { fontFamily: FONT, fontSize: "34px", color: CSS.snow, stroke: CSS.ink, strokeThickness: 9 })
      .setOrigin(0, 0.5);
    this.add
      .text(86, VIEW.h * 0.78 + 44, "Best with a controller", { fontFamily: FONT, fontSize: "18px", color: CSS.ice, stroke: CSS.ink, strokeThickness: 5 })
      .setOrigin(0, 0.5);

    title.setScale(0.8).setAlpha(0);
    this.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 500, ease: "Back.easeOut" });
    this.time.delayedCall(350, () => (this.ready = true));
    controls(this.game).poll(); // drop any stale presses
  }

  update(time: number) {
    const a = controls(this.game).poll();
    this.prompt.setAlpha(0.55 + 0.45 * Math.sin(time / 260));
    this.lofi.setScale(2.1 + Math.sin(time / 500) * 0.02, 2.1 - Math.sin(time / 500) * 0.02);
    this.cub.y = VIEW.h * 0.74 - Math.abs(Math.sin(time / 260)) * 10;
    if (this.ready && a.any) {
      sfx.unlock();
      sfx.wave();
      this.ready = false;
      this.cameras.main.fadeOut(220, 13, 17, 36);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start("arena"));
    }
  }
}

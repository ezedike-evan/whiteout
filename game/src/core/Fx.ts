// "Juice": hit-stop, screen shake, particles, damage numbers, shockwaves, after-images.
// Everything that makes a hit feel heavy lives here.

import Phaser from "phaser";
import { COLOR, CSS, FONT } from "../config";

export class Fx {
  /** Seconds of frozen simulation remaining (hit-stop). */
  hitstop = 0;
  /** Simulation speed multiplier (slow-mo). */
  timeScale = 1;
  private slowT = 0;
  private slowDur = 0;
  private slowTo = 1;

  private snowBurst: Phaser.GameObjects.Particles.ParticleEmitter;
  private iceBits: Phaser.GameObjects.Particles.ParticleEmitter;
  private emberBits: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private scene: Phaser.Scene) {
    const base = { emitting: false, blendMode: Phaser.BlendModes.NORMAL } as const;
    this.snowBurst = scene.add.particles(0, 0, "flake", {
      ...base,
      speed: { min: 120, max: 420 },
      angle: { min: 0, max: 360 },
      scale: { start: 1.3, end: 0 },
      lifespan: { min: 300, max: 650 },
      gravityY: 380,
    });
    this.iceBits = scene.add.particles(0, 0, "bit", {
      ...base,
      speed: { min: 160, max: 520 },
      angle: { min: 0, max: 360 },
      rotate: { min: 0, max: 360 },
      scale: { start: 1.2, end: 0.2 },
      lifespan: { min: 280, max: 560 },
      gravityY: 700,
      tint: [COLOR.ice, COLOR.snow, COLOR.iceDeep],
    });
    this.emberBits = scene.add.particles(0, 0, "bit", {
      ...base,
      speed: { min: 140, max: 460 },
      angle: { min: 0, max: 360 },
      rotate: { min: 0, max: 360 },
      scale: { start: 1.1, end: 0 },
      lifespan: { min: 300, max: 700 },
      gravityY: 500,
      tint: [COLOR.curse, COLOR.ember, 0x3b3f66],
    });
    this.dust = scene.add.particles(0, 0, "flake", {
      ...base,
      speed: { min: 30, max: 110 },
      angle: { min: 0, max: 360 },
      scale: { start: 0.9, end: 0 },
      alpha: { start: 0.8, end: 0 },
      lifespan: { min: 250, max: 450 },
    });
    for (const e of [this.dust, this.snowBurst, this.iceBits, this.emberBits]) e.setDepth(5000);
  }

  update(realDt: number) {
    if (this.slowT > 0) {
      this.slowT -= realDt;
      const k = Math.max(0, this.slowT / this.slowDur);
      this.timeScale = this.slowTo + (1 - this.slowTo) * (1 - k * k);
      if (this.slowT <= 0) this.timeScale = 1;
    }
  }

  freeze(seconds: number) {
    this.hitstop = Math.max(this.hitstop, seconds);
  }

  slowmo(to: number, seconds: number) {
    this.slowTo = to;
    this.slowDur = this.slowT = seconds;
    this.timeScale = to;
  }

  shake(ms: number, intensity: number) {
    this.scene.cameras.main.shake(ms, intensity, true);
  }

  snow(x: number, y: number, n: number) {
    this.snowBurst.explode(n, x, y);
  }
  ice(x: number, y: number, n: number) {
    this.iceBits.explode(n, x, y);
  }
  ember(x: number, y: number, n: number) {
    this.emberBits.explode(n, x, y);
  }
  puff(x: number, y: number, n = 6) {
    this.dust.explode(n, x, y);
  }

  /** Expanding ring on the ground. */
  ring(x: number, y: number, radius: number, color: number = COLOR.snow, ms = 320, width = 10) {
    const g = this.scene.add.graphics().setDepth(y - 1);
    const o = { t: 0 };
    this.scene.tweens.add({
      targets: o,
      t: 1,
      duration: ms,
      ease: "Cubic.easeOut",
      onUpdate: () => {
        g.clear();
        g.lineStyle(width * (1 - o.t) + 1, color, 1 - o.t);
        g.strokeEllipse(x, y, radius * 2 * o.t, radius * 1.2 * o.t);
      },
      onComplete: () => g.destroy(),
    });
  }

  /** Crescent slash sprite. */
  slash(x: number, y: number, angle: number, scale: number, flip: boolean) {
    const s = this.scene.add
      .image(x, y, "slash")
      .setRotation(angle)
      .setScale(0.55 * scale, (flip ? -0.55 : 0.55) * scale)
      .setDepth(y + 40)
      .setAlpha(1);
    this.scene.tweens.add({
      targets: s,
      alpha: 0,
      scaleX: s.scaleX * 1.25,
      scaleY: s.scaleY * 1.25,
      duration: 150,
      ease: "Quad.easeOut",
      onComplete: () => s.destroy(),
    });
  }

  /** Fading copy of a sprite (dodge trail, toss trail). */
  ghost(src: Phaser.GameObjects.Image, tint: number = COLOR.iceDeep) {
    const g = this.scene.add
      .image(src.x, src.y, src.texture.key)
      .setOrigin(src.originX, src.originY)
      .setScale(src.scaleX, src.scaleY)
      .setRotation(src.rotation)
      .setFlipX(src.flipX)
      .setDepth(src.depth - 1)
      .setAlpha(0.55)
      .setTint(tint)
      .setTintMode(Phaser.TintModes.FILL);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 220, onComplete: () => g.destroy() });
  }

  number(x: number, y: number, value: number, big = false, color: string = CSS.snow) {
    const t = this.scene.add
      .text(x + Phaser.Math.Between(-14, 14), y, String(Math.round(value)), {
        fontFamily: FONT,
        fontSize: big ? "40px" : "28px",
        color,
        stroke: CSS.ink,
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setDepth(9000)
      .setScale(0.4);
    this.scene.tweens.add({ targets: t, scale: big ? 1.15 : 1, duration: 110, ease: "Back.easeOut" });
    this.scene.tweens.add({
      targets: t,
      y: y - (big ? 70 : 50),
      alpha: 0,
      delay: 260,
      duration: 420,
      ease: "Quad.easeIn",
      onComplete: () => t.destroy(),
    });
  }

  /** Short floating line of text (Yeti barks, status). */
  say(x: number, y: number, text: string, color: string = CSS.gold, ms = 1100) {
    const t = this.scene.add
      .text(x, y, text, { fontFamily: FONT, fontSize: "22px", color, stroke: CSS.ink, strokeThickness: 6, align: "center", wordWrap: { width: 380 } })
      .setOrigin(0.5, 1)
      .setDepth(9500)
      .setScale(0.6);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 140, ease: "Back.easeOut" });
    this.scene.tweens.add({ targets: t, y: y - 24, alpha: 0, delay: ms, duration: 300, onComplete: () => t.destroy() });
    return t;
  }
}

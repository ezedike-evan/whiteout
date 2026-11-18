import Phaser from "phaser";
import { COLOR, CSS, FONT, TUNE, VIEW } from "../config";
import { BOSS_NAME } from "../entities/Boss";
import { ORDER_LABEL } from "../entities/Cub";
import type { ArenaScene } from "./ArenaScene";

const HINTS = {
  pad: "LEFT STICK move   A dodge   X attack   Y heavy   RB yeti toss   LB order yeti   L3 camera   START pause",
  kbm: "WASD move   MOUSE aim   SPACE dodge   CLICK/J attack   RIGHT CLICK/K heavy   E toss   Q order   C camera   ESC pause",
};

const text = (s: Phaser.Scene, x: number, y: number, str: string, size: number, color: string = CSS.snow, stroke = 6) =>
  s.add.text(x, y, str, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: CSS.ink, strokeThickness: stroke });

const imps = (a: ArenaScene) => {
  const n = a.enemies.filter((e) => e !== a.boss && e.targetable).length;
  return n ? `+${n} imp${n > 1 ? "s" : ""}` : "";
};

export class HudScene extends Phaser.Scene {
  private arena!: ArenaScene;
  private g!: Phaser.GameObjects.Graphics;
  private hpTrail = 1;
  private cubTrail = 1;
  private hpText!: Phaser.GameObjects.Text;
  private orderText!: Phaser.GameObjects.Text;
  private tossKey!: Phaser.GameObjects.Text;
  private waveText!: Phaser.GameObjects.Text;
  private leftText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private comboLabel!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private bannerTitle!: Phaser.GameObjects.Text;
  private bannerSub!: Phaser.GameObjects.Text;
  private hurtFlash!: Phaser.GameObjects.Rectangle;
  private pauseLayer!: Phaser.GameObjects.Container;
  private bossName!: Phaser.GameObjects.Text;
  private breakLabel!: Phaser.GameObjects.Text;
  private bossTrail = 1;
  private bossIn = 0;
  private lastHurt = 0;
  private lastCombo = 0;
  private hintT = 14;
  private toast!: Phaser.GameObjects.Text;

  constructor() {
    super("hud");
  }

  create() {
    this.arena = this.scene.get("arena") as ArenaScene;
    this.lastHurt = this.arena.hurtTick;
    this.lastCombo = this.arena.comboTick;
    this.hintT = 14;

    this.hurtFlash = this.add.rectangle(0, 0, VIEW.w, VIEW.h, COLOR.danger, 0).setOrigin(0);
    this.g = this.add.graphics();

    // Lofi panel.
    this.add.circle(58, 58, 40, COLOR.snow).setStrokeStyle(5, COLOR.ink);
    this.add.image(58, 62, "lofi_head").setScale(0.78);
    text(this, 108, 20, "LOFI", 26);
    this.hpText = text(this, 380, 52, "", 18, CSS.snow, 5).setOrigin(1, 0);

    // Cub panel.
    this.add.circle(52, 140, 28, COLOR.snow).setStrokeStyle(4, COLOR.ink);
    this.add.image(52, 142, "cub_head").setScale(0.62);
    text(this, 92, 116, "CUB", 20);
    this.orderText = text(this, 146, 117, "", 18, CSS.gold, 5);
    this.tossKey = text(this, 318, 141, "", 15, CSS.ink, 0).setOrigin(0.5);

    this.waveText = text(this, VIEW.w - 28, 20, "", 30).setOrigin(1, 0);
    this.leftText = text(this, VIEW.w - 28, 58, "", 18, CSS.ice, 5).setOrigin(1, 0);
    this.comboText = text(this, VIEW.w - 40, 250, "", 64, CSS.gold, 9).setOrigin(1, 0.5).setAlpha(0);
    this.comboLabel = text(this, VIEW.w - 40, 296, "HITS", 22, CSS.snow, 6).setOrigin(1, 0.5).setAlpha(0);

    this.hint = text(this, VIEW.w / 2, VIEW.h - 26, "", 17, CSS.snow, 5).setOrigin(0.5, 1).setAlpha(0.9);

    this.bannerTitle = text(this, VIEW.w / 2, VIEW.h * 0.36, "", 84, CSS.snow, 12).setOrigin(0.5).setAlpha(0);
    this.bannerSub = text(this, VIEW.w / 2, VIEW.h * 0.36 + 70, "", 26, CSS.gold, 7).setOrigin(0.5).setAlpha(0);

    this.bossName = text(this, VIEW.w / 2, VIEW.h - 112, BOSS_NAME, 30, CSS.snow, 8).setOrigin(0.5, 1).setAlpha(0);
    this.breakLabel = text(this, VIEW.w / 2 - 300, VIEW.h - 48, "BREAK", 16, CSS.gold, 5).setOrigin(0, 0.5).setAlpha(0);
    this.bossIn = 0;
    this.bossTrail = 1;

    const dim = this.add.rectangle(0, 0, VIEW.w, VIEW.h, COLOR.night, 0.72).setOrigin(0);
    const pt = text(this, VIEW.w / 2, VIEW.h / 2 - 40, "PAUSED", 72, CSS.snow, 10).setOrigin(0.5);
    const ps = text(this, VIEW.w / 2, VIEW.h / 2 + 30, "Press START / ESC to resume", 24, CSS.gold, 6).setOrigin(0.5);
    this.pauseLayer = this.add.container(0, 0, [dim, pt, ps]).setVisible(false).setDepth(10);

    // Short top-center notices (camera mode).
    this.toast = text(this, VIEW.w / 2, 24, "", 22, CSS.gold, 6).setOrigin(0.5, 0).setAlpha(0);

    const ev = this.arena.events;
    const handlers: Record<string, (...args: never[]) => void> = {
      banner: (title: string, sub: string, persistent: boolean) => this.banner(title, sub, persistent),
      toast: (t: string) => {
        this.tweens.killTweensOf(this.toast);
        this.toast.setText(t).setAlpha(1);
        this.tweens.add({ targets: this.toast, alpha: 0, delay: 1500, duration: 400 });
      },
    };
    for (const [k, fn] of Object.entries(handlers)) ev.on(k, fn);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const [k, fn] of Object.entries(handlers)) ev.off(k, fn);
    });
  }

  private banner(title: string, sub: string, persistent: boolean) {
    this.tweens.killTweensOf([this.bannerTitle, this.bannerSub]);
    this.bannerTitle.setText(title).setAlpha(1).setScale(1.6);
    this.bannerSub.setText(sub).setAlpha(sub ? 1 : 0);
    this.bannerTitle.setColor(title === "LOFI IS DOWN" ? CSS.danger : CSS.snow);
    this.tweens.add({ targets: this.bannerTitle, scale: 1, duration: 260, ease: "Back.easeOut" });
    if (!persistent) this.tweens.add({ targets: [this.bannerTitle, this.bannerSub], alpha: 0, delay: 1100, duration: 400 });
  }

  update(_t: number, dms: number) {
    const a = this.arena;
    if (!a.player) return;
    const dt = dms / 1000;
    const p = a.player;
    const c = a.cub;
    const pad = a.controls.device === "pad";

    // Hurt flash + low HP pulse.
    if (a.hurtTick !== this.lastHurt) {
      this.lastHurt = a.hurtTick;
      this.hurtFlash.setFillStyle(COLOR.danger, 0.28);
    }
    const low = p.hp / p.maxHp < 0.3 && !p.dead ? 0.08 + 0.06 * Math.sin(this.time.now / 160) : 0;
    const cur = this.hurtFlash.fillAlpha;
    this.hurtFlash.setFillStyle(COLOR.danger, Math.max(low, cur - dt * 0.9));

    // Bars.
    const hp = p.hp / p.maxHp;
    this.hpTrail = Math.max(hp, this.hpTrail - dt * 0.5);
    const ch = c.hp / c.maxHp;
    this.cubTrail = Math.max(ch, this.cubTrail - dt * 0.5);
    const g = this.g.clear();
    this.bar(g, 108, 52, 272, 22, hp, this.hpTrail, hp < 0.3 ? COLOR.danger : COLOR.snow);
    this.bar(g, 92, 144, 200, 12, c.down ? 0 : ch, this.cubTrail, COLOR.ice);
    this.hpText.setText(`${Math.ceil(p.hp)}`).setPosition(376, 54);

    // Toss cooldown ring.
    const ready = c.tossCd <= 0 && !c.down;
    const k = c.down ? 0 : 1 - c.tossCd / TUNE.toss.cd;
    g.fillStyle(ready ? COLOR.gold : 0x3a4568, 1).fillCircle(318, 142, 17);
    g.lineStyle(5, COLOR.ink, 1).strokeCircle(318, 142, 19);
    if (!ready && k > 0) {
      g.lineStyle(5, COLOR.gold, 1).beginPath().arc(318, 142, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k).strokePath();
    }
    this.tossKey.setText(pad ? "RB" : "E").setColor(ready ? CSS.ink : CSS.snow).setScale(ready ? 1 + 0.08 * Math.sin(this.time.now / 120) : 1);
    this.orderText.setText(c.down ? "DOWN" : ORDER_LABEL[c.order]).setColor(c.down ? CSS.danger : CSS.gold);

    // Wave / enemies.
    this.waveText.setText(a.bossStage ? "BOSS" : `WAVE ${a.wave + 1}/${a.totalWaves}`);
    this.drawBoss(g, dt);
    const left = a.enemies.filter((e) => e.targetable).length;
    if (a.state === "won") this.leftText.setText(`${a.bossStage ? "Boss beaten" : `${a.kills} cleared`} in ${a.elapsed.toFixed(1)}s, best ${a.bestCombo} hits`);
    else this.leftText.setText(a.bossStage ? imps(a) : `${left} left`);

    // Combo counter.
    if (a.comboTick !== this.lastCombo) {
      this.lastCombo = a.comboTick;
      if (a.combo >= 3) {
        this.comboText.setText(`${a.combo}`).setAlpha(1).setScale(1.35);
        this.comboLabel.setAlpha(1);
        this.tweens.killTweensOf(this.comboText);
        this.tweens.add({ targets: this.comboText, scale: 1, duration: 140, ease: "Back.easeOut" });
      }
    }
    if (a.combo === 0 && this.comboText.alpha > 0) {
      this.comboText.setAlpha(Math.max(0, this.comboText.alpha - dt * 3));
      this.comboLabel.setAlpha(this.comboText.alpha);
    }

    // Control hints: shown at start and while paused, follow the active device.
    this.hintT -= dt;
    this.hint.setText(HINTS[pad ? "pad" : "kbm"]);
    this.hint.setAlpha(a.state === "paused" ? 1 : Phaser.Math.Clamp(this.hintT, 0, 0.9) * (1 - this.bossIn));
    this.pauseLayer.setVisible(a.state === "paused");
  }

  private drawBoss(g: Phaser.GameObjects.Graphics, dt: number) {
    const b = this.arena.boss;
    const show = b && b.revealed && !b.dead;
    this.bossIn = Phaser.Math.Clamp(this.bossIn + (show ? dt * 3 : -dt * 2), 0, 1);
    this.bossName.setAlpha(this.bossIn);
    this.breakLabel.setAlpha(this.bossIn);
    if (!b || this.bossIn <= 0) return;
    const w = 600;
    const x = VIEW.w / 2 - w / 2;
    const y = VIEW.h - 92 + (1 - this.bossIn) * 40;
    const hp = Math.max(0, b.hp / b.maxHp);
    this.bossTrail = Math.max(hp, this.bossTrail - dt * 0.35);
    g.setAlpha(1);
    this.bar(g, x, y, w, 22, hp, this.bossTrail, b.broken ? COLOR.gold : COLOR.danger);
    // Phase notches.
    g.lineStyle(4, COLOR.ink, 1);
    for (const f of [TUNE.boss.phase2, TUNE.boss.phase3]) g.lineBetween(x + w * f, y - 2, x + w * f, y + 24);
    // Break meter: fills with big hits; full = stunned.
    const bk = b.breakMeter / TUNE.boss.breakMax;
    const pulse = b.broken ? 0.75 + 0.25 * Math.sin(this.time.now / 70) : 1;
    this.bar(g, x + 64, y + 38, w - 64, 10, bk, bk, b.broken ? COLOR.snow : COLOR.gold);
    if (pulse < 1) g.fillStyle(COLOR.gold, 1 - pulse).fillRoundedRect(x + 64, y + 38, w - 64, 10, 5);
    this.bossName.setY(y - 8).setText(b.broken ? `${BOSS_NAME}  STUNNED` : BOSS_NAME).setColor(b.broken ? CSS.gold : CSS.snow);
    this.breakLabel.setY(y + 43);
  }

  private bar(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, v: number, trail: number, color: number) {
    g.fillStyle(COLOR.ink, 1).fillRoundedRect(x - 4, y - 4, w + 8, h + 8, (h + 8) / 2);
    g.fillStyle(0x2a3356, 1).fillRoundedRect(x, y, w, h, h / 2);
    if (trail > v) g.fillStyle(COLOR.ember, 1).fillRoundedRect(x, y, Math.max(h, w * trail), h, h / 2);
    if (v > 0) g.fillStyle(color, 1).fillRoundedRect(x, y, Math.max(h, w * v), h, h / 2);
  }
}

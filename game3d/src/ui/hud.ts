// The in-game HUD: a port of the 2D game's HudScene.ts with the same coordinates, sizes, colors and
// timings, plus what the 3D game adds (crosshair, lock-on reticle, threat arrows, "click to look").
//
// Coordinates are the 2D numbers (logical 1280x720). They live in ui.css next to each element;
// this file only holds behaviour. See the "Text" note in ui.css for how a 2D text maps to the page.

import { TUNE } from "../config";
import type { Order } from "../sim/views";
import type { HudState, ThreatArrow } from "./contract";
import { Anchor, Cls, Fade, Num, Scale, Show, Txt, backOut, clamp, el, label } from "./dom";
import { CHEVRON, CUB_HEAD, LOFI_HEAD, LOFI_HEAD_P2, RETICLE, RETICLE_P2 } from "./icons";

const ORDER_LABEL: Record<Order, string> = { attack: "ATTACK", guard: "GUARD", follow: "FOLLOW" };
const BOSS_NAME = "RIMEJAW";
const BOSS_STUNNED = `${BOSS_NAME}  STUNNED`;

const CLICK_HINT = "Click the game to look with the mouse";

/** Seconds the controls hint stays before it fades (2D: hintT). */
const HINT_TIME = 14;
/** Combo counter pop: scale 1.35 -> 1 in 140 ms, Back.easeOut. */
const COMBO_POP = 0.14;
/** The boss panel rises this many px while it slides in. */
const BOSS_SLIDE = 40;
/** Edge arrows drawn at once. More threats than this are not shown. */
const ARROWS = 8;
/** Lock-on reticle: radians per second, and the snap-in time when a lock starts. */
const LOCK_SPIN = 1.5;
const LOCK_SNAP = 0.16;
const TAU = Math.PI * 2;

/**
 * HudScene.bar(): ink backing, dark track, ember damage trail, value fill. The fills are full-width
 * pills that slide inside the clipped track, so a change is one transform, with no layout or repaint.
 */
class Bar {
  readonly root: HTMLElement;
  readonly track: HTMLElement;
  private readonly fill: CSSStyleDeclaration;
  private readonly trail: CSSStyleDeclaration;
  private readonly w: number;
  private readonly h: number;
  /** Last offsets written, in whole px (0 or less). 1 = hidden. */
  private fq = 1;
  private tq = 1;

  constructor(parent: HTMLElement, cls: string, w: number, h: number) {
    this.w = w;
    this.h = h;
    this.root = el(parent, "div", `wo-bar ${cls}`);
    this.track = el(this.root, "div", "wo-bar-track");
    this.track.style.width = `${w}px`;
    this.track.style.height = `${h}px`;
    this.trail = el(this.track, "div", "wo-bar-trail").style;
    this.fill = el(this.track, "div", "wo-bar-fill").style;
  }

  set(v: number, trail: number): void {
    const w = this.w;
    const h = this.h;
    // 2D: fillRoundedRect(x, y, max(h, w * v), h, h / 2), drawn only when v > 0.
    const f = v > 0 ? Math.round(Math.max(h, w * Math.min(1, v)) - w) : 1;
    if (f !== this.fq) {
      this.fq = f;
      this.fill.transform = f > 0 ? "" : `translateX(${f}px)`;
    }
    const t = trail > v ? Math.round(Math.max(h, w * Math.min(1, trail)) - w) : 1;
    if (t !== this.tq) {
      this.tq = t;
      this.trail.transform = t > 0 ? "" : `translateX(${t}px)`;
    }
  }
}

/**
 * Yeti ability badge (toss, heal): filled in its color and pulsing when ready, an arc in that color
 * filling clockwise while it cools down. The arc is two half rings swung by transforms only.
 */
class Badge {
  private readonly ready: Cls;
  private readonly key: Txt;
  private readonly arcR: CSSStyleDeclaration;
  private readonly arcL: CSSStyleDeclaration;
  private arcA = 0;
  private arcB = 0;

  constructor(parent: HTMLElement, cls: string) {
    const root = el(parent, "div", `wo-toss ${cls}`);
    el(root, "div", "wo-toss-fill");
    this.arcR = el(el(root, "div", "wo-toss-half wo-toss-r"), "i").style;
    this.arcL = el(el(root, "div", "wo-toss-half wo-toss-l"), "i").style;
    this.key = new Txt(el(root, "span", "wo-toss-key"));
    this.ready = new Cls(root, "is-ready");
  }

  /** `cd` seconds left of `full`; `off` = the Yeti is down. */
  set(cd: number, full: number, off: boolean, key: string): void {
    const ready = cd <= 0 && !off;
    const k = off ? 0 : 1 - cd / full;
    this.ready.set(ready);
    this.key.set(key);
    const deg = !ready && k > 0 ? Math.round(Math.min(1, k) * 720) / 2 : 0;
    const a = deg < 180 ? deg : 180;
    const b = deg > 180 ? deg - 180 : 0;
    if (a !== this.arcA) {
      this.arcA = a;
      this.arcR.transform = `rotate(${a}deg)`;
    }
    if (b !== this.arcB) {
      this.arcB = b;
      this.arcL.transform = `rotate(${b}deg)`;
    }
  }
}

/** One edge-of-screen threat chevron. */
class Arrow {
  private readonly pos: Anchor;
  private readonly fade: Fade;
  private phase = 0;

  constructor(parent: HTMLElement) {
    const root = el(parent, "div", "wo-anchor wo-threat");
    root.innerHTML = CHEVRON;
    this.pos = new Anchor(root, 0.5);
    this.fade = new Fade(root);
    this.fade.set(0);
  }

  hide(): void {
    this.fade.set(0);
  }

  show(dt: number, t: ThreatArrow): void {
    const u = clamp(t.urgency, 0, 1);
    // About one beat a second when the wind-up starts, five a second just before the hit.
    this.phase += dt * (7 + 24 * u * u);
    if (this.phase > TAU) this.phase -= TAU;
    const beat = 0.5 + 0.5 * Math.sin(this.phase);
    const size = (t.big ? 2.3 : 1.7) * (1 + (0.1 + 0.14 * u) * beat);
    const push = (beat - 0.5) * (4 + 4 * u);
    this.pos.set(t.x + Math.cos(t.angle) * push, t.y + Math.sin(t.angle) * push, size, t.angle);
    this.fade.set(1);
  }
}

/**
 * One Lofi's health panel: bar, portrait, name, HP number, and in 2-player mode the revive meter
 * (gold, in the bar) with DOWN in place of the number while they are down.
 */
class LofiPanel {
  trail = 1;
  private readonly bar: Bar;
  private readonly low: Cls;
  private readonly revive: Cls;
  private readonly num: Num;
  private readonly numShow: Show;
  private readonly down: Show;
  private readonly name: Txt;
  private readonly nameP1: Cls;

  constructor(parent: HTMLElement, head: string, downTop: number) {
    this.bar = new Bar(parent, "wo-hp", 272, 22);
    this.low = new Cls(this.bar.root, "is-low");
    this.revive = new Cls(this.bar.root, "is-revive");
    el(parent, "div", "wo-ring wo-ring-lofi");
    el(parent, "div", "wo-art wo-head-lofi").innerHTML = head;
    const name = label(parent, "wo-name-lofi");
    this.name = new Txt(name.text, "LOFI");
    this.nameP1 = new Cls(name.box, "is-p1");
    const n = label(parent, "wo-hpnum t-r");
    this.num = new Num(n.text);
    this.numShow = new Show(n.box, true);
    const down = label(parent, "wo-down t-r", "DOWN");
    down.box.style.top = `${downTop}px`;
    this.down = new Show(down.box, false);
  }

  /** `tag`: "LOFI" with one player, "P1" / "P2" with two. */
  update(dt: number, hp: number, maxHp: number, dead: boolean, reviveK: number, two: boolean, tag: string): number {
    const v = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 0;
    const reviving = two && dead;
    this.trail = Math.max(v, this.trail - dt * 0.5);
    if (reviving) this.bar.set(clamp(reviveK, 0, 1), 0);
    else this.bar.set(v, this.trail);
    this.revive.set(reviving);
    this.low.set(!reviving && v < 0.3);
    this.num.set(Math.max(0, Math.ceil(hp)));
    this.numShow.set(!reviving);
    this.down.set(reviving);
    this.name.set(tag);
    this.nameP1.set(two && tag === "P1");
    return v;
  }
}

export class Hud {
  // ---- state ported from HudScene ----
  private cubTrail = 1;
  private bossTrail = 1;
  private bossIn = 0;
  private lastHurt = 0;
  private lastCombo = 0;
  private hintT = HINT_TIME;
  private flashA = 0;
  private comboA = 0;
  private comboT = COMBO_POP;
  /** Seconds this HUD has been on screen: drives the pulses (the 2D game used the scene clock). */
  private clock = 0;
  /** True until the first update after a reset: take over the game's tick counters without flashing. */
  private fresh = true;
  private locked = false;
  private lockT = 0;
  private lockSpin = 0;

  // ---- last values written ----
  private waveKey = -2;
  private leftMode = -1;
  private leftA = -1;
  private leftB = -1;
  private leftC = -1;
  private bossY = -1;

  // ---- elements ----
  private readonly shown: Show;
  private readonly flash: Fade;
  private readonly p1: LofiPanel;
  private readonly p2: LofiPanel;
  private readonly p2Shown: Show;
  private readonly cubBar: Bar;
  private readonly order: Txt;
  private readonly orderDown: Cls;
  private readonly toss: Badge;
  private readonly volleyShown: Show;
  private readonly volleyReady: Cls;
  private readonly volleyText: Txt;
  private readonly volleyFill: CSSStyleDeclaration;
  private volleyAt = -1;
  private readonly heal: Badge;
  private readonly wave: Txt;
  private readonly left: Txt;
  private readonly comboNum: Num;
  private readonly comboScale: Scale;
  private readonly comboFade: Fade;
  private readonly comboLabel: Fade;
  private readonly hint: Txt;
  private readonly hintFade: Fade;
  private readonly hintLow: Cls;
  private readonly hintTwo: Cls;
  private readonly hint2: Txt;
  private readonly hint2Fade: Fade;
  private readonly bossStyle: CSSStyleDeclaration;
  private readonly bossFade: Fade;
  private readonly bossBar: Bar;
  private readonly breakBar: Bar;
  private readonly bossBroken: Cls;
  private readonly bossName: Txt;
  private readonly glow: Fade;
  private readonly click: Show;
  private readonly cross: Show;
  private readonly arrows: Arrow[] = [];
  private readonly lock: Anchor;
  private readonly lockShown: Show;
  private readonly lockFade: Fade;
  private readonly lock2: Anchor;
  private readonly lock2Shown: Show;
  private lock2Spin = 0;

  constructor(parent: HTMLElement) {
    // Red flash: under everything else of the HUD, like the 2D rectangle.
    this.flash = new Fade(el(parent, "div", "wo-flash"));
    this.flash.set(0);

    const hud = el(parent, "div", "wo-hud");
    this.shown = new Show(hud, false);

    // Controls hint.
    const hint = label(hud, "wo-hint t-c t-b");
    this.hint = new Txt(hint.text);
    this.hintFade = new Fade(hint.box);
    this.hintFade.set(0);
    this.hintLow = new Cls(hint.box, "is-low");
    this.hintTwo = new Cls(hint.box, "is-two");
    const hint2 = label(hud, "wo-hint2 t-c t-b");
    this.hint2 = new Txt(hint2.text);
    this.hint2Fade = new Fade(hint2.box);
    this.hint2Fade.set(0);

    // The two corners are each one small layer of their own (.wo-group), so the browser never has to
    // blend a screen-sized, mostly empty HUD picture over the game.
    const panels = el(hud, "div", "wo-group");

    // Bars and the toss badge first, as the 2D game drew them, then portraits and texts on top.
    // (Also the cheapest order: the still parts end up in one layer under the moving fills.)
    this.cubBar = new Bar(panels, "wo-cubhp", 200, 12);
    this.toss = new Badge(panels, "wo-badge-toss");
    this.heal = new Badge(panels, "wo-badge-heal");

    // Lofi panel, and P2's under the Cub panel (2 players only).
    this.p1 = new LofiPanel(panels, LOFI_HEAD, 54);
    const p2 = el(panels, "div", "wo-p2");
    this.p2 = new LofiPanel(p2, LOFI_HEAD_P2, 224);
    this.p2Shown = new Show(p2, false);

    // Cub panel.
    el(panels, "div", "wo-ring wo-ring-cub");
    el(panels, "div", "wo-art wo-head-cub").innerHTML = CUB_HEAD;
    label(panels, "wo-name-cub", "CUB");
    const order = label(panels, "wo-order");
    this.order = new Txt(order.text);
    this.orderDown = new Cls(order.box, "is-down");

    // The volley meter, under the Yeti's panel.
    const volley = el(panels, "div", "wo-volley");
    this.volleyFill = el(volley, "i", "wo-volley-fill").style;
    this.volleyText = new Txt(el(volley, "span", "wo-volley-text"));
    this.volleyShown = new Show(volley, false);
    this.volleyReady = new Cls(volley, "is-ready");

    // Wave, enemies left, combo.
    const corner = el(hud, "div", "wo-group");
    this.wave = new Txt(label(corner, "wo-wave t-r").text);
    this.left = new Txt(label(corner, "wo-left t-r").text);
    // The number changes on every hit: HTML text with the hot outline, drawn at 2x (see ui.css).
    const comboN = el(hud, "div", "wo-pop wo-combo-n");
    this.comboNum = new Num(el(comboN, "span", "wo-o"));
    this.comboScale = new Scale(comboN, 0.5);
    this.comboFade = new Fade(comboN);
    this.comboFade.set(0);
    this.comboLabel = new Fade(label(hud, "wo-combo-l t-r t-m", "HITS").box);
    this.comboLabel.set(0);

    // Boss panel.
    const boss = el(hud, "div", "wo-boss");
    this.bossStyle = boss.style;
    this.bossFade = new Fade(boss);
    this.bossFade.set(0);
    this.bossBroken = new Cls(boss, "is-broken");
    this.bossBar = new Bar(boss, "wo-bosshp", 600, 22);
    for (const f of [TUNE.boss.phase2, TUNE.boss.phase3]) el(boss, "div", "wo-notch").style.left = `${340 + 600 * f}px`;
    this.breakBar = new Bar(boss, "wo-break", 536, 10);
    this.glow = new Fade(el(this.breakBar.track, "div", "wo-break-glow"));
    this.glow.set(0);
    this.bossName = new Txt(label(boss, "wo-boss-name t-c t-b").text, BOSS_NAME);
    label(boss, "wo-break-l t-m", "BREAK");

    // 3D extras.
    this.click = new Show(label(hud, "wo-click t-c", CLICK_HINT).box, false);
    const threats = el(hud, "div", "wo-layer");
    for (let i = 0; i < ARROWS; i++) this.arrows.push(new Arrow(threats));
    this.cross = new Show(el(hud, "div", "wo-cross"), false);
    const lock = el(hud, "div", "wo-anchor wo-lock");
    lock.innerHTML = RETICLE;
    this.lock = new Anchor(lock, 0.5);
    this.lockShown = new Show(lock, false);
    this.lockFade = new Fade(lock);
    const lock2 = el(hud, "div", "wo-anchor wo-lock2");
    lock2.innerHTML = RETICLE_P2;
    this.lock2 = new Anchor(lock2, 0.5);
    this.lock2Shown = new Show(lock2, false);
  }

  /** New run: bar trails, the hint timer, the combo counter and the boss panel start over. */
  reset(): void {
    this.p1.trail = this.p2.trail = this.cubTrail = this.bossTrail = 1;
    this.bossIn = 0;
    this.hintT = HINT_TIME;
    this.flashA = 0;
    this.comboA = 0;
    this.comboT = COMBO_POP;
    this.fresh = true;
    this.locked = false;
    this.flash.set(0);
    this.comboFade.set(0);
    this.comboLabel.set(0);
    this.bossFade.set(0);
    this.lockShown.set(false);
    this.lock2Shown.set(false);
  }

  update(dt: number, s: HudState): void {
    const show = s.screen === "play";
    this.shown.set(show);
    if (!show) {
      this.flashA = 0;
      this.flash.set(0);
      return;
    }
    if (this.fresh) {
      this.fresh = false;
      this.lastHurt = s.hurtTick;
      this.lastCombo = s.comboTick;
    }
    this.clock += dt;
    const now = this.clock * 1000; // ms, like Phaser's time.now
    const p = s.player;
    const c = s.cub;
    const pad = s.device === "pad";
    const paused = s.state === "paused";

    // Hurt flash + low HP pulse.
    if (s.hurtTick !== this.lastHurt) {
      this.lastHurt = s.hurtTick;
      this.flashA = 0.28;
    }
    const two = s.players === 2;
    const hp = this.p1.update(dt, p.hp, p.maxHp, p.dead, p.reviveK ?? 0, two, two ? "P1" : "LOFI");
    // (Hidden while paused: the pause menu's heading sits where P2's panel is.)
    this.p2Shown.set(two && !paused);
    let lowest = p.dead ? 1 : hp;
    if (two) {
      const q = s.player2;
      const v = this.p2.update(dt, q.hp, q.maxHp, q.dead, q.reviveK, true, "P2");
      if (!q.dead) lowest = Math.min(lowest, v);
    }
    const low = lowest < 0.3 ? 0.08 + 0.06 * Math.sin(now / 160) : 0;
    this.flashA = Math.max(low, this.flashA - dt * 0.9);
    this.flash.set(this.flashA);

    // Bars.
    const ch = c.maxHp > 0 ? clamp(c.hp / c.maxHp, 0, 1) : 0;
    this.cubTrail = Math.max(ch, this.cubTrail - dt * 0.5);
    this.cubBar.set(c.down ? 0 : ch, this.cubTrail);

    // Yeti badges: toss (gold) and heal (mint).
    this.toss.set(c.tossCd, TUNE.toss.cd, c.down, s.keys.toss);
    // (The Cub heals on its own: the badge only shows when it is ready again.)
    this.heal.set(c.healCd, TUNE.heal.cd, c.down, "+");
    this.order.set(c.down ? "DOWN" : ORDER_LABEL[c.order]);
    this.orderDown.set(c.down);

    const v = s.volley;
    this.volleyShown.set(v.on);
    const full = v.charge >= 1;
    this.volleyReady.set(full);
    this.volleyText.set(full ? `VOLLEY READY - PRESS ${v.key}` : "HIT TO CHARGE VOLLEY");
    const step = Math.round(v.charge * 50) / 50;
    if (step !== this.volleyAt) {
      this.volleyAt = step;
      this.volleyFill.transform = `scaleX(${step})`;
    }

    // Wave / enemies.
    const waveKey = s.bossStage ? -1 : s.wave * 1000 + s.totalWaves;
    if (waveKey !== this.waveKey) {
      this.waveKey = waveKey;
      this.wave.set(s.bossStage ? "BOSS" : `WAVE ${s.wave + 1}/${s.totalWaves}`);
    }
    this.updateBoss(dt, s, now);
    const won = s.state === "won";
    const mode = won ? (s.bossStage ? 0 : 1) : s.bossStage ? 2 : 3;
    const la = won ? Math.round(s.elapsed * 10) : s.bossStage ? s.impsLeft : s.enemiesLeft;
    const lb = won ? s.bestCombo : 0;
    const lc = mode === 1 ? s.kills : 0;
    if (mode !== this.leftMode || la !== this.leftA || lb !== this.leftB || lc !== this.leftC) {
      this.leftMode = mode;
      this.leftA = la;
      this.leftB = lb;
      this.leftC = lc;
      if (won) this.left.set(`${s.bossStage ? "Boss beaten" : `${s.kills} cleared`} in ${s.elapsed.toFixed(1)}s, best ${s.bestCombo} hits`);
      else if (s.bossStage) this.left.set(la > 0 ? `+${la} ${la > 1 ? "enemies" : "enemy"}` : "");
      else this.left.set(`${la} left`);
    }

    // Combo counter: appears from 3 hits, pops on every hit, fades when the combo drops.
    if (s.comboTick !== this.lastCombo) {
      this.lastCombo = s.comboTick;
      if (s.combo >= 3) {
        this.comboNum.set(s.combo);
        this.comboA = 1;
        this.comboT = 0;
      }
    }
    if (this.comboT < COMBO_POP) {
      this.comboScale.set(1.35 - 0.35 * backOut(this.comboT / COMBO_POP));
      this.comboT += dt;
    } else this.comboScale.set(1);
    if (s.combo === 0 && this.comboA > 0) this.comboA = Math.max(0, this.comboA - dt * 3);
    this.comboFade.set(this.comboA);
    this.comboLabel.set(this.comboA);

    // Control hints: shown at the start and while paused, in the wording of the device in use.
    // One change from 2D: paused during the boss fight, the line moves 14 px down, clear of the
    // BREAK meter (in 2D the two were drawn on top of each other).
    this.hintT -= dt;
    // 2 players paused: no hint lines (they would crowd the menu, which lists the keys anyway).
    const hintA = paused ? (two ? 0 : 1) : clamp(this.hintT, 0, 0.9) * (1 - this.bossIn);
    this.hint.set(s.hints[0] ?? "");
    this.hintFade.set(hintA);
    this.hintLow.set(!two && paused && this.bossIn > 0);
    this.hintTwo.set(two);
    this.hint2.set(s.hints[1] ?? "");
    this.hint2Fade.set(two ? hintA : 0);

    // ---- 3D extras ----
    this.cross.set(s.camMode === "first" && !paused);
    this.click.set(!pad && !paused && !s.pointerLocked);

    const lockOn = s.lockOn;
    if (lockOn !== null && lockOn.visible) {
      if (!this.locked) {
        this.locked = true;
        this.lockT = 0;
        this.lockShown.set(true);
      }
      const t = this.lockT;
      this.lockT = t + dt;
      this.lockSpin += dt * LOCK_SPIN;
      if (this.lockSpin > TAU) this.lockSpin -= TAU;
      // Snaps in from a wider ring when the lock starts.
      this.lock.set(lockOn.x, lockOn.y, t < LOCK_SNAP ? 1.8 - 0.8 * backOut(t / LOCK_SNAP) : 1, this.lockSpin);
      this.lockFade.set(t < LOCK_SNAP ? 0.3 + (0.7 * t) / LOCK_SNAP : 1);
    } else if (this.locked) {
      this.locked = false;
      this.lockShown.set(false);
    }

    const lockOn2 = s.lockOn2;
    if (lockOn2 !== null && lockOn2.visible) {
      this.lock2Shown.set(true);
      this.lock2Spin -= dt * LOCK_SPIN;
      if (this.lock2Spin < -TAU) this.lock2Spin += TAU;
      this.lock2.set(lockOn2.x, lockOn2.y, 1.12, this.lock2Spin);
    } else this.lock2Shown.set(false);

    const threats = s.threats;
    const n = threats.length < ARROWS ? threats.length : ARROWS;
    for (let i = 0; i < ARROWS; i++) {
      if (i < n) this.arrows[i].show(dt, threats[i]);
      else this.arrows[i].hide();
    }
  }

  /** HudScene.drawBoss(): slides in when the boss is revealed, out when it is dead. */
  private updateBoss(dt: number, s: HudState, now: number): void {
    const b = s.boss;
    const show = b !== null && b.revealed && !b.dead;
    this.bossIn = clamp(this.bossIn + (show ? dt * 3 : -dt * 2), 0, 1);
    this.bossFade.set(this.bossIn);
    if (b === null || this.bossIn <= 0) return;
    const y = Math.round((1 - this.bossIn) * BOSS_SLIDE * 4);
    if (y !== this.bossY) {
      this.bossY = y;
      this.bossStyle.transform = `translateY(${y / 4}px)`;
    }
    const hp = b.maxHp > 0 ? clamp(b.hp / b.maxHp, 0, 1) : 0;
    this.bossTrail = Math.max(hp, this.bossTrail - dt * 0.35);
    this.bossBar.set(hp, this.bossTrail);
    // Break meter: fills with big hits; full = stunned.
    const bk = clamp(b.breakMeter / TUNE.boss.breakMax, 0, 1);
    this.breakBar.set(bk, bk);
    this.bossBroken.set(b.broken);
    // Two RIMEJAWs: the panel follows one, and says how many are still standing.
    const many = (b.left ?? 1) > 1 ? `   ${b.left} LEFT` : "";
    this.bossName.set((b.broken ? BOSS_STUNNED : BOSS_NAME) + many);
    // 2D: a gold wash over the meter with alpha 1 - (0.75 + 0.25 sin(now / 70)) while broken.
    this.glow.set(b.broken ? 0.25 - 0.25 * Math.sin(now / 70) : 0);
  }
}

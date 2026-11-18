// "Juice": hit-stop, slow-mo, screen shake, particles, damage numbers, shockwaves, after-images.
// Port of game/src/core/Fx.ts. The simulation calls these; the timing state (hit-stop, slow-mo,
// shake) lives here and everything visible is forwarded to a sink that the renderer implements,
// so the sim never touches three.js.

import { COLOR, CSS } from "../config";

export type BurstKind = "snow" | "ice" | "ember" | "puff" | "chunk";

export interface LabelHandle {
  remove(): void;
}

/** A point in the world for floating text: ground x / z and height y. */
export interface At {
  x: number;
  y: number;
  z: number;
}

/** The visible half of the effects. Implemented by src/render/FxRender.ts (+ the overlay for text). */
export interface FxSink {
  burst(kind: BurstKind, x: number, y: number, z: number, n: number): void;
  /** Expanding ring on the ground, growing to `radius` meters over `seconds`. `width` is the 2D line width in px. */
  ring(x: number, z: number, radius: number, color: number, seconds: number, width: number): void;
  /** Crescent swipe at height `y`, pointing along ground angle `angle`. */
  slash(x: number, y: number, z: number, angle: number, scale: number, flip: boolean): void;
  /** Fading after-image blob (dodge trail, toss trail). */
  ghost(x: number, y: number, z: number, color: number, size: number): void;
  /** Ice spike cluster erupting from the ground. */
  spike(x: number, z: number): void;
  number(at: At, value: number, big: boolean, color: string): void;
  say(at: At | (() => At), text: string, color: string, ms: number, size?: number): LabelHandle;
  clear(): void;
}

const NO_LABEL: LabelHandle = { remove() {} };
const NULL_SINK: FxSink = {
  burst() {},
  ring() {},
  slash() {},
  ghost() {},
  spike() {},
  number() {},
  say: () => NO_LABEL,
  clear() {},
};

export class Fx {
  /** Seconds of frozen simulation remaining (hit-stop). */
  hitstop = 0;
  /** Simulation speed multiplier (slow-mo). */
  timeScale = 1;
  private slowT = 0;
  private slowDur = 0;
  private slowTo = 1;

  /** Screen shake: seconds left and strength (Phaser semantics: fraction of the view, per frame noise). */
  private shakeT = 0;
  private shakeAmp = 0;

  sink: FxSink = NULL_SINK;

  reset() {
    this.hitstop = 0;
    this.timeScale = 1;
    this.slowT = this.slowDur = 0;
    this.slowTo = 1;
    this.shakeT = this.shakeAmp = 0;
    this.sink.clear();
  }

  update(realDt: number) {
    if (this.slowT > 0) {
      this.slowT -= realDt;
      const k = Math.max(0, this.slowT / this.slowDur);
      this.timeScale = this.slowTo + (1 - this.slowTo) * (1 - k * k);
      if (this.slowT <= 0) this.timeScale = 1;
    }
    if (this.shakeT > 0) {
      this.shakeT -= realDt;
      if (this.shakeT <= 0) this.shakeAmp = 0;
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

  /** Seconds since the current slow-mo began (0 when time runs normally). */
  get slowAge() {
    return this.slowT > 0 ? this.slowDur - this.slowT : 0;
  }

  /** Cut a slow-mo short (3D: the scripted slow moments can be skipped with confirm). */
  endSlowmo() {
    this.slowT = 0;
    this.timeScale = 1;
  }

  /** Same call as Phaser's camera.shake(ms, intensity, force = true): a new shake replaces the old one. */
  shake(ms: number, intensity: number) {
    this.shakeT = ms / 1000;
    this.shakeAmp = intensity;
  }

  /**
   * Current shake as view angles in radians (yaw, pitch). Phaser moved the picture by up to
   * intensity * view size each frame; the same shift in 3D is a small camera rotation of
   * intensity * field of view.
   */
  shakeAngles(hfov: number, vfov: number, out: { yaw: number; pitch: number }) {
    if (this.shakeT <= 0 || this.shakeAmp <= 0) {
      out.yaw = out.pitch = 0;
      return out;
    }
    out.yaw = (Math.random() * 2 - 1) * this.shakeAmp * hfov;
    out.pitch = (Math.random() * 2 - 1) * this.shakeAmp * vfov;
    return out;
  }

  // Bursts. `h` is the height above the ground in meters (the 2D game offset the sprite's y).
  snow(x: number, z: number, n: number, h = 0.1) {
    this.sink.burst("snow", x, h, z, n);
  }
  ice(x: number, z: number, n: number, h = 0.1) {
    this.sink.burst("ice", x, h, z, n);
  }
  ember(x: number, z: number, n: number, h = 0.1) {
    this.sink.burst("ember", x, h, z, n);
  }
  puff(x: number, z: number, n = 6, h = 0.1) {
    this.sink.burst("puff", x, h, z, n);
  }
  /** 3D only: big tumbling pieces of a cursed body breaking apart (enemy and boss deaths). */
  chunks(x: number, z: number, n: number, h = 0.5) {
    this.sink.burst("chunk", x, h, z, n);
  }

  /** Expanding ring on the ground. `ms` and `width` (px) as in the 2D game. */
  ring(x: number, z: number, radius: number, color: number = COLOR.snow, ms = 320, width = 10) {
    this.sink.ring(x, z, radius, color, ms / 1000, width);
  }

  /** Crescent slash. */
  slash(x: number, y: number, z: number, angle: number, scale: number, flip: boolean) {
    this.sink.slash(x, y, z, angle, scale, flip);
  }

  /** Fading after-image (dodge trail, toss trail). */
  ghost(x: number, y: number, z: number, color: number = COLOR.iceDeep, size = 0.9) {
    this.sink.ghost(x, y, z, color, size);
  }

  spike(x: number, z: number) {
    this.sink.spike(x, z);
  }

  number(at: At, value: number, big = false, color: string = CSS.snow) {
    this.sink.number(at, value, big, color);
  }

  /** Short floating line of text (Yeti barks, status). */
  say(at: At | (() => At), text: string, color: string = CSS.gold, ms = 1100, size?: number): LabelHandle {
    return this.sink.say(at, text, color, ms, size);
  }
}

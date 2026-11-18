// Unified input: gamepad first (standard mapping), keyboard + mouse second.
// Port of game/src/core/Input.ts, plus what a 3D camera needs: mouse look through pointer lock,
// right-stick look, arrow keys that turn the camera, lock-on and camera-mode buttons.
//
// "Pressed" flags are true once, on the first poll() after a button goes down. poll() is called
// once per simulation step, so a press is never lost or doubled whatever the frame rate.

import type { Vec } from "./math";

export type Device = "pad" | "kbm";

export interface Actions {
  /** Movement in world space (ground x / z), magnitude 0..1. The arena fills this in from `stick` and the camera. */
  move: Vec;
  /** Raw movement: x = right, y = forward, magnitude 0..1. */
  stick: { x: number; y: number };
  light: boolean;
  heavy: boolean;
  dodge: boolean;
  toss: boolean;
  order: boolean;
  pause: boolean;
  /** Toggle third-person / first-person. */
  camera: boolean;
  /** Lock-on: lock / cycle / release. */
  lock: boolean;
  confirm: boolean;
  any: boolean;
}

export type ActionName = "light" | "heavy" | "dodge" | "toss" | "order" | "pause" | "camera" | "lock" | "confirm";

// Standard Gamepad mapping indices.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11 } as const;
const DEADZONE = 0.22;
const LOOK_DEADZONE = 0.18;

export class Input {
  device: Device = "kbm";
  private down = new Set<string>();
  private pressed = new Set<string>();
  private mouseDown = [false, false, false];
  private mousePressed = [false, false, false];
  private padPrev: boolean[] = [];
  private padPressed = new Set<number>();
  private padStick = { x: 0, y: 0 };
  private padLook = { x: 0, y: 0 };
  private activePad: Gamepad | null = null;
  private mouseDX = 0;
  private mouseDY = 0;
  private disposers: Array<() => void> = [];

  /** True while the pointer is captured by the canvas. */
  locked = false;
  /** The game sets this while playing: a click on the canvas then captures the pointer instead of attacking. */
  wantLock = false;
  /** True once the browser has refused the lock for two canvas clicks in a row: clicks then just attack. */
  private lockBroken = false;
  private lockFails = 0;
  /** Whether the lock request in flight came from a click on the canvas (only those count as refusals). */
  private askedByClick = false;
  private unlockAt = -Infinity;
  private menuLatch = false;
  /** Called when the browser releases the pointer (the player pressed Esc, or the window lost focus). */
  onUnlock: (() => void) | null = null;

  // Test hooks (headless runs): scripted presses and sticks.
  private injected = new Set<ActionName>();
  /** When set, replaces the movement stick. x = right, y = forward. */
  virtualStick: { x: number; y: number } | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(t, fn, opts);
      this.disposers.push(() => window.removeEventListener(t, fn));
    };
    on("keydown", (e) => {
      // Keys typed into a menu control (the sensitivity slider) belong to that control. Esc always pauses / resumes.
      if (isTyping(e) && e.code !== "Escape") return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      this.device = "kbm";
    });
    on("keyup", (e) => this.down.delete(e.code));
    on("mousemove", (e) => {
      if (this.locked) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
      if (e.movementX || e.movementY) this.device = "kbm";
    });
    on("mouseup", (e) => {
      if (e.button <= 2) this.mouseDown[e.button] = false;
    });
    on("blur", () => {
      this.down.clear();
      this.mouseDown = [false, false, false];
    });
    const md = (e: MouseEvent) => {
      if (e.button > 2) return;
      this.device = "kbm";
      // The first click only captures the pointer; it must not also throw a punch.
      if (this.wantLock && !this.locked && !this.lockBroken) {
        this.requestLock(true);
        e.preventDefault();
        return;
      }
      if (e.button === 1) e.preventDefault();
      if (!this.mouseDown[e.button]) this.mousePressed[e.button] = true;
      this.mouseDown[e.button] = true;
    };
    const ctx = (e: MouseEvent) => e.preventDefault();
    this.canvas.addEventListener("mousedown", md);
    this.canvas.addEventListener("contextmenu", ctx);
    this.disposers.push(() => this.canvas.removeEventListener("mousedown", md));
    this.disposers.push(() => this.canvas.removeEventListener("contextmenu", ctx));

    const change = () => {
      const now = document.pointerLockElement === this.canvas;
      const lost = this.locked && !now;
      this.locked = now;
      if (now) this.retryLock();
      if (lost) {
        this.unlockAt = performance.now();
        this.mouseDX = this.mouseDY = 0;
        this.onUnlock?.();
      }
    };
    const error = () => {
      // A refusal is often temporary (Chrome refuses for about a second after Esc), so only
      // clicks on the canvas count, and only two in a row mean "no pointer lock here" (some
      // embedded or automated browsers): then clicks just attack.
      if (this.locked || !this.askedByClick) return;
      this.askedByClick = false;
      if (++this.lockFails >= 2) this.lockBroken = true;
    };
    document.addEventListener("pointerlockchange", change);
    document.addEventListener("pointerlockerror", error);
    this.disposers.push(() => document.removeEventListener("pointerlockchange", change));
    this.disposers.push(() => document.removeEventListener("pointerlockerror", error));
  }

  destroy() {
    this.disposers.forEach((d) => d());
  }

  /**
   * Ask the browser to capture the pointer. Must run inside a click or key handler.
   * `fromClick`: the request comes from a click on the canvas (see the pointerlockerror handler).
   */
  requestLock(fromClick = false) {
    if (this.locked) return;
    this.askedByClick = fromClick;
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      // The refusal is handled by the pointerlockerror event; this only keeps the promise quiet.
      p?.catch?.(() => {});
    } catch {
      /* no pointer lock API: the error event never comes, clicks keep asking and simply do nothing */
    }
  }

  /** Forget earlier refusals, so the next click on the canvas asks for the pointer again. */
  retryLock() {
    this.lockBroken = false;
    this.lockFails = 0;
  }

  /** Milliseconds since the browser last released the pointer. */
  get sinceUnlock() {
    return performance.now() - this.unlockAt;
  }

  exitLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** True for a moment after the browser released the pointer: the Esc that did it must not also toggle pause. */
  get justUnlocked() {
    return performance.now() - this.unlockAt < 300;
  }

  private readPad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    // Prefer the pad that most recently had input.
    let best: Gamepad | null = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (!best || p.timestamp > best.timestamp) best = p;
    }
    return best;
  }

  /** Read the gamepad. Call once per rendered frame, before any poll(). */
  sample() {
    const pad = this.readPad();
    this.activePad = pad;
    const now: boolean[] = pad ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
    for (let i = 0; i < now.length; i++) if (now[i] && !this.padPrev[i]) this.padPressed.add(i);
    this.padPrev = now;
    this.padStick.x = this.padStick.y = 0;
    this.padLook.x = this.padLook.y = 0;
    if (!pad) return;

    let used = now.some(Boolean);
    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    const lm = Math.hypot(lx, ly);
    if (lm > DEADZONE) {
      const s = Math.min(1, (lm - DEADZONE) / (1 - DEADZONE)) / lm;
      this.padStick.x = lx * s;
      this.padStick.y = -ly * s;
      used = true;
    }
    // D-pad as movement too (standard mapping 12..15).
    const dx = (now[15] ? 1 : 0) - (now[14] ? 1 : 0);
    const dy = (now[12] ? 1 : 0) - (now[13] ? 1 : 0);
    if (dx || dy) {
      const l = Math.hypot(dx, dy);
      this.padStick.x = dx / l;
      this.padStick.y = dy / l;
      used = true;
    }
    const rm = Math.hypot(rx, ry);
    if (rm > LOOK_DEADZONE) {
      // A gentle curve: fine aim near the center, full speed at the edge.
      const s = Math.min(1, (rm - LOOK_DEADZONE) / (1 - LOOK_DEADZONE));
      const k = (s * s * 0.6 + s * 0.4) / rm;
      this.padLook.x = rx * k;
      this.padLook.y = ry * k;
      used = true;
    }
    if (used) this.device = "pad";
  }

  /**
   * Camera look since the last call. `mouse` is pixels of mouse travel (pointer lock), `rate` is a
   * -1..1 turn rate from the right stick and the arrow keys (x = turn right, y = look down).
   * Call once per rendered frame.
   */
  look(out: { mouseX: number; mouseY: number; rateX: number; rateY: number; keyX: number; keyY: number }) {
    out.mouseX = this.mouseDX;
    out.mouseY = this.mouseDY;
    this.mouseDX = this.mouseDY = 0;
    out.rateX = this.padLook.x;
    out.rateY = this.padLook.y;
    const k = (c: string) => this.down.has(c);
    out.keyX = (k("ArrowRight") ? 1 : 0) - (k("ArrowLeft") ? 1 : 0);
    out.keyY = (k("ArrowDown") ? 1 : 0) - (k("ArrowUp") ? 1 : 0);
    return out;
  }

  /** Scripted press for headless tests: the next poll() reports it. */
  inject(name: ActionName) {
    this.injected.add(name);
  }

  /** Buttons pressed since the last poll + the current movement stick. Call once per simulation step. */
  poll(): Actions {
    const pp = (i: number) => this.padPressed.has(i);
    const k = (c: string) => this.down.has(c);
    const kp = (...codes: string[]) => codes.some((c) => this.pressed.has(c));
    const inj = (n: ActionName) => this.injected.has(n);

    let sx = this.padStick.x;
    let sy = this.padStick.y;
    // Keyboard movement: WASD. (The arrow keys turn the camera in 3D.)
    const kx = (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0);
    const ky = (k("KeyW") ? 1 : 0) - (k("KeyS") ? 1 : 0);
    if (kx || ky) {
      const l = Math.hypot(kx, ky);
      sx = kx / l;
      sy = ky / l;
    }
    if (this.virtualStick) {
      sx = this.virtualStick.x;
      sy = this.virtualStick.y;
    }

    const a: Actions = {
      move: { x: 0, z: 0 },
      stick: { x: sx, y: sy },
      light: pp(PAD.X) || kp("KeyJ") || this.mousePressed[0] || inj("light"),
      heavy: pp(PAD.Y) || kp("KeyK") || this.mousePressed[2] || inj("heavy"),
      dodge: pp(PAD.A) || pp(PAD.B) || kp("Space", "ShiftLeft", "ShiftRight") || inj("dodge"),
      toss: pp(PAD.RB) || pp(PAD.RT) || kp("KeyE", "KeyL") || inj("toss"),
      order: pp(PAD.LB) || pp(PAD.LT) || kp("KeyQ") || inj("order"),
      pause: pp(PAD.START) || kp("Escape", "KeyP") || inj("pause"),
      camera: pp(PAD.L3) || kp("KeyC") || inj("camera"),
      lock: pp(PAD.R3) || kp("Tab") || this.mousePressed[1] || inj("lock"),
      confirm: pp(PAD.A) || pp(PAD.START) || kp("Enter", "Space") || inj("confirm"),
      any: false,
    };
    a.any =
      a.light || a.heavy || a.dodge || a.toss || a.order || a.pause || a.confirm || a.camera || a.lock || this.pressed.size > 0 || this.padPressed.size > 0 || this.mousePressed.some(Boolean);

    this.pressed.clear();
    this.padPressed.clear();
    this.injected.clear();
    this.mousePressed = [false, false, false];
    return a;
  }

  /** D-pad / arrow / stick direction pressed this poll, for menus. Read before poll() clears the edges. */
  menuDir(): "up" | "down" | "left" | "right" | null {
    const pp = (i: number) => this.padPressed.has(i);
    const kp = (c: string) => this.pressed.has(c);
    if (pp(12) || kp("ArrowUp") || kp("KeyW")) return "up";
    if (pp(13) || kp("ArrowDown") || kp("KeyS")) return "down";
    if (pp(14) || kp("ArrowLeft") || kp("KeyA")) return "left";
    if (pp(15) || kp("ArrowRight") || kp("KeyD")) return "right";
    // Left stick: one step per push (it has to come back near the center before the next one).
    const { x, y } = this.padStick;
    const big = Math.max(Math.abs(x), Math.abs(y));
    if (big < 0.3) this.menuLatch = false;
    else if (big > 0.6 && !this.menuLatch) {
      this.menuLatch = true;
      return Math.abs(x) > Math.abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "up" : "down";
    }
    return null;
  }

  /** Controller rumble, where the browser supports it. */
  rumble(ms: number, weak: number, strong: number) {
    const act = (this.activePad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (this.device !== "pad" || !act?.playEffect) return;
    act.playEffect("dual-rumble", { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
  }
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

// Unified input: gamepad first (standard mapping), keyboard + mouse second.
// Port of game/src/core/Input.ts, plus what a 3D camera needs: mouse look through pointer lock,
// right-stick look, arrow keys that turn the camera, lock-on and camera-mode buttons.
//
// "Pressed" flags are true once, on the first poll() after a button goes down. poll() is called
// once per simulation step, so a press is never lost or doubled whatever the frame rate.

import { DEFAULT_BINDINGS, cloneBindings, type Bindings, type ButtonAct } from "./bindings";
import type { Vec } from "./math";
import type { Capture } from "../ui/contract";
import { PHONE } from "../ui/touch/phone";

export type Device = "pad" | "kbm" | "touch";
/** What is in use when it is not a controller. A phone also reports each touch as a mouse: that is still a touch. */
const HANDS: Device = PHONE ? "touch" : "kbm";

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
  /** Call the archers' volley (when the meter is full). */
  volley: boolean;
  pause: boolean;
  /** Toggle third-person / first-person. */
  camera: boolean;
  /** Lock-on: lock / cycle / release. */
  lock: boolean;
  confirm: boolean;
  any: boolean;
}

export type ActionName = "light" | "heavy" | "dodge" | "toss" | "order" | "volley" | "pause" | "camera" | "lock" | "confirm";

/**
 * A device one player owns in 2-player mode: one gamepad (by its index), or one half of the keyboard
 * (the "left" or "right" key scheme of the bindings).
 */
export type Dev = { kind: "pad"; index: number } | { kind: "keys"; scheme: "left" | "right" };

export function sameDev(a: Dev | null, b: Dev | null) {
  if (!a || !b) return false;
  return a.kind === "pad" ? b.kind === "pad" && a.index === b.index : b.kind === "keys" && a.scheme === b.scheme;
}

// Standard Gamepad mapping indices.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11 } as const;
const DEADZONE = 0.22;
const LOOK_DEADZONE = 0.18;

/** Edge-tracked state of one gamepad (2-player mode reads every pad on its own). */
interface PadSlot {
  prev: boolean[];
  pressed: Set<number>;
  stick: { x: number; y: number };
}

/** Left stick (or d-pad) of a pad, with the dead zone. x = right, y = forward. */
function padMove(pad: Gamepad, now: boolean[], out: { x: number; y: number }) {
  out.x = out.y = 0;
  const lx = pad.axes[0] ?? 0;
  const ly = pad.axes[1] ?? 0;
  const lm = Math.hypot(lx, ly);
  if (lm > DEADZONE) {
    const s = Math.min(1, (lm - DEADZONE) / (1 - DEADZONE)) / lm;
    out.x = lx * s;
    out.y = -ly * s;
  }
  const dx = (now[15] ? 1 : 0) - (now[14] ? 1 : 0);
  const dy = (now[12] ? 1 : 0) - (now[13] ? 1 : 0);
  if (dx || dy) {
    const l = Math.hypot(dx, dy);
    out.x = dx / l;
    out.y = dy / l;
  }
}

export class Input {
  device: Device = HANDS;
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
  /** The thumb's stick, or a scripted one. When set, replaces the movement stick. x = right, y = forward. */
  virtualStick: { x: number; y: number } | null = null;
  /** 2-player test hooks: scripted presses and stick for P2. */
  private injected2 = new Set<ActionName>();
  virtualStick2: { x: number; y: number } | null = null;

  /** Touch: how fast the camera turns on its own, -1..1 (it follows the way Lofi runs while no thumb is on it). */
  turn = 0;

  /** Which key / button does what. The game sets this from the saved bindings. */
  bindings: Bindings = cloneBindings(DEFAULT_BINDINGS);

  /** 2-player mode: each player reads only their own device (set by the join screen). */
  coop = false;
  devs: [Dev | null, Dev | null] = [null, null];
  /** Every pad, edge-tracked on its own (sample() fills these, by gamepad index). */
  private slots = new Map<number, PadSlot>();

  /**
   * 1-player mode: once set, only the pad with this index controls Lofi (the one that started the
   * game, or the first pad pressed in play). Other pads are ignored until it disconnects.
   */
  soloPad: number | null = null;
  /** True while a 1-player run is on: the next pad pressed claims Lofi if none has yet. */
  claimSolo = false;

  /** Rebinding: the next key / pad button goes to this callback instead of the game. */
  private capturing: { kind: "key" | "pad"; done: (r: Capture) => void } | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(t, fn, opts);
      this.disposers.push(() => window.removeEventListener(t, fn));
    };
    on("keydown", (e) => {
      if (this.capturing) {
        // Rebinding: Esc cancels; for a key capture, any other key is the answer. Nothing reaches the game.
        e.preventDefault();
        if (e.repeat) return;
        if (e.code === "Escape") this.endCapture({ kind: "cancel" });
        else if (this.capturing.kind === "key") this.endCapture({ kind: "key", code: e.code });
        this.device = HANDS;
        return;
      }
      // Keys typed into a menu control (the sensitivity slider) belong to that control. Esc always pauses / resumes.
      if (isTyping(e) && e.code !== "Escape") return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      this.device = HANDS;
    });
    on("keyup", (e) => this.down.delete(e.code));
    on("mousemove", (e) => {
      if (this.locked) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
      if (!PHONE && (e.movementX || e.movementY)) this.device = "kbm";
    });
    if (PHONE) on("pointerdown", () => (this.device = "touch"), { capture: true });
    on("mouseup", (e) => {
      if (e.button <= 2) this.mouseDown[e.button] = false;
    });
    on("blur", () => {
      this.down.clear();
      this.mouseDown = [false, false, false];
    });
    const md = (e: MouseEvent) => {
      if (PHONE || e.button > 2) return;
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
    // 1 player with an owner pad: only that one.
    if (this.soloPad !== null) {
      const own = pads[this.soloPad];
      if (own && own.connected) return own;
      this.soloPad = null; // unplugged: the next pad pressed takes over
    }
    // Otherwise the pad that most recently had input.
    let best: Gamepad | null = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (!best || p.timestamp > best.timestamp) best = p;
    }
    return best;
  }

  /** Rebinding: send the next key or pad button to `done` (Esc / START cancel). Replaces any capture in flight. */
  capture(kind: "key" | "pad", done: (r: Capture) => void) {
    if (this.capturing) this.endCapture({ kind: "cancel" });
    this.capturing = { kind, done };
  }

  cancelCapture() {
    if (this.capturing) this.endCapture({ kind: "cancel" });
  }

  get isCapturing() {
    return this.capturing !== null;
  }

  private endCapture(r: Capture) {
    const c = this.capturing;
    this.capturing = null;
    // The answering press must not also act in the menu or the game.
    this.pressed.clear();
    this.padPressed.clear();
    for (const slot of this.slots.values()) slot.pressed.clear();
    c?.done(r);
  }

  /**
   * Title screen join: the device that pressed something this frame (a pad button, or a key of the
   * left / right 2-player scheme), or null. Read before poll() clears the presses.
   */
  joinPress(): Dev | null {
    for (const [index, slot] of this.slots) {
      for (const b of slot.pressed) if (b !== 8 && b !== 9) return { kind: "pad", index };
    }
    for (const scheme of ["left", "right"] as const) {
      const keys = this.bindings.keys[scheme];
      for (const code of this.pressed) if (Object.values(keys).includes(code)) return { kind: "keys", scheme };
    }
    return null;
  }

  /** Index of the pad in use (1 player), or null. */
  get activePadIndex(): number | null {
    return this.activePad ? this.activePad.index : null;
  }

  /** Esc, or BACK on any pad, pressed this frame (title join screen). Read before poll(). */
  backPressed(): boolean {
    if (this.pressed.has("Escape")) return true;
    for (const slot of this.slots.values()) if (slot.pressed.has(8)) return true;
    return false;
  }

  /** Short name of a device for the join screen. */
  devName(d: Dev): string {
    if (d.kind === "keys") return d.scheme === "left" ? "KEYBOARD LEFT" : "KEYBOARD RIGHT";
    const order = [...this.slots.keys()].sort((a, b) => a - b).indexOf(d.index);
    return `CONTROLLER ${order >= 0 ? order + 1 : d.index + 1}`;
  }

  /** Read the gamepad. Call once per rendered frame, before any poll(). */
  sample() {
    this.sampleSlots();
    if (this.capturing?.kind === "pad") {
      // Rebinding a pad button: any new press on any pad answers; START cancels.
      for (const slot of this.slots.values()) {
        for (const b of slot.pressed) {
          this.device = "pad";
          this.endCapture(b === 9 ? { kind: "cancel" } : { kind: "pad", button: b });
          break;
        }
        if (!this.capturing) break;
      }
    }
    const pad = this.readPad();
    // 1 player in play, no owner yet: the first pad that presses a button takes Lofi.
    if (this.claimSolo && this.soloPad === null && pad && this.slots.get(pad.index)?.pressed.size) this.soloPad = pad.index;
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
    out.rateX = this.padLook.x || this.turn;
    out.rateY = this.padLook.y;
    const k = (c: string) => this.down.has(c);
    out.keyX = (k("ArrowRight") ? 1 : 0) - (k("ArrowLeft") ? 1 : 0);
    out.keyY = (k("ArrowDown") ? 1 : 0) - (k("ArrowUp") ? 1 : 0);
    return out;
  }

  /** Turn the camera by a drag of the thumb, in the same units as mouse travel. */
  addLook(dx: number, dy: number) {
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  /** A press from the touch controls, or a scripted one for headless tests: the next poll() reports it. `player` 1 = P2 (2-player mode). */
  inject(name: ActionName, player = 0) {
    (player === 1 ? this.injected2 : this.injected).add(name);
  }

  /** Edge-track every connected pad separately (2-player devices, the join screen, ownership). */
  private sampleSlots() {
    const all = navigator.getGamepads?.() ?? [];
    for (const pad of all) {
      if (!pad || !pad.connected) continue;
      let slot = this.slots.get(pad.index);
      if (!slot) {
        slot = { prev: [], pressed: new Set(), stick: { x: 0, y: 0 } };
        this.slots.set(pad.index, slot);
      }
      const now = pad.buttons.map((b) => b.pressed || b.value > 0.5);
      for (let i = 0; i < now.length; i++) if (now[i] && !slot.prev[i]) slot.pressed.add(i);
      slot.prev = now;
      padMove(pad, now, slot.stick);
    }
    // Forget unplugged pads.
    for (const index of this.slots.keys()) {
      const p = all[index];
      if (!p || !p.connected) this.slots.delete(index);
    }
  }

  /** Clear every press seen since the last poll. */
  private clearPresses() {
    this.pressed.clear();
    this.padPressed.clear();
    for (const slot of this.slots.values()) slot.pressed.clear();
    this.injected.clear();
    this.injected2.clear();
    this.mousePressed = [false, false, false];
  }

  /**
   * 2-player mode: one set of actions per Lofi, each read only from that player's device (see
   * `devs`). Call once per simulation step instead of poll(). Esc and Enter pause / confirm for both.
   */
  pollCoop(): [Actions, Actions] {
    const a1 = this.devActions(this.devs[0], this.injected, this.virtualStick);
    const a2 = this.devActions(this.devs[1], this.injected2, this.virtualStick2);
    const shared = { pause: this.pressed.has("Escape"), confirm: this.pressed.has("Enter") || this.pressed.has("NumpadEnter") };
    for (const a of [a1, a2]) {
      a.pause ||= shared.pause;
      a.confirm ||= shared.confirm;
      a.any = a.light || a.heavy || a.dodge || a.toss || a.order || a.volley || a.pause || a.confirm || a.lock || a.stick.x !== 0 || a.stick.y !== 0;
    }
    this.clearPresses();
    return [a1, a2];
  }

  private devActions(dev: Dev | null, inj: Set<ActionName>, virtual: { x: number; y: number } | null): Actions {
    const slot = dev?.kind === "pad" ? this.slots.get(dev.index) : undefined;
    const keys = dev?.kind === "keys" ? this.bindings.keys[dev.scheme] : null;
    // The mouse buttons belong to whoever plays on the left of the keyboard.
    const mouse = dev?.kind === "keys" && dev.scheme === "left";
    const pad = this.bindings.pad;
    const pp = (i: number) => !!slot && slot.pressed.has(i);
    const k = (c: string) => !!c && this.down.has(c);
    const kp = (c: string | undefined) => !!c && this.pressed.has(c);
    const i = (n: ActionName) => inj.has(n);
    const btn = (n: ButtonAct) => pp(pad[n]) || kp(keys?.[n]) || i(n);

    let sx = slot ? slot.stick.x : 0;
    let sy = slot ? slot.stick.y : 0;
    if (keys) {
      const kx = (k(keys.right) ? 1 : 0) - (k(keys.left) ? 1 : 0);
      const ky = (k(keys.up) ? 1 : 0) - (k(keys.down) ? 1 : 0);
      if (kx || ky) {
        const l = Math.hypot(kx, ky);
        sx = kx / l;
        sy = ky / l;
      }
    }
    if (virtual) {
      sx = virtual.x;
      sy = virtual.y;
    }
    return {
      move: { x: 0, z: 0 },
      stick: { x: sx, y: sy },
      light: btn("light") || (mouse && this.mousePressed[0]),
      heavy: btn("heavy") || (mouse && this.mousePressed[2]),
      dodge: btn("dodge"),
      toss: btn("toss"),
      order: btn("order"),
      volley: btn("volley"),
      pause: pp(PAD.START) || i("pause"),
      camera: false,
      lock: btn("lock"),
      confirm: pp(PAD.A) || pp(PAD.START) || i("confirm"),
      any: false,
    };
  }

  /** Buttons pressed since the last poll + the current movement stick. Call once per simulation step. */
  poll(): Actions {
    const pp = (i: number) => this.padPressed.has(i);
    const k = (c: string) => !!c && this.down.has(c);
    const kp = (...codes: string[]) => codes.some((c) => !!c && this.pressed.has(c));
    const inj = (n: ActionName) => this.injected.has(n);
    const keys = this.bindings.keys.solo;
    const pad = this.bindings.pad;
    const btn = (n: ButtonAct) => pp(pad[n]) || kp(keys[n]) || inj(n);

    let sx = this.padStick.x;
    let sy = this.padStick.y;
    // Keyboard movement (WASD by default). The arrow keys turn the camera in 3D.
    const kx = (k(keys.right) ? 1 : 0) - (k(keys.left) ? 1 : 0);
    const ky = (k(keys.up) ? 1 : 0) - (k(keys.down) ? 1 : 0);
    if (kx || ky) {
      const l = Math.hypot(kx, ky);
      sx = kx / l;
      sy = ky / l;
    }
    if (this.virtualStick) {
      sx = this.virtualStick.x;
      sy = this.virtualStick.y;
    }
    // P also pauses, unless it was bound to something.
    const pKey = Object.values(keys).includes("KeyP") ? "" : "KeyP";

    const a: Actions = {
      move: { x: 0, z: 0 },
      stick: { x: sx, y: sy },
      light: btn("light") || this.mousePressed[0],
      heavy: btn("heavy") || this.mousePressed[2],
      dodge: btn("dodge"),
      toss: btn("toss"),
      order: btn("order"),
      volley: btn("volley"),
      pause: pp(PAD.START) || kp("Escape", pKey) || inj("pause"),
      camera: btn("camera"),
      lock: btn("lock") || this.mousePressed[1],
      confirm: pp(PAD.A) || pp(PAD.START) || kp("Enter", "NumpadEnter", "Space") || inj("confirm"),
      any: false,
    };
    a.any =
      a.light || a.heavy || a.dodge || a.toss || a.order || a.volley || a.pause || a.confirm || a.camera || a.lock || this.pressed.size > 0 || this.padPressed.size > 0 || this.mousePressed.some(Boolean);
    this.clearPresses();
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

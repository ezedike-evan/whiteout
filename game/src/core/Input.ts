// Unified input: gamepad first (standard mapping), keyboard + mouse second.
// Polled once per frame. "Pressed" flags are true only on the frame a button goes down.

import { VIEW } from "../config";
import type { Vec } from "./math";

export type Device = "pad" | "kbm";

export interface Actions {
  move: Vec; // magnitude 0..1
  /** Right-stick aim (pad) when pushed; null otherwise. */
  stickAim: Vec | null;
  /** Mouse position in screen (game) coordinates. Only meaningful on kbm. */
  mouse: Vec;
  /** True when the mouse moved or clicked recently, so it is really being used to aim. */
  mouseAiming: boolean;
  light: boolean;
  heavy: boolean;
  dodge: boolean;
  toss: boolean;
  order: boolean;
  pause: boolean;
  /** Cycle camera zoom. */
  camera: boolean;
  confirm: boolean;
  any: boolean;
}

// Standard Gamepad mapping indices.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10 } as const;
/** Seconds of no mouse activity before keyboard players get stick-style auto aim. */
const MOUSE_IDLE = 2;
const DEADZONE = 0.22;

export class Input {
  device: Device = "kbm";
  private down = new Set<string>();
  private pressed = new Set<string>();
  private mouse: Vec = { x: VIEW.w / 2, y: VIEW.h / 2 };
  private mouseDown = [false, false, false];
  private mousePressed = [false, false, false];
  private mouseAt = -Infinity;
  private prevPad: boolean[] = [];
  private activePad: Gamepad | null = null;
  private disposers: Array<() => void> = [];

  constructor(private canvas: HTMLCanvasElement) {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(t, fn, opts);
      this.disposers.push(() => window.removeEventListener(t, fn));
    };
    on("keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      this.device = "kbm";
    });
    on("keyup", (e) => this.down.delete(e.code));
    on("mousemove", (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse = { x: ((e.clientX - r.left) * VIEW.w) / r.width, y: ((e.clientY - r.top) * VIEW.h) / r.height };
      this.mouseAt = performance.now();
      this.device = "kbm";
    });
    on("mousedown", (e) => {
      if (e.button > 2) return;
      if (!this.mouseDown[e.button]) this.mousePressed[e.button] = true;
      this.mouseDown[e.button] = true;
      this.mouseAt = performance.now();
      this.device = "kbm";
    });
    on("mouseup", (e) => {
      if (e.button <= 2) this.mouseDown[e.button] = false;
    });
    on("blur", () => {
      this.down.clear();
      this.mouseDown = [false, false, false];
    });
    const ctx = (e: MouseEvent) => e.preventDefault();
    this.canvas.addEventListener("contextmenu", ctx);
    this.disposers.push(() => this.canvas.removeEventListener("contextmenu", ctx));
  }

  destroy() {
    this.disposers.forEach((d) => d());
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

  poll(): Actions {
    const pad = this.readPad();
    this.activePad = pad;
    const now: boolean[] = pad ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
    const padPressed = (i: number) => !!now[i] && !this.prevPad[i];

    let move: Vec = { x: 0, y: 0 };
    let stickAim: Vec | null = null;
    let padUsed = false;

    if (pad) {
      const lx = pad.axes[0] ?? 0;
      const ly = pad.axes[1] ?? 0;
      const rx = pad.axes[2] ?? 0;
      const ry = pad.axes[3] ?? 0;
      const lm = Math.hypot(lx, ly);
      if (lm > DEADZONE) {
        const s = Math.min(1, (lm - DEADZONE) / (1 - DEADZONE)) / lm;
        move = { x: lx * s, y: ly * s };
        padUsed = true;
      }
      // D-pad as movement too (standard mapping 12..15).
      const dx = (now[15] ? 1 : 0) - (now[14] ? 1 : 0);
      const dy = (now[13] ? 1 : 0) - (now[12] ? 1 : 0);
      if (dx || dy) {
        const l = Math.hypot(dx, dy);
        move = { x: dx / l, y: dy / l };
        padUsed = true;
      }
      const rm = Math.hypot(rx, ry);
      if (rm > 0.35) {
        stickAim = { x: rx / rm, y: ry / rm };
        padUsed = true;
      }
      if (now.some(Boolean)) padUsed = true;
    }
    if (padUsed) this.device = "pad";

    // Keyboard movement (WASD + arrows).
    const k = (c: string) => this.down.has(c);
    const kx = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0);
    const ky = (k("KeyS") || k("ArrowDown") ? 1 : 0) - (k("KeyW") || k("ArrowUp") ? 1 : 0);
    if (kx || ky) {
      const l = Math.hypot(kx, ky);
      move = { x: kx / l, y: ky / l };
    }

    const kp = (...codes: string[]) => codes.some((c) => this.pressed.has(c));
    const a: Actions = {
      move,
      stickAim,
      mouse: this.mouse,
      mouseAiming: performance.now() - this.mouseAt < MOUSE_IDLE * 1000,
      light: padPressed(PAD.X) || kp("KeyJ") || this.mousePressed[0],
      heavy: padPressed(PAD.Y) || kp("KeyK") || this.mousePressed[2],
      dodge: padPressed(PAD.A) || padPressed(PAD.B) || kp("Space", "ShiftLeft", "ShiftRight"),
      toss: padPressed(PAD.RB) || padPressed(PAD.RT) || kp("KeyE", "KeyL"),
      order: padPressed(PAD.LB) || padPressed(PAD.LT) || kp("KeyQ"),
      pause: padPressed(PAD.START) || kp("Escape", "KeyP"),
      camera: padPressed(PAD.L3) || kp("KeyC"),
      confirm: padPressed(PAD.A) || padPressed(PAD.START) || kp("Enter", "Space"),
      any: false,
    };
    a.any = a.light || a.heavy || a.dodge || a.toss || a.order || a.pause || a.confirm || this.pressed.size > 0 || now.some((b, i) => b && !this.prevPad[i]);

    this.prevPad = now;
    this.pressed.clear();
    this.mousePressed = [false, false, false];
    return a;
  }

  /** Controller rumble, where the browser supports it. */
  rumble(ms: number, weak: number, strong: number) {
    const act = (this.activePad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (this.device !== "pad" || !act?.playEffect) return;
    act.playEffect("dual-rumble", { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
  }
}

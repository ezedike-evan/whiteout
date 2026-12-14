// Control bindings: which key or pad button does what. Saved in localStorage (try/catch), edited in
// the pause menu's CONTROLS page, read by Input every poll.
//
// Keyboard schemes:
//   solo   1 player (the mouse buttons and the arrow-key camera turn are fixed extras)
//   left   2 players, the left half of a shared keyboard
//   right  2 players, the right half
// A player who joins a 2-player game on the keyboard gets the scheme of the half they pressed on.
// Every action has one key (a KeyboardEvent.code). Pads share one button layout (standard mapping);
// the sticks and the d-pad always move.

export type MoveAct = "up" | "down" | "left" | "right";
export type ButtonAct = "light" | "heavy" | "dodge" | "toss" | "order" | "volley" | "lock" | "camera";
export type KeyAct = MoveAct | ButtonAct;
export type KeyScheme = "solo" | "left" | "right";

export interface Bindings {
  keys: Record<KeyScheme, Record<KeyAct, string>>;
  pad: Record<ButtonAct, number>;
}

/** Display order and names, for the controls page and the hints. */
export const KEY_ACTS: readonly KeyAct[] = ["up", "down", "left", "right", "light", "heavy", "dodge", "toss", "order", "volley", "lock", "camera"];
export const PAD_ACTS: readonly ButtonAct[] = ["light", "heavy", "dodge", "toss", "order", "volley", "lock", "camera"];
export const ACT_NAME: Record<KeyAct, string> = {
  up: "MOVE UP",
  down: "MOVE DOWN",
  left: "MOVE LEFT",
  right: "MOVE RIGHT",
  light: "ATTACK",
  heavy: "HEAVY",
  dodge: "DODGE",
  toss: "YETI TOSS",
  order: "YETI ORDER",
  volley: "ARCHER VOLLEY",
  lock: "LOCK ON",
  camera: "CAMERA VIEW",
};
/** Actions that do nothing in a scheme (2 players have no camera button). */
export function schemeActs(s: KeyScheme): readonly KeyAct[] {
  return s === "solo" ? KEY_ACTS : KEY_ACTS.filter((a) => a !== "camera");
}

/** Keys that can't be bound: they pause and confirm for everyone. */
export const RESERVED_KEYS: readonly string[] = ["Escape", "Enter", "NumpadEnter"];
/** Pad buttons that can't be bound: START pauses, the d-pad moves. */
export const RESERVED_PAD: readonly number[] = [9, 12, 13, 14, 15];

export const DEFAULT_BINDINGS: Bindings = {
  keys: {
    solo: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", light: "KeyJ", heavy: "KeyK", dodge: "Space", toss: "KeyE", order: "KeyQ", volley: "KeyF", lock: "Tab", camera: "KeyC" },
    left: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", light: "KeyF", heavy: "KeyG", dodge: "Space", toss: "KeyE", order: "KeyQ", volley: "KeyT", lock: "KeyR", camera: "" },
    right: { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", light: "KeyJ", heavy: "KeyK", dodge: "KeyL", toss: "KeyI", order: "KeyU", volley: "KeyM", lock: "KeyO", camera: "" },
  },
  // A dodge, X attack, Y heavy, RB toss, LB order, LT volley, R3 lock, L3 camera.
  pad: { light: 2, heavy: 3, dodge: 0, toss: 5, order: 4, volley: 6, lock: 11, camera: 10 },
};

const KEY = "whiteout3d.bindings";

export function cloneBindings(b: Bindings): Bindings {
  return { keys: { solo: { ...b.keys.solo }, left: { ...b.keys.left }, right: { ...b.keys.right } }, pad: { ...b.pad } };
}

/** Saved bindings merged over the defaults (unknown or broken entries fall back). Never throws. */
export function loadBindings(): Bindings {
  const b = cloneBindings(DEFAULT_BINDINGS);
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return b;
    const s = JSON.parse(raw) as Partial<Bindings>;
    for (const sc of ["solo", "left", "right"] as const) {
      const src = s.keys?.[sc];
      if (!src) continue;
      for (const a of KEY_ACTS) {
        const v = (src as Record<string, unknown>)[a];
        if (typeof v === "string" && v.length < 32 && !RESERVED_KEYS.includes(v)) b.keys[sc][a] = v;
      }
    }
    for (const a of PAD_ACTS) {
      const v = (s.pad as Record<string, unknown> | undefined)?.[a];
      if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 20 && !RESERVED_PAD.includes(v)) b.pad[a] = v;
    }
  } catch {
    /* defaults */
  }
  return b;
}

export function saveBindings(b: Bindings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* ignore */
  }
}

/**
 * Bind `code` to `act` in `scheme` and return the new bindings. A key already used by another action
 * swaps: that action takes this one's old key. The two 2-player halves are used at the same time, so
 * a clash across them swaps too. Returns null for a reserved key.
 */
export function bindKey(b: Bindings, scheme: KeyScheme, act: KeyAct, code: string): Bindings | null {
  if (RESERVED_KEYS.includes(code)) return null;
  const n = cloneBindings(b);
  const old = n.keys[scheme][act];
  const shared: KeyScheme[] = scheme === "solo" ? ["solo"] : ["left", "right"];
  for (const sc of shared) {
    for (const a of KEY_ACTS) {
      if ((sc === scheme && a === act) || n.keys[sc][a] !== code) continue;
      // Swap. In the other half, the old key may already be taken there: then it is left unbound.
      const taken = sc !== scheme && KEY_ACTS.some((x) => n.keys[sc][x] === old);
      n.keys[sc][a] = taken ? "" : old;
    }
  }
  n.keys[scheme][act] = code;
  return n;
}

/** Bind pad button `button` to `act` (swapping with whatever had it). Null for a reserved button. */
export function bindPad(b: Bindings, act: ButtonAct, button: number): Bindings | null {
  if (RESERVED_PAD.includes(button)) return null;
  const n = cloneBindings(b);
  const old = n.pad[act];
  for (const a of PAD_ACTS) if (a !== act && n.pad[a] === button) n.pad[a] = old;
  n.pad[act] = button;
  return n;
}

const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "BACK", "START", "L3", "R3", "D-UP", "D-DOWN", "D-LEFT", "D-RIGHT", "HOME"];

export function padName(button: number): string {
  return PAD_NAMES[button] ?? `B${button}`;
}

const KEY_NAMES: Record<string, string> = {
  Space: "SPACE",
  ShiftLeft: "L-SHIFT",
  ShiftRight: "R-SHIFT",
  ControlLeft: "L-CTRL",
  ControlRight: "R-CTRL",
  AltLeft: "L-ALT",
  AltRight: "R-ALT",
  ArrowUp: "UP",
  ArrowDown: "DOWN",
  ArrowLeft: "LEFT",
  ArrowRight: "RIGHT",
  Tab: "TAB",
  Backspace: "BACKSPACE",
  CapsLock: "CAPS",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

/** Short label for a KeyboardEvent.code: "KeyW" -> "W", "Numpad1" -> "NUM 1". Empty -> "-". */
export function keyName(code: string): string {
  if (!code) return "-";
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `NUM ${code.slice(6).toUpperCase()}`;
  return code.toUpperCase();
}

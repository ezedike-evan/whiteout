// Is this a phone or a tablet, and which touch controls did the player pick? Everything that behaves differently under
// a finger asks here.

const q = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);

/** A finger is the main way to point here. ?touch=1 or ?touch=0 decides by hand. */
export const PHONE = q.has("touch") ? q.get("touch") !== "0" : typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;

/** a: a button for everything. b: gestures on the right half. c: two buttons, the rest appears when it is ready. */
export type Layout = "a" | "b" | "c";
export const LAYOUTS: Array<{ id: Layout; name: string; about: string }> = [
  { id: "c", name: "Simple", about: "Two buttons. The rest slides in when it is ready." },
  { id: "a", name: "All buttons", about: "Every move has its own button." },
  { id: "b", name: "Gestures", about: "Tap to hit, hold for heavy, swipe to dodge." },
];

const KEY = "whiteout.touch";
const listeners = new Set<() => void>();
let layout: Layout = "c";
try {
  const v = localStorage.getItem(KEY);
  if (v === "a" || v === "b" || v === "c") layout = v;
} catch {
  /* storage blocked: the default it is */
}

export const touchLayout = () => layout;
export function setTouchLayout(next: Layout) {
  if (next === layout) return;
  layout = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* it lasts for this visit */
  }
  for (const fn of listeners) fn();
}
export const onTouchLayout = (fn: () => void) => void listeners.add(fn);

/** A short tick under the finger, where the phone can (and not before the first finished tap, which browsers refuse). */
export const buzz = (ms: number) => void (navigator.userActivation?.hasBeenActive !== false && navigator.vibrate?.(ms));

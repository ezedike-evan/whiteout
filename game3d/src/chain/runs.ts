// The last fight played in this browser, kept until the player puts it on record (or the next fight replaces it).
// Plain storage with no Sui code in it, so the fight page stays light.

import type { RunSetup } from "../sim/Replay";

export interface SavedRun {
  rules: number;
  setup: RunSetup;
  inputs: string;
  tier: number;
  result: "won" | "lost";
  /** Set once it is on chain. */
  recorded?: boolean;
}

const KEY = "whiteout.run";

export function saveRun(r: SavedRun | null) {
  try {
    if (r) localStorage.setItem(KEY, JSON.stringify(r));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked or full: this run just cannot be recorded */
  }
}

export function loadRun(): SavedRun | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedRun | null;
    return r && r.setup && typeof r.inputs === "string" ? r : null;
  } catch {
    return null;
  }
}

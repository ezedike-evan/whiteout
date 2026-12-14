// What the map page keeps while the player is away in a cave fight (a separate page load), and what the cave hands back.
// Stored in the tab's session storage, so a reload of the map on its own starts fresh, but leaving for a cave and
// coming back picks up exactly where the convoy was.

import type { Profile } from "../sim/Economy";
import type { OutpostsSnapshot } from "../sim/Outposts";

const KEY = "whiteout.campaign";
const RESULT = "whiteout.caveResult";

export interface CampaignState {
  seed: number;
  soldiers: number;
  truck: { x: number; z: number; yaw: number };
  outposts: OutpostsSnapshot;
  /** The cave the convoy is standing at (claimed) while the fight is on. */
  caveId: number | null;
  /** Resources gathered so far. */
  loot: number;
  /** Caves cleared so far. */
  cleared: number;
  /** The base (soldiers, loot, archer level) as it was when the convoy went in. */
  profile?: Profile;
}

export interface CaveResult {
  tier: number;
  result: "won" | "lost" | "retreat";
  kills: number;
  seconds: number;
  loot: number;
}

function read<T>(key: string): T | null {
  try {
    const v = sessionStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

export function saveCampaign(c: CampaignState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* storage blocked: the map starts fresh when it comes back */
  }
}

export const loadCampaign = () => read<CampaignState>(KEY);

/** The result the cave left behind, once (it is removed when taken). */
export function takeCaveResult(): CaveResult | null {
  const r = read<CaveResult>(RESULT);
  try {
    sessionStorage.removeItem(RESULT);
  } catch {
    /* ignore */
  }
  return r;
}

export function clearCampaign() {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(RESULT);
  } catch {
    /* ignore */
  }
}

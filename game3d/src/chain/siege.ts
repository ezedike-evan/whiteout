// What passes between the map and the fight for a named place. Plain storage with no Sui code, so the fight page stays
// light.

import { validSetup, type RunSetup } from "../sim/Replay";

export interface Siege {
  place: string;
  setup: RunSetup;
}

export interface SiegeRun {
  place: string;
  run: { rules: number; setup: RunSetup; inputs: string };
}

const SIEGE = "whiteout.siege";
const RUN = "whiteout.siegeRun";

function read<T>(store: () => Storage, key: string): T | null {
  try {
    return JSON.parse(store().getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(store: () => Storage, key: string, v: unknown) {
  try {
    if (v === null) store().removeItem(key);
    else store().setItem(key, JSON.stringify(v));
  } catch {
    /* storage blocked: the march is still on chain and can be fought again */
  }
}

export const saveSiege = (s: Siege) => write(() => sessionStorage, SIEGE, s);
export function loadSiege(): Siege | null {
  const s = read<Siege>(() => sessionStorage, SIEGE);
  return s && s.setup?.garrison && validSetup(s.setup) ? s : null;
}

/** A finished fight not yet reported. It outlives the tab, so a closed window does not throw a win away. */
export const saveSiegeRun = (place: string, run: SiegeRun["run"]) => write(() => localStorage, RUN, { place, run });
export const loadSiegeRun = () => read<SiegeRun>(() => localStorage, RUN);
export const clearSiegeRun = () => write(() => localStorage, RUN, null);

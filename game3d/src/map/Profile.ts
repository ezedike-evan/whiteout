// The player's base, kept in the browser (localStorage) so it survives closing the tab. `?noprofile` (and the test setup
// `?soldiers=N`) turns saving off and starts from a fresh base each time, so a check or a test never touches a real base.

import { newProfile, sanitize, type Profile } from "../sim/Economy";

const KEY = "whiteout.profile";

export const profileOff = (q: URLSearchParams = new URLSearchParams(location.search)) => q.has("noprofile") || q.has("soldiers");

export function loadProfile(q?: URLSearchParams): Profile {
  if (profileOff(q)) return newProfile();
  try {
    const v = localStorage.getItem(KEY);
    return v ? sanitize(JSON.parse(v)) : newProfile();
  } catch {
    return newProfile();
  }
}

export function saveProfile(p: Profile, q?: URLSearchParams) {
  if (profileOff(q)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: the base lasts until the tab closes */
  }
}

export function eraseProfile() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

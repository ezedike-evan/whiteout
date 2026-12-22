// What Jarvis remembers between visits, kept in the browser per account. The plan is to move this to MemWal; the two
// functions are all the rest of the game calls.

import type { Seen } from "../sim/Intel";

const key = (address: string) => `whiteout.intel.${address}`;

export function loadMemory(address: string): Seen[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(address)) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => s && typeof s.key === "string" && Number.isFinite(s.marches)).slice(0, 200) : [];
  } catch {
    return [];
  }
}

export function saveMemory(address: string, seen: Seen[]) {
  localStorage.setItem(key(address), JSON.stringify(seen.slice(0, 200)));
}

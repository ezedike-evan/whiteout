// A fight for a named place: the holder's troops (or the place's own guards) turned into enemy waves. Pure arithmetic,
// shared by the game and the server, so both build the same fight from the same numbers.

import type { CaveSpec } from "./CaveSpec";
import type { EnemyKind } from "./views";

/** The three kinds the fight itself plays: ranged, melee and heavy. Every warrior fights as one of them, at its power. */
export type Fighter = 0 | 1 | 2;
/** Warriors as the contract numbers them (0 to 12): name, the fight kind it plays as, and how many of the basic kind it is worth. */
export const WARRIORS: { name: string; as: Fighter; power: number }[] = [
  { name: "Archer", as: 0, power: 1 },
  { name: "Shieldbearer", as: 1, power: 1 },
  { name: "Brute", as: 2, power: 1 },
  { name: "Crossbowman", as: 0, power: 2 },
  { name: "Sled rider", as: 1, power: 1.5 },
  { name: "Medic", as: 1, power: 1 },
  { name: "Siege engineer", as: 2, power: 2 },
  { name: "Harpooner", as: 0, power: 1.5 },
  { name: "Sapper", as: 1, power: 1.5 },
  { name: "Ranger", as: 0, power: 1.5 },
  { name: "Standard bearer", as: 1, power: 2 },
  { name: "Scout", as: 1, power: 0.5 },
  { name: "Yeti guard", as: 2, power: 4 },
];
/** A garrison as the fight sees it: counts of ranged, melee and heavy, each warrior counted at its power. */
export function garrisonOf(counts: number[]): number[] {
  const out = [0, 0, 0];
  WARRIORS.forEach((w, k) => (out[w.as] += (counts[k] ?? 0) * w.power));
  return out.map((n) => Math.round(n));
}
/** How many archers an army fights as: the whole force at its power. */
export const soldiersOf = (force: number[]) => Math.round(force.reduce((n, c, k) => n + c * (WARRIORS[k]?.power ?? 0), 0));
/** Who defends a place nobody holds: archers, melee, brutes. */
export const GUARDS = [4, 8, 2];
/** The most enemies a siege puts on screen (about). A bigger garrison has each enemy stand for a squad. */
const MAX_ON_SCREEN = 40;
const WAVE = 10;
const MAX_GARRISON = 1_000_000;
const ENEMY: EnemyKind[] = ["archer", "imp", "brute"];

export function validGarrison(g: unknown): g is number[] {
  return Array.isArray(g) && g.length === 3 && g.every((n) => Number.isInteger(n) && n >= 0 && n <= MAX_GARRISON) && g.some((n) => n > 0);
}

export function siegeSpec(garrison: number[]): CaveSpec {
  const total = garrison[0] + garrison[1] + garrison[2];
  const squad = Math.max(1, Math.ceil(total / MAX_ON_SCREEN));
  const lines = garrison.map((n, k) => Array<EnemyKind>(Math.ceil(n / squad)).fill(ENEMY[k]));
  // Deal the kinds out in turn, so every wave is a mix.
  const all: EnemyKind[] = [];
  for (let i = 0; i < Math.max(...lines.map((l) => l.length)); i++) for (const line of [lines[1], lines[0], lines[2]]) if (i < line.length) all.push(line[i]);
  const waves: EnemyKind[][] = [];
  for (let i = 0; i < all.length; i += WAVE) waves.push(all.slice(i, i + WAVE));
  // Bigger squads hit and last harder, up to double.
  const mul = Math.min(2, 1 + (squad - 1) * 0.05);
  return { tier: 3, name: "The Garrison", waves, iceWave: -1, twist: "", boss: false, hpMul: mul, dmgMul: mul, loot: 0, siege: true };
}

/** Who dies, by warrior kind. Winning wipes the defenders out; losing kills as large a share of them as was brought down.
 *  `defenders` is the garrison by warrior kind as it stands on the chain (the fight plays it through `garrisonOf`). */
export function siegeLosses(force: number[], defenders: number[], won: boolean, kills: number) {
  const spec = siegeSpec(garrisonOf(defenders));
  const enemies = spec.waves.reduce((n, w) => n + w.length, 0);
  const share = won ? 1 : Math.min(1, kills / enemies);
  return {
    attacker: force.map((n) => (won ? Math.floor(n * 0.15) : Math.ceil(n * 0.5))),
    defender: defenders.map((n) => Math.floor(n * share)),
  };
}

/** The same march is always the same dice, so a player cannot shop for a kind seed. */
export async function siegeSeed(place: string, march: number) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${place}:${march}`));
  return new DataView(hash).getUint32(0);
}

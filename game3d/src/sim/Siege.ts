// A fight for a named place: the holder's troops (or the place's own guards) turned into enemy waves. Pure arithmetic,
// shared by the game and the server, so both build the same fight from the same numbers.

import type { CaveSpec } from "./CaveSpec";
import type { EnemyKind } from "./views";

/** Troop kinds as the contract numbers them. Cleaners never fight. */
export const TROOPS = ["archer", "melee", "brute", "cleaner"] as const;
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

/** Who dies. Winning wipes the defenders out; losing kills as large a share of them as was brought down. */
export function siegeLosses(force: number[], garrison: number[], won: boolean, kills: number) {
  const spec = siegeSpec(garrison);
  const enemies = spec.waves.reduce((n, w) => n + w.length, 0);
  const share = won ? 1 : Math.min(1, kills / enemies);
  return {
    attacker: force.map((n) => (won ? Math.floor(n * 0.15) : Math.ceil(n * 0.5))),
    defender: [0, 1, 2, 3].map((k) => (k < 3 ? Math.floor(garrison[k] * share) : 0)),
  };
}

/** The same march is always the same dice, so a player cannot shop for a kind seed. */
export async function siegeSeed(place: string, march: number) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${place}:${march}`));
  return new DataView(hash).getUint32(0);
}

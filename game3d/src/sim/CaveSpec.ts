// What is inside a cave of a given tier: how many waves, which enemies, how tough they are, whether a boss waits at the
// end, and what the fight pays. Pure data and arithmetic (no three.js, no clock, no random numbers), so the whole
// difficulty curve can be tested and tuned in one place.

import type { EnemyKind } from "./views";

export interface CaveSpec {
  tier: number;
  name: string;
  /** Waves in order. */
  waves: EnemyKind[][];
  /** The wave icicles rain through (0-based), or -1. */
  iceWave: number;
  /** What makes this cave its own, told at the mouth. Empty for the first. */
  twist: string;
  /** Not a cave: a fight for a named place (sim/Siege.ts). */
  siege?: boolean;
  /** A boss fight after the last wave (the twins of the final stage). */
  boss: boolean;
  /** Enemy health and damage multipliers (1 = the base game). */
  hpMul: number;
  dmgMul: number;
  /** Loot for clearing it. */
  loot: number;
}

/** Tier 1 (easy) to 5 (deadly): green, yellow, orange, red, violet. Shared by the cave on the map and the fight inside it. */
export const TIER_COLOR: readonly number[] = [0x6fe39a, 0xf5d95c, 0xf5983f, 0xec4f58, 0xb866f0];

const I: EnemyKind = "imp";
const A: EnemyKind = "archer";
const B: EnemyKind = "brute";
/** A Cinder (bursts). */
const C: EnemyKind = "bomber";

const NAMES = ["Frost Den", "Cold Hollow", "Ember Pit", "Red Maw", "The Deep"];

// Each cave past the first has something of its own: ice from the roof, then Cinders, then both.
const ICE_WAVE = [-1, 1, -1, 3, 3];
const TWIST = ["", "ICE FALLS FROM THE ROOF", "CINDERS BURN HERE", "FIRE AND FALLING ICE", "NOTHING COMES BACK UP"];

/** Tier 1 (easy) to 5 (deadly). Anything outside is clamped. */
export function caveSpec(tier: number): CaveSpec {
  const t = Math.min(5, Math.max(1, Math.round(tier)));
  const waves: EnemyKind[][] = [
    [I, I, I, I],
    [I, I, A, I, A],
    [B, C, A, C, I, A],
    [I, A, I, C, A, B, I, C, I, A],
    [I, A, C, I, A, B, C, A, I, B, C],
  ];
  // Tier t has the first t waves, so every tier up to 4 is the one below it plus one more wave.
  const list = waves.slice(0, t);
  const hpMul = [1, 1.15, 1.3, 1.5, 1.8][t - 1];
  const dmgMul = [1, 1, 1.1, 1.2, 1.35][t - 1];
  return { tier: t, name: NAMES[t - 1], waves: list, iceWave: ICE_WAVE[t - 1], twist: TWIST[t - 1], boss: t === 5, hpMul, dmgMul, loot: [40, 80, 140, 220, 400][t - 1] };
}

/** Enemies in the whole cave (not counting the boss's own summons). */
export function caveEnemyCount(spec: CaveSpec): number {
  return spec.waves.reduce((n, w) => n + w.length, 0);
}

/** A rough measure of how much fight there is: total enemy health, scaled, plus the boss. Used to check the curve rises. */
export function caveThreat(spec: CaveSpec): number {
  const hp: Record<EnemyKind, number> = { imp: 30, archer: 26, brute: 150, bomber: 20, boss: 820 };
  let total = 0;
  for (const w of spec.waves) for (const k of w) total += hp[k];
  if (spec.boss) total += 2 * 820;
  return total * spec.hpMul * spec.dmgMul;
}

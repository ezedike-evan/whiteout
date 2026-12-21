// Scouting: the tower's map table. Jarvis plans a trip (which cave tier, how many soldiers, what the odds are) and the trip runs by the
// clock: out of the gate, in the cave, back. Pure functions, no three.js, no Math.random: the same state and the same seed always give the
// same plan and the same result.
//
// The planner is RULE-BASED for now. It is written so a language model can take the seat later: `Planner` is a function from a state to a
// mission (or null), and everything that sends trips takes the planner as a parameter (see `autoPlan` and BaseModel).
//
// Everything about a trip is kept in the browser Profile like the rest of the base. It is client-side and the player can edit it. The
// server must judge anything of real value that comes of it (gold, cash) before it counts for more than play.

import { archerStats, ECON, MORALE_MUL, moraleOf, awayOf, homeOf, stockNow, tickStock, type Profile, type ScoutRun } from "./Economy";
import { buffsOf } from "./Commander";

/** What the planner is told. All plain numbers, so a language model can be given the same thing as text. */
export interface PlanState {
  /** Soldiers at home (not out scouting). */
  soldiersHome: number;
  level: number;
  /** The Commander's power (0 to 3), or null. */
  power: number | null;
  /** The tavern's supplies now (0 to 100). */
  stock: number;
  cash: number;
  gold: number;
  trucks: number;
}

/** A plan: the cave tier, how many soldiers, the odds, why, and how long the trip takes (seconds). */
export interface Mission {
  tier: 1 | 2;
  troops: number;
  winChance: number;
  reason: string;
  eta: number;
}

/** The seat a language model can take: look at the state, suggest a trip or none. */
export type Planner = (state: PlanState) => Mission | null;

/** Enemy strength of a tier-1 and a tier-2 cave, in the planner's units (a soldier's arrows at level 1 are worth 1). */
export const NEED = [8, 16] as const;
export const MIN_TROOPS = 6;
/** Odds the planner aims for, the least it will take, and what makes the tier 2 detour worth it. */
export const GOAL_CHANCE = 0.75;
export const FLOOR_CHANCE = 0.5;
export const TIER2_CHANCE = 0.6;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The chance that `troops` soldiers clear a cave of this tier. Morale multiplies their power. */
export function winChance(s: Pick<PlanState, "level" | "power" | "stock">, tier: 1 | 2, troops: number): number {
  const a = archerStats(s.level, s.power, moraleOf(s.stock).mood);
  const power = (troops * a.damageMul) / a.cooldownMul;
  const r = power / NEED[tier - 1];
  return clamp(0.5 + 0.45 * Math.tanh(1.6 * (r - 1)), 0.05, 0.95);
}

/** The most that can be sent: half of those at home, never leaving fewer than ECON.minSoldiers, in pairs. */
export function maxTroops(home: number): number {
  const m = Math.min(Math.floor(home / 2), home - ECON.minSoldiers);
  return Math.max(0, m - (m % 2));
}

/** The smallest party (pairs, at least MIN_TROOPS) that gets GOAL_CHANCE at this tier, or the biggest allowed if none does. */
function party(s: PlanState, tier: 1 | 2): { troops: number; chance: number } | null {
  const most = maxTroops(s.soldiersHome);
  if (most < MIN_TROOPS) return null;
  let best = MIN_TROOPS;
  for (let n = MIN_TROOPS; n <= most; n += 2) {
    best = n;
    if (winChance(s, tier, n) >= GOAL_CHANCE) break;
  }
  return { troops: best, chance: winChance(s, tier, best) };
}

const eta = ECON.scoutMs / 1000;

/** Jarvis, the rule-based planner. */
export const planMission: Planner = (s) => {
  const one = party(s, 1);
  const two = party(s, 2);
  const low = s.stock < 40;
  if (!low && s.cash < 100 && two && two.chance >= TIER2_CHANCE)
    return { tier: 2, troops: two.troops, winChance: two.chance, eta, reason: "Cash is running low, and your scouts are strong enough for a tier 2 cave, which pays about twice the cash." };
  if (!one || one.chance < FLOOR_CHANCE) return null;
  return {
    tier: 1,
    troops: one.troops,
    winChance: one.chance,
    eta,
    reason: low ? "The tavern is running low, and tier 1 caves are the safest place to find more supplies." : "A tier 1 cave is the safest trip for your scouts, and what they bring back keeps the tavern stocked.",
  };
};

/** Why there is no plan, in a plain sentence. */
export function whyNot(s: PlanState): string {
  if (maxTroops(s.soldiersHome) < MIN_TROOPS) return "Jarvis needs more troops at home first: he will not send fewer than 6, or leave fewer than 10 behind.";
  return "Jarvis needs more troops first: the cave would be too dangerous for the ones he can spare.";
}

/** The state of a profile at `now`, as the planner sees it. */
export function planState(p: Profile, now: number): PlanState {
  return { soldiersHome: homeOf(p), level: p.level, power: p.commander?.power ?? null, stock: stockNow(p, now), cash: p.cash, gold: p.loot, trucks: p.trucks };
}

/** When a hands-off Jarvis sends a trip: nobody is out, supplies or cash are low, and the plan is a good bet. */
export const AUTO = { stockBelow: 30, cashBelow: 60, chance: 0.7 };
export function autoPlan(p: Profile, now: number, planner: Planner = planMission): Mission | null {
  if (!p.jarvisAuto || p.mission) return null;
  const s = planState(p, now);
  if (!(s.stock < AUTO.stockBelow || s.cash < AUTO.cashBelow)) return null;
  const m = planner(s);
  return m && m.winChance >= AUTO.chance ? m : null;
}

// ---------------------------------------------------------------- the trip

/** A small seeded dice (mulberry32): the same seed gives the same numbers on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Outcome {
  won: boolean;
  gold: number;
  cash: number;
  stock: number;
  lost: number;
}

/** How a trip ends. A win brings gold (scaled by the Commander's lootMul), cash, supplies and few losses; a loss costs a quarter of the party. */
export function resolve(run: Pick<ScoutRun, "tier" | "troops" | "winChance">, seed: number, lootMul = 1): Outcome {
  const won = rng(seed)() < run.winChance;
  const t = run.tier - 1;
  if (!won) return { won, gold: 0, cash: 0, stock: 0, lost: Math.min(run.troops, Math.max(1, Math.round(run.troops * ECON.loseLoss))) };
  return {
    won,
    gold: Math.round(ECON.scoutGold[t] * lootMul),
    cash: ECON.scoutCash[t],
    stock: ECON.scoutStock,
    lost: Math.max(0, Math.round(run.troops * (ECON.winLoss[t] ?? 0))),
  };
}

/** Send a planned trip now. The seed comes from the caller (the clock or a test), never from Math.random at resolution time. */
export function sendMission(p: Profile, m: Mission, now: number, seed: number, auto = false): boolean {
  if (p.mission) return false;
  if (m.troops > maxTroops(homeOf(p)) || m.troops < 1) return false;
  p.mission = { tier: m.tier, troops: m.troops, winChance: m.winChance, start: now, seed: seed >>> 0, ...(auto ? { auto: true } : {}) };
  return true;
}

/** Where a trip is by the clock. */
export type Leg = "out" | "away" | "back" | "done";
export function legOf(run: ScoutRun, now: number): { leg: Leg; t: number; frac: number } {
  const t = Math.max(0, now - run.start);
  const frac = clamp(t / ECON.scoutMs, 0, 1);
  const leg: Leg = t < ECON.scoutOutMs ? "out" : t < ECON.scoutOutMs + ECON.scoutAwayMs ? "away" : t < ECON.scoutMs ? "back" : "done";
  return { leg, t, frac };
}
export const missionLeft = (run: ScoutRun, now: number) => Math.max(0, run.start + ECON.scoutMs - now);

/** If the trip has run its time, apply its result to the profile once and clear it. Returns what happened, or null. */
export function finishMission(p: Profile, now: number): (Outcome & { run: ScoutRun }) | null {
  const run = p.mission;
  if (!run || missionLeft(run, now) > 0) return null;
  tickStock(p, now);
  const o = resolve(run, run.seed, buffsOf(p.commander?.power).lootMul);
  p.mission = null;
  p.soldiers = Math.max(0, p.soldiers - o.lost);
  p.lost += o.lost;
  p.loot += o.gold;
  p.cash += o.cash;
  p.earned += o.gold;
  p.stock = Math.min(ECON.stockMax, p.stock + o.stock);
  return { ...o, run };
}

/** The sentence that says how a trip went. */
export function tripText(o: Outcome): string {
  const lost = `${o.lost} troop${o.lost === 1 ? "" : "s"}`;
  if (o.won) return `The scouts are back: +${o.gold} gold, +${o.cash} cash, tavern restocked.${o.lost ? ` They lost ${lost}.` : ""}`;
  return `The scouts came back with nothing and lost ${lost}.`;
}

export { MORALE_MUL, awayOf };

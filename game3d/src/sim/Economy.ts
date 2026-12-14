// What the base is for (M10): loot comes in from caves and is spent on more soldiers and better archers; soldiers are lost in
// fights. Pure functions on a plain Profile, so every number here is easy to test and nothing depends on the browser.

import { buffsOf, POWERS, type YetiProof } from "./Commander";

export const ECON = {
  startSoldiers: 30,
  /** A fight never takes the convoy below this many soldiers (the barracks keeps one truck's worth at home). */
  minSoldiers: 10,
  maxSoldiers: 200,
  /** Soldiers per recruitment, and what it costs. */
  recruitBatch: 10,
  recruitCost: 60,
  maxLevel: 5,
  /** Loot to go from level L to L+1 is levelCost[L-1]. */
  levelCost: [100, 200, 400, 800],
  /** Per level above 1: arrows hit this much harder, and fly this much sooner. */
  damagePerLevel: 0.3,
  cooldownPerLevel: 0.06,
  /** Share of the convoy's soldiers lost in a won fight, by tier; and in a lost fight. A retreat costs none. */
  winLoss: [0, 0.03, 0.05, 0.08, 0.12],
  loseLoss: 0.25,
  /** How many past fights the vault remembers. */
  logSize: 5,
} as const;

export interface LogEntry {
  tier: number;
  result: "won" | "lost" | "retreat";
  loot: number;
  lost: number;
}

export interface Profile {
  v: 1;
  /** Loot in the vault. */
  loot: number;
  soldiers: number;
  /** Archer level, 1 to ECON.maxLevel. */
  level: number;
  cleared: number;
  /** Loot ever earned, and soldiers ever lost. */
  earned: number;
  lost: number;
  log: LogEntry[];
  /** The Commander leading the convoy, copied from the chain (`net` says which), or null. `yeti` when it is a Mystic Yeti. */
  commander: { number: number; power: number; net: string; yeti?: YetiProof } | null;
}

export function newProfile(): Profile {
  return { v: 1, loot: 0, soldiers: ECON.startSoldiers, level: 1, cleared: 0, earned: 0, lost: 0, log: [], commander: null };
}

/** Trucks for this many soldiers (one per ten). */
export const trucksFor = (soldiers: number) => Math.max(1, Math.ceil(soldiers / 10));

/** What a level (and a Commander's power, if any) means for the archers. */
export function archerStats(level: number, power?: number | null) {
  const l = Math.max(1, Math.min(ECON.maxLevel, Math.floor(level)));
  const b = buffsOf(power);
  return { level: l, damageMul: (1 + ECON.damagePerLevel * (l - 1)) * b.damageMul, cooldownMul: (1 - ECON.cooldownPerLevel * (l - 1)) * b.cooldownMul };
}

/** Loot to reach the next archer level, or null at the top. */
export const upgradeCost = (level: number): number | null => (level >= ECON.maxLevel ? null : ECON.levelCost[level - 1]);

export type Spend = { ok: true } | { ok: false; reason: "poor" | "max"; need: number };

/** Spend loot on the next archer level. */
export function upgrade(p: Profile): Spend {
  const cost = upgradeCost(p.level);
  if (cost === null) return { ok: false, reason: "max", need: 0 };
  if (p.loot < cost) return { ok: false, reason: "poor", need: cost - p.loot };
  p.loot -= cost;
  p.level++;
  return { ok: true };
}

/** Spend loot on ECON.recruitBatch more soldiers. */
export function recruit(p: Profile): Spend {
  if (p.soldiers + ECON.recruitBatch > ECON.maxSoldiers) return { ok: false, reason: "max", need: 0 };
  if (p.loot < ECON.recruitCost) return { ok: false, reason: "poor", need: ECON.recruitCost - p.loot };
  p.loot -= ECON.recruitCost;
  p.soldiers += ECON.recruitBatch;
  return { ok: true };
}

/** Soldiers lost in a fight of this tier and result. Never takes the convoy below the minimum. */
export function casualties(soldiers: number, tier: number, result: "won" | "lost" | "retreat"): number {
  const rate = result === "won" ? (ECON.winLoss[Math.max(1, Math.min(5, tier)) - 1] ?? 0) : result === "lost" ? ECON.loseLoss : 0;
  const want = Math.round(soldiers * rate);
  return Math.max(0, Math.min(want, soldiers - ECON.minSoldiers));
}

/** Put the result of a fight into the profile: loot for a win, soldiers lost, a line in the vault's log. */
export function applyResult(p: Profile, r: { tier: number; result: "won" | "lost" | "retreat"; loot: number }): LogEntry {
  const b = buffsOf(p.commander?.power);
  const lost = Math.round(casualties(p.soldiers, r.tier, r.result) * b.lossMul);
  const loot = r.result === "won" ? Math.round(r.loot * b.lootMul) : 0;
  p.soldiers -= lost;
  p.lost += lost;
  p.loot += loot;
  p.earned += loot;
  if (r.result === "won") p.cleared++;
  const e: LogEntry = { tier: r.tier, result: r.result, loot, lost };
  p.log = [e, ...p.log].slice(0, ECON.logSize);
  return e;
}

/** Make anything read from storage safe to use. */
export function sanitize(x: unknown): Profile {
  const d = newProfile();
  if (!x || typeof x !== "object") return d;
  const o = x as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : dflt);
  const log = Array.isArray(o.log)
    ? o.log
        .filter((e: any) => e && typeof e.tier === "number" && (e.result === "won" || e.result === "lost" || e.result === "retreat"))
        .slice(0, ECON.logSize)
        .map((e: any) => ({ tier: num(e.tier, 1, 5, 1), result: e.result, loot: num(e.loot, 0, 1e9, 0), lost: num(e.lost, 0, 1e9, 0) }))
    : [];
  return {
    v: 1,
    loot: num(o.loot, 0, 1e9, d.loot),
    soldiers: num(o.soldiers, 0, ECON.maxSoldiers, d.soldiers),
    level: num(o.level, 1, ECON.maxLevel, 1),
    cleared: num(o.cleared, 0, 1e9, 0),
    earned: num(o.earned, 0, 1e9, 0),
    lost: num(o.lost, 0, 1e9, 0),
    log,
    commander: commanderFrom(o.commander),
  };
}

function commanderFrom(x: unknown): Profile["commander"] {
  const c = x as Profile["commander"];
  if (!c || !Number.isInteger(c.number) || c.number <= 0 || !Number.isInteger(c.power) || !POWERS[c.power] || typeof c.net !== "string") return null;
  const y = c.yeti;
  const yeti = y && typeof y.id === "string" && typeof y.wallet === "string" && typeof y.signature === "string" ? { yeti: { id: y.id, wallet: y.wallet, signature: y.signature } } : {};
  return { number: c.number, power: c.power, net: c.net, ...yeti };
}

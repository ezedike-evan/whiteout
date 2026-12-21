// What the base is for (M10): loot comes in from caves and is spent on more soldiers and better archers; soldiers are lost in
// fights. Pure functions on a plain Profile, so every number here is easy to test and nothing depends on the browser.

import { buffsOf, POWERS, type YetiProof } from "./Commander";

export const ECON = {
  startSoldiers: 30,
  /** A fight never takes the convoy below this many soldiers (the barracks keeps one truck's worth at home). */
  minSoldiers: 10,
  maxSoldiers: 200,
  /** Soldiers per training batch, and what it costs (gold). */
  recruitBatch: 10,
  recruitCost: 60,
  /** How long one batch trains. It runs by the clock, so it finishes even while the game is closed. */
  batchMs: 3 * 60 * 1000,
  /** Cash a won fight brings per gold of loot, and gems by cave tier (tiers 1 to 5). Cash and gems are not scaled by Commander powers. */
  cashPerGold: 0.5,
  gemsByTier: [0, 0, 1, 2, 4],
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
  /** Battle trucks: each carries ten soldiers out on the map. The factory builds one at a time, by the clock, for gold AND cash. */
  maxTrucks: 20,
  truckSoldiers: 10,
  truckGold: 120,
  truckCash: 40,
  truckMs: 90_000,
  /** The tavern's supplies, 0 to stockMax. 30 soldiers empty a full tavern in 30 minutes (so 200 soldiers do it in 4.5 minutes). */
  stockMax: 100,
  stockStart: 60,
  stockMinutesPer30: 30,
  /** Time the game was closed counts for at most this much of the drain, so coming back after a day does not wreck the player. */
  offlineCapMs: 30 * 60 * 1000,
  /** Below this the soldiers are thirsty, at zero they are unhappy. */
  thirstyBelow: 25,
  /** Scouting trips (tier 1 or 2), by the clock: out of the gate, in the cave, back. Gold and cash by tier, supplies on a win. */
  scoutOutMs: 15_000,
  scoutAwayMs: 90_000,
  scoutBackMs: 15_000,
  scoutMs: 120_000,
  scoutGold: [20, 45],
  scoutCash: [10, 22],
  scoutStock: 30,
} as const;

/** What the tavern's supplies are called. The one place to rename them (a placeholder for now). */
export const SUPPLY_NAME = "cider apples";

export interface LogEntry {
  tier: number;
  result: "won" | "lost" | "retreat";
  loot: number;
  lost: number;
  cash?: number;
  gems?: number;
}

/** A batch of archers in training: when it started (ms since 1970). One lane for now; more soldier types get their own. */
export interface Batch {
  start: number;
}

/** A truck on the factory's line, like a batch: when it started (ms since 1970). One at a time. */
export interface TruckJob {
  start: number;
}

/**
 * A scouting trip that is out. Client-side only, like the rest of the Profile: it is in the browser and the player can edit it. Anything
 * of real value that comes of it must be judged by the server later.
 */
export interface ScoutRun {
  tier: 1 | 2;
  troops: number;
  winChance: number;
  /** When it left (ms since 1970). */
  start: number;
  /** The dice for the result, kept so it comes out the same after a reload. */
  seed: number;
  /** Sent by Jarvis on his own. */
  auto?: boolean;
}

export interface Profile {
  v: 1;
  /** Gold in the vault (called loot in the code and in older saves). */
  loot: number;
  /** The vault's other banks. */
  cash: number;
  gems: number;
  /** The archers now in the training ground, if any. */
  batch: Batch | null;
  /** Soldiers in the whole army, at home or away. */
  soldiers: number;
  /** Battle trucks the player owns (each carries ten soldiers out on the map), and the one being built, if any. */
  trucks: number;
  truck: TruckJob | null;
  /** The tavern's supplies (0 to ECON.stockMax) as they were at `stockAt` (ms since 1970); see stockNow. */
  stock: number;
  stockAt: number;
  /** The scouting trip that is out, if any, and whether Jarvis may send trips on his own. */
  mission: ScoutRun | null;
  jarvisAuto: boolean;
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
  return {
    v: 1, loot: 0, cash: 0, gems: 0, batch: null, soldiers: ECON.startSoldiers, trucks: trucksFor(ECON.startSoldiers), truck: null,
    stock: ECON.stockStart, stockAt: Date.now(), mission: null, jarvisAuto: false, level: 1, cleared: 0, earned: 0, lost: 0, log: [], commander: null,
  };
}

/** Trucks for this many soldiers (one per ten). What a save from before the factory gets, and what a test setup (?soldiers=N) gets. */
export function trucksFor(soldiers: number): number {
  return Math.max(1, Math.min(ECON.maxTrucks, Math.ceil(soldiers / ECON.truckSoldiers)));
}

// ---------------------------------------------------------------- who is where: at home, in a truck, waiting, away scouting

/** Soldiers out scouting right now. */
export const awayOf = (p: Profile) => (p.mission ? Math.min(p.mission.troops, p.soldiers) : 0);
/** Soldiers at home (not out scouting). */
export const homeOf = (p: Profile) => Math.max(0, p.soldiers - awayOf(p));
/** Soldiers the convoy carries out on the map: at most ten for every truck. */
export const deployedOf = (p: Profile) => Math.min(homeOf(p), p.trucks * ECON.truckSoldiers);
/** Soldiers at home with no truck to ride in. They wait in the ranks on the parade ground. */
export const waitingOf = (p: Profile) => homeOf(p) - deployedOf(p);

/**
 * How the soldiers feel, from the tavern's supplies: 0 fine, 1 thirsty (arrows hit x0.95), 2 unhappy (x0.85). The number (the mood) is what
 * a cave fight and its replay are given, so both play the same fight.
 */
export const MORALE_MUL = [1, 0.95, 0.85] as const;
export const MORALE_NAME = ["fine", "thirsty", "unhappy"] as const;
export type Mood = 0 | 1 | 2;
export function moraleOf(stock: number): { mood: Mood; mul: number; name: (typeof MORALE_NAME)[number] } {
  const mood: Mood = stock <= 0 ? 2 : stock < ECON.thirstyBelow ? 1 : 0;
  return { mood, mul: MORALE_MUL[mood], name: MORALE_NAME[mood] };
}

/** What a level, a Commander's power (if any) and the soldiers' mood (0 fine, 1 thirsty, 2 unhappy) mean for the archers. */
export function archerStats(level: number, power?: number | null, mood: number = 0) {
  const l = Math.max(1, Math.min(ECON.maxLevel, Math.floor(level)));
  const b = buffsOf(power);
  const m = MORALE_MUL[mood as Mood] ?? 1;
  return { level: l, damageMul: (1 + ECON.damagePerLevel * (l - 1)) * b.damageMul * m, cooldownMul: (1 - ECON.cooldownPerLevel * (l - 1)) * b.cooldownMul };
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

export type Train = { ok: true } | { ok: false; reason: "poor" | "max" | "busy"; need: number };

/** Soldiers that will be in the base once the batch in training (if any) is done. */
export const soldiersSoon = (p: Profile) => p.soldiers + (p.batch ? ECON.recruitBatch : 0);

/** Start training ECON.recruitBatch archers for ECON.recruitCost gold. One batch at a time. */
export function startBatch(p: Profile, now: number): Train {
  if (p.batch) return { ok: false, reason: "busy", need: 0 };
  if (p.soldiers + ECON.recruitBatch > ECON.maxSoldiers) return { ok: false, reason: "max", need: 0 };
  if (p.loot < ECON.recruitCost) return { ok: false, reason: "poor", need: ECON.recruitCost - p.loot };
  p.loot -= ECON.recruitCost;
  p.batch = { start: now };
  return { ok: true };
}

/** Milliseconds left on the batch (0 when it is done or there is none). */
export const batchLeft = (p: Profile, now: number) => (p.batch ? Math.max(0, p.batch.start + ECON.batchMs - now) : 0);

/** Fraction of the batch done, 0 to 1. */
export const batchDone = (p: Profile, now: number) => (p.batch ? Math.min(1, Math.max(0, (now - p.batch.start) / ECON.batchMs)) : 0);

/** If the batch has finished, the trained soldiers join the base. Returns how many joined. */
export function collectBatch(p: Profile, now: number): number {
  if (!p.batch || batchLeft(p, now) > 0) return 0;
  const n = Math.min(ECON.recruitBatch, ECON.maxSoldiers - p.soldiers);
  p.soldiers += n;
  p.batch = null;
  return n;
}

// ---------------------------------------------------------------- the factory: one battle truck at a time

export type TruckSpend = { ok: true } | { ok: false; reason: "poor" | "max" | "busy"; need: number; needCash: number };

/** Start building a truck for ECON.truckGold gold and ECON.truckCash cash. One at a time; at most ECON.maxTrucks. Says what is missing. */
export function startTruck(p: Profile, now: number): TruckSpend {
  if (p.truck) return { ok: false, reason: "busy", need: 0, needCash: 0 };
  if (p.trucks >= ECON.maxTrucks) return { ok: false, reason: "max", need: 0, needCash: 0 };
  const need = Math.max(0, ECON.truckGold - p.loot);
  const needCash = Math.max(0, ECON.truckCash - p.cash);
  if (need > 0 || needCash > 0) return { ok: false, reason: "poor", need, needCash };
  p.loot -= ECON.truckGold;
  p.cash -= ECON.truckCash;
  p.truck = { start: now };
  return { ok: true };
}
export const truckLeft = (p: Profile, now: number) => (p.truck ? Math.max(0, p.truck.start + ECON.truckMs - now) : 0);
export const truckDone = (p: Profile, now: number) => (p.truck ? Math.min(1, Math.max(0, (now - p.truck.start) / ECON.truckMs)) : 0);
/** If the truck is built it joins the convoy's garage. Returns how many joined (0 or 1). */
export function collectTruck(p: Profile, now: number): number {
  if (!p.truck || truckLeft(p, now) > 0) return 0;
  p.truck = null;
  if (p.trucks >= ECON.maxTrucks) return 0;
  p.trucks += 1;
  return 1;
}

// ---------------------------------------------------------------- the tavern's supplies

/** Supplies used per minute by this many soldiers. */
export const stockDrainPerMin = (soldiers: number) => ((soldiers / 30) * ECON.stockMax) / ECON.stockMinutesPer30;

/** The supplies at `now`: what was left at `stockAt`, less what the soldiers drank since (never more than ECON.offlineCapMs of it). */
export function stockNow(p: Profile, now: number): number {
  const ms = Math.min(ECON.offlineCapMs, Math.max(0, now - p.stockAt));
  return Math.max(0, Math.min(ECON.stockMax, p.stock - (stockDrainPerMin(p.soldiers) * ms) / 60000));
}
/** Bring the stored supplies up to `now`. */
export function tickStock(p: Profile, now: number) {
  p.stock = stockNow(p, now);
  p.stockAt = now;
}

/** Soldiers lost in a fight of this tier and result. Never takes the convoy below the minimum. */
export function casualties(soldiers: number, tier: number, result: "won" | "lost" | "retreat"): number {
  const rate = result === "won" ? (ECON.winLoss[Math.max(1, Math.min(5, tier)) - 1] ?? 0) : result === "lost" ? ECON.loseLoss : 0;
  const want = Math.round(soldiers * rate);
  return Math.max(0, Math.min(want, soldiers - ECON.minSoldiers));
}

/** Put the result of a fight into the profile: loot for a win, soldiers lost, a line in the vault's log. */
export function applyResult(p: Profile, r: { tier: number; result: "won" | "lost" | "retreat"; loot: number; deployed?: number }): LogEntry {
  const b = buffsOf(p.commander?.power);
  // The losses come out of the soldiers who fought (the convoy), and the army's total goes down by as many.
  const fought = Math.min(p.soldiers, r.deployed ?? deployedOf(p));
  const lost = Math.min(p.soldiers, Math.round(casualties(fought, r.tier, r.result) * b.lossMul));
  const loot = r.result === "won" ? Math.round(r.loot * b.lootMul) : 0;
  const won = r.result === "won";
  const cash = won ? Math.round(r.loot * ECON.cashPerGold) : 0;
  const gems = won ? (ECON.gemsByTier[Math.max(1, Math.min(5, r.tier)) - 1] ?? 0) : 0;
  p.soldiers -= lost;
  p.lost += lost;
  p.loot += loot;
  p.cash += cash;
  p.gems += gems;
  p.earned += loot;
  if (won) p.cleared++;
  const e: LogEntry = { tier: r.tier, result: r.result, loot, lost, cash, gems };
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
        .map((e: any) => ({ tier: num(e.tier, 1, 5, 1), result: e.result, loot: num(e.loot, 0, 1e9, 0), lost: num(e.lost, 0, 1e9, 0), cash: num(e.cash, 0, 1e9, 0), gems: num(e.gems, 0, 1e9, 0) }))
    : [];
  const soldiers = num(o.soldiers, 0, ECON.maxSoldiers, d.soldiers);
  const now = Date.now();
  const stockAt = typeof o.stockAt === "number" && Number.isFinite(o.stockAt) && o.stockAt > 0 ? Math.min(o.stockAt, now) : now;
  return {
    v: 1,
    loot: num(o.loot, 0, 1e9, d.loot),
    cash: num(o.cash, 0, 1e9, 0),
    gems: num(o.gems, 0, 1e9, 0),
    batch: batchFrom(o.batch),
    soldiers,
    // A save from before the factory had one truck for every ten soldiers.
    trucks: num(o.trucks, 1, ECON.maxTrucks, trucksFor(soldiers)),
    truck: batchFrom(o.truck),
    stock: typeof o.stock === "number" && Number.isFinite(o.stock) ? Math.max(0, Math.min(ECON.stockMax, o.stock)) : ECON.stockStart,
    stockAt,
    mission: missionFrom(o.mission, soldiers),
    jarvisAuto: o.jarvisAuto === true,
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

function missionFrom(x: unknown, soldiers: number): ScoutRun | null {
  const m = x as ScoutRun | null;
  if (!m || (m.tier !== 1 && m.tier !== 2) || !Number.isFinite(m.troops) || m.troops < 1 || !Number.isFinite(m.start) || m.start <= 0 || !Number.isFinite(m.seed)) return null;
  const chance = Number.isFinite(m.winChance) ? Math.max(0, Math.min(1, m.winChance)) : 0.5;
  return { tier: m.tier, troops: Math.min(Math.floor(m.troops), soldiers), winChance: chance, start: Math.min(m.start, Date.now()), seed: m.seed >>> 0, ...(m.auto ? { auto: true } : {}) };
}

function batchFrom(x: unknown): Batch | null {
  const b = x as Batch | null;
  // A start in the future (a wrong clock) would freeze the batch, so it is clamped to now.
  return b && typeof b.start === "number" && Number.isFinite(b.start) && b.start > 0 ? { start: Math.min(b.start, Date.now()) } : null;
}

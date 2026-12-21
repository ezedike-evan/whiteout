// What the base's scenes read: a thin adapter on the real Profile (sim/Economy.ts). Gold, cash, gems, level, soldiers, the Commander and
// the log of fights are the player's own numbers; the archers in training run by the clock (Date.now), so a batch finishes even while the
// game is closed. The one thing that is only here is the graduates' walk (down the firing line, up the lift, onto the parade ground),
// which is a picture of soldiers who are already counted in the profile.

import {
  awayOf, batchDone, batchLeft, collectBatch, collectTruck, deployedOf, ECON, homeOf, moraleOf, startBatch, startTruck, stockDrainPerMin, stockNow, tickStock,
  truckDone, truckLeft, upgrade, upgradeCost, waitingOf, type LogEntry, type Profile,
} from "../../sim/Economy";
import { autoPlan, finishMission, legOf, maxTroops, missionLeft, planMission, planState, sendMission, tripText, whyNot, type Mission, type Planner } from "../../sim/Scouting";
import { gradRoute, routeLength, WALK } from "./layout";

export const BATCH = ECON.recruitBatch;
export const MAX_SOLDIERS = ECON.maxSoldiers;
export const MAX_BAYS = 10;
export { maxTroops };

/** Banks of the vault: three are in use, two doors wait for resources the caves will drop later. */
export const BANKS = [
  { id: "gold", name: "Gold", locked: false },
  { id: "cash", name: "Cash", locked: false },
  { id: "gems", name: "Gems", locked: false },
  { id: "x1", name: "Bank 4", locked: true },
  { id: "x2", name: "Bank 5", locked: true },
] as const;

export const LANES = [
  { id: "archers", name: "Archers", locked: false },
  { id: "bombers", name: "Bombers", locked: true },
  { id: "shield", name: "Shield wall", locked: true },
  { id: "scouts", name: "Frost scouts", locked: true },
] as const;

export const fmtTime = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
export const num = (n: number) => Math.round(n).toLocaleString("en-US");

/** The numbers the rooms are built from. A copy, so the scenes can compare it with the last one and rebuild only what changed. */
export interface Snap {
  gold: number;
  cash: number;
  gems: number;
  level: number;
  soldiers: number;
  /** Power (0 to 3) of the Commander in the hall, or null when the hall is empty. */
  commander: number | null;
  cleared: number;
  log: LogEntry[];
  /** The tavern's supplies (rounded), and the soldiers out scouting. */
  stock: number;
  away: number;
}

export type GradState = "wait" | "walk" | "rise" | "exit" | "march";
export interface Grad {
  id: number;
  n: number;
  st: GradState;
  /** Seconds in this phase. */
  t: number;
  /** The parade slots the troops are walking to. */
  slot0: number;
  /** Total march time (depends on how far the slots are). */
  march: number;
}
export const GRAD_TIME = { walk: 3.4, rise: 3.2, exit: 2.4 };

/** A truck that was just built: it drives out of the factory's tunnel (for `t` < 0 it is still under ground), then rolls in at the gate. */
export interface Arrival {
  /** Seconds since the truck left the tunnel (negative while it is under ground). */
  t: number;
  /** True when the new truck is one of the convoy's own models (the convoy grew), false when it is a spare truck parked in the depot. */
  rig: boolean;
}
export const ARRIVE = { tunnel: 3.2, wait: 3.0, drive: 4.2 };

export class BaseModel {
  grads: Grad[] = [];
  /** A truck on its way from the factory to the depot (only while the player is in the base). */
  arrival: Arrival | null = null;
  /** Seconds left of a finished truck driving off the bay into the tunnel. */
  truckOut = 0;
  /** Jarvis, the planner. A language model takes this seat later: set it to a function with the same shape. */
  planner: Planner = planMission;
  /** What the last trip brought, for the tower's card (not saved). */
  lastTrip = "";
  private autoAt = 0;
  /** Seconds since the base woke up, for animations. */
  clock = 0;
  /** The lift says whether it is free to take troops up (the hold sets this). */
  liftFree = true;
  /** True while the player is in the base (surface or hold): a finished batch then walks up instead of just appearing. */
  watching = false;
  onToast: (msg: string) => void = () => {};
  /** The profile changed (spent, trained, soldiers joined): save it and keep the convoy in step. */
  onChange: () => void = () => {};
  private gradId = 1;

  constructor(
    private profile: () => Profile,
    private now: () => number = () => Date.now(),
  ) {}

  get p() {
    return this.profile();
  }
  /** Battle trucks the player owns: the convoy takes as many as it needs, the others stay parked. */
  get trucks() {
    return this.p.trucks;
  }
  /** Soldiers the convoy carries out (at most ten to a truck), those waiting for a truck, and those out scouting. */
  get deployed() {
    return deployedOf(this.p);
  }
  get waiting() {
    return waitingOf(this.p);
  }
  get away() {
    return awayOf(this.p);
  }
  get truckOn() {
    return !!this.p.truck;
  }
  get truckFrac() {
    return truckDone(this.p, this.now());
  }
  get truckSecs() {
    return truckLeft(this.p, this.now()) / 1000;
  }
  /** The tavern's supplies now, and how fast they go. */
  get stock() {
    return stockNow(this.p, this.now());
  }
  get drain() {
    return stockDrainPerMin(this.p.soldiers);
  }
  get morale() {
    return moraleOf(this.stock);
  }
  /** Jarvis' suggestion for right now (null: none), and the sentence that says why not. */
  plan(): Mission | null {
    return this.planner(planState(this.p, this.now()));
  }
  whyNoPlan() {
    return whyNot(planState(this.p, this.now()));
  }
  get mission() {
    return this.p.mission;
  }
  /** Where the trip is by the clock: out of the gate, in the cave, back; and the fraction of it done. */
  get trip() {
    return this.p.mission ? legOf(this.p.mission, this.now()) : null;
  }
  get tripSecs() {
    return this.p.mission ? missionLeft(this.p.mission, this.now()) / 1000 : 0;
  }
  get batchOn() {
    return !!this.p.batch;
  }
  /** Fraction of the batch done, 0 to 1. */
  get batchFrac() {
    return batchDone(this.p, this.now());
  }
  /** Seconds left of the batch. */
  get batchSecs() {
    return batchLeft(this.p, this.now()) / 1000;
  }
  /** Soldiers on their way up from the lift: already counted in the profile, not yet standing in the ranks. */
  get inFlight() {
    return this.grads.reduce((a, g) => a + g.n, 0);
  }
  /** Soldiers standing on the parade ground: all at home, those waiting for a truck among them. The scouts are not here. */
  get ranks() {
    return Math.max(0, Math.min(MAX_SOLDIERS, homeOf(this.p) - this.inFlight));
  }

  snap(): Snap {
    const p = this.p;
    return {
      gold: p.loot, cash: p.cash, gems: p.gems, level: p.level, soldiers: p.soldiers, commander: p.commander ? p.commander.power : null, cleared: p.cleared, log: p.log,
      stock: Math.round(this.stock), away: awayOf(p),
    };
  }

  // ---------------------------------------------------------------- what the cards offer (each returns the sentence to show)

  canBatch(): string {
    const p = this.p;
    if (p.batch) return "A batch is already training.";
    if (p.soldiers + BATCH > MAX_SOLDIERS) return "The parade ground is full.";
    if (p.loot < ECON.recruitCost) return `Need ${ECON.recruitCost - p.loot} more gold.`;
    return "";
  }
  startBatch(): string {
    const r = startBatch(this.p, this.now());
    if (!r.ok) return this.canBatch() || "Not now.";
    this.onChange();
    return `${BATCH} archers started training.`;
  }
  trainArchers(): string {
    const r = upgrade(this.p);
    if (!r.ok) return r.reason === "max" ? "The archers cannot get any better." : `Need ${r.need} more gold.`;
    this.onChange();
    return `Archers are now level ${this.p.level}.`;
  }
  upgradeCost() {
    return upgradeCost(this.p.level);
  }

  /** What stops a truck from being built (a sentence), or "" when it can be. */
  canTruck(): string {
    const p = this.p;
    if (p.truck) return "A truck is on the line.";
    if (p.trucks >= ECON.maxTrucks) return `The garage is full: ${ECON.maxTrucks} trucks.`;
    const g = ECON.truckGold - p.loot;
    const c = ECON.truckCash - p.cash;
    if (g > 0 && c > 0) return `Need ${g} more gold and ${c} more cash.`;
    if (g > 0) return `Need ${g} more gold.`;
    if (c > 0) return `Need ${c} more cash.`;
    return "";
  }
  startTruck(): string {
    const r = startTruck(this.p, this.now());
    if (!r.ok) return this.canTruck() || "Not now.";
    this.onChange();
    return "A battle truck is on the line.";
  }

  /** Send the trip Jarvis suggests (or one a planner gave). Returns the sentence to show. */
  sendScouts(m: Mission | null = this.plan(), auto = false): string {
    if (this.p.mission) return "A squad is already out.";
    if (!m) return this.whyNoPlan();
    // The dice are thrown once, here, and kept in the profile: the result is the same after a reload.
    const seed = (Math.imul(this.now() % 4294967296, 2654435761) ^ (this.p.soldiers * 7919 + this.p.cleared)) >>> 0;
    if (!sendMission(this.p, m, this.now(), seed, auto)) return "Jarvis cannot send that many.";
    this.onChange();
    this.onSent(m, auto);
    return `${m.troops} scouts are on their way to a tier ${m.tier} cave.`;
  }
  /** The squad left the gate: the base may show it (and, for Jarvis' own trips, tell the player). */
  onSent: (m: Mission, auto: boolean) => void = () => {};
  setAuto(on: boolean) {
    this.p.jarvisAuto = on;
    this.autoAt = 0;
    this.onChange();
  }

  // ---------------------------------------------------------------- the clock

  /** Called every frame, and once when the page opens (a batch may have finished while it was closed). */
  update(dt: number) {
    this.clock += dt;
    this.truckOut = Math.max(0, this.truckOut - dt);
    if (!this.watching) {
      this.truckOut = 0;
      this.arrival = null;
    } else if (this.arrival) {
      this.arrival.t += dt;
      if (this.arrival.t > ARRIVE.drive) this.arrival = null;
    }
    tickStock(this.p, this.now());
    this.finishBatch();
    this.finishTruck();
    this.finishScouts();
    this.autoScouts(dt);
    for (const g of this.grads) {
      g.t += dt;
      if (g.st === "wait" && this.liftFree && this.grads[0] === g) {
        g.st = "walk";
        g.t = 0;
      } else if (g.st === "walk" && g.t >= GRAD_TIME.walk) {
        g.st = "rise";
        g.t = 0;
      } else if (g.st === "rise" && g.t >= GRAD_TIME.rise) {
        g.st = "exit";
        g.t = 0;
      } else if (g.st === "exit" && g.t >= GRAD_TIME.exit) {
        g.st = "march";
        g.t = 0;
      } else if (g.st === "march" && g.t >= g.march) g.n = 0;
    }
    this.grads = this.grads.filter((g) => g.n > 0);
  }

  /** The batch is done: its soldiers join the base at once (and are saved). A player who is watching sees them walk up. */
  private finishBatch() {
    const p = this.p;
    if (!p.batch || batchLeft(p, this.now()) > 0) return;
    const n = collectBatch(p, this.now());
    if (n > 0 && this.watching) {
      const slot0 = homeOf(p) - n;
      const far = Math.max(...Array.from({ length: n }, (_, j) => routeLength(gradRoute(slot0 + j))));
      this.grads.push({ id: this.gradId++, n, st: "wait", t: 0, slot0, march: far / WALK + 0.3 * n + 1.2 });
      this.onToast(`${n} archers finished training.`);
    } else if (n > 0) this.onToast(`${n} archers finished training.`);
    this.onChange();
  }

  /** The truck is built: it joins the garage. A player who is watching sees it leave the bay and roll in; otherwise it is just parked. */
  private finishTruck() {
    const p = this.p;
    if (!p.truck || truckLeft(p, this.now()) > 0) return;
    const before = Math.max(1, Math.ceil(deployedOf(p) / ECON.truckSoldiers));
    const n = collectTruck(p, this.now());
    if (n > 0 && this.watching) {
      this.truckOut = ARRIVE.tunnel;
      this.arrival = { t: -ARRIVE.wait, rig: Math.max(1, Math.ceil(deployedOf(p) / ECON.truckSoldiers)) > before };
    }
    this.onToast("A battle truck is built.");
    this.onChange();
  }

  /** The trip has run its time: its result goes into the profile once (also on load, if it ended while the game was closed). */
  private finishScouts() {
    const o = finishMission(this.p, this.now());
    if (!o) return;
    this.lastTrip = tripText(o);
    this.onToast(this.lastTrip);
    this.onChange();
  }

  /** Jarvis on his own: every few seconds, and at once on load, he checks whether to send a trip. */
  private autoScouts(dt: number) {
    this.autoAt -= dt;
    if (this.autoAt > 0) return;
    this.autoAt = 3;
    const m = autoPlan(this.p, this.now(), this.planner);
    if (!m) return;
    this.sendScouts(m, true);
    this.onToast(`Jarvis sent ${m.troops} scouts to a tier ${m.tier} cave.`);
  }

  /** Test hook: soldiers already walking are counted in; drop the walk and put everyone in the ranks. */
  settle() {
    this.grads = [];
  }
}

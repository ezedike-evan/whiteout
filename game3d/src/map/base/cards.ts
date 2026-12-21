// What each place's card says. Every number is the player's own (Profile, through BaseModel): the factory's costs and clock, the tavern's
// supplies, Jarvis' suggestion for the scouts. The two rooms that talk to the chain (the Commander hall and the record chamber) bring their
// own panels (CommanderRoom.html(), RecordRoom.html()) and are shown inside the card.

import { archerStats, ECON, MORALE_MUL, SUPPLY_NAME } from "../../sim/Economy";
import { AUTO } from "../../sim/Scouting";
import { BOWMEN, VOLLEY } from "../../sim/Bowmen";
import { POWERS } from "../../sim/Commander";
import type { CommanderRoom } from "../CommanderRoom";
import type { RecordRoom } from "../RecordRoom";
import { BANKS, BATCH, LANES, MAX_SOLDIERS, fmtTime, num, type BaseModel } from "./model";
import { tavernLevel } from "./bparts";

export const CARD_STOPS = new Set(["training", "locked", "factory", "vault", "record", "commander", "tavern", "tower", "parade"]);

export interface CardCtx {
  stop: string;
  /** The locked lane being looked at (1 to 3). */
  lane: number;
  model: BaseModel;
  room: CommanderRoom;
  records: RecordRoom;
  msg: string;
}

const stat = (label: string, v: string | number) => `<div class="stat"><span>${label}</span><strong>${v}</strong></div>`;
const plural = (n: number, one: string, many = `${one}S`) => `${n} ${n === 1 ? one : many}`;

export function cardHtml(c: CardCtx): string {
  const m = c.model;
  const p = m.p;
  const stp = c.stop;
  if (!CARD_STOPS.has(stp)) return "";
  const power = p.commander?.power;
  const dmg = (l: number) => Math.round(BOWMEN.damage * VOLLEY.damageMul * archerStats(l, power).damageMul);
  const fill = (l: number) => Math.round((1 / archerStats(l, power).cooldownMul - 1) * 100);
  const filling = (l: number) => (fill(l) ? `the volley fills <b>${fill(l)}% faster</b>` : "the volley fills at the normal rate");
  let title = "";
  let body = "";
  if (stp === "training" || stp === "locked") {
    title = "TRAINING GROUND";
    const tabs = `<div class="tabs">${LANES.map((l, i) => `<button type="button" data-go="${i === 0 ? "training" : "locked"}" data-lane="${i}" class="${l.locked ? "soon" : ""}" aria-pressed="${i === 0 ? stp === "training" : stp === "locked" && c.lane === i}">${l.name}${l.locked ? ", Coming" : ""}</button>`).join("")}</div>`;
    if (stp === "training") {
      const cost = m.upgradeCost();
      const why = m.canBatch();
      const batch = m.batchOn
        ? `<div class="sub" style="margin-bottom:2px"><b>A batch of ${BATCH} archers is training.</b></div><div class="prog"><i data-live="bar"></i></div><div class="row2"><span data-live="time"></span><span>of ${fmtTime(ECON.batchMs / 1000)}</span></div><div class="sub" style="margin-top:6px">They finish by the clock, even if you close the game.</div>`
        : why
          ? `<button class="btn line wide" disabled>${why.toUpperCase()}</button>`
          : `<button class="btn gold wide" data-act="batch">TRAIN ${BATCH} ARCHERS FOR ${ECON.recruitCost} GOLD</button><div class="sub" style="margin-top:6px">Takes ${fmtTime(ECON.batchMs / 1000)}. They finish by the clock, even if you close the game.</div>`;
      const next = cost === null ? "" : `<div class="sub">Level ${p.level + 1}: arrows hit for <b>${dmg(p.level + 1)}</b>, and ${filling(p.level + 1)}.</div>`;
      const up = cost === null ? `<button class="btn line wide" disabled>FULLY TRAINED</button>` : p.loot >= cost ? `<button class="btn gold wide" data-act="train">UPGRADE FOR ${num(cost)} GOLD</button>` : `<button class="btn line wide" disabled>NEED ${num(cost - p.loot)} MORE GOLD</button>`;
      const walking = m.grads.length ? `<div class="sub" style="margin-top:8px">Trained archers walk to the lift, ride up, and fall in on the parade ground.</div>` : "";
      body = `<div class="big">ARCHERS LEVEL ${archerStats(p.level, power).level} OF ${ECON.maxLevel}</div>
        <div class="sub">Arrows hit for <b>${dmg(p.level)}</b> and ${filling(p.level)}.</div>${batch}${walking}
        <div class="sub" style="margin-top:10px">${next}</div>${up}`;
    } else {
      body = `<div class="big">COMING</div>
        <div class="sub">Three more lanes are planned: <b>Bombers</b>, <b>Shield wall</b> and <b>Frost scouts</b>. Each gets its own bay, its own batch and its own timer. The doors stay chained until they are ready.</div>`;
    }
    body = tabs + body;
  } else if (stp === "factory") {
    title = "FACTORY";
    const t = m.trucks;
    const why = m.canTruck();
    const build = m.truckOn
      ? `<div class="sub" style="margin-bottom:2px"><b>A battle truck is going together on the bay.</b></div><div class="prog"><i data-live="bar:truck"></i></div><div class="row2"><span data-live="time:truck"></span><span>of ${fmtTime(ECON.truckMs / 1000)}</span></div><div class="sub" style="margin-top:6px">The crane brings the parts and the welder joins them. It finishes by the clock, even if you close the game.</div>`
      : why
        ? `<button class="btn line wide" disabled>${why.toUpperCase()}</button>`
        : `<button class="btn gold wide" data-act="truck">BUILD A TRUCK FOR ${ECON.truckGold} GOLD AND ${ECON.truckCash} CASH</button><div class="sub" style="margin-top:6px">Takes ${fmtTime(ECON.truckMs / 1000)}. It finishes by the clock, even if you close the game.</div>`;
    const waiting = m.waiting > 0 ? `<div class="sub"><b>${plural(m.waiting, "soldier", "soldiers")} ${m.waiting === 1 ? "is" : "are"} waiting for a truck.</b> Each truck carries ten.</div>` : "";
    body = `<div class="big">${plural(t, "TRUCK")}</div>
      <div class="sub">Each battle truck carries ten soldiers out on the map: ${t} trucks carry up to <b>${t * ECON.truckSoldiers}</b>. The convoy takes as many as it needs, and the rest stay parked in the depot.</div>${waiting}${build}
      <div class="stats">${stat("Soldiers", p.soldiers)}${stat("Trucks", `${t} of ${ECON.maxTrucks}`)}${stat("Carried out", m.deployed)}${stat("Waiting for a truck", m.waiting)}</div>`;
  } else if (stp === "vault") {
    title = "VAULT";
    const amounts = [p.loot, p.cash, p.gems];
    const about = ["buys soldiers and archer training", "from won fights; nothing to spend it on yet", "from tier 3 caves and deeper; nothing to spend them on yet"];
    const banks = `<div class="banks">${BANKS.map((b, i) => `<div class="bank ${b.id}${b.locked ? " locked" : ""}"><span class="d"></span><div>${b.name}<em>${b.locked ? "locked, for a future resource" : about[i]}</em></div><b>${b.locked ? "0" : num(amounts[i])}</b></div>`).join("")}</div>`;
    const runs = p.log.length
      ? `<ul class="runs">${p.log
          .slice(0, 4)
          .map((e) => {
            const got = [e.loot ? `+${e.loot} gold` : "", e.cash ? `+${e.cash} cash` : "", e.gems ? `+${e.gems} gems` : ""].filter(Boolean).join(", ") || "no loot";
            return `<li><span>Tier ${e.tier}</span><span class="${e.result === "won" ? "w" : e.result === "lost" ? "l" : "r"}">${e.result === "won" ? "Cleared" : e.result === "lost" ? "Lofi fell" : "Retreated"}</span><span>${got}${e.lost ? `, ${e.lost} lost` : ""}</span></li>`;
          })
          .join("")}</ul>`
      : `<div class="sub">No fights yet. Clear a cave and its loot lands here.</div>`;
    body = `<div class="big">FIVE BANKS</div><div class="sub">Each bank has its own door. The door swings wider and the heap grows as the bank fills. ${num(p.earned)} gold earned so far.</div>${banks}${runs}`;
  } else if (stp === "record") {
    title = "RECORD CHAMBER";
    body = `<div class="stats">${stat("Caves cleared", p.cleared)}${stat("Soldiers lost", p.lost)}${stat("Gold earned", num(p.earned))}${stat("Fights on the wall", p.log.length)}</div>${c.records.html()}`;
  } else if (stp === "commander") {
    title = "COMMANDER HALL";
    body = c.room.html();
  } else if (stp === "tavern") {
    title = "TAVERN";
    const size = ["small", "medium", "large"][tavernLevel(p.soldiers) - 1] ?? "small";
    const stock = m.stock;
    const mo = m.morale;
    const drain = m.drain;
    const left = drain > 0 ? stock / drain : Infinity;
    const mood = mo.mood === 0 ? `Morale is fine. The soldiers fight at full strength.` : mo.mood === 1 ? `<b>The soldiers are thirsty.</b> Their arrows hit ${Math.round((1 - MORALE_MUL[1]) * 100)}% softer in the caves.` : `<b>The soldiers are unhappy.</b> Their arrows hit ${Math.round((1 - MORALE_MUL[2]) * 100)}% softer in the caves.`;
    const rate = drain >= 10 ? Math.round(drain) : Math.round(drain * 10) / 10;
    const lastsFor = !Number.isFinite(left) ? "" : left >= 90 ? `${Math.round(left / 60)} hours` : left >= 1.5 ? `${Math.round(left)} minutes` : "a minute";
    body = `<div class="big">${SUPPLY_NAME.toUpperCase()} <span data-live="stock">${Math.round(stock)}</span> OF ${ECON.stockMax}</div>
      <div class="prog stock${mo.mood ? " low" : ""}"><i data-live="bar:stock"></i></div>
      <div class="sub">${p.soldiers} soldiers drink about <b>${rate} a minute</b>${lastsFor && stock > 0 ? `, so this lasts about ${lastsFor}` : ""}. While the game is closed it counts for at most ${ECON.offlineCapMs / 60000} minutes.</div>
      <div class="sub">${mood} Below ${ECON.thirstyBelow} they are thirsty, and at 0 they are unhappy.</div>
      <button class="btn gold wide" data-go="tower">SEND SCOUTS FOR SUPPLIES</button>
      <div class="stats">${stat("Soldiers", p.soldiers)}${stat("Tavern size", size)}</div>`;
  } else if (stp === "tower") {
    title = "SCOUT TOWER";
    const run = m.mission;
    const auto = `<label class="sw"><input type="checkbox" data-act="auto"${p.jarvisAuto ? " checked" : ""}><i></i><span>Let Jarvis decide</span></label>
      <div class="sub">When no squad is out and ${SUPPLY_NAME} drop below ${AUTO.stockBelow} or cash is under ${AUTO.cashBelow}, Jarvis sends a trip by himself if the odds are at least ${Math.round(AUTO.chance * 100)}%.</div>
      <div class="fine">Jarvis is rule-based for now. His planner is written so a language model can take his seat later.</div>`;
    if (run) {
      const tr = m.trip!;
      const lbl = tr.leg === "out" ? "The squad is marching out of the gate." : tr.leg === "away" ? "The squad is in the cave." : "The squad is on the road home.";
      body = `<div class="big">SQUAD OF ${run.troops}</div>
        <div class="sub"><b>${lbl}</b> Tier ${run.tier} cave, win chance ${Math.round(run.winChance * 100)}%.${run.auto ? " Jarvis sent them." : ""} A win brings gold, cash and ${SUPPLY_NAME} for the tavern.</div>
        <div class="prog"><i data-live="bar:trip"></i></div><div class="row2"><span data-live="time:trip"></span><span>of ${fmtTime(ECON.scoutMs / 1000)}</span></div>
        ${tr.leg === "away" ? "" : `<button class="btn line wide" data-go="gate">WATCH THEM GO</button>`}${auto}`;
    } else {
      const plan = m.plan();
      const gold = plan ? ECON.scoutGold[plan.tier - 1] : 0;
      const sug = plan
        ? `<div class="kick">Jarvis suggests</div>
          <div class="quote">Send <b>${plan.troops}</b> troops to a tier <b>${plan.tier}</b> cave. Win chance <b>${Math.round(plan.winChance * 100)}%</b>.</div>
          <div class="sub">${plan.reason} The scouts are back in about ${fmtTime(plan.eta)}. A win brings about ${gold} gold, ${ECON.scoutCash[plan.tier - 1]} cash and ${ECON.scoutStock} ${SUPPLY_NAME}; a loss costs a quarter of them.</div>
          <button class="btn gold wide" data-act="send">SEND</button><button class="btn line wide" data-act="close">NOT NOW</button>`
        : `<div class="big">NO TRIP RIGHT NOW</div><div class="sub">${m.whyNoPlan()}</div>`;
      body = `${sug}${m.lastTrip ? `<div class="sub" style="margin-top:10px"><b>Last trip.</b> ${m.lastTrip}</div>` : ""}${auto}`;
    }
  } else if (stp === "parade") {
    title = "PARADE GROUND";
    const left = MAX_SOLDIERS - p.soldiers;
    const waiting = m.waiting > 0 ? `<div class="sub"><b>${plural(m.waiting, "soldier", "soldiers")} ${m.waiting === 1 ? "is" : "are"} waiting for a truck.</b> The convoy carries ${m.deployed}: build more trucks in the factory.</div>` : "";
    const away = m.away > 0 ? `<div class="sub">${m.away} soldiers are out scouting.</div>` : "";
    body = `<div class="big">${plural(p.soldiers, "TROOP")}</div>
      <div class="sub">Trained soldiers fall in here in ranks, new ones at the east end. The ground holds ${MAX_SOLDIERS}; there is room for ${left} more. The guard hall grows with the archers' level (now ${p.level}).</div>${waiting}${away}
      <div class="stats">${stat("Archers level", `${p.level} of ${ECON.maxLevel}`)}${stat("Trucks", m.trucks)}${stat("Training", m.batchOn ? "a batch" : "none")}${stat("On the way up", m.inFlight)}</div>
      <button class="btn gold wide" data-go="training">TO THE TRAINING GROUND</button>`;
  }
  return `<div class="head"><h2>${title}</h2><button type="button" class="fold" data-act="fold" aria-label="Show or hide this panel">Hide</button></div>${body}<div class="msg" role="status">${c.msg}</div><button class="close" data-act="close">Close (Esc)</button>`;
}

/** Bars and clocks that move every frame, without remaking the card. */
export function liveUpdate(card: HTMLElement, c: CardCtx) {
  const m = c.model;
  const bars: Record<string, number> = { "bar": m.batchFrac, "bar:truck": m.truckFrac, "bar:trip": m.trip ? m.trip.frac : 0, "bar:stock": m.stock / ECON.stockMax };
  const times: Record<string, string> = { "time": `${fmtTime(m.batchSecs)} left`, "time:truck": `${fmtTime(m.truckSecs)} left`, "time:trip": `${fmtTime(m.tripSecs)} left` };
  for (const el of card.querySelectorAll<HTMLElement>("[data-live]")) {
    const k = el.dataset.live!;
    if (k in bars) el.style.width = `${Math.min(1, Math.max(0, bars[k])) * 100}%`;
    else if (k in times) el.textContent = times[k];
    else if (k === "stock") el.textContent = String(Math.round(m.stock));
  }
}

export { POWERS };

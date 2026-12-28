// Base and growth checks (M10): gold buys timed archer batches and better archers, fights cost soldiers, and all of it is saved in the
// browser. The rules (sim/Economy) are exercised as plain functions, the screen through the page, the saving by reloading,
// and the growth by fighting the same cave with level 1 and level 3 archers.
// Needs the dev server (npm run dev) on :5200.
//
//   node tools/basecheck.mjs [--port 9397] [--url http://localhost:5200]

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9397));
const URL = arg("url", "http://localhost:5200");
const b = await launch({ port: PORT });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mapReady = () => b.waitFor("window.map?.ready", 120000);

await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();

// ---------------------------------------------------------------- 1. the rules
const R = await b.evalJs(`(() => {
  const E = map.econ;
  const T0 = 1e12, MS = E.ECON.batchMs;
  const p = E.newProfile();
  const start = { ...p };
  const poorBatch = E.startBatch(p, T0), poorUpgrade = E.upgrade(p);
  const untouched = p.loot === 0 && p.soldiers === start.soldiers && p.level === 1 && p.batch === null;
  p.loot = 60;
  const r1 = E.startBatch(p, T0);
  const afterStart = { loot: p.loot, soldiers: p.soldiers, batch: !!p.batch, left: E.batchLeft(p, T0), done: E.batchDone(p, T0), soon: E.soldiersSoon(p) };
  p.loot = 1000;
  const busy = E.startBatch(p, T0 + 1000);
  const early = E.collectBatch(p, T0 + MS - 1);
  const stillBusy = !!p.batch && p.soldiers === 30;
  const half = E.batchDone(p, T0 + MS / 2);
  const joined = E.collectBatch(p, T0 + MS);
  const afterCollect = { soldiers: p.soldiers, batch: p.batch, again: E.collectBatch(p, T0 + 2 * MS) };
  p.loot = 100000;
  const levels = [];
  let spent = 0;
  while (true) { const before = p.loot; const r = E.upgrade(p); if (!r.ok) { levels.push(r.reason); break; } spent += before - p.loot; levels.push(p.level); }
  const q = E.newProfile(); q.loot = 1e6; q.soldiers = E.ECON.maxSoldiers - 10;
  const toMax = E.startBatch(q, T0); const filled = E.collectBatch(q, T0 + MS); const full = E.startBatch(q, T0 + MS);
  const st = [1, 2, 3, 4, 5].map((l) => E.archerStats(l));
  const cas = {
    win: [1, 2, 3, 4, 5].map((t) => E.casualties(30, t, "won")),
    lose: E.casualties(30, 3, "lost"),
    retreat: E.casualties(30, 3, "retreat"),
    floor12: E.casualties(12, 5, "lost"),
    floor10: E.casualties(10, 5, "lost"),
    floor0: E.casualties(0, 5, "lost"),
  };
  const log = E.newProfile();
  for (let i = 0; i < 8; i++) E.applyResult(log, { tier: 2, result: i % 2 ? "lost" : "won", loot: 80 });
  const one = E.newProfile();
  const e1 = E.applyResult(one, { tier: 4, result: "won", loot: 220, cash: 35, gems: 2 });
  const e2 = E.applyResult(one, { tier: 4, result: "retreat", loot: 0 });
  return { poorBatch, poorUpgrade, untouched, r1, afterStart, busy, early, stillBusy, half, joined, afterCollect, levels, spent, toMax: toMax.ok, filled, full, st, cas, logN: log.log.length, wins: log.cleared, one: { loot: one.loot, cash: one.cash, gems: one.gems, soldiers: one.soldiers, cleared: one.cleared, e1, e2 } };
})()`);
check(R.poorBatch.ok === false && R.poorBatch.reason === "poor" && R.poorBatch.need === 60 && R.poorUpgrade.ok === false && R.poorUpgrade.need === 100 && R.untouched, "with no gold nothing can be bought, and it says how much is missing", `${R.poorBatch.need} and ${R.poorUpgrade.need}`);
check(R.r1.ok && R.afterStart.loot === 0 && R.afterStart.soldiers === 30 && R.afterStart.batch && R.afterStart.left === 180000 && R.afterStart.done === 0 && R.afterStart.soon === 40, "60 gold starts a batch of 10: the gold goes at once, the soldiers come later", JSON.stringify(R.afterStart));
check(R.busy.ok === false && R.busy.reason === "busy", "only one batch trains at a time");
check(R.early === 0 && R.stillBusy && Math.abs(R.half - 0.5) < 1e-9, "a batch that is not done adds no soldiers", `collected ${R.early} a millisecond early, half way is ${R.half}`);
check(R.joined === 10 && R.afterCollect.soldiers === 40 && R.afterCollect.batch === null && R.afterCollect.again === 0, "after the time is up the ten join the base and the batch is cleared (and cannot be collected twice)", JSON.stringify(R.afterCollect));
check(R.levels.join() === "2,3,4,5,max" && R.spent === 1500, "archers train from level 1 to 5 for 100, 200, 400 and 800 loot, then stop", `${R.levels.join()} for ${R.spent}`);
check(R.toMax && R.filled === 10 && R.full.ok === false && R.full.reason === "max", "the parade ground stops at 200 soldiers");
check(R.st.every((s, i) => i === 0 || (s.damageMul > R.st[i - 1].damageMul && s.cooldownMul < R.st[i - 1].cooldownMul)) && R.st[0].damageMul === 1 && R.st[0].cooldownMul === 1, "every archer level hits harder and shoots sooner", R.st.map((s) => `x${s.damageMul.toFixed(2)}/${s.cooldownMul.toFixed(2)}`).join(" "));
check(R.cas.win.join() === "0,1,2,2,4" && R.cas.lose === 8 && R.cas.retreat === 0, "soldiers are lost in fights: more for harder caves, most when Lofi falls, none for a retreat", `win ${R.cas.win.join("/")}, lose ${R.cas.lose}, retreat ${R.cas.retreat}`);
check(R.cas.floor12 === 2 && R.cas.floor10 === 0 && R.cas.floor0 === 0, "but the convoy never drops below 10 soldiers", `${R.cas.floor12}, ${R.cas.floor10}, ${R.cas.floor0}`);
check(R.logN === 5 && R.wins === 4, "the vault remembers the last 5 fights; only wins count as cleared", `${R.logN} entries, ${R.wins} cleared`);
check(R.one.loot === 220 && R.one.cleared === 1 && R.one.e1.lost === 2 && R.one.e2.loot === 0 && R.one.soldiers === 28, "a win pays gold and costs soldiers; a retreat pays nothing", JSON.stringify(R.one));
check(R.one.cash > 0 && R.one.gems > 0 && R.one.e1.cash === R.one.cash && R.one.e1.gems === R.one.gems, "a won fight also pays cash and gems, and the log remembers them", `cash ${R.one.cash}, gems ${R.one.gems}`);


// ---------------------------------------------------------------- 1b. trucks, supplies, morale and scouting (the rules, as plain functions)
const T = await b.evalJs(`(() => {
  const E = map.econ, S = E.Scouting, EC = E.ECON;
  const T0 = 1e12, MS = EC.truckMs, MIN = 60000;
  const o = {};
  // ---- the factory
  const p = E.newProfile();
  o.fresh = { trucks: p.trucks, truck: p.truck, stock: p.stock, auto: p.jarvisAuto, mission: p.mission, deployed: E.deployedOf(p), waiting: E.waitingOf(p) };
  o.poorBoth = E.startTruck(p, T0);
  p.loot = 130; o.poorCash = E.startTruck(p, T0);
  p.loot = 100; p.cash = 50; o.poorGold = E.startTruck(p, T0);
  o.untouched = p.loot === 100 && p.cash === 50 && p.truck === null;
  p.loot = 130; p.cash = 45;
  o.started = E.startTruck(p, T0);
  o.after = { loot: p.loot, cash: p.cash, on: !!p.truck, left: E.truckLeft(p, T0), done: E.truckDone(p, T0), half: E.truckDone(p, T0 + MS / 2) };
  p.loot = 1000; p.cash = 1000;
  o.busy = E.startTruck(p, T0 + 1);
  o.early = E.collectTruck(p, T0 + MS - 1);
  o.stillOn = !!p.truck && p.trucks === 3;
  o.joined = E.collectTruck(p, T0 + MS);
  o.afterCollect = { trucks: p.trucks, truck: p.truck, again: E.collectTruck(p, T0 + 2 * MS) };
  const q = E.newProfile(); q.trucks = EC.maxTrucks; q.loot = 1e5; q.cash = 1e5;
  o.max = E.startTruck(q, T0);
  const q2 = E.newProfile(); q2.trucks = EC.maxTrucks - 1; q2.loot = 1e5; q2.cash = 1e5; E.startTruck(q2, T0); o.lastOne = E.collectTruck(q2, T0 + MS) === 1 && q2.trucks === EC.maxTrucks;
  o.busyAtMax = E.startTruck(q2, T0 + MS);
  // ---- capacity: ten soldiers to a truck, the rest wait; scouts are away
  const c = E.newProfile(); c.soldiers = 40;
  o.cap40 = { deployed: E.deployedOf(c), waiting: E.waitingOf(c), away: E.awayOf(c) };
  c.trucks = 4; o.cap40b = { deployed: E.deployedOf(c), waiting: E.waitingOf(c) };
  c.trucks = 3; c.mission = { tier: 1, troops: 12, winChance: 0.8, start: T0, seed: 7 };
  o.capAway = { deployed: E.deployedOf(c), waiting: E.waitingOf(c), away: E.awayOf(c), home: E.homeOf(c) };
  const c2 = E.newProfile(); c2.soldiers = 200; c2.trucks = 20; o.cap200 = [E.deployedOf(c2), E.waitingOf(c2)];
  const fight = E.newProfile(); fight.soldiers = 50; fight.trucks = 3;
  const fr = E.applyResult(fight, { tier: 3, result: "lost", loot: 0 });
  o.fight = { lost: fr.lost, soldiers: fight.soldiers };
  o.sane = [E.sanitize({ soldiers: 45 }).trucks, E.sanitize({ soldiers: 45, trucks: 99 }).trucks, E.sanitize({ soldiers: 45, trucks: 2 }).trucks, E.sanitize({}).trucks, E.sanitize({ soldiers: 0 }).trucks];
  o.saneStock = [E.sanitize({}).stock, E.sanitize({ stock: 500 }).stock, E.sanitize({ stock: -4 }).stock, E.sanitize({ stock: "x" }).stock];
  o.saneMission = [E.sanitize({ soldiers: 40, mission: { tier: 3, troops: 5, start: 5, seed: 1 } }).mission, E.sanitize({ soldiers: 40, mission: { tier: 2, troops: 99, winChance: 0.7, start: 5, seed: 1 } }).mission];
  o.testSetup = E.trucksFor(150);
  // ---- the tavern's supplies
  const t = E.newProfile(); t.stock = 100; t.stockAt = T0; t.soldiers = 30;
  o.drain = { m15: E.stockNow(t, T0 + 15 * MIN), m30: E.stockNow(t, T0 + 30 * MIN), perMin30: S.rng ? 0 : 0 };
  const big = E.newProfile(); big.stock = 100; big.stockAt = T0; big.soldiers = 200;
  o.big = { m1: E.stockNow(big, T0 + MIN), m45: E.stockNow(big, T0 + 4.5 * MIN), m5: E.stockNow(big, T0 + 5 * MIN) };
  const few = E.newProfile(); few.stock = 100; few.stockAt = T0; few.soldiers = 15;
  o.cap = { m30: E.stockNow(few, T0 + 30 * MIN), m31: E.stockNow(few, T0 + 31 * MIN), day: E.stockNow(few, T0 + 24 * 60 * MIN), back: E.stockNow(few, T0 - 5000) };
  const tk = E.newProfile(); tk.stock = 100; tk.stockAt = T0; tk.soldiers = 15; E.tickStock(tk, T0 + 10 * MIN); o.tick = { stock: tk.stock, at: tk.stockAt === T0 + 10 * MIN, again: (E.tickStock(tk, T0 + 10 * MIN), tk.stock) };
  o.mood = [100, 60, 25, 24.9, 10, 0.01, 0].map((s) => E.moraleOf(s).mood);
  o.names = [E.moraleOf(60).name, E.moraleOf(10).name, E.moraleOf(0).name];
  const a0 = E.archerStats(3, 1), a1 = E.archerStats(3, 1, 1), a2 = E.archerStats(3, 1, 2);
  o.arch = { r1: a1.damageMul / a0.damageMul, r2: a2.damageMul / a0.damageMul, cd: a1.cooldownMul === a0.cooldownMul && a2.cooldownMul === a0.cooldownMul, none: E.archerStats(3, 1, 0).damageMul === a0.damageMul };
  // ---- Jarvis' plans
  const st = (o2) => ({ soldiersHome: 30, level: 1, power: null, stock: 60, cash: 50, gold: 0, trucks: 3, ...o2 });
  const pl = (o2) => { const m = S.planMission(st(o2)); return m && { tier: m.tier, troops: m.troops, p: Math.round(m.winChance * 1000) / 1000, eta: m.eta, reason: m.reason }; };
  o.win12 = Math.round(S.winChance({ level: 1, power: null, stock: 60 }, 1, 12) * 1000) / 1000;
  o.winMood = [S.winChance({ level: 1, power: null, stock: 60 }, 1, 12), S.winChance({ level: 1, power: null, stock: 10 }, 1, 12), S.winChance({ level: 1, power: null, stock: 0 }, 1, 12)];
  o.winClamp = [S.winChance({ level: 5, power: 0, stock: 60 }, 1, 100), S.winChance({ level: 1, power: null, stock: 60 }, 2, 1)];
  o.planStd = pl({});
  o.planLow = pl({ stock: 30 });
  o.planStrong = pl({ level: 5, power: 0 });
  o.planRich = pl({ level: 5, power: 0, cash: 500 });
  o.planThin = pl({ soldiersHome: 20 });
  o.planTiny = pl({ soldiersHome: 14 });
  o.planWeak = pl({ soldiersHome: 16 });
  o.whyTiny = S.whyNot(st({ soldiersHome: 14 }));
  o.whyWeak = S.whyNot(st({ soldiersHome: 16 }));
  o.rules = [];
  for (let home = 0; home <= 200; home += 1) for (const level of [1, 3, 5]) for (const stock of [0, 20, 80]) for (const cash of [0, 500]) {
    const m = S.planMission(st({ soldiersHome: home, level, stock, cash }));
    if (!m) continue;
    if (!(m.troops >= 6 && m.troops % 2 === 0 && m.troops <= home / 2 && home - m.troops >= EC.minSoldiers && m.winChance >= 0.5 && (m.tier === 1 || m.tier === 2) && m.eta === 120 && /\\.$/.test(m.reason))) o.rules.push({ home, level, stock, cash, m });
  }
  // The smallest party that reaches 75% (or the most allowed): nothing smaller reaches it.
  o.smallest = [];
  for (const home of [30, 60, 120]) { const m = S.planMission(st({ soldiersHome: home })); const s2 = st({ soldiersHome: home }); if (m && m.troops > 6 && S.winChance(s2, m.tier, m.troops - 2) >= 0.75) o.smallest.push(home); }
  // ---- Jarvis on his own
  const aj = E.newProfile(); aj.soldiers = 30; aj.stock = 20; aj.stockAt = Date.now(); aj.cash = 100;
  const NOW = Date.now();
  o.auto = { off: S.autoPlan(aj, NOW) };
  aj.jarvisAuto = true;
  o.auto.lowStock = !!S.autoPlan(aj, NOW);
  aj.stock = 80; aj.stockAt = NOW; o.auto.fine = S.autoPlan(aj, NOW);
  aj.cash = 40; o.auto.lowCash = !!S.autoPlan(aj, NOW);
  aj.mission = { tier: 1, troops: 12, winChance: 0.8, start: NOW, seed: 1 }; o.auto.out = S.autoPlan(aj, NOW);
  aj.mission = null; aj.soldiers = 20; o.auto.weak = S.autoPlan(aj, NOW);
  const given = S.autoPlan(Object.assign(E.newProfile(), { jarvisAuto: true, stock: 5, stockAt: NOW }), NOW, () => ({ tier: 2, troops: 8, winChance: 0.9, eta: 1, reason: "Another planner." }));
  o.auto.planner = given && given.reason;
  // ---- the dice and the result
  const run = { tier: 1, troops: 12, winChance: 0.8 };
  const r1 = S.resolve(run, 1234), r2 = S.resolve(run, 1234);
  o.det = JSON.stringify(r1) === JSON.stringify(r2);
  let wins = 0; const N = 4000; for (let i = 1; i <= N; i++) if (S.resolve(run, i * 2654435761 >>> 0).won) wins++;
  o.rate = wins / N;
  const seedWin = (tier, tr, ch) => { for (let i = 1; i < 99999; i++) { const r = S.resolve({ tier, troops: tr, winChance: ch }, i); if (r.won) return i; } };
  const seedLose = (tier, tr, ch) => { for (let i = 1; i < 99999; i++) { const r = S.resolve({ tier, troops: tr, winChance: ch }, i); if (!r.won) return i; } };
  o.win1 = S.resolve({ tier: 1, troops: 12, winChance: 0.8 }, seedWin(1, 12, 0.8));
  o.win2 = S.resolve({ tier: 2, troops: 20, winChance: 0.8 }, seedWin(2, 20, 0.8));
  o.win2mul = S.resolve({ tier: 2, troops: 20, winChance: 0.8 }, seedWin(2, 20, 0.8), 1.25);
  o.lose12 = S.resolve({ tier: 1, troops: 12, winChance: 0.2 }, seedLose(1, 12, 0.2));
  o.lose1 = S.resolve({ tier: 1, troops: 1, winChance: 0.2 }, seedLose(1, 1, 0.2));
  // ---- sending and finishing a trip
  const sp = E.newProfile(); sp.soldiers = 60; sp.trucks = 6; sp.stock = 50; sp.stockAt = T0; sp.loot = 7; sp.cash = 3; sp.level = 2;
  const before = { level: sp.level, gems: sp.gems, cleared: sp.cleared, log: sp.log.length, earned: sp.earned, loot: sp.loot, cash: sp.cash, lost: sp.lost };
  const plan = S.planMission(S.planState(sp, T0));
  o.sent = S.sendMission(sp, plan, T0, 99);
  o.sentAgain = S.sendMission(sp, plan, T0, 100);
  o.tooMany = S.sendMission(E.newProfile(), { tier: 1, troops: 20, winChance: 0.8, reason: "", eta: 120 }, T0, 1);
  o.mission = { ...sp.mission };
  o.awayNow = { away: E.awayOf(sp), deployed: E.deployedOf(sp), waiting: E.waitingOf(sp) };
  o.legs = [0, 14999, 15000, 104999, 105000, 119999, 120000].map((ms) => S.legOf(sp.mission, T0 + ms).leg);
  o.early2 = S.finishMission(sp, T0 + 119999);
  const stillThere = !!sp.mission;
  const seeded = { ...sp.mission };
  const outcome = S.finishMission(sp, T0 + 120000);
  o.finish = { stillThere, won: outcome.won, gold: outcome.gold, cash: outcome.cash, lost: outcome.lost, mission: sp.mission, soldiers: sp.soldiers, loot: sp.loot - 7, cashGot: sp.cash - 3, stock: sp.stock, again: S.finishMission(sp, T0 + 240000) };
  o.finishSame = JSON.stringify(S.resolve(seeded, seeded.seed)) === JSON.stringify({ won: outcome.won, gold: outcome.gold, cash: outcome.cash, stock: outcome.stock, lost: outcome.lost });
  o.untouchedElse = sp.level === before.level && sp.gems === before.gems && sp.cleared === before.cleared && sp.log.length === before.log && (outcome.won ? sp.earned === before.earned + outcome.gold : sp.earned === before.earned);
  const sp2 = E.newProfile(); sp2.soldiers = 60; sp2.stock = 90; sp2.stockAt = T0; sp2.mission = { tier: 1, troops: 12, winChance: 0.8, start: T0, seed: seedWin(1, 12, 0.8) };
  sp2.commander = { number: 1, power: 2, net: "x" };
  S.finishMission(sp2, T0 + 120000); o.win = { stock: sp2.stock, gold: sp2.loot, cash: sp2.cash, soldiers: sp2.soldiers };
  const sp3 = E.newProfile(); sp3.soldiers = 60; sp3.stock = 90; sp3.stockAt = T0; sp3.mission = { tier: 1, troops: 12, winChance: 0.2, start: T0, seed: seedLose(1, 12, 0.2) };
  S.finishMission(sp3, T0 + 120000); o.lossRun = { stock: sp3.stock, gold: sp3.loot, cash: sp3.cash, soldiers: sp3.soldiers, lost: sp3.lost };
  o.text = [S.tripText({ won: true, gold: 20, cash: 10, stock: 30, lost: 0 }), S.tripText({ won: false, gold: 0, cash: 0, stock: 0, lost: 3 }), S.tripText({ won: false, gold: 0, cash: 0, stock: 0, lost: 1 })];
  return o;
})()`);
const near = (a, b2, e = 0.01) => Math.abs(a - b2) <= e;
check(T.fresh.trucks === 3 && T.fresh.truck === null && T.fresh.stock === 60 && T.fresh.auto === false && T.fresh.mission === null && T.fresh.deployed === 30 && T.fresh.waiting === 0, "a new base has 3 trucks for its 30 soldiers, 60 supplies, no truck on the line, no trip out, Jarvis on a leash", JSON.stringify(T.fresh));
check(T.poorBoth.reason === "poor" && T.poorBoth.need === 120 && T.poorBoth.needCash === 40, "a truck needs gold and cash, and with neither it says how much of each is missing", `${T.poorBoth.need} gold, ${T.poorBoth.needCash} cash`);
check(T.poorCash.reason === "poor" && T.poorCash.need === 0 && T.poorCash.needCash === 40, "with enough gold but no cash it is the cash that is missing", JSON.stringify(T.poorCash));
check(T.poorGold.reason === "poor" && T.poorGold.need === 20 && T.poorGold.needCash === 0 && T.untouched, "with enough cash but too little gold it is 20 gold, and nothing is spent", JSON.stringify(T.poorGold));
check(T.started.ok && T.after.loot === 10 && T.after.cash === 5 && T.after.on && T.after.left === 90000 && T.after.done === 0 && near(T.after.half, 0.5, 1e-9), "120 gold and 40 cash start a truck: both go at once, and it takes 90 seconds", JSON.stringify(T.after));
check(T.busy.ok === false && T.busy.reason === "busy", "only one truck is built at a time");
check(T.early === 0 && T.stillOn && T.joined === 1 && T.afterCollect.trucks === 4 && T.afterCollect.truck === null && T.afterCollect.again === 0, "a truck that is not done is not collected; when the 90 seconds are up it joins (once)", JSON.stringify(T.afterCollect));
check(T.max.ok === false && T.max.reason === "max" && T.lastOne && T.busyAtMax.reason === "max", "the garage stops at 20 trucks, and nothing is spent at the limit");
check(T.cap40.deployed === 30 && T.cap40.waiting === 10 && T.cap40b.deployed === 40 && T.cap40b.waiting === 0 && T.cap200[0] === 200 && T.cap200[1] === 0, "a truck carries ten: 40 soldiers with 3 trucks send 30 and keep 10 waiting; a fourth truck takes them all", JSON.stringify([T.cap40, T.cap40b]));
check(T.capAway.away === 12 && T.capAway.home === 28 && T.capAway.deployed === 28 && T.capAway.waiting === 0, "soldiers out scouting are not in the convoy and not waiting", JSON.stringify(T.capAway));
check(T.fight.lost === 8 && T.fight.soldiers === 42, "a fight's losses come out of the soldiers who fought (30 of 50) and the army goes down by as many", JSON.stringify(T.fight));
check(T.sane.join() === "5,20,2,3,1" && T.testSetup === 15, "an old save gets a truck for every ten soldiers, at most 20; a test setup (150 soldiers) gets 15", T.sane.join());
check(T.saneStock.join() === "60,100,0,60" && T.saneMission[0] === null && T.saneMission[1] && T.saneMission[1].troops === 40, "stock and a trip in a save are made safe (clamped, or dropped)", JSON.stringify([T.saneStock, T.saneMission]));
check(near(T.drain.m15, 50, 0.001) && near(T.drain.m30, 0, 0.001), "30 soldiers empty a full tavern in 30 minutes", `${T.drain.m15.toFixed(2)} after 15, ${T.drain.m30.toFixed(2)} after 30`);
check(near(T.big.m1, 100 - 22.222, 0.01) && near(T.big.m45, 0, 0.01) && T.big.m5 === 0, "200 soldiers empty it in 4.5 minutes", `${T.big.m1.toFixed(2)} after 1 minute`);
check(near(T.cap.m30, 50, 0.001) && T.cap.m31 === T.cap.m30 && T.cap.day === T.cap.m30 && T.cap.back === 100, "time away counts for at most 30 minutes, so coming back after a day does not wreck the player", `${T.cap.m30} / ${T.cap.m31} / ${T.cap.day}`);
check(near(T.tick.stock, 100 - 10 * (15 / 30) * (100 / 30), 0.001) && T.tick.at && T.tick.again === T.tick.stock, "tickStock moves the stored supplies up to now, once", JSON.stringify(T.tick));
check(T.mood.join() === "0,0,0,1,1,1,2" && T.names.join() === "fine,thirsty,unhappy", "above 25 the soldiers are fine, below it thirsty, at 0 unhappy", T.mood.join());
check(near(T.arch.r1, 0.95, 1e-9) && near(T.arch.r2, 0.85, 1e-9) && T.arch.cd && T.arch.none, "thirsty soldiers hit x0.95 and unhappy x0.85, and shoot as fast", JSON.stringify(T.arch));
check(T.win12 === 0.799 && T.winMood[1] < T.winMood[0] && T.winMood[2] < T.winMood[1] && T.winClamp[0] === 0.95 && T.winClamp[1] >= 0.05 && T.winClamp[1] < 0.1, "12 level 1 troops win a tier 1 cave about 80% of the time; morale lowers it; it stays between 5% and 95%", `${T.win12}, ${T.winMood.map((x) => x.toFixed(3)).join("/")}`);
check(T.planStd && T.planStd.tier === 1 && T.planStd.troops === 12 && T.planStd.p === 0.799 && T.planStd.eta === 120, "Jarvis for 30 soldiers sends 12 to a tier 1 cave at about 80%, back in 120 seconds", JSON.stringify(T.planStd));
check(T.planLow && T.planLow.tier === 1 && /tavern is running low/.test(T.planLow.reason) && /\.$/.test(T.planLow.reason) && !/[–—]/.test(T.planLow.reason), "when the tavern runs low he says so, in one plain sentence", T.planLow && T.planLow.reason);
check(T.planStrong && T.planStrong.tier === 2 && T.planStrong.troops === 8 && T.planStrong.p >= 0.75 && T.planRich && T.planRich.tier === 1, "with strong archers and little cash he goes for tier 2; with cash in hand he stays on tier 1", JSON.stringify([T.planStrong, T.planRich && T.planRich.tier]));
check(T.planThin && T.planThin.troops === 10 && T.planThin.p < 0.75 && T.planThin.p >= 0.5, "when no party reaches 75% he sends the most allowed, if it is at least 50%", JSON.stringify(T.planThin));
check(T.planTiny === null && T.planWeak === null && /needs more troops/.test(T.whyTiny) && /needs more troops/.test(T.whyWeak) && T.whyTiny !== T.whyWeak, "with too few at home, or odds under 50%, there is no plan and he says why", `${T.whyTiny} | ${T.whyWeak}`);
check(T.rules.length === 0 && T.smallest.length === 0, "every plan sends pairs of at least 6, at most half, never leaves fewer than 10 at home, and is the smallest party that reaches 75%", JSON.stringify(T.rules.slice(0, 2)));
check(T.auto.off === null && T.auto.lowStock && T.auto.fine === null && T.auto.lowCash && T.auto.out === null && T.auto.weak === null && T.auto.planner === "Another planner.", "a hands-off Jarvis sends only when the switch is on, nobody is out, supplies are under 30 or cash under 60, and the odds are 70%; and another planner can take his seat", JSON.stringify(T.auto));
check(T.det && near(T.rate, 0.8, 0.03), "the same seed gives the same result; over many seeds the win rate is the win chance", `${(T.rate * 100).toFixed(1)}%`);
check(T.win1.won && T.win1.gold === 20 && T.win1.cash === 10 && T.win1.stock === 30 && T.win1.lost === 0 && T.win2.gold === 45 && T.win2.cash === 22 && T.win2.lost === 1 && T.win2mul.gold === 56 && T.win2mul.cash === 22, "a win pays 20 gold and 10 cash (tier 1) or 45 and 22 (tier 2), 30 supplies, few losses; the Commander's loot bonus counts for gold only", JSON.stringify([T.win1, T.win2, T.win2mul]));
check(!T.lose12.won && T.lose12.lost === 3 && T.lose12.gold === 0 && T.lose12.cash === 0 && T.lose12.stock === 0 && T.lose1.lost === 1, "a loss costs a quarter of the party (at least 1) and brings nothing", JSON.stringify([T.lose12, T.lose1]));
check(T.sent && !T.sentAgain && !T.tooMany && T.mission.start === 1e12 && T.mission.seed === 99 && (T.mission.tier === 1 || T.mission.tier === 2) && T.awayNow.away === T.mission.troops && T.awayNow.deployed === 60 - T.mission.troops, "a trip is sent once, with its start and its dice kept; it cannot be sent twice or with more than the limit", JSON.stringify(T.mission));
check(T.legs.join() === "out,out,away,away,back,back,done", "by the clock it is out for 15 seconds, in the cave for 90, then back for 15", T.legs.join());
check(T.early2 === null && T.finish.stillThere && T.finish.mission === null && T.finish.again === null && T.finishSame && T.untouchedElse, "a trip that is not over changes nothing; at 120 seconds its result is applied once, the same one the dice give, and nothing else in the base changes", JSON.stringify(T.finish));
check(T.win.stock === 100 && T.win.gold === 25 && T.win.cash === 10 && T.win.soldiers === 60 && near(T.lossRun.stock, 90 - 13.333, 0.01) && T.lossRun.gold === 0 && T.lossRun.cash === 0 && T.lossRun.soldiers === 57 && T.lossRun.lost === 3, "a win restocks the tavern (to at most 100) and pays; a loss only costs troops", JSON.stringify([T.win, T.lossRun]));
check(/^The scouts are back: \+20 gold, \+10 cash, tavern restocked\.$/.test(T.text[0]) && T.text[1] === "The scouts came back with nothing and lost 3 troops." && /lost 1 troop\.$/.test(T.text[2]), "the toasts read as plain sentences", T.text.join(" | "));

// ---------------------------------------------------------------- 2. the screen
const base = () => b.evalJs("(() => { const i = map.info().base; return { layer: i.layer, stop: i.stop, leg: i.leg, active: i.active }; })()");
const arrive = async (layer, stop = null) => {
  await b.waitFor(`(() => { const i = map.info().base; return i.layer === "${layer}" && i.stop === ${JSON.stringify(stop)} && !i.leg; })()`, 40000);
  await wait(250);
};
const cardText = () => b.evalJs(`document.querySelector(".bv .card").innerText`);
await b.evalJs("map.profile.loot = 170; map.base.onChange(); 0");
const closed = await b.evalJs(`map.base.isOpen`);
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyB" })); 0`);
await arrive("surface");
const onSurface = await b.evalJs(`({ open: map.base.isOpen, bar: document.querySelector(".bv .bar").innerText, btn: document.querySelector(".mh .basebtn").textContent })`);
check(!closed && onSurface.open && /TRAINING/.test(onSurface.bar) && /VAULT/.test(onSurface.bar) && /BACK TO MAP/.test(onSurface.btn), "B flies home to the base, and the place bar is there", onSurface.btn);
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" })); 0`);
await arrive("hold", "training");
const opened = await cardText();
check(/TRAINING GROUND/.test(opened) && /ARCHERS LEVEL 1 OF 5/.test(opened) && /TRAIN 10 ARCHERS FOR 60 GOLD/.test(opened), "key 1 goes down the hatch to the training ground and shows the real level and prices");
check(/UPGRADE FOR 100 GOLD/.test(opened), "and shows what the next archer level costs");
// Driving is off while the base is open.
const where0 = await b.evalJs("({ x: map.truck.s.x, z: map.truck.s.z })");
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" })); 0`);
await wait(1500);
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" })); 0`);
const where1 = await b.evalJs("({ x: map.truck.s.x, z: map.truck.s.z })");
check(Math.hypot(where1.x - where0.x, where1.z - where0.z) < 0.05, "the truck does not drive while the base is open");
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })); 0`);
await wait(500);
check((await base()).stop === null && (await b.evalJs(`document.querySelector(".bv .card").classList.contains("off")`)), "Esc closes the card");
// Buy through the real buttons.
await b.evalJs(`map.base.open("mansion", true); 0`);
await arrive("hold", "training");
await b.evalJs(`document.querySelector('[data-act="train"]').click(); 0`);
const trained = await b.evalJs(`({ level: map.profile.level, loot: map.profile.loot, text: document.querySelector(".bv .card").innerText })`);
check(trained.level === 2 && trained.loot === 70 && /LEVEL 2 OF 5/.test(trained.text) && /Archers are now level 2/.test(trained.text), "the UPGRADE button spends the gold and the screen says so", `level ${trained.level}, gold ${trained.loot}`);
const poorBtn = await b.evalJs(`(() => { const b = document.querySelector('.bv [data-act="train"]'); return b ? { disabled: b.disabled, label: b.textContent } : { disabled: true, label: [...document.querySelectorAll(".bv .card .btn")].map((x) => x.textContent).join("|") }; })()`);
check(poorBtn.disabled && /NEED 130 MORE GOLD/.test(poorBtn.label), "when it cannot be afforded the button says how much is missing", poorBtn.label);
await b.evalJs(`document.querySelector('[data-act="batch"]').click(); 0`);
// The card is drawn again on a later frame, which a busy machine can be slow to give.
await b.waitFor(`/A batch of 10 archers is training/.test(document.querySelector(".bv .card").innerText)`, 5000);
const started = await b.evalJs(`({ soldiers: map.profile.soldiers, convoy: map.convoy.soldiers, loot: map.profile.loot, batch: !!map.profile.batch, text: document.querySelector(".bv .card").innerText })`);
check(started.soldiers === 30 && started.loot === 10 && started.batch && /A batch of 10 archers is training/.test(started.text) && /left/.test(started.text), "TRAIN 10 ARCHERS takes the gold at once and starts the clock; the soldiers are not there yet", `${started.soldiers} soldiers, gold ${started.loot}`);
const busyBtn = await b.evalJs(`document.querySelector('.bv [data-act="batch"]')`);
check(busyBtn === null, "no second batch can be started while one is training");
const lane = await b.evalJs(`({ lane: !!document.querySelector(".bv .card .prog i") })`);
check(lane.lane, "the card shows a progress bar for the batch");
// The batch finishes by the clock.
await b.evalJs(`map.profile.batch.start -= map.econ.ECON.batchMs; 0`);
await b.waitFor("map.profile.soldiers === 40", 20000);
const recruited = await b.evalJs(`({ soldiers: map.profile.soldiers, convoy: map.convoy.soldiers, trucks: map.convoy.trucks, batch: map.profile.batch, toast: document.querySelector(".mh .toast").textContent })`);
check(recruited.soldiers === 40 && recruited.convoy === 30 && recruited.trucks === 3 && recruited.batch === null, "when the time is up ten archers join the army; with 3 trucks the convoy still carries 30 and the ten wait for a truck", `${recruited.soldiers} soldiers, convoy ${recruited.convoy}, ${recruited.trucks} trucks`);
check(/10 archers finished training/.test(recruited.toast), "and a message says so", recruited.toast);
await b.evalJs(`map.base.open("vault", true); 0`);
await arrive("hold", "vault");
const vault = await cardText();
check(/Gold/.test(vault) && /\b10\b/.test(vault) && /No fights yet/.test(vault), "the vault shows the real gold, and an empty log says how to fill it");
await b.evalJs("map.base.close(); 0");
await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 40000);

// The test keys for free soldiers are off in a real game, and the BASE button does not take the keyboard.
const keys = await b.evalJs(`(() => { const before = map.convoy.soldiers; window.dispatchEvent(new KeyboardEvent("keydown", { code: "Equal" })); window.dispatchEvent(new KeyboardEvent("keyup", { code: "Equal" })); const btn = document.querySelector(".mh .basebtn"); btn.click(); const open = map.base.isOpen; return { before, after: map.convoy.soldiers, open, focus: document.activeElement === btn, tab: btn.tabIndex }; })()`);
check(keys.after === keys.before, "the = key does not hand out free soldiers", `${keys.before} -> ${keys.after}`);
check(keys.open && !keys.focus && keys.tab === -1, "the BASE button goes home and never holds the keyboard");
await arrive("surface");
await b.evalJs("map.base.close(); 0");
await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 40000);

// ---------------------------------------------------------------- 3. saved in the browser
// A batch in training is saved with the clock it started on.
await b.evalJs("map.profile.loot = 70; map.base.onChange(); map.econ.startBatch(map.profile, Date.now()); map.base.onChange(); 0");
await b.evalJs("location.reload()");
await mapReady();
const reloaded = await b.evalJs(`({ soldiers: map.profile.soldiers, level: map.profile.level, loot: map.profile.loot, convoy: map.convoy.soldiers, left: map.profile.batch ? map.econ.batchLeft(map.profile, Date.now()) : -1 })`);
check(reloaded.soldiers === 40 && reloaded.level === 2 && reloaded.loot === 10 && reloaded.convoy === 30 && reloaded.left > 100000, "reload the page and the base is still there, with the batch still training", JSON.stringify(reloaded));
// Close the game with the batch nearly done, come back later: the soldiers are in the ranks and a message says so.
await b.evalJs(`(() => { const p = JSON.parse(localStorage.getItem("whiteout.profile")); p.batch.start -= map.econ.ECON.batchMs; localStorage.setItem("whiteout.profile", JSON.stringify(p)); })()`);
await b.evalJs("location.reload()");
await mapReady();
await b.waitFor("map.profile.soldiers === 50", 20000);
const later = await b.evalJs(`({ soldiers: map.profile.soldiers, convoy: map.convoy.soldiers, trucks: map.convoy.trucks, batch: map.profile.batch, ranks: map.info().base.ranks, toast: document.querySelector(".mh .toast").textContent, saved: JSON.parse(localStorage.getItem("whiteout.profile")) })`);
check(later.soldiers === 50 && later.convoy === 30 && later.trucks === 3 && later.batch === null && later.ranks === 50 && /10 archers finished training/.test(later.toast) && later.saved.soldiers === 50 && later.saved.batch === null, "a batch that finished while the game was closed is collected on load: ten more soldiers, a message, and it is saved", `${later.soldiers} soldiers, "${later.toast}"`);

// A truck on the line and a scouting trip that is out are saved with their clocks; and ones that ran out while the game was closed are
// applied once on the next load.
await b.evalJs(`(() => {
  const E = map.econ, S = E.Scouting, p = map.profile, now = Date.now();
  p.loot = 500; p.cash = 200; p.soldiers = 60; p.trucks = 6; p.stock = 50; p.stockAt = now; p.jarvisAuto = false;
  E.startTruck(p, now);
  let seed = 1; while (!S.resolve({ tier: 1, troops: 12, winChance: 0.8 }, seed).won) seed++;
  S.sendMission(p, { tier: 1, troops: 12, winChance: 0.8, reason: "", eta: 120 }, now, seed);
  map.base.onChange();
  window.__before = { trucks: p.trucks, loot: p.loot, cash: p.cash, soldiers: p.soldiers, seed, truckStart: p.truck.start, missionStart: p.mission.start };
  return true;
})()`);
await b.evalJs("location.reload()");
await mapReady();
const reTruck = await b.evalJs(`(() => { const p = map.profile; return { b: window.__before, truck: p.truck && p.truck.start, mission: p.mission && { ...p.mission }, trucks: p.trucks, soldiers: p.soldiers, convoy: map.convoy.soldiers, rigs: map.convoy.trucks, away: map.econ.awayOf(p), left: map.econ.truckLeft(p, Date.now()) }; })()`);
const saved1 = await b.evalJs(`JSON.parse(localStorage.getItem("whiteout.profile"))`);
check(saved1.truck && saved1.mission && saved1.mission.troops === 12 && saved1.mission.tier === 1 && saved1.mission.seed > 0 && saved1.trucks === 6 && saved1.soldiers === 60, "a truck on the line and a trip that is out are saved, with their start times and dice", JSON.stringify({ truck: saved1.truck, mission: saved1.mission }));
check(reTruck.truck === saved1.truck.start && reTruck.mission.seed === saved1.mission.seed && reTruck.left > 15000 && reTruck.away === 12 && reTruck.convoy === 48 && reTruck.rigs === 5, "after a reload the truck is still on the line, the trip is still out with the same dice, and the convoy is the 48 who are home", JSON.stringify({ left: reTruck.left, away: reTruck.away, convoy: reTruck.convoy, rigs: reTruck.rigs }));
const seedOf = saved1.mission.seed;
const want = await b.evalJs(`(() => { const o = map.econ.Scouting.resolve({ tier: 1, troops: 12, winChance: 0.8 }, ${seedOf}); return o; })()`);
await b.evalJs(`(() => { const p = JSON.parse(localStorage.getItem("whiteout.profile")); p.truck.start -= map.econ.ECON.truckMs; p.mission.start -= map.econ.ECON.scoutMs; localStorage.setItem("whiteout.profile", JSON.stringify(p)); })()`);
await b.evalJs("location.reload()");
await mapReady();
await b.waitFor("map.profile.mission === null && map.profile.truck === null", 20000);
const closed2 = await b.evalJs(`({ trucks: map.profile.trucks, soldiers: map.profile.soldiers, loot: map.profile.loot, cash: map.profile.cash, stock: map.profile.stock, mission: map.profile.mission, convoy: map.convoy.soldiers, toast: document.querySelector(".mh .toast").textContent, saved: JSON.parse(localStorage.getItem("whiteout.profile")) })`);
check(closed2.trucks === 7 && closed2.saved.trucks === 7 && closed2.saved.truck === null && closed2.saved.mission === null, "a truck that was finished while the game was closed is in the garage on load, and saved", `${closed2.trucks} trucks`);
check(want.won && closed2.soldiers === 60 - want.lost && closed2.loot === 380 + want.gold && closed2.cash === 160 + want.cash && closed2.stock > 70 && /^The scouts are back: \+\d+ gold, \+\d+ cash, tavern restocked\./.test(closed2.toast) && closed2.convoy === 60, "a trip that ended while the game was closed is applied on load with the result its dice give, a toast says so, and the scouts are back in the convoy", `"${closed2.toast}"`);
await b.evalJs("location.reload()");
await mapReady();
await wait(800);
const twice = await b.evalJs(`({ soldiers: map.profile.soldiers, cash: map.profile.cash, loot: map.profile.loot, trucks: map.profile.trucks })`);
check(twice.soldiers === closed2.soldiers && twice.cash === closed2.cash && twice.loot === closed2.loot && twice.trucks === 7, "and it is applied only once (a second reload changes nothing)", JSON.stringify(twice));
await b.goto(`${URL}/?map&noauto&clean&noprofile`);
await mapReady();
const off = await b.evalJs(`({ soldiers: map.profile.soldiers, level: map.profile.level, loot: map.profile.loot })`);
await b.evalJs("map.profile.loot = 9999; map.base.onChange(); map.econ.startBatch(map.profile, Date.now()); map.base.onChange(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
const still = await b.evalJs("map.profile.loot");
check(off.level === 1 && off.loot === 0 && still === twice.loot, "?noprofile starts fresh and does not touch the saved base", `fresh level ${off.level}, saved loot ${still}`);
await b.goto(`${URL}/?map&noauto&clean&soldiers=150`);
await mapReady();
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Equal" })); 0`);
const test = await b.evalJs(`({ soldiers: map.convoy.soldiers, saved: JSON.parse(localStorage.getItem("whiteout.profile")).soldiers })`);
check(test.soldiers === 160 && test.saved === twice.soldiers, "a test setup (?soldiers=N) can change the convoy without touching the saved base", `convoy ${test.soldiers}, saved ${test.saved}`);
await b.evalJs(`localStorage.setItem("whiteout.profile", "{not json"); 0`);
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
check((await b.evalJs("map.profile.soldiers")) === 30 && (await b.evalJs("map.profile.level")) === 1, "a damaged save is ignored, the base starts fresh");

// ---------------------------------------------------------------- 4. a fight costs soldiers, and trained archers are stronger
await b.evalJs(`(() => { map.profile.loot = 400; map.profile.level = 3; map.base.onChange(); return true; })()`);
await b.evalJs(`(() => { const o = map.outposts.list.filter((c) => c.tier >= 2).sort((a, c) => a.tier - c.tier)[0]; window.__cave = o.id; map.goToOutpost(o.id); })()`);
await wait(300);
await b.evalJs("map.lockCave(window.__cave)");
let arrived = false;
for (let i = 0; i < 120 && !arrived; i++) {
  await wait(1000);
  arrived = (await b.evalJs("map.info().pilot")) === "arrived";
}
check(arrived, "the convoy arrives at a cave");
const tier = await b.evalJs("map.outposts.get(window.__cave).tier");
// The tavern is running dry: the soldiers go in thirsty (the supplies are read when the convoy walks into the cave).
await b.evalJs("(() => { map.profile.stock = 10; map.profile.stockAt = Date.now(); return true; })()");
await b.evalJs("map.enterCave()");
await b.waitFor(`window.game?.ready && game.cave`, 120000);
const inside = await b.evalJs(`({ n: game.arena.bowmen.count, soldiers: game.arena.bowmen.soldiers, dmg: game.arena.bowmen.damage, cd: game.arena.bowmen.cooldown })`);
const moodIn = await b.evalJs(`game.setup.mood`);
check(inside.soldiers === 30 && Math.abs(inside.dmg - 14 * 1.6 * 0.95) < 0.01 && Math.abs(inside.cd - 8.8) < 0.01 && moodIn === 1, "in the cave the archers are the trained ones: level 3 hits for 22, and for 5% less because the soldiers are thirsty (the supplies were 10); the meter fills as fast", `${inside.n} archers, ${inside.dmg.toFixed(1)} per arrow, ${inside.cd.toFixed(1)} s, mood ${moodIn}`);
await b.waitFor("game.arena.enemies.length > 0", 60000);
await b.evalJs(`(() => { game.debug.god = false; game.arena.hurtPlayer(game.player, 9999, { x: 0, z: 0 }, 0); return true; })()`);
await b.waitFor(`game.state === "lost"`, 30000);
await b.evalJs("game.leaveCave()");
await mapReady();
await wait(600);
const lost = await b.evalJs(`({ soldiers: map.profile.soldiers, convoy: map.convoy.soldiers, trucks: map.convoy.trucks, loot: map.profile.loot, log: map.profile.log[0], toast: document.querySelector(".mh .toast").textContent, saved: JSON.parse(localStorage.getItem("whiteout.profile")).soldiers })`);
check(lost.soldiers === 22 && lost.convoy === 22 && lost.trucks === 3, "a lost fight costs a quarter of the soldiers (8 of 30) and the convoy shrinks", `${lost.soldiers} left, ${lost.trucks} trucks`);
check(/SOLDIERS LOST/.test(lost.toast) && lost.log.lost === 8 && lost.log.result === "lost" && lost.loot === 400, "the screen says so, the vault logs it, and no loot is lost", lost.toast);
check(lost.saved === 22, "and it is saved: the soldiers stay lost after a reload", String(lost.saved));
await b.evalJs("map.base.open('vault', true)");
await arrive("hold", "vault");
check(/Lofi fell/.test(await cardText()), "the vault lists the fight");
await b.evalJs("map.base.close(); 0");
await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 40000);

// Trained archers clear a tier 1 cave sooner. Lofi stands still and the Cub is out of the fight; the volley is called for
// the test as if the meter had filled, at the same pace for both levels, so the arrows' strength is what differs. One fight
// can take from 11 to 41 seconds by its dice alone, so the same 40 seeds are played at each level, in the simulation only.
const clearTimes = await b.evalJs(`(async () => {
  const { setupArena, startRun, Recorder } = await import("/src/sim/Replay.ts");
  const { Arena } = await import("/src/world/Arena.ts");
  const idle = { move: { x: 0, z: 0 }, stick: { x: 0, y: 0 }, light: false, heavy: false, dodge: false, toss: false, order: false, lock: false, confirm: false, pause: false, camera: false, any: false };
  const clear = (level, seed) => {
    const rec = new Recorder({ forward: () => ({ x: 1, z: 0 }), firstPerson: () => false });
    rec.clear(seed);
    const a = new Arena({ rumble() {} }, rec);
    setupArena(a, { seed, tier: 1, soldiers: 6, level, power: null, mood: 0 });
    startRun(a, seed);
    let next = 0;
    for (let n = 0; n < 12000 && a.state !== "won"; n++) {
      a.player.hp = a.player.maxHp;
      Object.assign(a.cub, { x: 40, px: 40, z: 26, pz: 26, state: "down", t: 0 });
      const e = a.enemies.find((x) => x.targetable);
      const volley = !!e && !a.bowmen.area && a.elapsed >= next;
      if (volley) { next = a.elapsed + 6; a.player.lock = e; a.charge = 1; }
      a.tick(rec.next({ ...idle, volley }));
    }
    return a.state === "won" ? a.elapsed : 999;
  };
  const mean = (level) => Array.from({ length: 40 }, (_, i) => clear(level, 1000 + i * 77)).reduce((x, y) => x + y, 0) / 40;
  return { one: mean(1), three: mean(3) };
})()`);
check(clearTimes.three < clearTimes.one - 1 && clearTimes.one < 200, "six level 3 archers clear a tier 1 cave sooner than six level 1 archers, over 40 fights", `${clearTimes.three.toFixed(1)} s vs ${clearTimes.one.toFixed(1)} s`);

// Morale in the cave: fine, thirsty and unhappy soldiers hit x1, x0.95 and x0.85, and the mood goes into the setup the replay is given.
const hits = [];
for (const mood of [0, 1, 2]) {
  await b.goto(`${URL}/?cave=1&noauto&archers=6&archerlevel=3&mood=${mood}`);
  await b.waitFor("window.game?.ready && game.arena.ticks > 10", 120000);
  hits.push(await b.evalJs(`({ dmg: game.arena.bowmen.damage, cd: game.arena.bowmen.cooldown, mood: game.setup.mood })`));
}
check(Math.abs(hits[0].dmg - 22.4) < 0.01 && Math.abs(hits[1].dmg / hits[0].dmg - 0.95) < 1e-6 && Math.abs(hits[2].dmg / hits[0].dmg - 0.85) < 1e-6 && hits.every((h, i) => h.mood === i && h.cd === hits[0].cd), "in a cave thirsty soldiers' arrows hit x0.95 and unhappy ones x0.85, as fast as before, and the mood is in the fight's setup", hits.map((h) => h.dmg.toFixed(2)).join(" / "));

const errs = b.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
check(errs.length === 0, "no console errors", errs.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall base checks passed");
process.exit(failed ? 1 : 0);

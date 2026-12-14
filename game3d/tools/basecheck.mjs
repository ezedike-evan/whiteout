// Base and growth checks (M10): loot buys soldiers and better archers, fights cost soldiers, and all of it is saved in the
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
  const p = E.newProfile();
  const start = { ...p };
  const poorRecruit = E.recruit(p), poorUpgrade = E.upgrade(p);
  const untouched = p.loot === 0 && p.soldiers === start.soldiers && p.level === 1;
  p.loot = 60;
  const r1 = E.recruit(p);
  const afterRecruit = { loot: p.loot, soldiers: p.soldiers };
  p.loot = 100000;
  const levels = [];
  let spent = 0;
  while (true) { const before = p.loot; const r = E.upgrade(p); if (!r.ok) { levels.push(r.reason); break; } spent += before - p.loot; levels.push(p.level); }
  const q = E.newProfile(); q.loot = 1e6; q.soldiers = E.ECON.maxSoldiers - 10;
  const toMax = E.recruit(q), full = E.recruit(q);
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
  const e1 = E.applyResult(one, { tier: 4, result: "won", loot: 220 });
  const e2 = E.applyResult(one, { tier: 4, result: "retreat", loot: 0 });
  return { poorRecruit, poorUpgrade, untouched, r1, afterRecruit, levels, spent, toMax: toMax.ok, full, st, cas, logN: log.log.length, wins: log.cleared, one: { loot: one.loot, soldiers: one.soldiers, cleared: one.cleared, e1, e2 } };
})()`);
check(R.poorRecruit.ok === false && R.poorRecruit.reason === "poor" && R.poorRecruit.need === 60 && R.poorUpgrade.ok === false && R.poorUpgrade.need === 100 && R.untouched, "with no loot nothing can be bought, and it says how much is missing", `${R.poorRecruit.need} and ${R.poorUpgrade.need}`);
check(R.r1.ok && R.afterRecruit.loot === 0 && R.afterRecruit.soldiers === 40, "60 loot buys 10 soldiers", JSON.stringify(R.afterRecruit));
check(R.levels.join() === "2,3,4,5,max" && R.spent === 1500, "archers train from level 1 to 5 for 100, 200, 400 and 800 loot, then stop", `${R.levels.join()} for ${R.spent}`);
check(R.toMax && R.full.ok === false && R.full.reason === "max", "the barracks stop at 200 soldiers");
check(R.st.every((s, i) => i === 0 || (s.damageMul > R.st[i - 1].damageMul && s.cooldownMul < R.st[i - 1].cooldownMul)) && R.st[0].damageMul === 1 && R.st[0].cooldownMul === 1, "every archer level hits harder and shoots sooner", R.st.map((s) => `x${s.damageMul.toFixed(2)}/${s.cooldownMul.toFixed(2)}`).join(" "));
check(R.cas.win.join() === "0,1,2,2,4" && R.cas.lose === 8 && R.cas.retreat === 0, "soldiers are lost in fights: more for harder caves, most when Lofi falls, none for a retreat", `win ${R.cas.win.join("/")}, lose ${R.cas.lose}, retreat ${R.cas.retreat}`);
check(R.cas.floor12 === 2 && R.cas.floor10 === 0 && R.cas.floor0 === 0, "but the convoy never drops below 10 soldiers", `${R.cas.floor12}, ${R.cas.floor10}, ${R.cas.floor0}`);
check(R.logN === 5 && R.wins === 4, "the vault remembers the last 5 fights; only wins count as cleared", `${R.logN} entries, ${R.wins} cleared`);
check(R.one.loot === 220 && R.one.cleared === 1 && R.one.e1.lost === 2 && R.one.e2.loot === 0 && R.one.soldiers === 28, "a win pays loot and costs soldiers; a retreat pays nothing", JSON.stringify(R.one));

// ---------------------------------------------------------------- 2. the screen
await b.evalJs("map.profile.loot = 170; map.base.onChange(); 0");
const closed = await b.evalJs(`getComputedStyle(document.querySelector(".bv")).display`);
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyB" })); 0`);
const opened = await b.evalJs(`({ display: getComputedStyle(document.querySelector(".bv")).display, text: document.querySelector(".bv .card").innerText })`);
check(closed === "none" && opened.display === "flex" && /LOFI'S LODGE/.test(opened.text) && /ARCHERS LEVEL 1 OF 5/.test(opened.text), "B opens the lodge on the mansion", `"${opened.text.split("\n")[0]}"`);
check(/TRAIN FOR 100 LOOT/.test(opened.text), "and shows what the next archer level costs");
// Driving is off while it is open.
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" })); 0`);
await wait(1500);
const speedOpen = await b.evalJs("map.info().kmh ?? Math.hypot(map.truck.s.vx ?? 0, map.truck.s.vz ?? 0)");
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" })); window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })); 0`);
check((await b.evalJs(`getComputedStyle(document.querySelector(".bv")).display`)) === "none", "Esc closes it");
check(!speedOpen || speedOpen < 1, "the truck does not drive while the lodge is open", String(speedOpen));
// Buy through the real buttons.
await b.evalJs(`map.base.open("mansion"); document.querySelector('[data-act="train"]').click(); 0`);
const trained = await b.evalJs(`({ level: map.profile.level, loot: map.profile.loot, text: document.querySelector(".bv .card").innerText })`);
check(trained.level === 2 && trained.loot === 70 && /LEVEL 2 OF 5/.test(trained.text) && /Archers are now level 2/.test(trained.text), "the TRAIN button spends the loot and the screen says so", `level ${trained.level}, loot ${trained.loot}`);
const poorBtn = await b.evalJs(`(() => { const b = document.querySelector('.bv [data-act="train"]'); return { disabled: b.disabled, label: b.textContent }; })()`);
check(poorBtn.disabled && /NEED 130 MORE LOOT/.test(poorBtn.label), "when it cannot be afforded the button says how much is missing", poorBtn.label);
await b.evalJs(`map.base.open("barracks"); document.querySelector('[data-act="recruit"]').click(); 0`);
const recruited = await b.evalJs(`({ soldiers: map.profile.soldiers, convoy: map.convoy.soldiers, trucks: map.convoy.trucks, loot: map.profile.loot, text: document.querySelector(".bv .card").innerText })`);
check(recruited.soldiers === 40 && recruited.convoy === 40 && recruited.trucks === 4 && recruited.loot === 10, "recruiting adds ten soldiers, and a fourth truck joins the convoy at once", `${recruited.soldiers} soldiers, ${recruited.trucks} trucks, loot ${recruited.loot}`);
await b.evalJs(`map.base.open("vault")`);
const vault = await b.evalJs(`document.querySelector(".bv .card").innerText`);
check(/10 LOOT/.test(vault) && /The vault is empty/.test(vault), "the vault shows the loot, and an empty log says how to fill it");
await b.evalJs("map.base.close(); 0");

// The test keys for free soldiers are off in a real game, and the BASE button does not take the keyboard.
const keys = await b.evalJs(`(() => { const before = map.convoy.soldiers; window.dispatchEvent(new KeyboardEvent("keydown", { code: "Equal" })); window.dispatchEvent(new KeyboardEvent("keyup", { code: "Equal" })); const btn = document.querySelector(".mh .basebtn"); btn.click(); const open = map.base.isOpen; map.base.close(); return { before, after: map.convoy.soldiers, open, focus: document.activeElement === btn, tab: btn.tabIndex }; })()`);
check(keys.after === keys.before, "the = key does not hand out free soldiers", `${keys.before} -> ${keys.after}`);
check(keys.open && !keys.focus && keys.tab === -1, "the BASE button opens the lodge and never holds the keyboard");

// ---------------------------------------------------------------- 3. saved in the browser
await b.evalJs("location.reload()");
await mapReady();
const reloaded = await b.evalJs(`({ soldiers: map.profile.soldiers, level: map.profile.level, loot: map.profile.loot, convoy: map.convoy.soldiers })`);
check(reloaded.soldiers === 40 && reloaded.level === 2 && reloaded.loot === 10 && reloaded.convoy === 40, "reload the page and the base is still there", JSON.stringify(reloaded));
await b.goto(`${URL}/?map&noauto&clean&noprofile`);
await mapReady();
const off = await b.evalJs(`({ soldiers: map.profile.soldiers, level: map.profile.level, loot: map.profile.loot })`);
await b.evalJs("map.profile.loot = 9999; map.base.onChange(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
const still = await b.evalJs("map.profile.loot");
check(off.level === 1 && off.loot === 0 && still === 10, "?noprofile starts fresh and does not touch the saved base", `fresh level ${off.level}, saved loot ${still}`);
await b.goto(`${URL}/?map&noauto&clean&soldiers=150`);
await mapReady();
await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Equal" })); 0`);
const test = await b.evalJs(`({ soldiers: map.convoy.soldiers, saved: JSON.parse(localStorage.getItem("whiteout.profile")).soldiers })`);
check(test.soldiers === 160 && test.saved === 40, "a test setup (?soldiers=N) can change the convoy without touching the saved base", `convoy ${test.soldiers}, saved ${test.saved}`);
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
await b.evalJs("map.enterCave()");
await b.waitFor(`window.game?.ready && game.cave`, 120000);
const inside = await b.evalJs(`({ n: game.arena.bowmen.count, soldiers: game.arena.bowmen.soldiers, dmg: game.arena.bowmen.damage, cd: game.arena.bowmen.cooldown })`);
check(inside.soldiers === 30 && Math.abs(inside.dmg - 14 * 1.6) < 0.01 && Math.abs(inside.cd - 8.8) < 0.01, "in the cave the archers are the trained ones: level 3 hits for 22 and fills the meter faster", `${inside.n} archers, ${inside.dmg.toFixed(1)} per arrow, ${inside.cd.toFixed(1)} s`);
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
await b.evalJs("map.base.open('vault')");
check(/Lofi fell/.test(await b.evalJs(`document.querySelector(".bv .card").innerText`)), "the vault lists the fight");
await b.evalJs("map.base.close(); 0");

// Trained archers clear a tier 1 cave sooner. Lofi stands still and the Cub is out of the fight; the volley is called for
// the test as if the meter had filled, at the same pace for both levels, so the arrows' strength is what differs.
const clearTime = async (level) => {
  await b.goto(`${URL}/?cave=1&noauto&archers=6&archerlevel=${level}`);
  await b.waitFor("window.game?.ready && game.arena.ticks > 100", 120000);
  await b.evalJs(`(() => { game.debug.god = true; game.debug.fakeLock = true; game.debug.speed = 8; const c = game.cub; c.x = c.px = 40; c.z = c.pz = 26; c.state = "down"; return true; })()`);
  await b.evalJs(`(() => { let next = 0; window.__call = setInterval(() => { game.cub.state = "down"; game.cub.t = 0; const a = game.arena, e = a.enemies.find((x) => x.targetable); if (e && !a.bowmen.area && a.elapsed >= next) { next = a.elapsed + 6; game.player.lock = e; a.charge = 1; game.input.inject("volley"); } }, 20); return true; })()`);
  await b.waitFor(`game.arena.state === "won" || game.arena.elapsed > 200`, 200000);
  await b.evalJs(`clearInterval(window.__call)`);
  return b.evalJs(`game.arena.state === "won" ? game.arena.elapsed : 999`);
};
const t1 = [await clearTime(1), await clearTime(1)];
const t3 = [await clearTime(3), await clearTime(3)];
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
check(avg(t3) < avg(t1), "six level 3 archers clear a tier 1 cave sooner than six level 1 archers", `${avg(t3).toFixed(1)} s vs ${avg(t1).toFixed(1)} s`);

const errs = b.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
check(errs.length === 0, "no console errors", errs.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall base checks passed");
process.exit(failed ? 1 : 0);

// The whole loop, played through (M9): on the map, pick a cave, the convoy drives itself there, go in, the archers and Lofi
// fight (the soldiers the convoy brought stand on the ledges), come back, the cave has sunk, the loot is counted, a new cave
// rises, and again. Three wins in a row, then a lost fight, which must leave the cave standing and the loot alone.
// Needs the dev server (npm run dev) on :5200. Takes a few minutes: the convoy really drives.
//
//   node tools/loop.mjs [--port 9395] [--url http://localhost:5200] [--rounds 3]

import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9395));
const URL = arg("url", "http://localhost:5200");
const ROUNDS = Number(arg("rounds", 3));
const LOOT = [40, 80, 140, 220, 400];
const b = await launch({ port: PORT });
let failed = 0;
const t0 = Date.now();
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  [${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s] ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mapReady = () => b.waitFor("window.map?.ready", 120000);

/** Lock the nearest open cave of tier <= maxTier and wait for the convoy to arrive. Returns its tier, or 0. */
async function driveToCave(maxTier) {
  const id = await b.evalJs(`(() => {
    const t = map.truck.s;
    const open = map.outposts.list.filter((o) => o.state === "open" && o.tier <= ${maxTier}).sort((a, c) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(c.x - t.x, c.z - t.z));
    return open.length ? open[0].id : null;
  })()`);
  if (id === null) return 0;
  await b.evalJs(`map.lockCave(${id})`);
  for (let i = 0; i < 160; i++) {
    await wait(1000);
    if ((await b.evalJs("map.info().pilot")) === "arrived") break;
  }
  const s = await b.evalJs(`({ pilot: map.info().pilot, tier: map.outposts.get(${id})?.tier ?? 0 })`);
  return s.pilot === "arrived" ? { id, tier: s.tier } : 0;
}

// Start from a fresh map, close to home so the first caves are the easy ones.
await b.goto(`${URL}/?map&noprofile&noauto&clean&soldiers=30`);
await mapReady();
const start = await b.evalJs(`({ n: map.outposts.list.length, soldiers: map.convoy.soldiers, loot: map.loot, cleared: map.cleared })`);
check(start.n === 14 && start.soldiers === 30 && start.loot === 0 && start.cleared === 0, "the map opens with 14 caves, 30 soldiers and nothing earned", JSON.stringify(start));

let expectLoot = 0;
for (let round = 1; round <= ROUNDS; round++) {
  const cave = await driveToCave(3);
  check(!!cave, `round ${round}: the convoy drives to a cave by itself and arrives`, cave ? `tier ${cave.tier}` : "never arrived");
  if (!cave) break;
  const before = await b.evalJs(`({ soldiers: map.convoy.soldiers, n: map.outposts.list.length, x: map.truck.s.x, z: map.truck.s.z })`);
  const url = await b.evalJs("map.enterCave()");
  check(typeof url === "string" && url.startsWith(`?cave=${cave.tier}`), `round ${round}: Enter goes into the tier ${cave.tier} cave`);
  await b.waitFor(`window.game?.ready && game.cave && game.cave.tier === ${cave.tier}`, 120000);
  const archers = await b.evalJs("({ n: game.arena.bowmen.count, soldiers: game.arena.bowmen.soldiers })");
  check(archers.n === Math.min(before.soldiers, 33) && archers.soldiers === before.soldiers, `round ${round}: the convoy's soldiers are the archers`, `${archers.n} archers for ${archers.soldiers} soldiers`);
  // Lofi plays as a real player would (the bot) and the archers shoot; nothing is cheated.
  await installBot(b, { god: true, speed: 6 });
  await b.evalJs("game.debug.stay = false");
  await b.waitFor(`game.state === "won" || game.state === "lost"`, 240000);
  const fight = await b.evalJs("({ state: game.state, kills: game.arena.kills, shots: game.arena.bowmen.shots, hits: game.arena.bowmen.hits, seconds: Math.round(game.arena.elapsed) })");
  check(fight.state === "won", `round ${round}: the fight is won`, `${fight.kills} kills, ${fight.hits}/${fight.shots} arrows landed, ${fight.seconds} s`);
  check(fight.hits > 0, `round ${round}: the archers took part`, `${fight.hits} hits`);
  await b.evalJs("game.leaveCave()");
  await mapReady();
  await wait(500);
  expectLoot += LOOT[cave.tier - 1];
  const back = await b.evalJs(`({ soldiers: map.convoy.soldiers, x: map.truck.s.x, z: map.truck.s.z, loot: map.loot, cleared: map.cleared, id: ${cave.id}, state: map.outposts.get(${cave.id})?.state ?? "gone", pilot: map.info().pilot, hud: document.querySelector(".mh .loot").textContent })`);
  const fell = await b.evalJs(`map.econ.casualties(${before.soldiers}, ${cave.tier}, "won")`);
  check(back.soldiers === before.soldiers - fell && Math.hypot(back.x - before.x, back.z - before.z) < 3, `round ${round}: back on the map in the same place, less the soldiers the fight cost`, `${before.soldiers} -> ${back.soldiers} (${fell} lost)`);
  check(back.loot === expectLoot && back.cleared === round, `round ${round}: the loot adds up`, `${back.hud} (expected ${expectLoot})`);
  check(back.state === "sinking" || back.state === "gone", `round ${round}: the cleared cave sinks`, back.state);
  await b.waitFor(`!map.outposts.get(${cave.id}) && map.outposts.list.length === 14`, 90000);
  check(true, `round ${round}: a new cave rises, 14 stand again`);
}

// A lost fight: the cave stays, no loot, the convoy is free again.
const lossCave = await driveToCave(2);
check(!!lossCave, "a last cave: the convoy drives there and arrives", lossCave ? `tier ${lossCave.tier}` : "never arrived");
if (lossCave) {
  const lootBefore = await b.evalJs("map.loot");
  await b.evalJs("map.enterCave()");
  await b.waitFor(`window.game?.ready && game.cave`, 120000);
  await b.waitFor("game.arena.enemies.length > 0", 60000);
  await b.evalJs(`(() => { game.debug.god = false; game.arena.hurtPlayer(game.player, 9999, { x: 0, z: 0 }, 0); return true; })()`);
  await b.waitFor(`game.state === "lost"`, 30000);
  await b.evalJs("game.leaveCave()");
  await mapReady();
  await wait(500);
  const lost = await b.evalJs(`({ loot: map.loot, cleared: map.cleared, state: map.outposts.get(${lossCave.id})?.state ?? "gone", pilot: map.info().pilot, locked: map.info().locked, toast: document.querySelector(".mh .toast").textContent })`);
  check(lost.loot === lootBefore && lost.cleared === ROUNDS, "a lost fight earns nothing", `loot ${lost.loot}`);
  check(lost.state === "open" && lost.pilot === "idle" && lost.locked === null, "the cave stands, free again, and the convoy is free", `${lost.state}, ${lost.pilot}`);
  check(/FELL/.test(lost.toast), "and the screen says Lofi fell", lost.toast);
}

const errs = b.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
check(errs.length === 0, "no console errors", errs.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nthe loop is closed");
process.exit(failed ? 1 : 0);

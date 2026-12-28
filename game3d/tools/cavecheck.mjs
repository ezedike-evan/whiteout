// Cave checks (?cave=1..5 and the round trip through the map): the fight inside a cave scales with the tier, opens with a
// camera move, ends by going back to the map with a result, and the map applies it (the cave sinks, loot adds up).
// Needs the dev server (npm run dev) on :5200.
//
//   node tools/cavecheck.mjs [--port 9381] [--url http://localhost:5200]

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9381));
const URL = arg("url", "http://localhost:5200");
const b = await launch({ port: PORT });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Each tier opens, with a cinematic entrance, and the first wave is as tough as the tier says.
const tiers = [];
for (const t of [1, 2, 3, 4, 5]) {
  await b.goto(`${URL}/?cave=${t}&noauto`);
  await b.waitFor("window.game?.ready", 120000);
  await wait(900);
  const early = await b.evalJs(`({ cine: game.arena.cine?.kind ?? null, state: game.state, name: game.cave.name })`);
  await b.waitFor("game.enemies.length > 0", 30000);
  await wait(300);
  const s = await b.evalJs(`({
    state: game.state,
    waves: game.cave.waves.length,
    total: game.cave.waves.reduce((n, w) => n + w.length, 0),
    boss: game.cave.boss,
    hpMul: game.cave.hpMul,
    dmgMul: game.cave.dmgMul,
    loot: game.cave.loot,
    enemies: game.enemies.length,
    hp: game.enemies.map((e) => e.maxHp),
    hud: document.body.innerText.match(/WAVE \\d+\\/\\d+/)?.[0] ?? "",
    ambient: (game.stage.scene.getObjectByName("sky-light") ?? game.stage.ambient).color.getHex(),
    fog: game.stage.scene.fog.color.getHex(),
  })`);
  tiers.push({ t, early, ...s });
}
check(tiers.every((x) => x.early.cine === "enter"), "every cave opens with the entrance camera move", tiers.map((x) => x.early.cine).join(","));
check(tiers.every((x) => x.state === "fight" && x.enemies === x.hp.length && x.enemies > 0), "and then the first wave comes", tiers.map((x) => x.enemies).join(","));
check(tiers.every((x, i) => x.waves === x.t && (i === 0 || x.total > tiers[i - 1].total)), "each tier has one more wave and more enemies than the one below", tiers.map((x) => `${x.waves}w/${x.total}`).join(" "));
check(tiers.every((x, i) => i === 0 || (x.hpMul > tiers[i - 1].hpMul && x.dmgMul >= tiers[i - 1].dmgMul && x.loot > tiers[i - 1].loot)), "tougher, harder-hitting and better-paying as the tier goes up", tiers.map((x) => `x${x.hpMul}/${x.loot}`).join(" "));
check(tiers.filter((x) => x.boss).map((x) => x.t).join() === "5", "only tier 5 ends in a boss");
check(tiers.every((x) => x.hp.every((h) => h === Math.round(30 * x.hpMul))), "enemy health is the base health (30 for an imp) times the tier multiplier", tiers.map((x) => x.hp[0]).join(","));
check(tiers[0].ambient !== tiers[4].ambient && tiers[0].fog !== tiers[4].fog, "tier 1 and tier 5 caves are lit differently", `#${tiers[0].fog.toString(16)} vs #${tiers[4].fog.toString(16)}`);
check(/WAVE 1\/1/.test(tiers[0].hud) && /WAVE 1\/5/.test(tiers[4].hud), "the wave counter shows the cave's own number of waves", `${tiers[0].hud} / ${tiers[4].hud}`);
const tierName = tiers.map((x) => x.early.name);
check(new Set(tierName).size === 5, "each tier has its own name", tierName.join(", "));

// 2. A fight to the end: kill everything wave after wave, win, and the result is ready to hand back.
await b.goto(`${URL}/?cave=2&noauto`);
await b.waitFor("window.game?.ready", 120000);
await b.evalJs("game.debug.god = true; game.debug.stay = true; game.debug.speed = 6;");
const won = await b.evalJs(`new Promise((resolve) => {
  const t0 = performance.now();
  const f = () => {
    for (const e of game.arena.enemies) if (e.targetable) e.onHit(9999, { x: 0, z: -1 }, 0, "slam");
    if (game.state === "won" || performance.now() - t0 > 60000) return resolve({ state: game.state, wave: game.wave, kills: game.arena.kills });
    setTimeout(f, 100);
  };
  f();
})`);
check(won.state === "won" && won.wave === 1, "clearing every wave of a tier 2 cave wins it (no boss)", `${won.state}, wave index ${won.wave}, ${won.kills} kills`);
const res = await b.evalJs(`(game.leaveCave(), JSON.parse(sessionStorage.getItem("whiteout.caveResult")))`);
check(res && res.result === "won" && res.tier === 2 && res.loot === 80 && res.kills >= 9, "leaving saves the result for the map", JSON.stringify(res));

// 3. Losing and retreating hand back a result too.
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready", 120000);
await b.evalJs("game.debug.stay = true");
await wait(3500);
const retreat = await b.evalJs(`(game.leaveCave(), JSON.parse(sessionStorage.getItem("whiteout.caveResult")))`);
check(retreat?.result === "retreat" && retreat.loot === 0, "leaving mid-fight is a retreat with no loot", JSON.stringify(retreat));
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready", 120000);
await b.evalJs("game.debug.stay = true; game.arena.players[0].hp = 1; game.arena.hurtPlayer(game.arena.players[0], 50, { x: 0, z: 0 }, 0);");
await wait(500);
const lost = await b.evalJs(`({ state: game.state, r: (game.leaveCave(), JSON.parse(sessionStorage.getItem("whiteout.caveResult"))) })`);
check(lost.state === "lost" && lost.r.result === "lost" && lost.r.loot === 0, "losing the fight hands back a loss", JSON.stringify(lost.r));

// 4. The whole round trip: drive to a cave on the map, go in, win, and come back to a map where it has sunk.
await b.goto(`${URL}/?map&noprofile&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
// goToOutpost drops the convoy 38 m in front of the mouth, wherever that is: take a cave with no trees around that spot.
await b.evalJs(`(() => {
  const clear = (o) => [30, 38, 48, 58].every((d) => { const near = []; map.env.obstacles(o.x - Math.sin(o.yaw) * d, o.z - Math.cos(o.yaw) * d, 6, near); return !near.length; });
  const easy = map.outposts.list.filter((c) => c.tier <= 2).sort((a, c) => c.tier - a.tier);
  map.goToOutpost((easy.find(clear) ?? easy[0] ?? map.outposts.list[0]).id);
})()`);
await wait(300);
await b.evalJs("map.lockCave()");
let arrived = false;
for (let i = 0; i < 80 && !arrived; i++) {
  await wait(1000);
  arrived = (await b.evalJs("map.info().pilot")) === "arrived";
}
check(arrived, "the convoy drives to the cave by itself and arrives", arrived ? "" : JSON.stringify(await b.evalJs("map.info().pilot")));
const prompt = await b.evalJs(`(() => { const p = document.querySelector(".mh .prompt"); return { shown: getComputedStyle(p).display !== "none", text: p.textContent }; })()`);
check(prompt.shown && /ENTER/.test(prompt.text), "a prompt says it can go in", prompt.text);
const before = await b.evalJs(`({ id: map.info().locked, n: map.outposts.list.length, soldiers: map.convoy.soldiers, x: map.truck.s.x, z: map.truck.s.z, tier: map.outposts.get(map.info().locked).tier })`);
const url = await b.evalJs("map.enterCave()");
check(typeof url === "string" && url.startsWith(`?cave=${before.tier}`), "Enter goes into the cave of that tier", url);
await b.waitFor(`window.game?.ready && game.cave && game.cave.tier === ${before.tier}`, 120000);
await b.evalJs("game.debug.stay = true; game.debug.god = true; game.debug.speed = 6;");
const won2 = await b.evalJs(`new Promise((resolve) => {
  const t0 = performance.now();
  const f = () => {
    for (const e of game.arena.enemies) if (e.targetable) e.onHit(9999, { x: 0, z: -1 }, 0, "slam");
    if (game.state === "won" || performance.now() - t0 > 60000) return resolve(game.state);
    setTimeout(f, 100);
  };
  f();
})`);
check(won2 === "won", "the fight inside is won");
await b.evalJs("game.debug.stay = false; game.leaveCave()");
await b.waitFor("window.map?.ready", 120000);
await wait(600);
const after = await b.evalJs(`({ n: map.outposts.list.length, states: map.outposts.list.map((o) => o.state), id: before_id = ${before.id}, gone: !!map.outposts.get(${before.id}) && map.outposts.get(${before.id}).state, soldiers: map.convoy.soldiers, x: map.truck.s.x, z: map.truck.s.z, loot: map.loot, cleared: map.cleared, pilot: map.info().pilot, locked: map.info().locked, hud: document.querySelector(".mh .loot").textContent, toast: document.querySelector(".mh .toast").textContent })`);
const fell = await b.evalJs(`map.econ.casualties(${before.soldiers}, ${before.tier}, "won")`);
check(Math.hypot(after.x - before.x, after.z - before.z) < 3 && after.soldiers === before.soldiers - fell, "back on the map the convoy is where it was, less the soldiers the fight cost", `${Math.hypot(after.x - before.x, after.z - before.z).toFixed(1)} m from before, ${before.soldiers} -> ${after.soldiers}`);
check(after.gone === "sinking" && after.cleared === 1 && after.loot > 0, "the cave it cleared is sinking, and the loot is counted", `${after.gone}, loot ${after.loot}, cleared ${after.cleared}`);
check(after.pilot === "idle" && after.locked === null, "the autopilot is free again");
check(/LOOT \d+/.test(after.hud) && /CLEARED/.test(after.toast), "the screen says so", `${after.hud} | ${after.toast}`);
await b.waitFor(`!map.outposts.get(${before.id}) && map.outposts.list.length === 14`, 60000);
const later = await b.evalJs(`({ n: map.outposts.list.length, has: !!map.outposts.get(${before.id}), states: map.outposts.list.map((o) => o.state[0]).join("") })`);
check(later.n === 14 && !later.has, "after a few seconds a new cave rises to replace it", `${later.n} caves, ${later.states}`);
// Reloading the page that came back from the cave must not apply the result twice; opening the map fresh starts from nothing.
await b.evalJs("location.reload()");
await b.waitFor("window.map?.ready", 120000);
const reloaded = await b.evalJs("({ loot: map.loot, cleared: map.cleared })");
check(reloaded.loot === 80 && reloaded.cleared === 1, "reloading the page that came back from a cave does not count the win twice", `loot ${reloaded.loot}, cleared ${reloaded.cleared}`);
await b.goto(`${URL}/?map&noprofile&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
const fresh = await b.evalJs("({ loot: map.loot, cleared: map.cleared })");
check(fresh.loot === 0 && fresh.cleared === 0, "opening the map fresh starts from nothing", `loot ${fresh.loot}`);

const errs = b.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
check(errs.length === 0, "no console errors", errs.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `\n${failed} check(s) failed` : "\nall cave checks passed");
process.exit(failed ? 1 : 0);

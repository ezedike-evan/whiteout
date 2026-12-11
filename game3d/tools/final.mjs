// Headless checks for the final stage: two RIMEJAWs, the horde, reinforcements under a cap, and
// the win only when both are down. Uses the real art so the frame rate means something.
//
//   node tools/final.mjs [--port 9349] [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9349));
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const t0 = Date.now();
const fails = [];
const check = (ok, what, extra = "") => {
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${ok ? "PASS" : "FAIL"} ${what}${ok || !extra ? "" : "  -> " + extra}`);
  if (!ok) fails.push(what);
};

const b = await launch({ port: PORT });
const js = (s) => b.evalJs(`(() => { const g = window.game, a = g.arena, p = a.players[0], c = g.cub; ${s} })()`);
const minions = "a.enemies.filter((e) => e.kind !== 'boss').length";

try {
  await b.goto(`${URL}/?noauto&boss&fps`);
  await b.waitFor("window.game?.ready", 120000);
  await js("g.start(1); g.debug.god = true; return true;");
  await b.waitFor("game.arena.bosses.length === 2", 20000, 20);
  check(await js("return a.bosses.length === 2 && a.bosses.every((b) => b.maxHp === Math.round(820 * 0.7))"), "two RIMEJAWs rise, each with 70% health");
  check(await js("return Math.abs(a.bosses[0].x - a.bosses[1].x) > 10"), "they stand on either side of the gate");
  await b.waitFor(`(() => { const a = game.arena; return ${minions} >= 8; })()`, 20000, 50).catch(() => {});
  check(await js(`return ${minions} >= 8`), "a horde pours in after the intro", String(await js(`return ${minions}`)));
  await b.waitFor("game.arena.bosses.every((b) => b.bs !== 'intro')", 20000, 50);
  await b.waitFor("game.frames > 0", 1000);

  // Frame rate with everything on screen (auto quality may lower the resolution; that's its job).
  await js("window.__f0 = g.frames; window.__t0 = performance.now(); return 1");
  await b.waitFor("performance.now() - window.__t0 > 5000", 10000, 100);
  const fps = await js("return (g.frames - window.__f0) / ((performance.now() - window.__t0) / 1000)");
  console.log(`         fps with ${await js("return a.enemies.length")} enemies: ${fps.toFixed(1)}  (${JSON.stringify(await js("return g.info()"))})`);
  check(fps > 20, "the frame rate holds up (> 20 fps headless)", fps.toFixed(1));
  if (SHOTS) await b.shot(`${SHOTS}/twin-bosses.png`);

  // The cap: lots of roar summons can't flood the field.
  await js("for (let i = 0; i < 30; i++) a.summon('imp', 20, 15); return 1");
  await js("window.__w = a.ticks + 60; return 1");
  await b.waitFor("game.arena.ticks >= window.__w", 20000, 20);
  check(await js(`return ${minions} <= 14`), "roar summons stop at the cap (14)", String(await js(`return ${minions}`)));

  // One down is not a win.
  // (A boss mid-leap can't be hit: keep trying until the blow lands.)
  const finish = (i) => b.waitFor(`(() => { const x = game.arena.bosses[${i}]; if (!x.dead && x.targetable && x.bs !== "dying") { x.hp = 1; x.onHit(50, { x: 0, z: -1 }, 0, "slam"); } return x.dead; })()`, 20000, 50);
  await finish(0);
  check(await js("return a.state === 'fight' && a.bossesLeft === 1"), "one RIMEJAW down: the fight goes on");
  check(await js("return g.boss === a.bosses[1]"), "the boss panel follows the one still standing");
  await finish(1).catch(() => {});
  await b.waitFor("game.arena.state === 'won'", 15000, 20).catch(() => {});
  check(await js("return a.state === 'won'"), "both down: the run is won");

  const errs = [...new Set(b.errors)];
  check(errs.length === 0, `console clean (${errs.length} errors / warnings)`, errs.join("\n"));
} catch (e) {
  check(false, "script error", String(e?.stack ?? e));
} finally {
  await b.close();
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join("\n - ")}` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);

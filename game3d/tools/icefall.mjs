// Headless checks for the ICEFALL wave: icicles fall only while it is on (and lighter in the final
// stage), each is telegraphed before it lands, it hurts what is under it and nothing outside.
//
//   node tools/icefall.mjs [--port 9351] [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9351));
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
const steps = async (n) => {
  await js(`window.__until = a.ticks + ${n}; return true;`);
  return b.waitFor("game.arena.ticks >= window.__until", 30000, 10);
};

try {
  await b.goto(`${URL}/?noauto&stub&wave=4`);
  await b.waitFor("window.game?.ready", 90000);
  await js("g.start(1); g.debug.god = false; return true;");
  await b.waitFor("game.arena.state === 'fight' && game.arena.wave === 3", 20000, 20);
  check(await js("return a.totalWaves === 4 && a.iceRate > 1"), "wave 4 is the icefall wave");
  await b.waitFor("game.arena.icicles.length > 0", 5000, 20).catch(() => {});
  check(await js("return a.icicles.length > 0"), "icicles start falling");

  // Controlled drops: clear the field, stop the rain, drop by hand.
  await js("a.enemies.length = 0; a.timers.length = 0; a.icicles.length = 0; window.__rate = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(a), 'iceRate'); Object.defineProperty(a, 'iceRate', { get: () => 0, configurable: true }); return 1");
  await js("p.hp = p.maxHp; p.iframes = 0; c.x = p.x - 6; a.dropIcicle(p.x, p.z); return 1");
  await steps(30);
  check(await js("return a.icicles.length === 1 && p.hp === p.maxHp"), "an icicle gives warning before it lands (no damage yet)");
  await steps(50);
  check(await js("return a.icicles.length === 0 && p.hp < p.maxHp"), "standing under it when it lands hurts", await js("return p.hp"));
  await js("p.hp = p.maxHp; p.iframes = 0; a.dropIcicle(p.x + 3, p.z); return 1");
  await steps(85);
  check(await js("return p.hp === p.maxHp"), "an icicle 3 m away does nothing");
  await js("const e = a.spawnNow('archer', p.x + 5, p.z + 3); window.__e = e; window.__hp = e.hp; a.dropIcicle(e.x, e.z); return 1");
  await steps(10);
  await js("const e = window.__e; e.x = a.icicles[0].x; e.z = a.icicles[0].z; return 1");
  await steps(70);
  check(await js("return window.__e.hp < window.__hp || window.__e.dead"), "enemies caught under one take damage too");

  // Between waves: nothing falls.
  await js("delete a.iceRate; a.enemies.length = 0; a.state = 'between'; return 1");
  check(await js("return a.iceRate === 0"), "no icicles between waves");

  // Final stage: a lighter rain.
  await js("a.startWave(4); return 1");
  await b.waitFor("game.arena.bosses.length === 2 && game.arena.bosses.every((b) => b.bs !== 'intro')", 20000, 20);
  check(await js("return a.iceRate > 0 && a.iceRate < 1"), "a lighter rain in the final stage", String(await js("return a.iceRate")));

  if (SHOTS) {
    await b.goto(`${URL}/?noauto&wave=4&coop&fps`);
    await b.waitFor("window.game?.ready", 120000);
    await js("g.start(2); g.debug.god = true; return true;");
    await b.waitFor("game.arena.enemies.length >= 6 && game.arena.icicles.some((i) => i.t > i.dur - 0.45 && i.t < i.dur - 0.15)", 30000, 50);
    await js("window.__f0 = g.frames; window.__t0 = performance.now(); return 1");
    await b.waitFor("performance.now() - window.__t0 > 4000", 10000, 100);
    const fps = await js("return (g.frames - window.__f0) / ((performance.now() - window.__t0) / 1000)");
    console.log(`         fps during the icefall: ${fps.toFixed(1)}`);
    await b.shot(`${SHOTS}/icefall.png`);
  }

  const errs = [...new Set(b.errors)];
  check(errs.length === 0, `console clean (${errs.length} errors / warnings)`, errs.join("\n"));
} catch (e) {
  check(false, "script error", String(e?.stack ?? e));
} finally {
  await b.close();
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join("\n - ")}` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);

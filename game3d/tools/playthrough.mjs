// Headless proof that the run has no dead ends: title -> wave 1 -> wave 2 -> wave 3 -> RIMEJAW -> win,
// then restart; plus the wave 3 -> boss hand-off on its own, and the lose -> retry path.
// Waits on game state only, never on wall-clock time.
//
//   node tools/playthrough.mjs [--port 9335] [--url http://localhost:5200] [--speed 6]
//
// Exits 0 when every check passes and the console stayed clean.

import { installBot, stopBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9335));
const URL = arg("url", "http://localhost:5200");
const SPEED = Number(arg("speed", 6));

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const fails = [];
const check = (ok, what) => {
  log(ok ? "PASS" : "FAIL", what);
  if (!ok) fails.push(what);
};

const b = await launch({ port: PORT });
const snap = () =>
  b.evalJs(
    `(() => { const g = window.game; const b = g.boss; return { state: g.state, wave: g.wave, bossStage: g.arena.bossStage, enemies: g.enemies.length, kills: g.arena.kills, hp: Math.round(g.player.hp), boss: b ? { bs: b.bs, phase: b.phase, hp: Math.round(b.hp), dead: b.dead } : null, ticks: g.arena.ticks }; })()`,
  );
const open = async (query) => {
  await b.goto(`${URL}/?noauto${query ? "&" + query : ""}`);
  return b.waitFor("window.game?.ready", 90000);
};

try {
  // ---------------------------------------------------------------- 1. the whole run
  log("== full run: title -> waves -> boss -> win ==");
  check(await open(""), "page boots, window.game.ready");
  check((await b.evalJs("game.state")) === "title", "starts on the title screen");
  // The title ignores keys for its first 350 ms (Game.ts), so a key still held from loading does not skip it.
  await b.evalJs("new Promise((r) => setTimeout(() => r(true), 500))");
  await b.key("Enter", "Enter");
  check(await b.waitFor("game.state !== 'title'", 15000), "Enter leaves the title");
  await installBot(b, { god: true, speed: SPEED });

  for (let w = 0; w < 3; w++) {
    check(await b.waitFor(`game.wave === ${w} && game.state === 'fight' && game.enemies.length > 0`, 120000), `wave ${w + 1} starts and spawns enemies`);
    log("   ", JSON.stringify(await snap()));
  }
  // The hand-off the 2D version once got wrong: wave 3 cleared must lead to the boss, not to the end.
  check(await b.waitFor("game.arena.bossStage && game.state === 'fight'", 180000), "wave 3 cleared -> boss stage begins (state stays 'fight')");
  check(await b.waitFor("!!game.boss", 20000), "RIMEJAW appears");
  check(await b.waitFor("game.boss && game.boss.bs !== 'intro'", 30000), "boss intro ends, fight begins");
  log("   ", JSON.stringify(await snap()));
  check(await b.waitFor("game.boss && (game.boss.phase >= 2 || game.boss.dead)", 400000), "boss reaches phase 2 (roar)");
  // A boss that is broken and burst down can die before it gets to roar into phase 3 (2D does the same).
  check(await b.waitFor("game.boss && (game.boss.phase >= 3 || game.boss.dead)", 400000), "boss reaches phase 3 or is burst down first");
  log("   ", JSON.stringify(await snap()));
  check(await b.waitFor("game.boss && game.boss.dead", 400000), "RIMEJAW dies");
  check(await b.waitFor("game.state === 'won'", 30000), "state becomes 'won'");
  log("   ", JSON.stringify(await snap()));
  check(await b.waitFor("game.enemies.length === 0", 30000), "leftover imps die with the boss");
  await stopBot(b);
  await b.evalJs("game.debug.speed = 1");
  // Restart from the win screen with confirm (allowed once slow-mo is over).
  check(await b.waitFor("game.arena.fx.timeScale > 0.9", 30000), "slow-mo ends");
  await b.key("Enter", "Enter");
  check(await b.waitFor("game.state === 'between' || (game.state === 'fight' && game.wave === 0)", 20000), "Enter on the win screen starts a new run");
  check(await b.waitFor("game.wave === 0 && game.enemies.length > 0 && !game.boss", 30000), "new run: wave 1 spawns, no boss left over");

  // ---------------------------------------------------------------- 2. wave 3 -> boss on its own
  log("== ?wave=3 hand-off ==");
  check(await open("wave=3"), "page boots with ?wave=3");
  await b.evalJs("game.start()");
  await installBot(b, { god: true, speed: SPEED });
  check(await b.waitFor("game.wave === 2 && game.enemies.length >= 6", 60000), "wave 3 spawns its 6 enemies (brute, imps, archers)");
  check(await b.waitFor("game.arena.bossStage", 240000), "wave 3 cleared -> boss stage");
  check((await b.evalJs("game.state")) === "fight", "state is 'fight' during the hand-off (not won / lost)");
  check(await b.waitFor("!!game.boss && game.boss.revealed", 30000), "boss revealed");

  // ---------------------------------------------------------------- 3. ?boss shortcut, lose, retry
  log("== ?boss, lose, retry ==");
  check(await open("boss"), "page boots with ?boss");
  await b.evalJs("game.start()");
  check(await b.waitFor("!!game.boss", 30000), "?boss goes straight to RIMEJAW");
  await b.evalJs("game.debug.speed = 6");
  check(await b.waitFor("game.state === 'lost'", 400000), "standing still with no god mode ends in 'lost'");
  check(await b.evalJs("game.player.dead"), "Lofi is down");
  check(await b.waitFor("game.arena.fx.timeScale > 0.9", 30000), "slow-mo ends");
  await b.evalJs("game.debug.speed = 1");
  await b.key("Enter", "Enter");
  check(await b.waitFor("!game.player.dead && game.player.hp === 100", 20000), "Enter on the lose screen restarts with full HP");

  const errs = [...new Set(b.errors)];
  check(errs.length === 0, `console clean (${errs.length} errors / warnings)`);
  if (errs.length) console.log(errs.slice(0, 20).join("\n"));
} finally {
  await b.close();
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join("\n - ")}` : "\nALL CHECKS PASSED");
process.exit(fails.length ? 1 : 0);

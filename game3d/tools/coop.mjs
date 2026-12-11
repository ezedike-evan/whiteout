// Headless checks for 2-player mode (two Lofis, one shared screen). Waits on game state only.
//
//   node tools/coop.mjs [--port 9343] [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9343));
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
const js = (s) => b.evalJs(`(() => { const g = window.game, a = g.arena, p = a.players[0], q = a.players[1], c = g.cub; ${s} })()`);
const steps = async (n) => {
  await js(`window.__until = a.ticks + ${n}; return true;`);
  return b.waitFor("game.arena.ticks >= window.__until", 30000, 10);
};
/** Both Lofis' screen positions (logical 1280x720) and whether each is inside the view. */
const onScreen = () =>
  js(`const cam = g.rig.camera; return a.players.map((l) => { const v = cam.position.clone(); v.set(l.x, 0.8, l.z).project(cam); return { x: (v.x + 1) * 640, y: (1 - v.y) * 360, in: Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && v.z < 1 }; });`);

try {
  // ------------------------------------------------------------ title
  await b.goto(`${URL}/?noauto&stub&coop`);
  await b.waitFor("window.game?.ready", 90000);
  check(await js("return g.players === 2 && a.coop && a.players.length === 2"), "?coop: the title starts on 2 players, with both Lofis in the scene");
  await js("g.choosePlayers(1); return true;");
  check(await js("return g.players === 1 && !a.coop && a.players.length === 1"), "choosing 1 player removes P2");
  await js("g.choosePlayers(2); return true;");
  check(await js("return a.players.length === 2 && a.players[1].index === 1"), "choosing 2 players brings P2 back");

  // ------------------------------------------------------------ start
  await js("g.debug.god = false; g.start(); return true;");
  await b.waitFor("game.arena.ticks > 70", 30000, 15);
  check(await js("return g.input.coop && !g.input.wantLock && g.camMode === 'third'"), "2 players: no mouse capture, third-person camera");
  const s0 = await onScreen();
  check(s0.every((s) => s.in), "both Lofis are on screen at the start", JSON.stringify(s0));

  // ------------------------------------------------------------ separate input
  // An empty arena: no enemies and none scheduled (their hit-stop would swallow scripted presses).
  await js("a.enemies.length = 0; a.timers.length = 0; a.state = 'between'; return true;");
  const x0 = await js("return [p.x, q.x]");
  await js("g.input.virtualStick = { x: -1, y: 0 }; g.input.virtualStick2 = { x: 1, y: 0 }; return true;");
  const d0 = await js("return g.rig.camera.position.distanceTo({ x: (p.x + q.x) / 2, y: 0, z: (p.z + q.z) / 2 })");
  await steps(110);
  await js("g.input.virtualStick = null; g.input.virtualStick2 = null; return true;");
  const x1 = await js("return [p.x, q.x]");
  check(x1[0] < x0[0] - 2 && x1[1] > x0[1] + 2, "P1 and P2 move on their own sticks", JSON.stringify({ x0, x1 }));
  await steps(60);
  const d1 = await js("return g.rig.camera.position.distanceTo({ x: (p.x + q.x) / 2, y: 0, z: (p.z + q.z) / 2 })");
  check(d1 > d0 + 1, "the camera pulls back as the two spread apart", `${d0.toFixed(2)} -> ${d1.toFixed(2)}`);
  const gap = await js("return Math.hypot(q.x - p.x, q.z - p.z)");
  check(gap <= 12.6, "the two can't run further apart than the tether (12.5 m)", gap.toFixed(2));
  const s1 = await onScreen();
  check(s1.every((s) => s.in), "both Lofis stay on screen when far apart", JSON.stringify(s1));

  const states = () => js("return JSON.stringify({ p: p.state, q: q.state, t: a.ticks, st: a.state, hs: a.fx.hitstop, cine: a.cine && a.cine.kind })");
  await js("g.input.inject('light', 1); return true;");
  await b.waitFor("game.arena.players[1].state === 'attack'", 3000, 5).catch(() => {});
  check(await js("return q.state === 'attack' && p.state !== 'attack'"), "P2's attack button swings P2 only", await states());
  await b.waitFor("game.arena.players[1].state === 'free'", 3000, 10).catch(() => {});
  await js("g.input.inject('heavy', 0); return true;");
  await b.waitFor("game.arena.players[0].state === 'heavy'", 3000, 5).catch(() => {});
  check(await js("return p.state === 'heavy' && q.state !== 'heavy'"), "P1's heavy button is P1's only", await states());
  await steps(60);

  // ------------------------------------------------------------ enemies pick the nearer Lofi
  // (The Yeti is sent far away, so the imp's only choice is between the two Lofis.)
  await js(`c.x = 3; c.z = 3; const e = a.spawnNow('imp', q.x + 3, q.z); window.__e = e; return true;`);
  await steps(30);
  const aim = await js("const e = window.__e, h = (l) => Math.abs(Math.atan2(Math.sin(Math.atan2(l.z - e.z, l.x - e.x) - e.heading), Math.cos(Math.atan2(l.z - e.z, l.x - e.x) - e.heading))); return [h(q), h(p)]");
  check(aim[0] < 0.5 && aim[0] < aim[1], "an imp next to P2 goes after P2", JSON.stringify(aim));
  await js("a.enemies.length = 0; return true;");

  // ------------------------------------------------------------ P2 calls the Yeti
  // (The imp may have hit P2 or knocked the Yeti down: start from a clean state.)
  await b.waitFor("game.arena.players[1].state === 'free'", 5000, 10).catch(() => {});
  await js("c.tossCd = 0; if (c.down) { c.state = 'move'; c.hp = c.maxHp; } return true;");
  await js("g.input.inject('toss', 1); return true;");
  await b.waitFor("['grabbed','tossed','land'].includes(game.arena.players[1].state)", 5000, 10).catch(() => {});
  check(await js("return ['grabbed','tossed','land'].includes(q.state) && !['grabbed','tossed'].includes(p.state)"), "P2's toss button throws P2", await js("return JSON.stringify({ q: q.state, p: p.state, cub: c.state, cd: c.tossCd })"));
  await b.waitFor("game.arena.players[1].state === 'free'", 5000, 10);

  // ------------------------------------------------------------ down and revive
  await js("p.iframes = 0; q.iframes = 0; a.hurtPlayer(q, 999, { x: q.x, z: q.z - 1 }, 1); return true;");
  await steps(2);
  check(await js("return q.dead && !p.dead && a.state !== 'lost'"), "one Lofi down does not end the run");
  if (SHOTS) {
    await js("p.x = q.x - 0.4; p.z = q.z + 0.3; return true;");
    await steps(50);
    await b.shot(`${SHOTS}/coop-revive.png`);
  }
  await js("p.x = q.x - 0.5; p.z = q.z; return true;");
  await b.waitFor("!game.arena.players[1].dead", 8000, 20);
  check(await js("return !q.dead && q.hp > 0 && q.state === 'free'"), "standing next to the fallen partner revives them");

  await js("p.iframes = 0; q.iframes = 0; a.hurtPlayer(q, 999, { x: q.x, z: q.z - 1 }, 1); a.hurtPlayer(p, 999, { x: p.x, z: p.z - 1 }, 1); return true;");
  await steps(3);
  check(await js("return a.state === 'lost'"), "both down: the run is lost");
  // Confirm only counts once the defeat slow-motion is over.
  await b.waitFor("game.arena.fx.timeScale > 0.9", 15000, 20);
  await js("g.input.inject('confirm', 1); return true;");
  await b.waitFor("game.arena.players.every((l) => !l.dead)", 15000, 20).catch(() => {});
  await steps(10);
  check(await js("return a.coop && a.players.length === 2 && a.players.every((l) => !l.dead)"), "P2's confirm restarts, still with 2 players");

  // ------------------------------------------------------------ 1 player still works
  await b.goto(`${URL}/?noauto&stub`);
  await b.waitFor("window.game?.ready", 90000);
  check(await js("return g.players === 2"), "the 2-player choice is remembered");
  await js("g.choosePlayers(1); g.start(); return true;");
  await b.waitFor("game.arena.ticks > 30", 30000, 15);
  check(await js("return !a.coop && a.players.length === 1 && g.input.wantLock"), "1 player: one Lofi, mouse capture on");

  // ------------------------------------------------------------ pictures with the real art
  if (SHOTS) {
    await b.goto(`${URL}/?noauto&coop`);
    await b.waitFor("window.game?.ready", 120000);
    await js("g.debug.fakeLock = true; return true;");
    await b.waitFor("game.frames > 120", 60000, 50);
    await b.shot(`${SHOTS}/coop-title.png`);
    await js("g.start(2); g.debug.god = true; return true;");
    await b.waitFor("game.arena.enemies.length >= 4 && game.arena.enemies.every((e) => e.state !== 'spawn')", 60000, 50);
    await js("g.input.virtualStick = { x: -0.6, y: 0.3 }; g.input.virtualStick2 = { x: 0.6, y: 0.4 }; return true;");
    await steps(70);
    await js("g.input.virtualStick = null; g.input.virtualStick2 = null; g.input.inject('light', 0); g.input.inject('light', 1); return true;");
    await steps(6);
    await b.shot(`${SHOTS}/coop-fight.png`);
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

// Headless checks for who controls what: 1-player pad ownership, the 2-player join screen (keyboard
// halves and pads), remapped keys, the Yeti heal circle, and exit to title. Gamepads are faked by
// replacing navigator.getGamepads in the page. Waits on game state only.
//
//   node tools/controls.mjs [--port 9347] [--url http://localhost:5200]

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9347));
const URL = arg("url", "http://localhost:5200");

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
const frames = async (n) => {
  await js(`window.__f = g.frames + ${n}; return true;`);
  return b.waitFor("game.frames >= window.__f", 30000, 10);
};

// Fake pads: window.__pad(i, { buttons: [indices held], x, y }) sets pad i; getGamepads returns them.
const FAKE_PADS = `
  window.__pads = [];
  window.__padT = 1;
  navigator.getGamepads = () => window.__pads;
  window.__pad = (i, s) => {
    const held = new Set(s.buttons || []);
    window.__pads[i] = { index: i, id: 'fake pad ' + i, connected: true, mapping: 'standard', timestamp: window.__padT++,
      buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: held.has(k), touched: held.has(k), value: held.has(k) ? 1 : 0 })),
      axes: [s.x || 0, -(s.y || 0), 0, 0] };
  };
  return true;`;
/** Press and release button `btn` on fake pad `i` (one rendered frame each way). */
const tap = async (i, btn) => {
  await js(`window.__pad(${i}, { buttons: [${btn}] }); return true;`);
  await frames(2);
  await js(`window.__pad(${i}, { buttons: [] }); return true;`);
  await frames(2);
};
const open = async (query) => {
  await b.goto(`${URL}/?noauto&stub&${query}`);
  await b.waitFor("window.game?.ready", 90000);
  await js("try { localStorage.clear(); } catch {} return true;");
  await js(FAKE_PADS);
  // Past the title's 350 ms guard against keys held from loading.
  await b.waitFor("game.frames > 40", 30000, 20);
};

try {
  // ------------------------------------------------------------ heal circle
  await open("");
  await js("g.start(1); g.debug.god = false; return true;");
  await b.waitFor("game.arena.ticks > 60", 30000, 15);
  await js("a.enemies.length = 0; a.timers.length = 0; a.state = 'between'; p.hp = 40; c.healCd = 0; g.input.inject('heal'); return true;");
  await steps(3);
  check(await js("return a.heals.length === 1 && c.healCd > 10"), "heal: the Yeti plants a circle and goes on cooldown");
  await steps(120);
  const hp = await js("return p.hp");
  check(hp > 50 && hp < 60, "heal: about 6 HP a second while standing in it", hp.toFixed(1));
  await js("p.x += 5; return true;");
  const hp2 = await js("return p.hp");
  await steps(60);
  check(Math.abs((await js("return p.hp")) - hp2) < 0.01, "heal: nothing outside the circle");
  await steps(260);
  check(await js("return a.heals.length === 0"), "heal: the circle is gone after 6 s");
  await js("g.input.inject('heal'); return true;");
  await steps(3);
  check(await js("return a.heals.length === 0"), "heal: not again while cooling down");

  // ------------------------------------------------------------ remapped keys
  await js("const nb = JSON.parse(JSON.stringify(g.bindings)); nb.keys.solo.light = 'KeyZ'; g.bindings = nb; g.input.bindings = nb; return true;");
  await b.key("KeyZ");
  await b.waitFor("game.arena.players[0].state === 'attack'", 3000, 5).catch(() => {});
  check(await js("return p.state === 'attack'"), "a remapped key (attack on Z) works in play");
  await b.waitFor("game.arena.players[0].state === 'free'", 3000, 10);
  await b.key("KeyJ");
  await steps(3);
  check(await js("return p.state !== 'attack'"), "the old key (J) no longer attacks");

  // ------------------------------------------------------------ exit to title
  await js("g.setPaused(true); return true;");
  await js("g.exitToTitle(); return true;");
  await frames(3);
  check(await js("return g.state === 'title' && g.screen === 'title' && !g.paused && a.enemies.length === 0"), "exit to title: back on the title screen with a fresh arena");

  // ------------------------------------------------------------ 1 player: one pad owns Lofi
  await open("");
  await js("window.__pad(0, {}); window.__pad(1, {}); return true;");
  await frames(3);
  await tap(1, 0); // pad 1 presses A on the title: starts the game and owns Lofi
  await b.waitFor("game.screen === 'play'", 5000, 10);
  check(await js("return g.input.soloPad === 1"), "1 player: the pad that started the game owns Lofi");
  await b.waitFor("game.arena.ticks > 60", 30000, 15);
  await js("a.enemies.length = 0; a.timers.length = 0; a.state = 'between'; window.__x = p.x; window.__pad(0, { x: 1 }); return true;");
  await steps(40);
  check(await js("return Math.abs(p.x - window.__x) < 0.05"), "1 player: another pad's stick does nothing", await js("return (p.x - window.__x).toFixed(2)"));
  await js("window.__pad(0, {}); window.__x = p.x; window.__pad(1, { x: 1 }); return true;");
  await steps(40);
  check(await js("return p.x - window.__x > 1"), "1 player: the owner pad's stick moves Lofi");
  await js("window.__pad(1, {}); return true;");
  await tap(0, 2);
  await steps(3);
  check(await js("return p.state !== 'attack'"), "1 player: another pad's attack button does nothing");

  // ------------------------------------------------------------ 2 players: join on the keyboard halves
  await open("coop");
  check(await js("return g.players === 2 && g.titlePhase === 'pick'"), "?coop: title on 2 players");
  await b.key("Enter");
  await frames(2);
  check(await js("return g.titlePhase === 'join' && g.joined.every((d) => d === null)"), "Enter on 2 PLAYERS opens the join screen");
  await b.key("KeyF");
  await frames(2);
  await b.key("ArrowUp");
  await frames(2);
  check(await js("return g.joined[0]?.kind === 'keys' && g.joined[0].scheme === 'left' && g.joined[1]?.scheme === 'right'"), "a key on each half joins P1 (left) and P2 (right)", await js("return JSON.stringify(g.joined)"));
  await b.key("Enter");
  await b.waitFor("game.screen === 'play'", 5000, 10);
  check(await js("return g.input.devs[0].scheme === 'left' && g.input.devs[1].scheme === 'right'"), "both in + Enter starts, each player on their own half");
  await b.waitFor("game.arena.ticks > 60", 30000, 15);
  await js("a.enemies.length = 0; a.timers.length = 0; a.state = 'between'; window.__p = p.x; window.__q = q.x; return true;");
  await b.keyDown("ArrowRight");
  await steps(40);
  await b.keyUp("ArrowRight");
  check(await js("return q.x - window.__q > 1 && Math.abs(p.x - window.__p) < 0.05"), "the right half moves P2 only");
  await b.key("KeyF");
  await b.waitFor("game.arena.players[0].state === 'attack'", 3000, 5).catch(() => {});
  check(await js("return p.state === 'attack' && q.state !== 'attack'"), "F attacks with P1 only");

  // ------------------------------------------------------------ 2 players: join on pads, in any order
  await js("g.exitToTitle(); window.__t = performance.now(); return true;");
  // (The title ignores presses for its first 350 ms.)
  await b.waitFor("performance.now() - window.__t > 450", 5000, 20);
  await js("window.__pad(0, {}); window.__pad(1, {}); return true;");
  await frames(2);
  await tap(1, 0); // pad 1: picks 2 PLAYERS and joins as P1
  await frames(2);
  check(await js("return g.titlePhase === 'join' && g.joined[0]?.kind === 'pad' && g.joined[0].index === 1"), "the pad that picked 2 players is P1", await js("return JSON.stringify({ ph: g.titlePhase, j: g.joined })"));
  await tap(1, 0);
  check(await js("return g.joined[1] === null"), "pressing again on the same pad does not take P2 too");
  await tap(0, 2);
  check(await js("return g.joined[1]?.kind === 'pad' && g.joined[1].index === 0"), "the other pad joins as P2");
  await tap(0, 0);
  await b.waitFor("game.screen === 'play'", 5000, 10);
  await b.waitFor("game.arena.ticks > 60", 30000, 15);
  await js("a.enemies.length = 0; a.timers.length = 0; a.state = 'between'; window.__p = p.x; window.__q = q.x; window.__pad(1, { x: -1 }); return true;");
  await steps(40);
  await js("window.__pad(1, {}); return true;");
  check(await js("return window.__p - p.x > 1 && Math.abs(q.x - window.__q) < 0.05"), "pad 1 (P1) moves P1 only");
  await js("window.__q = q.x; window.__pad(0, { x: 1 }); return true;");
  await steps(40);
  await js("window.__pad(0, {}); return true;");
  check(await js("return q.x - window.__q > 1"), "pad 0 (P2) moves P2");
  await b.key("KeyF");
  await steps(3);
  check(await js("return p.state !== 'attack'"), "the keyboard does nothing when both players are on pads");

  // ------------------------------------------------------------ Esc on the CONTROLS page steps back
  // (Real overlay, bare floor: ?stub has no pause menu.)
  await b.goto(`${URL}/?noauto&nolevel`);
  await b.waitFor("window.game?.ready", 90000);
  await js("g.start(1); g.debug.god = true; return true;");
  await b.waitFor("game.arena.ticks > 60", 30000, 15);
  await js("g.setPaused(true); return true;");
  await frames(2);
  await js("g.ui.nav('up'); g.ui.nav('confirm'); return true;");
  await frames(2);
  const pageOpen = () => js("const e = document.querySelector('.wo-pause .wo-menu'); return !!e && getComputedStyle(e).display === 'none'");
  check(await pageOpen(), "pause: CONTROLS opens its page");
  await b.key("Escape");
  await frames(3);
  check(await js("return g.paused") && !(await pageOpen()), "Esc on the CONTROLS page goes back to the menu (still paused)");
  await b.key("Escape");
  await frames(3);
  check(await js("return !g.paused"), "Esc on the menu resumes");

  const errs = [...new Set(b.errors)];
  check(errs.length === 0, `console clean (${errs.length} errors / warnings)`, errs.join("\n"));
} catch (e) {
  check(false, "script error", String(e?.stack ?? e));
} finally {
  await b.close();
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join("\n - ")}` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);

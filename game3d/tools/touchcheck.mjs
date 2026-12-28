// The game on a phone: touch only, 844 x 390. Real touches through Chrome, the three layouts, the drive, the world map
// and the cards. Needs the dev server.
//
//   node tools/touchcheck.mjs [--part fight|map] [--port 9661] [--url http://localhost:5200] [--shots dir]

import { launch, sleep } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
/** Two halves that share nothing, so they can run side by side. No part: both. */
const PART = arg("part", "");
const b = await launch({ port: Number(arg("port", 9661)), width: 844, height: 390 });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const J = (s) => b.evalJs(s);
const shot = (n) => SHOTS && b.shot(`${SHOTS}/${n}.png`);
const T = (type, pts) => b.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y, id = 1]) => ({ x, y, id })) });
const tap = async (x, y, ms = 40) => {
  await T("touchStart", [[x, y]]);
  await sleep(ms);
  await T("touchEnd", []);
};
/** The middle of an element on the screen. */
const mid = (sel) => J(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const tapOn = async (sel, ms) => {
  const p = await mid(sel);
  if (!p) return false;
  await tap(p[0], p[1], ms);
  return true;
};
/** Every button in the layer is on the screen, at least 44 px, and clear of the others. */
const layout = (root) =>
  J(`(() => { const out = []; const r = [...document.querySelectorAll(${JSON.stringify(root)} + " button")].filter((e) => e.offsetParent !== null && getComputedStyle(e).visibility !== "hidden" && !e.classList.contains("all")).map((e) => ({ n: e.getAttribute("aria-label") || e.textContent, r: e.getBoundingClientRect() }));
    for (const a of r) { if (a.r.left < -1 || a.r.top < -1 || a.r.right > innerWidth + 1 || a.r.bottom > innerHeight + 1) out.push(a.n + " is off the screen"); if (Math.min(a.r.width, a.r.height) < 44) out.push(a.n + " is small " + Math.round(a.r.width) + "x" + Math.round(a.r.height)); }
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const p = r[i].r, q = r[j].r; const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 8 && h > 8) out.push(r[i].n + " covers " + r[j].n); }
    return out; })()`);

await b.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

if (PART !== "map") await fights();
if (PART !== "fight") await drives();

const errors = b.errors.filter((e) => !/favicon|status of 404|\/api\//.test(e));
check(errors.length === 0, "nothing went wrong in the page", errors.slice(0, 4).join(" | "));
console.log(failed ? `${failed} FAILED` : "all passed");
await b.close();
process.exit(failed ? 1 : 0);

async function fights() {
// ---------------------------------------------------------------- the title
await b.goto(`${URL}/?play&noauto`);
await b.waitFor("window.game?.ready");
await sleep(600);
check(await J(`document.documentElement.classList.contains("phone")`), "a phone is recognised without being told");
check(await J(`(() => { const r = document.getElementById("stage").getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; })()`), "the picture fills the phone, no bars at the sides");
check(await J(`Math.abs(game.rig.camera.aspect - innerWidth / innerHeight) < 0.01`), "and nothing is stretched");
await shot("title");
await tap(300, 200);
await sleep(300);
check((await J("game.screen")) === "play", "a tap starts the game");
check(!(await J("!!document.pointerLockElement")) && (await J("game.input.device")) === "touch", "and it stays a touch game: no mouse capture");

// ---------------------------------------------------------------- the three layouts
const setPads = (l) => J(`localStorage.setItem("whiteout.touch", "${l}")`);
/** Watch what reaches the fight. */
const spy = () => J(`(() => { window.seen = []; const a = game.arena, t = a.tick.bind(a); a.tick = (x) => { for (const k of ["light","heavy","dodge","toss","order","volley","lock"]) if ((Array.isArray(x) ? x[0] : x)[k]) seen.push(k); const s = (Array.isArray(x) ? x[0] : x).stick; window.st = { x: s.x, y: s.y }; return t(x); }; game.debug.god = true; })()`);
const seen = async () => {
  await sleep(120);
  const s = await J("seen.splice(0).join()");
  return s ?? "";
};
const fight = async (l) => {
  await setPads(l);
  await b.goto(`${URL}/?play&noauto&archers=20`);
  await b.waitFor("window.game?.ready");
  await sleep(500);
  await tap(300, 200);
  await b.waitFor(`game.state === "fight" && !!document.querySelector(".tc-fight .st")`, 20000);
  await spy();
  await sleep(1200);
  await seen();
};

for (const l of ["a", "b", "c"]) {
  await fight(l);
  const bad = await layout(".tc-fight");
  check(bad.length === 0, `${l}: every button is on the screen, big enough and clear of the others`, bad.join("; "));
  await shot(`fight-${l}`);
  // Left thumb runs while the right one works.
  const x0 = await J("[game.player.x, game.player.z]");
  await T("touchStart", [[120, 290, 1]]);
  await T("touchMove", [[120, 244, 1]]);
  await sleep(200);
  const st = await J("window.st");
  const right = l === "b" ? [560, 200] : await mid('.tc-fight .k.main');
  await T("touchStart", [[120, 244, 1], [...right, 2]]);
  await sleep(60);
  let both = l === "b" ? "" : await seen();
  await sleep(300);
  const x1 = await J("[game.player.x, game.player.z]");
  if (l === "b") {
    await T("touchEnd", []);
    both = await seen();
  }
  check(st.y > 0.9 && Math.hypot(x1[0] - x0[0], x1[1] - x0[1]) > 0.5 && /light|heavy/.test(both), `${l}: run with one thumb and hit with the other`, `stick ${st.x.toFixed(2)},${st.y.toFixed(2)} pressed ${both}`);
  await T("touchEnd", []);
  await sleep(120);
  check(Math.hypot((await J("window.st")).x, (await J("window.st")).y) < 0.01, `${l}: let go and Lofi stops`);
  await seen();
  if (l !== "b") {
    const yaw = await J("game.rig.yaw");
    await T("touchStart", [[520, 120]]);
    await T("touchMove", [[580, 120]]);
    await sleep(80);
    await T("touchMove", [[640, 120]]);
    await sleep(80);
    await T("touchEnd", []);
    check(Math.abs((await J("game.rig.yaw")) - yaw) > 0.2, `${l}: a drag on the right turns the camera`);
  }
  if (l === "a") {
    for (const [name, act] of [["Heavy hit", "heavy"], ["Dodge", "dodge"], ["Toss the Cub", "toss"], ["Lock on", "lock"]]) {
      await seen();
      await tapOn(`.tc-fight [aria-label="${name}"]`);
      check((await seen()).includes(act), `a: ${name}`);
    }
  } else if (l === "b") {
    await tap(560, 200, 420);
    check((await seen()).includes("heavy"), "b: hold is a heavy hit");
    await T("touchStart", [[560, 200]]);
    await T("touchMove", [[620, 200]]);
    const s = await seen();
    await T("touchEnd", []);
    check(s.includes("dodge"), "b: a swipe rolls", s);
    await sleep(700);
    check(await J("!!game.arena.lock"), "b: the camera locks on by itself");
  } else {
    const p = await mid(".tc-fight .k.main");
    await tap(p[0], p[1], 460);
    check(/light.*heavy/.test(await seen()), "c: holding the hit button adds a heavy hit");
    await b.waitFor(`!!document.querySelector(".tc-fight .ready:not(.off)")`, 15000);
    await sleep(350);
    await tapOn(".tc-fight .ready:not(.off)");
    const s = await seen();
    check(/toss|volley/.test(s), "c: a ready move is one tap", s);
    await sleep(500);
  }
}

// ---------------------------------------------------------------- pause and settings
await tapOn(".tc-fight .pz");
await sleep(250);
check((await J("game.state")) === "paused" && (await J(`!document.querySelector(".tc-sheet").hidden`)), "the pause button pauses and opens the sheet");
check((await layout(".tc-sheet")).length === 0, "the sheet fits", (await layout(".tc-sheet")).join("; "));
await shot("pause");
await tapOn('.tc-sheet [data-pad="a"]');
await tapOn(".tc-sheet [data-done]");
await sleep(300);
check((await J("game.state")) !== "paused" && (await J(`!!document.querySelector('.tc-fight [aria-label="Heavy hit"]')`)), "another layout can be picked there, and the fight goes on with it");

// ---------------------------------------------------------------- the end of a fight
await J("game.debug.god = false, game.player.iframes = 0, game.player.hp = 0.001, 0");
await J(`game.arena.enemies.forEach((e) => (e.x = game.player.x + 1, e.z = game.player.z)), 0`);
await b.waitFor(`game.state === "lost" || (game.player.hp > 0.01 && (game.player.hp = 0.001), game.player.iframes = 0, false)`, 25000);
await b.waitFor(`!!document.querySelector(".tc-fight .answer")`, 5000);
await sleep(1800);
await shot("lost");
await tapOn(".tc-fight .answer");
await sleep(500);
check(["fight", "between"].includes(await J("game.state")), "after a defeat one button starts again", await J("game.state"));

}

async function drives() {
const setPads = (l) => J(`localStorage.setItem("whiteout.touch", "${l}")`);
await b.goto(`${URL}/favicon.svg`);
// ---------------------------------------------------------------- the drive
for (const l of ["a", "b", "c"]) {
  await setPads(l);
  await b.goto(`${URL}/?map&noauto`);
  await b.waitFor("window.map?.ready");
  await sleep(700);
  const bad = await layout(".tc-drive");
  check(bad.length === 0, `drive ${l}: the buttons fit`, bad.join("; "));
  await shot(`drive-${l}`);
  const s0 = await J("[map.truck.s.x, map.truck.s.z]");
  if (l === "b") {
    const g = await mid('.tc-drive [aria-label="Gas"]');
    await T("touchStart", [[g[0], g[1]]]);
  } else {
    await T("touchStart", [[120, 290]]);
    await T("touchMove", [[120, 240]]);
  }
  await sleep(1500);
  await T("touchEnd", []);
  const s1 = await J("[map.truck.s.x, map.truck.s.z]");
  check(Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) > 1.5, `drive ${l}: the truck drives`, `${Math.hypot(s1[0] - s0[0], s1[1] - s0[1]).toFixed(1)} m`);
  await tapOn(l === "c" ? ".tc-drive .go button" : '.tc-drive [aria-label="Drive to the nearest cave"]');
  await sleep(400);
  check((await J("map.pilot.state")) === "driving", `drive ${l}: one tap and it drives to a cave by itself`, await J(`document.querySelector(".tc-drive .next").textContent`));
}
await tapOn('.tc-drive [data-go="place"]');
await sleep(300);
check(await J("map.toPlace && map.lockedId === null"), "tapping the named place drives there instead");
await b.waitFor("map.holdings.canOpen", 60000);
await sleep(300);
await shot("gate");
await tapOn(".pl-prompt");
await sleep(500);
check(await J("map.holdings.isOpen"), "at its gate a tap opens the place");
check(await J(`(() => { const r = document.querySelector(".pl-card:not([hidden])").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 380; })()`), "the card is readable and on the screen");
await shot("place");
await tapOn('.pl-card:not([hidden]) [data-cmd="close"]');
await sleep(200);

// ---------------------------------------------------------------- the world map
await tapOn('.tc-drive [data-a="world"]');
await b.waitFor("map.holdings.world.isOpen && map.holdings.world.ready");
await sleep(500);
const z0 = await J("map.holdings.world.view.s");
await T("touchStart", [[200, 200, 1], [260, 200, 2]]);
for (let i = 1; i <= 6; i++) await T("touchMove", [[200 - i * 12, 200, 1], [260 + i * 12, 200, 2]]);
await T("touchEnd", []);
const z1 = await J("map.holdings.world.view.s");
check(z1 > z0 * 1.8, "two fingers zoom the world map", `${z0.toFixed(2)} to ${z1.toFixed(2)}`);
const pin = await J(`(() => { const w = map.holdings.world; const r = w.canvas.getBoundingClientRect(); for (let y = 60; y < r.height - 40; y += 8) for (let x = 20; x < r.width - 20; x += 8) { const i = w.pick(x, y); if (i >= 0 && i !== w.chosen) return [r.left + x, r.top + y, i]; } })()`);
await tap(pin[0], pin[1]);
await sleep(200);
check((await J("map.holdings.world.chosen")) === pin[2], "a tap picks a pin");
await shot("world");
await tapOn(".wm [data-x]");
await sleep(200);

// ---------------------------------------------------------------- the base, and upright
await tapOn('.tc-drive [data-a="base"]');
await b.waitFor("map.base.active", 10000);
await sleep(4500);
await shot("base");
check(await J(`(() => { const r = document.querySelector(".mh .basebtn:not(.clanbtn):not(.worldbtn)").getBoundingClientRect(); return r.width > 40 && r.height >= 44; })()`), "the base has a way back");
await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(700);
await shot("base-upright");
check(await J(`getComputedStyle(document.querySelector(".tc-turn")).display === "none"`), "the base works upright");
await b.goto(`${URL}/?map&noauto`);
await b.waitFor("window.map?.ready");
await sleep(500);
check(await J(`getComputedStyle(document.querySelector(".tc-turn")).display !== "none"`), "the drive asks to be held sideways");
await shot("drive-upright");

}

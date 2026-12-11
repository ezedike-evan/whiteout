// Headless checks for the rules that only exist in 3D: camera modes, forced third-person, lock-on,
// aim assist, pause, the boss-intro camera and its skip, parry, and the settings that persist.
// Runs on the bare test floor (?stub) so it does not depend on the art. Waits on game state only.
//
//   node tools/checks.mjs [--port 9333] [--url http://localhost:5200]

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9333));
const URL = arg("url", "http://localhost:5200");

const t0 = Date.now();
const fails = [];
const check = (ok, what, extra = "") => {
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${ok ? "PASS" : "FAIL"} ${what}${ok || !extra ? "" : "  -> " + extra}`);
  if (!ok) fails.push(what);
};

const b = await launch({ port: PORT });
const js = (s) => b.evalJs(`(() => { const g = window.game, a = g.arena, p = g.player, c = g.cub; ${s} })()`);
const open = async (query) => {
  await b.goto(`${URL}/?noauto&stub&${query}`);
  await b.waitFor("window.game?.ready", 90000);
  await js("try { localStorage.removeItem('whiteout3d.settings'); } catch {} g.settings = { sens: 1, invertY: false, camMode: 'third' }; g.debug.god = true; g.start(); return true;");
  await b.waitFor("game.arena.ticks > 70", 30000, 15);
};
/** Wait until `n` more simulation steps have run. */
const steps = async (n) => {
  await js(`window.__until = a.ticks + ${n}; return true;`);
  return b.waitFor("game.arena.ticks >= window.__until", 30000, 10);
};
const press = (name) => js(`g.input.inject("${name}"); return true;`);
const face = (yaw) => js(`g.rig.yaw = ${yaw}; return true;`);

try {
  // ------------------------------------------------------------ camera modes
  await open("quiet");
  check((await js("return g.camMode")) === "third", "third-person is the default camera");
  await press("camera");
  await steps(20);
  check((await js("return g.camMode")) === "first", "C / L3 switches to first-person");
  check(await js("return g.rig.firstPerson() && g.rig.showArms && g.rig.hideLofi"), "first-person: view is first-person, arms shown, body hidden");
  check((await js("try { return JSON.parse(localStorage.getItem('whiteout3d.settings')).camMode } catch (e) { return 'ERR ' + e }")) === "first", "camera choice is saved to localStorage");
  const eye = await js("return { y: g.rig.camera.position.y, d: Math.hypot(g.rig.camera.position.x - p.x, g.rig.camera.position.z - p.z) }");
  check(Math.abs(eye.y - 1.25) < 0.05 && eye.d < 0.3, "first-person eye sits at Lofi's head (1.25 m)", JSON.stringify(eye));
  check(await js("return a.heelAhead()"), "first-person: the Cub heels beside and ahead (stays in view)");

  // Yeti Toss forces third-person, then returns.
  await js("const e = a.spawnNow('imp', p.x, p.z - 6); e.cd = 99; e.hp = e.maxHp = 9999; window.__e = e; return true;");
  await face(-Math.PI / 2);
  await steps(30);
  await press("toss");
  check(await b.waitFor("game.player.state === 'tossed'", 10000, 10), "E / RB: the Cub grabs and throws Lofi");
  check(await js("return !g.rig.firstPerson()"), "Yeti Toss switches to third-person");
  check(await b.waitFor("game.player.state === 'land'", 10000, 10), "toss ends in the slam landing");
  check(await js("return !g.rig.firstPerson()"), "still third-person on the slam");
  check(await b.waitFor("game.player.state === 'free' && game.rig.firstPerson()", 10000, 10), "returns to first-person after the slam");
  check(await js("return window.__e.hp < 9999"), "the toss / slam damaged the imp in its path");

  // Death shows third-person.
  await js("g.debug.god = false; p.iframes = 0; a.hurtPlayer(p, 999, { x: p.x, z: p.z - 1 }, 5); return true;");
  await steps(15);
  check(await js("return p.dead && g.state === 'lost' && !g.rig.firstPerson()"), "defeat shows in third-person");

  // ------------------------------------------------------------ third-person geometry
  await open("quiet");
  await js("p.x = p.px = 22.5; p.z = p.pz = 16; g.rig.reset(); return true;");
  await steps(60);
  const tp = await js("const cam = g.rig.camera.position; return { back: cam.z - p.z, up: cam.y, side: cam.x - p.x, fov: g.rig.camera.fov }");
  check(tp.back > 3.6 && tp.back < 4.6 && tp.side > 0.4 && tp.side < 0.8 && Math.abs(tp.fov - 60) < 0.1, "third-person: about 4.5 m behind, 0.6 m to the right shoulder, FOV 60", JSON.stringify(tp));
  check(tp.up > 2.4 && tp.up < 3.8, "third-person: camera above Lofi (pivot 1.8 m up, pitched down)", JSON.stringify(tp));
  // Hugging the south wall: the camera pulls in instead of leaving the pass.
  await js("p.x = p.px = 22.5; p.z = p.pz = 26.6; g.rig.reset(); return true;");
  await steps(60);
  const wall = await js("const cam = g.rig.camera.position; return { z: cam.z, back: cam.z - p.z }");
  check(wall.z < 29.2 && wall.back < 3 && wall.back > 0.5, "camera pulls in against the south cliff", JSON.stringify(wall));
  // Behind a pillar: the boom stops in front of it.
  await js("p.x = p.px = 22.5; p.z = p.pz = 23.0; g.rig.reset(); return true;");
  await steps(60);
  const pil = await js("const cam = g.rig.camera.position; return { z: cam.z, dPillar: Math.hypot(cam.x - 22.5, cam.z - 25.3125) }");
  check(pil.dPillar > 0.9 || pil.z < 24.4, "camera does not sit inside the pillar behind Lofi", JSON.stringify(pil));
  // Pitch is clamped.
  await js("g.rig.pitch = 9; return true;");
  await steps(3);
  check((await js("return g.rig.pitch")) <= 1.16, "pitch is clamped (looking down)");
  await js("g.rig.pitch = -9; return true;");
  await steps(3);
  check((await js("return g.rig.pitch")) >= -0.51, "pitch is clamped (looking up)");

  // ------------------------------------------------------------ camera-relative movement and aim
  await open("quiet");
  await js("p.x = p.px = 22.5; p.z = p.pz = 16; g.rig.reset(); return true;");
  await face(0); // camera faces east (+x)
  await js("g.input.virtualStick = { x: 0, y: 1 }; return true;");
  await steps(40);
  const mv = await js("g.input.virtualStick = null; return { dx: p.x - 22.5, dz: p.z - 16 }");
  check(mv.dx > 1.5 && Math.abs(mv.dz) < 0.3, "movement is camera-relative (forward = where the camera faces)", JSON.stringify(mv));
  await js("p.x = p.px = 22.5; p.z = p.pz = 16; p.vx = p.vz = 0; return true;");
  await face(-Math.PI / 2);
  const noAssist = await js("const d = a.aimDir(); return [d.x, d.z]");
  check(Math.abs(noAssist[0]) < 1e-6 && Math.abs(noAssist[1] + 1) < 1e-6, "no enemies: attacks aim where the camera faces", JSON.stringify(noAssist));
  await js("const e = a.spawnNow('imp', p.x + 1.5, p.z - 4); e.cd = 99; e.hp = e.maxHp = 9999; window.__in = e; return true;"); // about 20 degrees off, 4.3 m
  const assist = await js("const d = a.aimDir(), e = window.__in, l = Math.hypot(e.x - p.x, e.z - p.z); return Math.hypot(d.x - (e.x - p.x) / l, d.z - (e.z - p.z) / l)");
  check(assist < 1e-6, "aim assist snaps to an enemy inside the 35 degree cone and 7 m");
  await js("window.__in.x = p.x + 5; window.__in.z = p.z - 1; return true;"); // about 79 degrees off
  const off = await js("const d = a.aimDir(); return [d.x, d.z]");
  check(Math.abs(off[0]) < 1e-6, "no snap to an enemy outside the cone", JSON.stringify(off));
  await js("window.__in.x = p.x + 0.5; window.__in.z = p.z - 9; return true;"); // in the cone but 9 m away
  const far = await js("const d = a.aimDir(); return [d.x, d.z]");
  check(Math.abs(far[0]) < 1e-6, "no snap to an enemy beyond 7 m", JSON.stringify(far));

  // ------------------------------------------------------------ lock-on
  await js("window.__in.x = p.x - 1; window.__in.z = p.z - 3; const e = a.spawnNow('imp', p.x + 3, p.z + 5); e.cd = 99; e.hp = e.maxHp = 9999; window.__far = e; return true;");
  await face(-Math.PI / 2);
  await press("lock");
  await steps(3);
  check(await js("return a.lock === window.__in"), "Tab / R3 locks the enemy the camera looks at");
  const locked = await js("const d = a.aimDir(), e = a.lock, l = Math.hypot(e.x - p.x, e.z - p.z); return Math.hypot(d.x - (e.x - p.x) / l, d.z - (e.z - p.z) / l)");
  check(locked < 1e-6, "attacks aim at the locked target");
  await press("lock");
  await steps(3);
  check(await js("return a.lock === window.__far"), "pressing again cycles to the next enemy");
  await steps(50);
  const framed = await js("const e = a.lock; let d = Math.atan2(e.z - p.z, e.x - p.x) - g.rig.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d)");
  check(framed < 0.2, "the camera turns to frame the locked target", String(framed));
  await press("lock");
  await steps(3);
  check(await js("return a.lock === null"), "pressing past the last enemy releases the lock");
  await press("lock");
  await steps(3);
  await js("a.lock.onHit(99999, { x: 0, z: -1 }, 0, 'heavy'); return true;");
  await steps(30);
  check(await js("return a.lock === null"), "the lock releases when the target dies");

  // ------------------------------------------------------------ parry
  await open("quiet");
  await js("p.x = p.px = 22.5; p.z = p.pz = 16; g.rig.reset(); const e = a.spawnNow('brute', p.x, p.z - 6); e.cd = 99; e.hp = e.maxHp = 9999; window.__ar = e; return true;");
  await face(-Math.PI / 2);
  await steps(5);
  // A shard flying at Lofi from the north; the brute walking in behind it is the nearest enemy.
  await js("a.fireShard(p.x, p.z - 1.35, { x: 0, z: 1 }); g.input.inject('light'); return true;");
  check(await b.waitFor("game.arena.shards.some((s) => s.owner === 'lofi')", 5000, 5), "a light swing parries an enemy shard back");
  check(await b.waitFor("window.__ar.hp < 9999", 10000, 10), "the parried shard hits an enemy for reflect damage");

  // ------------------------------------------------------------ pause
  await open("quiet");
  await press("pause");
  check(await b.waitFor("game.state === 'paused'", 5000, 10), "Esc / P / START pauses");
  const t1 = await js("return a.ticks");
  await b.frames(20);
  check((await js("return a.ticks")) === t1, "the simulation does not advance while paused");
  await press("pause");
  check(await b.waitFor("game.state !== 'paused'", 5000, 10), "pressing pause again resumes");
  await steps(5);
  check((await js("return a.ticks")) > t1, "the simulation runs again after resuming");

  // ------------------------------------------------------------ boss intro camera and skip
  await open("boss");
  check(await b.waitFor("game.arena.cine && game.arena.cine.kind === 'boss'", 30000, 10), "boss wake-up starts the intro camera");
  const before = await js("return { x: p.x, z: p.z }");
  await js("g.input.virtualStick = { x: 0, y: 1 }; g.input.inject('light'); return true;");
  await steps(20);
  const during = await js("return { x: p.x, z: p.z, st: p.state }");
  check(Math.hypot(during.x - before.x, during.z - before.z) < 0.01 && during.st === "free", "Lofi takes no input during the boss intro", JSON.stringify(during));
  check(await b.waitFor("!!game.boss", 30000, 10), "RIMEJAW appears during the intro");
  await steps(10);
  const camLook = await js("const d = new g.rig.camera.position.constructor(); g.rig.camera.getWorldDirection(d); const bs = a.bosses, B = { x: bs.reduce((s, b) => s + b.x, 0) / bs.length, z: bs.reduce((s, b) => s + b.z, 0) / bs.length }; const to = { x: B.x - g.rig.camera.position.x, z: B.z - g.rig.camera.position.z }; const l = Math.hypot(to.x, to.z), dl = Math.hypot(d.x, d.z); return (d.x * to.x + d.z * to.z) / (l * dl);");
  check(camLook > 0.9, "the intro camera looks at the RIMEJAWs (and the gate behind them)", String(camLook));
  await press("confirm");
  await steps(3);
  check(await js("return a.cine === null"), "confirm skips the boss intro");
  await steps(30);
  const after = await js("g.input.virtualStick = null; return Math.hypot(p.x - " + before.x + ", p.z - " + before.z + ")");
  check(after > 0.5, "control returns after the skip", String(after));

  // ------------------------------------------------------------ sim / render separation sanity
  check(await js("return typeof p.x === 'number' && typeof p.z === 'number' && typeof p.y === 'number' && !('sprite' in p)"), "entities hold plain sim state (no render objects)");

  const errs = [...new Set(b.errors)];
  check(errs.length === 0, `console clean (${errs.length} errors / warnings)`);
  if (errs.length) console.log(errs.slice(0, 20).join("\n"));
} finally {
  await b.close();
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join("\n - ")}` : "\nALL CHECKS PASSED");
process.exit(fails.length ? 1 : 0);

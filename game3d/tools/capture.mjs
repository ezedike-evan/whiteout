// Stage every required moment in headless Chrome and save a screenshot of each to docs/media/3d/.
// Each shot waits on game state, freezes the simulation on the exact frame, and captures.
//
//   node tools/capture.mjs [--port 9333] [--url http://localhost:5200] [--out ../docs/media/3d] [--only 05,12]
//
// The list of shots is the one in docs/3D_SPEC.md ("Verification").

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9333));
const URL = arg("url", "http://localhost:5200");
const OUT = resolve(arg("out", resolve(here, "../../docs/media/3d")));
const ONLY = arg("only", "")
  .split(",")
  .filter(Boolean);
mkdirSync(OUT, { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const b = await launch({ port: PORT });
const js = (s) => b.evalJs(`(() => { const g = window.game, a = g.arena, p = g.player, c = g.cub; ${s} })()`);
const want = (name) => !ONLY.length || ONLY.some((o) => name.startsWith(o));
const made = [];

/** Load the game and get into a quiet arena: no waves, Lofi cannot be hurt, camera facing north. */
async function arena(query = "", { god = true } = {}) {
  await b.goto(`${URL}/?noauto&quiet${query ? "&" + query : ""}`);
  await b.waitFor("window.game?.ready", 90000);
  await js(`g.debug.god = ${god}; g.debug.fakeLock = true; g.start(); return true;`);
  // Let the title camera blend out and the heel settle.
  await b.waitFor("game.arena.ticks > 90", 30000);
}
const freeze = () => js("g.debug.freeze = true; return true;");
const thaw = () => js("g.debug.freeze = false; return true;");
/**
 * Freeze the simulation on the exact step where `cond` first holds (a hook inside the game loop,
 * so nothing is missed between polls), shoot, thaw. `cond` is JS over g, a, p, c and B (the boss).
 * `each` is optional JS run on every step before the test (e.g. to keep pressing a button).
 */
async function snap(name, cond, ms = 60000, each = "") {
  if (cond) {
    await js(`g.debug.freezeWhen = () => { const B = g.boss; ${each}; return !!(${cond}); }; return true;`);
    const ok = await b.waitFor("game.debug.freeze === true", ms, 15);
    if (!ok) {
      log("  !! timed out staging", name);
      await js("g.debug.freezeWhen = null; return true;");
      await freeze();
    }
  } else await freeze();
  await b.shot(`${OUT}/${name}.png`);
  made.push(`${name}.png`);
  log("shot", name);
  await thaw();
}
/** Place Lofi and the camera. yaw: -PI/2 = north. */
const place = (x, z, yaw = -Math.PI / 2, pitch = 0.3) =>
  js(`p.x = p.px = ${x}; p.z = p.pz = ${z}; p.vx = p.vz = 0; p.heading = p.pHeading = ${yaw}; g.rig.yaw = ${yaw}; g.rig.pitch = ${pitch}; g.rig.reset(); g.rig.yaw = ${yaw}; g.rig.pitch = ${pitch}; c.x = c.px = ${x} - 0.7; c.z = c.pz = ${z} + 1.0; return true;`);
/** Spawn an enemy relative to Lofi: `ahead` meters along the camera's forward, `side` to the right. */
const foe = (kind, ahead, side = 0, extra = "") =>
  js(`const f = g.rig.forward(); const e = a.spawnNow("${kind}", p.x + f.x * ${ahead} - f.z * ${side}, p.z + f.z * ${ahead} + f.x * ${side}); e.heading = e.pHeading = Math.atan2(p.z - e.z, p.x - e.x); window.__e = e; ${extra} return true;`);
const settle = (ticks = 20) => js(`const t = a.ticks; window.__until = t + ${ticks}; return true;`).then(() => b.waitFor("game.arena.ticks >= window.__until", 30000, 15));

try {
  // ------------------------------------------------------------ title
  if (want("01")) {
    await b.goto(`${URL}/?noauto`);
    await b.waitFor("window.game?.ready && game.frames > 30", 90000);
    await b.shot(`${OUT}/01-title.png`);
    made.push("01-title.png");
    log("shot 01-title");
  }

  // ------------------------------------------------------------ cameras
  if (want("02")) {
    await arena();
    await place(22.5, 20);
    await js("g.input.virtualStick = { x: 0.35, y: 1 }; return true;");
    await settle(40);
    await snap("02-third-person-run");
    await js("g.input.virtualStick = null; return true;");
  }
  if (want("03")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.12);
    await js('g.setCamMode("first"); return true;');
    await foe("imp", 5.5, -1.2, "e.cd = 99;");
    await foe("imp", 7, 2, "e.cd = 99;");
    await settle(45);
    await snap("03-first-person-fists", "g.rig.showArms");
    await js('g.setCamMode("third"); return true;');
  }

  // ------------------------------------------------------------ enemy telegraphs
  if (want("04")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.42);
    await foe("imp", 2.2, 0.6, "e.cd = 0;");
    await snap("04-imp-lunge-telegraph", "window.__e.state === 'windup' && window.__e.t > 0.3");
  }
  if (want("05")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.34);
    await foe("archer", 6.4, -1.5, "e.cd = 0;");
    await snap("05-archer-aim-telegraph", "window.__e.state === 'windup' && window.__e.t > 0.55");
  }
  if (want("06")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.42);
    await foe("brute", 2.5, 0.3, "e.cd = 0;");
    await snap("06-brute-slam-telegraph", "window.__e.state === 'windup' && window.__e.t > 0.7");
    await snap("06b-brute-slam-hit", "window.__e.state === 'recover' && window.__e.t > 0.04");
  }

  // ------------------------------------------------------------ Lofi's moves
  if (want("07")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.36);
    await foe("imp", 1.5, 0.1, "e.cd = 99; e.hp = e.maxHp = 500;");
    await foe("imp", 1.7, -0.9, "e.cd = 99; e.hp = e.maxHp = 500;");
    await settle(12);
    await js('g.input.inject("light"); return true;');
    await snap("07-light-combo-hit", "p.state === 'attack' && p.phase === 'active'");
    // Finisher: keep pressing light through the chain.
    await snap("07b-light-combo-finisher", "p.state === 'attack' && p.combo === 2 && p.phase === 'active'", 10000, "if (p.combo < 2 || p.state !== 'attack') g.input.inject('light')");
  }
  if (want("08")) {
    await arena();
    await place(22.5, 20, -Math.PI / 2, 0.4);
    await foe("imp", 1.6, 0.2, "e.cd = 99; e.hp = e.maxHp = 500;");
    await foe("imp", 1.9, -0.8, "e.cd = 99; e.hp = e.maxHp = 500;");
    await settle(12);
    await js('g.input.inject("heavy"); return true;');
    await snap("08-heavy-windup", "p.state === 'heavy' && p.phase === 'windup' && p.t > 0.2");
    await snap("08b-heavy-slam", "p.state === 'heavy' && p.phase === 'recover' && p.t > 0.05");
  }
  if (want("09")) {
    await arena();
    await place(22.5, 21, -Math.PI / 2, 0.3);
    await foe("imp", 6.5, 0.4, "e.cd = 99; e.hp = e.maxHp = 500;");
    await foe("imp", 7.2, -0.7, "e.cd = 99; e.hp = e.maxHp = 500;");
    await foe("archer", 7.6, 1.3, "e.cd = 99; e.hp = e.maxHp = 500;");
    await settle(30);
    await js('g.input.inject("toss"); return true;');
    await snap("09-yeti-toss-grab", "p.state === 'grabbed' && p.t > 0.06", 10000);
    await snap("09b-yeti-toss-midair", "p.state === 'tossed' && p.tossK > 0.42");
    await snap("09c-yeti-toss-slam", "p.state === 'land' && p.t > 0.03");
  }

  // ------------------------------------------------------------ boss
  const boss = async (query = "boss") => {
    await b.goto(`${URL}/?noauto&${query}`);
    await b.waitFor("window.game?.ready", 90000);
    await js("g.debug.god = true; g.debug.fakeLock = true; g.start(); return true;");
    await b.waitFor("!!game.boss", 60000, 15);
  };
  const bossIdle = async () => {
    await b.waitFor("game.boss.bs === 'idle'", 60000, 15);
    await js("g.boss.cd = 99; g.arena.cine = null; c.order = 'follow'; return true;");
    // Stand in front of it, camera on it.
    await js("const B = g.boss; p.x = p.px = B.x + 0.6; p.z = p.pz = B.z + 5.2; p.vx = p.vz = 0; c.x = c.px = p.x - 1.2; c.z = c.pz = p.z + 0.6; g.rig.reset(); g.rig.yaw = Math.atan2(B.z - p.z, B.x - p.x); g.rig.pitch = 0.2; return true;");
    await settle(30);
    await js("g.boss.cd = 99; return true;");
  };
  if (want("10")) {
    await boss();
    await snap("10-boss-intro-rise", "B.bs === 'intro' && B.t > 0.45");
    await snap("10b-boss-intro-card", "B.bs === 'intro' && B.t > 1.05");
    await snap("10c-boss-intro-roar", "B.bs === 'intro' && B.t > 1.5");
  }
  if (want("11")) {
    await boss();
    await bossIdle();
    await js('g.boss.startAttack("swipe"); return true;');
    await snap("11-boss-swipe-telegraph", "B.bs === 'swipe' && B.t > 0.46");
    await snap("11b-boss-swipe-hit", "B.bs === 'swipe' && B.fired === 1");
    await b.waitFor("game.boss.bs === 'idle'", 30000, 15);
  }
  if (want("12")) {
    await boss();
    await bossIdle();
    await js('g.boss.startAttack("fan"); return true;');
    await snap("12-boss-fan-telegraph", "B.bs === 'fan' && B.t > 0.62");
    await snap("12b-boss-fan-shards", "B.bs === 'fan' && B.fired >= 1 && B.t > 0.95");
  }
  if (want("13")) {
    await boss();
    await bossIdle();
    await js('g.boss.startAttack("leap"); return true;');
    await snap("13-boss-leap-crouch", "B.bs === 'leap' && B.leap === 'crouch' && B.t > 0.3");
    await js("g.rig.pitch = 0.5; return true;");
    await snap("13b-boss-leap-marker-hunting", "B.bs === 'leap' && B.leap === 'air' && B.t > 0.4");
    await snap("13c-boss-leap-marker-locked", "B.bs === 'leap' && B.leap === 'fall' && B.t > 0.1");
    // Lofi rolls out of the circle (staged as a hop south), so the crash and the stuck boss are in view.
    await js("p.z = p.pz = Math.min(26, p.z + 4.6); c.z = c.pz = p.z + 0.8; g.rig.pitch = 0.22; return true;");
    await snap("13d-boss-leap-landed", "B.bs === 'leap' && B.leap === 'recover' && B.t > 0.05");
    await snap("13e-boss-leap-stuck", "B.bs === 'leap' && B.leap === 'recover' && B.t > 0.6");
  }
  if (want("14")) {
    await boss();
    await bossIdle();
    await js('g.boss.phase = 3; g.rig.pitch = 0.16; g.boss.startAttack("spikes"); return true;');
    await snap("14-boss-spikes-windup", "B.bs === 'spikes' && B.t > 0.4");
    await js("g.rig.pitch = 0.45; return true;");
    await snap("14b-boss-spikes-telegraph", "B.bs === 'spikes' && B.fired === 1 && B.t > 0.55 + 0.42");
    await snap("14c-boss-spikes-erupt", "B.bs === 'spikes' && B.t > 0.55 + 0.66");
  }
  if (want("15")) {
    await boss();
    await bossIdle();
    await js('g.boss.phase = 3; g.rig.pitch = 0.36; g.boss.startAttack("ring"); return true;');
    await snap("15-boss-ring-telegraph", "B.bs === 'ring' && B.t > 0.7");
    await snap("15b-boss-ring-shards", "B.bs === 'ring' && B.fired === 1 && B.t > 1.12");
  }
  if (want("16")) {
    await boss();
    await bossIdle();
    await js('g.boss.breakMeter = 99; g.boss.onHit(10, { x: 0, z: -1 }, 1, "heavy"); return true;');
    await snap("16-boss-broken-stun", "B.bs === 'broken' && B.t > 0.9");
  }
  if (want("17")) {
    await boss();
    await bossIdle();
    await js("g.boss.pendingPhase = 2; g.boss.cd = 0; return true;");
    await snap("17-boss-phase-roar", "B.bs === 'roar' && B.t > 0.45");
    await snap("17b-boss-roar-imps", "B.bs !== 'roar' && g.enemies.length >= 3", 30000);
  }
  if (want("18")) {
    await boss();
    await bossIdle();
    await js('g.boss.hp = 1; g.boss.onHit(5, { x: 0, z: -1 }, 0, "lofi"); return true;');
    await snap("18-boss-death", "B.bs === 'dying' && B.t > 0.9");
    await b.waitFor("game.state === 'won'", 60000, 15);
    await snap("18b-boss-shatter", "g.state === 'won'");
    // The win banner comes 0.9 s after the boss falls.
    await js("window.__until = a.ticks + 80; return true;");
    await b.waitFor("game.arena.ticks >= window.__until && game.arena.fx.timeScale > 0.9", 60000, 15);
    await b.shot(`${OUT}/19-win-screen.png`);
    made.push("19-win-screen.png");
    log("shot 19-win-screen");
  }
  if (want("20")) {
    await boss();
    await bossIdle();
    await js("g.debug.god = false; p.iframes = 0; a.hurtPlayer(p, 999, { x: p.x, z: p.z - 1 }, 6); return true;");
    await b.waitFor("game.state === 'lost' && game.arena.fx.timeScale > 0.9", 60000, 15);
    await b.shot(`${OUT}/20-lose-screen.png`);
    made.push("20-lose-screen.png");
    log("shot 20-lose-screen");
  }

  // ------------------------------------------------------------ threat arrow in first-person
  if (want("21")) {
    await arena();
    await place(22.5, 18, -Math.PI / 2, 0.1);
    await js('g.setCamMode("first"); return true;');
    await foe("imp", 6, 0.5, "e.cd = 99;");
    // One imp behind Lofi, about to lunge.
    await foe("imp", -2.0, 0.9, "e.cd = 0;");
    await snap("21-first-person-threat-arrow", "g.rig.showArms && window.__e.state === 'windup' && window.__e.t > 0.2");
    await js('g.setCamMode("third"); return true;');
  }
  if (want("22")) {
    // The whole fight at a glance: wave 3 in third-person.
    await b.goto(`${URL}/?noauto&wave=3`);
    await b.waitFor("window.game?.ready", 90000);
    await js("g.debug.god = true; g.debug.fakeLock = true; g.start(); return true;");
    await snap("22-wave3-fight", "g.wave === 2 && g.enemies.length >= 6 && g.enemies.every((e) => e.state !== 'spawn')");
  }

  const errs = [...new Set(b.errors)];
  console.log(`\n${made.length} screenshots in ${OUT}`);
  console.log(errs.length ? `CONSOLE ERRORS (${errs.length}):\n` + errs.slice(0, 20).join("\n") : "console clean");
  process.exitCode = errs.length ? 1 : 0;
} finally {
  await b.close();
}
process.exit(process.exitCode ?? 0);

// Replay checks: a bot plays caves in the browser, then this process replays each fight from nothing but its stored
// inputs (the same code the server uses) and must get the same result. Also: changed inputs or a changed army must not
// pass for the same fight. Needs the dev server (npm run dev) on :5200.
//
//   node tools/replaycheck.mjs [--port 9401] [--url http://localhost:5200] [--save file.json]

import { writeFileSync } from "node:fs";
import { createServer } from "vite";
import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { replay, decode, validSetup, FRAME, setupArena } = await vite.ssrLoadModule("/src/sim/Replay.ts");
const { Arena } = await vite.ssrLoadModule("/src/world/Arena.ts");
const b = await launch({ port: Number(arg("port", 9401)) });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

await b.goto(`${URL}/?map&noauto&clean&noprofile`);
await b.waitFor("window.map?.ready", 180000);
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");

const saved = [];
// The last column is the tavern's supplies: 10 makes the soldiers thirsty (mood 1), 0 unhappy (mood 2), 60 is fine.
for (const [tier, soldiers, level, power, stock] of [[1, 30, 1, null, 60], [3, 60, 3, 1, 10], [5, 200, 2, 0, 0]]) {
  await b.evalJs(`sessionStorage.setItem('whiteout.campaign', JSON.stringify({ soldiers: ${soldiers} })); localStorage.removeItem('whiteout.run'); localStorage.setItem('whiteout.profile', JSON.stringify({ level: ${level}, stock: ${stock}, stockAt: Date.now(), commander: ${power === null ? "null" : `{ number: 9, power: ${power}, net: 'testnet' }`} })); 0`);
  await b.goto(`${URL}/?cave=${tier}&clean`);
  await b.waitFor("window.game?.ready && window.game.screen === 'play'", 180000);
  await b.evalJs("game.debug.stay = true");
  await installBot(b, { god: false, speed: 4 });
  await b.waitFor("game.state === 'won' || game.state === 'lost'", 400000, 250);
  const live = await b.evalJs("(() => { game.leaveCave(); const r = game.caveResult(); return { r, run: JSON.parse(localStorage.getItem('whiteout.run') ?? 'null') }; })()");
  const run = live?.run;
  check(!!run, `tier ${tier}: the fight was stored`, run ? `${run.result}, ${Math.round((run.inputs.length * 3) / 4 / FRAME / 60)} s of input, ${Math.round(run.inputs.length / 1024)} KB` : "");
  if (!run) continue;
  saved.push(run);
  const mood = stock === 0 ? 2 : stock < 25 ? 1 : 0;
  check((run.setup.mood ?? 0) === mood, `tier ${tier}: the soldiers' mood (${mood}) is in the recorded setup`, `mood ${run.setup.mood}`);
  const t0 = Date.now();
  const out = replay(run.setup, decode(run.inputs));
  check(validSetup(run.setup) && out.result === live.r.result && out.kills === live.r.kills && out.seconds === live.r.seconds, `tier ${tier}: the replay matches the live fight`, `live ${live.r.result}/${live.r.kills} kills/${live.r.seconds}s, replay ${out.result}/${out.kills}/${out.seconds}s in ${Date.now() - t0} ms`);
  const same = replay(run.setup, decode(run.inputs));
  check(JSON.stringify(same) === JSON.stringify(out), `tier ${tier}: replaying again gives the same`);
  const other = replay({ ...run.setup, seed: (run.setup.seed + 1) >>> 0 }, decode(run.inputs));
  check(JSON.stringify(other) !== JSON.stringify(out), `tier ${tier}: the same inputs with other dice are a different fight`, `${other.result}/${other.kills}/${other.ticks} vs ${out.result}/${out.kills}/${out.ticks}`);
  if (mood) {
    // The arrows really hit softer: the arena built from the recorded setup has the damage the mood gives (x0.95 or x0.85).
    const dmg = (m) => { const a = new Arena({ rumble() {} }, { forward: () => ({ x: 1, z: 0 }), firstPerson: () => false }); setupArena(a, { ...run.setup, mood: m }); return a.archerDamageMul; };
    const ratio = dmg(mood) / dmg(0);
    check(Math.abs(ratio - (mood === 1 ? 0.95 : 0.85)) < 1e-9, `tier ${tier}: the mood lowers the archers' damage (x${mood === 1 ? "0.95" : "0.85"}) in the replay's own arena`, `ratio ${ratio}`);
    check(!validSetup({ ...run.setup, mood: 3 }) && !validSetup({ ...run.setup, mood: 0.5 }) && validSetup({ ...run.setup, mood: undefined }), `tier ${tier}: only moods 0, 1 and 2 (or none, as before the tavern) are a valid setup`);
  }
  const idle = replay({ ...run.setup, soldiers: 0 }, new Uint8Array(decode(run.inputs).length));
  check(idle.result !== "won", `tier ${tier}: with no archers and no input it is not won`, idle.result);
}
if (arg("save", "")) writeFileSync(arg("save", ""), JSON.stringify(saved));
const bad = b.errors.filter((e) => !/pubKeyCredParams/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
await vite.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

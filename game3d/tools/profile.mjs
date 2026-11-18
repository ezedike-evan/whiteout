// CPU profile of the running game from headless Chrome: where does the JavaScript time go?
//
//   node tools/profile.mjs [--port 9333] [--url http://localhost:5200] [--scene title|wave3|boss] [--seconds 4]
//
// Prints the functions with the most self time.

import { installBot } from "./bot.mjs";
import { launch, sleep } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9333));
const URL = arg("url", "http://localhost:5200");
const SCENE = arg("scene", "boss");
const SECONDS = Number(arg("seconds", 4));

const b = await launch({ port: PORT });
try {
  await b.goto(`${URL}/?noauto${SCENE === "boss" ? "&boss" : SCENE === "wave3" ? "&wave=3" : ""}`);
  await b.waitFor("window.game?.ready", 90000);
  if (SCENE !== "title") {
    await b.evalJs("game.start()");
    if (SCENE === "boss") {
      await b.waitFor("game.boss && game.boss.bs === 'idle'", 60000);
      await b.evalJs(`(() => { const g = game, a = g.arena, B = g.boss; B.phase = 3; B.hp = B.maxHp = 100000;
        for (let i = 0; i < 5; i++) { const e = a.spawnNow("imp", B.x + Math.cos(i) * 5, B.z + 4 + Math.sin(i) * 3); e.hp = e.maxHp = 100000; }
        for (let i = 0; i < 2; i++) { const e = a.spawnNow("archer", B.x - 8 + i * 16, B.z + 8); e.hp = e.maxHp = 100000; }
        return true; })()`);
    } else await b.waitFor("game.enemies.length >= 6", 60000);
    await installBot(b, { god: true, speed: 1, attack: true });
  }
  await sleep(1500);
  await b.send("Profiler.enable");
  await b.send("Profiler.setSamplingInterval", { interval: 200 });
  const f0 = await b.evalJs("game.frames");
  await b.send("Profiler.start");
  await sleep(SECONDS * 1000);
  const r = await b.send("Profiler.stop");
  const frames = (await b.evalJs("game.frames")) - f0;
  const prof = r.result.profile;
  const dt = prof.timeDeltas ?? [];
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  const self = new Map();
  let total = 0;
  prof.samples.forEach((id, i) => {
    const n = byId.get(id);
    const cf = n.callFrame;
    const file = (cf.url || "").split("/").slice(-2).join("/").split("?")[0];
    const key = `${cf.functionName || "(anonymous)"}  ${file}:${cf.lineNumber + 1}`;
    const us = dt[i] ?? 0;
    self.set(key, (self.get(key) ?? 0) + us);
    total += us;
  });
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 34);
  console.log(`scene ${SCENE}: ${frames} frames in ${SECONDS}s (${(frames / SECONDS).toFixed(0)} fps). Self time per frame, top functions:`);
  for (const [k, us] of top) console.log(`${(us / 1000 / frames).toFixed(3).padStart(8)} ms  ${((us / total) * 100).toFixed(1).padStart(5)}%  ${k}`);
} finally {
  await b.close();
}
process.exit(0);

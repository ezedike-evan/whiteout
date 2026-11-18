// Measure real frame cost on this machine's GPU from headless Chrome.
//
// Headless Chrome is pointed at the hardware GPU (see cdp.mjs) with vsync and the frame-rate limit
// switched off, so requestAnimationFrame runs as fast as the machine can draw. The frame time we
// see is then the true cost of one frame (simulation + draw + composite), and 60 fps needs it to
// stay under 16.7 ms.
//
//   node tools/perf.mjs [--port 9333] [--url http://localhost:5200] [--frames 900] [--query hd]
//
// Scenes: title, wave 3 (6 enemies), boss phase 3 with imps and every effect firing.

import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9333));
const URL = arg("url", "http://localhost:5200");
const FRAMES = Number(arg("frames", 900));
const QUERY = arg("query", "");

const b = await launch({ port: PORT, extra: ["--disable-gpu-vsync", "--disable-frame-rate-limit"] });
const open = async (q) => {
  await b.goto(`${URL}/?noauto${q ? "&" + q : ""}${QUERY ? "&" + QUERY : ""}`);
  await b.waitFor("window.game?.ready", 90000);
};

/** Sample `n` frames in the page: frame times plus peak draw calls / triangles. */
const sample = (n) =>
  b.evalJs(`new Promise((resolve) => {
    const g = window.game;
    const times = [];
    let last = performance.now(), calls = 0, tris = 0, callSum = 0, triSum = 0;
    const f = (now) => {
      times.push(now - last); last = now;
      const r = g.stage.renderer.info.render;
      calls = Math.max(calls, r.calls); tris = Math.max(tris, r.triangles); callSum += r.calls; triSum += r.triangles;
      if (times.length < ${n}) return requestAnimationFrame(f);
      times.shift();
      const s = [...times].sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const pct = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
      resolve({ frames: times.length, avgMs: +avg.toFixed(2), p50: +pct(0.5).toFixed(2), p95: +pct(0.95).toFixed(2), p99: +pct(0.99).toFixed(2), maxMs: +s[s.length - 1].toFixed(2),
        fpsAvg: +(1000 / avg).toFixed(0), over16: times.filter((t) => t > 16.7).length, callsPeak: calls, callsAvg: Math.round(callSum / (times.length + 1)), trisPeak: tris, trisAvg: Math.round(triSum / (times.length + 1)), buffer: g.info().buffer });
    };
    requestAnimationFrame(f);
  })`);

const report = (name, r) => {
  const ok = r.p99 <= 16.7;
  console.log(`${name.padEnd(34)} avg ${String(r.avgMs).padStart(6)} ms (${r.fpsAvg} fps uncapped)  p95 ${r.p95}  p99 ${r.p99}  max ${r.maxMs}  frames>16.7ms ${r.over16}/${r.frames}  calls ${r.callsAvg} avg / ${r.callsPeak} peak  tris ${r.trisAvg} avg / ${r.trisPeak} peak  ${r.buffer}  ${ok ? "OK" : "OVER BUDGET"}`);
};

try {
  const gpu = await (async () => {
    await open("");
    return b.evalJs("(() => { const gl = game.stage.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()");
  })();
  console.log("GPU:", gpu);

  report("title", await sample(FRAMES));

  await open("wave=3");
  await b.evalJs("game.start()");
  await installBot(b, { god: true, speed: 1, attack: false });
  await b.waitFor("game.wave === 2 && game.enemies.length >= 6 && game.enemies.every((e) => e.state !== 'spawn')", 60000);
  report("wave 3: 6 enemies, third-person", await sample(FRAMES));
  await b.evalJs('game.setCamMode("first")');
  report("wave 3: 6 enemies, first-person", await sample(FRAMES));
  await b.evalJs('game.setCamMode("third")');

  await open("boss");
  await b.evalJs("game.start()");
  await b.waitFor("game.boss && game.boss.bs === 'idle'", 60000);
  // Worst case: phase 3, five imps and two archers alive, the bot fighting, every attack in rotation.
  await b.evalJs(`(() => { const g = game, a = g.arena, B = g.boss; B.phase = 3; B.hp = B.maxHp = 100000;
    for (let i = 0; i < 5; i++) { const e = a.spawnNow("imp", B.x + Math.cos(i) * 5, B.z + 4 + Math.sin(i) * 3); e.hp = e.maxHp = 100000; }
    for (let i = 0; i < 2; i++) { const e = a.spawnNow("archer", B.x - 8 + i * 16, B.z + 8); e.hp = e.maxHp = 100000; }
    return true; })()`);
  await installBot(b, { god: true, speed: 1, attack: true });
  report("boss phase 3 + 7 minions, fighting", await sample(FRAMES * 2));
  await b.evalJs('game.setCamMode("first")');
  report("same, first-person", await sample(FRAMES));

  const errs = [...new Set(b.errors)];
  console.log(errs.length ? "CONSOLE ERRORS:\n" + errs.slice(0, 10).join("\n") : "console clean");
} finally {
  await b.close();
}
process.exit(0);

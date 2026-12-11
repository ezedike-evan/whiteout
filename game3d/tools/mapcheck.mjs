// Overworld checks (?map): the terrain builds, it is deterministic, the camera stays inside the map, and the frame
// cost is acceptable on this machine's GPU. Needs the dev server (npm run dev) on :5200.
//
//   node tools/mapcheck.mjs [--port 9361] [--url http://localhost:5200] [--frames 240] [--min-fps 40]
//
// Frame cost is measured with vsync and the frame limit off, so it is the real cost of one frame.

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9361));
const URL = arg("url", "http://localhost:5200");
const FRAMES = Number(arg("frames", 240));
const MIN_FPS = Number(arg("min-fps", 40));

const b = await launch({ port: PORT, extra: ["--disable-gpu-vsync", "--disable-frame-rate-limit"] });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

await b.goto(`${URL}/?map&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);

// 1. Built, and what is in it.
const info = await b.evalJs("map.info()");
check(info.verts > 100000, "terrain built", `${info.verts} vertices, ${info.trees} trees, ${info.rocks} rocks, ${info.spires} spires, ${info.buildMs.toFixed(0)} ms`);
check(info.trees > 2000 && info.rocks > 500, "map is populated");

// 2. Deterministic: same seed, same ground; another seed, other ground.
const sample = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
const again = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
check(JSON.stringify(sample) === JSON.stringify(again), "same seed gives the same ground");
await b.goto(`${URL}/?map&noauto&clean&seed=99`);
await b.waitFor("window.map?.ready", 120000);
const other = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
check(JSON.stringify(sample) !== JSON.stringify(other), "a different seed gives different ground");
await b.goto(`${URL}/?map&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);

// 3. The land is wild but bounded: tall peaks on the rim, flat plateau in the middle.
const shape = await b.evalJs(`(() => { const t = map.terrain; let hi = -1e9, lo = 1e9; for (let z = -780; z <= 780; z += 20) for (let x = -780; x <= 780; x += 20) { const h = t.heightAt(x, z); hi = Math.max(hi, h); lo = Math.min(lo, h); }
  const pl = []; for (let a = 0; a < 8; a++) pl.push(t.heightAt(Math.cos(a) * 30, Math.sin(a) * 30));
  return { hi, lo, plateauSpread: Math.max(...pl) - Math.min(...pl) }; })()`);
check(shape.hi > 120, "tall mountains exist", `highest ${shape.hi.toFixed(0)} m`);
check(shape.plateauSpread < 0.5, "plateau is flat", `spread ${shape.plateauSpread.toFixed(2)} m`);

// 4. The camera cannot leave the map.
await b.evalJs("map.tp(5000, -5000, 30)");
await b.evalJs("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
const edge = (await b.evalJs("map.info()")).pos;
check(Math.abs(edge.x) <= 800 && Math.abs(edge.z) <= 800, "camera is held inside the map", `at ${edge.x.toFixed(0)}, ${edge.z.toFixed(0)}`);

// 5. Frame cost at several places.
const spots = [
  ["plateau", "map.tp(0, 70, 26, 0, -17)"],
  ["frozen lake", "map.tp(...map.places[1] ? [map.places[1].x, map.places[1].z, 18, map.places[1].yaw, -11] : [0,0,10,0,0])"],
  ["highest peak", "map.tp(map.places[2].x, map.places[2].z, 40, map.places[2].yaw, -6)"],
  ["pine forest", "map.tp(map.places[3].x, map.places[3].z, 6, 30, -3)"],
  ["high above", "map.tp(0, 0, 200, 0, -45)"],
];
for (const [name, js] of spots) {
  await b.evalJs(js);
  const r = await b.evalJs(`new Promise((resolve) => {
    const times = []; let last = performance.now(), calls = 0, tris = 0;
    const f = (now) => { times.push(now - last); last = now; const i = map.stage.renderer.info.render; calls = Math.max(calls, i.calls); tris = Math.max(tris, i.triangles);
      if (times.length < ${FRAMES}) return requestAnimationFrame(f);
      times.shift(); const s = [...times].sort((a, b) => a - b); const avg = times.reduce((a, b) => a + b, 0) / times.length;
      resolve({ avg: +avg.toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), calls, tris }); };
    requestAnimationFrame(f); })`);
  const fps = 1000 / r.avg;
  check(fps >= MIN_FPS, `${name}: frame cost`, `${r.avg} ms avg (${fps.toFixed(0)} fps), p95 ${r.p95} ms, ${r.calls} calls, ${(r.tris / 1000).toFixed(0)}k tris`);
}

const errs = b.errors;
check(errs.length === 0, "no console errors", errs.length ? errs.slice(0, 3).join(" | ") : "");
await b.close();
process.exit(failed ? 1 : 0);

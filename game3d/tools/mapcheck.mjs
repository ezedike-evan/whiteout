// Overworld checks (?map): the terrain builds, it is deterministic, the camera stays inside the map, the truck
// drives like a heavy truck (numbers below), and the frame cost is acceptable on this machine's GPU.
// Needs the dev server (npm run dev) on :5200.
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
const FRAMES_TOO = !process.argv.includes("--no-frames");

const b = await launch({ port: PORT, extra: ["--disable-gpu-vsync", "--disable-frame-rate-limit"] });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

await b.goto(`${URL}/?map&noprofile&fly&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);

// 1. Built, and what is in it.
const info = await b.evalJs("map.info()");
check(info.verts > 100000, "terrain built", `${info.verts} vertices, ${info.trees} trees, ${info.rocks} rocks, ${info.spires} spires, ${info.buildMs.toFixed(0)} ms`);
check(info.trees > 2000 && info.rocks > 500, "map is populated");

// 2. Deterministic: same seed, same ground; another seed, other ground.
const sample = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
const again = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
check(JSON.stringify(sample) === JSON.stringify(again), "same seed gives the same ground");
await b.goto(`${URL}/?map&noprofile&fly&noauto&clean&seed=99`);
await b.waitFor("window.map?.ready", 120000);
const other = await b.evalJs(`(() => { const t = map.terrain; const a = []; for (let i = 0; i < 40; i++) a.push(t.heightAt(i * 37 - 700, i * 19 - 300)); return a; })()`);
check(JSON.stringify(sample) !== JSON.stringify(other), "a different seed gives different ground");
await b.goto(`${URL}/?map&noprofile&fly&noauto&clean`);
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


// 4. The truck's physics, on flat ground and ramps with chosen grip (no drawing, run as fast as the CPU goes).
const sim = (js) => b.evalJs(`(() => { ${js} })()`);
const GAS = "{ throttle: 1, steer: 0, handbrake: false }";
const accel = await sim(`let t60 = null; const r = map.simulate({ env: { grip: 0.55 } }, (t, tr) => { if (t60 === null && tr.forwardSpeed >= 16.67) t60 = t; return ${GAS}; }, 40); return { t60, top: r.top };`);
check(accel.t60 > 5 && accel.t60 < 11, "heavy: 0 to 60 km/h takes 5-11 s", `${accel.t60?.toFixed(1)} s`);
check(accel.top > 18 && accel.top < 21.6, "top speed 65-76 km/h", `${(accel.top * 3.6).toFixed(0)} km/h`);
const brake = (grip) => sim(`let stop = null, dist = null; map.simulate({ speed: 16.67, env: { grip: ${grip} } }, (t, tr) => { if (stop === null && t > 0.3 && tr.forwardSpeed < 0.2) { stop = t; dist = -tr.s.z; } return { throttle: -1, steer: 0, handbrake: false }; }, 25); return { stop, dist };`);
const snowStop = await brake(0.55);
const iceStop = await brake(0.25);
check(snowStop.dist > 20 && snowStop.dist < 42, "braking from 60 km/h on snow takes 20-42 m", `${snowStop.dist.toFixed(0)} m, ${snowStop.stop?.toFixed(1)} s`);
check(iceStop.dist > snowStop.dist * 1.8, "ice: much longer to stop", `${iceStop.dist.toFixed(0)} m versus ${snowStop.dist.toFixed(0)} m`);
const turn = (speed, extra = "") => sim(`let rad = null, slide = 0; const r = map.simulate({ speed: ${speed}, env: { grip: 0.55 } }, (t, tr) => { if (t >= 2.5 && rad === null) { rad = Math.hypot(tr.forwardSpeed, tr.slideSpeed) / Math.max(1e-3, Math.abs(tr.s.yawRate)); slide = Math.abs(tr.slideSpeed); } return { throttle: 0.5, steer: 1, handbrake: ${extra || "false"} }; }, 3); return { rad, yaw: r.yaw, slide };`);
const slow = await turn(8);
const fast = await turn(20);
const brakeTurn = await turn(15, "true");
const steady = await turn(15);
check(slow.yaw < -1, "steering right turns the truck right (heading falls)", `${slow.yaw.toFixed(2)} rad`);
check(slow.rad > 8 && slow.rad < 30, "slow turn radius 8-30 m", `${slow.rad.toFixed(0)} m`);
check(fast.rad > 40, "understeers at speed: radius over 40 m at 72 km/h", `${fast.rad.toFixed(0)} m`);
check(brakeTurn.slide > steady.slide + 1, "handbrake turn slides sideways", `${brakeTurn.slide.toFixed(1)} versus ${steady.slide.toFixed(1)} m/s`);
const climb = (slope) => sim(`const r = map.simulate({ yawDeg: -90, env: { grip: 0.55, slope: ${slope} } }, ${GAS}, 10); return { dx: r.dx, speed: r.speed };`);
const gentle = await climb(0.2);
const steep = await climb(0.5);
check(gentle.dx > 30 && steep.dx < 15, "hills pull on it: climbs a 20% slope, stalls on a 50% one", `${gentle.dx.toFixed(0)} m versus ${steep.dx.toFixed(0)} m in 10 s`);
const park = (slope) => sim(`const r = map.simulate({ yawDeg: -90, env: { grip: 0.55, slope: ${slope} } }, { throttle: 0, steer: 0, handbrake: false }, 6); return { dx: r.dx };`);
const flatPark = await park(0.1);
const steepPark = await park(0.6);
check(Math.abs(flatPark.dx) < 0.5 && steepPark.dx < -5, "parks on a gentle slope, rolls back on a steep one", `${flatPark.dx.toFixed(1)} m versus ${steepPark.dx.toFixed(1)} m`);
const crash = await sim(`return map.simulate({ z: 0, speed: 15, env: { grip: 0.55, solids: [0, -30, 0.7] } }, ${GAS}, 6);`);
check(crash.z > -26.4 && crash.hit > 5 && Math.abs(crash.speed) < 2, "a tree stops the truck and does not let it through", `nose circle ends ${(crash.z - 1.7 + 30).toFixed(1)} m past the trunk centre, hit ${crash.hit.toFixed(1)} m/s`);
const runA = await sim(`return JSON.stringify(map.simulate({ x: 10, z: 10, speed: 5 }, (t) => ({ throttle: Math.sin(t), steer: Math.cos(t * 0.7), handbrake: t > 4 }), 12));`);
const runB = await sim(`return JSON.stringify(map.simulate({ x: 10, z: 10, speed: 5 }, (t) => ({ throttle: Math.sin(t), steer: Math.cos(t * 0.7), handbrake: t > 4 }), 12));`);
check(runA === runB, "the same inputs drive the same route, twice");
const onMap = await sim(`const r = map.simulate({ x: 0, z: 24 }, (t) => ({ throttle: 1, steer: Math.sin(t * 0.5), handbrake: false }), 40); return { ok: Number.isFinite(r.x) && Number.isFinite(r.z) && Math.abs(r.x) <= 800 && Math.abs(r.z) <= 800, x: r.x, z: r.z };`);
check(onMap.ok, "40 s on the real map stays finite and inside it", `ends at ${onMap.x.toFixed(0)}, ${onMap.z.toFixed(0)}`);

// 4b. The convoy: one truck per ten soldiers, and the followers keep their places behind the leader.
const counts = [];
for (const n of [0, 1, 10, 11, 25, 30, 31, 400]) counts.push([n, await b.evalJs(`(map.setSoldiers(${n}), map.info().trucks)`)]);
const want = [1, 1, 1, 2, 3, 3, 4, 30];
check(counts.every(([, got], i) => got === want[i]), "one truck per ten soldiers (at least one, at most 30)", counts.map(([n, g]) => `${n}→${g}`).join(" "));
await b.evalJs("map.setSoldiers(30)");
const slalom = (steer, speed) => `(t, tr) => ({ throttle: tr.forwardSpeed < ${speed} ? 0.8 : 0.05, steer: ${steer} * Math.sin(t * 0.4), handbrake: false })`;
const SLALOM = slalom(0.4, 11);
const HARD = slalom(0.8, 12);
const line = await sim(`return map.simulateConvoy({ soldiers: 40, warmup: 8, env: { grip: 0.55 } }, ${SLALOM}, 45);`);
check(line.trucks === 4 && line.finite, "convoy of 40 soldiers is 4 trucks", `${line.trucks} trucks`);
check(line.gap < 22, "followers stay within 22 m of their slot through S-curves (they brake for bends rather than clip trees)", `worst ${line.gap.toFixed(1)} m`);
check(line.off < 2.5, "followers follow the leader's path (within 2.5 m)", `worst ${line.off.toFixed(1)} m off`);
check(line.minSep > 6.5, "trucks never run into each other", `closest ${line.minSep.toFixed(1)} m centre to centre`);
const hard = await sim(`return map.simulateConvoy({ soldiers: 40, warmup: 8, env: { grip: 0.55 } }, ${HARD}, 50);`);
check(hard.off < 4 && hard.minSep > 5.5, "a hard-driven leader stretches the convoy but nobody cuts corners or collides", `${hard.off.toFixed(1)} m off the path, gap up to ${hard.gap.toFixed(0)} m, closest ${hard.minSep.toFixed(1)} m`);
const stopGo = await sim(`return map.simulateConvoy({ soldiers: 60, warmup: 99, env: { grip: 0.55 } }, (t) => ({ throttle: t < 14 ? 1 : -1, steer: 0, handbrake: false }), 30);`);
check(stopGo.minSep > 5.5 && stopGo.finite, "a hard stop does not pile the convoy up", `closest ${stopGo.minSep.toFixed(1)} m`);
const onTheMap = await sim(`return map.simulateConvoy({ soldiers: 40, z: 0, warmup: 99, settle: 6 }, (t, tr) => ({ throttle: tr.forwardSpeed < 10 ? 0.8 : 0.2, steer: 0.5 * Math.sin(t * 0.35), handbrake: false }), 60);`);
check(onTheMap.finite && onTheMap.minCircle > 2.4, "4 trucks drive 60 s through the real map's trees; their bodies never sink into each other", `closest bodies ${onTheMap.minCircle.toFixed(2)} m apart (solid at 2.76)`);
const c1 = await sim(`return map.simulateConvoy({ soldiers: 50, env: { grip: 0.55 } }, ${SLALOM}, 20).state;`);
const c2 = await sim(`return map.simulateConvoy({ soldiers: 50, env: { grip: 0.55 } }, ${SLALOM}, 20).state;`);
check(c1 === c2, "the same drive gives the same convoy, twice");

// 4c. Outposts: caves that rise at random with a tier, taken by one patrol at a time, and sink when cleared.
const ops = await sim(`return map.outpostsRun(7, 14);`);
check(ops.first.length === 14 && ops.first.every((o) => o.state === "open"), "14 caves stand on the map at the start, all open", `${ops.first.length}`);
check(ops.bad.length === 0, "every cave is on dry, level, open ground away from the base, road and rim", ops.bad.slice(0, 3).join("; "));
check(ops.closest >= 130, "caves keep their distance from each other", `closest ${ops.closest.toFixed(0)} m`);
const tiers = new Set(ops.first.map((o) => o.tier));
check([...tiers].every((t) => t >= 1 && t <= 5) && tiers.size >= 3, "caves come in several tiers (1-5)", [...tiers].sort().join(","));
const stats = await sim(`const r = map.outpostsRun(3, 40); return { n: r.last.length, near: r.last.filter((o) => Math.hypot(o.x, o.z) < 330).map((o) => o.tier), far: r.last.filter((o) => Math.hypot(o.x, o.z) > 450).map((o) => o.tier), bad: r.bad };`);
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
check(stats.n >= 25 && stats.bad.length === 0, "a crowded map still fits 25+ valid caves", `${stats.n} placed`);
check(stats.near.length >= 3 && stats.far.length >= 3 && mean(stats.far) > mean(stats.near) + 0.8, "harder caves sit farther from home", `mean tier ${mean(stats.near).toFixed(1)} near (${stats.near.length}), ${mean(stats.far).toFixed(1)} far (${stats.far.length})`);
const SCRIPT = "[[0, 2], [5, 0], [3, 0], [4, 0], [6, 0]]";
const life = await sim(`return map.outpostsRun(7, 14, ${SCRIPT});`);
const [l0, l1, l2, l3, l4] = life.log;
check(l0.states.split("s").length - 1 === 2, "a cleared cave starts to sink", l0.states);
check(l1.n === 12 && l2.n === 12, "it is gone once sunk, and its replacement waits a few seconds", `${l1.n}, then ${l2.n} caves`);
check(l3.n === 14 && l3.states.includes("r"), "a new cave rises to take its place", l3.states);
check(l4.n === 14 && l4.states === "o".repeat(14), "and then it stands open like the rest", l4.states);
check(life.bad.length === 0 && life.closest >= 130, "the replacements are valid too", life.bad[0] ?? `closest ${life.closest.toFixed(0)} m`);
const newOnes = life.last.filter((o) => o.id > 14);
check(newOnes.length === 2 && newOnes.every((n) => !life.first.some((f) => Math.hypot(f.x - n.x, f.z - n.z) < 1)), "new caves appear somewhere else", newOnes.map((o) => `#${o.id} tier ${o.tier}`).join(", "));
const o1 = await sim(`return JSON.stringify(map.outpostsRun(7, 14, ${SCRIPT}));`);
const o2 = await sim(`return JSON.stringify(map.outpostsRun(7, 14, ${SCRIPT}));`);
const o3 = await sim(`return JSON.stringify(map.outpostsRun(8, 14, ${SCRIPT}));`);
check(o1 === o2 && o1 !== o3, "same seed gives the same caves and replacements; another seed gives others");
const claim = await sim(`const op = map.outposts; const id = op.list[0].id; const r = []; r.push(op.claim(id, 1)); r.push(op.claim(id, 2)); op.release(id); r.push(op.claim(id, 2)); r.push(op.get(id).by); op.clear(id); r.push(op.claim(id, 3)); r.push(op.get(id).state); return r;`);
check(claim[0] === true && claim[1] === false, "one patrol at a time: a second patrol cannot take a claimed cave");
check(claim[2] === true && claim[3] === 2, "a cave handed back can be taken by another patrol");
check(claim[4] === false && claim[5] === "sinking", "a cleared (sinking) cave cannot be taken");
const rockHit = await sim(`const o = map.outposts.list[1]; const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw); const r = map.simulate({ x: o.x + fx * 38, z: o.z + fz * 38, yawDeg: (o.yaw + Math.PI) * 180 / Math.PI, speed: 8 }, ${GAS}, 12); return { d: Math.hypot(r.x - o.x, r.z - o.z), speed: r.speed, hit: r.hit };`);
check(rockHit.d > 7.5 && rockHit.d < 20 && Math.abs(rockHit.speed) < 2, "the truck cannot drive into the cave rock", `stopped ${rockHit.d.toFixed(1)} m from its centre, hit ${rockHit.hit.toFixed(1)} m/s`);

// 4d. Tap a cave and the convoy drives there by itself: a route around trees, rocks and steep ground, then the autopilot.
const caveIds = await b.evalJs("map.outposts.list.map((o) => o.id)");
const routes = [];
for (const id of caveIds) routes.push([id, await b.evalJs(`map.routeCheck(${id})`)]);
check(routes.every(([, r]) => r.ok), "a route exists to every cave", `${routes.filter(([, r]) => r.ok).length}/${routes.length}`);
check(routes.every(([, r]) => r.length < r.straight * 1.4 + 20), "routes are not much longer than the straight line", `worst ${Math.max(...routes.map(([, r]) => r.length / r.straight)).toFixed(2)}x`);
check(routes.every(([, r]) => r.blocked === 0), "no route goes through a tree, a rock or a cave", `${routes.reduce((a, [, r]) => a + r.blocked, 0)} bad spots`);
check(routes.every(([, r]) => r.steepest < 0.36), "no route uses ground steeper than the truck can climb", `steepest ${(Math.max(...routes.map(([, r]) => r.steepest)) * 100).toFixed(0)}%`);
check(routes.every(([, r]) => r.ms < 700), "a route is found fast", `slowest ${Math.max(...routes.map(([, r]) => r.ms)).toFixed(0)} ms`);
const drives = [];
for (const id of caveIds) drives.push([id, await b.evalJs(`map.simulateAutopilot({ soldiers: 30, caveId: ${id} })`)]);
check(drives.every(([, d]) => d.state === "arrived" && d.toEnd < 5), "the autopilot gets the 3-truck convoy to every cave", `${drives.filter(([, d]) => d.state === "arrived").length}/${drives.length} arrived, slowest ${Math.max(...drives.map(([, d]) => d.t)).toFixed(0)} s`);
check(drives.every(([, d]) => d.t < (d.length / 8) + 30), "and at a sensible speed (about 30 km/h or better over the whole way)", `worst ${Math.max(...drives.map(([, d]) => d.length / d.t)).toFixed(1)}..${Math.min(...drives.map(([, d]) => d.length / d.t)).toFixed(1)} m/s average`);
check(drives.every(([, d]) => d.hit < 4), "without hitting anything hard", `hardest hit ${Math.max(...drives.map(([, d]) => d.hit)).toFixed(1)} m/s`);
check(drives.every(([, d]) => d.maxOff < 5), "it holds its route (within 5 m after the first turn)", `worst ${Math.max(...drives.map(([, d]) => d.maxOff)).toFixed(1)} m off`);
check(drives.every(([, d]) => d.minCircle > 2.4 && d.finite), "the trucks never overlap on the way", `closest bodies ${Math.min(...drives.map(([, d]) => d.minCircle)).toFixed(1)} m apart`);
check(drives.every(([, d]) => d.maxStretch < 35), "the convoy stays together (the lead waits for the line)", `worst stretch ${Math.max(...drives.map(([, d]) => d.maxStretch)).toFixed(0)} m`);
check(drives.every(([, d]) => d.closestToCave > 14), "and it stops in front of the cave, not in it", `closest approach ${Math.min(...drives.map(([, d]) => d.closestToCave)).toFixed(0)} m`);
const near = (await b.evalJs("map.outposts.list.slice().sort((a, b) => Math.hypot(a.x, a.z - 24) - Math.hypot(b.x, b.z - 24))[0].id"));
for (const n of [1, 100]) {
  const d = await b.evalJs(`map.simulateAutopilot({ soldiers: ${n}, caveId: ${near} })`);
  check(d.state === "arrived" && d.hit < 4 && (d.minCircle ?? 99) > 2.4 && d.finite, `${d.trucks} truck${d.trucks === 1 ? "" : "s"} (${n} soldiers) drive there too`, `${d.t.toFixed(0)} s, hit ${d.hit.toFixed(1)} m/s, stretch ${d.maxStretch.toFixed(0)} m`);
}
for (const yaw of [90, 180]) {
  const d = await b.evalJs(`map.simulateAutopilot({ soldiers: 30, caveId: ${near}, yawDeg: ${yaw} })`);
  check(d.state === "arrived" && d.hit < 4, `it also starts from a truck facing the other way (${yaw}°)`, `${d.t.toFixed(0)} s`);
}
const dA = await b.evalJs(`map.simulateAutopilot({ soldiers: 30, caveId: ${near} }).end`);
const dB = await b.evalJs(`map.simulateAutopilot({ soldiers: 30, caveId: ${near} }).end`);
check(dA === dB, "the same trip ends in the same place, twice");

// 5. The truck on the real map in the page: drive it with the keys and see it move.
await b.goto(`${URL}/?map&noprofile&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
const press = (type, code) => b.evalJs(`window.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}' }))`);
const drive = (sec) => b.evalJs(`new Promise((r) => { const t0 = map.truck.s.t; const f = () => map.truck.s.t > t0 + ${sec} ? r(map.info()) : requestAnimationFrame(f); f(); })`);
const before = (await b.evalJs("map.info()")).pos;
await press("keydown", "KeyW");
const mid = await drive(3);
await press("keydown", "KeyD");
const after = await drive(2);
await press("keyup", "KeyD");
await press("keyup", "KeyW");
check(mid.control === "drive" && mid.truck.speed > 5, "W drives the truck in the page", `${(mid.truck.speed * 3.6).toFixed(0)} km/h after 3 s`);
check(Math.hypot(after.pos.x - before.x, after.pos.z - before.z) > 15 && after.truck.yaw < mid.truck.yaw - 0.2, "D steers it right", `moved ${Math.hypot(after.pos.x - before.x, after.pos.z - before.z).toFixed(0)} m`);
for (let cam = 1; cam <= 3; cam++) {
  await press("keydown", "KeyC");
  await press("keyup", "KeyC");
  await drive(0.2);
  const i = await b.evalJs("map.info()");
  check(i.cam === cam % 3, `C cycles the camera (${["chase", "cab", "overview"][i.cam]})`);
}
await press("keydown", "KeyR");
await press("keyup", "KeyR");
const reset = await drive(0.2);
check(Math.hypot(reset.pos.x, reset.pos.z - 24) < 3, "R puts the truck back on the plateau");
await b.evalJs("map.goToOutpost()");
await drive(0.2);
const nearCave = await b.evalJs(`(() => { const n = map.outposts.nearest(map.truck.s.x, map.truck.s.z); return { d: n.dist, tier: n.outpost.tier }; })()`);
check(nearCave.d > 30 && nearCave.d < 45, "the debug jump puts the truck in front of a cave", `${nearCave.d.toFixed(0)} m from tier ${nearCave.tier}`);
const openBefore = await b.evalJs("map.outposts.list.filter((o) => o.state === 'open').length");
await press("keydown", "KeyK");
await press("keyup", "KeyK");
const openAfter = await b.evalJs("map.outposts.list.filter((o) => o.state === 'open').length");
check(openAfter === openBefore - 1, "K clears the nearest cave (it starts to sink)", `${openBefore} open, then ${openAfter}`);
await b.evalJs("new Promise((r) => setTimeout(r, 1500))");
const drawn = await b.evalJs("map.info()");
check(drawn.cavesDrawn === drawn.caves && drawn.caves >= 13, "every cave standing is drawn (the sunk one is taken away)", `${drawn.cavesDrawn} drawn, ${drawn.caves} standing`);
// Autopilot in the page: O locks the nearest cave and the convoy drives itself; the player can take over; a tap picks a cave.
await b.goto(`${URL}/?map&noprofile&noauto`);
await b.waitFor("window.map?.ready", 120000);
const lock = async () => { await press("keydown", "KeyO"); await press("keyup", "KeyO"); };
await lock();
const lk = await b.evalJs("map.info()");
check(lk.pilot === "driving" && lk.locked !== null && lk.toGo > 50, "O locks the nearest cave and the autopilot starts", `${lk.pilot}, ${lk.toGo.toFixed(0)} m to go`);
check(await b.evalJs(`map.outposts.get(${lk.locked}).state === "claimed"`), "the locked cave is claimed for this patrol");
const d0 = await drive(6);
check(d0.pilot === "driving" && d0.toGo < lk.toGo - 40, "the convoy drives itself toward it with no keys held", `${(lk.toGo - d0.toGo).toFixed(0)} m covered in 6 s`);
await press("keydown", "KeyD");
await press("keyup", "KeyD");
const d1 = await drive(0.3);
check(d1.pilot === "idle" && d1.locked === null && (await b.evalJs(`map.outposts.get(${lk.locked}).state`)) === "open", "touching the wheel takes over, and the cave is free again", `${d1.pilot}`);
await lock();
await press("keydown", "KeyK");
await press("keyup", "KeyK");
const d2 = await drive(0.3);
check(d2.pilot === "idle" && d2.locked === null, "if the cave is cleared on the way, the autopilot stops");
// Close to a cave, it arrives and holds.
await b.evalJs(`(() => { const o = map.outposts.list.find((c) => c.state === "open"); map.goToOutpost(o.id); })()`);
await drive(0.3);
await lock();
let arrived = null;
for (let i = 0; i < 12 && !arrived; i++) { const s = await drive(2); if (s.pilot === "arrived") arrived = s; }
check(!!arrived, "it arrives in front of the cave and stops", arrived ? `${Math.abs(arrived.toGo).toFixed(1)} m left` : "never arrived");
const held = await drive(2);
check(held.pilot === "arrived" && held.locked !== null && Math.abs(await b.evalJs("map.truck.forwardSpeed")) < 0.6, "and it stays there (still claimed)");
await press("keydown", "KeyX");
await press("keyup", "KeyX");
const left = await drive(0.2);
check(left.pilot === "idle" && left.locked === null, "X leaves and frees the cave");
// A tap on the minimap picks a cave.
const mini = await b.evalJs(`(() => { const o = map.outposts.list.filter((c) => c.state === "open")[3]; const r = document.querySelector(".mini").getBoundingClientRect(); return { id: o.id, x: r.left + (o.x / 1600 + 0.5) * r.width, y: r.top + (o.z / 1600 + 0.5) * r.height }; })()`);
await b.evalJs(`document.querySelector(".mini").dispatchEvent(new MouseEvent("click", { clientX: ${mini.x}, clientY: ${mini.y}, bubbles: true }))`);
const m1 = await drive(0.2);
check(m1.locked === mini.id && m1.pilot === "driving", "tapping a cave on the minimap sends the convoy there", `cave ${mini.id}`);
await press("keydown", "KeyX");
await press("keyup", "KeyX");
// A tap on the map from the overview camera.
await press("keydown", "KeyC");
await press("keyup", "KeyC");
await press("keydown", "KeyC");
await press("keyup", "KeyC");
await b.evalJs(`map.goToOutpost(map.outposts.list.find((c) => c.state === "open").id)`);
await drive(1.5);
const tap = await b.evalJs(`(() => { const o = map.outposts.list.filter((c) => c.state === "open").map((c) => ({ id: c.id, p: map.screenOf(c.id) })).find((c) => c.p && c.p.x > 60 && c.p.x < innerWidth - 60 && c.p.y > 60 && c.p.y < innerHeight - 60); return o ? { id: o.id, ...o.p } : null; })()`);
if (tap) {
  await b.evalJs(`document.querySelector("canvas").dispatchEvent(new MouseEvent("click", { clientX: ${tap.x}, clientY: ${tap.y}, bubbles: true }))`);
  const t1 = await drive(0.2);
  check(t1.locked === tap.id, "tapping a cave on the zoomed-out map sends the convoy there", `cave ${tap.id}`);
} else check(false, "tapping a cave on the zoomed-out map sends the convoy there", "no cave in view");
await b.goto(`${URL}/?map&noprofile&fly&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);

// 6. Frame cost at several places.
const spots = [
  ["plateau", "map.tp(0, 70, 26, 0, -17)"],
  ["frozen lake", "map.tp(...map.places[1] ? [map.places[1].x, map.places[1].z, 18, map.places[1].yaw, -11] : [0,0,10,0,0])"],
  ["highest peak", "map.tp(map.places[2].x, map.places[2].z, 40, map.places[2].yaw, -6)"],
  ["pine forest", "map.tp(map.places[3].x, map.places[3].z, 6, 30, -3)"],
  ["high above", "map.tp(0, 0, 200, 0, -45)"],
];
for (const [name, js] of FRAMES_TOO ? spots : []) {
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

// The biggest convoy, driving: the chase camera sees the leader and a few near trucks, the rest are cheap models.
if (FRAMES_TOO) {
  await b.goto(`${URL}/?map&noprofile&noauto&clean&soldiers=300`);
  await b.waitFor("window.map?.ready", 120000);
  await press("keydown", "KeyW");
  await drive(8);
  const r = await b.evalJs(`new Promise((resolve) => {
    const times = []; let last = performance.now(), calls = 0, tris = 0;
    const f = (now) => { times.push(now - last); last = now; const i = map.stage.renderer.info.render; calls = Math.max(calls, i.calls); tris = Math.max(tris, i.triangles);
      if (times.length < ${FRAMES}) return requestAnimationFrame(f);
      times.shift(); const s = [...times].sort((a, b) => a - b); const avg = times.reduce((a, b) => a + b, 0) / times.length;
      resolve({ avg: +avg.toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), calls, tris }); };
    requestAnimationFrame(f); })`);
  await press("keyup", "KeyW");
  check(1000 / r.avg >= MIN_FPS, "driving a 30-truck convoy: frame cost", `${r.avg} ms avg (${(1000 / r.avg).toFixed(0)} fps), p95 ${r.p95} ms, ${r.calls} calls, ${(r.tris / 1000).toFixed(0)}k tris`);
}

const errs = b.errors;
check(errs.length === 0, "no console errors", errs.length ? errs.slice(0, 3).join(" | ") : "");
await b.close();
process.exit(failed ? 1 : 0);

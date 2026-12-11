// Archer checks (M7): the convoy's soldiers shoot from the ledges of a cave fight. The pure simulation (sim/Bowmen) is
// exercised on a fake world, so the numbers are exact; then the real game is checked: the arrows come at the cooldown,
// they land on enemies, they are drawn, and soldiers carried over from the map become archers.
// Needs the dev server (npm run dev) on :5200.
//
//   node tools/archercheck.mjs [--port 9391] [--url http://localhost:5200]

import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9391));
const URL = arg("url", "http://localhost:5200");
const b = await launch({ port: PORT });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await b.goto(`${URL}/?cave=1&noauto&archers=10`);
await b.waitFor("window.game?.ready", 120000);

// ---------------------------------------------------------------- 1. the pure simulation on a fake world
const pure = await b.evalJs(`(() => {
  const B = game.arena.bowmen.constructor;
  const target = (x, z, vx = 0, vz = 0) => ({ x, z, vx, vz, r: 0.35, hp: 1e9, targetable: true });
  const run = (soldiers, cooldown, seconds, targets, move) => {
    const hits = [];
    const world = { targets: () => targets, focus: () => ({ x: 22.5, z: 14 }), hit: (t, dmg, dir, kb) => { t.hp -= dmg; hits.push({ dmg, kb }); } };
    const bm = new B(world);
    bm.set(soldiers, cooldown);
    const dt = 1 / 60;
    const log = [];
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (move) move(targets, dt);
      bm.step(dt);
      for (const a of bm.arrows) if (a.t < dt * 1.5 && a.state === "fly") log.push([i, +a.x.toFixed(4), +a.y.toFixed(4), +a.z.toFixed(4)]);
    }
    return { bm, hits, log, targets };
  };
  // Cooldown: 10 archers, 10 s, 60 s, a target that never dies and never moves.
  const a = run(10, 10, 60, [target(22, 14)]);
  const per = a.bm.men.map((m) => m.shots);
  // Tunable: the same with 4 s.
  const c = run(10, 4, 40, [target(22, 14)]);
  // Aiming ahead: a target walking at 2.3 m/s back and forth across the floor.
  const walker = target(8, 10, 2.3, 0.6);
  const w = run(10, 3, 60, [walker], (ts, dt) => { const t = ts[0]; t.x += t.vx * dt; t.z += t.vz * dt; if (t.x > 37 || t.x < 8) t.vx = -t.vx; if (t.z > 24 || t.z < 4) t.vz = -t.vz; });
  // Same input twice gives the same arrows.
  const d1 = run(14, 5, 30, [target(30, 9, -1.1, 0.5)], (ts, dt) => { ts[0].x += ts[0].vx * dt; ts[0].z += ts[0].vz * dt; });
  const d2 = run(14, 5, 30, [target(30, 9, -1.1, 0.5)], (ts, dt) => { ts[0].x += ts[0].vx * dt; ts[0].z += ts[0].vz * dt; });
  // More soldiers than places: squads.
  const big = run(100, 10, 1, [target(22, 14)]);
  const small = run(5, 10, 1, [target(22, 14)]);
  const none = run(0, 10, 5, [target(22, 14)]);
  // Pluggable targeter: everyone shoots the farthest target.
  const near = target(20, 14), far = target(35, 20);
  const p = run(6, 4, 12, [near, far]);
  const q = (() => {
    const hits = [];
    const world = { targets: () => [near, far], focus: () => ({ x: 22.5, z: 14 }), hit: (t) => hits.push(t === far ? "far" : "near") };
    const bm = new B(world);
    bm.choose = (m, ts) => ts[1];
    bm.set(6, 4);
    for (let i = 0; i < 12 * 60; i++) bm.step(1 / 60);
    return hits;
  })();
  return {
    shots: a.bm.shots, per, hits: a.bm.hits, dmgHit: a.hits[0]?.dmg, hpLost: 1e9 - a.targets[0].hp, kb: a.hits[0]?.kb,
    shots4: c.bm.shots,
    walker: { shots: w.bm.shots, hits: w.bm.hits },
    deterministic: JSON.stringify(d1.log) === JSON.stringify(d2.log) && d1.log.length > 20,
    bigN: big.bm.count, bigDmg: big.bm.damage, smallN: small.bm.count, smallDmg: small.bm.damage, noneN: none.bm.count, noneShots: none.bm.shots,
    ledges: new Set(a.bm.men.map((m) => m.slot.ledge)).size,
    firstEleven: new Set(big.bm.men.slice(0, 11).map((m) => m.slot.ledge)).size,
    places: B.places,
    farHits: q.filter((x) => x === "far").length, nearHits: q.filter((x) => x === "near").length,
    noMiss: p.bm.hits,
  };
})()`);
// Expected shots: archer i releases at i*cd/n + draw (0.65), then every cd after that.
const expected = (n, cd, T) => {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const r = (i / n) * cd + 0.65;
    if (T >= r) s += Math.floor((T - r) / cd) + 1;
  }
  return s;
};
check(Math.abs(pure.shots - expected(10, 10, 60)) <= 1, "10 archers at a 10 s cooldown loose the arrows the cooldown says over 60 s", `${pure.shots} vs ${expected(10, 10, 60)}`);
check(pure.per.every((n) => n === 6 || n === 7), "each archer shoots once per cooldown", pure.per.join(","));
check(Math.abs(pure.shots4 - expected(10, 4, 40)) <= 1, "the cooldown is tunable: 4 s gives the 4 s count", `${pure.shots4} vs ${expected(10, 4, 40)}`);
check(pure.hits > 0 && pure.hits <= pure.shots, "arrows land on the target", `${pure.hits}/${pure.shots}`);
check(pure.dmgHit === 14 && pure.hpLost === pure.hits * 14, "each arrow that lands does 14 damage", `${pure.hpLost} = ${pure.hits} x 14`);
check(pure.kb > 0, "and pushes it back a little", String(pure.kb));
check(pure.walker.hits >= pure.walker.shots * 0.85, "arrows are aimed ahead: a target walking across the floor is hit nearly every time", `${pure.walker.hits}/${pure.walker.shots}`);
check(pure.deterministic, "the same fight gives the same arrows every time");
check(pure.places >= 30 && pure.bigN === pure.places && pure.smallN === 5 && pure.noneN === 0 && pure.noneShots === 0, "up to as many archers as there are places; none with no soldiers", `places ${pure.places}, 100 -> ${pure.bigN}, 5 -> ${pure.smallN}, 0 -> ${pure.noneN}`);
check(Math.abs(pure.bigDmg - 14 * (100 / pure.places)) < 1e-9 && pure.smallDmg === 14, "extra soldiers make each archer stand for a squad: arrows hit harder", `100 soldiers: ${pure.bigDmg.toFixed(1)} per arrow`);
check(pure.firstEleven === 11 && pure.ledges >= 3, "the first archers spread over different ledges", `${pure.firstEleven} ledges for 11 archers`);
check(pure.farHits > 0 && pure.nearHits === 0, "the targeter is a plug: a different chooser changes who is shot", `far ${pure.farHits}, near ${pure.nearHits}`);

// ---------------------------------------------------------------- 2. in the real game
// A target that cannot die, so the count is not cut short; Lofi cannot be hurt.
await b.evalJs(`(() => { game.debug.god = true; game.debug.fakeLock = true; return true; })()`);
await b.waitFor("game.arena.ticks > 200", 30000);
await b.evalJs(`(() => { const e = game.arena.spawnNow("brute", 14, 12); e.hp = e.maxHp = 1e9; window.__dummy = e; return true; })()`);
await b.waitFor("window.__dummy.targetable", 30000);
const t0 = await b.evalJs(`({ clock: game.arena.bowmen.clock, per: game.arena.bowmen.men.map((m) => m.shots), shots: game.arena.bowmen.shots })`);
// Record every release (archer, time on the sim's own clock) so the gaps between one archer's shots can be read.
await b.evalJs(`(() => { const bm = game.arena.bowmen; window.__rel = []; const orig = bm.loose.bind(bm); bm.loose = (m, t) => { window.__rel.push([m.id, bm.clock]); orig(m, t); }; game.debug.speed = 10; return true; })()`);
await b.waitFor(`game.arena.bowmen.clock >= ${t0.clock + 60}`, 150000);
await b.evalJs(`game.debug.freeze = true`);
const t1 = await b.evalJs(`({ clock: game.arena.bowmen.clock, per: game.arena.bowmen.men.map((m) => m.shots), shots: game.arena.bowmen.shots, hits: game.arena.bowmen.hits, n: game.arena.bowmen.count })`);
const win = t1.clock - t0.clock;
const fired = t1.shots - t0.shots;
check(t1.n === 10, "?archers=10 puts ten archers in the fight");
const rel = await b.evalJs(`window.__rel`);
const gaps = [];
for (let id = 0; id < 10; id++) {
  const ts = rel.filter((r) => r[0] === id).map((r) => r[1]);
  for (let i = 1; i < ts.length; i++) gaps.push(ts[i] - ts[i - 1]);
}
check(fired >= 10 * Math.floor(win / 10) && fired <= 10 * Math.ceil(win / 10), "in the real game, the arrows over a minute match the cooldown", `${fired} arrows in ${win.toFixed(1)} s, 10 archers, 10 s`);
check(gaps.length >= 40 && gaps.every((g) => Math.abs(g - 10) < 0.05), "and an archer's shots are 10 s apart, to within a frame", `${gaps.length} gaps, ${Math.min(...gaps).toFixed(3)} to ${Math.max(...gaps).toFixed(3)} s`);
check(t1.per.map((n, i) => n - t0.per[i]).every((n) => n >= 5 && n <= 7), "every archer shot about once per cooldown", t1.per.map((n, i) => n - t0.per[i]).join(","));
check(t1.hits > 0, "and arrows landed on enemies", `${t1.hits} hits`);
await b.evalJs(`game.debug.freeze = false; game.debug.speed = 1`);

// Drawn: the ledges, the soldiers and the arrows are in the scene and in the frame.
await b.goto(`${URL}/?cave=1&noauto&archers=33&cooldown=3`);
await b.waitFor("window.game?.ready && game.arena.ticks > 200", 120000);
await b.evalJs(`(() => { game.debug.god = true; game.debug.fakeLock = true; const e = game.arena.spawnNow("brute", 14, 12); e.hp = e.maxHp = 1e9; return true; })()`);
await b.waitFor("game.arena.bowmen.arrows.length > 3", 60000);
await wait(300);
const drawn = await b.evalJs(`(() => { const r = game.bowRender; return { visible: r.group.visible, ledges: r.ledges.count, men: r.men.count, bows: r.bows.count, arrows: r.arrows.count, flying: game.arena.bowmen.arrows.length, calls: game.info().calls }; })()`);
check(drawn.visible && drawn.men === 33 && drawn.bows === 33 && drawn.ledges === 11, "33 archers are drawn on 11 ledges, each with a bow", `${drawn.men} archers, ${drawn.ledges} ledges`);
check(drawn.arrows >= drawn.flying && drawn.arrows > 0, "and every arrow in the air or stuck in the snow is drawn", `${drawn.arrows} drawn, ${drawn.flying} live`);

// Frame cost: the squad adds a handful of draw calls, not one per soldier.
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready && game.arena.ticks > 200", 120000);
await wait(500);
const base = await b.evalJs(`game.info().calls`);
check(drawn.calls - base <= 10, "the whole squad costs at most 10 more draw calls", `${base} -> ${drawn.calls}`);
const hidden = await b.evalJs(`game.bowRender.group.visible`);
check(hidden === false && (await b.evalJs(`game.arena.bowmen.count`)) === 0, "with no soldiers there are no ledges and no archers");

// Soldiers carried over from the map become the archers of the cave fight.
await b.evalJs(`sessionStorage.setItem("whiteout.campaign", JSON.stringify({ seed: 1, soldiers: 30, truck: { x: 0, z: 0, yaw: 0 }, outposts: null, caveId: null, loot: 0, cleared: 0 }))`);
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready", 120000);
const carried = await b.evalJs(`({ n: game.arena.bowmen.count, soldiers: game.arena.bowmen.soldiers })`);
check(carried.n === 30 && carried.soldiers === 30, "soldiers the convoy brought are the archers", `${carried.n} of ${carried.soldiers}`);
await b.evalJs(`sessionStorage.clear()`);

// ---------------------------------------------------------------- 3. the archers win a fight on their own
await b.goto(`${URL}/?cave=1&noauto&archers=20&cooldown=3`);
await b.waitFor("window.game?.ready && game.arena.ticks > 100", 120000);
await b.evalJs(`(() => { game.debug.god = true; game.debug.fakeLock = true; game.debug.speed = 6; const c = game.cub; c.x = c.px = 40; c.z = c.pz = 26; game.cub.down = true; return true; })()`);
await b.waitFor(`game.arena.state === "won" || game.arena.elapsed > 150`, 150000);
const alone = await b.evalJs(`({ state: game.arena.state, kills: game.arena.kills, hits: game.arena.bowmen.hits, seconds: Math.round(game.arena.elapsed), combo: game.arena.bestCombo })`);
check(alone.state === "won" && alone.kills === 4 && alone.hits >= 4, "Lofi standing still, the archers alone clear a tier 1 cave", `won in ${alone.seconds} s, ${alone.hits} hits, ${alone.kills} kills`);
check(alone.combo === 0, "arrows do not build Lofi's combo", `best combo ${alone.combo}`);

const errs = [...new Set(b.errors)];
check(errs.length === 0, "no console errors", errs.join(" | "));
await b.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

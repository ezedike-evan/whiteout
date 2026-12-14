// Archer checks (M7): the convoy's soldiers shoot from the ledges of a cave fight. The pure simulation (sim/Bowmen) is
// exercised on a fake world, so the numbers are exact; then the real game is checked: the archers hold fire until Lofi's
// hits have filled the meter and the volley is called, the arrows land, they are drawn, and soldiers carried over from the
// map become archers.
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
    bm.choose = (m, ts) => ({ target: ts[1], reason: 'x', score: 0 });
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

// ---------------------------------------------------------------- 2. in the real game: the called volley
// A target that cannot die, so nothing is cut short; Lofi cannot be hurt.
const dummy = `(() => { game.debug.god = true; game.debug.fakeLock = true; const e = game.arena.spawnNow("brute", 14, 12); e.hp = e.maxHp = 1e9; window.__dummy = e; return true; })()`;
await b.evalJs(dummy);
await b.waitFor("window.__dummy.targetable", 30000);
await b.evalJs(`game.debug.speed = 6`);
await b.waitFor("game.arena.ticks > 1500", 90000);
await b.evalJs(`game.debug.speed = 1`);
const held = await b.evalJs(`({ n: game.arena.bowmen.count, shots: game.arena.bowmen.shots, charge: game.arena.charge })`);
check(held.n === 10, "?archers=10 puts ten archers in the fight");
check(held.shots === 0 && held.charge === 0, "left alone, the archers hold their fire and the meter stays empty", `${held.shots} arrows, meter ${held.charge}`);
await b.evalJs(`game.input.inject("volley")`);
await wait(500);
check((await b.evalJs(`game.arena.bowmen.shots`)) === 0, "calling with an empty meter does nothing");

const fill = await b.evalJs(`(() => { const a = game.arena, e = window.__dummy; const at = () => a.charge; const before = at(); a.hitEnemy(e, 1, { x: 1, z: 0 }, 0, "lofi"); const light = at() - before; a.hitEnemy(e, 1, { x: 1, z: 0 }, 0, "heavy"); const heavy = at() - before - light; const c = at(); a.hitEnemy(e, 1, { x: 1, z: 0 }, 0, "cub"); a.hitEnemy(e, 1, { x: 1, z: 0 }, 0, "arrow"); return { light, heavy, others: at() - c }; })()`);
check(fill.light > 0 && fill.heavy > fill.light, "Lofi's hits fill the meter, a heavy more than a light", `${fill.light.toFixed(3)} and ${fill.heavy.toFixed(3)}`);
check(fill.others === 0, "the Cub's hits and the arrows themselves do not", String(fill.others));
const quick = await b.evalJs(`(() => { const a = game.arena; a.setArchers(10, 8); a.charge = 0; a.hitEnemy(window.__dummy, 1, { x: 1, z: 0 }, 0, "lofi"); const q = a.charge; a.setArchers(10, 10); a.charge = 0; return q; })()`);
check(Math.abs(quick - fill.light * 1.25) < 1e-9, "better trained archers fill it faster", `${quick.toFixed(4)} against ${fill.light.toFixed(4)}`);

const combo0 = await b.evalJs(`game.arena.bestCombo`);
await b.evalJs(`(() => { game.player.lock = window.__dummy; game.arena.charge = 1; game.input.inject("volley"); return true; })()`);
await b.waitFor("game.arena.bowmen.shots > 0 && !game.arena.bowmen.area", 30000);
await wait(1500);
const v = await b.evalJs(`({ shots: game.arena.bowmen.shots, per: game.arena.bowmen.men.map((m) => m.shots), hits: game.arena.bowmen.hits, charge: game.arena.charge, combo: game.arena.bestCombo })`);
check(v.shots === 20 && v.per.every((n) => n === 2), "one call, and every archer looses two arrows", `${v.shots} arrows: ${v.per.join(",")}`);
// One enemy in the ring draws only its share (one arrow in eight, here 3); the rest rain around it and may or may not hit.
check(v.hits >= 3, "at least the share aimed at it lands on the one target", `${v.hits} of ${v.shots}`);
check(v.charge === 0 && v.combo === combo0, "the meter is spent, and arrows build no combo", `meter ${v.charge}, combo ${v.combo}`);

// Drawn: the ledges, the soldiers and the arrows are in the scene and in the frame.
await b.goto(`${URL}/?cave=1&noauto&archers=33`);
await b.waitFor("window.game?.ready && game.arena.ticks > 200", 120000);
await b.evalJs(dummy);
await b.waitFor("window.__dummy.targetable", 30000);
await b.evalJs(`(() => { game.arena.charge = 1; game.input.inject("volley"); game.debug.freezeWhen = () => game.arena.bowmen.arrows.length > 10; return true; })()`);
await b.waitFor("game.debug.freeze", 60000);
await wait(300);
const drawn = await b.evalJs(`(() => { const r = game.bowRender; return { visible: r.group.visible, ledges: r.ledges.count, men: r.men.count, bows: r.bows.count, arrows: r.arrows.count, flying: game.arena.bowmen.arrows.length, calls: game.info().calls }; })()`);
check(drawn.visible && drawn.men === 33 && drawn.bows === 33 && drawn.ledges === 11, "33 archers are drawn on 11 ledges, each with a bow", `${drawn.men} archers, ${drawn.ledges} ledges`);
check(drawn.arrows >= drawn.flying && drawn.arrows > 0, "and every arrow in the air or stuck in the snow is drawn", `${drawn.arrows} drawn, ${drawn.flying} live`);
// The same frozen frame without the squad, so nothing else in the scene counts.
const without = await b.evalJs(`(async () => { const g = game.bowRender.group; const n = game.bowRender.update; game.bowRender.update = () => { g.visible = false; }; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const calls = game.info().calls; game.bowRender.update = n; return calls; })()`);
check(drawn.calls - without <= 10, "the whole squad costs at most 10 more draw calls", `${without} -> ${drawn.calls}`);

// With no soldiers there is nothing of the squad in the scene.
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready && game.arena.ticks > 200", 120000);
await wait(500);
const hidden = await b.evalJs(`game.bowRender.group.visible`);
check(hidden === false && (await b.evalJs(`game.arena.bowmen.count`)) === 0, "with no soldiers there are no ledges and no archers");

// Soldiers carried over from the map become the archers of the cave fight.
await b.evalJs(`sessionStorage.setItem("whiteout.campaign", JSON.stringify({ seed: 1, soldiers: 30, truck: { x: 0, z: 0, yaw: 0 }, outposts: null, caveId: null, loot: 0, cleared: 0 }))`);
await b.goto(`${URL}/?cave=1&noauto`);
await b.waitFor("window.game?.ready", 120000);
const carried = await b.evalJs(`({ n: game.arena.bowmen.count, soldiers: game.arena.bowmen.soldiers })`);
check(carried.n === 30 && carried.soldiers === 30, "soldiers the convoy brought are the archers", `${carried.n} of ${carried.soldiers}`);
await b.evalJs(`sessionStorage.clear()`);

// ---------------------------------------------------------------- 3. the archers need Lofi
const still = `(() => { game.debug.god = true; game.debug.fakeLock = true; game.debug.speed = 6; const c = game.cub; c.x = c.px = 40; c.z = c.pz = 26; game.cub.state = "down"; game.cub.t = 0; return true; })()`;
await b.goto(`${URL}/?cave=1&noauto&archers=20`);
await b.waitFor("window.game?.ready && game.arena.ticks > 100", 120000);
await b.evalJs(still);
await b.waitFor(`game.arena.state === "won" || game.arena.elapsed > 40`, 150000);
const idle = await b.evalJs(`({ state: game.arena.state, kills: game.arena.kills, shots: game.arena.bowmen.shots })`);
check(idle.shots === 0, "Lofi standing still, the archers never shoot (what dies, the Cub killed)", `${idle.kills} kills, ${idle.shots} arrows`);
// Call a volley whenever the meter is full (filled for the test, as if Lofi had been hitting).
await b.goto(`${URL}/?cave=1&noauto&archers=20`);
await b.waitFor("window.game?.ready && game.arena.ticks > 100", 120000);
await b.evalJs(still);
await b.evalJs(`(() => { window.__call = setInterval(() => { game.cub.state = "down"; game.cub.t = 0; const e = game.arena.enemies.find((x) => x.targetable); if (!game.arena.bowmen.area && e) { game.player.lock = e; game.arena.charge = 1; game.input.inject("volley"); } }, 100); return true; })()`);
await b.waitFor(`game.arena.state === "won" || game.arena.elapsed > 190`, 150000);
const called = await b.evalJs(`(() => { clearInterval(window.__call); return { state: game.arena.state, kills: game.arena.kills, hits: game.arena.bowmen.hits, seconds: Math.round(game.arena.elapsed) }; })()`);
check(called.state === "won" && called.kills === 4 && called.hits >= 4, "with volleys called, the archers can finish a tier 1 cave", `won at ${called.seconds} s, ${called.hits} hits, ${called.kills} kills`);

// ---------------------------------------------------------------- 4. Jarvis picks the targets (M8)
await b.goto(`${URL}/?cave=1&noauto&archers=10`);
await b.waitFor("window.game?.ready", 120000);
const J = await b.evalJs(`(() => {
  const { scoreTarget, rank, jarvis } = game.jarvisApi;
  const B = game.arena.bowmen.constructor;
  const en = (kind, x, z, hp, maxHp) => ({ kind, x, z, vx: 0, vz: 0, r: 0.35, hp, maxHp, targetable: true });
  const from = { x: 3, z: 10 };
  const focus = { x: 22, z: 14 };
  const best = (ts, pend = () => 0) => { const r = rank(ts, from, focus, pend, 14); return r.length ? { i: ts.indexOf(r[0].target), reason: r[0].reason, n: r.length } : null; };
  // 1. Low health: two imps side by side, one nearly dead.
  const full = en("imp", 20, 12, 30, 30), weak = en("imp", 20, 16, 8, 30);
  const low = best([full, weak]);
  // 2. Top damage dealer: a brute and an imp, both unhurt (the imp is as close to Lofi).
  const imp = en("imp", 22, 10, 30, 30), brute = en("brute", 22, 18, 150, 150);
  const top = best([imp, brute]);
  // 3. A shot that finishes an imp beats the brute's higher threat.
  const dying = en("imp", 22, 10, 9, 30);
  const mixed = best([brute, dying]);
  // 4. No overkill: the weak imp already has an arrow coming that kills it.
  const covered = best([weak, full], (t) => (t === weak ? 14 : 0));
  const alone = best([weak], (t) => 14);
  // 5. Out of range, dead and not-yet-spawned enemies are ignored.
  const faraway = en("imp", 400, 14, 5, 30), dead = en("imp", 20, 12, 0, 30), unborn = { ...en("imp", 20, 12, 30, 30), targetable: false };
  const ignored = best([faraway, dead, unborn]);
  // 6. Ties go to the earlier enemy, every time.
  const t1 = en("imp", 20, 12, 30, 30), t2 = en("imp", 20, 12, 30, 30);
  const tie = [best([t1, t2]).i, best([t2, t1]).i];
  // 7. Two archers ready at once do not both take the doomed enemy: the second sees the first's arrow coming.
  const sim = (choose) => {
    const ts = [en("imp", 20, 12, 10, 30), en("imp", 20, 15, 30, 30)];
    const bm = new B({ targets: () => ts, focus: () => focus, hit: () => {} });
    bm.choose = choose;
    bm.set(2, 10);
    for (const m of bm.men) m.cd = 0;
    bm.step(1 / 60);
    return bm.men.map((m) => ts.indexOf(m.target));
  };
  const two = sim(jarvis);
  // 8. Whole fights: ten imps, twenty archers, Lofi in the middle. Jarvis against "closest to Lofi".
  const fight = (choose, seed) => {
    const ts = [];
    for (let i = 0; i < 10; i++) ts.push({ kind: i % 5 === 0 ? "brute" : "imp", x: 12 + (i * 7) % 20, z: 6 + (i * 5) % 16, vx: 0, vz: 0, r: 0.4, hp: i % 5 === 0 ? 150 : 30, maxHp: i % 5 === 0 ? 150 : 30, targetable: true });
    let wasted = 0, clearedAt = null, clock = 0;
    const world = { targets: () => ts.filter((t) => t.targetable), focus: () => focus, hit: (t, dmg) => { t.hp -= dmg; if (t.hp <= 0) { t.targetable = false; wasted += -t.hp; } } };
    const bm = new B(world);
    bm.choose = choose;
    bm.set(20, 4);
    for (let i = 0; i < 60 * 90 && clearedAt === null; i++) { bm.step(1 / 60); clock += 1 / 60; if (ts.every((t) => !t.targetable)) clearedAt = clock; }
    return { clearedAt, wasted, shots: bm.shots, hits: bm.hits };
  };
  const nearest = game.arena.bowmen.constructor === B ? (() => { const bm = new B({ targets: () => [], focus: () => null, hit: () => {} }); return bm.choose; })() : null;
  const fj = fight(jarvis), fn = fight(nearest);
  const rj = rank([full, weak, imp, brute], from, focus, () => 0, 14).map((r) => r.target.kind + r.target.hp);
  const rj2 = rank([full, weak, imp, brute], from, focus, () => 0, 14).map((r) => r.target.kind + r.target.hp);
  return { low, top, mixed, covered, alone, ignored, tie, two, fj, fn, stable: JSON.stringify(rj) === JSON.stringify(rj2), isJarvis: game.arena.bowmen.choose === jarvis };
})()`);
check(J.low.i === 1 && J.low.reason === "KILL", "Jarvis shoots the enemy that is nearly dead first, and calls it a KILL", `target ${J.low.i}, ${J.low.reason}`);
check(J.top.i === 1 && J.top.reason === "THREAT", "of two unhurt enemies it shoots the one that hits hardest (the brute)", `target ${J.top.i}, ${J.top.reason}`);
check(J.mixed.i === 1 && J.mixed.reason === "KILL", "a shot that finishes an enemy beats the brute's higher threat", `target ${J.mixed.i}, ${J.mixed.reason}`);
check(J.covered.i === 1 && J.covered.n === 1, "no overkill: an enemy that arrows already in the air will kill is left alone", `target ${J.covered.i}, ${J.covered.n} left to consider`);
check(J.alone === null, "and if everything is already covered, it holds its arrow");
check(J.ignored === null, "enemies out of range, dead or still spawning are never chosen");
check(J.tie[0] === 0 && J.tie[1] === 0, "ties go to the earlier enemy in the list, whichever way round", J.tie.join(","));
check(J.stable, "the same fight is ranked the same way every time");
check(J.two[0] !== J.two[1] && J.two[0] >= 0 && J.two[1] >= 0, "two archers ready at once split up: the second sees the first one's arrow coming", J.two.join(" and "));
check(J.fj.clearedAt !== null && J.fn.clearedAt !== null && J.fj.clearedAt <= J.fn.clearedAt, "a whole fight: Jarvis clears the field at least as fast as plain nearest-to-Lofi", `${J.fj.clearedAt?.toFixed(1)} s vs ${J.fn.clearedAt?.toFixed(1)} s`);
check(J.fj.shots <= J.fn.shots && J.fj.wasted <= J.fn.wasted, "with fewer arrows and no more wasted damage", `${J.fj.shots} vs ${J.fn.shots} arrows, ${J.fj.wasted} vs ${J.fn.wasted} wasted`);
check(J.isJarvis, "the archers in the game are Jarvis's by default");

// The overlay: F3 draws a line from each archer to its target and lists the enemies.
await b.goto(`${URL}/?cave=1&noauto&archers=20&jarvis`);
await b.waitFor("window.game?.ready && game.arena.ticks > 200", 120000);
await b.evalJs(dummy);
await b.waitFor("window.__dummy.targetable", 30000);
await b.evalJs(`(() => { game.player.lock = window.__dummy; game.arena.charge = 1; game.input.inject("volley"); game.debug.freezeWhen = () => game.arena.bowmen.shots > 6; return true; })()`);
await b.waitFor("game.debug.freeze", 60000);
await wait(400);
const ov = await b.evalJs(`({ on: game.jarvisView.on, lines: game.jarvisView.lines.geometry.drawRange.count / 2, text: document.body.innerText.match(/JARVIS[^\\n]*/)?.[0] ?? "", why: game.arena.bowmen.men.map((m) => m.lastReason).filter(Boolean) })`);
check(ov.on && ov.lines > 0 && /JARVIS · 20 archers/.test(ov.text), "the overlay shows who each archer is aiming at, and a list of enemies", `${ov.lines} lines, "${ov.text}"`);
check(ov.why.length > 0 && ov.why.every((r) => ["KILL", "WEAK", "THREAT", "CLOSE", "volley"].includes(r)), "every choice has a reason", [...new Set(ov.why)].join(","));
await b.evalJs(`document.dispatchEvent(new KeyboardEvent("keydown", { code: "F3", bubbles: true })); 0`);
await wait(200);
check((await b.evalJs(`game.jarvisView.on`)) === false, "F3 turns it off");
await b.goto(`${URL}/?cave=1&noauto&archers=5&targeting=nearest`);
await b.waitFor("window.game?.ready", 120000);
check(await b.evalJs(`game.arena.bowmen.choose !== game.jarvisApi.jarvis`), "?targeting=nearest swaps in the plain chooser, to compare");

const errs = [...new Set(b.errors)];
check(errs.length === 0, "no console errors", errs.join(" | "));
await b.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

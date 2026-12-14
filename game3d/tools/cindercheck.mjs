// The Cinder (the enemy that bursts) and what sets each cave apart. Plain Node, no browser.
//
//   node tools/cindercheck.mjs

import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { setupArena, startRun } = await vite.ssrLoadModule("/src/sim/Replay.ts");
const { Arena, ICEFALL } = await vite.ssrLoadModule("/src/world/Arena.ts");
const { caveSpec } = await vite.ssrLoadModule("/src/sim/CaveSpec.ts");

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const idle = () => ({ move: { x: 0, z: 0 }, stick: { x: 0, y: 0 }, light: false, heavy: false, dodge: false, toss: false, order: false, volley: false, pause: false, camera: false, lock: false, confirm: false, any: false });

/** An arena with nothing in it but what the test puts there; Lofi at (20, 14), the Cub out of the way. */
function stage() {
  const arena = new Arena({ rumble() {} }, { forward: () => ({ x: 1, z: 0 }), firstPerson: () => false });
  setupArena(arena, { seed: 7, tier: 1, soldiers: 0, level: 1, power: null });
  startRun(arena, 7);
  for (let i = 0; i < 200; i++) arena.tick(idle());
  arena.enemies = [];
  arena.timers = [];
  const p = arena.player;
  Object.assign(p, { x: 20, z: 14, px: 20, pz: 14 });
  Object.assign(arena.cub, { x: 40, z: 25, px: 40, pz: 25, state: "down", t: 0 });
  return arena;
}
const run = (arena, seconds) => {
  for (let i = 0; i < seconds * 60; i++) arena.tick(idle());
};

// Left alone, it reaches Lofi, burns its fuse and bursts.
let a = stage();
const c = a.spawnNow("bomber", 25, 14);
run(a, 0.6);
check(a.player.hp === 100 && !c.dead, "it runs in first: nothing happens on the way", `hp ${a.player.hp}`);
run(a, 2.5);
check(c.dead && a.player.hp < 100, "then it bursts and hurts Lofi", `hp ${a.player.hp}`);

// Its blast takes its own side with it.
a = stage();
const near = a.spawnNow("imp", 27, 15);
const far = a.spawnNow("imp", 35, 14);
const b = a.spawnNow("bomber", 27, 14);
a.hitEnemy(b, 99, { x: 1, z: 0 }, 0, "heavy");
check(b.primed && !b.targetable && !b.dead, "struck down, it is primed rather than gone, and cannot be hit again");
run(a, 1.2);
check(b.dead && near.hp <= 0, "it still goes off, and the enemy beside it dies", `imp hp ${near.hp}`);
check(far.hp === far.maxHp, "one out of reach is untouched");
check(a.player.hp === 100, "and Lofi, well away, is not hurt");

// One blast sets off the next.
a = stage();
const x = a.spawnNow("bomber", 28, 14);
const y = a.spawnNow("bomber", 29.6, 14);
a.hitEnemy(x, 99, { x: 1, z: 0 }, 0, "heavy");
run(a, 2);
check(x.dead && y.dead, "one Cinder's blast sets off the next");

// What each cave has of its own.
const caves = [1, 2, 3, 4, 5].map(caveSpec);
const has = (s) => s.waves.some((w) => w.includes("bomber"));
check(!has(caves[0]) && !has(caves[1]) && has(caves[2]) && has(caves[3]) && has(caves[4]), "Cinders from the third cave on");
check(caves.map((s) => s.iceWave).join() === "-1,1,-1,3,3", "ice in the second, fourth and fifth", caves.map((s) => s.iceWave).join());
for (const s of caves) {
  a = new Arena({ rumble() {} }, { forward: () => ({ x: 1, z: 0 }), firstPerson: () => false });
  setupArena(a, { seed: 3, tier: s.tier, soldiers: 0, level: 1, power: null });
  startRun(a, 3);
  const rates = s.waves.map((_, i) => {
    a.wave = i;
    a.state = "fight";
    return a.iceRate;
  });
  const want = s.waves.map((_, i) => (i === s.iceWave ? ICEFALL.rate : 0));
  check(rates.join() === want.join(), `cave ${s.tier}: icicles fall in the right wave only`, rates.join(" "));
}

await vite.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

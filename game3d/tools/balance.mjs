// How hard is each cave? Plays fights headless in Node (no browser, seconds per table) with four simple players:
// one who never touches the controls, one who fights but never calls the archers, one who does both, and one who also
// rolls aside from attacks. They are all cruder than a person, so read the columns as a floor, not as the game's odds.
//
//   node tools/balance.mjs [--runs 20] [--soldiers 30] [--level 1] [--tier 4,5]

import { createServer } from "vite";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const RUNS = Number(arg("runs", 20));
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { setupArena, startRun } = await vite.ssrLoadModule("/src/sim/Replay.ts");
const { Arena } = await vite.ssrLoadModule("/src/world/Arena.ts");
const { caveSpec } = await vite.ssrLoadModule("/src/sim/CaveSpec.ts");

export function play(setup, style) {
  let fwd = { x: 1, z: 0 };
  const arena = new Arena({ rumble() {} }, { forward: () => fwd, firstPerson: () => false });
  setupArena(arena, setup);
  startRun(arena, setup.seed);
  let n = 0;
  let volleys = 0;
  for (let t = 0; t < 60 * 240 && arena.state !== "won" && arena.state !== "lost"; t++) {
    const a = { move: { x: 0, z: 0 }, stick: { x: 0, y: 0 }, light: false, heavy: false, dodge: false, toss: false, order: false, volley: false, pause: false, camera: false, lock: false, confirm: false, any: false };
    const p = arena.player;
    const es = arena.enemies.filter((e) => e.targetable);
    if (style !== "idle" && es.length) {
      let best = es[0];
      for (const e of es) if (Math.hypot(e.x - p.x, e.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z)) best = e;
      const d = Math.hypot(best.x - p.x, best.z - p.z);
      fwd = { x: (best.x - p.x) / (d || 1), z: (best.z - p.z) / (d || 1) };
      const reach = 1.25 + best.r;
      if (d > reach) a.stick.y = 1;
      n++;
      if (d <= reach + 0.5) {
        if (arena.cub.canToss && d > 1.2 && n % 3 === 0) a.toss = true;
        else if (n % 9 === 0) a.heavy = true;
        else a.light = true;
      }
      if ((style === "volley" || style === "dodge") && arena.volleyReady) a.volley = true;
      // The careful player also rolls aside from a swing that is coming, or a shard about to arrive.
      if (style === "dodge") {
        const near = (x, z, r) => Math.hypot(x - p.x, z - p.z) < r;
        const danger = es.some((e) => (e.state === "windup" || e.state === "act" || (e.bs && e.bs !== "chase" && e.bs !== "recover")) && near(e.x, e.z, e.r + 2.5)) || arena.shards.some((s) => s.owner === "enemy" && near(s.x, s.z, 2));
        if (danger) {
          a.dodge = true;
          a.stick = { x: 1, y: 0 };
          a.light = a.heavy = a.toss = false;
        }
      }
    }
    const before = !!arena.bowmen.area;
    arena.tick(a);
    if (!before && arena.bowmen.area) volleys++;
  }
  return { won: arena.state === "won", seconds: Math.round(arena.elapsed), hp: Math.max(0, Math.round(arena.player.hp)), volleys,
    // How far a lost fight got: the wave, and how much of the bosses was left.
    wave: arena.wave, boss: arena.bosses.length ? arena.bosses.reduce((s, b) => s + Math.max(0, b.hp) / b.maxHp, 0) / arena.bosses.length : null };
}

const soldiers = Number(arg("soldiers", 30));
const level = Number(arg("level", 1));
console.log(`${soldiers} soldiers, archer level ${level}, ${RUNS} fights per cell: won (seconds, health left, volleys)`);
for (const tier of arg("tier", "1,2,3,4,5").split(",").map(Number)) {
  const cells = ["idle", "fight", "volley", "dodge"].map((style) => {
    let won = 0, s = 0, hp = 0, v = 0, wave = 0, boss = 0, atBoss = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const r = play({ seed, tier, soldiers, level, power: null }, style);
      if (r.won) (won++, (s += r.seconds), (hp += r.hp));
      v += r.volleys;
      if (!r.won) (wave += r.wave, r.boss !== null && (atBoss++, (boss += r.boss)));
    }
    const w = won ? `(${Math.round(s / won)}s, ${Math.round(hp / won)}hp${style === "volley" || style === "dodge" ? `, ${(v / RUNS).toFixed(1)}v` : ""})` : atBoss ? `(boss ${Math.round((100 * boss) / atBoss)}% left, ${atBoss} there)` : `(fell wave ${(wave / RUNS).toFixed(1)})`;
    return `${style} ${String(won).padStart(2)}/${RUNS} ${w}`.padEnd(34);
  });
  console.log(`tier ${tier} ${caveSpec(tier).name.padEnd(12)} ${cells.join("")}`);
}
await vite.close();

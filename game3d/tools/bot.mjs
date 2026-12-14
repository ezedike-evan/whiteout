// A simple player bot for headless runs. install(b) injects it into the page; it then drives Lofi
// every frame through the game's test hooks (virtual stick, injected presses, camera yaw):
// face the nearest enemy, walk into range, swing light combos, throw in heavies and Yeti Tosses.
//
//   import { installBot } from "./bot.mjs";
//   await installBot(b, { god: true, speed: 6 });

export async function installBot(b, { god = true, speed = 1, attack = true } = {}) {
  await b.evalJs(`(() => {
    const g = window.game;
    g.debug.god = ${god};
    g.debug.speed = ${speed};
    let n = 0;
    window.__botOn = true;
    const bot = () => {
      requestAnimationFrame(bot);
      if (!window.__botOn) return;
      const st = g.state;
      if (st !== "fight" && st !== "between") { g.input.virtualStick = { x: 0, y: 0 }; return; }
      const p = g.player;
      const es = g.enemies.filter((e) => e.targetable);
      if (!es.length) { g.input.virtualStick = { x: 0, y: 0 }; return; }
      let best = es[0], bd = 1e9;
      for (const e of es) { const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } }
      g.rig.yaw = Math.atan2(best.z - p.z, best.x - p.x);
      if (g.arena.volleyReady) g.input.inject("volley");
      const reach = 1.25 + best.r;
      g.input.virtualStick = bd > reach ? { x: 0, y: 1 } : { x: 0, y: 0 };
      n++;
      if (${attack} && bd <= reach + 0.5) {
        if (g.cub.canToss && bd > 1.2 && n % 3 === 0) g.input.inject("toss");
        else if (n % 9 === 0) g.input.inject("heavy");
        else g.input.inject("light");
      }
    };
    requestAnimationFrame(bot);
  })()`);
}

export const stopBot = (b) => b.evalJs("window.__botOn = false; game.input.virtualStick = null; true");

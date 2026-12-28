// A place taken from another player, in the game, on real testnet, with two browsers. Ann takes the forest (a fight
// against its wild guards) and leaves 6 archers on the wall; Ben marches on her, fights her garrison, reports it, and
// holds the forest. Then Ben brings everyone home so the place is free. Needs the dev server (npm run dev) on :5200.
//
//   node tools/warcheck.mjs [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failed = 0;
let last = Date.now();
const check = (ok, what, detail = "") => {
  last = Date.now();
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function player(port) {
  const b = await launch({ port });
  await b.send("WebAuthn.enable");
  await b.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await b.goto(`${URL}/?map&noauto`);
  await b.waitFor("window.map?.ready", 180000);
  await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
  await b.goto(`${URL}/?map&noauto`);
  await b.waitFor("window.map?.ready", 180000);
  await b.evalJs("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => true)");
  const card = () => b.evalJs("document.querySelector('.pl-card:not([hidden])')?.innerText ?? ''");
  const has = (text, ms = 120000) =>
    b.waitFor(`[...document.querySelectorAll('.pl-card:not([hidden])')].some((c) => c.innerText.includes(${JSON.stringify(text)}))`, ms).catch(async (e) => {
      console.log(`waiting for "${text}"; the card says:`, JSON.stringify(await card()));
      throw e;
    });
  const press = async (cmd) => {
    await b.waitFor(`!!document.querySelector('.pl-card:not([hidden]) [data-cmd="${cmd}"]:not(:disabled)')`, 120000);
    await b.evalJs(`document.querySelector('.pl-card:not([hidden]) [data-cmd="${cmd}"]').click(), true`);
  };
  const forest = "cross-river-forest";
  const arrive = () => b.evalJs(`map.holdings.travel(${JSON.stringify(forest)}), (() => { const s = map.holdings.sites[0]; map.convoy.reset(s.x + Math.sin(s.yaw) * 24, s.z + Math.cos(s.yaw) * 24, s.yaw); map.syncRigs(); map.snapCam = true; return true; })()`);
  const openForest = () => b.evalJs(`map.holdings.open(map.holdings.sites[0]), true`);
  return { b, card, has, press, arrive, openForest };
}

/** From the card: set up the base if needed, march, fight with a bot, come back and report. */
async function conquer(p, label) {
  await p.press("march");
  await p.b.waitFor("window.game?.ready && window.game.screen === 'play'", 180000);
  check(await p.b.evalJs("game.cave?.siege === true"), `${label}: marching opens the fight`);
  await p.b.evalJs("game.debug.stay = true");
  await installBot(p.b, { god: false, speed: 4 });
  await p.b.waitFor("game.state === 'won' || game.state === 'lost'", 400000, 250);
  const state = await p.b.evalJs("game.state");
  check(state === "won", `${label}: the bot wins`, state);
  await p.b.evalJs("game.leaveCave(), true");
  await p.b.goto(`${URL}/?map&noauto&resume`);
  await p.b.waitFor("window.map?.ready", 180000);
  await p.has("Report the fight");
  await p.press("report");
  await p.has("Held by You");
}

const ann = await player(9501);
const ben = await player(9502);
const dog = setInterval(async () => {
  if (Date.now() - last < 240000) return;
  console.log("STUCK. Ann:", JSON.stringify(await ann.card()), "Ben:", JSON.stringify(await ben.card()));
  await Promise.all([ann.b.close(), ben.b.close()]);
  process.exit(2);
}, 5000);

await ann.arrive();
await ann.openForest();
await ann.has("base on chain");
await ann.press("create");
await ann.has("At home");
check(true, "Ann has a base");
await conquer(ann, "Ann");
check(true, "Ann holds the forest");
// Leave only 6 archers on the wall.
await ann.b.evalJs(`import('/src/chain/territory.ts').then(async (c) => { const a = JSON.parse(localStorage.getItem('whiteout.account')); const s = await c.readPlace('cross-river-forest'); await c.act(a, 'withdraw', { place: s.id, force: s.garrison.map((n, k) => (k === 0 ? n - 6 : 0)) }); return true; })`);
check(true, "Ann pulls most archers home, leaving 6");

await ben.arrive();
await ben.openForest();
await ben.has("base on chain");
await ben.press("create");
await ben.has("At home");
await ben.has("Cross River forest");
const seen = await ben.card();
check(/Held by/.test(seen) && !/On the walls/.test(seen) && /Nobody outside their clan knows/.test(seen), "Ben, an outsider, is not told her troop numbers", JSON.stringify(seen.slice(0, 140)));
await conquer(ben, "Ben");
check(true, "Ben took the forest from Ann");
await ben.press("home");
await ben.has("Nobody holds it");
check(true, "Ben leaves it free again");
// What Ann sees now.
await ann.b.evalJs("map.holdings.close(), true");
await ann.b.evalJs("map.holdings.refresh().then(() => true)");
await ann.openForest();
await ann.has("Nobody holds it");
check(true, "Ann sees it free as well");
for (const p of [ann, ben]) {
  const bad = p.b.errors.filter((e) => !/pubKeyCredParams|favicon/.test(e));
  check(bad.length === 0, "no errors in the console", bad.slice(0, 2).join(" | "));
  await p.b.close();
}
clearInterval(dog);
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

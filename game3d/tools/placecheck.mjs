// The named places in the game, on real testnet: a new passkey account signs in, sets up a base at a place's gate,
// marches on it, fights in the browser, reports the fight and sees itself as the holder; then puts everyone home so the
// place is free again. Fees come from the sponsor wallet. Needs the dev server (npm run dev) on :5200.
//
//   node tools/placecheck.mjs [--port 9481] [--url http://localhost:5200] [--place "Cross River forest"] [--shots dir]

import { mkdirSync } from "node:fs";
import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const PLACE = arg("place", "Cross River forest");
const SHOTS = arg("shots", "");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch({ port: Number(arg("port", 9481)) });
const shot = async (name) => SHOTS && (await wait(900), await b.shot(`${SHOTS}/${name}.png`));
await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

const mapReady = () => b.waitFor("window.map?.ready", 180000);
const card = () => b.evalJs("document.querySelector('.pl-card:not([hidden])')?.innerText ?? ''");
const has = (text, ms = 120000) => b.waitFor(`document.querySelector('.pl-card')?.innerText.includes(${JSON.stringify(text)})`, ms);
const press = async (cmd) => {
  await b.waitFor(`!!document.querySelector('.pl-card [data-cmd="${cmd}"]:not(:disabled)')`, 120000);
  await b.evalJs(`document.querySelector('.pl-card [data-cmd="${cmd}"]').click(), true`);
};
/** Put the lead truck in front of the place on the stage and open its card. */
const arrive = () =>
  b.evalJs(`(() => { const s = map.holdings.sites[0]; const x = s.x + Math.sin(s.yaw) * 24, z = s.z + Math.cos(s.yaw) * 24; map.convoy.reset(x, z, s.yaw); map.syncRigs(); map.snapCam = true; return true; })()`);

await b.goto(`${URL}/?map&noauto`);
await mapReady();
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto`);
await mapReady();
check((await b.evalJs("map.holdings.sites.length")) === 1, "one stage is on the map, for whichever place you travel to");
await b.evalJs("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => true)");
// The world map: every place, pick one, travel there.
await b.evalJs("map.holdings.openWorld(), true");
await b.waitFor("document.querySelector('.wm .count')?.textContent.includes('of')", 60000);
const counted = await b.evalJs("document.querySelector('.wm .count').textContent");
check(/116 of 116/.test(counted), "the world map shows every place", counted);
await shot("0-world");
await b.evalJs(`map.holdings.world.choose(${JSON.stringify(PLACE)})`);
await b.waitFor("document.querySelector('.wm .sel .now')?.textContent.length > 5 && !document.querySelector('.wm .sel .now').textContent.includes('Asking')", 60000);
check(true, "picking a pin shows what the chain says about it", await b.evalJs("document.querySelector('.wm .sel .now').textContent"));
await b.evalJs("document.querySelector('.wm [data-go]').click(), true");
await has("base on chain");
check((await card()).includes(PLACE), "travelling lands at that place's gate, card open", (await card()).split("\n")[0]);
await wait(1500);
await shot("1-arrive");
await press("create");
await has("At home");
check(true, "a base is set up from the card");
await press("march");
// The march is on chain once the fight page opens.
await b.waitFor("window.game?.ready && window.game.screen === 'play'", 180000);
check(await b.evalJs("game.cave?.siege === true"), "marching opens the fight for the place");
await b.evalJs("game.debug.stay = true");
await installBot(b, { god: false, speed: 4 });
await b.waitFor("game.state === 'won' || game.state === 'lost'", 400000, 250);
const state = await b.evalJs("game.state");
check(state === "won", "the bot wins the fight", state);
await b.evalJs("game.leaveCave(), true");
await b.goto(`${URL}/?map&noauto&resume`);
await mapReady();
await has("Report the fight");
await shot("2-report");
await press("report");
await has("Held by");
const after = await card();
check(after.includes("Held by You"), "the chain says the new account holds it", after.split("\n").slice(0, 3).join(" | "));
await shot("3-held-card");
// Workers: train four lumberjacks (kind 34: forest is kind 6, role 0), collect them, send them to work.
await b.evalJs("(() => { const k = document.querySelector('#tkind'); k.value = '34'; k.dispatchEvent(new Event('change')); const c = document.querySelector('#tcount'); c.value = '4'; c.dispatchEvent(new Event('input')); return true; })()");
await press("train");
await has("Collect 4 trained", 180000);
await press("collect");
await has("Send 4 lumberjack");
check(true, "four lumberjacks are trained and collected from the card");
await press("send0");
await has("At work: 4 lumberjack");
const working = await card();
check(/At work: 4 lumberjack/.test(working), "they go to work at the place", working.split("\n").filter((l) => /At work/.test(l))[0]);
check(/Machine level 1/.test(working) && /Upgrade the machine to 2/.test(working), "the card shows the machine and its upgrade", "");
await press("claim");
await has("At home");
check(true, "claiming works (nothing has piled up yet)");
await b.evalJs("map.holdings.close(), true");
await arrive();
await shot("4-held");
await b.evalJs("map.holdings.open(map.holdings.sites[0]), true");
await press("home");
await has("Nobody holds it");
check(true, "bringing everyone home leaves it free again");
const bad = b.errors.filter((e) => !/pubKeyCredParams|favicon/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

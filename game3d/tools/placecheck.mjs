// The named places in the game, on real testnet: a new passkey account signs in, sets up a base at a place's gate,
// marches on it, fights in the browser, reports the fight and sees itself as the holder; then puts everyone home so the
// place is free again. Fees come from the sponsor wallet. Needs the dev server (npm run dev) on :5200.
//
//   node tools/placecheck.mjs [--port 9481] [--url http://localhost:5200] [--place forest] [--shots dir]

import { mkdirSync } from "node:fs";
import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const PLACE = arg("place", "forest");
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
/** Put the lead truck in front of a place's gate and open its card. */
const arrive = () =>
  b.evalJs(`(() => { const s = map.holdings.sites.find((x) => x.key === "${PLACE}"); const x = s.x + Math.sin(s.yaw) * 24, z = s.z + Math.cos(s.yaw) * 24; map.convoy.reset(x, z, s.yaw); map.syncRigs(); map.snapCam = true; return true; })()`);

await b.goto(`${URL}/?map&noauto`);
await mapReady();
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto`);
await mapReady();
check((await b.evalJs("map.holdings.sites.length")) === 3, "three places are on the map", await b.evalJs("map.holdings.sites.map((s) => `${s.key} ${s.x.toFixed(0)},${s.z.toFixed(0)}`).join('; ')"));
await arrive();
await wait(1500);
await shot("1-arrive");
await b.evalJs("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => true)");
await b.evalJs("map.holdings.open(), true");
await has("base on chain");
check(true, "the card at the gate offers a base");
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
// Cleaners: train two, collect them when the time is up, send them to work, and claim.
await press("cleaners");
await has("Collect 2 trained", 120000);
await press("collect");
await has("2 cleaners");
check(true, "two cleaners are trained and collected from the card");
await press("work");
await has("2 cleaners gathering lumber");
const gathering = await card();
check(/2 cleaners gathering lumber/.test(gathering), "they go to work at the place", gathering.split("\n").slice(2, 3).join(""));
await press("claim");
await has("At home");
check(true, "claiming works (nothing has piled up yet)");
await b.evalJs("map.holdings.close(), true");
await arrive();
await shot("4-held");
await b.evalJs("map.holdings.open(map.holdings.sites.find((x) => x.key === '" + PLACE + "')), true");
await press("home");
await has("Nobody holds it");
check(true, "bringing everyone home leaves it free again");
const bad = b.errors.filter((e) => !/pubKeyCredParams|favicon/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

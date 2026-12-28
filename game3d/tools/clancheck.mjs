// Clans in the game, on real testnet, with two browsers (two passkey accounts): Ann sets up a base, founds a clan and
// invites Ben by his chosen name; Ben joins with the clan code; Ann sends him troops from the card; Ben's troops go up.
// Needs the dev server (npm run dev) on :5200.
//
//   node tools/clancheck.mjs [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failed = 0;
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
  const address = await b.evalJs("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then((a) => a.address)");
  const card = () => b.evalJs("document.querySelector('.pl-card:not([hidden])')?.innerText ?? ''");
  const has = (text, ms = 90000) =>
    b.waitFor(`[...document.querySelectorAll('.pl-card:not([hidden])')].some((c) => c.innerText.includes(${JSON.stringify(text)}))`, ms).catch(async (e) => {
      console.log(`waiting for "${text}"; the card says:`, JSON.stringify(await card()));
      throw e;
    });
  const press = async (cmd) => {
    await b.waitFor(`!!document.querySelector('.pl-card:not([hidden]) [data-cmd="${cmd}"]:not(:disabled)')`, 120000);
    await b.evalJs(`document.querySelector('.pl-card:not([hidden]) [data-cmd="${cmd}"]').click(), true`);
  };
  const type = (id, v) => b.evalJs(`(() => { const i = document.querySelector('.pl-card:not([hidden]) #${id}'); i.value = ${JSON.stringify(v)}; return true; })()`);
  return { b, address, card, has, press, type };
}

/** Every step gets two minutes; a stuck one prints what both players see, then stops. */
const watchdog = () => {
  let at = "start";
  const t = setInterval(async () => {
    if (Date.now() - last < 150000) return;
    console.log(`STUCK after "${at}"`);
    for (const [who, p] of [["Ann", ann], ["Ben", ben]]) console.log(who, JSON.stringify(await Promise.race([p.card(), wait(3000).then(() => "(no answer)")])), "errors:", p.b.errors.slice(-3));
    await Promise.all([ann.b.close(), ben.b.close()]);
    process.exit(2);
  }, 5000);
  return { step: (n) => ((at = n), (last = Date.now())), stop: () => clearInterval(t) };
};
let last = Date.now();
const ann = await player(9491);
const ben = await player(9492);
const dog = watchdog();
const _c = check;
// Both need a base; the card at a place's gate makes it, so go there.
for (const p of [ann, ben]) {
  await p.b.evalJs(`(() => { map.holdings.open(map.holdings.sites[0]); return true; })()`);
  await p.has("base on chain");
  await p.press("create");
  await p.has("At home");
  await p.b.evalJs("map.holdings.close(), true");
}
check(true, "both players have a base");

// Ben takes a name, so Ann can invite him by it.
const name = `ben_${Date.now().toString(36).slice(-6)}`;
await ben.b.evalJs(`import('/src/chain/names.ts').then((n) => n.setName(JSON.parse(localStorage.getItem('whiteout.account')), ${JSON.stringify(name)})).then(() => true)`);
check(true, "Ben takes the name", name);

await ann.b.evalJs("map.holdings.openClan(), true");
await ann.has("Found it");
await ann.type("cname", "Frostbreakers");
await ann.press("create");
await ann.has("you lead it");
await ann.b.waitFor("!!document.querySelector('.pl-card:not([hidden]) code')", 60000);
const code = await ann.b.evalJs("document.querySelector('.pl-card:not([hidden]) code').innerText");
check(/^0x[0-9a-f]{64}$/.test(code), "Ann founds a clan and gets its code", code.slice(0, 12));
await ann.has("Your clan holds no places yet");
check(true, "Jarvis reads the chain for the clan's places and reports none yet");
if (SHOTS) await wait(600), await ann.b.shot(`${SHOTS}/clan-ann.png`);

await ann.type("cwho", name);
await ann.press("invite");
await ann.has("Invited");
check(true, "Ann invites Ben by name");

await ben.b.evalJs("map.holdings.openClan(), true");
await ben.has("Join");
await ben.type("ccode", code);
await ben.press("join");
await ben.has("Frostbreakers");
await ben.has(name, 30000).catch(() => {});
check((await ben.card()).includes(name), "Ben joins with the code and sees himself among the members", JSON.stringify((await ben.card()).slice(0, 220)));

// Ann refreshes her card and sends 12 archers to Ben.
await ann.b.evalJs("map.holdings.close(), map.holdings.openClan(), true");
await ann.has("Send troops");
await ann.type("ccount", "12");
await ann.press("send");
await ann.has("Sent 12");
check(true, "Ann sends 12 archers");
await ben.b.evalJs("map.holdings.close(), map.holdings.openClan(), true");
await ben.has("Send troops");
check((await ben.card()).includes("archer (42)"), "Ben has 42 archers now", (await ben.card()).match(/archers \(\d+\)/)?.[0]);
if (SHOTS) await wait(600), await ben.b.shot(`${SHOTS}/clan-ben.png`);

await ben.press("leave");
await ben.has("Found it");
check(true, "Ben can leave again");
for (const p of [ann, ben]) {
  const bad = p.b.errors.filter((e) => !/pubKeyCredParams|favicon/.test(e));
  check(bad.length === 0, "no errors in the console", bad.slice(0, 2).join(" | "));
  await p.b.close();
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

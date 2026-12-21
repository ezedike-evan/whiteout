// Sui checks. The powers are checked as plain rules; then a real run on testnet: a virtual passkey in headless Chrome
// creates an account, recruits a Commander (the dev server pays the fee), finds it again after the browser forgets
// everything, plays caves and puts them on record (replayed by the server), backs up and restores the base; and with the
// sponsor off, an account pays its own fee (0.05 SUI from the admin wallet per run). Card payments are checked with a
// made-up Stripe secret: a signed "paid" notice mints once. Needs the dev server (npm run dev) on :5200 and a published
// testnet contract.
//
//   node tools/suicheck.mjs [--port 9398] [--url http://localhost:5200] [--shots dir]

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { createHmac } from "node:crypto";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { createServer } from "vite";
import { installBot } from "./bot.mjs";
import { launch } from "./cdp.mjs";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";
import { readFileSync } from "node:fs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const DEPLOYMENT = JSON.parse(readFileSync(new globalThis.URL("../src/chain/deployments.json", import.meta.url), "utf8"))[NETWORK];
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
const b = await launch({ port: Number(arg("port", 9398)) });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const mapReady = () => b.waitFor("window.map?.ready", 120000);
const card = () => b.evalJs("document.querySelector('.bv .card')?.innerText ?? ''");
// Opening a room is instant, but its card is drawn a moment later: wait for it.
const openRoom = async (tab) => {
  await b.evalJs(`map.base.open('${tab}', true), true`);
  await b.waitFor(`document.querySelector('.bv .card')?.innerText.includes('${tab === "commander" ? "COMMANDER HALL" : "RECORD CHAMBER"}')`, 30000);
};
const press = (sel) => b.evalJs(`document.querySelector('.bv ${sel}')?.click(), true`);
const idle = (what, ms = 90000) => b.waitFor(`!map.base.room.busy && (${what})`, ms);

// A platform authenticator that says yes to every prompt, holding discoverable passkeys like a phone or laptop would.
await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});

await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();

// ---------------------------------------------------------------- 1. what the powers do
const R = await b.evalJs(`(() => {
  const E = map.econ;
  const fight = (power) => {
    const p = E.newProfile(); p.soldiers = 100;
    if (power !== null) p.commander = { number: 1, power, net: "testnet" };
    const e = E.applyResult(p, { tier: 5, result: "won", loot: 200 });
    return { loot: e.loot, lost: e.lost };
  };
  return { fights: [null, 0, 1, 2, 3].map(fight), stats: [null, 0, 1].map((p) => E.archerStats(3, p)) };
})()`);
check(R.stats[1].damageMul > R.stats[0].damageMul && R.stats[1].cooldownMul === R.stats[0].cooldownMul, "Marksman: arrows hit harder, nothing else", JSON.stringify(R.stats[1]));
check(R.stats[2].cooldownMul < R.stats[0].cooldownMul && R.stats[2].damageMul === R.stats[0].damageMul, "Quickdraw: shorter wait, nothing else", JSON.stringify(R.stats[2]));
check(R.fights[3].loot === 250 && R.fights[0].loot === 200, "Quartermaster: 25% more loot", JSON.stringify(R.fights[3]));
check(R.fights[4].lost === R.fights[0].lost / 2, "Medic: half the losses", `${R.fights[4].lost} vs ${R.fights[0].lost}`);
check(await b.evalJs("!performance.getEntriesByType('resource').some((r) => r.name.includes('commanders'))"), "the Sui code is not loaded just by playing");

// ---------------------------------------------------------------- 2. account and Commander on testnet
await openRoom('commander');
check((await card()).includes("GET A COMMANDER"), "a new player is offered an account");
if (SHOTS) await b.shot(`${SHOTS}/commander-new.png`);

await press('[data-cmd="create"]');
await idle("document.querySelector('[data-cmd=recruit]')");
const address = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.account') ?? 'null')?.address");
check(/^0x[0-9a-f]{64}$/.test(address ?? ""), "a passkey account is made", address ?? (await card()));

const t0 = Date.now();
await press('[data-cmd="recruit"]');
await idle("map.profile.commander || document.querySelector('.bv .msg')?.textContent", 120000);
const mine = await b.evalJs("map.profile.commander");
check(!!mine && mine.number > 0 && mine.power >= 0 && mine.power < 4 && mine.net === "testnet", "a Commander is minted to it, fee paid by the sponsor", mine ? `#${mine.number} power ${mine.power} in ${((Date.now() - t0) / 1000).toFixed(1)} s` : await card());
check((await card()).includes(`COMMANDER #${mine?.number}`), "the room shows it");
if (SHOTS) await b.shot(`${SHOTS}/commander-recruited.png`);
check(await b.evalJs("JSON.parse(localStorage.getItem('whiteout.profile') ?? '{}').commander?.number") === mine?.number, "and the base remembers it");

const again = await (await fetch(`${URL}/api/sponsor`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) })).status;
check(again === 409, "the sponsor refuses to pay for a second one", `HTTP ${again}`);
const junk = await (await fetch(`${URL}/api/sponsor`, { method: "POST", body: JSON.stringify({ address: "0xnope" }) })).status;
check(junk === 400, "and refuses nonsense", `HTTP ${junk}`);

// ---------------------------------------------------------------- 3. a browser that forgot everything
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
await openRoom('commander');
await press('[data-cmd="recover"]');
await idle("map.profile.commander", 120000);
const back = await b.evalJs("({ a: JSON.parse(localStorage.getItem('whiteout.account') ?? 'null')?.address, c: map.profile.commander })");
check(back?.a === address && back?.c?.number === mine?.number, "the same passkey finds the same account and Commander", `#${back?.c?.number}`);

// ---------------------------------------------------------------- 3b. fights on record
const chainObject = async (type) => (await new SuiGrpcClient({ network: NETWORK, baseUrl: RPC }).listOwnedObjects({ owner: address, type: `${DEPLOYMENT.packageId}::expedition::${type}`, include: { json: true } })).objects[0]?.json;
const room = (what, ms = 120000) => b.waitFor(`!map.base.records.busy && (${what})`, ms);
async function fight(soldiers) {
  await b.evalJs(`sessionStorage.setItem('whiteout.campaign', JSON.stringify({ soldiers: ${soldiers} })), true`);
  await b.goto(`${URL}/?cave=1&clean`);
  await b.waitFor("window.game?.ready && window.game.screen === 'play'", 180000);
  await b.evalJs("game.debug.stay = true");
  await installBot(b, { god: false, speed: 4 });
  await b.waitFor("game.state === 'won' || game.state === 'lost'", 400000, 250);
  const r = await b.evalJs("(game.leaveCave(), game.caveResult())");
  await b.goto(`${URL}/?map&noauto&clean`);
  await mapReady();
  await openRoom('record');
  await room("document.querySelector('.bv [data-cmd=submit]')");
  return r;
}
const submit = async () => {
  await press('[data-cmd="submit"]');
  await room("document.querySelector('.bv .msg')?.textContent");
  return b.evalJs("document.querySelector('.bv .msg').textContent");
};
const post = async (route, body) => {
  const r = await fetch(`${URL}/api/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

const one = await fight(30);
let said = await submit();
let lofi = await chainObject("Lofi");
check(said.includes("on your record") && Number(lofi?.runs) === 1 && Number(lofi?.kills) === one.kills, "a fight goes on record and makes Lofi and Jarvis", `${one.result}, ${one.kills} kills; chain: ${lofi?.runs} run, ${lofi?.kills} kills; "${said}"`);
if (SHOTS) await b.shot(`${SHOTS}/record-first.png`);

const run = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.run'))");
const sendRun = (change) => post("record", { address, save: "", run: { ...run, ...change } });
const dup = await sendRun({});
check(dup.status === 409, "the same fight cannot be counted twice", `HTTP ${dup.status} ${dup.error}`);
const cut = await sendRun({ inputs: run.inputs.slice(0, 80) });
check(cut.status === 409, "a fight cut short is refused", cut.error);
const boast = await sendRun({ setup: { ...run.setup, power: (run.setup.power + 1) % 4 } });
check(boast.status === 409, "claiming a Commander power the account does not have is refused", boast.error);
const army = await sendRun({ setup: { ...run.setup, soldiers: 100000 } });
check(army.status === 400, "an impossible army is refused", army.error);

await fight(40);
said = await submit();
lofi = await chainObject("Lofi");
const jarvis = await chainObject("Jarvis");
check(said.includes("on your record") && Number(lofi?.runs) === 2 && Number(jarvis?.fights) === 2, "a second fight adds to the same two", `runs ${lofi?.runs}, Jarvis xp ${jarvis?.xp}`);

// ---------------------------------------------------------------- 3c. the base follows the player
const kept = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.profile'))");
await b.evalJs("map.profile.loot = 777; map.base.onChange(); map.base.records.redraw(), true");
await press('[data-cmd="backup"]');
await room("document.querySelector('.bv .msg')?.textContent");
await b.evalJs("localStorage.removeItem('whiteout.profile'), true");
await b.goto(`${URL}/?map&noauto&clean`);
await mapReady();
check((await b.evalJs("map.profile.loot")) !== 777, "a fresh device starts without the base", `was ${kept.loot} loot`);
await openRoom('record');
await room("document.querySelector('.bv [data-cmd=restore]')");
await press('[data-cmd="restore"]');
check((await b.evalJs("map.profile.loot")) !== 777, "restoring asks first");
await press('[data-cmd="restore"]');
check((await b.evalJs("map.profile.loot")) === 777 && (await b.evalJs("JSON.parse(localStorage.getItem('whiteout.profile')).loot")) === 777, "then brings it back");
if (SHOTS) await b.shot(`${SHOTS}/record-restored.png`);
await openRoom('commander');
await idle("document.querySelector('[data-cmd=signout]')");

await press('[data-cmd="signout"]');
check(await b.evalJs("map.profile.commander === null && !localStorage.getItem('whiteout.account')"), "signing out removes it from this browser");

// ---------------------------------------------------------------- 4. no sponsor: the player pays the fee
// What the live site does while SUI_SPONSOR_KEY is not set. A new passkey, the sponsor made to answer "off".
const sponsorOff = `(() => { const f = window.fetch; window.fetch = (u, o) => String(u).endsWith("/api/sponsor") ? Promise.resolve(new Response('{"error":"sponsor is off"}', { status: 503, headers: { "content-type": "application/json" } })) : f(u, o); return true; })()`;
await b.evalJs(sponsorOff);
await press('[data-cmd="create"]');
await idle("document.querySelector('[data-cmd=recruit]')");
const second = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.account') ?? 'null')?.address");
await press('[data-cmd="recruit"]');
await idle("document.querySelector('.bv code')", 120000);
const noCoins = await card();
check(noCoins.includes("faucet.sui.io") && noCoins.includes(second), "with no sponsor and no coins, it says where to get test coins, and for which account", noCoins.includes("faucet.sui.io") ? "" : noCoins.replace(/\s+/g, " ").slice(0, 300));
const pay = new Transaction();
const [coin] = pay.splitCoins(pay.gas, [50_000_000]);
pay.transferObjects([coin], second);
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const sent = await client.signAndExecuteTransaction({ transaction: pay, signer: wallet("admin") });
await client.waitForTransaction({ digest: sent.Transaction.digest });
await press('[data-cmd="recruit"]');
await idle("map.profile.commander || document.querySelector('.bv .msg')?.textContent", 120000);
const own = await b.evalJs("map.profile.commander");
check(!!own && own.number > (mine?.number ?? 0), "once the account has coins, it pays the fee itself and gets its Commander", own ? `#${own.number}` : await card());

// ---------------------------------------------------------------- 5. recruiting closed, as it starts on mainnet
const { objects } = await client.listOwnedObjects({ owner: wallet("admin").toSuiAddress(), type: `${DEPLOYMENT.packageId}::commander::AdminCap` });
async function setOpen(open) {
  const tx = new Transaction();
  tx.moveCall({ target: `${DEPLOYMENT.packageId}::commander::set_free_recruiting`, arguments: [tx.object(objects[0].objectId), tx.object(DEPLOYMENT.collectionId), tx.pure.bool(open)] });
  const r = await client.signAndExecuteTransaction({ transaction: tx, signer: wallet("admin") });
  await client.waitForTransaction({ digest: r.Transaction.digest });
}
await setOpen(false);
try {
  await press('[data-cmd="signout"]');
  await press('[data-cmd="create"]');
  await idle("document.querySelector('[data-cmd=signout]')");
  check((await card()).includes("ON SALE SOON") && !(await b.evalJs("!!document.querySelector('.bv [data-cmd=recruit]')")), "with free recruiting closed there is no recruit button, only 'on sale soon'");
} finally {
  await setOpen(true);
}

// ---------------------------------------------------------------- 6. buying by card
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { handle } = await vite.ssrLoadModule("/server/api.ts");
const env = { SUI_SPONSOR_KEY: wallet("sponsor").getSecretKey(), STRIPE_SECRET_KEY: "sk_test_made_up", STRIPE_WEBHOOK_SECRET: "whsec_made_up", STRIPE_PRICE_CENTS: "500" };
const call = async (path, init, e = env) => {
  const r = await handle(new Request(`http://localhost/api/${path}`, init), e);
  return { status: r.status, ...(await r.json()) };
};
const buyer = Ed25519Keypair.generate().toSuiAddress();
const notice = (over = {}) => JSON.stringify({ type: "checkout.session.completed", data: { object: { id: `cs_test_${Date.now()}`, payment_status: "paid", metadata: { address: buyer }, ...over } } });
const hook = (body, secret = env.STRIPE_WEBHOOK_SECRET) => {
  const t = Math.floor(Date.now() / 1000);
  return call("stripe-webhook", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}` } });
};
const boughtBy = async () => (await client.listOwnedObjects({ owner: buyer, type: `${DEPLOYMENT.packageId}::commander::Commander` })).objects.length;

check((await call("checkout", undefined)).cents === 500 && (await call("checkout", undefined, { SUI_SPONSOR_KEY: env.SUI_SPONSOR_KEY })).cents === null, "buying is open only when card payments are set up");
const forged = await hook(notice(), "whsec_wrong");
check(forged.status === 400 && (await boughtBy()) === 0, "a notice not signed by the payment service mints nothing", `HTTP ${forged.status}`);
const unpaid = await hook(notice({ payment_status: "unpaid" }));
check(unpaid.ignored === true && (await boughtBy()) === 0, "an unpaid order mints nothing");
const order = notice();
const paid = await hook(order);
check(!!paid.minted && (await boughtBy()) === 1, "a paid order mints a Commander to the buyer", paid.error ?? paid.minted);
const twice = await hook(order);
check(twice.status === 200 && twice.already === true && (await boughtBy()) === 1, "the same order told twice mints once", JSON.stringify(twice));
await vite.close();

// Two expected lines: the refused sponsor calls made above, and Chrome noting that the SDK offers only ES256 (the one
// passkey algorithm Sui can verify).
const bad = b.errors.filter((e) => !/409|400|503|pubKeyCredParams/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

// Commander checks (M12). The powers are checked as plain rules; then a real run on testnet: a virtual passkey in
// headless Chrome creates an account, recruits a Commander (the dev server pays the fee), and finds it again after the
// browser forgets everything; and once more with the sponsor off, the account paying its own fee (0.05 SUI from the
// admin wallet per run). Needs the dev server (npm run dev) on :5200 and a published testnet contract.
//
//   node tools/suicheck.mjs [--port 9398] [--url http://localhost:5200] [--shots dir]

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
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
await b.evalJs("map.base.open('commander'), true");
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
await b.evalJs("map.base.open('commander'), true");
await press('[data-cmd="recover"]');
await idle("map.profile.commander", 120000);
const back = await b.evalJs("({ a: JSON.parse(localStorage.getItem('whiteout.account') ?? 'null')?.address, c: map.profile.commander })");
check(back?.a === address && back?.c?.number === mine?.number, "the same passkey finds the same account and Commander", `#${back?.c?.number}`);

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
check((await card()).includes("faucet.sui.io") && (await card()).includes(second), "with no sponsor and no coins, it says where to get test coins, and for which account");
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

// Two expected lines: the refused sponsor calls made above, and Chrome noting that the SDK offers only ES256 (the one
// passkey algorithm Sui can verify).
const bad = b.errors.filter((e) => !/409|400|503|pubKeyCredParams/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

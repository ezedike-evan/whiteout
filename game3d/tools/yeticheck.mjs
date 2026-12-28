// Mystic Yeti checks. Reads real holdings on Sui mainnet (public data, nothing is sent or signed there), then drives the
// lodge with a stand-in wallet: it shows the Yetis of a real holder's address, but it cannot sign for that address, so
// the server must refuse to count its power. Not covered: a real holder's own wallet. Needs the dev server on :5200.
//
//   node tools/yeticheck.mjs [--port 9404] [--url http://localhost:5200] [--shots dir]

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { createServer } from "vite";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
/** A mainnet address seen holding Yetis in a kiosk. */
const HOLDER = "0x6f6380af200308badcab5686bd1e6013fd5ed9d65d58433ba0307ee746e0c0a0";
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { yetisOf, yetiMessage } = await vite.ssrLoadModule("/src/chain/yetis.ts");
const { RULES } = await vite.ssrLoadModule("/src/sim/Replay.ts");
const mainnet = new SuiGrpcClient({ network: "mainnet", baseUrl: "https://fullnode.mainnet.sui.io:443" });
const held = await yetisOf(mainnet, HOLDER);
check(held.length > 0, "a holder's Yetis are found inside their kiosks", held.map((y) => `#${y.number}`).join(" "));
check((await yetisOf(mainnet, Ed25519Keypair.generate().toSuiAddress())).length === 0, "an empty wallet has none");

const b = await launch({ port: Number(arg("port", 9404)) });
await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});
const room = (what, ms = 120000) => b.waitFor(`!map.base.room.busy && (${what})`, ms);
const press = (sel) => b.evalJs(`document.querySelector('.bv ${sel}')?.click(), true`);
const card = () => b.evalJs("document.querySelector('.bv .card')?.innerText ?? ''");

await b.goto(`${URL}/?map&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
await b.evalJs("localStorage.clear(); sessionStorage.clear(); 0");
await b.goto(`${URL}/?map&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
await b.evalJs("map.base.open('commander', true), true");
await room("document.querySelector('.bv [data-cmd=create]')");
await press('[data-cmd="create"]');
await room("document.querySelector('[data-cmd=yeti]')");
const player = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.account')).address");

await press('[data-cmd="yeti"]');
await room("document.querySelector('.bv .msg')?.textContent");
check((await card()).includes("No Sui wallet found"), "with no wallet installed it says so");

// A wallet that registers itself the standard way and claims the holder's address.
const stranger = Ed25519Keypair.generate();
const { signature } = await stranger.signPersonalMessage(yetiMessage(player));
await b.evalJs(`(() => {
  const account = { address: '${HOLDER}', publicKey: new Uint8Array(32), chains: ['sui:mainnet'], features: [] };
  const wallet = { version: '1.0.0', name: 'Test Wallet', icon: 'data:image/png;base64,', chains: ['sui:mainnet'], accounts: [account], features: {
    'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
    'sui:signPersonalMessage': { version: '1.0.0', signPersonalMessage: async ({ message }) => ({ bytes: btoa(String.fromCharCode(...message)), signature: '${signature}' }) },
  } };
  const register = ({ register }) => register(wallet);
  window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
  window.addEventListener('wallet-standard:app-ready', (e) => register(e.detail));
  return true;
})()`);
await press('[data-cmd="yeti"]');
await room("document.querySelector('.bv [data-wallet]')");
await press("[data-wallet]");
await room("document.querySelector('.bv [data-yeti]')");
check((await card()).includes(`#${held[0].number}`), "the wallet's Yetis are offered, each with its power");
if (SHOTS) await b.shot(`${SHOTS}/yeti-pick.png`);
await press("[data-yeti]");
const c = await b.evalJs("map.profile.commander");
check(c?.number === held[0].number && c.power === held[0].number % 4 && !!c.yeti, "the picked Yeti leads the convoy", `#${c?.number} power ${c?.power}`);
check((await card()).includes(`MYSTIC YETI #${c?.number}`), "the room shows it");
await b.goto(`${URL}/?map&noauto&clean`);
await b.waitFor("window.map?.ready", 120000);
await b.evalJs("map.base.open('commander', true), true");
await room("document.querySelector('[data-cmd=drop]')");
check((await b.evalJs("map.profile.commander?.number")) === c?.number, "and still does after a reload");

// The server does not take the browser's word: this signature is not the holder's.
const post = async (yeti) => {
  const r = await fetch(`${URL}/api/record`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: player, save: "", yeti, run: { rules: RULES, setup: { seed: 1, tier: 1, soldiers: 30, level: 1, power: c.power }, inputs: "" } }),
  });
  return { status: r.status, ...(await r.json()) };
};
const forged = await post(c.yeti);
check(forged.status === 409 && forged.error.includes("no Commander"), "a Yeti from a wallet that did not sign gives no power", forged.error);
const borrowed = await post({ id: c.yeti.id, wallet: stranger.toSuiAddress(), signature });
check(borrowed.status === 409 && borrowed.error.includes("no Commander"), "nor does signing with your own wallet for someone else's Yeti", borrowed.error);

await press('[data-cmd="drop"]');
await room("!map.profile.commander && document.querySelector('.bv [data-cmd=yeti]')");
check(true, "the Yeti can be dropped again");
const bad = b.errors.filter((e) => !/409|pubKeyCredParams/.test(e));
check(bad.length === 0, "no errors in the console", bad.slice(0, 3).join(" | "));
await b.close();
await vite.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

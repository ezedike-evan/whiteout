// Publish the game's contracts (Commanders and player records) and record them in src/chain/deployments.json.
//
//   node tools/sui-publish.mjs                                     testnet, free recruiting opened, fee wallet topped up
//   VITE_SUI_NETWORK=mainnet node tools/sui-publish.mjs --mainnet  mainnet, free recruiting left closed
//
// Needs `sui` on the PATH (for compiling only; publishing goes through the SDK) and SUI in the admin wallet: about 1.6
// on testnet, of which about 1.1 is the publish itself and up to 0.4 tops up the fee wallet.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { NETWORK, RPC, wallet, walletFile } from "./sui-key.mjs";

if (NETWORK === "mainnet" && !process.argv.includes("--mainnet")) throw new Error("publishing to mainnet costs real SUI: add --mainnet");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "..", "move", "whiteout");
const record = join(root, "src", "chain", "deployments.json");
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const admin = wallet("admin");
const sponsor = wallet("sponsor");

execFileSync("sui", ["move", "build", "--path", pkg], { stdio: "inherit" });
const dir = join(pkg, "build", "whiteout", "bytecode_modules");
const modules = readdirSync(dir).filter((f) => f.endsWith(".mv")).map((f) => [...readFileSync(join(dir, f))]);

async function run(tx, what) {
  const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true, objectTypes: true } });
  const done = res.Transaction ?? res.FailedTransaction;
  if (res.$kind !== "Transaction") throw new Error(`${what} failed: ${JSON.stringify(done.status)}`);
  console.log(what, done.digest);
  await client.waitForTransaction({ digest: done.digest });
  return done;
}

const publish = new Transaction();
const upgradeCap = publish.publish({ modules, dependencies: ["0x1", "0x2"] });
publish.transferObjects([upgradeCap], admin.toSuiAddress());
const out = await run(publish, "published");

const changed = out.effects.changedObjects;
const packageId = changed.find((o) => o.outputState === "PackageWrite")?.objectId;
const ofType = (suffix) => Object.entries(out.objectTypes).find(([, t]) => t.endsWith(suffix))?.[0];
const ids = {
  collectionId: ofType("::commander::Collection"),
  recordsId: ofType("::expedition::Records"),
  adminCap: ofType("::commander::AdminCap"),
  minterCap: ofType("::commander::MinterCap"),
  recordsCap: ofType("::expedition::RecordsCap"),
  publisher: ofType("::package::Publisher"),
};
if (!packageId || Object.values(ids).some((v) => !v)) throw new Error(`could not find the new objects: ${JSON.stringify({ packageId, ...ids })}`);

const all = JSON.parse(readFileSync(record, "utf8"));
// Keep what other scripts recorded for this network (the names contract).
all[NETWORK] = { ...all[NETWORK], packageId, collectionId: ids.collectionId, recordsId: ids.recordsId };
writeFileSync(record, JSON.stringify(all, null, 2) + "\n");

// What the game needs to work: the server's key for signing fight results, the right to mint paid Commanders, and on
// testnet free recruiting and fee money.
const tx = new Transaction();
tx.moveCall({
  target: `${packageId}::expedition::set_verifier`,
  arguments: [tx.object(ids.recordsCap), tx.object(ids.recordsId), tx.pure.vector("u8", [...sponsor.getPublicKey().toRawBytes()]), tx.pure.vector("u8", [...new TextEncoder().encode(ids.recordsId)])],
});
tx.transferObjects([tx.object(ids.minterCap)], sponsor.toSuiAddress());
if (NETWORK === "testnet") {
  tx.moveCall({ target: `${packageId}::commander::set_free_recruiting`, arguments: [tx.object(ids.adminCap), tx.object(ids.collectionId), tx.pure.bool(true)] });
  const { balance } = await client.getBalance({ owner: sponsor.toSuiAddress() });
  const short = 400_000_000n - BigInt(balance.balance);
  if (short > 0n) tx.transferObjects([tx.splitCoins(tx.gas, [short])], sponsor.toSuiAddress());
}
await run(tx, "set up");

// How the objects look in wallets (Sui's display registry, 0xd). Separate, so a problem here leaves the game working.
const looks = new Transaction();
const show = (kind, fields) => {
  const type = `${packageId}::${kind}`;
  const [display, cap] = looks.moveCall({ target: "0x2::display_registry::new_with_publisher", typeArguments: [type], arguments: [looks.object("0xd"), looks.object(ids.publisher)] });
  for (const [name, value] of Object.entries({ ...fields, project_url: "https://yeti-whiteout.netlify.app/" })) {
    looks.moveCall({ target: "0x2::display_registry::set", typeArguments: [type], arguments: [display, cap, looks.pure.string(name), looks.pure.string(value)] });
  }
  looks.moveCall({ target: "0x2::display_registry::share", typeArguments: [type], arguments: [display] });
  looks.transferObjects([cap], admin.toSuiAddress());
};
show("commander::Commander", { name: "Yeti Commander #{number}", description: "A Commander of the WHITEOUT expedition." });
show("expedition::Lofi", { name: "Lofi", description: "{wins} caves cleared in {runs} fights." });
show("expedition::Jarvis", { name: "Jarvis, rank {rank}", description: "{fights} fights beside Lofi." });
await run(looks, "display set");

console.log({ network: NETWORK, packageId, ...ids, admin: admin.toSuiAddress(), sponsor: sponsor.toSuiAddress(), sponsorKeyFile: walletFile("sponsor") });

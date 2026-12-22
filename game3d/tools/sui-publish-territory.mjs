// Publish the territory contract (move/territory): bases, troops, named places and clans. Sets the server key that
// signs fight results, creates every place in the catalogue, and records it all in src/chain/deployments.json.
//
//   node tools/sui-publish-territory.mjs                                     testnet
//   VITE_SUI_NETWORK=mainnet node tools/sui-publish-territory.mjs --mainnet  mainnet
//
// Needs `sui` on the PATH (for compiling only) and about 1 SUI in the admin wallet.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK === "mainnet" && !process.argv.includes("--mainnet")) throw new Error("publishing to mainnet costs real SUI: add --mainnet");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "..", "move", "territory");
const record = join(root, "src", "chain", "deployments.json");
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const admin = wallet("admin");
const sponsor = wallet("sponsor");

// Every place in the world catalogue (src/world/catalogue.ts) becomes a Location on chain.
const { PLACES: WORLD, RESOURCE, RATE, baseQuality, kindIndex, placeKey, upgradeResource } = await import("../src/world/catalogue.ts");
const PLACES = WORLD.map(([name, , , kind]) => ({ key: placeKey(name), name, kind: kindIndex(kind), resource: RESOURCE[kind], quality: baseQuality(kind), upgrade: upgradeResource(kind), rate: RATE }));

const all = JSON.parse(readFileSync(record, "utf8"));
if (!all[NETWORK]) throw new Error(`publish the game's contracts to ${NETWORK} first (tools/sui-publish.mjs)`);

execFileSync("sui", ["move", "build", "--path", pkg], { stdio: "inherit" });
const dir = join(pkg, "build", "whiteout_territory", "bytecode_modules");
const modules = readdirSync(dir).filter((f) => f.endsWith(".mv")).map((f) => [...readFileSync(join(dir, f))]);

async function run(tx, what) {
  const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true, objectTypes: true } });
  if (res.$kind !== "Transaction") throw new Error(`${what} failed: ${JSON.stringify(res.FailedTransaction.status)}`);
  await client.waitForTransaction({ digest: res.Transaction.digest });
  console.log(what, res.Transaction.digest);
  return res.Transaction;
}
const made = (done, suffix) => Object.entries(done.objectTypes).filter(([, t]) => t.endsWith(suffix)).map(([id]) => id);

const publish = new Transaction();
publish.transferObjects([publish.publish({ modules, dependencies: ["0x1", "0x2"] })], admin.toSuiAddress());
const out = await run(publish, "published");
const packageId = out.effects.changedObjects.find((o) => o.outputState === "PackageWrite")?.objectId;
const [configId] = made(out, "::base::Config");
const [adminCap] = made(out, "::base::AdminCap");
if (!packageId || !configId || !adminCap) throw new Error("could not find the new objects");

const setup = new Transaction();
setup.moveCall({
  target: `${packageId}::base::set_verifier`,
  arguments: [setup.object(adminCap), setup.object(configId), setup.pure.vector("u8", [...sponsor.getPublicKey().toRawBytes()]), setup.pure.vector("u8", [...new TextEncoder().encode(configId)])],
});
await run(setup, "set the server key");

// The places, a batch at a time.
const places = {};
for (let i = 0; i < PLACES.length; i += 25) {
  const batch = PLACES.slice(i, i + 25);
  const tx = new Transaction();
  for (const p of batch) {
    tx.moveCall({
      target: `${packageId}::location::create`,
      arguments: [tx.object(adminCap), tx.pure.string(p.name), tx.pure.u8(p.resource), tx.pure.u8(p.kind), tx.pure.u64(p.quality), tx.pure.u8(p.upgrade), tx.pure.u64(p.rate)],
    });
  }
  const done = await run(tx, `places ${i + 1} to ${i + batch.length}`);
  const ids = made(done, "::location::Location");
  const objects = await Promise.all(ids.map((id) => client.getObject({ objectId: id, include: { json: true } })));
  for (const { object } of objects) places[batch.find((p) => p.name === object.json.name).key] = object.objectId;
}
if (Object.keys(places).length !== PLACES.length) throw new Error(`could not find every place: ${Object.keys(places).length}`);

all[NETWORK] = { ...all[NETWORK], territory: { packageId, configId, places } };
writeFileSync(record, JSON.stringify(all, null, 2) + "\n");
console.log({ network: NETWORK, packageId, configId, adminCap, places: Object.keys(places).length });

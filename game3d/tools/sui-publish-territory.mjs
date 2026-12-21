// Publish the territory contract (move/territory): bases, troops, named places and clans. Sets the server key that
// signs fight results, creates the three places, and records it all in src/chain/deployments.json.
//
//   node tools/sui-publish-territory.mjs                                     testnet
//   VITE_SUI_NETWORK=mainnet node tools/sui-publish-territory.mjs --mainnet  mainnet
//
// Needs `sui` on the PATH (for compiling only) and about 0.2 SUI in the admin wallet.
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

// Resource numbers are the contract's: 0 gold, 3 water, 4 lumber. The rate is per cleaner per hour.
const PLACES = [
  { key: "waterfall", name: "East Waterfall", resource: 3, rate: 20 },
  { key: "mine", name: "Old Mine", resource: 0, rate: 10 },
  { key: "forest", name: "North Forest", resource: 4, rate: 20 },
];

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
for (const p of PLACES) {
  setup.moveCall({ target: `${packageId}::location::create`, arguments: [setup.object(adminCap), setup.pure.string(p.name), setup.pure.u8(p.resource), setup.pure.u64(p.rate)] });
}
const set = await run(setup, "set up");

// Match each new Location to its place by name.
const places = {};
for (const id of made(set, "::location::Location")) {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  const place = PLACES.find((p) => p.name === object.json.name);
  places[place.key] = id;
}
if (Object.keys(places).length !== PLACES.length) throw new Error(`could not find every place: ${JSON.stringify(places)}`);

all[NETWORK] = { ...all[NETWORK], territory: { packageId, configId, places } };
writeFileSync(record, JSON.stringify(all, null, 2) + "\n");
console.log({ network: NETWORK, packageId, configId, adminCap, places });

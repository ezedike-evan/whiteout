// Upgrade the territory contract in place: the bases, places and clans stay as they are and gain the new functions. Also
// opens the book of standing orders (move/territory/sources/orders.move) the first time, and records the new package id
// and the book in src/chain/deployments.json.
//
//   node tools/sui-upgrade-territory.mjs --check                             build and simulate only
//   node tools/sui-upgrade-territory.mjs                                     testnet
//   VITE_SUI_NETWORK=mainnet node tools/sui-upgrade-territory.mjs --mainnet  mainnet
//
// Needs `sui` on the PATH (for compiling only) and the admin wallet that published the contract.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { fromHex, normalizeSuiAddress } from "@mysten/sui/utils";
import { blake2b } from "@noble/hashes/blake2.js";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK === "mainnet" && !process.argv.includes("--mainnet")) throw new Error("upgrading on mainnet costs real SUI: add --mainnet");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const record = join(root, "src", "chain", "deployments.json");
const all = JSON.parse(readFileSync(record, "utf8"));
const t = all[NETWORK].territory;
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const admin = wallet("admin");
const me = admin.toSuiAddress();
const first = t.originalId ?? t.packageId;

async function mine(type, match) {
  const { objects } = await client.listOwnedObjects({ owner: me, type, include: { json: true } });
  const o = objects.find((x) => match(x.json));
  if (!o) throw new Error(`the admin wallet has no ${type} for this contract`);
  return o.objectId;
}
const cap = await mine("0x2::package::UpgradeCap", (j) => j.package === t.packageId);
const adminCap = await mine(`${first}::base::AdminCap`, () => true);

const pkg = join(root, "..", "move", "territory");
execFileSync("sui", ["move", "build", "--path", pkg], { stdio: "inherit" });
const dir = join(pkg, "build", "whiteout_territory", "bytecode_modules");
const modules = readdirSync(dir).filter((f) => f.endsWith(".mv")).map((f) => new Uint8Array(readFileSync(join(dir, f))));
const dependencies = [normalizeSuiAddress("0x1"), normalizeSuiAddress("0x2")];
// What the chain expects the upgrade to be: a hash over the sorted module hashes and dependency addresses.
const hash = (b) => blake2b(b, { dkLen: 32 });
const parts = [...modules.map(hash), ...dependencies.map((d) => fromHex(d))].sort((a, b) => Buffer.compare(a, b));
const digest = hash(new Uint8Array(parts.flatMap((p) => [...p])));

const up = new Transaction();
up.setSender(me);
const ticket = up.moveCall({ target: "0x2::package::authorize_upgrade", arguments: [up.object(cap), up.pure.u8(0), up.pure.vector("u8", digest)] });
const receipt = up.upgrade({ modules: modules.map((m) => [...m]), dependencies, package: t.packageId, ticket });
up.moveCall({ target: "0x2::package::commit_upgrade", arguments: [up.object(cap), receipt] });

// Building simulates it, so a change the chain would refuse stops here.
await up.build({ client });
console.log("the chain accepts this upgrade", { network: NETWORK, from: t.packageId });
if (process.argv.includes("--check")) process.exit(0);

async function run(tx, what) {
  const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true, objectTypes: true } });
  if (res.$kind !== "Transaction") throw new Error(`${what} failed: ${JSON.stringify(res.FailedTransaction.status)}`);
  await client.waitForTransaction({ digest: res.Transaction.digest });
  console.log(what, res.Transaction.digest);
  return res.Transaction;
}
const save = () => writeFileSync(record, JSON.stringify(all, null, 2) + "\n");

const done = await run(up, "upgraded");
const packageId = done.effects.changedObjects.find((o) => o.outputState === "PackageWrite")?.objectId;
if (!packageId) throw new Error("could not find the new package");
all[NETWORK].territory = { packageId, originalId: first, configId: t.configId, ...(t.bookId && { bookId: t.bookId }), places: t.places };
save();

if (!t.bookId) {
  const tx = new Transaction();
  tx.moveCall({ target: `${packageId}::orders::open_book`, arguments: [tx.object(adminCap)] });
  const opened = await run(tx, "opened the book of orders");
  const bookId = Object.entries(opened.objectTypes).find(([, type]) => type.endsWith("::orders::Book"))?.[0];
  if (!bookId) throw new Error("could not find the book");
  all[NETWORK].territory = { packageId, originalId: first, configId: t.configId, bookId, places: t.places };
  save();
}
console.log({ network: NETWORK, packageId, bookId: all[NETWORK].territory.bookId });

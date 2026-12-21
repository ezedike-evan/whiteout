// Publish the player-name contract (move/names) and record it in src/chain/deployments.json. Separate from
// tools/sui-publish.mjs, so names can be added without republishing the game's other contracts.
//
//   node tools/sui-publish-names.mjs                                     testnet
//   VITE_SUI_NETWORK=mainnet node tools/sui-publish-names.mjs --mainnet  mainnet
//
// Needs `sui` on the PATH (for compiling only) and about 0.05 SUI in the admin wallet.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK === "mainnet" && !process.argv.includes("--mainnet")) throw new Error("publishing to mainnet costs real SUI: add --mainnet");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "..", "move", "names");
const record = join(root, "src", "chain", "deployments.json");
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const admin = wallet("admin");

const all = JSON.parse(readFileSync(record, "utf8"));
if (!all[NETWORK]) throw new Error(`publish the game's contracts to ${NETWORK} first (tools/sui-publish.mjs)`);

execFileSync("sui", ["move", "build", "--path", pkg], { stdio: "inherit" });
const dir = join(pkg, "build", "whiteout_names", "bytecode_modules");
const modules = readdirSync(dir).filter((f) => f.endsWith(".mv")).map((f) => [...readFileSync(join(dir, f))]);

const tx = new Transaction();
tx.transferObjects([tx.publish({ modules, dependencies: ["0x1", "0x2"] })], admin.toSuiAddress());
const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true, objectTypes: true } });
if (res.$kind !== "Transaction") throw new Error(`publish failed: ${JSON.stringify(res.FailedTransaction.status)}`);
const done = res.Transaction;
await client.waitForTransaction({ digest: done.digest });

const namesPackageId = done.effects.changedObjects.find((o) => o.outputState === "PackageWrite")?.objectId;
const namesId = Object.entries(done.objectTypes).find(([, t]) => t.endsWith("::names::Registry"))?.[0];
if (!namesPackageId || !namesId) throw new Error("could not find the new objects");
all[NETWORK] = { ...all[NETWORK], namesPackageId, namesId };
writeFileSync(record, JSON.stringify(all, null, 2) + "\n");
console.log({ network: NETWORK, digest: done.digest, namesPackageId, namesId });

// Publish the Commander contract and record it in src/chain/deployments.json.
//
//   node tools/sui-publish.mjs                                     testnet, free recruiting opened, fee wallet topped up
//   VITE_SUI_NETWORK=mainnet node tools/sui-publish.mjs --mainnet  mainnet, free recruiting left closed
//
// Needs `sui` on the PATH (for compiling only; publishing goes through the SDK) and SUI in the admin wallet: about 1.6
// on testnet, of which about 1.1 is the publish itself and 0.5 goes to the fee wallet.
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
const collectionId = ofType("::commander::Collection");
const adminCap = ofType("::commander::AdminCap");
const publisher = ofType("::package::Publisher");
if (!packageId || !collectionId || !adminCap || !publisher) throw new Error("could not find the new objects in the publish result");

const all = JSON.parse(readFileSync(record, "utf8"));
all[NETWORK] = { packageId, collectionId };
writeFileSync(record, JSON.stringify(all, null, 2) + "\n");

// How a Commander shows in wallets and explorers. It lives in Sui's display registry (the shared object 0xd).
const type = `${packageId}::commander::Commander`;
const show = new Transaction();
const [display, cap] = show.moveCall({ target: "0x2::display_registry::new_with_publisher", typeArguments: [type], arguments: [show.object("0xd"), show.object(publisher)] });
for (const [name, value] of [
  ["name", "Yeti Commander #{number}"],
  ["description", "A Commander of the WHITEOUT expedition."],
  ["project_url", "https://yeti-whiteout.netlify.app/"],
]) show.moveCall({ target: "0x2::display_registry::set", typeArguments: [type], arguments: [display, cap, show.pure.string(name), show.pure.string(value)] });
show.moveCall({ target: "0x2::display_registry::share", typeArguments: [type], arguments: [display] });
show.transferObjects([cap], admin.toSuiAddress());
await run(show, "display set");

if (NETWORK === "testnet") {
  const open = new Transaction();
  open.moveCall({ target: `${packageId}::commander::set_free_recruiting`, arguments: [open.object(adminCap), open.object(collectionId), open.pure.bool(true)] });
  const [coin] = open.splitCoins(open.gas, [500_000_000]);
  open.transferObjects([coin], sponsor.toSuiAddress());
  await run(open, "opened free recruiting and funded the fee wallet");
}

console.log({ network: NETWORK, packageId, collectionId, adminCap, admin: admin.toSuiAddress(), sponsor: sponsor.toSuiAddress(), sponsorKeyFile: walletFile("sponsor") });

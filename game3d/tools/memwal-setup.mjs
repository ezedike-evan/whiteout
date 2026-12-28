// Make Jarvis's memory account on Walrus Memory (MemWal, testnet): a wallet of its own, the account, and a key for the server.
// Safe to run again: it only does what is missing. Values are kept in ~/.config/whiteout-deploy/testnet-memwal.json, not printed.
//
//   node tools/memwal-setup.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { addDelegateKey, createAccount, generateDelegateKey } from "@mysten-incubation/memwal/account";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK !== "testnet") throw new Error("this sets up the testnet account only");
const file = join(homedir(), ".config", "whiteout-deploy", "testnet-memwal.json");
const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const keep = () => writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
const { packageId, registryId, network } = await (await fetch("https://relayer.dev.memwal.ai/config")).json();
if (network !== "testnet") throw new Error("the memory service is not on testnet");
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const me = wallet("memwal");
if (!saved.accountId || !saved.key) {
  if (BigInt((await client.getBalance({ owner: me.toSuiAddress() })).balance.balance) < 100_000_000n) {
    const tx = new Transaction();
    tx.transferObjects([tx.splitCoins(tx.gas, [300_000_000])[0]], me.toSuiAddress());
    const r = await client.signAndExecuteTransaction({ transaction: tx, signer: wallet("admin") });
    if (r.$kind !== "Transaction") throw new Error("could not fund the memory wallet from the admin wallet");
    await client.waitForTransaction({ digest: r.Transaction.digest });
  }
  const on = { packageId, registryId, suiPrivateKey: me.getSecretKey(), suiNetwork: NETWORK, suiClient: client };
  if (!saved.accountId) {
    const a = await createAccount(on);
    saved.accountId = a.accountId;
    keep();
    await client.waitForTransaction({ digest: a.digest });
  }
  const d = await generateDelegateKey();
  await addDelegateKey({ ...on, accountId: saved.accountId, publicKey: d.publicKey, label: "whiteout server" });
  saved.key = d.privateKey;
  keep();
}
console.log("memory account", saved.accountId, "- key kept in", file);

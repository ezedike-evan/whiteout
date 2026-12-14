// The project's wallets for one network: "admin" publishes and owns the contract, "sponsor" only pays players' fees.
// Both live outside the repo, readable only by you.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";

export const NETWORK = process.env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet";
export const RPC = `https://fullnode.${NETWORK}.sui.io:443`;

export function walletFile(role = "admin") {
  return join(homedir(), ".config", "whiteout-deploy", role === "admin" ? `${NETWORK}.key` : `${NETWORK}-${role}.key`);
}

export function wallet(role = "admin") {
  const file = walletFile(role);
  if (!existsSync(file)) {
    mkdirSync(join(homedir(), ".config", "whiteout-deploy"), { recursive: true, mode: 0o700 });
    writeFileSync(file, Ed25519Keypair.generate().getSecretKey(), { mode: 0o600 });
  }
  return Ed25519Keypair.fromSecretKey(readFileSync(file, "utf8").trim());
}

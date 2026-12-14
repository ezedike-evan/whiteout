// Pays the network fee for a player's free Commander. It never signs anything a browser built: it takes only an address,
// builds the one allowed transaction itself (commander::recruit, once per address, enforced by the contract) and signs
// that as fee payer. The player's passkey then signs the same bytes. Used by the Netlify function and the dev server.
//
// The key here is a separate fee wallet with a little SUI and no rights over the contract.

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { isValidSuiAddress, toBase64 } from "@mysten/sui/utils";
import deployments from "../src/chain/deployments.json" with { type: "json" };

/** The most one recruit may cost the fee wallet, in MIST (0.02 SUI). */
const MAX_BUDGET = 20_000_000n;

export async function sponsorRecruit(address, { network, secretKey }) {
  const d = deployments[network];
  if (!d || !secretKey) return { status: 503, body: { error: "sponsor is off" } };
  if (typeof address !== "string" || !isValidSuiAddress(address)) return { status: 400, body: { error: "bad address" } };
  const key = Ed25519Keypair.fromSecretKey(secretKey);
  if (address === key.toSuiAddress()) return { status: 400, body: { error: "bad address" } };
  const client = new SuiGrpcClient({ network, baseUrl: `https://fullnode.${network}.sui.io:443` });
  const tx = new Transaction();
  tx.moveCall({ target: `${d.packageId}::commander::recruit`, arguments: [tx.object(d.collectionId), tx.object.random()] });
  tx.setSender(address);
  tx.setGasOwner(key.toSuiAddress());
  try {
    // No budget is set, so building simulates the call: an address that already has its Commander fails here, unsigned.
    const bytes = await tx.build({ client });
    if (BigInt(Transaction.from(bytes).getData().gasData.budget) > MAX_BUDGET) return { status: 409, body: { error: "too costly" } };
    const { signature } = await key.signTransaction(bytes);
    return { status: 200, body: { bytes: toBase64(bytes), signature } };
  } catch (e) {
    console.error("sponsor:", e.message);
    return { status: 409, body: { error: "cannot sponsor this" } };
  }
}

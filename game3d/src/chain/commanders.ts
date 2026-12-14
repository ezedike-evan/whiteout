// Accounts and Commanders on Sui. Loaded only when the player opens the Commander room, so the game itself never pays
// for the SDK. An account is a passkey (face, fingerprint or security key): the chain checks its signature directly, so
// there is no password, seed phrase or wallet app, and no server of ours ever holds a player's key.

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { BrowserPasskeyProvider, findCommonPublicKey, PasskeyKeypair } from "@mysten/sui/keypairs/passkey";
import { Transaction } from "@mysten/sui/transactions";
import { fromBase64, toBase64 } from "@mysten/sui/utils";
import { DEPLOYMENT, NETWORK, RPC, saveAccount, SPONSOR_URL, type Account } from "./config";

export interface Owned {
  number: number;
  power: number;
}

/** No sponsor, and the account has no SUI of its own to pay the network fee. */
export class NeedGas extends Error {
  override name = "NeedGas";
}

const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
/** Enough for one recruit when the player pays their own fee (in MIST; 1 SUI is 1e9). */
const OWN_GAS = 20_000_000n;

// The SDK asks for a separate device (a phone or key) by default; leaving the attachment unset also allows this device.
const provider = () => new BrowserPasskeyProvider("WHITEOUT", { authenticatorSelection: { authenticatorAttachment: undefined } });

const keypairOf = (a: Account) => new PasskeyKeypair(fromBase64(a.publicKey), provider(), a.credentialId ? fromBase64(a.credentialId) : undefined);

function remember(kp: PasskeyKeypair): Account {
  const id = kp.getCredentialId();
  const a: Account = { publicKey: toBase64(kp.getPublicKey().toRawBytes()), credentialId: id && toBase64(id), address: kp.getPublicKey().toSuiAddress() };
  saveAccount(a);
  return a;
}

/** Make a new passkey, and only remember it once a signature from it has checked out against its address. */
export async function createAccount(): Promise<Account> {
  const kp = await PasskeyKeypair.getPasskeyInstance(provider());
  const hello = new TextEncoder().encode("WHITEOUT: this is my account");
  const { signature } = await kp.signPersonalMessage(hello);
  if (!(await kp.getPublicKey().verifyPersonalMessage(hello, signature))) throw new Error("That passkey could not be checked. Try again.");
  return remember(kp);
}

/** A passkey does not hand out its public key again, so two signatures are used to work out which one it is. */
export async function recoverAccount(): Promise<Account> {
  const p = provider();
  const ask = (n: number) => PasskeyKeypair.signAndRecover(p, new TextEncoder().encode(`WHITEOUT: find my account ${n}`));
  const pk = findCommonPublicKey(await ask(1), await ask(2));
  return remember(new PasskeyKeypair(pk.toRawBytes(), p));
}

/** The Commanders this address owns, lowest number first. The chain is the truth; anything cached only copies it. */
export async function owned(address: string): Promise<Owned[]> {
  if (!DEPLOYMENT) return [];
  const { objects } = await client.listOwnedObjects({ owner: address, type: `${DEPLOYMENT.packageId}::commander::Commander`, include: { json: true } });
  return objects
    .map((o) => ({ number: Number(o.json?.number), power: Number(o.json?.power) }))
    .filter((c) => Number.isInteger(c.number) && Number.isInteger(c.power))
    .sort((a, b) => a.number - b.number);
}

/** Whether the contract is giving Commanders away. The admin turns this on and off; on mainnet it starts off. */
export async function recruitOpen(): Promise<boolean> {
  if (!DEPLOYMENT) return false;
  const { object } = await client.getObject({ objectId: DEPLOYMENT.collectionId, include: { json: true } });
  return object.json?.free_recruiting === true;
}

const target = () => `${DEPLOYMENT!.packageId}::commander::recruit`;

/** Never sign a server's bytes blind: they must be exactly one recruit call, sent by this account. */
function checkSponsored(bytes: Uint8Array, address: string) {
  const d = Transaction.from(bytes).getData();
  const call = d.commands.length === 1 ? d.commands[0].MoveCall : undefined;
  if (d.sender !== address || !call || `${call.package}::${call.module}::${call.function}` !== target() || d.gasData.owner === address) {
    throw new Error("The server sent an unexpected request. Nothing was signed.");
  }
}

async function sponsored(address: string): Promise<{ bytes: Uint8Array; signature: string } | null> {
  const res = await fetch(SPONSOR_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) }).catch(() => null);
  if (!res?.ok || !res.headers.get("content-type")?.includes("json")) return null;
  const body = await res.json();
  return { bytes: fromBase64(body.bytes), signature: body.signature };
}

/** Recruit this account's free Commander. The sponsor pays the fee if it can; otherwise the account does. */
export async function recruitCommander(a: Account): Promise<Owned[]> {
  if (!DEPLOYMENT) throw new Error("Commanders are not open yet.");
  const kp = keypairOf(a);
  const help = await sponsored(a.address);
  let result;
  if (help) {
    checkSponsored(help.bytes, a.address);
    const { signature } = await kp.signTransaction(help.bytes);
    result = await client.executeTransaction({ transaction: help.bytes, signatures: [signature, help.signature] });
  } else {
    const { balance } = await client.getBalance({ owner: a.address });
    if (BigInt(balance.balance) < OWN_GAS) throw new NeedGas("no gas");
    const tx = new Transaction();
    tx.moveCall({ target: target(), arguments: [tx.object(DEPLOYMENT.collectionId), tx.object.random()] });
    result = await kp.signAndExecuteTransaction({ transaction: tx, client });
  }
  if (result.$kind !== "Transaction") throw new Error("The network turned that down. Try again in a moment.");
  await client.waitForTransaction({ digest: result.Transaction.digest });
  return owned(a.address);
}

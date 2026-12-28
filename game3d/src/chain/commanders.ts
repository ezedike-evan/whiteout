// Accounts and Commanders on Sui. Loaded only when the player opens the Commander room, so the game itself never pays
// for the SDK. An account is a passkey (face, fingerprint or security key): the chain checks its signature directly, so
// there is no password, seed phrase or wallet app, and no server of ours ever holds a player's key.

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { BrowserPasskeyProvider, findCommonPublicKey, PasskeyKeypair } from "@mysten/sui/keypairs/passkey";
import { Transaction } from "@mysten/sui/transactions";
import { fromBase64, toBase64 } from "@mysten/sui/utils";
import { API, DEPLOYMENT, NETWORK, RPC, saveAccount, type Account } from "./config";

export interface Owned {
  number: number;
  power: number;
}

/** No sponsor, and the account has no SUI of its own to pay the network fee. */
export class NeedGas extends Error {
  override name = "NeedGas";
}

export const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
/** Enough for one recruit when the player pays their own fee (in MIST; 1 SUI is 1e9). */
const OWN_GAS = 20_000_000n;

// The SDK asks for a separate device (a phone or key) by default; leaving the attachment unset also allows this device.
const provider = () => new BrowserPasskeyProvider("WHITEOUT", { authenticatorSelection: { authenticatorAttachment: undefined } });

const keypairOf = (a: Account) => new PasskeyKeypair(fromBase64(a.publicKey), provider(), a.credentialId ? fromBase64(a.credentialId) : undefined);

/** Sign a plain note with the account's passkey. It moves nothing. */
export const signNote = async (a: Account, note: Uint8Array) => (await keypairOf(a).signPersonalMessage(note)).signature;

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

const inPackage = (name: string) => `${DEPLOYMENT!.packageId}::${name}`;

/** A transaction the server prepared and will pay the fee for. */
export interface Sponsored {
  bytes: string;
  signature: string;
}

/** Ask a server route. `error` is the server's own sentence when it says no; status 0 means no server answered. */
export async function ask<T>(route: string, body?: unknown): Promise<{ status: number; data?: T; error?: string }> {
  const res = await fetch(`${API}/${route}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res?.headers.get("content-type")?.includes("json")) return { status: 0 };
  const data = await res.json();
  return res.ok ? { status: res.status, data } : { status: res.status, error: String(data.error ?? "") };
}

/**
 * Sign a server's transaction with the player's passkey and send it. Never blind: every command must be a call to one of
 * `allowed` (names in `packageId`, or full `package::module::function`), sent by this account, with somebody else paying the fee (so nothing of the player's can be spent on it).
 */
export async function sendSponsored(a: Account, help: Sponsored, allowed: string[], packageId = DEPLOYMENT?.packageId) {
  const bytes = fromBase64(help.bytes);
  const d = Transaction.from(bytes).getData();
  const names = allowed.map((f) => (f.startsWith("0x") ? f : `${packageId}::${f}`));
  const known = d.commands.length > 0 && d.commands.every((c) => !!c.MoveCall && names.includes(`${c.MoveCall.package}::${c.MoveCall.module}::${c.MoveCall.function}`));
  if (d.sender !== a.address || !known || d.gasData.owner === a.address) {
    throw new Error("The server sent an unexpected request. Nothing was signed.");
  }
  const { signature } = await keypairOf(a).signTransaction(bytes);
  await finish(await client.executeTransaction({ transaction: bytes, signatures: [signature, help.signature] }));
}

async function finish(result: { $kind: string; Transaction?: { digest: string } }) {
  if (!result.Transaction) throw new Error("The network turned that down. Try again in a moment.");
  await client.waitForTransaction({ digest: result.Transaction.digest });
}

/** Recruit this account's free Commander. The sponsor pays the fee if it can; otherwise the account does. */
export async function recruitCommander(a: Account): Promise<Owned[]> {
  if (!DEPLOYMENT) throw new Error("Commanders are not open yet.");
  const help = await ask<Sponsored>("sponsor", { address: a.address });
  if (help.data) await sendSponsored(a, help.data, ["commander::recruit"]);
  else {
    const { balance } = await client.getBalance({ owner: a.address });
    if (BigInt(balance.balance) < OWN_GAS) throw new NeedGas("no gas");
    const tx = new Transaction();
    tx.moveCall({ target: inPackage("commander::recruit"), arguments: [tx.object(DEPLOYMENT.collectionId), tx.object.random()] });
    await finish(await keypairOf(a).signAndExecuteTransaction({ transaction: tx, client }));
  }
  return owned(a.address);
}

/** The price of a Commander by card, in US cents, or null while buying is not set up. */
export async function cardPrice(): Promise<number | null> {
  return (await ask<{ cents: number | null }>("checkout")).data?.cents ?? null;
}

/** Start a card payment; returns the payment page to go to. */
export async function buyByCard(a: Account): Promise<string> {
  const r = await ask<{ url: string }>("checkout", { address: a.address });
  if (!r.data) throw new Error(r.error || "The payment service did not answer.");
  return r.data.url;
}

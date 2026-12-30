// The game's few server jobs, all under /api. The same handler runs as a Netlify function and on the dev server.
//
//   POST /api/sponsor          pay the fee for a player's free Commander
//   POST /api/name             pay the fee for a player's first name, or a change 30 days or more later
//   POST /api/record           replay a fight from its inputs, sign the result, pay the fee to put it on record
//   POST /api/save             pay the fee to back up a player's base on their Lofi
//   POST /api/territory        pay the fee for a Base, training, marching, garrison and clan actions (server/territory.ts)
//   POST /api/territory/fight  replay a fight for a named place and sign who won and who died
//   POST /api/jarvis           ask the adviser (server/jarvis.ts); GET says whether he is awake
//   POST /api/discord          a command from Discord (server/discord.ts); /link and /linked tie it to a player
//   POST /api/discord/heard    someone wrote to @Jarvis (sent by server/listen.mjs)
//   POST /api/discord/clan     the channel of the player's clan, made if there is none (server/rooms.ts)
//   GET  /api/checkout         is buying open, and at what price
//   POST /api/checkout         start a card payment for a Commander (Stripe Checkout)
//   POST /api/stripe-webhook   Stripe says it was paid: mint the Commander to the buyer
//
// Two rules hold everywhere: it never signs a transaction a browser built (it builds each one itself from checked
// values), and a result it signs is one it worked out, not one it was told.
//
// Environment: SUI_SPONSOR_KEY (fee wallet: pays fees, signs results, may mint paid Commanders, and is
// the agent that players name in standing orders; no other rights),
// VITE_SUI_NETWORK, and for card payments STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_CENTS.

import { createHmac, timingSafeEqual } from "node:crypto";
import { bcs } from "@mysten/sui/bcs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { isValidSuiAddress, toBase64 } from "@mysten/sui/utils";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import deployments from "../src/chain/deployments.json";
import { NAME_RULE, NAME_WAIT_MS } from "../src/chain/nameRules";
import { yetiMessage, yetisOf } from "../src/chain/yetis";
import { caveSpec } from "../src/sim/CaveSpec";
import { buffsOf, yetiPower, type YetiProof } from "../src/sim/Commander";
import { decode, FRAME, MAX_TICKS, replay, RULES, validSetup, type RunSetup } from "../src/sim/Replay";
import { discord, heard, link, linked } from "./discord";
import { discordOpen } from "./discordApi";
import { jarvis, jarvisOpen, wake } from "./jarvis";
import { clanRoom } from "./rooms";
import { noStore, type Host } from "./store";
import { credit, siege, territory, type TerritoryBody } from "./territory";

type Env = Record<string, string | undefined>;
type Network = "testnet" | "mainnet";
export interface Deployment {
  territory?: { packageId: string; originalId?: string; configId: string; bookId?: string; places: Record<string, string> };
  packageId: string;
  collectionId: string;
  recordsId: string;
  namesPackageId?: string;
  namesId?: string;
}

/** The most one sponsored action may cost the fee wallet, in MIST (0.05 SUI). */
const MAX_BUDGET = 50_000_000n;
const MAX_SAVE = 2048;

const networkOf = (env: Env): Network => (env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet");
export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const fail = (status: number, error: string) => json(status, { error });

export function setup(env: Env) {
  const network = networkOf(env);
  const d = (deployments as Record<Network, Deployment | null>)[network];
  if (!d || !env.SUI_SPONSOR_KEY) return null;
  const key = Ed25519Keypair.fromSecretKey(env.SUI_SPONSOR_KEY);
  const client = new SuiGrpcClient({ network, baseUrl: `https://fullnode.${network}.sui.io:443` });
  return { d, key, client };
}
export type Ctx = NonNullable<ReturnType<typeof setup>>;

/** Finish a transaction as fee payer and hand it to the player to sign. */
export async function sponsor({ key, client }: Ctx, tx: Transaction, player: string) {
  tx.setSender(player);
  tx.setGasOwner(key.toSuiAddress());
  // No budget is set, so building simulates the call: one the chain would refuse fails here, unsigned.
  const bytes = await tx.build({ client });
  if (BigInt(Transaction.from(bytes).getData().gasData.budget ?? 0) > MAX_BUDGET) throw new Error("too costly");
  const { signature } = await key.signTransaction(bytes);
  return { bytes: toBase64(bytes), signature };
}

export const owned = async ({ client, d }: Ctx, owner: string, type: string) =>
  (await client.listOwnedObjects({ owner, type: `${d.packageId}::${type}`, include: { json: true } })).objects;

async function recruit(c: Ctx, address: string) {
  const tx = new Transaction();
  tx.moveCall({ target: `${c.d.packageId}::commander::recruit`, arguments: [tx.object(c.d.collectionId), tx.object.random()] });
  return json(200, await sponsor(c, tx, address));
}

async function setName(c: Ctx, address: string, name: unknown) {
  const { namesPackageId, namesId } = c.d;
  if (!namesPackageId || !namesId) return fail(503, "names are not open yet");
  if (typeof name !== "string" || !NAME_RULE.test(name)) return fail(400, "bad name");
  const [profile] = (await c.client.listOwnedObjects({ owner: address, type: `${namesPackageId}::names::Profile`, include: { json: true } })).objects;
  // The contract refuses this too; asking first gives the player a plain answer.
  if (profile && Date.now() < Number(profile.json?.changed_ms) + NAME_WAIT_MS) return fail(409, "too soon");
  const tx = new Transaction();
  tx.moveCall({
    target: `${namesPackageId}::names::${profile ? "rename" : "claim"}`,
    arguments: [tx.object(namesId), ...(profile ? [tx.object(profile.objectId)] : []), tx.pure.vector("u8", [...new TextEncoder().encode(name)]), tx.object.clock()],
  });
  try {
    return json(200, await sponsor(c, tx, address));
  } catch (e) {
    // The contract's abort codes: 1 not an allowed name, 2 taken, 3 too soon.
    const code = /abort code:? (\d)|, (\d)\) in command/i.exec(String((e as Error).message));
    const why = { 1: "bad name", 2: "taken", 3: "too soon" }[Number(code?.[1] ?? code?.[2])];
    if (!why) throw e;
    return fail(409, why);
  }
}

export interface RunBody {
  rules: number;
  setup: RunSetup;
  inputs: string;
}

const bytesOf = (save: unknown) => [...new TextEncoder().encode(typeof save === "string" ? save : "")];

async function backUp(c: Ctx, address: string, save: unknown) {
  const bytes = bytesOf(save);
  if (bytes.length > MAX_SAVE) return fail(400, "save too big");
  const [lofi] = await owned(c, address, "expedition::Lofi");
  if (!lofi) return fail(409, "put a fight on record first");
  const tx = new Transaction();
  tx.moveCall({ target: `${c.d.packageId}::expedition::set_save`, arguments: [tx.object(lofi.objectId), tx.pure.vector("u8", bytes)] });
  return json(200, await sponsor(c, tx, address));
}

/** Does a Mystic Yeti, held by a wallet that agreed to lead this account, give this power? Read from mainnet, now. */
export async function yetiGives(player: string, proof: YetiProof | undefined, power: number) {
  if (!proof || typeof proof.signature !== "string" || !isValidSuiAddress(proof.wallet ?? "")) return false;
  const mainnet = new SuiGrpcClient({ network: "mainnet", baseUrl: "https://fullnode.mainnet.sui.io:443" });
  try {
    await verifyPersonalMessageSignature(yetiMessage(player), proof.signature, { address: proof.wallet, client: mainnet });
  } catch {
    return false;
  }
  const yeti = (await yetisOf(mainnet, proof.wallet)).find((y) => y.id === proof.id);
  return !!yeti && yetiPower(yeti.number) === power;
}

async function record(c: Ctx, address: string, run: RunBody, save: unknown, yeti?: YetiProof) {
  if (!run || run.rules !== RULES) return fail(409, "that fight was played on an older version of the game");
  if (!validSetup(run.setup) || typeof run.inputs !== "string" || run.inputs.length > MAX_TICKS * FRAME * 2) return fail(400, "bad run");
  const saveBytes = bytesOf(save);
  if (saveBytes.length > MAX_SAVE) return fail(400, "save too big");
  if (run.setup.garrison) return fail(400, "bad run");
  // A power in the fight must come from a Commander this player really owns.
  if (run.setup.power !== null) {
    const mine = await owned(c, address, "commander::Commander");
    if (!mine.some((o) => Number(o.json?.power) === run.setup.power) && !(await yetiGives(address, yeti, run.setup.power))) return fail(409, "no Commander with that power on this account");
  }
  const bytes = decode(run.inputs);
  const out = replay(run.setup, bytes);
  if (out.result === "unfinished") return fail(409, "replaying the fight did not reach a result");

  const won = out.result === "won";
  const loot = won ? Math.round(caveSpec(run.setup.tier).loot * buffsOf(run.setup.power).lootMul) : 0;
  // The fight's fingerprint: what was set up and the steps that decided it, so padding cannot make a second copy.
  const s = run.setup;
  const head = new TextEncoder().encode(`${RULES}:${s.seed}:${s.tier}:${s.soldiers}:${s.level}:${s.power}:`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...head, ...bytes.subarray(0, out.ticks * FRAME)])));

  const { object } = await c.client.getObject({ objectId: c.d.recordsId, include: { json: true } });
  const domain = Uint8Array.from(atob(String(object.json?.domain ?? "")), (ch) => ch.charCodeAt(0));
  const message = new Uint8Array(
    [
      bcs.vector(bcs.u8()).serialize(domain),
      bcs.Address.serialize(address),
      bcs.vector(bcs.u8()).serialize(hash),
      bcs.u8().serialize(s.tier),
      bcs.bool().serialize(won),
      bcs.u64().serialize(out.kills),
      bcs.u64().serialize(loot),
      bcs.u64().serialize(out.seconds),
    ].flatMap((x) => [...x.toBytes()]),
  );
  const proof = await c.key.sign(message);

  const [lofi] = await owned(c, address, "expedition::Lofi");
  const [jarvis] = await owned(c, address, "expedition::Jarvis");
  const tx = new Transaction();
  const first = !lofi || !jarvis;
  tx.moveCall({
    target: `${c.d.packageId}::expedition::${first ? "record_first_run" : "record_run"}`,
    arguments: [
      tx.object(c.d.recordsId),
      ...(first ? [] : [tx.object(lofi.objectId), tx.object(jarvis.objectId)]),
      tx.pure.vector("u8", [...hash]),
      tx.pure.u8(s.tier),
      tx.pure.bool(won),
      tx.pure.u64(out.kills),
      tx.pure.u64(loot),
      tx.pure.u64(out.seconds),
      tx.pure.vector("u8", [...proof]),
      tx.pure.vector("u8", saveBytes),
    ],
  });
  // Loot from a won cave also goes into the player's Base, under the same fingerprint.
  if (won) await credit(c, tx, address, hash, s.tier, loot);
  return json(200, { ...(await sponsor(c, tx, address)), checked: { result: out.result, kills: out.kills, seconds: out.seconds, loot } });
}

// ------------------------------------------------------------------ card payments

const price = (env: Env) => {
  const cents = Number(env.STRIPE_PRICE_CENTS);
  return env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && Number.isInteger(cents) && cents >= 50 ? cents : null;
};

async function checkout(env: Env, address: string, origin: string) {
  const cents = price(env);
  if (!cents || !setup(env)) return fail(503, "buying is not open");
  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": "WHITEOUT Yeti Commander",
    "metadata[address]": address,
    success_url: `${origin}/?map&bought`,
    cancel_url: `${origin}/?map`,
  });
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const body = (await res.json()) as { url?: string; error?: { message?: string } };
  if (!res.ok || !body.url) {
    console.error("stripe:", body.error?.message ?? res.status);
    return fail(502, "the payment service did not answer");
  }
  return json(200, { url: body.url });
}

/** Stripe's scheme: HMAC-SHA256 of "<time>.<body>" with the endpoint's secret, no older than five minutes. */
export function signedByStripe(body: string, header: string | null, secret: string, now = Date.now()): boolean {
  const parts = (header ?? "").split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${body}`).digest();
  return parts.some(([k, v]) => {
    if (k !== "v1") return false;
    const got = Buffer.from(v ?? "", "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

async function webhook(env: Env, body: string, header: string | null) {
  if (!env.STRIPE_WEBHOOK_SECRET || !signedByStripe(body, header, env.STRIPE_WEBHOOK_SECRET)) return fail(400, "bad signature");
  const event = JSON.parse(body);
  const session = event?.data?.object;
  const done = event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded";
  if (!done || session?.payment_status !== "paid") return json(200, { ignored: true });
  const address = session.metadata?.address;
  if (typeof address !== "string" || !isValidSuiAddress(address)) return json(200, { ignored: true });
  const c = setup(env);
  if (!c) return fail(500, "cannot mint yet"); // Stripe will send it again.

  const [cap] = await owned(c, c.key.toSuiAddress(), "commander::MinterCap");
  if (!cap) return fail(500, "no right to mint");
  const tx = new Transaction();
  tx.moveCall({
    target: `${c.d.packageId}::commander::recruit_paid`,
    arguments: [tx.object(cap.objectId), tx.object(c.d.collectionId), tx.pure.vector("u8", [...new TextEncoder().encode(session.id)]), tx.pure.address(address), tx.object.random()],
  });
  try {
    const r = await c.client.signAndExecuteTransaction({ transaction: tx, signer: c.key });
    if (r.$kind !== "Transaction") throw new Error(JSON.stringify(r.FailedTransaction.status));
    await c.client.waitForTransaction({ digest: r.Transaction.digest });
    return json(200, { minted: r.Transaction.digest });
  } catch (e) {
    const why = String((e as Error).message);
    // Abort 3 in recruit_paid: this order was already minted. Say so, so Stripe stops sending it.
    if (/recruit_paid/.test(why) && /abort code:? 3\b|, 3\)/i.test(why)) return json(200, { already: true });
    console.error("mint:", why);
    return fail(500, "mint failed");
  }
}

// ------------------------------------------------------------------ routing

export async function handle(req: Request, env: Env, host: Host = noStore): Promise<Response> {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\//, "");
  try {
    if (route === "checkout" && req.method === "GET") return json(200, { cents: setup(env) ? price(env) : null });
    if (route === "jarvis" && req.method === "GET") {
      const open = !!setup(env) && jarvisOpen(env);
      if (open && new URL(req.url).searchParams.has("wake")) await wake(env);
      return json(200, { open, discord: open && discordOpen(env) });
    }
    if (req.method !== "POST") return fail(405, "POST only");
    const text = await req.text();
    if (text.length > MAX_TICKS * FRAME * 2 + 4096) return fail(413, "too big");
    if (route === "discord") return await discord(env, host, setup(env), url.origin, text, req.headers);
    if (route === "discord/heard") return await heard(env, host, setup(env), url.origin, text, req.headers);
    if (route === "stripe-webhook") return await webhook(env, text, req.headers.get("stripe-signature"));

    let body: { address?: unknown; run?: RunBody; save?: unknown; yeti?: YetiProof; name?: unknown } & TerritoryBody;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(400, "bad request");
    }
    const address = body.address;
    if (typeof address !== "string" || !isValidSuiAddress(address)) return fail(400, "bad address");
    if (route === "checkout") return await checkout(env, address, url.origin);

    const c = setup(env);
    if (!c) return fail(503, "sponsor is off");
    if (address === c.key.toSuiAddress()) return fail(400, "bad address");
    if (route === "sponsor") return await recruit(c, address);
    if (route === "name") return await setName(c, address, body.name);
    if (route === "record") return await record(c, address, body.run as RunBody, body.save, body.yeti);
    if (route === "save") return await backUp(c, address, body.save);
    if (route === "jarvis") return await jarvis(c, env, address, body as Parameters<typeof jarvis>[3]);
    if (route === "discord/link") return await link(c, env, host, address, body);
    if (route === "discord/linked") return await linked(c, env, host, address, body);
    if (route === "discord/clan") return await clanRoom(c, env, host, address, (body as { clan?: unknown }).clan);
    if (route === "territory") return await territory(c, address, body);
    if (route === "territory/fight") return await siege(c, address, body.run as RunBody, body.place, body.yeti);
    return fail(404, "no such thing");
  } catch (e) {
    console.error(route, (e as Error).message);
    // From Jarvis a 409 means "no base yet", and this is not that: his look at the chain failed.
    if (route === "jarvis") return fail(502, "Jarvis could not look at the chain");
    return fail(409, "the chain turned that down");
  }
}

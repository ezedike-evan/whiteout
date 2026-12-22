// The territory contract as the map sees it: the three places, the player's base, and the actions on them. Loaded only
// after the map is up, so it never delays the drive.

import { bcs } from "@mysten/sui/bcs";
import { Transaction } from "@mysten/sui/transactions";
import { ask, client, sendSponsored, type Sponsored } from "./commanders";
import { DEPLOYMENT, type Account } from "./config";
import type { PlaceKey } from "../map/places/sites";
import type { SiegeRun } from "./siege";
import { NAME_RULE } from "./nameRules";
import type { YetiProof } from "../sim/Commander";

const T = DEPLOYMENT?.territory;
/** Reads need a sender; nothing is signed or sent. */
const NOBODY = `0x${"0".repeat(64)}`;

export interface PlaceState {
  key: PlaceKey;
  id: string;
  holder: string | null;
  /** The holder's chosen name and clan, for the sign. */
  holderName: string | null;
  holderClan: string | null;
  clanName: string | null;
  march: { attacker: string; force: number[]; expiresAt: number } | null;
  marches: number;
  rate: number;
  /** archers, melee, brutes, cleaners */
  garrison: number[];
}

export interface BaseState {
  id: string;
  clan: string | null;
  troops: number[];
  /** gold, cash, gems, water, lumber, sand */
  resources: number[];
  training: { kind: number; count: number; readyAt: number } | null;
}

export const open = () => !!T;

async function json(id: string) {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  return object.json as Record<string, any>;
}

async function view(fn: string, args: (tx: Transaction) => Parameters<Transaction["moveCall"]>[0]["arguments"]) {
  const tx = new Transaction();
  tx.setSender(NOBODY);
  tx.moveCall({ target: `${T!.packageId}::${fn}`, arguments: args(tx) });
  const res = await client.simulateTransaction({ transaction: tx, include: { commandResults: true }, checksEnabled: false });
  const out = res.commandResults?.[0]?.returnValues?.[0]?.bcs;
  if (!out) throw new Error("the chain did not answer");
  return out;
}

const counts = (bytes: Uint8Array) => bcs.vector(bcs.u64()).parse(bytes).map(Number);

async function baseId(address: string) {
  return bcs.option(bcs.Address).parse(await view("base::base_of", (tx) => [tx.object(T!.configId), tx.pure.address(address)]));
}

export async function readBase(address: string): Promise<BaseState | null> {
  const id = await baseId(address);
  if (!id) return null;
  const [o, troops] = await Promise.all([json(id), view("base::troops_home", (tx) => [tx.object(id)])]);
  const resources = [0, 0, 0, 0, 0, 0];
  for (const e of o.resources?.contents ?? []) resources[Number(e.key)] = Number(e.value);
  const t = o.training;
  return { id, clan: o.clan ?? null, troops: counts(troops), resources, training: t ? { kind: Number(t.kind), count: Number(t.count), readyAt: Number(t.ready_at) } : null };
}

async function nameOf(owner: string) {
  if (!DEPLOYMENT?.namesPackageId) return null;
  const { objects } = await client.listOwnedObjects({ owner, type: `${DEPLOYMENT.namesPackageId}::names::Profile`, include: { json: true } });
  const name = objects[0]?.json?.name;
  return typeof name === "string" && NAME_RULE.test(name) ? name : null;
}

export async function readPlace(key: PlaceKey): Promise<PlaceState> {
  const id = T!.places[key];
  const [o, garrison] = await Promise.all([json(id), view("location::garrison", (tx) => [tx.object(id)])]);
  const holder: string | null = o.holder ?? null;
  let holderName: string | null = null;
  let holderClan: string | null = null;
  let clanName: string | null = null;
  if (holder) {
    holderName = await nameOf(holder).catch(() => null);
    const base = await baseId(holder);
    holderClan = base ? ((await json(base)).clan ?? null) : null;
    if (holderClan) clanName = String((await json(holderClan)).name ?? "") || null;
  }
  const m = o.march;
  return {
    key,
    id,
    holder,
    holderName,
    holderClan,
    clanName,
    march: m ? { attacker: m.attacker, force: m.force.map(Number), expiresAt: Number(m.expires_at) } : null,
    marches: Number(o.marches),
    rate: Number(o.rate),
    garrison: counts(garrison),
  };
}

async function send(a: Account, route: string, body: object, calls: string[]) {
  const r = await ask<Sponsored>(route, { address: a.address, ...body });
  if (!r.data) throw new Error(r.status === 503 ? "territory is not switched on for this site yet." : r.error || "the game's server is not answering.");
  await sendSponsored(a, r.data, calls, T!.packageId);
}

const CALLS = {
  create: "base::create",
  train: "base::start_training",
  collect: "base::collect",
  march: "location::march",
  reinforce: "location::reinforce",
  withdraw: "location::withdraw",
  claim: "location::claim",
  expire: "location::expire",
  "clan-create": "clan::create",
  "clan-invite": "clan::invite",
  "clan-join": "clan::join",
  "clan-leave": "clan::leave",
  "clan-send": "clan::send_troops",
} as const;

/** Do one thing with the base or a place; the server builds it, the passkey signs it. */
export function act(a: Account, action: keyof typeof CALLS, body: { place?: string; force?: number[]; kind?: number; count?: number; name?: string; clan?: string; to?: string } = {}) {
  return send(a, "territory", { action, ...body }, [CALLS[action]]);
}

/** The server replays the fight, signs who won and who died, and the passkey puts it on chain. */
export function report(a: Account, s: SiegeRun, yeti?: YetiProof) {
  return send(a, "territory/fight", { place: s.place, run: s.run, yeti }, ["location::settle_unheld", "location::settle_held"]);
}

export interface ClanState {
  id: string;
  name: string;
  leader: string;
  /** Address and chosen name, if any. */
  members: { address: string; name: string | null }[];
  invited: string[];
}

export async function readClan(id: string): Promise<ClanState> {
  const o = await json(id);
  const members: string[] = (o.members?.contents ?? []).map(String);
  return {
    id,
    name: String(o.name ?? ""),
    leader: String(o.leader),
    members: await Promise.all(members.map(async (address) => ({ address, name: await nameOf(address).catch(() => null) }))),
    invited: (o.invited?.contents ?? []).map(String),
  };
}

/** A name or an address, as an address. Names are looked up in the names contract. */
export async function resolve(who: string): Promise<string | null> {
  const w = who.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(w)) return w.toLowerCase();
  if (!DEPLOYMENT?.namesId || !NAME_RULE.test(w)) return null;
  const reg = await json(DEPLOYMENT.namesId);
  const table = reg.taken?.id as string | undefined;
  if (!table) return null;
  try {
    const { dynamicField } = await client.getDynamicField({ parentId: table, name: { type: "0x1::string::String", bcs: bcs.string().serialize(w).toBytes() } });
    return bcs.Address.parse(dynamicField.value.bcs);
  } catch {
    return null;
  }
}

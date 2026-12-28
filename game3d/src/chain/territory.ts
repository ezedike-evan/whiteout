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
  /** The machine, 1 to 5, and the place's quality in percent counting the specialists at work. */
  level: number;
  quality: number;
  /** Warriors on the walls, by kind (0 to 12). */
  garrison: number[];
  /** Workers at the place by role: gatherers, gatherers, specialists. */
  staff: number[];
  /** Gathered and not yet claimed. */
  pending: number;
}

export interface BaseState {
  id: string;
  clan: string | null;
  troops: number[];
  /** Amount by resource number (0 gold, 1 cash, 2 gems, 3 water, 4 lumber, 5 sand, 16 and up for the rest). */
  resources: Record<number, number>;
  /** Warriors at home by kind 0 to 12; workers at home by kind number (16 and up). */
  workers: Record<number, number>;
  training: { kind: number; count: number; readyAt: number } | null;
}

export const open = () => !!T;

async function json(id: string) {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  return object.json as Record<string, any>;
}

export async function view(fn: string, args: (tx: Transaction) => Parameters<Transaction["moveCall"]>[0]["arguments"]) {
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
  const resources: Record<number, number> = {};
  for (const e of o.resources?.contents ?? []) resources[Number(e.key)] = Number(e.value);
  // Workers are dynamic fields keyed by their kind number; read each kind the player could own.
  const workers: Record<number, number> = {};
  const fields = await client.listDynamicFields({ parentId: id, limit: 100 });
  await Promise.all(
    fields.dynamicFields.map(async (f) => {
      const kind = f.name.bcs.length === 1 ? f.name.bcs[0] : -1;
      if (kind < 16 || !f.childId) return;
      const stack = await json(f.childId);
      workers[kind] = Number(stack.count ?? 0);
    }),
  );
  const t = o.training;
  return { workers, id, clan: o.clan ?? null, troops: counts(troops), resources, training: t ? { kind: Number(t.kind), count: Number(t.count), readyAt: Number(t.ready_at) } : null };
}

async function nameOf(owner: string) {
  if (!DEPLOYMENT?.namesPackageId) return null;
  const { objects } = await client.listOwnedObjects({ owner, type: `${DEPLOYMENT.namesPackageId}::names::Profile`, include: { json: true } });
  const name = objects[0]?.json?.name;
  return typeof name === "string" && NAME_RULE.test(name) ? name : null;
}

/** Who holds each place, in one batch of reads: for the pins on the world map. */
export async function readHolders(): Promise<Record<string, string | null>> {
  const entries = Object.entries(T!.places);
  const out: Record<string, string | null> = {};
  for (let i = 0; i < entries.length; i += 50) {
    const chunk = entries.slice(i, i + 50);
    const { objects } = await client.getObjects({ objectIds: chunk.map(([, id]) => id), include: { json: true } });
    objects.forEach((o, k) => {
      const holder = o instanceof Error ? null : (o.json as Record<string, any> | null)?.holder;
      out[chunk[k][0]] = typeof holder === "string" ? holder : null;
    });
  }
  return out;
}

/** Every place held by one of `who` (a player and their clanmates), read in full: for Jarvis's report. */
export async function readHeldBy(who: string[], also: string[] = []): Promise<PlaceState[]> {
  const holders = await readHolders();
  const keys = Object.entries(holders).filter(([k, h]) => (h && who.includes(h)) || also.includes(k)).map(([k]) => k).slice(0, 24);
  return Promise.all(keys.map((k) => readPlace(k)));
}

export async function readPlace(key: PlaceKey): Promise<PlaceState> {
  const id = T!.places[key];
  const [o, garrison, staff, pending] = await Promise.all([
    json(id),
    view("location::garrison", (tx) => [tx.object(id)]),
    view("location::staff", (tx) => [tx.object(id)]),
    view("location::pending", (tx) => [tx.object(id), tx.object.clock()]),
  ]);
  const crew = counts(staff);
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
    level: Number(o.level),
    quality: Math.min(200, Number(o.quality) + 2 * crew[2]),
    garrison: counts(garrison),
    staff: crew,
    pending: Number(bcs.u64().parse(pending)),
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
  assign: "location::assign",
  recall: "location::recall",
  upgrade: "location::upgrade",
  withdraw: "location::withdraw",
  claim: "location::claim",
  expire: "location::expire",
  "clan-create": "clan::create",
  "clan-invite": "clan::invite",
  "clan-join": "clan::join",
  "clan-leave": "clan::leave",
  "clan-send": "clan::send_troops",
  "orders-give": "orders::give",
  "orders-end": "orders::end",
} as const;

/** Do one thing with the base or a place; the server builds it, the passkey signs it. */
export function act(a: Account, action: keyof typeof CALLS, body: { place?: string; force?: number[]; kind?: number; role?: number; count?: number; name?: string; clan?: string; to?: string; keep?: number; days?: number } = {}) {
  // At a place the server may first end a march that someone else left unfinished.
  return send(a, "territory", { action, ...body }, body.place ? [CALLS[action], CALLS.expire] : [CALLS[action]]);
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

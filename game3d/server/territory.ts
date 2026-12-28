// Territory jobs: the contract is move/territory. Same two rules as the rest of the server: it builds every transaction
// itself from checked values, and it signs only fight results it replayed.

import { bcs } from "@mysten/sui/bcs";
import { Transaction } from "@mysten/sui/transactions";
import { isValidSuiAddress } from "@mysten/sui/utils";
import type { YetiProof } from "../src/sim/Commander";
import { ECON } from "../src/sim/Economy";
import { decode, FRAME, MAX_TICKS, replay, RULES, validSetup } from "../src/sim/Replay";
import { garrisonOf as fightersOf, GUARDS, siegeLosses, siegeSeed, soldiersOf, WARRIORS } from "../src/sim/Siege";
import { fail, json, owned, sponsor, yetiGives, type Ctx, type RunBody } from "./api";

export interface TerritoryBody {
  action?: unknown;
  place?: unknown;
  force?: unknown;
  kind?: unknown;
  count?: unknown;
  name?: unknown;
  clan?: unknown;
  to?: unknown;
  role?: unknown;
  keep?: unknown;
  days?: unknown;
}

const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
/** A kind the contract knows: a warrior (0 to 12) or one of the 42 worker kinds (16 to 57). */
const validKind = (v: unknown): v is number => int(v, 0, WARRIORS.length - 1) || int(v, 16, 57);
/** What the game's own guards are, by warrior kind, so the same loss rules apply to them. */
const guardsAsKinds = () => WARRIORS.map((_, k) => GUARDS[k] ?? 0);
const id = (v: unknown): v is string => typeof v === "string" && isValidSuiAddress(v);

async function read(c: Ctx, objectId: string) {
  const { object } = await c.client.getObject({ objectId, include: { json: true } });
  return object.json as Record<string, any>;
}

/** Ask the contract something without sending anything. */
async function view(c: Ctx, sender: string, build: (tx: Transaction) => void) {
  const tx = new Transaction();
  tx.setSender(sender);
  build(tx);
  const res = await c.client.simulateTransaction({ transaction: tx, include: { commandResults: true }, checksEnabled: false });
  const out = res.commandResults?.[0]?.returnValues?.[0]?.bcs;
  if (!out) throw new Error("the contract did not answer");
  return out;
}

export async function baseOf(c: Ctx, address: string): Promise<string | null> {
  const t = c.d.territory!;
  const out = await view(c, address, (tx) => tx.moveCall({ target: `${t.packageId}::base::base_of`, arguments: [tx.object(t.configId), tx.pure.address(address)] }));
  return bcs.option(bcs.Address).parse(out);
}

async function garrisonOf(c: Ctx, address: string, place: string) {
  const out = await view(c, address, (tx) => tx.moveCall({ target: `${c.d.territory!.packageId}::location::garrison`, arguments: [tx.object(place)] }));
  return bcs.vector(bcs.u64()).parse(out).map(Number);
}

const signed = async (c: Ctx, parts: { toBytes(): Uint8Array }[]) => [...(await c.key.sign(new Uint8Array(parts.flatMap((p) => [...p.toBytes()]))))];

/** The contract prefixes what it expects signed with its domain: the config's id, as text. */
const domainOf = (c: Ctx) => bcs.vector(bcs.u8()).serialize([...new TextEncoder().encode(c.d.territory!.configId)]);
const label = (s: string) => bcs.vector(bcs.u8()).serialize([...new TextEncoder().encode(s)]);

/** Add a won cave's loot to the player's Base, if they have one, in the same transaction as the record. */
export async function credit(c: Ctx, tx: Transaction, address: string, hash: Uint8Array, tier: number, gold: number) {
  const t = c.d.territory;
  const base = t && (await baseOf(c, address));
  if (!t || !base) return;
  const amounts = [gold, Math.round(gold * ECON.cashPerGold), ECON.gemsByTier[tier - 1]];
  const proof = await signed(c, [domainOf(c), label("credit"), bcs.Address.serialize(address), bcs.vector(bcs.u8()).serialize([...hash]), bcs.vector(bcs.u64()).serialize(amounts)]);
  tx.moveCall({
    target: `${t.packageId}::base::credit`,
    arguments: [tx.object(t.configId), tx.object(base), tx.pure.vector("u8", [...hash]), tx.pure.vector("u64", amounts), tx.pure.vector("u8", proof)],
  });
}

/** Who left a march at this place unfinished past its time, if anyone. Until it is ended the contract keeps the place locked. */
async function abandonedBy(c: Ctx, place: string): Promise<string | null> {
  const { march } = await read(c, place);
  return march && Date.now() > Number(march.expires_at) ? String(march.attacker) : null;
}

/** Everything a player does with their Base, troops and clan that needs no judging: the contract checks the rules. */
export async function territory(c: Ctx, address: string, body: TerritoryBody) {
  const t = c.d.territory;
  if (!t) return fail(503, "territory is not open yet");
  const tx = new Transaction();
  const call = (fn: string, args: Parameters<Transaction["moveCall"]>[0]["arguments"]) => tx.moveCall({ target: `${t.packageId}::${fn}`, arguments: args });
  const { action, place, force, kind, count, name, clan, to, role, keep, days } = body;
  const done = async () => json(200, await sponsor(c, tx, address));

  if (action === "create") {
    if (typeof name !== "string" || name.length > 64) return fail(400, "bad region");
    call("base::create", [tx.object(t.configId), tx.pure.string(name)]);
    return done();
  }
  const base = await baseOf(c, address);
  if (!base) return fail(409, "make a base first");
  const places: string[] = Object.values(t.places);
  const atPlace = typeof place === "string" && places.includes(place);
  const forces = Array.isArray(force) && force.length === WARRIORS.length && force.every((n) => int(n, 0, 1_000_000));
  const troops = () => tx.pure.vector("u64", force as number[]);

  // Someone who quits a fight must not lock a place for good: the next player to act there ends the old march in the same
  // transaction. Its survivors go home to the base of whoever sent it.
  if (atPlace) {
    const marcher = await abandonedBy(c, place);
    if (action === "expire" && !marcher) return fail(409, "that march is not over");
    const back = marcher && (await baseOf(c, marcher));
    if (back) call("location::expire", [tx.object(place), tx.object(back), tx.object.clock()]);
    if (action === "expire") return back ? done() : fail(409, "that march has no base to go home to");
  }

  if (action === "train" && validKind(kind) && int(count, 1, 1000)) call("base::start_training", [tx.object(t.configId), tx.object(base), tx.pure.u8(kind), tx.pure.u64(count), tx.object.clock()]);
  else if (action === "collect") call("base::collect", [tx.object(base), tx.object.clock()]);
  // A siege is fought by the force as it stands, and the game holds an army to ECON.maxSoldiers.
  else if (action === "march" && atPlace && forces && soldiersOf(force as number[]) <= ECON.maxSoldiers) call("location::march", [tx.object(place), tx.object(base), troops(), tx.object.clock()]);
  else if ((action === "reinforce" || action === "withdraw") && atPlace && forces) call(`location::${action}`, [tx.object(place), tx.object(base), troops(), tx.object.clock()]);
  else if (action === "assign" && atPlace && int(role, 0, 2) && int(count, 1, 1000)) call("location::assign", [tx.object(place), tx.object(base), tx.pure.u8(role), tx.pure.u64(count), tx.object.clock()]);
  else if (action === "recall" && atPlace && int(role, 0, 2) && int(count, 1, 1000)) call("location::recall", [tx.object(place), tx.object(base), tx.pure.u8(role), tx.pure.u64(count), tx.object.clock()]);
  else if (action === "upgrade" && atPlace) call("location::upgrade", [tx.object(place), tx.object(base), tx.object.clock()]);
  else if (action === "claim" && atPlace) call("location::claim", [tx.object(place), tx.object(base), tx.object.clock()]);
  else if (action === "orders-give" && t.bookId && int(count, 0, 1000) && int(keep, 0, 10_000) && int(days, 1, 30)) {
    // A minute short, so a clock a little ahead of the chain's cannot ask for more than its longest.
    const until = Date.now() + (days as number) * 86_400_000 - 60_000;
    call("orders::give", [tx.object(t.bookId), tx.object(base), tx.pure.address(c.key.toSuiAddress()), tx.pure.u64(count), tx.pure.u64(keep), tx.pure.u64(until), tx.object.clock()]);
  } else if (action === "orders-end" && t.bookId) call("orders::end", [tx.object(t.bookId)]);
  else if (action === "clan-create" && typeof name === "string") call("clan::create", [tx.object(base), tx.pure.string(name)]);
  else if (action === "clan-invite" && id(clan) && id(to)) call("clan::invite", [tx.object(clan), tx.pure.address(to)]);
  else if ((action === "clan-join" || action === "clan-leave") && id(clan)) call(`clan::${action.slice(5)}`, [tx.object(clan), tx.object(base)]);
  else if (action === "clan-send" && id(clan) && id(to) && validKind(kind) && int(count, 1, 1_000_000)) {
    const theirs = await baseOf(c, to);
    if (!theirs || theirs === base) return fail(409, "they have no base");
    call("clan::send_troops", [tx.object(clan), tx.object(base), tx.object(theirs), tx.pure.u8(kind), tx.pure.u64(count)]);
  } else return fail(400, "bad request");
  return done();
}

/** Replay the fight for a place against the troops the chain says are there, and sign the outcome. */
export async function siege(c: Ctx, address: string, run: RunBody, place: unknown, yeti?: YetiProof) {
  const t = c.d.territory;
  if (!t) return fail(503, "territory is not open yet");
  if (typeof place !== "string" || !Object.values(t.places).includes(place)) return fail(400, "no such place");
  if (!run || run.rules !== RULES) return fail(409, "that fight was played on an older version of the game");
  if (!validSetup(run.setup) || typeof run.inputs !== "string" || run.inputs.length > MAX_TICKS * FRAME * 2) return fail(400, "bad run");

  const at = await read(c, place);
  const march = at.march;
  if (!march || march.attacker !== address) return fail(409, "you have no march here");
  const force = (march.force as string[]).map(Number);
  const holder: string | null = at.holder;
  const defenders = holder ? await garrisonOf(c, address, place) : null;
  const garrison = defenders ? fightersOf(defenders) : GUARDS;
  const undefended = garrison.every((n) => n === 0);

  const base = await baseOf(c, address);
  const theirs = holder ? await baseOf(c, holder) : null;
  if (!base || (holder && !theirs)) return fail(409, "make a base first");

  // Nothing about the army is taken from the browser.
  let won = true;
  let kills = 0;
  if (!undefended) {
    const s = run.setup;
    const same = s.garrison?.join() === garrison.join();
    if (!same || s.soldiers !== soldiersOf(force) || s.level !== 1 || (s.mood ?? 0) !== 0 || s.seed !== (await siegeSeed(place, Number(at.marches)))) return fail(409, "that is not the fight for this march");
    if (s.power !== null) {
      const mine = await owned(c, address, "commander::Commander");
      if (!mine.some((o) => Number(o.json?.power) === s.power) && !(await yetiGives(address, yeti, s.power))) return fail(409, "no Commander with that power on this account");
    }
    const out = replay(s, decode(run.inputs));
    if (out.result === "unfinished") return fail(409, "replaying the fight did not reach a result");
    won = out.result === "won";
    kills = out.kills;
  }
  const none = WARRIORS.map(() => 0);
  const lost = undefended ? { attacker: none, defender: none } : siegeLosses(force, defenders ?? guardsAsKinds(), won, kills);
  const defender = holder ? lost.defender : none;
  const proof = await signed(c, [
    domainOf(c),
    label("fight"),
    bcs.Address.serialize(place),
    bcs.Address.serialize(address),
    bcs.u64().serialize(at.marches),
    bcs.bool().serialize(won),
    bcs.vector(bcs.u64()).serialize(lost.attacker),
    bcs.vector(bcs.u64()).serialize(defender),
  ]);

  const tx = new Transaction();
  tx.moveCall({
    target: `${t.packageId}::location::${holder ? "settle_held" : "settle_unheld"}`,
    arguments: [
      tx.object(t.configId),
      tx.object(place),
      tx.object(base),
      ...(holder ? [tx.object(theirs!)] : []),
      tx.pure.bool(won),
      tx.pure.vector("u64", lost.attacker),
      ...(holder ? [tx.pure.vector("u64", defender)] : []),
      tx.pure.vector("u8", proof),
      tx.object.clock(),
    ],
  });
  return json(200, { ...(await sponsor(c, tx, address)), checked: { won, kills, attackerLosses: lost.attacker, defenderLosses: defender } });
}

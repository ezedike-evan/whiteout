// Territory on real testnet, through the server routes: two new accounts make bases; one wins a cave (loot lands in
// the base), trains, takes a named place and works it; they join a clan and send troops; then the other leaves and takes
// the place from the first. Fights are played by a small bot here and judged by the server's replay. Each run pays a few
// fees from the sponsor wallet, and leaves the place empty again. Needs the contract published.
//
//   node tools/territorycheck.mjs [--place victoria-falls]

import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { act, assault, check, fight, GUARDS, made, must, read, sleep, T, tally, vite, W } from "./chain-play.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const place = T.places[arg("place", "victoria-falls")];

const ann = new Ed25519Keypair();
const ben = new Ed25519Keypair();
const [A, B] = [ann.toSuiAddress(), ben.toSuiAddress()];

const start = await read(place);
if (start.march) throw new Error("that place is being attacked: wait, or pick another with --place");
const guards0 = start.holder ? arg("garrison", "").split(",").map(Number) : GUARDS;
if (guards0.length !== 3) throw new Error("that place is held: pick another with --place, or give its garrison with --garrison ranged,melee,heavy to take it");

const annBase = made(await must(ann, { action: "create", name: "Lagos, Nigeria" }, "Ann makes a base"), "::base::Base");
const benBase = made(await must(ben, { action: "create", name: "Oslo, Norway" }, "Ben makes a base"), "::base::Base");
const gold = async (base) => Number((await read(base)).resources.contents.find((e) => Number(e.key) === 0)?.value ?? 0);
check((await gold(annBase)) === 100, "a new base holds 100 gold");

// A won cave pays into the base.
let cave;
const from = Date.now() % 1_000_000_000;
for (let seed = from; seed < from + 20 && cave?.state !== "won"; seed++) cave = fight({ seed, tier: 1, soldiers: 30, level: 1, power: null });
const rec = await act(ann, "record", { run: cave.run, save: "" });
check(rec.status === 200 && (await gold(annBase)) === 140, "a won cave is checked and its 40 gold lands in the base", rec.error ?? `gold ${await gold(annBase)}`);

await must(ann, { action: "train", kind: 16, count: 4 }, "Ann starts training 4 workers (kind 16: the first worker of a water place)");
const early = await act(ann, "territory", { action: "collect" });
check(early.status !== 200, "they cannot be collected before the time is up", early.error);
await sleep(50_000);
await must(ann, { action: "collect" }, "after the time they are collected");

await must(ann, { action: "march", place, force: W(20) }, "Ann marches 20 archers on the empty place");
const locked = await act(ben, "territory", { action: "march", place, force: W(5) });
check(locked.status !== 200, "nobody else can march there meanwhile", locked.error);
const first = await assault(ann, place, 20, guards0);
check(first.status === 200 && first.data.checked.won, "the server replays the fight and Ann beats the guards", first.error ?? `${first.state}, ${JSON.stringify(first.data.checked)}`);
check((await read(place)).holder === A, "the chain says Ann holds it");

await must(ann, { action: "assign", place, role: 0, count: 4 }, "Ann sends the 4 workers to work");
const tooMany = await act(ann, "territory", { action: "assign", place, role: 3, count: 1 });
check(tooMany.status !== 200, "a place has three roles, not four", tooMany.error);


await sleep(100_000); // 4 workers at 10 an hour make one unit in 90 s
await must(ann, { action: "claim", place }, "Ann claims what they gathered");
const resource = Number(start.resource);
const got = (await read(annBase)).resources.contents.find((e) => Number(e.key) === resource)?.value;
check(Number(got) > 0, "the resource is in her base", `${got ?? 0}`);

const clan = made(await must(ann, { action: "clan-create", name: "Frostbreakers" }, "Ann founds a clan"), "::clan::Clan");
await must(ann, { action: "clan-invite", clan, to: B }, "Ann invites Ben");
await must(ben, { action: "clan-join", clan }, "Ben joins");
await must(ann, { action: "clan-send", clan, to: B, kind: 0, count: 10 }, "Ann sends Ben 10 archers");
await must(ben, { action: "clan-leave", clan }, "Ben leaves the clan");

await must(ben, { action: "march", place, force: W(40) }, "Ben marches all 40 archers on Ann");
const garrison = [17, 0, 0];
const second = await assault(ben, place, 40, garrison);
check(second.status === 200 && second.data.checked.won, "Ben beats Ann's garrison", second.error ?? `${second.state}, ${JSON.stringify(second.data.checked)}`);
check((await read(place)).holder === B, "the chain says Ben holds it");

const held = (await read(place)).holder === B ? ben : ann;
const left = held === ben ? W(34) : W(17);
await must(held, { action: "withdraw", place, force: left }, "the holder brings everyone home");
check(!(await read(place)).holder, "the place is empty again");

await vite.close();
console.log(tally.failed ? `${tally.failed} FAILED` : "all passed");
process.exit(tally.failed ? 1 : 0);

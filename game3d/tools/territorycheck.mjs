// Territory on real testnet, through the server routes: two new accounts make bases; one wins a cave (loot lands in
// the base), trains, takes a named place and works it; they join a clan and send troops; then the other leaves and takes
// the place from the first. Fights are played by a small bot here and judged by the server's replay. Each run pays a few
// fees from the sponsor wallet, and leaves the place empty again. Needs the contract published.
//
//   node tools/territorycheck.mjs [--place victoria-falls]

import { readFileSync } from "node:fs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { fromBase64 } from "@mysten/sui/utils";
import { createServer } from "vite";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK !== "testnet") throw new Error("this check is for testnet");
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const load = (p) => vite.ssrLoadModule(p);
const { handle } = await load("/server/api.ts");
const { Recorder, RULES, setupArena, startRun } = await load("/src/sim/Replay.ts");
const { GUARDS, siegeSeed } = await load("/src/sim/Siege.ts");
const { Arena } = await load("/src/world/Arena.ts");

const { territory: T } = JSON.parse(readFileSync(new URL("../src/chain/deployments.json", import.meta.url), "utf8"))[NETWORK];
const place = T.places[arg("place", "victoria-falls")];
const env = { VITE_SUI_NETWORK: NETWORK, SUI_SPONSOR_KEY: wallet("sponsor").getSecretKey() };
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
/** A force of warriors by kind: the contract has thirteen. */
const W = (...a) => [...a, ...Array(13 - a.length).fill(0)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = async (objectId) => (await client.getObject({ objectId, include: { json: true } })).object.json;

/** Ask a route, sign what comes back as the player, and send it. Returns the reply and the finished transaction. */
async function act(player, route, body) {
  const res = await handle(new Request(`http://x/api/${route}`, { method: "POST", body: JSON.stringify({ address: player.toSuiAddress(), ...body }) }), env);
  const data = await res.json();
  if (res.status !== 200) return { status: res.status, error: data.error };
  const bytes = fromBase64(data.bytes);
  const mine = await player.signTransaction(bytes);
  const out = await client.executeTransaction({ transaction: bytes, signatures: [mine.signature, data.signature], include: { effects: true, objectTypes: true } });
  if (out.$kind !== "Transaction") return { status: 500, error: JSON.stringify(out.FailedTransaction.status) };
  await client.waitForTransaction({ digest: out.Transaction.digest });
  return { status: 200, data, tx: out.Transaction };
}
async function must(player, body, what) {
  const r = await act(player, "territory", body);
  check(r.status === 200, what, r.error ?? "");
  return r;
}
const made = (r, suffix) => Object.entries(r.tx.objectTypes).find(([, t]) => t.endsWith(suffix))?.[0];

/** A plain fighter: face the nearest enemy, walk up, swing, call the volley when it is ready. */
function fight(setup) {
  let yaw = 0;
  const rec = new Recorder({ forward: () => ({ x: Math.cos(yaw), z: Math.sin(yaw) }), firstPerson: () => false });
  rec.clear(setup.seed);
  const arena = new Arena({ rumble() {} }, rec);
  setupArena(arena, setup);
  startRun(arena, setup.seed);
  for (let n = 0; n < 36000 && arena.state !== "won" && arena.state !== "lost"; n++) {
    const p = arena.player;
    let best = null;
    let near = Infinity;
    for (const e of arena.enemies) if (e.targetable && Math.hypot(e.x - p.x, e.z - p.z) < near) (best = e), (near = Math.hypot(e.x - p.x, e.z - p.z));
    if (best) yaw = Math.atan2(best.z - p.z, best.x - p.x);
    const reach = best ? 1.25 + best.r : 0;
    const swing = !!best && near <= reach + 0.5 && n % 4 === 0;
    const idle = { move: { x: 0, z: 0 }, stick: { x: 0, y: best && near > reach ? 1 : 0 }, light: swing && n % 36 !== 0, heavy: swing && n % 36 === 0, dodge: false, toss: false, order: false, volley: arena.volleyReady && n % 30 === 0, lock: false, confirm: false, pause: false, camera: false, any: false };
    arena.tick(rec.next(idle));
  }
  return { state: arena.state, run: { rules: RULES, setup, inputs: rec.encode() } };
}
async function assault(player, soldiers, garrison) {
  const marches = Number((await read(place)).marches);
  const setup = { seed: await siegeSeed(place, marches), tier: 3, soldiers, level: 1, power: null, garrison };
  const { state, run } = fight(setup);
  const r = await act(player, "territory/fight", { run, place });
  return { ...r, state };
}

const ann = new Ed25519Keypair();
const ben = new Ed25519Keypair();
const [A, B] = [ann.toSuiAddress(), ben.toSuiAddress()];

const start = await read(place);
if (start.holder || start.march) throw new Error("that place is held or being attacked: pick another with --place");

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
const first = await assault(ann, 20, GUARDS);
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
const second = await assault(ben, 40, garrison);
check(second.status === 200 && second.data.checked.won, "Ben beats Ann's garrison", second.error ?? `${second.state}, ${JSON.stringify(second.data.checked)}`);
check((await read(place)).holder === B, "the chain says Ben holds it");

const held = (await read(place)).holder === B ? ben : ann;
const left = held === ben ? W(34) : W(17);
await must(held, { action: "withdraw", place, force: left }, "the holder brings everyone home");
check(!(await read(place)).holder, "the place is empty again");

await vite.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

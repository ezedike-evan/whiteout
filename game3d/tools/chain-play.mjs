// What the chain checks share: the server's routes run in this process against real testnet, players who sign for themselves,
// and a small bot that plays a siege well enough to win one. The server judges its fights like any other.
import { readFileSync } from "node:fs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { fromBase64 } from "@mysten/sui/utils";
import { createServer } from "vite";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK !== "testnet") throw new Error("this check is for testnet");
export const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
export const load = (p) => vite.ssrLoadModule(p);
export const { handle } = await load("/server/api.ts");
const { Recorder, RULES, setupArena, startRun } = await load("/src/sim/Replay.ts");
export const { GUARDS, siegeSeed } = await load("/src/sim/Siege.ts");
const { Arena } = await load("/src/world/Arena.ts");

export const { territory: T } = JSON.parse(readFileSync(new URL("../src/chain/deployments.json", import.meta.url), "utf8"))[NETWORK];
export const env = { VITE_SUI_NETWORK: NETWORK, SUI_SPONSOR_KEY: wallet("sponsor").getSecretKey() };
export const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });

export const tally = { failed: 0 };
export const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) tally.failed++;
};
/** A force of warriors by kind: the contract has thirteen. */
export const W = (...a) => [...a, ...Array(13 - a.length).fill(0)];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The test network drops a connection now and then. Only for calls that change nothing. */
export async function steady(call) {
  for (let i = 0; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (i === 4) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}
export const read = (objectId) => steady(async () => (await client.getObject({ objectId, include: { json: true } })).object.json);

/** Ask a route, sign what comes back as the player, and send it. Returns the reply and the finished transaction. */
export async function act(player, route, body) {
  const ask = async () => {
    const res = await handle(new Request(`http://x/api/${route}`, { method: "POST", body: JSON.stringify({ address: player.toSuiAddress(), ...body }) }), env);
    return { res, data: await res.json() };
  };
  // The routes only build and sign, so asking again after a dropped connection is safe. Sending is not repeated.
  const { res, data } = await steady(async () => {
    const r = await ask();
    if (r.res.status >= 500) throw new Error(r.data.error);
    return r;
  }).catch(async (e) => ({ res: { status: 500 }, data: { error: String(e.message ?? e) } }));
  if (res.status !== 200) return { status: res.status, error: data.error };
  const bytes = fromBase64(data.bytes);
  const mine = await player.signTransaction(bytes);
  const out = await client.executeTransaction({ transaction: bytes, signatures: [mine.signature, data.signature], include: { effects: true, objectTypes: true } });
  if (out.$kind !== "Transaction") return { status: 500, error: JSON.stringify(out.FailedTransaction.status) };
  await steady(() => client.waitForTransaction({ digest: out.Transaction.digest }));
  return { status: 200, data, tx: out.Transaction };
}
export async function must(player, body, what) {
  const r = await act(player, "territory", body);
  check(r.status === 200, what, r.error ?? "");
  return r;
}
export const made = (r, suffix) => Object.entries(r.tx.objectTypes).find(([, t]) => t.endsWith(suffix))?.[0];

/** A plain fighter: face the nearest enemy, walk up, swing, call the volley when it is ready. */
export function fight(setup, style = 0) {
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
    const hop = style > 0 && n % (40 + style * 7) === 0;
    const swing = !!best && near <= reach + 0.5 && n % 4 === 0;
    const idle = { move: { x: 0, z: 0 }, stick: { x: 0, y: best && near > reach ? 1 : 0 }, light: swing && n % 36 !== 0, heavy: swing && n % 36 === 0, dodge: hop, toss: style % 2 === 1 && n % 400 === 0, order: false, volley: arena.volleyReady && n % 30 === 0, lock: false, confirm: false, pause: false, camera: false, any: false };
    arena.tick(rec.next(idle));
  }
  return { state: arena.state, run: { rules: RULES, setup, inputs: rec.encode() } };
}
export async function assault(player, place, soldiers, garrison) {
  const marches = Number((await read(place)).marches);
  const setup = { seed: await siegeSeed(place, marches), tier: 3, soldiers, level: 1, power: null, garrison };
  // The bot is crude: try a few ways to play the same fight and report a won one. The server judges it like any other.
  let played = fight(setup);
  for (let style = 1; style < 14 && played.state !== "won"; style++) played = fight(setup, style);
  const { state, run } = played;
  const r = await act(player, "territory/fight", { run, place });
  return { ...r, state };
}


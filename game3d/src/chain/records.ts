// The player's record on Sui: Lofi's and Jarvis's numbers, putting a fight on record, and the base backup. Loaded only
// when the Record room is used.

import { fromBase64 } from "@mysten/sui/utils";
import { ask, client, sendSponsored, type Sponsored } from "./commanders";
import { DEPLOYMENT, type Account } from "./config";
import type { SavedRun } from "./runs";
import type { YetiProof } from "../sim/Commander";

export interface Record {
  lofi: { runs: number; wins: number; kills: number; bestTier: number; loot: number; save: string };
  jarvis: { rank: number; xp: number; fights: number };
}

const first = async (owner: string, type: string) =>
  (await client.listOwnedObjects({ owner, type: `${DEPLOYMENT!.packageId}::expedition::${type}`, include: { json: true } })).objects[0]?.json;

/** What the chain has on this player, or null before their first recorded fight. */
export async function readRecord(address: string): Promise<Record | null> {
  if (!DEPLOYMENT) return null;
  const [l, j] = await Promise.all([first(address, "Lofi"), first(address, "Jarvis")]);
  if (!l || !j) return null;
  const n = (v: unknown) => Number(v) || 0;
  return {
    lofi: { runs: n(l.runs), wins: n(l.wins), kills: n(l.kills), bestTier: n(l.best_tier), loot: n(l.loot), save: new TextDecoder().decode(fromBase64(String(l.save ?? ""))) },
    jarvis: { rank: n(j.rank), xp: n(j.xp), fights: n(j.fights) },
  };
}

async function send(a: Account, route: string, body: unknown, calls: string[]) {
  const r = await ask<Sponsored>(route, body);
  if (!r.data) throw new Error(r.status === 503 ? "records are not switched on for this site yet." : r.error || "the game's server is not answering.");
  await sendSponsored(a, r.data, calls);
}

/** The server replays the fight, signs what it got, and the player's passkey puts it on their record. */
export function recordFight(a: Account, run: SavedRun, save: string, yeti?: YetiProof) {
  return send(a, "record", { address: a.address, run: { rules: run.rules, setup: run.setup, inputs: run.inputs }, save, yeti }, ["expedition::record_first_run", "expedition::record_run", ...(DEPLOYMENT?.territory ? [`${DEPLOYMENT.territory.packageId}::base::credit`] : [])]);
}

export function backUp(a: Account, save: string) {
  return send(a, "save", { address: a.address, save }, ["expedition::set_save"]);
}

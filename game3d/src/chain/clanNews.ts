// What happened to the clan's places since this player last looked: read from the chain, compared with what was seen
// last time, and remembered for next time. The clan card and Jarvis's greeting both come from here.

import { ruleIntel, type Warning } from "../sim/Intel";
import { PLACES, placeKey } from "../world/catalogue";
import { loadMemory, saveMemory } from "./intelMemory";
import { readHeldBy, type BaseState, type ClanState } from "./territory";

const nameOf = (key: string) => PLACES.find((p) => placeKey(p[0]) === key)?.[0] ?? key;

export async function clanNews(me: string, base: BaseState, clan: ClanState | null): Promise<{ report: Warning[]; places: number }> {
  const members = clan?.members.map((m) => m.address) ?? [];
  const before = loadMemory(me);
  // Also the places the clan held last time: one that fell is the news that matters most.
  const lost = before.filter((s) => s.holder && [me, ...members].includes(s.holder)).map((s) => s.key);
  const places = await readHeldBy([me, ...members], lost);
  // A march still being fought has no result yet, so it is not counted.
  const now = places.map((p) => ({ key: p.key, name: nameOf(p.key), marches: p.marches - Number(!!p.march && Date.now() <= p.march.expiresAt), holder: p.holder, garrison: p.garrison.reduce((x, y) => x + y, 0), holderName: p.clanName ?? p.holderName }));
  const home = base.troops.reduce((x, y) => x + y, 0);
  const report = ruleIntel({ me, clan: members, before, now, home });
  saveMemory(me, now.map((n) => ({ key: n.key, name: n.name, marches: n.marches, holder: n.holder })));
  return { report, places: now.length };
}

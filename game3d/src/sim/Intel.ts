// Jarvis's clan intel: what happened to the places your clan holds while you were away. Pure functions, no chain and no
// storage, so the same memory and the same readings always give the same warnings.
//
// The planner is RULE-BASED for now. `IntelPlanner` is the seat a language model can take later, with these rules as its
// fallback (like Scouting's Planner). The memory behind it is a small list kept per account (chain/intelMemory.ts); the
// plan is to move it to MemWal, and to seal what a clan reads with Seal, so that a member who leaves cannot read new reports.

/** What Jarvis remembers about a place from the last time he looked. */
export interface Seen {
  key: string;
  name: string;
  /** How many marches the place had been through. */
  marches: number;
  holder: string | null;
}

/** What he sees now, for a place someone in the clan holds. */
export interface Now {
  key: string;
  name: string;
  marches: number;
  holder: string | null;
  /** Warriors on the walls, all kinds. */
  garrison: number;
  holderName: string | null;
}

export interface Warning {
  key: string;
  name: string;
  /** 1 a note, 2 worth acting on, 3 act now. */
  level: 1 | 2 | 3;
  text: string;
  advice: string | null;
}

/** Who is in the clan, which warriors are at home to send, and every place a clan member held last time or holds now. */
export interface IntelInput {
  me: string;
  clan: string[];
  before: Seen[];
  now: Now[];
  /** Warriors at home that could be sent. */
  home: number;
}
export type IntelPlanner = (input: IntelInput) => Warning[];

/** Below this many warriors a place on the walls is thin. */
export const THIN = 10;

export const ruleIntel: IntelPlanner = ({ me, clan, before, now, home }) => {
  const ours = new Set([me, ...clan]);
  const out: Warning[] = [];
  const send = Math.min(home, 20);
  const help = (name: string) => (send > 0 ? `Send ${send} warriors from home to ${name}.` : "You have no warriors at home: train some.");
  const prior = new Map(before.map((s) => [s.key, s]));
  const here = new Set(now.map((n) => n.key));

  for (const n of now) {
    const was = prior.get(n.key);
    const attacks = was ? n.marches - was.marches : 0;
    const clanHolds = !!n.holder && ours.has(n.holder);
    if (!clanHolds) {
      // Nobody holds it now: the clan left it, or it was given up. Not a defeat, but worth knowing.
      if (!n.holder && was?.holder && ours.has(was.holder)) {
        out.push({ key: n.key, name: n.name, level: 2, text: `${n.name} is no longer in your clan's hands.`, advice: null });
        continue;
      }
      // Held by us before, held by someone else now.
      if (was?.holder && ours.has(was.holder)) out.push({ key: n.key, name: n.name, level: 3, text: `${n.name} fell to ${n.holderName ?? "a stranger"}.`, advice: `Take it back: ${help(n.name).replace(/^./, (c) => c.toLowerCase())}` });
      continue;
    }
    if (attacks > 0 && n.garrison < THIN) out.push({ key: n.key, name: n.name, level: 3, text: `${n.name} was marched on ${attacks} time${attacks === 1 ? "" : "s"} and only ${n.garrison} warriors hold it.`, advice: help(n.name) });
    else if (attacks > 0) out.push({ key: n.key, name: n.name, level: 2, text: `${n.name} was marched on ${attacks} time${attacks === 1 ? "" : "s"} since you last looked. It held, with ${n.garrison} warriors.`, advice: attacks >= 3 ? help(n.name) : null });
    else if (n.garrison < THIN) out.push({ key: n.key, name: n.name, level: 1, text: `${n.name} has only ${n.garrison} warriors on the wall.`, advice: help(n.name) });
  }
  // A place we held that no longer shows up as held by anyone we can read.
  for (const s of before) if (s.holder && ours.has(s.holder) && !here.has(s.key)) out.push({ key: s.key, name: s.name, level: 2, text: `${s.name} is no longer in your clan's hands.`, advice: null });
  return out.sort((a, b) => b.level - a.level);
};

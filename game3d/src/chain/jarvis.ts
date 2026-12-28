// Talking to Jarvis from the browser: the once-a-day signature that lets him look at the player's base, and the question
// itself. The answers come from server/jarvis.ts. Loaded when his panel opens.

import { ask, signNote } from "./commanders";
import type { Account } from "./config";
import { jarvisMessage, JARVIS_PASS_MS, type JarvisReply } from "./jarvisRules";

export interface Said {
  role: "user" | "assistant";
  content: string;
}

const key = (address: string) => `whiteout.jarvisPass.${address}`;
/** A little under a day, so a phone whose clock runs ahead is still believed. */
const PASS_MS = JARVIS_PASS_MS - 4 * 3_600_000;

interface Pass {
  until: number;
  pass: string;
}

export function passOf(address: string): Pass | null {
  try {
    const p = JSON.parse(localStorage.getItem(key(address)) ?? "null") as Pass | null;
    return p && typeof p.pass === "string" && p.until > Date.now() + 60_000 ? p : null;
  } catch {
    return null;
  }
}

/** Has today's fingerprint been given? */
export const hasPass = (address: string) => !!passOf(address);

async function pass(a: Account): Promise<Pass> {
  const old = passOf(a.address);
  if (old) return old;
  const until = Date.now() + PASS_MS;
  const p = { until, pass: await signNote(a, jarvisMessage(a.address, until)) };
  try {
    localStorage.setItem(key(a.address), JSON.stringify(p));
  } catch {
    /* he asks again next time */
  }
  return p;
}

/** Is he set up on this site? This also opens his memory, so the first answer does not wait for it. */
export async function awake(): Promise<{ open: boolean; discord: boolean }> {
  return (await ask<{ open: boolean; discord: boolean }>("jarvis?wake")).data ?? { open: false, discord: false };
}

/** Ask him. Throws with a sentence fit to show. `signed` is called once the fingerprint is given. */
export async function askJarvis(a: Account, question: string, before: Said[], signed: () => void): Promise<JarvisReply> {
  for (let tries = 0; ; tries++) {
    const p = await pass(a);
    signed();
    const r = await ask<JarvisReply>("jarvis", { address: a.address, ask: question, before, ...p });
    if (r.data) return r.data;
    if (r.status === 401 && tries === 0) {
      localStorage.removeItem(key(a.address));
      continue;
    }
    if (r.status === 409) throw new Error("You have no base yet. Open any place on the map, set up your base there, and I can help.");
    if (r.status === 429) throw new Error("That is a lot of questions. Give me a while and ask again.");
    if (r.status === 503) throw new Error("I am not awake on this site yet.");
    throw new Error("I could not get an answer out. Ask me again in a moment.");
  }
}

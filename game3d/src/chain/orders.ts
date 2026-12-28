// Standing orders as the page sees them: what the player lets Jarvis do while they are away (the contract is
// move/territory/sources/orders.move), and the Discord name that may talk to him for them.

import { bcs } from "@mysten/sui/bcs";
import { PLACES, placeKey } from "../world/catalogue";
import { ask, signNote } from "./commanders";
import { DEPLOYMENT, type Account } from "./config";
import { discordMessage, type DiscordLink } from "./jarvisRules";
import { passOf } from "./jarvis";
import { act, view } from "./territory";

export interface Orders {
  left: number;
  keep: number;
  until: number;
  /** What he did under them, newest first. */
  done: { place: string; warriors: number; at: number }[];
}

const T = DEPLOYMENT?.territory;
const Shape = bcs.struct("Orders", {
  agent: bcs.Address,
  left: bcs.u64(),
  keep: bcs.u64(),
  expires_at: bcs.u64(),
  done: bcs.vector(bcs.struct("Deed", { place: bcs.Address, warriors: bcs.u64(), at: bcs.u64() })),
});
const names = new Map(Object.entries(T?.places ?? {}).map(([key, id]) => [id, PLACES.find((p) => placeKey(p[0]) === key)?.[0] ?? key]));

/** The player's orders, also when they have run out (`until` says so), or null when there are none. */
export async function readOrders(address: string): Promise<Orders | null> {
  if (!T?.bookId) return null;
  const o = bcs.option(Shape).parse(await view("orders::of", (tx) => [tx.object(T.bookId!), tx.pure.address(address)]));
  return o && { left: Number(o.left), keep: Number(o.keep), until: Number(o.expires_at), done: o.done.map((d) => ({ place: names.get(d.place) ?? "a place", warriors: Number(d.warriors), at: Number(d.at) })).reverse() };
}

export const giveOrders = (a: Account, count: number, keep: number, days: number) => act(a, "orders-give", { count, keep, days });
export const endOrders = (a: Account) => act(a, "orders-end");

/** What he did since the player last heard about it, as one sentence, or null. */
export function deedsSince(address: string, o: Orders | null): string | null {
  const key = `whiteout.deeds.${address}`;
  let last = 0;
  try {
    last = Number(localStorage.getItem(key) ?? 0);
    localStorage.setItem(key, String(Date.now()));
  } catch {
    /* he tells it again next time */
  }
  const fresh = o?.done.filter((d) => d.at > last).slice(0, 3) ?? [];
  return fresh.length ? `While you were away I sent ${fresh.map((d) => `${d.warriors} warrior${d.warriors === 1 ? "" : "s"} to ${d.place}`).join(", and ")}.` : null;
}

// ---------------------------------------------------------------- Discord

export interface ClanRoom {
  name: string;
  url: string;
  /** This player's Discord name was let in. */
  inside: boolean;
}
/** The clan's own channel on Discord; the server makes it if there is none. `left` is a clan the player just left. */
export async function clanRoom(address: string, left?: string): Promise<ClanRoom | null> {
  return (await ask<{ room: ClanRoom | null }>("discord/clan", { address, clan: left })).data?.room ?? null;
}

/** Read the link that /link in Discord gave. The server checks that it is real. */
export function readLink(token: string): DiscordLink | null {
  try {
    const bytes = Uint8Array.from(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const l = JSON.parse(new TextDecoder().decode(bytes)) as DiscordLink;
    return typeof l.id === "string" && typeof l.name === "string" && l.until > Date.now() ? l : null;
  } catch {
    return null;
  }
}

export async function linkDiscord(a: Account, token: string): Promise<string> {
  const l = readLink(token);
  if (!l) throw new Error("that link has run out. Use /link in Discord for a new one");
  const r = await ask<{ name: string }>("discord/link", { address: a.address, token, signature: await signNote(a, discordMessage(a.address, l.id, l.name)) });
  if (!r.data) throw new Error(r.error || "the game's server is not answering");
  return r.data.name;
}

/** The Discord name tied to this player, if today's fingerprint was given. `end` unties it. */
export async function discordName(a: Account, end = false): Promise<string | null> {
  const p = passOf(a.address);
  if (!p) return null;
  return (await ask<{ name: string | null }>("discord/linked", { address: a.address, end, ...p })).data?.name ?? null;
}

// Jarvis in Discord. A player links their Discord name to their base once, from inside the game; after that they can talk
// to him, and have him send warriors under the standing orders they gave him. Every clan has its own channel (server/rooms.ts)
// that hears the clan's news; a leader can have it in a channel of their own as well. Nothing said in Discord can do more than those orders allow: attacking still needs the player, in the
// game, with their fingerprint.
//
// Discord calls POST /api/discord for every command and signs the call; an unsigned one is turned away. It wants an answer
// within 3 seconds, so he says he is thinking and writes the real answer into that message afterwards.
//
// Writing "@Jarvis ..." works too. Discord does not call us for ordinary messages, so server/listen.mjs, a small program that
// is always on, hears them and passes them to POST /api/discord/heard.
//
// Environment: DISCORD_APP_ID, DISCORD_PUBLIC_KEY, DISCORD_BOT_TOKEN, DISCORD_GUILD_ID. tools/discord-setup.mjs registers the commands.

import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { discordMessage, type DiscordLink, type JarvisReply } from "../src/chain/jarvisRules";
import { ruleIntel, type Seen } from "../src/sim/Intel";
import { PLACES } from "../src/world/catalogue";
import { fail, json, type Ctx } from "./api";
import { discordOpen, plain, reach, say, type Env, type Said } from "./discordApi";
import { converse, find, infoOf, passed, pick, readClan, readWorld, refusal, total, type Held, type Spot } from "./jarvis";
import { sendFor } from "./orders";
import { refresh, roomKey, roomOf, type Room } from "./rooms";
import type { Host, Store } from "./store";

type Json = Record<string, any>;

/** Only the asker sees it. */
const PRIVATE = 64;
const LINK_MS = 15 * 60_000;

// ---------------------------------------------------------------- who is who

const secret = (c: Ctx) => createHmac("sha256", c.key.getSecretKey()).update("whiteout discord link").digest();
const seal = (c: Ctx, body: string) => createHmac("sha256", secret(c)).update(body).digest("base64url");

function makeLink(c: Ctx, who: { id: string; name: string }): string {
  const body = Buffer.from(JSON.stringify({ ...who, until: Date.now() + LINK_MS } satisfies DiscordLink)).toString("base64url");
  return `${body}.${seal(c, body)}`;
}
function openLink(c: Ctx, token: unknown): DiscordLink | null {
  const [body, mark] = String(token ?? "").split(".");
  const good = Buffer.from(seal(c, body ?? ""));
  const given = Buffer.from(mark ?? "");
  if (!body || good.length !== given.length || !timingSafeEqual(good, given)) return null;
  const l = JSON.parse(Buffer.from(body, "base64url").toString()) as DiscordLink;
  return l.until > Date.now() ? l : null;
}

interface Known {
  id: string;
  name: string;
}
const byUser = (id: string) => `discord/user/${id}`;
const byPlayer = (address: string) => `discord/player/${address}`;

async function unlink(store: Store, address: string) {
  const old = await store.get<Known>(byPlayer(address));
  if (old) await Promise.all([store.remove(byUser(old.id)), store.remove(talkKey(old.id))]);
  await store.remove(byPlayer(address));
}

/** The player, in the game, says that this Discord user is them. */
export async function link(c: Ctx, env: Env, host: Host, address: string, body: Json) {
  if (!host.store || !discordOpen(env)) return fail(503, "Discord is not set up");
  const l = openLink(c, body.token);
  if (!l) return fail(410, "That link has run out. Use /link in Discord for a new one.");
  try {
    await verifyPersonalMessageSignature(discordMessage(address, l.id, l.name), String(body.signature), { address, client: c.client });
  } catch {
    return fail(401, "that signature does not match");
  }
  // One Discord name for one player, both ways.
  await unlink(host.store, address);
  const other = await host.store.get<string>(byUser(l.id));
  if (other) await host.store.remove(byPlayer(other));
  await host.store.set(byUser(l.id), address);
  await host.store.set(byPlayer(address), { id: l.id, name: l.name } satisfies Known);
  host.later(refresh(c, env, host.store, address)); // their clan's channel opens for them
  return json(200, { name: l.name });
}

/** Which Discord name is tied to this player, and untie it when asked. Shown only to the player. */
export async function linked(c: Ctx, env: Env, host: Host, address: string, body: Json) {
  if (!host.store) return json(200, { name: null });
  if (!(await passed(c, address, body.until, body.pass))) return fail(401, "sign in to Jarvis again");
  if (body.end === true) {
    await unlink(host.store, address);
    host.later(refresh(c, env, host.store, address));
  }
  return json(200, { name: (await host.store.get<Known>(byPlayer(address)))?.name ?? null });
}

// ---------------------------------------------------------------- what was just said

/** The last few lines with one Discord user, so that "yes, do it" means something. Only their latest talk is kept, and not for long. */
interface Chat {
  of: string;
  /** The channel, or "private" for answers only they see: what was said there must not come up where others read. */
  where: string;
  at: number;
  lines: { role: "user" | "assistant"; content: string }[];
}
const CHAT_MS = 30 * 60_000;
const talkKey = (id: string) => `talk/${id}`;

async function linesOf({ store, user, where }: Talk, address: string): Promise<Chat["lines"]> {
  const t = await store.get<Chat>(talkKey(user)).catch(() => null);
  return t && t.of === address && t.where === where && Date.now() - t.at < CHAT_MS ? t.lines : [];
}
/** Losing this must never cost the player the answer itself. */
async function keepLines(talk: Talk, address: string, asked: string, reply: string) {
  try {
    const lines: Chat["lines"] = [...(await linesOf(talk, address)), { role: "user", content: asked.slice(0, 400) }, { role: "assistant", content: reply.slice(0, 600) }];
    await talk.store.set(talkKey(talk.user), { of: address, where: talk.where, at: Date.now(), lines: lines.slice(-6) } satisfies Chat);
  } catch (e) {
    console.error("discord talk:", (e as Error).message);
  }
}

// ---------------------------------------------------------------- commands

function signedByDiscord(env: Env, text: string, headers: Headers) {
  try {
    const at = headers.get("x-signature-timestamp") ?? "";
    if (Math.abs(Date.now() / 1000 - Number(at)) > 300) return false;
    // The key arrives as 32 plain bytes; this is the wrapping node wants round them.
    const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(env.DISCORD_PUBLIC_KEY!, "hex")]), format: "der", type: "spki" });
    return verify(null, Buffer.from(at + text), key, Buffer.from(headers.get("x-signature-ed25519") ?? "", "hex"));
  } catch {
    return false;
  }
}

const button = (label: string, custom_id: string) => ({ type: 2, style: 1, label, custom_id });
const open = (label: string, url: string) => ({ type: 2, style: 5, label, url });
const row = (...components: object[]) => [{ type: 1, components }];

// What he can be asked for, however it reached him.
interface Talk {
  c: Ctx;
  env: Env;
  store: Store;
  site: string;
  /** The Discord user, and where the talk is (see Chat). */
  user: string;
  where: string;
}

async function answer(talk: Talk, address: string, question: string): Promise<Said> {
  const { c, env, site } = talk;
  const r = await converse(c, env, address, question.slice(0, 400), await linesOf(talk, address));
  const a = (await r.json()) as JarvisReply & { error?: string };
  if (r.status === 409) return say("You have no base yet. Open the game and set one up at any place.", row(open("Open the game", `${site}/?map`)));
  if (!r.ok) return say(r.status === 429 ? "That is a lot of questions. Give me a while." : "I could not get an answer out. Ask me again in a moment.");
  await keepLines(talk, address, question, `${a.reply}${a.did.length ? ` (${a.did.join(". ")}.)` : ""}`);
  const o = a.offer;
  const n = o ? total(o.force) : 0;
  const ask = !o ? [] : o.action === "reinforce" ? row(button(`Send ${n} to ${infoOf.get(o.key)?.[0]}`.slice(0, 80), `send:${o.key}:${n}`)) : row(open(o.action === "march" ? "March, in the game" : "Do it in the game", `${site}/?map&talk`));
  return say(`${spoken(a.reply)}${a.did.length ? `\n-# ${a.did.join(". ")}.` : ""}`, ask);
}

async function dispatch({ c, site }: Talk, address: string, place: unknown, n: number): Promise<Said> {
  const w = await readWorld(c, address);
  if (!w) return say("You have no base yet.");
  const at = w.held.find((h) => h.key === find(place));
  if (!at || at.holder !== address) return say("You do not hold that place, so I cannot send anyone there.");
  if (!w.orders) return say("I have no standing orders from you. Give them in the game, under Orders, and I can send warriors from here.", row(open("Give orders", `${site}/?map&talk=orders`)));
  const no = refusal(w, n);
  if (no) return say(`I cannot: ${no}.`);
  await sendFor(c, w.base, at.id, pick(w.home, n));
  return say(`${n} warrior${n === 1 ? " is" : "s are"} on the way to ${at.name}. ${total(at.walls) + n} now stand on its walls, and I may send ${w.orders.left - n} more.`);
}

const STRANGER = "I do not know which base is yours yet. Use /link first.";
const failed = (e: unknown) => {
  console.error("discord:", (e as Error).message);
  return say("That did not go through. Try again in a moment.");
};

export async function discord(env: Env, host: Host, c: Ctx | null, site: string, text: string, headers: Headers): Promise<Response> {
  if (!discordOpen(env)) return fail(503, "Discord is not set up");
  if (!signedByDiscord(env, text, headers)) return fail(401, "not from Discord");
  const i = JSON.parse(text) as Json;
  if (i.type === 1) return json(200, { type: 1 });
  const store = host.store;
  const user = i.member?.user ?? i.user;
  const now = (content: string, components: object[] = []) => json(200, { type: 4, data: { ...say(content, components), flags: PRIVATE } });
  if (!c?.d.territory || !store || !user?.id) return now("The game's server is not ready. Try again later.");
  const opts: Json = Object.fromEntries((i.data?.options ?? []).map((o: Json) => [o.name, o.value]));
  const talk: Talk = { c, env, store, site, user: String(user.id), where: opts.share ? String(i.channel_id ?? i.channel?.id ?? "") : "private" };

  // Names of places as they are typed.
  if (i.type === 4) {
    const q = String(opts.place ?? "").toLowerCase();
    return json(200, { type: 8, data: { choices: PLACES.filter((p) => p[0].toLowerCase().includes(q)).slice(0, 25).map((p) => ({ name: p[0], value: p[0] })) } });
  }

  const id = String(user.id);
  const command = i.type === 2 ? String(i.data?.name) : "";
  if (command === "link") {
    const name = plain(String(user.username ?? "")).slice(0, 40) || "someone";
    return now("Open the game with this button and confirm there. It is only for you, and works for 15 minutes.", row(open("Link my base", `${site}/?map&discord=${makeLink(c, { id, name })}`)));
  }

  /** Answer now that he is thinking, and write the answer in when it is there. */
  const think = (work: () => Promise<Said>, flags = PRIVATE) => {
    host.later(
      work()
        .catch(failed)
        .then((m) => reach(env, "PATCH", `/webhooks/${env.DISCORD_APP_ID}/${i.token}/messages/@original`, m)),
    );
    return json(200, { type: 5, data: { flags } });
  };
  /** Every other command is about the player's own base. */
  const asPlayer = (work: (address: string) => Promise<Said>, flags = PRIVATE) =>
    think(async () => {
      const address = await store.get<string>(byUser(id));
      return address ? work(address) : say(STRANGER);
    }, flags);

  if (command === "unlink")
    return asPlayer(async (address) => {
      await unlink(store, address);
      await refresh(c, env, store, address);
      return say("Done. This Discord name is no longer tied to your base.");
    });
  if (command === "jarvis")
    return asPlayer(async (address) => {
      const m = await answer(talk, address, String(opts.question ?? ""));
      return opts.share ? { ...m, content: `**${plain(String(opts.question))}**\n${m.content}`.slice(0, 1900) } : m;
    }, opts.share ? 0 : PRIVATE);
  const send = (place: unknown, n: number) => asPlayer((address) => dispatch(talk, address, place, n));
  if (command === "send") return send(opts.place, Number(opts.warriors));
  if (i.type === 3) {
    const [what, key, n] = String(i.data?.custom_id).split(":");
    if (what === "send") return send(key, Number(n));
  }
  if (command === "news")
    return asPlayer(async (address) => {
      const w = await readWorld(c, address, []);
      if (!w?.clan) return say("You are not in a clan yet.");
      if ((await readClan(c, w.clan.id)).leader !== address) return say("Only the clan's leader can choose where its news goes.");
      const key = `clan/${w.clan.id}`;
      const room = await store.get<Room>(roomKey(w.clan.id));
      const old = (await store.get<Clan>(key)) ?? NEW;
      if (opts.on === false) {
        if (room) await store.set(key, { ...old, channel: null, by: null } satisfies Clan);
        else await store.remove(key);
        return say(room ? `${plain(w.clan.name)}'s news goes only to its own channel now, #${room.name}.` : `${plain(w.clan.name)}'s news no longer goes to Discord.`);
      }
      const channel = String(i.channel_id ?? i.channel?.id ?? "");
      if (channel === room?.channel) return say("This is the clan's own channel: its news comes here already.");
      const { ok } = await reach(env, "POST", `/channels/${channel}/messages`, say(`News of **${plain(w.clan.name)}** arrives here from now on: when a place is attacked, held or lost.`));
      if (!ok) return say("I am not allowed to write in this channel. Give me the View Channel and Send Messages permissions here, then try again.");
      await store.set(key, { ...old, channel, by: address } satisfies Clan);
      return say("Done.");
    });
  return now("I do not know that command.");
}

/** His own words: they may hold names, but keep their brackets and quotes. */
const spoken = (s: string) => s.replace(/[*_~`|<>@\[\]#]/g, "");

// ---------------------------------------------------------------- "@Jarvis ..."

/** server/listen.mjs proves itself with the bot's token, which both of them have. */
function fromListener(env: Env, text: string, headers: Headers) {
  const at = headers.get("x-heard-at") ?? "";
  if (!(Math.abs(Date.now() - Number(at)) < 60_000)) return false;
  const good = createHmac("sha256", env.DISCORD_BOT_TOKEN!).update(`${at}.${text}`).digest();
  const given = Buffer.from(headers.get("x-heard-mark") ?? "", "hex");
  return good.length === given.length && timingSafeEqual(good, given);
}

const SEND = /^(?:please\s+)?send\s+(\d{1,6})\s+(?:(?:more\s+)?(?:warriors?|troops?|soldiers?|men)\s+)?to\s+(?:the\s+)?(.+?)[\s.!]*$/i;

const WRONG_JARVIS = "I heard my name but not your words. Discord lists two Jarvises when you type @: pick the one with the crystal picture, not the role, and ask again. /jarvis works too.";

/** Someone wrote to @Jarvis, or to him in private. He answers where he was asked. */
export async function heard(env: Env, host: Host, c: Ctx | null, site: string, text: string, headers: Headers): Promise<Response> {
  const store = host.store;
  if (!discordOpen(env) || !c?.d.territory || !store) return fail(503, "Discord is not set up");
  if (!fromListener(env, text, headers)) return fail(401, "not from the listener");
  const m = JSON.parse(text) as { id: string; channel: string; user: string; text: string; role?: boolean };
  if (![m.id, m.channel, m.user].every((x) => /^\d{1,20}$/.test(x))) return fail(400, "bad message");
  // Heard twice, he still answers, and sends, once.
  if (!(await store.claim(`heard/${m.id}`, 1))) return json(200, { again: true });
  const asked = String(m.text ?? "")
    .replace(/<[@#][!&]?\d+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const reply = async (): Promise<Said> => {
    if (m.role && !asked) return say(WRONG_JARVIS);
    const address = await store.get<string>(byUser(m.user));
    if (!address) return say(STRANGER);
    if (!asked) return say("Yes? Ask me about your base, your clan or the world, or tell me to send warriors to a place you hold.");
    const talk: Talk = { c, env, store, site, user: m.user, where: m.channel };
    const [, n, place] = SEND.exec(asked) ?? [];
    if (!place || !find(place)) return answer(talk, address, asked);
    const said = await dispatch(talk, address, place, Number(n));
    await keepLines(talk, address, asked, said.content);
    return said;
  };
  host.later(
    (async () => {
      await reach(env, "POST", `/channels/${m.channel}/typing`);
      const said = await reply().catch(failed);
      await reach(env, "POST", `/channels/${m.channel}/messages`, { ...said, message_reference: { message_id: m.id, fail_if_not_exists: false }, allowed_mentions: { parse: [], replied_user: true } });
    })(),
  );
  return json(200, { heard: true });
}

/** Marks of messages answered long ago, and talks that are over. A Discord id holds the time it was made. */
async function forget(store: Store) {
  const talks = await store.list("talk/");
  const from = Math.floor(Math.random() * talks.length);
  await Promise.all(
    [...talks.slice(from), ...talks.slice(0, from)].slice(0, 50).map(async (k) => {
      const t = await store.get<Chat>(k);
      if (t && Date.now() - t.at > CHAT_MS) await store.remove(k);
    }),
  );
  const old = (await store.list("heard/")).filter((k) => Number(BigInt(k.slice(6)) >> 22n) + 1420070400000 < Date.now() - 600_000);
  await Promise.all(old.slice(0, 200).map((k) => store.remove(k)));
}

// ---------------------------------------------------------------- news

interface Clan {
  /** A channel the leader chose with /news, besides the clan's own; and that leader: it stops when they leave the clan. */
  channel: string | null;
  by: string | null;
  /** What was held at the last look; null before the first one. */
  seen: Seen[] | null;
  /** The march number an alarm was already raised for, by place. */
  alarms: Record<string, number>;
}
const NEW: Clan = { channel: null, by: null, seen: null, alarms: {} };

/** Tell the player's clan channel what Jarvis did for them, if the clan has one and the player is linked. */
export async function tell(env: Env, store: Store, address: string, said: string) {
  if (!discordOpen(env)) return;
  const who = await store.get<Known>(byPlayer(address));
  if (!who) return;
  // A private message: it is about their own base.
  const r = await reach(env, "POST", "/users/@me/channels", { recipient_id: who.id });
  if (r.ok) await reach(env, "POST", `/channels/${r.data.id}/messages`, say(spoken(said)));
}

/** What changed at each clan's places since the last look. */
export async function alertClans(c: Ctx, env: Env, store: Store, spots: Spot[], held: (ours: Set<string>) => Promise<Held[]>, until: number) {
  if (!discordOpen(env)) return;
  await forget(store);
  const all = [...new Set([...(await store.list("clan/")), ...(await store.list("home/"))].map((k) => k.slice(5)))];
  // Not every clan fits when there are many: start somewhere else each time.
  const from = Math.floor(Math.random() * all.length);
  for (const id of [...all.slice(from), ...all.slice(0, from)]) {
    if (Date.now() > until) break;
    await one(id).catch((e) => console.error("news:", id.slice(0, 8), e.message));
  }
  async function one(id: string) {
    const key = `clan/${id}`;
    const clan = await readClan(c, id);
    const ours = new Set(clan.members);
    const room = await roomOf(env, store, clan);
    const k = (await store.get<Clan>(key)) ?? NEW;
    const chosen = k.by && ours.has(k.by) ? { channel: k.channel, by: k.by } : { channel: null, by: null };
    const targets = [room?.channel, chosen.channel].filter((x): x is string => !!x);
    if (!targets.length) {
      await store.remove(key);
      return;
    }
    const before = k.seen ?? [];
    const walls = new Map((await held(ours)).map((h) => [h.key, total(h.walls)]));
    const running = (o: Json) => !!o.march && Date.now() <= Number(o.march.expires_at);
    const watched = spots.filter((s) => s.o && ((s.o.holder && ours.has(s.o.holder)) || before.some((x) => x.key === s.key)));
    // An attack still being fought has no result yet: it gets an alarm now, and its result next time.
    const now = watched.map((s) => ({ key: s.key, name: infoOf.get(s.key)?.[0] ?? s.key, marches: Number(s.o!.marches) - Number(running(s.o!)), holder: (s.o!.holder as string | null) ?? null, garrison: walls.get(s.key) ?? 0, holderName: null }));
    const lines = watched
      .filter((s) => running(s.o!) && ours.has(s.o!.holder) && k.alarms[s.key] !== Number(s.o!.marches))
      .map((s) => `**${infoOf.get(s.key)?.[0]}** is under attack right now, by ${total((s.o!.march.force as string[]).map(Number))} warriors. ${walls.get(s.key) ?? 0} of ours hold the wall.`);
    if (before.length) lines.push(...ruleIntel({ me: "", clan: clan.members, before, now, home: 0 }).filter((n) => n.level > 1).map((n) => n.text));
    const taken = k.seen ? now.filter((n) => n.holder && ours.has(n.holder) && !before.some((s) => s.key === n.key && s.holder && ours.has(s.holder))) : [];
    lines.push(...taken.map((n) => `**${n.name}** is ours. ${n.garrison} warriors hold it.`));
    if (lines.length) {
      const sent = await Promise.all(targets.map((t) => reach(env, "POST", `/channels/${t}/messages`, say(lines.join("\n")))));
      // Its own channel was deleted in Discord: forget it, and a new one is made when the clan card is next opened.
      if (room && sent[0].status === 404) await store.remove(roomKey(id));
      if (!sent.some((x) => x.ok)) return;
    }
    await store.set(key, {
      ...chosen,
      seen: now.filter((n) => n.holder && ours.has(n.holder)).map(({ key, name, marches, holder }) => ({ key, name, marches, holder })),
      alarms: Object.fromEntries(watched.filter((s) => running(s.o!)).map((s) => [s.key, Number(s.o!.marches)])),
    } satisfies Clan);
  }
}

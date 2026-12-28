// Every clan gets its own channel in the game's Discord server, made the moment the clan is founded. Only members who
// linked their Discord name see it; who joins or leaves the clan gains or loses it. All of it is read from the chain, so
// it does not matter who asks: the game asks when a clan card opens, and the five-minute look round puts right what was missed.
//
// Environment: DISCORD_GUILD_ID, the server's id, besides what server/discord.ts needs. The bot must be allowed to manage
// channels and roles there (tools/discord-setup.mjs prints the link that gives it that).

import { isValidSuiAddress } from "@mysten/sui/utils";
import { fail, json, type Ctx } from "./api";
import { discordOpen, plain, reach, say, type Env } from "./discordApi";
import { clanOf, readClan } from "./jarvis";
import type { Host, Store } from "./store";

export interface Room {
  channel: string;
  name: string;
  /** Brings a player into the game's Discord server. */
  url: string;
  /** Who was let in: player address to Discord id. */
  people: Record<string, string>;
}
type Clan = Awaited<ReturnType<typeof readClan>>;

const VIEW = 1 << 10;
const SEND = 1 << 11;
const HISTORY = 1 << 16;
const INVITE = 1;
const TALK = String(VIEW | SEND | HISTORY);
const MAKING_MS = 60_000;

export const roomsOpen = (env: Env) => discordOpen(env) && !!env.DISCORD_GUILD_ID;
export const roomKey = (clan: string) => `home/${clan}`;

const channelName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "clan";

/** Two requests at once must not make two channels: the first to leave its mark makes it. */
async function mark(store: Store, key: string) {
  if (await store.claim(key, Date.now())) return true;
  const since = await store.get<number>(key);
  if (since && Date.now() - since < MAKING_MS) return false;
  await store.remove(key);
  return store.claim(key, Date.now());
}

async function make(env: Env, store: Store, clan: Clan): Promise<Room | null> {
  const making = `making/${clan.id}`;
  if (!(await mark(store, making))) return null;
  try {
    const there = await store.get<Room>(roomKey(clan.id));
    if (there) return there;
    const guild = env.DISCORD_GUILD_ID!;
    const made = await reach(env, "POST", `/guilds/${guild}/channels`, {
      name: channelName(clan.name),
      type: 0,
      topic: `The clan ${plain(clan.name)} in WHITEOUT. Ask @Jarvis anything, or have him send warriors.`,
      permission_overwrites: [
        { id: guild, type: 0, allow: "0", deny: String(VIEW) }, // everyone
        { id: env.DISCORD_APP_ID, type: 1, allow: String(VIEW | SEND | HISTORY | INVITE), deny: "0" },
      ],
    });
    if (!made.ok) return null;
    const channel = String(made.data.id);
    const invite = await reach(env, "POST", `/channels/${channel}/invites`, { max_age: 0, max_uses: 0 });
    const room: Room = { channel, name: String(made.data.name ?? channelName(clan.name)), url: invite.ok ? `https://discord.gg/${invite.data.code}` : `https://discord.com/channels/${guild}/${channel}`, people: {} };
    await store.set(roomKey(clan.id), room);
    await reach(env, "POST", `/channels/${channel}/messages`, say(`**${plain(clan.name)}** is founded, and this is its channel. I tell you here when one of your places is attacked, held or lost. Ask me things with @Jarvis or /jarvis.`));
    return room;
  } finally {
    await store.remove(making);
  }
}

/** Let in the members who linked their Discord name, and out whoever left. */
async function admit(env: Env, store: Store, clan: Clan, room: Room): Promise<Room> {
  const should: Record<string, string> = {};
  await Promise.all(
    clan.members.map(async (m) => {
      const who = await store.get<{ id: string }>(`discord/player/${m}`);
      if (who) should[m] = who.id;
    }),
  );
  const people = { ...room.people };
  let changed = false;
  for (const [m, id] of Object.entries(room.people)) {
    if (should[m] === id) continue;
    const r = await reach(env, "DELETE", `/channels/${room.channel}/permissions/${id}`);
    if (r.ok || r.status === 404) delete people[m], (changed = true);
  }
  for (const [m, id] of Object.entries(should)) {
    if (people[m]) continue;
    const r = await reach(env, "PUT", `/channels/${room.channel}/permissions/${id}`, { type: 1, allow: TALK, deny: "0" });
    if (r.ok) (people[m] = id), (changed = true);
  }
  const now = { ...room, people };
  if (changed) await store.set(roomKey(clan.id), now);
  return now;
}

/** The clan's channel with the right people in it; made first if there is none and `found` is asked for. */
export async function roomOf(env: Env, store: Store, clan: Clan, found = false): Promise<Room | null> {
  if (!roomsOpen(env)) return null;
  const room = (await store.get<Room>(roomKey(clan.id))) ?? (found && clan.members.length ? await make(env, store, clan) : null);
  return room && admit(env, store, clan, room);
}

/** Put a player's clan channel right after they linked or unlinked their name. */
export async function refresh(c: Ctx, env: Env, store: Store, address: string) {
  const clan = roomsOpen(env) ? await clanOf(c, address) : null;
  return clan && roomOf(env, store, clan, true);
}

/** The game asks after founding, joining or leaving a clan, and when the clan card opens. `clan` is one just left. */
export async function clanRoom(c: Ctx, env: Env, host: Host, address: string, left: unknown) {
  const store = host.store;
  if (!store || !roomsOpen(env)) return json(200, { room: null });
  if (left !== undefined && (typeof left !== "string" || !isValidSuiAddress(left))) return fail(400, "bad clan");
  // Only a clan that already has a channel: an id from a browser never makes one.
  if (left && (await store.get(roomKey(left)))) await roomOf(env, store, await readClan(c, left));
  const room = await refresh(c, env, store, address);
  return json(200, { room: room && { name: room.name, url: room.url, inside: address in room.people } });
}

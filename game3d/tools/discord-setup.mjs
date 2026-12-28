// Tell Discord which commands Jarvis has, and print the links that add him to a server. Run it once, and again whenever
// the commands below change.
//
//   node tools/discord-setup.mjs
//
// Reads DISCORD_APP_ID, DISCORD_BOT_TOKEN and DISCORD_GUILD_ID from game3d/.env or the environment. The token is not printed.
import { loadEnv } from "vite";

const env = { ...loadEnv("development", process.cwd(), ""), ...process.env };
const { DISCORD_APP_ID: app, DISCORD_BOT_TOKEN: token } = env;
if (!app || !token) throw new Error("put DISCORD_APP_ID and DISCORD_BOT_TOKEN in game3d/.env first");
const api = env.DISCORD_API || "https://discord.com/api/v10";

const TEXT = 3;
const WHOLE = 4;
const YESNO = 5;
/** Usable in a server and in a private chat with him. */
const anywhere = { type: 1, integration_types: [0], contexts: [0, 1] };
const COMMANDS = [
  { ...anywhere, name: "link", description: "Tell Jarvis which base is yours" },
  { ...anywhere, name: "unlink", description: "Untie this Discord name from your base" },
  {
    ...anywhere,
    name: "jarvis",
    description: "Ask Jarvis about your base, your clan or the world",
    options: [
      { type: TEXT, name: "question", description: "What do you want to know?", required: true, max_length: 400 },
      { type: YESNO, name: "share", description: "Let everyone here see the answer" },
    ],
  },
  {
    ...anywhere,
    name: "send",
    description: "Send warriors from home to a place you hold",
    options: [
      { type: WHOLE, name: "warriors", description: "How many", required: true, min_value: 1, max_value: 1000 },
      { type: TEXT, name: "place", description: "Where to", required: true, autocomplete: true },
    ],
  },
  {
    type: 1,
    integration_types: [0],
    contexts: [0],
    name: "news",
    description: "Send your clan's news to this channel as well (clan leaders)",
    default_member_permissions: String(1 << 4), // people who may manage channels
    options: [{ type: YESNO, name: "on", description: "On, or off", required: true }],
  },
];

const r = await fetch(`${api}/applications/${app}/commands`, { method: "PUT", headers: { "content-type": "application/json", authorization: `Bot ${token}` }, body: JSON.stringify(COMMANDS) });
if (!r.ok) throw new Error(`Discord answered ${r.status}: ${(await r.text()).slice(0, 400)}`);
console.log("commands ready:", (await r.json()).map((c) => `/${c.name}`).join(" "));
// View Channel, Send Messages, Read Message History; and in the game's own server Manage Channels, Manage Roles and Create
// Invite, to make each clan's channel and decide who sees it.
const TALK = (1 << 10) | (1 << 11) | (1 << 16);
const RUN = TALK | (1 << 4) | (1 << 28) | 1;
const invite = (permissions, guild) => `https://discord.com/oauth2/authorize?client_id=${app}&scope=bot+applications.commands&permissions=${permissions}${guild ? `&guild_id=${guild}` : ""}`;
const { DISCORD_GUILD_ID: guild } = env;
if (!guild) console.log("DISCORD_GUILD_ID is not set: clans get no channel of their own until it is the id of the game's server");
else {
  const there = await fetch(`${api}/guilds/${guild}`, { headers: { authorization: `Bot ${token}` } });
  console.log(there.ok ? `he is in the game's server, ${(await there.json()).name}` : "he is not in the game's server yet: open the first link below");
}
console.log(`add him to the game's own server: ${invite(RUN, guild)}`);
console.log(`for clans that want their news in a server of their own: ${invite(TALK)}`);

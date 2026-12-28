// Jarvis's ears in Discord. Commands like /jarvis reach the site by themselves; ordinary messages do not, so for "@Jarvis ..."
// this small program stays connected and passes on what was written to him. It must always be running, on one computer:
// a small host for bots will do. It is this one file, needs Node 22 or newer, and installs nothing.
//
//   node server/listen.mjs
//
// Environment (or game3d/.env): DISCORD_BOT_TOKEN, and SITE if it is not the live site. If the host sets PORT, it answers
// there that it is up. It passes on only messages that mention him or are sent to him in private, and keeps nothing.
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";

if (existsSync(".env")) process.loadEnvFile(".env"); // what is already set wins
const token = process.env.DISCORD_BOT_TOKEN;
const site = (process.env.SITE || "https://whiteout.quest").replace(/\/$/, "");
const gateway = process.env.DISCORD_GATEWAY || "wss://gateway.discord.gg";
if (!token) throw new Error("DISCORD_BOT_TOKEN is not set");

const GUILDS = 1;
const GUILD_MESSAGES = 1 << 9;
const DIRECT_MESSAGES = 1 << 12;
/** Discord closes with these when trying again cannot help: a wrong token, or rights this bot does not have. */
const HOPELESS = [4004, 4010, 4011, 4012, 4013, 4014];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let me = null;
let session = null; // { id, url } to go on where a dropped connection stopped
let seq = null;
let up = false;
let tries = 0;
/** The role Discord makes for the bot in each server. It has his name too, and people pick it by mistake. */
const roles = new Set();
const note = (roleList) => roleList?.forEach((r) => r.tags?.bot_id === me && roles.add(r.id));

async function pass(m, text, role) {
  const body = JSON.stringify({ id: m.id, channel: m.channel_id, user: m.author.id, text, role });
  for (let i = 0; i < 3; i++) {
    const at = String(Date.now());
    const mark = createHmac("sha256", token).update(`${at}.${body}`).digest("hex");
    try {
      const r = await fetch(`${site}/api/discord/heard`, { method: "POST", body, headers: { "content-type": "application/json", "x-heard-at": at, "x-heard-mark": mark }, signal: AbortSignal.timeout(20_000) });
      if (r.ok) return;
      console.error("the site answered", r.status);
      if (r.status < 500) return;
    } catch (e) {
      console.error("the site did not answer:", e.message);
    }
    await sleep(1000 * (i + 1));
  }
}

function message(m) {
  if (!m.author || m.author.bot || m.webhook_id) return;
  const named = m.mentions?.some((u) => u.id === me) || !m.guild_id;
  const byRole = m.mention_roles?.some((r) => roles.has(r));
  // Discord hides the words of a message that names only the role: the site is told, so he can say how to reach him.
  if (named || byRole) void pass(m, m.content ?? "", !named);
}

function connect() {
  const ws = new WebSocket(`${session?.url ?? gateway}/?v=10&encoding=json`);
  const send = (op, d) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ op, d }));
  let beat = null;
  let answered = true;
  let over = false;
  const end = (code) => {
    if (over) return;
    over = true;
    up = false;
    clearTimeout(beat);
    clearTimeout(slow);
    if (HOPELESS.includes(code)) {
      console.error("Discord will not let the bot in:", code);
      process.exit(1);
    }
    try {
      ws.close(4000);
    } catch {
      /* already closed */
    }
    const wait = Math.min(60_000, 1000 * 2 ** tries++) * (0.5 + Math.random() / 2);
    setTimeout(connect, wait);
  };
  const slow = setTimeout(() => end(0), 30_000);
  const pulse = (every) => {
    if (!answered) return end(0); // the line is dead, though nobody said so
    answered = false;
    send(1, seq);
    beat = setTimeout(() => pulse(every), every);
  };
  ws.onmessage = ({ data }) => {
    const { op, d, s, t } = JSON.parse(data);
    if (s) seq = s;
    if (op === 10) {
      beat = setTimeout(() => pulse(d.heartbeat_interval), d.heartbeat_interval * Math.random());
      if (session) send(6, { token, session_id: session.id, seq });
      else send(2, { token, intents: GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES, properties: { os: process.platform, browser: "whiteout", device: "whiteout" } });
    } else if (op === 11) answered = true;
    else if (op === 1) send(1, seq);
    else if (op === 7) end(0);
    else if (op === 9) {
      if (!d) (session = null), (seq = null);
      end(0);
    } else if (op === 0) {
      if (t === "READY") {
        me = d.user.id;
        session = { id: d.session_id, url: d.resume_gateway_url };
      }
      if (t === "READY" || t === "RESUMED") {
        clearTimeout(slow);
        tries = 0;
        up = true;
        console.log("listening");
      }
      if (t === "GUILD_CREATE") note(d.roles);
      if (t === "GUILD_ROLE_CREATE" || t === "GUILD_ROLE_UPDATE") note([d.role]);
      if (t === "MESSAGE_CREATE") message(d);
    }
  };
  ws.onclose = (e) => {
    // The session is gone for good: start a new one.
    if ([1000, 1001, 4007, 4009].includes(e.code)) (session = null), (seq = null);
    end(e.code);
  };
  ws.onerror = () => end(0);
}
connect();
if (process.env.PORT) createServer((_, res) => res.writeHead(up ? 200 : 503).end(up ? "listening" : "connecting")).listen(Number(process.env.PORT));

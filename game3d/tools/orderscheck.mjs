// Jarvis acting alone, and Jarvis in Discord, on real testnet through the server's own code. A player takes a place, gives
// him standing orders, and he looks round: he must help a thin wall, stay inside the orders, and stop when they end. Then
// a Discord user is linked, asks, sends warriors, and the clan's channel hears of an attack. "rooms": a new clan gets its own
// channel, only its members see it, and "@Jarvis send ..." written there, heard by the real server/listen.mjs, moves warriors. The language model and
// Discord itself are stand-ins on this computer; the signatures Discord puts on its calls are real ones made here.
//
// Parts of about a minute each; "live" has the real model of game3d/.env and the real memory decide once. Run one after the other: they pay from the same wallet.
//
//   node tools/orderscheck.mjs --part watch|discord|rooms|live [--place yangtze-gorge]
import { spawn } from "node:child_process";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { createServer as http } from "node:http";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { loadEnv } from "vite";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { gateway } from "./fake-gateway.mjs";
import { act, assault, check, env as base, GUARDS, handle, load, made, must, read, sleep, T, tally, vite, W } from "./chain-play.mjs";

const arg = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const key = arg("place", "yangtze-gorge");
const part = arg("part", "watch");
const place = T.places[key];
const { setup } = await load("/server/api.ts");
const { watch, ordersOf } = await load("/server/orders.ts");
const { discordMessage, jarvisMessage } = await load("/src/chain/jarvisRules.ts");
const { PLACES, placeKey } = await load("/src/world/catalogue.ts");
const name = PLACES.find((p) => placeKey(p[0]) === key)[0];

// ---------------------------------------------------------------- the stand-ins
let script = [];
const heard = [];
const posted = [];
const fake = http((req, res) => {
  let s = "";
  req.on("data", (d) => (s += d));
  req.on("end", () => {
    if (req.url.startsWith("/api/")) return void handle(new Request(`http://site${req.url}`, { method: "POST", body: s, headers: req.headers }), env, host).then(async (r) => ((res.statusCode = r.status), res.end(await r.text())));
    const body = JSON.parse(s || "{}");
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/discord")) {
      posted.push({ method: req.method, path: req.url.slice(8), auth: req.headers.authorization, body });
      if (req.url.endsWith("/invites")) return res.end('{"code":"abc"}');
      if (req.url.startsWith("/discord/guilds")) return void setTimeout(() => res.end(JSON.stringify({ id: "9001", name: body.name })), 300);
      return res.end('{"id":"555"}');
    }
    heard.push(body);
    const next = script.shift() ?? { status: 500 };
    if (next.status) return void ((res.statusCode = next.status), res.end('{"error":"no"}'));
    const message = { role: "assistant", content: next.content ?? null };
    if (next.call) message.tool_calls = next.call.map(([fn, args], k) => ({ id: `c${k}`, type: "function", function: { name: fn, arguments: JSON.stringify(args) } }));
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
const here = `http://127.0.0.1:${fake.address().port}`;
const pair = generateKeyPairSync("ed25519");
const env = {
  ...base,
  JARVIS_API_URL: `${here}/v1`,
  JARVIS_API_KEY: "stand-in",
  JARVIS_MODEL: "stand-in",
  DISCORD_API: `${here}/discord`,
  DISCORD_APP_ID: "42",
  DISCORD_BOT_TOKEN: "bot",
  DISCORD_PUBLIC_KEY: pair.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
};
const kept = new Map();
let after = [];
const host = {
  store: { get: async (k) => structuredClone(kept.get(k) ?? null), set: async (k, v) => void kept.set(k, structuredClone(v)), claim: async (k, v) => !kept.has(k) && !!kept.set(k, structuredClone(v)), remove: async (k) => void kept.delete(k), list: async (p) => [...kept.keys()].filter((k) => k.startsWith(p)) },
  later: (w) => after.push(w),
};
const settle = async () => (await Promise.allSettled(after), (after = []));
const c = setup(env);
const look = async () => {
  const r = await watch(c, env, host);
  await settle();
  return r;
};

// ---------------------------------------------------------------- a player with a thin wall
const ann = new Ed25519Keypair();
const ben = new Ed25519Keypair();
const [A, B] = [ann.toSuiAddress(), ben.toSuiAddress()];
const start = await read(place);
if (start.holder || start.march) throw new Error("that place is taken: pick another with --place");
const garrison = async () => {
  const { heldBy, readPlaces } = await load("/server/jarvis.ts");
  const spots = await readPlaces(c);
  return (await heldBy(c, spots, new Set([A, B]))).find((h) => h.key === key)?.walls.reduce((x, y) => x + y, 0) ?? 0;
};
let clan;
try {
  const annBase = made(await must(ann, { action: "create", name: "Lagos, Nigeria" }, "Ann makes a base"), "::base::Base");
  await must(ben, { action: "create", name: "Oslo, Norway" }, "Ben makes a base");
  clan = made(await must(ann, { action: "clan-create", name: "Night Watch" }, "Ann founds a clan"), "::clan::Clan");
  await must(ann, { action: "march", place, force: W(20) }, `Ann marches on ${name}`);
  const won = await assault(ann, place, 20, GUARDS);
  check(won.status === 200 && won.data.checked.won, "and takes it", won.error ?? "");
  const stand = 20 - won.data.checked.attackerLosses[0];
  await must(ann, { action: "withdraw", place, force: W(stand - 5) }, "she leaves only 5 on the wall");
  if (part === "watch") {
    await must(ann, { action: "train", kind: 0, count: 1 }, "and starts training one archer");
    const home = 10 + stand - 5;

    check((await look()).did.length === 0 && (await garrison()) === 5, "without orders he does nothing");
    const greedy = await act(ann, "territory", { action: "orders-give", count: 12, keep: 10, days: 31 });
    check(greedy.status !== 200, "orders cannot last longer than a month", greedy.error);
    const allowed = Math.min(12, home - 10);
    await must(ann, { action: "orders-give", count: 12, keep: 10, days: 1 }, "Ann gives him orders: 12 warriors at most, 10 stay home, one day");
    const o = await ordersOf(c, A);
    check(o?.left === 12 && o.keep === 10 && o.until > Date.now(), "the chain holds them");
    // The archer must be ready by then, by the chain's own clock, which may run a little behind ours.
    await sleep(Math.max(0, Number((await read(annBase)).training.ready_at) - Date.now()) + 3000);

    script = [
      {
        call: [
          ["send_now", { place: name, warriors: 50, why: "x" }],
          ["send_now", { place: "Lake Chad", warriors: 1, why: "x" }],
        ],
      },
      { call: [["send_now", { place: name, warriors: 6, why: "The wall was thin." }]] },
      { content: "Five was too few for that wall." },
    ];
    const first = await look();
    const tools =
      heard
        .at(-1)
        ?.messages.filter((m) => m.role === "tool")
        .map((m) => m.content) ?? [];
    check(/allow only 12/.test(tools[0]) && /not on the list/.test(tools[1]), "too many, or a place that is not hers, is refused", tools.slice(0, 2).join(" "));
    check((await garrison()) === 11 && first.did.some((d) => /sent 6 warriors/.test(d)), "he sends help by himself, and the chain shows it", first.did.join("; "));
    check(
      first.did.some((d) => /collected 1/.test(d)),
      "and collects the finished training",
    );
    const n = heard.length;
    check((await look()).did.length === 0 && heard.length === n, "with the wall firm again he leaves it, and asks no model");
    await must(ann, { action: "withdraw", place, force: W(8) }, "the wall gets thin again");
    script = [];
    const second = await look();
    const sent = Math.min(6, allowed + 9 - 6);
    check((await garrison()) === 3 + sent && second.did.some((d) => d.includes(`sent ${sent} `)), "with no model to ask, the rule sends what the orders still allow", second.did.join("; "));
    const used = heard.length;
    check((await look()).did.length === 0 && heard.length === used, "with nothing left to send he stays quiet");

    await must(ann, { action: "orders-end" }, "Ann ends the orders");
  }

  if (part === "live") {
    const own = loadEnv("development", process.cwd(), "");
    for (const k of Object.keys(env)) if (k.startsWith("JARVIS_")) delete env[k];
    for (const [k, v] of Object.entries(own)) if (k.startsWith("JARVIS_")) env[k] = v;
    const mem = JSON.parse(readFileSync(`${homedir()}/.config/whiteout-deploy/testnet-memwal.json`, "utf8"));
    Object.assign(env, { MEMWAL_ACCOUNT_ID: mem.accountId, MEMWAL_PRIVATE_KEY: mem.key });
    await must(ann, { action: "orders-give", count: 12, keep: 10, days: 1 }, "Ann gives him orders: 12 warriors at most, 10 stay home");
    kept.set(`discord/player/${A}`, { id: "1", name: "ann" });
    const t = Date.now();
    const r = await look();
    const now = await garrison();
    check(r.did.some((d) => /sent \d+ warriors? to/.test(d)) && now > 5 && now <= 17, "the real model sends help within the orders", `${r.did.join("; ")}; wall 5 to ${now}, ${((Date.now() - t) / 1000).toFixed(0)} s`);
    const said = posted.find((p) => p.path === "/channels/555/messages")?.body.content ?? "";
    check(/While you were away I sent/.test(said), "and tells the player what and why", said);
    await must(ann, { action: "orders-end" }, "Ann ends the orders");
  }

  // ---------------------------------------------------------------- the clan's own channel, and "@Jarvis"
  if (part === "rooms") {
    env.DISCORD_GUILD_ID = "600";
    const post = async (route, player, body = {}) => {
      const r = await handle(new Request(`http://site/api/${route}`, { method: "POST", body: JSON.stringify({ address: player.toSuiAddress(), ...body }) }), env, host);
      return { status: r.status, ...(await r.json()) };
    };
    const calls = (method, path) => posted.filter((p) => p.method === method && path.test(p.path));
    check((await post("discord/clan", ben)).room === null && !posted.length, "someone without a clan gets no channel");
    check((await post("discord/clan", ben, { clan })).room === null && !posted.length, "nor can they make one for somebody else's");
    const both = await Promise.all([post("discord/clan", ann), post("discord/clan", ann)]);
    const made = calls("POST", /^\/guilds\/600\/channels$/);
    const room = both.find((x) => x.room)?.room;
    check(made.length === 1 && room?.name === "night-watch" && room.url === "https://discord.gg/abc", "a new clan gets its channel by itself, once, even when asked twice", JSON.stringify(room));
    const shut = made[0].body.permission_overwrites;
    check(shut[0].id === "600" && shut[0].deny === "1024" && shut.length === 2 && shut[1].id === "42", "closed to everyone but him");
    check(/Night Watch\*\* is founded/.test(calls("POST", /^\/channels\/9001\/messages$/)[0]?.body.content), "he says hello in it");

    // Linking is checked in the discord part; here two names are simply known.
    const known = async (player, id, name) => (kept.set(`discord/player/${player.toSuiAddress()}`, { id, name }), kept.set(`discord/user/${id}`, player.toSuiAddress()));
    await known(ann, "9007199254740993", "ann");
    await known(ben, "9007199254740995", "ben");
    const inside = await post("discord/clan", ann);
    check(inside.room.inside && calls("PUT", /9001\/permissions\/9007199254740993$/).length === 1 && !calls("PUT", /40995$/).length, "a linked member is let in, a stranger is not");
    await must(ann, { action: "clan-invite", clan, to: B }, "Ann invites Ben");
    await must(ben, { action: "clan-join", clan }, "Ben joins");
    await look();
    check(calls("PUT", /40995$/).length === 1, "the look round lets him in without anyone asking");
    check(!calls("POST", /9001\/messages$/).slice(1).length, "and says nothing when there is no news");
    await must(ben, { action: "clan-leave", clan }, "Ben leaves");
    await post("discord/clan", ben, { clan });
    check(calls("DELETE", /9001\/permissions\/9007199254740995$/).length === 1, "and the channel closes for him");

    const g = await gateway({ beat: 5000 });
    const ear = spawn(process.execPath, ["server/listen.mjs"], { env: { ...process.env, DISCORD_BOT_TOKEN: "bot", SITE: here, DISCORD_GATEWAY: g.url, PORT: "" }, stdio: ["ignore", "pipe", "inherit"] });
    try {
      await new Promise((r) => ear.stdout.once("data", r));
      let id = BigInt(Date.now() - 1420070400000) << 22n;
      const write = async (content, user = "9007199254740993", more = {}) => {
        const m = { id: String(++id), channel_id: "9001", guild_id: "600", author: { id: user }, mentions: [{ id: "42" }], content: `<@42> ${content}`, ...more };
        const n = calls("POST", /9001\/messages$/).length;
        g.event("MESSAGE_CREATE", m);
        for (let i = 0; i < 300 && calls("POST", /9001\/messages$/).length === n; i++) await sleep(100);
        return { m, said: calls("POST", /9001\/messages$/)[n]?.body };
      };
      check(/\/link first/.test((await write("hello", "5")).said?.content), "@Jarvis from someone he does not know: link first");
      check(/pick the one with the crystal/.test((await write("", undefined, { content: "", mentions: [], mention_roles: ["601"] })).said?.content), "to someone who picked his role instead of him he says how to reach him");
      check(/no standing orders/.test((await write(`send 2 troops to ${name}`)).said?.content), "without orders he sends nobody");
      await must(ann, { action: "orders-give", count: 5, keep: 0, days: 1 }, "Ann gives him orders");
      check(/allow only 5/.test((await write(`send 500 troops to ${name}`)).said?.content), "past the orders he refuses");
      const had = await garrison();
      const { m, said } = await write(`send 2 troops to ${name}`);
      check((await garrison()) === had + 2 && /2 warriors are on the way/.test(said?.content) && said.message_reference.message_id === m.id, `"@Jarvis send 2 troops to ${name}" moves them for real`, said?.content);
      const n = posted.length;
      g.event("MESSAGE_CREATE", m);
      await sleep(3000);
      check((await garrison()) === had + 2 && posted.length === n, "the same message heard twice counts once");
      script = [{ content: "Your wall is firm, @everyone." }];
      const talk = await write("how is my wall?");
      check(talk.said?.content === "Your wall is firm, everyone." && talk.said.allowed_mentions.parse.length === 0, "and any question gets his answer", talk.said?.content);
      const told = () => heard.at(-1).messages.slice(1).map((x) => x.content);
      script = [{ content: "Then keep it so." }];
      await write("and now?");
      check(told().includes("how is my wall?") && told().includes("Your wall is firm, @everyone.") && told().at(-1) === "and now?", "a follow-up reaches him with what was said before", JSON.stringify(told()));
      script = [{ content: "Hello." }];
      const elsewhere = calls("POST", /9002\/messages$/).length;
      g.event("MESSAGE_CREATE", { id: String(++id), channel_id: "9002", guild_id: "600", author: { id: "9007199254740993" }, mentions: [{ id: "42" }], content: "<@42> hi" });
      for (let i = 0; i < 300 && calls("POST", /9002\/messages$/).length === elsewhere; i++) await sleep(100);
      check(told().length === 1, "but not in another channel", JSON.stringify(told()));
      const text = JSON.stringify({ id: "1", channel: "9001", user: "9007199254740993", text: "send 1 to x" });
      const mark = createHmac("sha256", "guess").update(`${Date.now()}.${text}`).digest("hex");
      const forged = await handle(new Request("http://site/api/discord/heard", { method: "POST", body: text, headers: { "x-heard-at": String(Date.now()), "x-heard-mark": mark } }), env, host);
      check(forged.status === 401, "nobody else can speak for the listener");
      await must(ann, { action: "orders-end" }, "Ann ends the orders");
    } finally {
      ear.kill();
      g.close();
    }
  }

  // ---------------------------------------------------------------- Discord
  if (part === "discord") {
    const discord = async (body, bad = false) => {
      const text = JSON.stringify(body);
      const at = String(Math.floor(Date.now() / 1000));
      const signature = sign(null, Buffer.from((bad ? "0" : "") + at + text), pair.privateKey).toString("hex");
      const r = await handle(new Request("http://site/api/discord", { method: "POST", body: text, headers: { "x-signature-ed25519": signature, "x-signature-timestamp": at } }), env, host);
      return { status: r.status, ...(await r.json()) };
    };
    const user = { id: "9007199254740993", username: "ann_*x*" };
    const run = async (command, options = {}, who = user) => {
      const t = Date.now();
      const r = await discord({ type: 2, token: "tok", channel_id: "777", member: { user: who }, data: { name: command, options: Object.entries(options).map(([name, value]) => ({ name, value })) } });
      const quick = Date.now() - t;
      await settle();
      return { ...r, quick, said: posted.filter((p) => p.path === "/webhooks/42/tok/messages/@original").at(-1)?.body };
    };
    check((await discord({ type: 1 }, true)).status === 401, "a call Discord did not sign is turned away");
    check((await discord({ type: 1 })).type === 1, "Discord's own test call is answered");
    const unknown = await run("send", { place: name, warriors: 1 });
    check(unknown.type === 5 && /\/link first/.test(unknown.said.content), "a stranger is told to link first", `answered in ${unknown.quick} ms`);
    const l = await run("link");
    const token = new URL(l.data.components[0].components[0].url).searchParams.get("discord");
    const post = async (route, body) => {
      const r = await handle(new Request(`http://site/api/${route}`, { method: "POST", body: JSON.stringify({ address: A, ...body }) }), env, host);
      return { status: r.status, ...(await r.json()) };
    };
    const who = JSON.parse(Buffer.from(token.split(".")[0], "base64url"));
    const good = (await ann.signPersonalMessage(discordMessage(A, who.id, who.name))).signature;
    check((await post("discord/link", { token, signature: (await ben.signPersonalMessage(discordMessage(A, who.id, who.name))).signature })).status === 401, "nobody can link a base they do not own");
    const forged = `${Buffer.from(JSON.stringify({ ...who, id: "1" })).toString("base64url")}.${token.split(".")[1]}`;
    check((await post("discord/link", { token: forged, signature: good })).status === 410, "a changed link does not work");
    check((await post("discord/link", { token, signature: good })).name === who.name && who.name === "ann_x".replace("_", ""), "Ann links her Discord name", who.name);
    const until = Date.now() + 3_600_000;
    const pass = (await ann.signPersonalMessage(jarvisMessage(A, until))).signature;
    check((await post("discord/linked", { until, pass })).name === who.name && (await post("discord/linked", { until, pass: good })).status === 401, "only she can see which name is linked");

    const none = await run("send", { place: name, warriors: 1 });
    check(/no standing orders/.test(none.said.content), "without orders he sends nobody", none.said.content);
    await must(ann, { action: "orders-give", count: 5, keep: 0, days: 7 }, "Ann gives him orders");
    const most = await run("send", { place: name, warriors: 6 });
    check(/allow only 5/.test(most.said.content), "past the orders he refuses in Discord too", most.said.content);
    const had = await garrison();
    const go = await run("send", { place: name, warriors: 2 });
    check((await garrison()) === had + 2 && /2 warriors are on the way/.test(go.said.content), "/send moves them for real", go.said.content);
    script = [{ call: [["send_now", { place: name, warriors: 1, why: "She asked." }]] }, { content: "One more is on the wall, @everyone." }];
    const talk = await run("jarvis", { question: `Send one more to ${name}` });
    check((await garrison()) === had + 3 && /Sent 1 warrior/.test(talk.said.content) && !talk.said.content.includes("@") && talk.data.flags === 64, "/jarvis answers privately, acts under the orders, and pings nobody", JSON.stringify(talk.said.content));
    script = [{ call: [["offer_action", { action: "march", place: "Angel Falls", warriors: 3, why: "x" }]] }, { content: "Angel Falls is next." }];
    const offer = await run("jarvis", { question: "What next?" });
    check(/map&talk/.test(offer.said.components[0]?.components[0].url ?? ""), "a march still has to be made in the game");
    const typed = await discord({ type: 4, member: { user }, data: { name: "send", options: [{ name: "place", value: "yang" }] } });
    check(
      typed.data.choices.some((x) => x.value === "Yangtze Gorge"),
      "place names complete as they are typed",
    );

    const news = await run("news", { on: true });
    check(news.said.content === "Done." && posted.some((p) => p.path === "/channels/777/messages" && p.auth === "Bot bot"), "the leader connects a channel to the clan");
    await look();
    await must(ben, { action: "march", place, force: W(30) }, "Ben marches on Ann's wall");
    const from = posted.length;
    await look();
    const alarm = posted.slice(from).find((p) => p.path === "/channels/777/messages")?.body.content ?? "";
    check(/under attack right now, by 30/.test(alarm), "the channel hears of it while it happens", alarm);
    const again = posted.length;
    await look();
    check(posted.length === again, "and only once");
    const fell = await assault(ben, place, 30, [await garrison(), 0, 0]);
    const before = posted.length;
    await look();
    const result = posted.slice(before).find((p) => p.path === "/channels/777/messages")?.body.content ?? "";
    check(fell.status === 200 && (fell.data.checked.won ? /fell to/ : /held/).test(result), "and how it ended", result);

    await must(ann, { action: "orders-end" }, "Ann ends the orders");
    check(/no standing orders/.test((await run("send", { place: name, warriors: 1 })).said.content.toLowerCase()) || /do not hold/.test(posted.at(-1).body.content), "after that he can send nobody");
    await run("unlink");
    check(/\/link first/.test((await run("send", { place: name, warriors: 1 })).said.content), "/unlink unties the name");
  }
} finally {
  // Leave the place empty again.
  const holder = (await read(place)).holder;
  if (holder) {
    const left = await garrison();
    await must(holder === B ? ben : ann, { action: "withdraw", place, force: W(left) }, "the place is left empty");
  }
}
void clan;
await vite.close();
fake.close();
console.log(tally.failed ? `${tally.failed} FAILED` : "all passed");
process.exit(tally.failed ? 1 : 0);

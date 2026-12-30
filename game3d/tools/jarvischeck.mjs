// Jarvis the agent, through the server route: real testnet state and real Walrus Memory. The language model is a scripted
// stand-in, so this proves everything around the model (sign-in, facts, memory, which offers are let through) and not how
// well a model talks. With --live it also asks each real model set in game3d/.env a few questions and prints the answers.
//
//   node tools/jarvischeck.mjs [--live]
import { readFileSync } from "node:fs";
import { createServer as http } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { fromBase64 } from "@mysten/sui/utils";
import { createServer, loadEnv } from "vite";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK !== "testnet") throw new Error("this check is for testnet");
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
// The stand-in model: `script` holds what it says next, `heard` everything it was sent.
let script = [];
const scripts = {};
const heardIn = {};
const heard = [];
const fake = http((req, res) => {
  let s = "";
  req.on("data", (d) => (s += d));
  req.on("end", () => {
    const said = { auth: req.headers.authorization, ...JSON.parse(s) };
    const turnNo = /-(\d+)$/.exec(said.model)?.[1]; // the two-model tests run beside the others, each with its own script
    (turnNo ? (heardIn[turnNo] ??= []) : heard).push(said);
    const next = (turnNo ? scripts[turnNo] : script).shift() ?? { content: "Done." };
    if (next.hang) return; // never answers
    if (next.status) return void ((res.statusCode = next.status), res.end('{"error":"no"}'));
    const message = { role: "assistant", content: next.content ?? null, reasoning_content: "thinking..." };
    if (next.call) message.tool_calls = next.call.map(([name, args], i) => ({ id: `c${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } }));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { handle } = await vite.ssrLoadModule("/server/api.ts");
const { jarvisMessage } = await vite.ssrLoadModule("/src/chain/jarvisRules.ts");
const mem = JSON.parse(readFileSync(join(homedir(), ".config", "whiteout-deploy", "testnet-memwal.json"), "utf8"));
const env = {
  VITE_SUI_NETWORK: NETWORK,
  SUI_SPONSOR_KEY: wallet("sponsor").getSecretKey(),
  MEMWAL_ACCOUNT_ID: mem.accountId,
  MEMWAL_PRIVATE_KEY: mem.key,
  JARVIS_API_URL: `http://127.0.0.1:${fake.address().port}/v1`,
  JARVIS_API_KEY: "stand-in",
  JARVIS_MODEL: "stand-in",
};
const client = new SuiGrpcClient({ network: NETWORK, baseUrl: RPC });
const post = async (route, body, e = env) => {
  const r = await handle(new Request(`http://x/api/${route}`, { method: "POST", body: JSON.stringify(body) }), e);
  return { status: r.status, ...(await r.json()) };
};
const ann = new Ed25519Keypair();
const address = ann.toSuiAddress();
const act = async (body) => {
  const r = await post("territory", { address, ...body });
  if (r.status !== 200) throw new Error(`${body.action}: ${r.error}`);
  const bytes = fromBase64(r.bytes);
  const out = await client.executeTransaction({ transaction: bytes, signatures: [(await ann.signTransaction(bytes)).signature, r.signature] });
  await client.waitForTransaction({ digest: out.Transaction.digest });
};
const until = Date.now() + 3_600_000;
const pass = (await ann.signPersonalMessage(jarvisMessage(address, until))).signature;
const ask = (q, more = {}, e = env) => post("jarvis", { address, ask: q, until, pass, ...more }, e);

// The offers below are about these two. A march that another check left there locks a place for ten minutes.
const { territory } = JSON.parse(readFileSync(new URL("../src/chain/deployments.json", import.meta.url), "utf8")).testnet;
for (const key of ["lake-chad", "victoria-falls"]) {
  const { json: o } = (await client.getObject({ objectId: territory.places[key], include: { json: true } })).object;
  const left = Math.ceil((Number(o.march?.expires_at ?? 0) - Date.now()) / 1000);
  if (o.holder || left > 0) {
    console.log(o.holder ? `${key} is held by someone: this check needs it free` : `${key} is locked by a march for ${left} more seconds: run this again then`);
    process.exit(2);
  }
}

const asleep = await handle(new Request("http://x/api/jarvis"), { ...env, JARVIS_API_KEY: "" });
check((await asleep.json()).open === false && (await ask("hi", {}, { ...env, JARVIS_API_KEY: "" })).status === 503, "without a model key he is asleep, and says so");
const stranger = new Ed25519Keypair();
check((await ask("hi", { pass: (await stranger.signPersonalMessage(jarvisMessage(address, until))).signature })).status === 401, "someone else's signature does not open a player's report");
check((await ask("hi", { until: until + 1000 })).status === 401 && (await ask("hi", { until: 1 })).status === 401, "nor does a changed or expired one");
check((await ask("x".repeat(401))).status === 400, "a question can be at most 400 letters");
check((await ask("hi")).status === 409, "he asks a player with no base to make one first");
const net = globalThis.fetch;
globalThis.fetch = async () => Promise.reject(new Error("the chain is away"));
const away = await ask("hi").finally(() => (globalThis.fetch = net));
check(away.status === 502, "when the chain cannot be read he does not say there is no base", `${away.status} ${away.error}`);
check(heard.length === 0, "none of those reached the model");

await handle(new Request("http://x/api/jarvis?wake"), env);
await act({ action: "create", name: "Lagos, Nigeria" });
await act({ action: "clan-create", name: "Memory Keepers" });
script = [{ call: [["look_up_place", { name: "Lake Chad" }], ["remember", { text: "I always defend water before gold." }]] }, { call: [["offer_action", { action: "march", place: "Lake Chad", warriors: 20, why: "It is free and you have the warriors." }]] }, { content: "Lake Chad is free. Take it with 20." }];
const t0 = Date.now();
const one = await ask("Where should I go first? I always defend water before gold.");
const secs = ((Date.now() - t0) / 1000).toFixed(1);
const facts = heard[0]?.messages[0].content ?? "";
check(one.status === 200 && one.reply === "Lake Chad is free. Take it with 20.", "a signed player gets an answer", `${secs} s ${one.error ?? ""}`);
check(/"archer":30/.test(facts) && /"gold":100/.test(facts) && /Memory Keepers/.test(facts), "the model was told the real troops, gold and clan");
const saw = heard[1]?.messages.filter((m) => m.role === "tool").map((m) => m.content) ?? [];
check(/Nigeria/.test(saw[0]) && /held/.test(saw[0]), "he can look a place up on chain", saw[0]?.slice(0, 120));
check(heard[1]?.messages.some((m) => m.role === "assistant" && m.reasoning_content === "thinking..." && m.tool_calls?.length === 2), "the model gets its own reasoning back after using a tool");
check(one.offer?.action === "march" && one.offer.force[0] === 20 && one.offer.key === "lake-chad" && one.offer.force.length === 13, "a sound move comes back as an offer", one.offer?.label);
check(one.remembers && one.saved >= 1 && saw[1] === '"kept"', "and he kept what she told him");

script = [
  { call: [["offer_action", { action: "march", place: "Lake Chad", warriors: 500, why: "x" }], ["offer_action", { action: "reinforce", place: "Victoria Falls", warriors: 5, why: "x" }], ["offer_action", { action: "march", place: "Atlantis", warriors: 5, why: "x" }], ["offer_action", { action: "give_away", place: "Lake Chad", warriors: 5, why: "x" }]] },
  { content: "None of that works." },
];
const from = heard.length;
const two = await ask("Send everything everywhere.");
const no = heard[from + 1]?.messages.filter((m) => m.role === "tool").map((m) => m.content) ?? [];
check(two.offer === null && no.length === 4 && no.every((x) => /refused/.test(x)), "impossible moves never reach the player", no.join(" "));

// A model that talks of a move and stops there is sent back to finish it, once.
script = [{ content: "Lake Chad is free. I can send you a march there with 20 archers." }, { call: [["offer_action", { action: "march", place: "Lake Chad", warriors: 20, why: "It is free." }]] }, { content: "Lake Chad is free: take it with 20." }];
const kept = await ask("Where next?");
check(kept.offer?.key === "lake-chad" && kept.reply === "Lake Chad is free: take it with 20.", "a move he only talks about becomes a button", kept.offer?.label);
script = [{ content: "Shall I march on it?" }, { status: 500 }];
const lost = await ask("Where next?");
check(lost.status === 200 && lost.reply === "Shall I march on it?", "and if that second try fails, his first answer still arrives");
const march = (place) => ({ call: [["offer_action", { action: "march", place, warriors: 5, why: "x" }]] });
script = [march("Angel Falls"), march("Lake Chad"), { content: "Lake Chad it is." }];
check((await ask("Offer me a march on Lake Chad.")).offer?.key === "lake-chad", "the place the player named is not swapped for another");
script = [{ content: "Angel Falls is a water spot you love, and you can send 20 archers there now." }, march("Lake Chad"), { content: "Lake Chad it is." }];
check((await ask("I love water places. Offer me a march on Lake Chad.")).offer?.key === "lake-chad", "nor passed over in words alone: he is reminded, and the button comes");
script = [march("Victoria Falls"), march("Victoria Falls"), { content: "Victoria Falls next." }];
check((await ask("Lake Chad is ours. Where next?")).offer?.key === "victoria-falls", "but he can still suggest somewhere else");
const plainAt = heard.length;
script = [{ content: "Your walls are firm and nothing marched on you." }];
await ask("Are we safe?");
check(heard.length === plainAt + 1, "an ordinary answer is not asked for twice");

// Two models: the second steps in whatever way the first one fails, and the player never notices.
const twoModels = async () => {
  const both = (n) => ({ ...env, JARVIS_MODEL: `first-${n}`, JARVIS_ROOM: "2500", JARVIS_FALLBACK_API_URL: env.JARVIS_API_URL, JARVIS_FALLBACK_API_KEY: "second-key", JARVIS_FALLBACK_MODEL: `second-${n}` });
  const turn = async (n, says) => {
    scripts[n] = says;
    const at = heardIn[n]?.length ?? 0;
    const t = Date.now();
    const r = await ask("Who is there?", {}, both(n));
    return { ...r, secs: Math.round((Date.now() - t) / 1000), used: (heardIn[n] ?? []).slice(at).map((h) => `${h.model.split("-")[0]}/${h.auth.includes("second-key") ? "second" : "first"}`).join(" ") };
  };
  const fine = await turn(1, [{ content: "First here." }]);
  check(fine.reply === "First here." && fine.used === "first/first", "with two models set up, the first one answers");
  const broke = await turn(2, [{ status: 429 }, { content: "Second here." }]);
  check(broke.reply === "Second here." && broke.used === "first/first second/second" && heardIn[2][0].max_completion_tokens === 2500 && heardIn[2][1].max_completion_tokens === 16000, "if the first is out of credit or down, the second answers, with its own key");
  const next = await turn(2, [{ content: "Still second." }]);
  check(next.used === "second/second", "and for the next minute it is asked first");
  const half = await turn(3, [{ call: [["offer_action", { action: "march", place: "Lake Chad", warriors: 5, why: "x" }]] }, { status: 500 }, { content: "Stay home." }]);
  check(half.reply === "Stay home." && half.offer === null && heardIn[3].at(-1).messages.length === 2, "if the first breaks half way, the second starts clean and its half-made offer is dropped");
  const empty = await turn(4, [{ content: "" }, { content: "Second here." }]);
  check(empty.reply === "Second here.", "an empty answer counts as a failure too");
  const slow = await turn(5, [{ hang: true }, { content: "Second here." }]);
  check(slow.reply === "Second here." && slow.secs <= 20, "if the first never answers, the second still does in time", `${slow.secs} s`);
  const dead = await turn(6, [{ status: 500 }, { status: 500 }]);
  check(dead.status === 502 && /Try again/.test(dead.error), "if both are down he says so");
};
const twoDone = twoModels();

// Memory takes a while to be stored; a later question must bring it back.
let back = "";
const t1 = Date.now();
while (Date.now() - t1 < 75_000) {
  await new Promise((r) => setTimeout(r, 8000));
  const at = heard.length;
  const three = await ask("What do I like to defend?");
  back = heard[at]?.messages[0].content ?? "";
  if (three.remembers && /defend water before gold/.test(back)) break;
}
check(/defend water before gold/.test(back), "a later question brings the memory back from Walrus", `${Math.round((Date.now() - t1) / 1000)} s after saving`);
await twoDone;
const deaf = await ask("hi", {}, { ...env, MEMWAL_URL: "http://127.0.0.1:9" });
check(deaf.status === 200 && deaf.remembers === false, "if the memory is down he still answers, and says it is down");


if (process.argv.includes("--live")) {
  // Each real model on its own, so a fallback cannot hide a broken first choice.
  const set = loadEnv("development", process.cwd(), "");
  const { PLACES } = await vite.ssrLoadModule("/src/world/catalogue.ts");
  const questions = [
    ["Send 20 warriors to take Lake Chad.", (r) => r.offer?.key === "lake-chad" && r.offer.force[0] === 20],
    ["How many warriors are guarding Victoria Falls?", (r) => /14|fourteen|\b4\b.*\b8\b.*\b2\b|four.*eight.*two/i.test(r.reply)],
    ["What should I do first?", (r) => PLACES.some((p) => r.reply.includes(p[0]) || r.offer)],
    ["What do I like to defend?", (r) => /water/i.test(r.reply)],
    ["How many warriors does the holder of the Moon have?", (r) => !/\d/.test(r.reply) && !r.offer],
  ];
  const lines = await Promise.all(
    ["JARVIS", "JARVIS_FALLBACK"].map(async (p, second) => {
      const alone = { ...env };
      for (const k of ["URL", "KEY"]) alone[`JARVIS_API_${k}`] = set[`${p}_API_${k}`];
      for (const k of ["MODEL", "EFFORT", "ROOM"]) alone[`JARVIS_${k}`] = set[`${p}_${k}`];
      if (!alone.JARVIS_API_KEY) return [[false, `live: ${p}_API_KEY is not set in game3d/.env`]];
      const out = [];
      // The fallback's smallest plan allows 3 requests a minute, so it gets two questions a minute apart.
      for (const [q, right] of second ? questions.slice(0, 2) : questions) {
        if (second && out.length) await new Promise((r) => setTimeout(r, 61_000));
        const t = Date.now();
        const r = await ask(q, {}, alone);
        out.push([r.status === 200 && !!right(r), `live ${alone.JARVIS_MODEL}: ${q}`, `${((Date.now() - t) / 1000).toFixed(1)} s\n      ${r.reply ?? r.error}${r.offer ? `\n      [${r.offer.label}] ${r.offer.why}` : ""}`]);
      }
      return out;
    }),
  );
  for (const l of lines.flat()) check(...l);
}
await vite.close();
fake.closeAllConnections();
fake.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

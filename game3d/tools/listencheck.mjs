// The small program that hears "@Jarvis ..." (server/listen.mjs), against a stand-in for Discord's live connection and for
// the site. It must pass on what is meant for him and nothing else, and come back after every kind of break. About 15 s.
//
//   node tools/listencheck.mjs
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { gateway } from "./fake-gateway.mjs";

let failed = 0;
const check = (ok, what, detail = "") => (console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`), ok || failed++);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (f()) return true;
  return false;
};
const g = await gateway();
const passed = [];
let down = 0;
const PORT = 20000 + (process.pid % 20000);
const site = createServer((req, res) => {
  let s = "";
  req.on("data", (d) => (s += d));
  req.on("end", () => {
    if (down-- > 0) return void res.writeHead(502).end();
    const mark = createHmac("sha256", "bot").update(`${req.headers["x-heard-at"]}.${s}`).digest("hex");
    passed.push({ url: req.url, good: mark === req.headers["x-heard-mark"], ...JSON.parse(s) });
    res.end("{}");
  });
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const start = (token) => {
  const p = spawn(process.execPath, ["server/listen.mjs"], { env: { ...process.env, DISCORD_BOT_TOKEN: token, SITE: `http://127.0.0.1:${site.address().port}`, DISCORD_GATEWAY: g.url, PORT: String(PORT) } });
  p.out = "";
  p.stdout.on("data", (d) => (p.out += d));
  p.stderr.on("data", (d) => (p.out += d));
  p.gone = new Promise((r) => p.on("exit", r));
  return p;
};
const ear = start("bot");
let n = 100;
const write = (more) => g.event("MESSAGE_CREATE", { id: String(++n), channel_id: "777", guild_id: "600", author: { id: "9" }, mentions: [], mention_roles: [], content: "", ...more });
const him = [{ id: "42" }];
try {
  check(await until(() => ear.out.includes("listening")), "he connects and listens");
  check(g.got.find((m) => m.op === 2).d.intents === (1 | 512 | 4096), "asking only for what needs no special permission");
  const seen = await fetch(`http://127.0.0.1:${PORT}`).catch(() => null);
  check(seen?.status === 200 && (await seen.text()) === "listening", "a host that visits him sees that he is up");
  await sleep(100);
  write({ content: "nothing for him" });
  write({ content: "<@42> hello", mentions: him, author: { id: "8", bot: true } });
  write({ content: "", mention_roles: ["602"] });
  write({ content: "<@42> send 5 to Lake Chad", mentions: him });
  check(await until(() => passed.length === 1), "a message to @Jarvis is passed on");
  const [m] = passed;
  check(m.good && m.url === "/api/discord/heard" && m.text === "<@42> send 5 to Lake Chad" && m.user === "9" && m.channel === "777", "signed, with who, where and what");
  write({ content: "how is my base?", guild_id: undefined });
  check(await until(() => passed.length === 2), "so is a private message");
  write({ mention_roles: ["601"] });
  check(await until(() => passed.length === 3), "and one that names his role instead of him");
  check(passed[2].role === true && passed[0].role === false, "marked as such, so he can say how to reach him");
  await sleep(300);
  check(passed.length === 3, "other talk, and other bots, are not passed on");
  down = 1;
  write({ content: "<@42> again", mentions: him });
  check(await until(() => passed.length === 4), "if the site stumbles he tries again");
  g.drop();
  check(await until(() => g.got.some((x) => x.op === 6 && x.d.session_id === "s1" && x.d.seq > 0)), "after a dropped line he goes on where he was");
  await sleep(100);
  write({ content: "<@42> still there?", mentions: him });
  check(await until(() => passed.length === 5), "and hears again");
  const was = g.open;
  g.mute = true;
  check(await until(() => g.open > was), "a line that is silently dead is noticed");
  g.mute = false;
  await until(() => ear.out.split("listening").length > 3);
  const ids = g.got.filter((x) => x.op === 2).length;
  g.send({ op: 9, d: false });
  check(await until(() => g.got.filter((x) => x.op === 2).length > ids), "when Discord ends the session he starts a new one");
  ear.kill();
  await ear.gone;
  const wrong = start("wrong");
  check((await Promise.race([wrong.gone, sleep(6000)])) === 1 && /4004/.test(wrong.out) && !/wrong/.test(wrong.out), "a wrong token stops him, plainly, and is not printed", wrong.out.trim());
  wrong.kill();
} finally {
  ear.kill();
  g.close();
  site.close();
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

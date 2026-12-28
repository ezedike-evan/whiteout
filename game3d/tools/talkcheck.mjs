// Talking to Jarvis in the game. Three parts:
//   --part screens   every state of the three views, on a phone and on a desktop, with canned answers (no model, no chain
//                    but the greeting); the passkey signature is real
//   --part trouble   the same with canned failures
//   --part real      one player on testnet with the real model and memory: make a base, ask, accept his offer to march,
//                    and arrive in the fight it opens. Costs one or two model questions.
// Needs the dev server.
//
//   node tools/talkcheck.mjs --part screens|trouble|real [--port 9665] [--url http://localhost:5200] [--shots dir]

import { launch, sleep } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
const PART = arg("part", "screens");
const b = await launch({ port: Number(arg("port", 9665)), width: 1280, height: 720 });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const J = (s) => b.evalJs(s);
const shot = (n) => SHOTS && b.shot(`${SHOTS}/${n}.png`);
const press = (sel) => J(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e?.click(); return !!e; })()`);
const text = (sel) => J(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ""`);
/** What of his panel is off the picture, too small to press, or under something else. */
const layout = () =>
  J(`(() => { const out = [], root = document.querySelector(".jv").getBoundingClientRect(); for (const e of document.querySelectorAll(".jv button, .jv input")) { const r = e.getBoundingClientRect(); const n = e.getAttribute("aria-label") || e.textContent || e.tagName;
    const strip = e.closest(".side .asks"); if (!strip && (r.left < root.left - 1 || r.right > root.right + 1)) out.push(n + " sticks out"); if (r.bottom > root.bottom + 1 || r.top < root.top - 1) out.push(n + " is cut off"); if (r.height < 44) out.push(n + " is small " + Math.round(r.height));
    const x = Math.min(r.right, root.right) - 6, y = r.top + r.height / 2; if (!strip && !e.contains(document.elementFromPoint(r.left + 8, y)) ) out.push(n + " is covered"); } return out; })()`);

const GUARD = { action: "march", place: "0x1", key: "lake-chad", force: [10, 0], label: "March 10 warriors on Lake Chad", why: "Close to home.", guards: 14 };
const canned = () =>
  J(`(() => { const real = window.fetch.bind(window); window.sent = []; window.answer = null; window.fetch = async (u, o) => { if (!String(u).startsWith("/api/jarvis")) return real(u, o); const j = (s, v) => new Response(JSON.stringify(v), { status: s, headers: { "content-type": "application/json" } }); if (!o) return j(200, { open: true }); sent.push(JSON.parse(o.body)); await new Promise((r) => setTimeout(r, 700)); return j(...answer); }; return true; })()`);
const say = (reply, more = {}) => J(`window.answer = [200, ${JSON.stringify({ reply, offer: null, recalled: 0, saved: 0, remembers: true, ...more })}], 0`);
const idle = () => b.waitFor(`!document.querySelector(".jv .dots, .jv .line .mem")`, 15000);

await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
const load = async () => {
  await b.goto(`${URL}/?map&noauto`);
  await b.waitFor("window.map?.ready", 90000);
};
await load();
await J("localStorage.clear(); sessionStorage.clear(); 0");
if (PART === "real") await real();
else if (PART === "trouble") await trouble();
else await screens();
const errors = b.errors.filter((e) => !/favicon|status of (404|4\d\d|502)|pubKeyCredParams/.test(e));
check(errors.length === 0, "nothing went wrong in the page", errors.slice(0, 3).join(" | "));
console.log(failed ? `${failed} FAILED` : "all passed");
await b.close();
process.exit(failed ? 1 : 0);

async function screens() {
  await load();
  await canned();
  await press(".mh .jarvisbtn");
  await b.waitFor(`!!document.querySelector(".jv:not([hidden])")`, 5000);
  check(/Sign in/.test(await text(".jv .asks")), "without an account he asks you to sign in");
  await press(".jv [data-x]");
  await J("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => 0)");

  for (const [name, w, h, mobile] of [["desk", 1280, 720, false], ["phone", 844, 390, true], ["small", 740, 340, true], ["upright", 390, 780, true]]) {
    await b.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 5 });
    await load();
    await canned();
    await J("sessionStorage.clear(); 0");
    if (name === "phone") await J(`Object.keys(localStorage).filter((k) => k.startsWith("whiteout.jarvisPass")).forEach((k) => localStorage.removeItem(k)); 0`);
    await press(mobile ? '.tc-drive [data-a="jarvis"]' : ".mh .jarvisbtn");
    await b.waitFor(`/no base yet/.test(document.querySelector(".jv .line")?.innerText)`, 20000);
    if (name === "phone") await shot("talk-hello");
    let bad = await layout();
    check(bad.length === 0, `${name}: he greets with what he knows, and it all fits`, bad.join("; "));

    await say("Send a small force to Lake Chad first, since you prioritize water and it is close to home.", { offer: GUARD, recalled: 2 });
    await press('.jv [data-q="What should I do first?"]');
    await sleep(350);
    check(await J(`!!document.querySelector(".jv .dots, .jv .line .mem")`), `${name}: he shows that he is thinking`);
    if (name === "phone") await shot("talk-thinking");
    await b.waitFor(`!!document.querySelector(".jv .offer.live")`, 15000);
    await sleep(1100);
    bad = await layout();
    const card = await text(".jv .offer");
    check(bad.length === 0 && /March on Lake Chad/.test(card) && /10\s+warriors/.test(card) && /14\s+wild guards/.test(card), `${name}: his offer says who goes and who waits there`, bad.join("; "));
    await shot(`talk-say-${name}`);
    if (name === "phone") {
      const sent = await J("sent[0]");
      check(/^0x/.test(sent.address) && sent.pass?.length > 100 && sent.until > Date.now(), "the question goes out with the day's signature");
    }
    await press('.jv [data-look="talk"]');
    await sleep(350);
    bad = await layout();
    check(bad.length === 0 && (await J(`document.querySelectorAll(".jv .log .q").length`)) === 1 && (await J(`!!document.querySelector(".jv .offer.live")`)), `${name}: the whole talk holds the same words and the same offer`, bad.join("; "));
    await shot(`talk-side-${name}`);
    await press('.jv [data-look="map"]');
    await b.waitFor("map.holdings.world.isOpen && map.holdings.world.ready", 8000);
    await sleep(500);
    bad = await layout();
    check(bad.length === 0 && (await J("map.holdings.world.aim?.to")) === "lake-chad", `${name}: on the map he draws the way there`, bad.join("; "));
    await shot(`talk-map-${name}`);
    await press(".jv [data-no]");
    await sleep(150);
    check((await J("map.holdings.world.aim")) === null && !(await J(`!!document.querySelector(".jv .offer.live")`)), `${name}: not now takes it away`);
    if (name === "desk") {
      await J("map.talk.about('Lake Chad'), 0");
      check((await J(`document.querySelector(".jv input").value`)) === "Tell me about Lake Chad", "a tapped pin becomes a question, not yet asked");
    }
    // What he may do alone: nothing given yet, running, and a name from Discord to confirm.
    await press('.jv [data-look="talk"], .jv [data-look="say"]');
    await sleep(100);
    if (!(await press('.jv [data-look="orders"]'))) await press('.jv [data-look="talk"]'), await sleep(100), await press('.jv [data-look="orders"]');
    await b.waitFor(`!!document.querySelector(".jv [data-give]")`, 20000);
    bad = await layout();
    check(!(await J("map.holdings.isOpen")) && bad.length === 0 && (await J(`document.querySelectorAll(".jv .choose button").length`)) === 9, `${name}: the orders he can be given fit`, bad.join("; "));
    await shot(`talk-orders-${name}`);
    await J(`(() => { const t = map.talk; t.discord = true; t.known = "ann_frost"; t.orders = { left: 12, keep: 10, until: Date.now() + 6 * 864e5, done: [{ place: "Victoria Falls", warriors: 8, at: Date.now() - 72e5 }, { place: "Niger River Inland Delta", warriors: 1, at: Date.now() - 9e7 }] }; t.draw(); return 0; })()`);
    bad = (await layout()).filter((x) => !/cut off|covered/.test(x)); // this list scrolls
    check(bad.length === 0 && /12 warriors/.test(await text(".jv .ord")), `${name}: running orders say what is left and what he did`, bad.join("; "));
    await shot(`talk-watch-${name}`);
    await J(`(() => { const t = map.talk; t.link = { token: "x", name: "ann_frost" }; t.draw(); return 0; })()`);
    bad = await layout();
    check(bad.length === 0 && /Are you ann_frost/.test(await text(".jv .ord")), `${name}: a Discord name is asked about first`, bad.join("; "));
    if (name === "phone") await shot("talk-link");
    await press(".jv [data-nolink]");
    await press(".jv [data-x]");
    await sleep(150);
    check(!(await J("map.talk.isOpen || map.holdings.isOpen")), `${name}: closing him closes his map`);
  }

}

async function trouble() {
  await load();
  await J("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => 0)");
  await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await b.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await load();
  await canned();
  await press('.tc-drive [data-a="jarvis"]');
  await b.waitFor(`!!document.querySelector(".jv [data-type]")`, 8000);
  const ask = async (q) => {
    await press(".jv [data-type]");
    await J(`(() => { const i = document.querySelector(".jv input"); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event("input", { bubbles: true })); i.form.requestSubmit(); return 0; })()`);
    await sleep(100);
    await idle();
    await sleep(200);
  };
  await J(`window.answer = [502, { error: "Jarvis did not answer" }], 0`);
  await ask("Hello <b>there</b>");
  check(/could not get an answer/.test(await text(".jv .line")), "a model that is down is said plainly");
  check(!(await J(`!!document.querySelector(".jv .you b")`)), "what is typed is never read as markup");
  await J(`window.answer = [429, { error: "x" }], 0`);
  await ask("Again");
  check(/lot of questions/.test(await text(".jv .line")), "too many questions is said plainly");
  await say("Water first, then gold.", { remembers: false });
  await ask("What do I like?");
  await sleep(500);
  check(/out of reach/.test(await text(".jv .who")), "memory that is down is said, and he still answers");
  // The offer's own way: agreed, waiting, and how it went.
  await say("Go.", { offer: GUARD });
  await ask("Where to?");
  await J(`(() => { const h = map.talk.host; h.accept = (o, step) => { step("Confirm with your fingerprint"); return new Promise((r) => setTimeout(() => r("10 warriors marched on Lake Chad."), 900)); }; return 0; })()`);
  await press(".jv [data-go]");
  await sleep(250);
  check(/fingerprint/.test(await text(".jv .offer .row")), "agreeing waits for the fingerprint");
  await shot("talk-finger");
  await b.waitFor(`/marched on Lake Chad/.test(document.querySelector(".jv .over")?.innerText)`, 5000);
  await J(`(() => { const h = map.talk.host; h.accept = () => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })); return 0; })()`);
  await ask("And now?");
  await press(".jv [data-go]");
  await sleep(300);
  check(/nothing happened/.test(await text(".jv .line")), "a closed fingerprint check moves nothing, and he says so");
}

async function real() {
  await b.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await load();
  await J("import('/src/chain/commanders.ts').then((c) => c.createAccount()).then(() => 0)");
  await J("map.holdings.open(map.holdings.sites[0]), 0");
  await b.waitFor(`!!document.querySelector('.pl-card:not([hidden]) [data-cmd="create"]:not(:disabled)')`, 30000);
  await press('.pl-card:not([hidden]) [data-cmd="create"]');
  await b.waitFor(`/At home/.test(document.querySelector(".pl-card:not([hidden])")?.innerText)`, 60000);
  check(true, "a new player has a base on testnet");
  await J("map.holdings.close(), 0");
  await b.goto(`${URL}/?map&noauto&talk=orders`);
  await b.waitFor(`!!document.querySelector(".jv [data-give]")`, 60000);
  await press('.jv [data-pick="warriors:10"]');
  await press(".jv [data-give]");
  await b.waitFor(`/on watch until/.test(document.querySelector(".jv .ord")?.innerText)`, 30000);
  check(/still send\s+10\s+warriors/.test(await text(".jv .ord")) && !(await J("location.search")).includes("talk"), "orders given with one fingerprint are on the chain");
  await press(".jv [data-end]");
  await b.waitFor(`/watch is over/.test(document.querySelector(".jv .ord")?.innerText)`, 30000);
  check(await J(`!!document.querySelector(".jv [data-give]")`), "and ended with another");
  await press(".jv [data-x]");
  await press('.tc-drive [data-a="jarvis"]');
  await b.waitFor(`!!document.querySelector(".jv [data-type]")`, 10000);
  await press(".jv [data-type]");
  const t0 = Date.now();
  await J(`(() => { const i = document.querySelector(".jv input"); i.value = "I love water places. Offer me a march on Lake Chad with 20 archers."; i.dispatchEvent(new Event("input", { bubbles: true })); i.form.requestSubmit(); return 0; })()`);
  await b.waitFor(`!map.talk.busy`, 65000);
  await sleep(1500);
  const said = await text(".jv .line");
  check(await J(`!!document.querySelector(".jv .offer.live")`), `the real Jarvis answers with an offer in ${((Date.now() - t0) / 1000).toFixed(0)} s`, JSON.stringify(said));
  const card = (await text(".jv .offer")).replace(/\s+/g, " ");
  check(/March on Lake Chad.*20 warriors.*14 wild guards/.test(card), "the card is for Lake Chad: 20 warriors against 14 wild guards", card);
  await shot("talk-real");
  await press(".jv [data-go]");
  await b.waitFor(`location.search.startsWith("?siege") && !!window.game?.ready`, 60000);
  await b.waitFor(`["fight", "between"].includes(game.state)`, 20000);
  await sleep(1500);
  check((await J("game.setup.soldiers ?? 0")) > 0 && (await J(`!!document.querySelector(".tc-fight .st")`)), "one fingerprint later the fight for Lake Chad is on, with touch controls");
  await shot("talk-real-fight");
}

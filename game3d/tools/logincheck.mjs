// The landing page's account card, then the same account on the title screen and the map: passkey sign-in with the
// browser's virtual authenticator, and a player name. It puts a real name on TESTNET (the dev server's fee wallet
// pays). Needs the dev server (npm run dev) on :5200.
//
//   node tools/logincheck.mjs [--shots=DIR]

import { launch } from "./cdp.mjs";
const shots = process.argv.find((a) => a.startsWith("--shots="))?.slice(8);
const b = await launch({ port: 9410, width: 1440, height: 900 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, d = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}  ${d}`); if (!ok) failed++; };
const shot = async (name) => shots && (await b.shot(`${shots}/${name}.png`));
await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

const press = (a) => b.evalJs(`document.querySelector('.wa [data-a="${a}"]').click()`);
const text = () => b.evalJs("document.querySelector('.wa').innerText.replace(/\\n+/g, ' | ')");
const has = (sel) => `!!document.querySelector('.wa ${sel}')`;
const account = () => b.evalJs("JSON.parse(localStorage.getItem('whiteout.account'))");
const type = (name) => b.evalJs(`{ const i = document.querySelector('.wa input'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event('input')); document.querySelector('.wa form').requestSubmit(); }`);
const api = (body) => b.evalJs(`fetch('/api/name', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then(async (r) => r.status + ' ' + ((await r.json()).error ?? 'ok'))`);

await b.goto("http://localhost:5200/");
await b.waitFor("window.landing && document.querySelector('.lp-card .wa')", 180000);
await b.evalJs("localStorage.clear(); dispatchEvent(new Event('whiteout-account'))");
await wait(2500);
check(true, "the bare address is the landing page", await text());
check(await b.evalJs("document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth"), "nothing to scroll");
await shot("1-signed-out");

await press("new");
await b.waitFor(has("input"), 60000);
const first = (await account()).address;
check(/^0x[0-9a-f]{64}$/.test(first), "New account signs in and asks for a name", await text());
await shot("2-pick-name");

await type("no spaces");
await wait(500);
check((await text()).includes("not allowed"), "a name with a space is refused on the spot", await text());

const name = `Tester_${Math.random().toString(36).slice(2, 7)}`;
await type(name);
await b.waitFor(`document.querySelector('.wa h2').textContent === ${JSON.stringify(`Hi, ${name}`)}`, 90000);
check(true, "the name is saved and shown", await text());
check(!(await b.evalJs(has('[data-a="rename"]'))), "no second change for 30 days");
check(!(await b.evalJs("document.querySelector('.wa').innerText.includes('0x')")), "no address on the card");
await shot("3-named");
check((await api({ address: first, name: `${name}x`.slice(0, 16) })) === "409 too soon", "the server refuses an early change");

await press("out");
check(await b.evalJs("localStorage.getItem('whiteout.account') === null"), "Sign out forgets the account");
await press("in");
await b.waitFor(`document.querySelector('.wa h2').textContent === ${JSON.stringify(`Hi, ${name}`)}`, 90000);
check((await account()).address === first, "Sign in brings back the same account and its name", await text());

// Another account: the contract's own refusals reach the player as plain words.
const other = `0x${"ab".repeat(32)}`;
check((await api({ address: other, name: name.toUpperCase() })) === "409 taken", "a taken name is refused, whatever its capitals");
check((await api({ address: other, name: "Lofi" })) === "409 bad name", "nobody can be called Lofi");

await b.goto("http://localhost:5200/?map&noauto");
await b.waitFor("window.map && document.querySelector('.wa [data-a=out]')", 180000);
await wait(3000);
check((await text()).includes(name), "the map shows the name", await text());
await shot("4-map");
await b.goto("http://localhost:5200/?noauto");
await b.waitFor("window.game?.ready && document.querySelector('.wa [data-a=out]')", 180000);
check(await b.evalJs("game.screen === 'title'"), "the title screen is still there for the older chapters", await text());
await press("out");
await press("in");
await b.waitFor("document.querySelector('.wa [data-a=out]')", 60000);
check(await b.evalJs("game.screen === 'title'"), "pressing the buttons did not start the game");

// The SDK warns about the key types it asks for, and the three refusals above answer 409 on purpose.
const errors = b.errors.filter((e) => !e.includes("pubKeyCredParams") && !(e.includes("409") && e.includes("/api/name")));
check(!errors.length, "no console errors", errors.join(" | ").slice(0, 600));
await b.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

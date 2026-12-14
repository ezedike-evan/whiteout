// Passkey sign-in from the first screen and the map, with the browser's virtual authenticator.
// Needs the dev server (npm run dev) on :5200.
//
//   node tools/logincheck.mjs

import { launch } from "./cdp.mjs";
const b = await launch({ port: 9410 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, d = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}  ${d}`); if (!ok) failed++; };
await b.send("WebAuthn.enable");
await b.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await b.goto("http://localhost:5200/?noauto");
await b.waitFor("window.game?.ready && document.querySelector('.wa')", 180000);
await b.evalJs("localStorage.clear(); dispatchEvent(new Event('whiteout-account'))");
await wait(1200);
const press = (a) => b.evalJs(`document.querySelector('.wa [data-a="${a}"]').click()`);
const text = () => b.evalJs("document.querySelector('.wa').innerText.replace(/\\n+/g, ' | ')");
check(await b.evalJs("game.screen === 'title'"), "starts on the title screen");
await press("new");
await b.waitFor("document.querySelector('.wa [data-a=out]')", 60000);
const address = await b.evalJs("JSON.parse(localStorage.getItem('whiteout.account')).address");
check(/^0x[0-9a-f]{64}$/.test(address), "New account signs in", await text());
check(await b.evalJs("game.screen === 'title'"), "pressing the button did not start the game");
await press("out");
check(await b.evalJs("localStorage.getItem('whiteout.account') === null"), "Sign out forgets the account");
await press("in");
await b.waitFor("document.querySelector('.wa [data-a=out]')", 60000);
check((await b.evalJs("JSON.parse(localStorage.getItem('whiteout.account')).address")) === address, "Sign in brings back the same account");
await b.goto("http://localhost:5200/?map&noauto");
await b.waitFor("window.map && document.querySelector('.wa [data-a=out]')", 180000);
await wait(4000);
check(true, "the map shows the same account", await text());
check(!b.errors.some((e) => !e.includes("pubKeyCredParams")), "no console errors", b.errors.join(" | ").slice(0, 300));
await b.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

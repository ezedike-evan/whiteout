// Jarvis's clan intel rules (sim/Intel.ts), with no chain and no browser: the same memory and readings give the same warnings.
//   node tools/intelcheck.mjs
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
const { ruleIntel } = await vite.ssrLoadModule("/src/sim/Intel.ts");
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const ME = "0xme", MATE = "0xmate", FOE = "0xfoe";
const run = (before, now, home = 40) => ruleIntel({ me: ME, clan: [MATE], before, now, home });
const seen = (key, marches, holder) => ({ key, name: key, marches, holder });
const at = (key, marches, holder, garrison, holderName = null) => ({ key, name: key, marches, holder, garrison, holderName });

check(run([], []).length === 0, "nothing held, nothing to say");
check(run([seen("a", 2, ME)], [at("a", 2, ME, 30)]).length === 0, "a place nobody marched on is quiet");
let w = run([seen("a", 2, ME)], [at("a", 5, ME, 30)]);
check(w.length === 1 && w[0].level === 2 && /3 times/.test(w[0].text) && /held/.test(w[0].text) && w[0].advice, "three marches that were held off: worth acting on, with advice", JSON.stringify(w[0]));
w = run([seen("a", 2, ME)], [at("a", 3, ME, 4)]);
check(w.length === 1 && w[0].level === 3 && /only 4/.test(w[0].text) && /Send 20 warriors/.test(w[0].advice), "a march on a thin wall: act now, and say how many to send", JSON.stringify(w[0]));
w = run([seen("a", 2, MATE)], [at("a", 2, FOE, 9, "Frostwolves")]);
check(w.length === 1 && w[0].level === 3 && /fell to Frostwolves/.test(w[0].text), "a clanmate's place that fell is reported by who took it", w[0]?.text);
w = run([seen("a", 0, ME), seen("b", 0, ME)], [at("a", 1, ME, 3), at("b", 0, MATE, 30)]);
check(w.length === 1 && w[0].key === "a", "places held by a clanmate count as the clan's, and only the troubled one is reported");
w = run([], [at("a", 0, ME, 3)]);
check(w.length === 1 && w[0].level === 1 && /only 3/.test(w[0].text), "a thin wall with no attack is a note, not an alarm");
w = run([seen("a", 0, ME), seen("b", 0, ME)], [at("a", 0, ME, 3), at("b", 1, FOE, 5)], 0);
check(w[0].level === 3 && /no warriors at home/.test(w[0].advice), "with nobody at home he says to train, not to send", w[0].advice);
check(w.map((x) => x.level).join() === "3,1", "worst first");
await vite.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

// Minimal Chrome DevTools Protocol driver (no npm needed). Usage: node cdp.mjs <outdir> [url]
const T0 = Date.now();
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";

const OUT = process.argv[2];
const URL = process.argv[3] ?? "http://localhost:5199/?boss";
const prof = mkdtempSync(OUT + "/../prof-");
const chrome = spawn(
  "/usr/bin/google-chrome",
  ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${prof}`, "--disable-3d-apis", "--window-size=1280,720", "--no-first-run", "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 60; i++) {
  try {
    targets = await (await fetch("http://127.0.0.1:9333/json")).json();
    break;
  } catch {
    await sleep(250);
  }
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map();
const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) {
    pend.get(d.id)(d);
    pend.delete(d.id);
  }
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  if (d.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(d.params.type))
    errors.push(d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description).join(" "));
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });

const evalJs = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) errors.push("eval: " + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text));
  return r.result?.result?.value;
};
const shot = async (name) => {
  console.log("shot", name, ((Date.now() - T0) / 1000).toFixed(1));
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64"));
};
const key = async (code, k) => {
  for (const type of ["keyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent", { type, code, key: k, windowsVirtualKeyCode: 13 });
    await sleep(60);
  }
};
const B = 'const a = window.game.scene.getScene("arena"); const b = a.boss;';
const force = async (name, js, delays) => {
  await evalJs(`(()=>{${B} ${js}})()`);
  for (const [i, d] of delays.entries()) {
    await sleep(d);
    await shot(`${name}-${i}`);
  }
};

const waitFor = async (js, ms = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evalJs(js)) return true;
    await sleep(200);
  }
  errors.push("timeout waiting for: " + js);
  return false;
};
// Game time helper: wait until the boss has spent `sec` seconds in its current state.
const bossT = (sec) => waitFor(`(()=>{${B} return b && b.t >= ${sec}; })()`, 30000);

await waitFor(`!!(window.game && window.game.scene.isActive("title"))`);
await evalJs(`window.game.scene.getScene("title").scene.start("arena")`);
await waitFor(`(()=>{${B} return !!b; })()`);
await evalJs(`(()=>{${B} a.player.iframes = 9999; })()`);
await bossT(1.4);
await shot("01-intro");
await waitFor(`(()=>{${B} return b.bs === "idle"; })()`);
await evalJs(`(()=>{${B} b.cd = 99; })()`);
await shot("02-fight");
const step = async (name, js, times) => {
  await evalJs(`(()=>{${B} ${js}})()`);
  for (const [i, t] of times.entries()) {
    await bossT(t);
    await shot(`${name}-${i}`);
  }
  await waitFor(`(()=>{${B} return b.bs === "idle" || b.dead; })()`, 30000);
  await evalJs(`(()=>{${B} b.cd = 99; })()`);
};
await step("03-swipe", `b.enter("swipe"); b.swipesLeft = 1;`, [0.45, 0.66]);
await step("04-leap", `b.enter("leap"); b.leap = "crouch";`, [0.3, 0.5]);
await step("05-fan", `b.enter("fan");`, [0.6, 0.95]);
await step("06-spikes", `b.phase = 3; b.enter("spikes");`, [0.75, 1.0]);
await step("07-ring", `b.enter("ring");`, [0.7, 1.05]);
await step("08-break", `b.breakMeter = 99; b.onHit(10, {x:1,y:0}, 100, "heavy");`, [0.3, 1.5]);
await step("09-roar", `b.phase = 1; b.pendingPhase = 2; b.enter("idle"); b.cd = 0;`, []);
await bossT(0.0); await shot("09-roar-0");
await waitFor(`(()=>{${B} return b.bs === "idle"; })()`, 30000);
await evalJs(`(()=>{${B} b.hp = 1; b.onHit(5, {x:1,y:0}, 0, "lofi"); })()`);
await bossT(0.8); await shot("10-death-0");
await waitFor(`window.game.scene.getScene("arena").state === "won"`, 30000);
await sleep(4000); await shot("10-death-1");
console.log("state:", await evalJs(`window.game.scene.getScene("arena").state`));
console.log(JSON.stringify(errors.filter((e) => !e.includes("isActive")).slice(0, 20), null, 1));
ws.close();
chrome.kill();
process.exit(0);

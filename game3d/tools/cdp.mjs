// Tiny Chrome DevTools Protocol driver for headless checks. No npm packages: Node 24 fetch + WebSocket.
//
//   import { launch } from "./cdp.mjs";
//   const b = await launch({ port: 9333 });
//   await b.goto("http://localhost:5200/?boss");
//   await b.waitFor("window.game && window.game.ready");
//   await b.shot("out.png");
//   await b.close();
//
// GPU: by default headless Chrome is pointed at the real GPU through ANGLE's EGL backend (this works
// on the owner's Intel HD 520 and makes checks fast and representative). Pass { gpu: "swiftshader" }
// or set WHITEOUT_GPU=swiftshader for software WebGL, which is slow.
// Either way: wait on page state with waitFor(), never on wall-clock sleeps.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Console noise that is expected from a software-rendered headless browser. */
const IGNORE = [/GPU stall due to ReadPixels/i, /Automatic fallback to software WebGL/i, /GroupMarkerNotSet/i, /swiftshader/i, /\[vite\]/i, /Download the .* DevTools/i];

/**
 * @param {{ port?: number, width?: number, height?: number, gpu?: "hardware" | "swiftshader", chrome?: string, extra?: string[] }} o
 */
export async function launch(o = {}) {
  const port = o.port ?? 9333;
  const width = o.width ?? 1280;
  const height = o.height ?? 720;
  const prof = mkdtempSync(join(process.env.WHITEOUT_TMP ?? tmpdir(), "whiteout-cdp-"));
  const gpu =
    (o.gpu ?? process.env.WHITEOUT_GPU ?? "hardware") === "hardware"
      ? ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=gl-egl"]
      : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
  const chrome = spawn(
    o.chrome ?? process.env.CHROME ?? "/usr/bin/google-chrome",
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${prof}`,
      `--window-size=${width},${height}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--mute-audio",
      "--hide-scrollbars",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      ...gpu,
      ...(o.extra ?? []),
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let targets;
  for (let i = 0; i < 120; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      break;
    } catch {
      await sleep(250);
    }
  }
  if (!targets) {
    chrome.kill();
    throw new Error(`cdp: Chrome did not open the debugging port ${port}`);
  }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let id = 0;
  const pend = new Map();
  /** Uncaught exceptions and console errors / warnings seen so far. */
  const errors = [];
  /** Every console message, for debugging. */
  const logs = [];
  ws.onmessage = (msg) => {
    const d = JSON.parse(msg.data);
    if (d.id && pend.has(d.id)) {
      pend.get(d.id)(d);
      pend.delete(d.id);
    }
    if (d.method === "Runtime.exceptionThrown") {
      const e = d.params.exceptionDetails;
      errors.push("exception: " + (e.exception?.description ?? e.text));
    }
    if (d.method === "Runtime.consoleAPICalled") {
      const text = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      logs.push(`${d.params.type}: ${text}`);
      if (["error", "warning", "assert"].includes(d.params.type) && !IGNORE.some((re) => re.test(text))) errors.push(`${d.params.type}: ${text}`);
    }
    if (d.method === "Log.entryAdded") {
      const e = d.params.entry;
      if (["error", "warning"].includes(e.level) && !IGNORE.some((re) => re.test(e.text))) errors.push(`${e.source} ${e.level}: ${e.text} ${e.url ?? ""}`);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id;
      pend.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

  /** Evaluate an expression in the page (promises are awaited). Returns its JSON value. */
  const evalJs = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      const e = r.result.exceptionDetails;
      errors.push("eval: " + (e.exception?.description ?? e.text) + "  << " + expr.slice(0, 160));
      return undefined;
    }
    return r.result?.result?.value;
  };

  /** Poll until `expr` is truthy. Records an error and returns false on timeout. */
  const waitFor = async (expr, ms = 120000, every = 100) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await evalJs(expr)) return true;
      await sleep(every);
    }
    errors.push("timeout waiting for: " + expr);
    return false;
  };

  /** Let the page draw `n` more frames (so a screenshot shows the state you just set). */
  const frames = (n = 2) => evalJs(`new Promise((res) => { let n = ${n}; const f = () => (--n <= 0 ? res(true) : requestAnimationFrame(f)); requestAnimationFrame(f); })`);

  const shot = async (file) => {
    await frames(2);
    const r = await send("Page.captureScreenshot", { format: "png" });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.result.data, "base64"));
    return file;
  };

  const VK = { Enter: 13, Escape: 27, Space: 32, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, ShiftLeft: 16 };
  const vk = (code) => VK[code] ?? (code.startsWith("Key") ? code.charCodeAt(3) : code.startsWith("Digit") ? code.charCodeAt(5) : 0);
  const keyDown = (code, key = code) => send("Input.dispatchKeyEvent", { type: "keyDown", code, key, windowsVirtualKeyCode: vk(code) });
  const keyUp = (code, key = code) => send("Input.dispatchKeyEvent", { type: "keyUp", code, key, windowsVirtualKeyCode: vk(code) });
  /** Tap a key (down, hold `ms`, up). */
  const key = async (code, k = code, ms = 60) => {
    await keyDown(code, k);
    await sleep(ms);
    await keyUp(code, k);
  };
  const mouse = (type, x, y, button = "left") => send("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1 });
  const click = async (x, y, button = "left") => {
    await mouse("mousePressed", x, y, button);
    await sleep(40);
    await mouse("mouseReleased", x, y, button);
  };

  const goto = async (url) => {
    // WHITEOUT_LOOK=cine runs any check in that look, whatever address it opens.
    const look = process.env.WHITEOUT_LOOK;
    if (look && url.startsWith("http://localhost") && !/[?&]look=/.test(url)) url += (url.includes("?") ? "&" : "?") + `look=${look}`;
    await send("Page.navigate", { url });
  };

  const close = async () => {
    try {
      ws.close();
    } catch {}
    chrome.kill();
    await sleep(150);
    try {
      rmSync(prof, { recursive: true, force: true });
    } catch {}
  };

  return { send, evalJs, waitFor, frames, shot, key, keyDown, keyUp, mouse, click, goto, close, errors, logs };
}

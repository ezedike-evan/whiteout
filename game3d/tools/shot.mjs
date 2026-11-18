// Screenshot a page of the dev server from headless Chrome (software WebGL).
//
//   node tools/shot.mjs <url> [--port 9333] [--wait <js>] [--eval <js>]... [--shot <file.png>]... [--info]
//
// Steps run in the order given, so one launch can take several shots:
//   node tools/shot.mjs "http://localhost:5200/viewer.html?m=lofi" --port 9341 \
//     --shot /tmp/idle.png --eval "viewer.setPose('run', 0.3)" --shot /tmp/run.png
//
// Default --wait is "window.viewer?.ready || window.game?.ready". Prints console errors at the end
// and exits 1 if there were any.

import { launch } from "./cdp.mjs";

const argv = process.argv.slice(2);
const url = argv.shift();
if (!url) {
  console.error("usage: node tools/shot.mjs <url> [--port N] [--wait js] [--eval js]... [--shot file]... [--info]");
  process.exit(2);
}
let port = 9333;
let wait = "window.viewer?.ready || window.game?.ready";
const steps = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--port") port = Number(argv[++i]);
  else if (a === "--wait") wait = argv[++i];
  else if (a === "--eval") steps.push(["eval", argv[++i]]);
  else if (a === "--shot") steps.push(["shot", argv[++i]]);
  else if (a === "--info") steps.push(["info"]);
  else {
    console.error("unknown argument: " + a);
    process.exit(2);
  }
}

const b = await launch({ port });
let code = 0;
try {
  await b.goto(url);
  await b.waitFor(wait, 180000);
  for (const [kind, arg] of steps) {
    if (kind === "eval") {
      const v = await b.evalJs(arg);
      if (v !== undefined) console.log("eval:", JSON.stringify(v));
    } else if (kind === "shot") {
      await b.shot(arg);
      console.log("shot:", arg);
    } else if (kind === "info") {
      console.log("info:", JSON.stringify(await b.evalJs("(window.viewer ?? window.game)?.info?.()")));
    }
  }
  const pageErrors = await b.evalJs("window.viewer?.errors ?? []");
  const all = [...b.errors, ...(pageErrors ?? []).map((e) => "page: " + e)];
  if (all.length) {
    code = 1;
    console.log("ERRORS:\n" + [...new Set(all)].slice(0, 20).join("\n"));
  } else console.log("no console errors");
} finally {
  await b.close();
}
process.exit(code);

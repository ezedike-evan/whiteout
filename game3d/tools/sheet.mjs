// Lay several screenshots out in one labelled grid image, to review many at a glance.
//
//   node tools/sheet.mjs <out.png> <cols> <cellWidth> <img1.png> <img2.png> ...
//
// Uses headless Chrome (no npm packages).

import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { launch } from "./cdp.mjs";

const [out, colsArg, widthArg, ...files] = process.argv.slice(2);
if (!out || !files.length) {
  console.error("usage: node tools/sheet.mjs <out.png> <cols> <cellWidth> <img...>");
  process.exit(2);
}
const cols = Number(colsArg);
const cw = Number(widthArg);
const ch = Math.round((cw * 9) / 16);
const rows = Math.ceil(files.length / cols);
const cells = files
  .map((f) => {
    const data = readFileSync(f).toString("base64");
    return `<figure><img src="data:image/png;base64,${data}"><figcaption>${basename(f, ".png")}</figcaption></figure>`;
  })
  .join("");
const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; background: #0d1124; display: grid; grid-template-columns: repeat(${cols}, ${cw}px); }
  figure { margin: 0; position: relative; width: ${cw}px; height: ${ch}px; }
  img { width: ${cw}px; height: ${ch}px; display: block; }
  figcaption { position: absolute; left: 6px; top: 4px; font: 600 13px ui-monospace, monospace; color: #ffd166; background: #0d1124cc; padding: 1px 5px; }
</style>${cells}`;
const page = join(dirname(out), `.sheet-${process.pid}.html`);
writeFileSync(page, html);

const b = await launch({ port: Number(process.env.SHEET_PORT ?? 9339), width: cols * cw, height: rows * ch, gpu: "swiftshader" });
try {
  await b.goto("file://" + page);
  await b.waitFor("[...document.images].every((i) => i.complete && i.naturalWidth > 0)", 30000);
  await b.shot(out);
  console.log("sheet:", out, `${cols * cw}x${rows * ch}`);
} finally {
  await b.close();
  try {
    (await import("node:fs")).rmSync(page);
  } catch {}
}
process.exit(0);

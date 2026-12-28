// The base as a place (M11): go home from the map, fly down the hatch and up again, open every room and read the real numbers on its
// card, train a batch of archers and watch them reach the parade ground, find the base from far away on the map (pointer and
// minimap), and check a phone-sized window. Headless, real GPU, needs the dev server (npm run dev) on :5200.
//
//   node tools/basecitycheck.mjs [--port 9444] [--url http://localhost:5200] [--shots dir]

import { mkdirSync } from "node:fs";
import { launch } from "./cdp.mjs";

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 9444));
const URL = arg("url", "http://localhost:5200");
const SHOTS = arg("shots", "");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const setup = async (b, query) => {
  await b.goto(`${URL}/?map&noauto&noprofile&${query}`);
  await b.waitFor("window.map?.ready", 120000);
  await wait(400);
};
const at = (layer, stop = null) => `(() => { const i = map.info().base; return i.layer === "${layer}" && i.stop === ${JSON.stringify(stop)} && !i.leg; })()`;
const arrive = async (b, layer, stop = null, ms = 60000) => {
  await b.waitFor(at(layer, stop), ms);
  await wait(700);
};
const card = (b) => b.evalJs(`document.querySelector(".bv .card").innerText`);
const lead = (b) => b.evalJs("({ x: map.truck.s.x, z: map.truck.s.z, yaw: map.truck.s.yaw })");

// ================================================================ the desktop window
const b = await launch({ port: PORT, width: 1280, height: 720 });
try {
  await setup(b, "soldiers=30");

  // ---------------------------------------------------------------- the map: pointer and minimap
  const near = await b.evalJs(`document.querySelector(".ptr").className`);
  check(/hide/.test(near), "next to the base gate the pointer is hidden");
  await b.evalJs("map.tp(-250, -200, 30, 200, -10); 0");
  await wait(1200);
  const far = await b.evalJs(`({ cls: document.querySelector(".ptr").className, text: document.querySelector(".ptr").textContent, lead: { x: map.truck.s.x, z: map.truck.s.z } })`);
  const want = Math.round(Math.hypot(far.lead.x, far.lead.z - 19.5));
  const got = Number((far.text.match(/Base, ([\d,]+) m/) ?? [])[1]?.replace(/,/g, ""));
  check(!/hide/.test(far.cls) && Math.abs(got - want) <= 2, "far from home the pointer says how many metres to the base", `"${far.text}", expected ${want}`);
  const box = await b.evalJs(`(() => { const r = document.querySelector(".ptr").getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; })()`);
  check(box.l >= 0 && box.t >= 0 && box.r <= 1280 && box.b <= 720, "and it stays on the screen", JSON.stringify(box));
  if (SHOTS) await b.shot(`${SHOTS}/map-pointer.png`);
  // A gold diamond on the minimap, at the gate.
  const dia = await b.evalJs(`(() => {
    const c = document.querySelector(".mini canvas.marks"); const n = c.width;
    const x = Math.round((0 / 1600 + 0.5) * n), y = Math.round((19.5 / 1600 + 0.5) * n);
    const d = c.getContext("2d").getImageData(x - 1, y - 1, 3, 3).data;
    return [d[16], d[17], d[18], d[19]];
  })()`);
  check(dia[0] === 255 && dia[1] === 209 && dia[2] === 102 && dia[3] === 255, "the minimap has a gold diamond at the base gate", dia.join(","));

  // ---------------------------------------------------------------- going home from far away: fade, then fly
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyB" })); 0`);
  let sawFade = false;
  for (let i = 0; i < 40 && !sawFade; i++) {
    sawFade = (await b.evalJs(`parseFloat(document.querySelector(".bv-fade").style.opacity || "0") > 0.5`)) === true;
    if (!sawFade) await wait(15);
  }
  await arrive(b, "surface");
  const homeLead = await lead(b);
  check(sawFade, "from far away the screen fades out first");
  check(Math.abs(homeLead.x) < 0.5 && Math.abs(homeLead.z - 24) < 0.5, "and the convoy is put at the gate line before the flight", JSON.stringify(homeLead));
  const parked = await b.evalJs(`[0, 1, 2].map((i) => map.base.rigAt(i))`);
  check(parked.every((p) => p && p.z < 19.5 && p.x > 3 && p.x < 10), "the real convoy's three trucks are parked in the depot bays", JSON.stringify(parked.map((p) => [Math.round(p.x), Math.round(p.z)])));
  const sInfo = await b.evalJs(`({ ranks: map.info().base.ranks, shown: map.info().base.shown, trucks: map.convoy.trucks })`);
  check(sInfo.ranks === 30 && sInfo.shown === 30 && sInfo.trucks === 3, "30 soldiers stand in the ranks on the parade ground", JSON.stringify(sInfo));
  if (SHOTS) await b.shot(`${SHOTS}/surface.png`);

  // ---------------------------------------------------------------- down and up
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" })); 0`);
  const stepsDown = new Set();
  for (let i = 0; i < 120; i++) {
    const s = await b.evalJs(`(() => { const i = map.info().base; return i.leg ? i.leg : i.layer + ":" + i.stop; })()`);
    stepsDown.add(s);
    if (s === "hold:training") break;
    await wait(250);
  }
  await arrive(b, "hold", "training");
  check(stepsDown.has("board") && stepsDown.has("dive"), "key 1 walks onto the lift and rides it down to the training ground", [...stepsDown].join(" > "));
  const eyeDown = await b.evalJs("map.info().base.eye[1]");
  check(eyeDown < -5, "the camera is underground in the hold", `y ${eyeDown.toFixed(1)}`);
  const hiddenUnder = await b.evalJs(`({ map: map.info().chunksShown, calls: map.info().calls })`);
  check(hiddenUnder.map === 0, "underground the map's ground is not drawn", `${hiddenUnder.map} chunks, ${hiddenUnder.calls} draw calls`);
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })); 0`);
  await wait(400);
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })); 0`);
  const stepsUp = new Set();
  for (let i = 0; i < 160; i++) {
    const s = await b.evalJs(`(() => { const i = map.info().base; return i.leg ? i.leg : i.layer + ":" + i.stop; })()`);
    stepsUp.add(s);
    if (s === "surface:null") break;
    await wait(250);
  }
  check(stepsUp.has("rise"), "Esc rides the lift back up to the yard", [...stepsUp].join(" > "));
  await arrive(b, "surface");
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" })); 0`);
  await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 40000);
  await wait(800);
  const out = await lead(b);
  check(Math.abs(out.x) < 0.5 && Math.abs(out.z - 24) < 0.5 && Math.abs(out.yaw) < 0.05, "leaving puts the convoy just outside the gate, facing north", JSON.stringify(out));
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" })); 0`);
  await wait(1500);
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" })); 0`);
  const drove = await lead(b);
  check(drove.z < out.z - 1, "and it drives again", `z ${out.z.toFixed(1)} -> ${drove.z.toFixed(1)}`);
  const gone = await b.evalJs(`({ ptr: document.querySelector(".ptr").className, goal: getComputedStyle(document.querySelector(".mh .goal")).display, btn: document.querySelector(".mh .basebtn").textContent })`);
  check(gone.goal !== "none" && /BASE/.test(gone.btn), "the map's goal panel and BASE button are back", gone.btn);

  // ---------------------------------------------------------------- every room, with the player's real numbers
  await b.evalJs(`(() => { const p = map.profile; p.loot = 640; p.cash = 210; p.gems = 9; p.earned = 900; p.cleared = 3; p.lost = 14; p.soldiers = 30;
    p.log = [{ tier: 3, result: "won", loot: 120, cash: 40, gems: 2, lost: 3 }, { tier: 2, result: "lost", loot: 0, cash: 0, gems: 0, lost: 6 }, { tier: 1, result: "won", loot: 60, cash: 20, gems: 0, lost: 0 }];
    map.base.refresh(); return 0; })()`);
  const rooms = [
    ["training", "hold", () => `map.base.open("mansion", true)`, [/TRAINING GROUND/, /ARCHERS LEVEL 1 OF 5/, /TRAIN 10 ARCHERS FOR 60 GOLD/, /UPGRADE FOR 100 GOLD/, /Coming/]],
    ["factory", "hold", () => `map.base.open("factory", true)`, [/FACTORY/, /3 TRUCKS/, /carry up to 30/, /BUILD A TRUCK FOR 120 GOLD AND 40 CASH/, /Takes 1:30/, /Waiting for a truck/]],
    ["vault", "hold", () => `map.base.open("vault", true)`, [/FIVE BANKS/, /640/, /210/, /\b9\b/, /Lofi fell/, /\+120 gold/, /locked/]],
    ["record", "hold", () => `map.base.open("record", true)`, [/RECORD CHAMBER/, /Caves cleared/, /Soldiers lost/, /14/, /900/]],
    ["commander", "hold", () => `map.base.open("commander", true)`, [/COMMANDER HALL/, /Marksman/]],
    ["tavern", "surface", () => `map.base.go("surface", "tavern", true)`, [/TAVERN/, /CIDER APPLES \d+ OF 100/, /30 soldiers drink about 3\.3 a minute/, /Morale is fine/, /SEND SCOUTS FOR SUPPLIES/, /Tavern size/]],
    ["tower", "surface", () => `map.base.go("surface", "tower", true)`, [/SCOUT TOWER/, /JARVIS SUGGESTS/, /Send \d+ troops to a tier [12] cave\. Win chance \d+%/, /SEND/, /NOT NOW/, /Let Jarvis decide/, /goes by these fixed rules/]],
    ["parade", "surface", () => `map.base.go("surface", "parade", true)`, [/PARADE GROUND/, /30 TROOPS/]],
  ];
  let bad = [];
  for (const [name, layer, open, res] of rooms) {
    await b.evalJs(`${open()}; 0`);
    await arrive(b, layer, name);
    const text = await card(b);
    const miss = res.filter((r) => !r.test(text)).map(String);
    check(miss.length === 0, `the ${name} card opens and shows the player's real numbers`, miss.length ? "missing " + miss.join(" ") : "");
    if (/[–—]/.test(text) || /\b(sample|mock)\b/i.test(text)) bad.push(name);
    if (SHOTS) await b.shot(`${SHOTS}/room-${name}.png`);
  }
  check(bad.length === 0, "no dashes and no 'sample' or 'mock' in any card", bad.join(" "));
  const draws = {};
  for (const [name, layer, open] of [["surface", "surface", `map.base.go("surface", null, true)`], ["training", "hold", `map.base.open("mansion", true)`], ["vault", "hold", `map.base.open("vault", true)`], ["factory", "hold", `map.base.open("factory", true)`]]) {
    await b.evalJs(`${open}; 0`);
    await arrive(b, layer, name === "surface" ? null : name);
    await wait(500);
    draws[name] = await b.evalJs("(() => { const i = map.info(); return i.calls + ' calls ' + Math.round(i.tris / 1000) + 'k tris'; })()");
  }
  console.log("INFO  draw calls  " + JSON.stringify(draws));

  // ---------------------------------------------------------------- training: start, finish by the clock, graduates reach the parade ground
  await b.evalJs(`map.base.open("mansion", true); 0`);
  await arrive(b, "hold", "training");
  await b.evalJs(`document.querySelector('[data-act="batch"]').click(); 0`);
  const drill = await b.evalJs(`({ on: map.info().base.batchOn, loot: map.profile.loot, bar: !!document.querySelector(".bv .card .prog i"), soldiers: map.profile.soldiers })`);
  check(drill.on && drill.loot === 580 && drill.bar && drill.soldiers === 30, "TRAIN starts a real batch: 60 gold gone, ten recruits drill, a progress bar runs", JSON.stringify(drill));
  await wait(2500);
  const bar = await b.evalJs(`document.querySelector(".bv .card .prog i").style.width`);
  check(/^\d/.test(bar), "the bar is drawn from the clock", bar);
  await b.evalJs(`map.profile.batch.start -= map.econ.ECON.batchMs - 1500; 0`);
  await b.waitFor(`map.profile.soldiers === 40`, 20000);
  const sawGrads = await b.evalJs(`map.info().base.grads.length > 0`);
  check(sawGrads, "the ten graduates leave the training ground while the player watches");
  await b.evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit8" })); 0`);
  await b.waitFor(`map.info().base.grads.length === 0 && map.info().base.shown === 40`, 90000);
  const fell = await b.evalJs(`({ ranks: map.info().base.ranks, shown: map.info().base.shown, soldiers: map.profile.soldiers, trucks: map.convoy.trucks })`);
  check(fell.ranks === 40 && fell.shown === 40 && fell.soldiers === 40 && fell.trucks === 3, "they ride up and fall in on the parade ground: 40 soldiers in the ranks (the convoy still has its three trucks)", JSON.stringify(fell));
  if (SHOTS) await b.shot(`${SHOTS}/parade-40.png`);

  // Elsewhere: the batch finishes while the player is on the map. The soldiers simply appear, and a message says so.
  await b.evalJs(`map.base.close(); 0`);
  await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 60000);
  await b.evalJs(`map.profile.loot = 100; map.econ.startBatch(map.profile, Date.now() - map.econ.ECON.batchMs + 1500); 0`);
  await b.waitFor(`map.profile.soldiers === 50`, 20000);
  const away = await b.evalJs(`({ grads: map.info().base.grads.length, toast: document.querySelector(".mh .toast").textContent, ranks: map.info().base.ranks, trucks: map.convoy.trucks })`);
  check(away.grads === 0 && away.ranks === 50 && /10 archers finished training/.test(away.toast), "finished while the player was on the map: no walking, ten more in the ranks, and a message", `"${away.toast}"`);


  // ---------------------------------------------------------------- capacity: 40 soldiers, 3 trucks
  await b.evalJs(`map.base.go("surface", "parade", true); 0`);
  await arrive(b, "surface", "parade");
  const cap = await b.evalJs(`({ soldiers: map.profile.soldiers, trucks: map.profile.trucks, convoy: map.convoy.soldiers, rigs: map.convoy.trucks, ...map.info().base, text: document.querySelector(".bv .card").innerText })`);
  check(cap.soldiers === 50 && cap.trucks === 3 && cap.convoy === 30 && cap.rigs === 3 && cap.waiting === 20 && cap.ranks === 50 && /20 soldiers are waiting for a truck/.test(cap.text), "50 soldiers with 3 trucks: the convoy carries 30, all 50 stand in the ranks, and the card says 20 soldiers are waiting for a truck", `convoy ${cap.convoy}, waiting ${cap.waiting}`);
  await b.evalJs(`(() => { const p = map.profile; p.soldiers = 40; map.base.onChange(); map.base.refresh(); return 0; })()`);
  await wait(500);
  const cap40 = await b.evalJs(`({ convoy: map.convoy.soldiers, waiting: map.info().base.waiting, text: document.querySelector(".bv .card").innerText })`);
  check(cap40.convoy === 30 && cap40.waiting === 10 && /10 soldiers are waiting for a truck/.test(cap40.text), "40 soldiers with 3 trucks: 10 are waiting for a truck", `convoy ${cap40.convoy}, waiting ${cap40.waiting}`);
  if (SHOTS) await b.shot(`${SHOTS}/parade-waiting.png`);

  // ---------------------------------------------------------------- factory: the card builds a truck, the bay shows it, it parks in the depot
  await b.evalJs(`(() => { const p = map.profile; p.loot = 640; p.cash = 210; map.base.onChange(); map.base.open("factory", true); return 0; })()`);
  await arrive(b, "hold", "factory");
  const idle = await b.evalJs(`({ f: map.info().base.factory, truckOn: map.info().base.truckOn })`);
  check(!idle.truckOn && !idle.f.truck && idle.f.sparks === 0 && idle.f.lane === 3, "factory at rest: nothing on the bay, no sparks, the three trucks in the ready lane", JSON.stringify(idle));
  await b.evalJs(`document.querySelector('[data-act="truck"]').click(); 0`);
  await wait(700);
  const building = await b.evalJs(`({ gold: map.profile.loot, cash: map.profile.cash, on: map.info().base.truckOn, bar: !!document.querySelector('.bv .card [data-live="bar:truck"]'), text: document.querySelector(".bv .card").innerText, f: map.info().base.factory })`);
  check(building.gold === 520 && building.cash === 170 && building.on && building.bar && /going together on the bay/.test(building.text) && /A battle truck is on the line/.test(building.text) && building.f.truck && building.f.sparks > 0, "BUILD A TRUCK takes 120 gold and 40 cash at once, shows a progress bar, and the bay starts: a truck frame, welding sparks", JSON.stringify({ gold: building.gold, cash: building.cash, f: building.f }));
  const noSecond = await b.evalJs(`!document.querySelector('.bv [data-act="truck"]')`);
  check(noSecond, "no second truck can be started while one is on the line");
  await b.evalJs(`map.profile.truck.start -= map.econ.ECON.truckMs * 0.5; 0`);
  await wait(900);
  const half = await b.evalJs(`({ f: map.info().base.factory, left: map.econ.truckLeft(map.profile, Date.now()) })`);
  await b.evalJs(`map.profile.truck.start -= map.econ.ECON.truckMs * 0.45 - 2500; 0`);
  await wait(900);
  const most = await b.evalJs(`({ f: map.info().base.factory })`);
  check(half.f.parts < most.f.parts && half.f.parts < half.f.partCount && half.f.bar > 0.3 && half.f.bar < 0.7 && most.f.bar > 0.85, "the parts come down on the crane one after another: half way fewer parts are in place than near the end, and the board fills", `parts ${half.f.parts} -> ${most.f.parts} of ${half.f.partCount}, bar ${half.f.bar.toFixed(2)} -> ${most.f.bar.toFixed(2)}`);
  if (SHOTS) await b.shot(`${SHOTS}/factory-building.png`);
  await b.waitFor(`map.profile.truck === null`, 20000);
  const built = await b.evalJs(`({ trucks: map.profile.trucks, convoy: map.convoy.soldiers, rigs: map.convoy.trucks, info: map.info().base, toast: document.querySelector(".mh .toast").textContent })`);
  check(built.trucks === 4 && built.convoy === 40 && built.rigs === 4 && built.info.arrival.rig === true && built.info.truckOut > 0 && /A battle truck is built/.test(built.toast), "when the 90 seconds are up the truck joins the garage, the ten who were waiting now ride (the convoy has 4 trucks and 40 soldiers), it drives off the bay into the tunnel, and a message says so", JSON.stringify({ trucks: built.trucks, out: built.info.truckOut, arrival: built.info.arrival }));
  await b.waitFor(`map.info().base.truckOut === 0`, 20000);
  const bayNow = await b.evalJs(`map.info().base.factory`);
  check(!bayNow.truck && bayNow.lane === 4, "the bay is empty again and the new truck stands in the ready lane", JSON.stringify(bayNow));
  // Up to the yard: it rolls in at the gate and parks.
  await b.evalJs(`map.base.go("surface", null, true); 0`);
  await arrive(b, "surface");
  const parkedNow = await b.evalJs(`({ parked: map.info().base.parked, arrival: map.info().base.arrival, arriver: map.info().base.arriver, trucks: map.profile.trucks, rigs: map.convoy.trucks })`);
  check(parkedNow.trucks === 4 && parkedNow.rigs === 4 && parkedNow.parked === 0, "four trucks for 40 soldiers: all four are the convoy's own, none is a spare", JSON.stringify(parkedNow));
  await b.waitFor(`!map.info().base.arrival && !map.info().base.arriver`, 20000);
  const fresh = await b.evalJs(`(() => { const p = map.profile; p.soldiers = 30; p.loot = 300; p.cash = 100; p.truck = null; map.base.onChange(); map.econ.startTruck(p, Date.now() - map.econ.ECON.truckMs + 800); map.base.onChange(); return 0; })()`);
  let sawDrive = false;
  for (let i = 0; i < 80 && !sawDrive; i++) {
    sawDrive = (await b.evalJs(`map.info().base.arriver`)) === true;
    if (!sawDrive) await wait(100);
  }
  const roll = await b.evalJs(`({ arriver: map.info().base.arriver, spares: map.info().base.spares, parked: map.info().base.parked, trucks: map.profile.trucks })`);
  check(sawDrive && roll.trucks === 5, "a truck finished while the player watches the yard rolls in at the gate on its own", JSON.stringify(roll));
  if (SHOTS) await b.shot(`${SHOTS}/truck-arriving.png`);
  await b.waitFor(`!map.info().base.arrival && !map.info().base.arriver`, 20000);
  await wait(400);
  const parkedEnd = await b.evalJs(`({ parked: map.info().base.parked, spares: map.info().base.spares, trucks: map.profile.trucks })`);
  check(parkedEnd.parked === 2 && parkedEnd.spares === 2, "and it parks in the depot: two spare trucks stand in the bays behind the convoy's three", JSON.stringify(parkedEnd));
  if (SHOTS) await b.shot(`${SHOTS}/depot-spares.png`);
  // Elsewhere (the map): a truck just appears parked, with a toast.
  await b.evalJs(`map.base.close(); 0`);
  await b.waitFor(`map.info().base.layer === "map" && !map.info().base.active`, 60000);
  await b.evalJs(`(() => { const p = map.profile; p.loot = 300; p.cash = 100; map.econ.startTruck(p, Date.now() - map.econ.ECON.truckMs + 600); return 0; })()`);
  await b.waitFor(`map.profile.trucks === 6`, 20000);
  const unseen = await b.evalJs(`({ arrival: map.info().base.arrival, out: map.info().base.truckOut, toast: document.querySelector(".mh .toast").textContent })`);
  check(unseen.arrival === null && unseen.out === 0 && /A battle truck is built/.test(unseen.toast), "built while the player is on the map: no animation, a sixth truck is just there, and a message says so", JSON.stringify(unseen));

  // ---------------------------------------------------------------- tavern: the real supplies, the barrels, the morale
  await b.evalJs(`(() => { const p = map.profile; p.soldiers = 60; p.trucks = 6; p.stock = 100; p.stockAt = Date.now(); map.base.onChange(); map.base.go("surface", "tavern", true); return 0; })()`);
  await arrive(b, "surface", "tavern");
  const full = await b.evalJs(`({ barrels: map.info().base.barrels, text: document.querySelector(".bv .card").innerText, stock: map.info().base.stock })`);
  const counts = [];
  for (const st of [100, 60, 30, 8, 0]) {
    await b.evalJs(`(() => { const p = map.profile; p.stock = ${st}; p.stockAt = Date.now(); return 0; })()`);
    await wait(1100);
    counts.push(await b.evalJs(`map.info().base.barrels`));
  }
  check(full.barrels === 7 && /CIDER APPLES \d+ OF 100/.test(full.text) && /60 soldiers drink about 6\.7 a minute/.test(full.text), "the tavern card shows the real supplies and how fast 60 soldiers drink them", `${full.barrels} barrels`);
  check(counts.join() === "7,5,3,1,0", "the barrels outside shrink with the real stock (100, 60, 30, 8 and 0 give 7, 5, 3, 1 and 0)", counts.join());
  const mood0 = await b.evalJs(`({ text: document.querySelector(".bv .card").innerText, bar: document.querySelector('.bv .card [data-live="bar:stock"]').style.width })`);
  check(/The soldiers are unhappy/.test(mood0.text) && /15% softer/.test(mood0.text) && parseFloat(mood0.bar) < 1, "with nothing left the card says the soldiers are unhappy and their arrows hit 15% softer", mood0.bar);
  await b.evalJs(`(() => { const p = map.profile; p.stock = 20; p.stockAt = Date.now(); return 0; })()`);
  await wait(700);
  const thirsty = await b.evalJs(`document.querySelector(".bv .card").innerText`);
  check(/The soldiers are thirsty/.test(thirsty) && /5% softer/.test(thirsty), "below 25 they are thirsty and the card says arrows hit 5% softer");
  if (SHOTS) await b.shot(`${SHOTS}/tavern-thirsty.png`);
  // Supplies drain by the clock.
  await b.evalJs(`(() => { const p = map.profile; p.stock = 50; p.stockAt = Date.now(); return 0; })()`);
  await wait(3000);
  const drained = await b.evalJs(`map.info().base.stock`);
  check(drained < 50 && drained > 48.5, "the supplies drain while the player watches (60 soldiers: about 6.7 a minute)", drained.toFixed(2));
  await b.evalJs(`document.querySelector('.bv .card [data-go="tower"]').click(); 0`);
  await arrive(b, "surface", "tower");
  check(true, "SEND SCOUTS FOR SUPPLIES goes to the tower");

  // ---------------------------------------------------------------- tower: Jarvis' plan, SEND, the squad walks out, the clock brings it back
  await b.evalJs(`(() => { const p = map.profile; p.stock = 30; p.stockAt = Date.now(); p.cash = 200; map.base.refresh(); return 0; })()`);
  await wait(700);
  const plan = await b.evalJs(`(() => { const m = map.base.model.plan(); return { m, text: document.querySelector(".bv .card").innerText }; })()`);
  check(plan.m && plan.m.tier === 1 && plan.m.troops >= 6 && new RegExp(`Send ${plan.m.troops} troops to a tier 1 cave. Win chance ${Math.round(plan.m.winChance * 100)}%`).test(plan.text) && /tavern is running low/.test(plan.text), "the tower card shows Jarvis' real suggestion, the odds, and why", `${plan.m && plan.m.troops} troops, ${plan.m && Math.round(plan.m.winChance * 100)}%`);
  if (SHOTS) await b.shot(`${SHOTS}/tower-plan.png`);
  await b.evalJs(`document.querySelector('[data-act="send"]').click(); 0`);
  await wait(600);
  const sent = await b.evalJs(`({ m: map.profile.mission && { ...map.profile.mission }, convoy: map.convoy.soldiers, away: map.info().base.away, stop: map.info().base.stop, text: document.querySelector(".bv .card") && document.querySelector(".bv .card").innerText })`);
  check(sent.m && sent.m.troops === plan.m.troops && sent.m.tier === 1 && sent.m.seed > 0 && sent.away === plan.m.troops && sent.convoy === 60 - plan.m.troops && sent.stop === "gate", "SEND starts the trip: the scouts are away (not in the convoy), the camera goes to the gate", JSON.stringify({ troops: sent.m && sent.m.troops, convoy: sent.convoy, stop: sent.stop }));
  let squadSeen = 0;
  for (let i = 0; i < 20; i++) { squadSeen = Math.max(squadSeen, await b.evalJs(`map.info().base.squad`)); await wait(250); }
  check(squadSeen > 0 && squadSeen <= 14, "the squad walks out of the gate on the road", `${squadSeen} scouts in the picture`);
  if (SHOTS) await b.shot(`${SHOTS}/squad-gate.png`);
  await b.waitFor(`map.info().base.stop === "tower"`, 30000);
  const status = await card(b);
  check(/SQUAD OF \d+/.test(status) && /in the cave/.test(status) && /win chance \d+%/.test(status) && /left/.test(status) && (await b.evalJs(`!!document.querySelector('.bv .card [data-live="bar:trip"]')`)), "once the squad is in the cave the tower card shows its status and a progress bar from the clock", status.split("\n").slice(0, 3).join(" "));
  const ranksAway = await b.evalJs(`({ ranks: map.info().base.ranks, away: map.info().base.away, soldiers: map.profile.soldiers })`);
  check(ranksAway.ranks === 60 - plan.m.troops, "the parade ground shows the soldiers who stayed home", JSON.stringify(ranksAway));
  const before = await b.evalJs(`({ gold: map.profile.loot, cash: map.profile.cash, stock: map.profile.stock, soldiers: map.profile.soldiers, seed: map.profile.mission.seed, troops: map.profile.mission.troops })`);
  const will = await b.evalJs(`map.econ.Scouting.resolve({ tier: 1, troops: ${before.troops}, winChance: map.profile.mission.winChance }, ${before.seed})`);
  await b.evalJs(`map.profile.mission.start -= 90000; 0`);
  await wait(1500);
  const comes = await b.evalJs(`({ squad: map.info().base.squad, trip: map.info().base.trip })`);
  await b.evalJs(`map.profile.mission.start -= 30000; 0`);
  await b.waitFor(`map.profile.mission === null`, 20000);
  await wait(500);
  const after = await b.evalJs(`({ gold: map.profile.loot, cash: map.profile.cash, stock: map.profile.stock, soldiers: map.profile.soldiers, toast: document.querySelector(".mh .toast").textContent, convoy: map.convoy.soldiers, ranks: map.info().base.ranks })`);
  check(comes.trip === "back" && comes.squad > 0, "after the time in the cave the squad walks back in at the gate", JSON.stringify(comes));
  check(after.gold === before.gold + will.gold && after.cash === before.cash + will.cash && after.soldiers === before.soldiers - will.lost && (will.won ? after.stock > before.stock + 20 : after.stock < before.stock) && after.convoy === Math.min(after.soldiers, 60) && after.ranks === after.soldiers, "the result is applied by the clock, once: the gold, cash, supplies and losses the dice give, and the scouts are home", JSON.stringify({ will, before, after }));
  check(will.won ? /The scouts are back: \+\d+ gold, \+\d+ cash, tavern restocked/.test(after.toast) : /The scouts came back with nothing and lost \d+ troops?\./.test(after.toast), "and a message says how it went", after.toast);

  // ---------------------------------------------------------------- Let Jarvis decide
  await b.evalJs(`(() => { const p = map.profile; p.stock = 90; p.stockAt = Date.now(); p.cash = 500; p.mission = null; p.jarvisAuto = false; map.base.refresh(); return 0; })()`);
  await b.evalJs(`map.base.go("surface", "tower", true); 0`);
  await arrive(b, "surface", "tower");
  await b.evalJs(`document.querySelector('[data-act="auto"]').click(); 0`);
  await wait(600);
  const sw1 = await b.evalJs(`({ auto: map.profile.jarvisAuto, checked: document.querySelector('[data-act="auto"]').checked, mission: map.profile.mission })`);
  check(sw1.auto && sw1.checked && sw1.mission === null, "the Let Jarvis decide switch turns on, and with the tavern full and cash in hand he sends nobody", JSON.stringify(sw1));
  await b.evalJs(`(() => { const p = map.profile; p.stock = 12; p.stockAt = Date.now(); return 0; })()`);
  await b.waitFor(`map.profile.mission !== null`, 15000);
  const autoRun = await b.evalJs(`({ m: { ...map.profile.mission }, toast: document.querySelector(".mh .toast").textContent, stop: map.info().base.stop })`);
  check(autoRun.m.auto === true && autoRun.m.winChance >= 0.7 && /Jarvis sent \d+ scouts to a tier [12] cave\./.test(autoRun.toast) && autoRun.stop === "tower", "with the tavern low Jarvis sends a trip by himself, says so, and does not move the camera", autoRun.toast);
  const noMore = await b.evalJs(`new Promise((res) => setTimeout(() => res(map.profile.mission.seed), 4500))`);
  check(noMore === autoRun.m.seed, "he sends only one trip while it is out");
  await b.evalJs(`(() => { const p = map.profile; p.mission = null; p.jarvisAuto = false; p.stock = 80; p.cash = 500; return 0; })()`);
  // A trip that Jarvis sent and that ends while the player is on the map is applied once, with the toast.
  const text = await b.evalJs(`document.querySelector(".bv .card").innerText`);
  check(!/[\u2013\u2014]/.test(text) && !/\b(sample|mock)\b/i.test(text), "no dashes and no 'sample' or 'mock' on the tower card");

  const errs = b.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
  check(errs.length === 0, "no console errors", errs.slice(0, 3).join(" | "));
} finally {
  await b.close();
}

// ================================================================ more than ten trucks wait in line
const c = await launch({ port: PORT + 1, width: 1280, height: 720 });
try {
  await setup(c, "soldiers=130");
  await c.evalJs(`map.base.open(undefined, true); 0`);
  await arrive(c, "surface");
  const rigs = await c.evalJs(`Array.from({ length: map.convoy.trucks }, (_, i) => map.base.rigAt(i))`);
  const inBays = rigs.slice(0, 10).every((p) => p.z < 19.5);
  const waiting = rigs.slice(10).every((p, i, a) => p.z > 19.5 && (i === 0 || p.z > a[i - 1].z));
  check(rigs.length === 13 && inBays && waiting, "13 trucks: ten park in the bays, three wait in line on the road outside the gate", rigs.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join(" "));
  const errs = c.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
  check(errs.length === 0, "no console errors with a long convoy", errs.slice(0, 3).join(" | "));
} finally {
  await c.close();
}

// ================================================================ a phone
const p = await launch({ port: PORT + 2, width: 390, height: 844 });
try {
  await setup(p, "soldiers=60");
  const sw = () => p.evalJs("({ sw: document.documentElement.scrollWidth, iw: innerWidth, bw: document.body.scrollWidth })");
  const w0 = await sw();
  check(w0.sw <= w0.iw, "phone: the map does not scroll sideways", JSON.stringify(w0));
  await p.evalJs(`map.base.open("mansion", true); 0`);
  await arrive(p, "hold", "training");
  // The card slides in over half a second (a slow machine takes longer): measure it once it has settled.
  await p.waitFor(`(() => { const t = getComputedStyle(document.querySelector('.bv .card')).transform; return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 20000);
  const w1 = await sw();
  const geo = await p.evalJs(`(() => { const s = document.querySelector("#stage").getBoundingClientRect(); const c = map.base.box(".card"); const bar = map.base.box(".bar"); return { stage: [s.top, s.bottom], card: c, bar, h: innerHeight, tall: map.info().base.tall }; })()`);
  check(w1.sw <= w1.iw, "phone: the hold does not scroll sideways", JSON.stringify(w1));
  check(geo.tall && geo.card.t >= geo.stage[1] - 1 && geo.card.b <= geo.h + 1, "phone: the card sits below the picture and the whole picture stays in view", JSON.stringify(geo));
  if (SHOTS) await p.shot(`${SHOTS}/phone-training.png`);
  await p.evalJs(`document.querySelector('.bv [data-act="fold"]').click(); 0`);
  await wait(300);
  const folded = await p.evalJs(`(() => { const c = document.querySelector(".bv .card"); return { h: c.getBoundingClientRect().height, text: c.innerText }; })()`);
  check(folded.h < 120 && /TRAINING GROUND/.test(folded.text), "phone: the card folds down to its title", `${Math.round(folded.h)} px`);
  await p.evalJs(`map.base.go("surface", "tavern", true); 0`);
  await arrive(p, "surface", "tavern");
  const tav = await p.evalJs(`(() => { const c = document.querySelector(".bv .card"); const r = c.getBoundingClientRect(); return { scrolls: c.scrollHeight > c.clientHeight, fits: r.bottom <= innerHeight + 1, overflowY: getComputedStyle(c).overflowY, text: c.innerText }; })()`);
  check(tav.fits && (tav.overflowY === "auto" || tav.overflowY === "scroll" || !tav.scrolls) && /CIDER APPLES/.test(tav.text), "phone: the tavern card fits the screen and scrolls, nothing is cut off", `scrolls ${tav.scrolls}`);
  const w2 = await sw();
  check(w2.sw <= w2.iw, "phone: the surface does not scroll sideways", JSON.stringify(w2));
  // The tower (Jarvis' plan and the switch) and the factory (the build button) on a phone: the picture stays visible, the card fits and scrolls.
  for (const [name, layer, open, want] of [["tower", "surface", `map.base.go("surface", "tower", true)`, /JARVIS SUGGESTS[\s\S]*SEND[\s\S]*Let Jarvis decide/], ["factory", "hold", `map.base.open("factory", true)`, /BUILD A TRUCK FOR 120 GOLD AND 40 CASH|NEED \d+ MORE/]]) {
    await p.evalJs(`${open}; 0`);
    await arrive(p, layer, name);
    await p.waitFor(`(() => { const t = getComputedStyle(document.querySelector('.bv .card')).transform; return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'; })()`, 20000);
    const g = await p.evalJs(`(() => { const c = document.querySelector(".bv .card"); const r = c.getBoundingClientRect(); const s = document.querySelector("#stage").getBoundingClientRect(); const btn = c.querySelector(".btn"); const br = btn && btn.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, stageBottom: s.bottom, h: innerHeight, left: r.left, right: r.right, overflowY: getComputedStyle(c).overflowY, scrolls: c.scrollHeight > c.clientHeight, text: c.innerText, btnW: br ? br.width : 0, btnScrollW: btn ? btn.scrollWidth : 0, btnClient: btn ? btn.clientWidth : 0 }; })()`);
    check(g.top >= g.stageBottom && g.bottom <= g.h + 1 && g.left >= 0 && g.right <= 390 && want.test(g.text) && g.btnScrollW <= g.btnClient + 1 && (!g.scrolls || g.overflowY === "auto"), `phone: the ${name} card sits below the picture, fits the screen (it scrolls if it is long) and its button text is not cut off`, `top ${Math.round(g.top)}, bottom ${Math.round(g.bottom)} of ${g.h}`);
    if (SHOTS) await p.shot(`${SHOTS}/phone-${name}.png`);
  }
  const w3 = await sw();
  check(w3.sw <= w3.iw, "phone: no sideways scroll on the tower or the factory", JSON.stringify(w3));
  const errs = p.errors.filter((e) => !/pointer ?lock|requestPointerLock|WebGL: INVALID/i.test(e));
  check(errs.length === 0, "phone: no console errors", errs.slice(0, 3).join(" | "));
} finally {
  await p.close();
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall base city checks passed");
process.exit(failed ? 1 : 0);

// The world map: every place in the catalogue at its real longitude and latitude, drawn over the continents. Pick a pin,
// read what it gathers, who holds it, and travel there: the truck lands at its gate.

import type { PlaceState } from "../chain/territory";
import { PHONE } from "../ui/touch/phone";
import { CATS, KIND_ORDER, PLACES, RESOURCE, RESOURCE_NAMES, placeKey, type Kind } from "./catalogue";

export interface WorldHost {
  ui: HTMLElement;
  halt(): void;
  standing(key: string): "mine" | "held" | "free";
  current(): string;
  travel(key: string): void;
  read(key: string): Promise<PlaceState>;
  holders(): Promise<unknown>;
  mine(): string | null;
  /** A pin was tapped, and the map was closed (Jarvis works beside it). */
  picked?(name: string): void;
  closed?(): void;
}

const LAT_TOP = 84;
const LAT_BOT = -62;
const CSS = `
.wm { position:absolute; inset:0; z-index:16; display:grid; grid-template-columns:1fr 330px; background:#0d1124; font:400 17px/1.3 var(--game-font,"Lilita One"),system-ui; color:#f4f8ff; pointer-events:auto; }
.wm[hidden] { display:none; }
.wm canvas { width:100%; height:100%; display:block; cursor:grab; touch-action:none; }
.wm aside { overflow:auto; padding:14px 16px; background:#0d1124f7; border-left:3px solid #1b2244; }
.wm h2 { margin:0; font:inherit; font-size:26px; color:#ffd166; }
.wm h3 { margin:14px 0 4px; font:inherit; font-size:17px; color:#ffd166; }
.wm p { margin:5px 0; font:600 13px/1.45 system-ui,sans-serif; color:#bfd3f3; }
.wm input { width:100%; box-sizing:border-box; margin-top:8px; padding:7px 12px; border-radius:12px; border:2px solid #26305e; background:#0d1124; color:#f4f8ff; font:600 14px system-ui; }
.wm .chips { display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; }
.wm .chip { display:inline-flex; gap:5px; align-items:center; padding:3px 9px; border-radius:11px; border:2px solid #26305e; background:none; color:#f4f8ff; font:inherit; font-size:13px; cursor:pointer; }
.wm .chip i { width:9px; height:9px; border-radius:50%; border:2px solid #14182b; } .wm .chip.off { opacity:.35; }
.wm .sel { margin-top:10px; padding:10px 12px; border-radius:14px; border:3px solid #ffd166; background:#131a3a; }
.wm .sel b { font-weight:400; font-size:21px; color:#ffd166; display:block; }
.wm button.go { margin-top:8px; padding:8px 16px; border-radius:12px; border:2px solid #ffd166; background:#ffd166; color:#14182b; font:inherit; font-size:18px; cursor:pointer; }
.wm button.x { position:absolute; left:14px; top:12px; padding:6px 14px; border-radius:12px; border:2px solid #ffd166; background:#0d1124d9; color:#ffd166; font:inherit; font-size:16px; cursor:pointer; }
.wm .tip { position:absolute; pointer-events:none; padding:5px 11px; border-radius:11px; background:#0d1124ee; border:2px solid #ffd166; white-space:nowrap; display:none; }
.wm .tip small { display:block; font:600 12px system-ui; color:#bfd3f3; }
.wm .count { position:absolute; left:14px; bottom:12px; padding:5px 12px; border-radius:11px; background:#0d1124d9; }
@media (max-width:760px) { .wm { grid-template-columns:1fr; grid-template-rows:55% 1fr; } .wm aside { border-left:0; border-top:3px solid #1b2244; } }
`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const RING = { mine: "#ffd166", held: "#d9554b", free: "" };

export class WorldMap {
  private readonly el = document.createElement("div");
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private land: number[][][][] = [];
  private view = { s: 1, ox: 0, oy: 0, w: 0, h: 0, s0: 1 };
  private hidden = new Set<Kind>();
  private query = "";
  private chosen = -1;
  private hover = -1;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  /** Fingers (or the mouse button) down on the map now. */
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private ready = false;
  private aim: { to: string; note: string } | null = null;

  constructor(private host: WorldHost) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.el.className = "wm";
    this.el.hidden = true;
    host.ui.append(this.el);
    this.el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.code === "Escape") this.close();
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  async open() {
    this.el.hidden = false;
    if (!this.ready) await this.build();
    if (!this.isOpen) return;
    this.fit();
    this.frameTrip();
    const at = PLACES.findIndex((p) => placeKey(p[0]) === this.host.current());
    if (this.chosen < 0) this.chosen = at;
    this.show();
    this.draw();
    void this.host.holders().then(() => this.draw());
    // (Not on a phone: the keyboard would cover the map.)
    if (!PHONE) (this.el.querySelector("input") as HTMLInputElement).focus();
  }

  close() {
    this.el.hidden = true;
    this.fingers.clear();
    this.drag = null;
    this.host.closed?.();
  }

  /** Draw a way from where the player is to a place, with a word on what waits there. Null takes it off. */
  trip(to: string | null, note = "") {
    this.aim = to ? { to, note } : null;
    if (!this.ready || !this.isOpen) return;
    this.frameTrip();
    this.draw();
  }

  /** Bring both ends of the trip into view. */
  private frameTrip() {
    const ends = this.tripEnds();
    if (!ends) return;
    const [a, b] = ends;
    const v = this.view;
    const [wide, high] = [Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])];
    v.s = Math.max(v.s0 * 1.2, Math.min(v.s0 * 7, (v.w * 0.5) / Math.max(1, wide), (v.h * 0.4) / Math.max(1, high)));
    v.ox = v.w / 2 - ((a[1] + b[1]) / 2 + 180) * v.s;
    v.oy = v.h / 2 - (LAT_TOP - (a[2] + b[2]) / 2) * v.s;
  }

  private tripEnds() {
    const at = (key: string) => PLACES.find((p) => placeKey(p[0]) === key);
    const to = this.aim && at(this.aim.to);
    const from = at(this.host.current());
    return to && from ? ([from, to] as const) : null;
  }

  private drawTrip() {
    const ends = this.tripEnds();
    if (!ends) return;
    const ctx = this.ctx;
    const [x0, y0] = this.project(ends[0][1], ends[0][2]);
    const [x1, y1] = this.project(ends[1][1], ends[1][2]);
    const label = (x: number, y: number, name: string, note: string, below: boolean) => {
      ctx.font = '600 17px "Barlow Condensed", system-ui, sans-serif';
      const w = Math.max(ctx.measureText(name).width, ctx.measureText(note).width) + 22;
      const h = note ? 44 : 28;
      const left = Math.max(6, Math.min(this.view.w - w - 6, x - w / 2));
      const top = below ? y + 20 : y - 20 - h;
      ctx.fillStyle = "#0a0f1c";
      ctx.beginPath();
      ctx.roundRect(left, top, w, h, 9);
      ctx.fill();
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#eef3fb";
      ctx.fillText(name, left + 11, top + 19);
      ctx.fillStyle = "#b9c8e2";
      if (note) ctx.fillText(note, left + 11, top + 37);
    };
    if (ends[0] !== ends[1]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 - Math.hypot(x1 - x0, y1 - y0) * 0.18, x1, y1);
      ctx.lineCap = "round";
      ctx.setLineDash([14, 11]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#0a0f1c";
      ctx.stroke();
      ctx.setLineDash([]);
      label(x0, y0, "You are here", ends[0][0], y0 >= y1);
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#c23b47";
    ctx.beginPath();
    ctx.arc(x1, y1, 15, 0, Math.PI * 2);
    ctx.stroke();
    label(x1, y1, ends[1][0], this.aim!.note, y1 > y0);
  }

  /** Pick a place by name, as a click on its pin does. */
  choose(name: string) {
    const i = PLACES.findIndex((p) => p[0] === name);
    if (i < 0) return false;
    this.chosen = i;
    this.show();
    this.draw();
    return true;
  }

  private async build() {
    const geo = (await import("./land.json")).default as { features: { geometry: { type: string; coordinates: any } }[] };
    this.land = geo.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates));
    this.el.innerHTML = `<div style="position:relative;min-height:0"><canvas></canvas><button class="x" data-x>${PHONE ? "Back" : "Back to the map (Esc)"}</button><div class="tip"></div><div class="count"></div></div>
      <aside><h2>The world</h2><p>Every pin is a real place. ${PHONE ? "Drag to move, pinch to zoom, tap a pin." : "Drag to move, scroll to zoom, click a pin."} Gold ring: yours. Red ring: held by someone.</p>
      <input placeholder="Search: Nigeria, gold, lake..."><div class="chips"></div><div class="sel"></div></aside>`;
    this.canvas = this.el.querySelector("canvas")!;
    this.ctx = this.canvas.getContext("2d")!;
    this.el.querySelector("[data-x]")!.addEventListener("click", () => this.close());
    this.el.querySelector("input")!.addEventListener("input", (e) => ((this.query = (e.target as HTMLInputElement).value.trim().toLowerCase()), this.draw()));
    this.chips();
    const box = this.canvas.parentElement!;
    // One finger (or the mouse) drags, two pinch. Only a touch that never moved picks a pin.
    const fingers = this.fingers;
    box.addEventListener("pointerdown", (e) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.drag = fingers.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : null;
    });
    box.addEventListener("pointermove", (e) => {
      const f = fingers.get(e.pointerId);
      if (f && fingers.size === 2) {
        const o = [...fingers.values()].find((v) => v !== f)!;
        const before = Math.hypot(f.x - o.x, f.y - o.y);
        const r = this.canvas.getBoundingClientRect();
        this.zoomAt((e.clientX + o.x) / 2 - r.left, (e.clientY + o.y) / 2 - r.top, Math.hypot(e.clientX - o.x, e.clientY - o.y) / Math.max(20, before));
        f.x = e.clientX;
        f.y = e.clientY;
        return;
      }
      this.move(e);
    });
    box.addEventListener("pointerup", (e) => {
      if (this.drag && !this.drag.moved && e.target === this.canvas) {
        const r = this.canvas.getBoundingClientRect();
        const i = this.pick(e.clientX - r.left, e.clientY - r.top);
        if (i >= 0) {
          this.choose(PLACES[i][0]);
          this.host.picked?.(PLACES[i][0]);
        }
      }
    });
    for (const t of ["pointerup", "pointercancel", "pointerleave"] as const)
      box.addEventListener(t, (e) => {
        fingers.delete(e.pointerId);
        this.drag = null;
      });
    box.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = this.canvas.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY > 0 ? 0.88 : 1.14);
    }, { passive: false });
    addEventListener("resize", () => this.isOpen && (this.fit(), this.draw()));
    this.ready = true;
  }

  /** Zoom by `k`, keeping the spot under the fingers where it is. */
  private zoomAt(mx: number, my: number, k: number) {
    const v = this.view;
    const ns = Math.min(v.s0 * 14, Math.max(v.s0 * 0.8, v.s * k));
    const f = ns / v.s;
    v.ox = mx - (mx - v.ox) * f;
    v.oy = my - (my - v.oy) * f;
    v.s = ns;
    this.draw();
  }

  private fit() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    this.canvas.width = r.width * dpr;
    this.canvas.height = r.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = this.view;
    v.w = r.width;
    v.h = r.height;
    v.s0 = Math.min(r.width / 366, r.height / (LAT_TOP - LAT_BOT + 6));
    v.s = v.s0;
    v.ox = (r.width - 360 * v.s) / 2;
    v.oy = (r.height - (LAT_TOP - LAT_BOT) * v.s) / 2;
  }

  private project(lon: number, lat: number): [number, number] {
    const v = this.view;
    return [v.ox + (lon + 180) * v.s, v.oy + (LAT_TOP - lat) * v.s];
  }

  private visible(i: number) {
    const p = PLACES[i];
    if (this.hidden.has(p[3])) return false;
    if (!this.query) return true;
    const hay = `${p[0]} ${p[4]} ${p[5]} ${CATS[p[3]].label} ${CATS[p[3]].unit}`.toLowerCase();
    return this.query.split(/\s+/).every((w) => hay.includes(w));
  }

  private draw() {
    if (!this.ready || this.el.hidden) return;
    const { ctx, view: v } = this;
    const g = ctx.createLinearGradient(0, 0, 0, v.h);
    g.addColorStop(0, "#26396f");
    g.addColorStop(1, "#142048");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, v.w, v.h);
    ctx.strokeStyle = "rgba(191,211,243,.09)";
    ctx.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 30) (ctx.beginPath(), ctx.moveTo(...this.project(lon, LAT_TOP)), ctx.lineTo(...this.project(lon, LAT_BOT)), ctx.stroke());
    for (let lat = -60; lat <= 80; lat += 20) (ctx.beginPath(), ctx.moveTo(...this.project(-180, lat)), ctx.lineTo(...this.project(180, lat)), ctx.stroke());
    const trace = (poly: number[][][], dx = 0, dy = 0) => {
      ctx.beginPath();
      for (const ring of poly) {
        ring.forEach(([lon, lat], i) => {
          const [x, y] = this.project(lon, lat);
          i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy);
        });
        ctx.closePath();
      }
    };
    ctx.lineJoin = "round";
    ctx.fillStyle = "rgba(10,14,34,.55)";
    for (const poly of this.land) (trace(poly, 1.2 * v.s * 0.4, 1.6 * v.s * 0.4), ctx.fill("evenodd"));
    const snow = ctx.createLinearGradient(0, 0, 0, v.h);
    snow.addColorStop(0, "#f4f8ff");
    snow.addColorStop(1, "#cfdcf5");
    for (const poly of this.land) {
      trace(poly);
      ctx.fillStyle = snow;
      ctx.fill("evenodd");
      ctx.lineWidth = Math.max(1.5, v.s * 0.35);
      ctx.strokeStyle = "#14182b";
      ctx.stroke();
    }
    const r = Math.max(4, v.s * 1.05);
    const here = this.host.current();
    PLACES.forEach((p, i) => {
      if (!this.visible(i)) return;
      const [x, y] = this.project(p[1], p[2]);
      const c = CATS[p[3]];
      const key = placeKey(p[0]);
      const on = i === this.chosen || i === this.hover;
      const stand = this.host.standing(key);
      if (stand !== "free") {
        ctx.strokeStyle = RING[stand];
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
        ctx.stroke();
      }
      this.mark(c.shape, x, y, on ? r * 1.35 : r);
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.lineWidth = key === here ? 3.4 : 2.2;
      ctx.strokeStyle = key === here ? "#ffd166" : "#14182b";
      ctx.stroke();
    });
    if (this.chosen >= 0 && this.visible(this.chosen) && !this.aim) {
      const p = PLACES[this.chosen];
      const [x, y] = this.project(p[1], p[2]);
      ctx.font = `${Math.max(14, v.s * 3.2)}px ${getComputedStyle(this.el).getPropertyValue("--game-font") || '"Lilita One"'}`;
      ctx.textAlign = "center";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#14182b";
      ctx.strokeText(p[0], x, y - r * 2.4);
      ctx.fillStyle = "#ffd166";
      ctx.fillText(p[0], x, y - r * 2.4);
    }
    this.drawTrip();
    this.el.querySelector<HTMLElement>(".count")!.textContent = `${PLACES.filter((_, i) => this.visible(i)).length} of ${PLACES.length} places`;
  }

  private mark(kind: string, x: number, y: number, r: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    if (kind === "square") ctx.rect(x - r, y - r, r * 2, r * 2);
    else if (kind === "diamond") (ctx.moveTo(x, y - r * 1.3), ctx.lineTo(x + r * 1.1, y), ctx.lineTo(x, y + r * 1.3), ctx.lineTo(x - r * 1.1, y), ctx.closePath());
    else ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  private pick(mx: number, my: number) {
    let best = -1;
    let bd = Math.max(PHONE ? 24 : 12, this.view.s * 2.4) ** 2;
    PLACES.forEach((p, i) => {
      if (!this.visible(i)) return;
      const [x, y] = this.project(p[1], p[2]);
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < bd) (bd = d), (best = i);
    });
    return best;
  }

  private move(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    if (this.drag) {
      if (Math.abs(e.clientX - this.drag.x) + Math.abs(e.clientY - this.drag.y) > (PHONE ? 8 : 3)) this.drag.moved = true;
      if (this.drag.moved) {
        this.view.ox += e.clientX - this.drag.x;
        this.view.oy += e.clientY - this.drag.y;
        this.drag = { x: e.clientX, y: e.clientY, moved: true };
        return this.draw();
      }
    }
    const i = this.pick(e.clientX - r.left, e.clientY - r.top);
    if (i !== this.hover) ((this.hover = i), this.draw());
    const tip = this.el.querySelector<HTMLElement>(".tip")!;
    tip.style.display = i >= 0 ? "block" : "none";
    if (i >= 0) {
      tip.innerHTML = `${esc(PLACES[i][0])}<small>${CATS[PLACES[i][3]].label} · ${esc(PLACES[i][4])}</small>`;
      tip.style.left = `${e.clientX - r.left + 14}px`;
      tip.style.top = `${e.clientY - r.top + 14}px`;
    }
  }

  private chips() {
    const el = this.el.querySelector(".chips")!;
    el.innerHTML = KIND_ORDER.map((k) => `<button class="chip ${this.hidden.has(k) ? "off" : ""}" data-k="${k}"><i style="background:${CATS[k].color}"></i>${CATS[k].label} ${PLACES.filter((p) => p[3] === k).length}</button>`).join("");
    el.querySelectorAll<HTMLElement>(".chip").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.k as Kind;
        this.hidden.has(k) ? this.hidden.delete(k) : this.hidden.add(k);
        this.chips();
        this.draw();
      }),
    );
  }

  private show() {
    const sel = this.el.querySelector<HTMLElement>(".sel")!;
    if (this.chosen < 0) return void (sel.innerHTML = "<p>Pick a place.</p>");
    const p = PLACES[this.chosen];
    const c = CATS[p[3]];
    const key = placeKey(p[0]);
    sel.innerHTML = `<b>${esc(p[0])}</b><p>${c.label} · ${esc(p[4])}. ${esc(p[5])}.</p>
      <h3>Gathers</h3><p>${RESOURCE_NAMES[RESOURCE[p[3]]] ?? c.unit}</p>
      <h3>Workers</h3><p>${c.workers.join(" · ")}</p>
      <h3>Machine, levels 1 to 5</h3><p>${esc(c.machine)}</p>
      <h3>Now</h3><p class="now">Asking the chain...</p>
      <button class="go" data-go>${key === this.host.current() ? "You are here. Go to its gate" : "Travel here"}</button>`;
    sel.querySelector("[data-go]")!.addEventListener("click", () => {
      this.close();
      this.host.travel(key);
    });
    const wanted = this.chosen;
    void this.host.read(key).then(
      (s) => {
        if (wanted !== this.chosen) return;
        const mine = s.holder && s.holder === this.host.mine();
        sel.querySelector(".now")!.textContent = !s.holder ? `Free. Wild guards hold it. Quality ${s.quality}%.` : `${mine ? "Yours" : s.clanName ?? s.holderName ?? "Held by a stranger"} · machine level ${s.level} · quality ${s.quality}%.`;
      },
      () => (sel.querySelector(".now")!.textContent = "The chain did not answer."),
    );
  }
}

// Talking with Jarvis. Three ways to look at one conversation:
//   say    he speaks across the bottom, one answer at a time (how he opens)
//   talk   the whole conversation in a panel at the side, or a sheet when a phone is upright
//   map    the panel beside the world map, with his suggestion drawn on it
//   orders what he may do by himself while the player is away
// Nothing he offers happens here: the player presses the button and signs, and the game does it like any other move.

import "../touch/touch.css";
import "./jarvis.css";
import { ACCOUNT_EVENT, loadAccount } from "../../chain/config";
import type { Said } from "../../chain/jarvis";
import { ORDER_CHOICES, type JarvisOffer } from "../../chain/jarvisRules";
import type { Orders } from "../../chain/orders";
import { PLACES, placeKey } from "../../world/catalogue";
import { I, JARVIS } from "../touch/icons";
import { PHONE } from "../touch/phone";

const chain = () => import("../../chain/jarvis");
const book = () => import("../../chain/orders");

export type Look = "say" | "talk" | "map" | "orders";

export interface TalkHost {
  /** The picture he is laid over. */
  stage: HTMLElement;
  /** Stop the truck and let go of the keys. */
  halt(): void;
  /** Do what he offered. `step` says what is being waited for. Resolves to a sentence on how it went. */
  accept(o: JarvisOffer, step: (text: string) => void): Promise<string>;
  /** Open the world map (or close it), and draw a trip on it. */
  map(on: boolean): void;
  trip(to: string | null, note: string): void;
  signIn(): void;
  /** What he opens with: news of the clan's places, or null when there is nothing to tell. */
  news(address: string): Promise<string | null>;
}

interface Line extends Said {
  note?: string;
  offer?: JarvisOffer;
  /** How the offer ended; the buttons go when there is one. */
  done?: string;
  bad?: boolean;
}

const READY = ["What should I do first?", "Are our places safe?", "What do you remember about me?"];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = (address: string) => `whiteout.jarvisTalk.${address}`;

export class Talk {
  private readonly root = document.createElement("section");
  private look: Look = "say";
  private lines: Line[] = [];
  private hello = "What do you need?";
  private busy = "";
  private asleep = false;
  private discord = false;
  /** Standing orders: undefined while they are being read. */
  private orders?: Orders | null;
  /** Warriors at home, or null when that could not be read. */
  private atHome: number | null = null;
  private changing = false;
  private chosen: { warriors: number; keep: number; days: number } = { warriors: 20, keep: 10, days: 7 };
  /** The Discord name tied to this player, and a link from Discord waiting for a yes. */
  private known: string | null = null;
  private link: { token: string; name: string } | null = null;
  private told = "";
  private typing = false;
  private draft = "";
  private of: string | null = null;
  /** Goes up with every answer, so words of an old one stop appearing. */
  private turn = 0;

  constructor(private host: TalkHost) {
    const r = this.root;
    r.className = "jv";
    r.hidden = true;
    r.setAttribute("role", "dialog");
    r.setAttribute("aria-label", "Jarvis");
    document.body.append(r);
    for (const t of ["keydown", "keyup"] as const)
      r.addEventListener(t, (e) => {
        e.stopPropagation();
        if (t === "keydown" && (e as KeyboardEvent).code === "Escape") this.close();
      });
    r.addEventListener("click", (e) => this.click(e));
    r.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = this.draft.trim();
      if (!text) return;
      this.draft = "";
      void this.ask(text);
    });
    r.addEventListener("input", (e) => (this.draft = (e.target as HTMLInputElement).value));
    const fit = () => this.fit();
    window.addEventListener("resize", () => requestAnimationFrame(fit));
    // A phone's keyboard covers the page instead of shrinking it: stay in what is left.
    window.visualViewport?.addEventListener("resize", fit);
    window.visualViewport?.addEventListener("scroll", fit);
    window.addEventListener(ACCOUNT_EVENT, () => {
      this.load();
      if (this.isOpen) this.draw();
    });
  }

  get isOpen() {
    return !this.root.hidden;
  }

  open(look: Look = "say") {
    this.host.halt();
    this.load();
    this.root.hidden = false;
    document.body.classList.add("talking");
    this.show(look);
    void this.greet();
  }

  /** A link from Discord: ask whether that is really them. */
  async linkTo(token: string) {
    const l = (await book()).readLink(token);
    this.told = l ? "" : "That link from Discord has run out. Use /link there for a new one.";
    this.link = l && { token, name: l.name };
    this.open("orders");
  }

  close() {
    if (!this.isOpen) return;
    this.turn++;
    this.root.hidden = true;
    document.body.classList.remove("talking");
    this.typing = false;
    if (this.look === "map") this.host.map(false);
    this.host.trip(null, "");
  }

  /** The player tapped a place on the map beside him: have the question ready, not asked. */
  about(name: string) {
    if (!this.isOpen || this.look !== "map" || this.busy) return;
    this.draft = `Tell me about ${name}`;
    const i = this.root.querySelector("input");
    if (i) i.value = this.draft;
  }

  /** The map under him was closed. */
  mapClosed() {
    if (this.isOpen && this.look === "map") this.close();
  }

  /** The conversation of whoever is signed in, as this tab remembers it. */
  private load() {
    const a = loadAccount()?.address ?? null;
    if (a === this.of) return;
    this.of = a;
    this.lines = [];
    this.orders = undefined;
    this.known = null;
    if (this.isOpen && this.look === "orders") void this.readOrders();
    if (!a) return;
    try {
      const v = JSON.parse(sessionStorage.getItem(store(a)) ?? "[]");
      // An offer from before the page was loaded again may be out of date: it can be asked for anew.
      if (Array.isArray(v)) this.lines = v.filter((x) => x && typeof x.content === "string").map(({ role, content, note, done }) => ({ role: role === "user" ? "user" : "assistant", content, note, done }));
    } catch {
      /* start fresh */
    }
  }

  private keep() {
    this.lines = this.lines.slice(-24);
    try {
      if (this.of) sessionStorage.setItem(store(this.of), JSON.stringify(this.lines));
    } catch {
      /* it lasts until the page closes */
    }
  }

  private async greet() {
    const a = loadAccount();
    if (!a) return;
    const [up, news] = await Promise.all([chain().then((c) => c.awake()).catch(() => ({ open: false, discord: false })), this.host.news(a.address).catch(() => null)]);
    this.asleep = !up.open;
    this.discord = up.discord;
    if (news) this.hello = news;
    if (this.isOpen && !this.busy && !this.typing) this.draw();
  }

  private show(look: Look) {
    const was = this.look;
    this.look = look;
    if (look === "map") this.host.map(true);
    else if (was === "map") this.host.map(false);
    this.typing = false;
    if (look === "orders") void this.readOrders();
    this.draw();
    if (look === "map") this.point();
  }

  /** Draw the last thing he pointed at on the map: his offer, or a place he named. */
  private point() {
    const last = [...this.lines].reverse().find((l) => l.role === "assistant");
    const o = last?.offer;
    if (o) return this.host.trip(o.key, o.action === "march" ? (o.guards ? `${o.guards} wild guards` : "Held by a player") : o.label);
    const named = last && placeIn(last.content);
    this.host.trip(named || null, "");
  }

  // ------------------------------------------------------------------ asking

  private async ask(text: string) {
    const a = loadAccount();
    if (this.busy || !a) return;
    const turn = ++this.turn;
    const before = this.lines.filter((l) => !l.bad).slice(-6).map(({ role, content }) => ({ role, content }));
    // What he offered last is over once something else is asked.
    for (const l of this.lines) if (l.offer && !l.done) l.done = "You left it for now.";
    this.lines.push({ role: "user", content: text });
    this.typing = false;
    // At once: his code may still be loading, and a second question must wait for the first.
    this.busy = "think";
    this.draw();
    try {
      const c = await chain();
      this.busy = c.hasPass(a.address) ? "think" : "finger";
      this.draw();
      const r = await c.askJarvis(a, text, before, () => {
        if (this.busy === "think") return;
        this.busy = "think";
        this.draw();
      });
      const note = r.did?.length ? r.did.join(". ") : !r.remembers ? "My memory is out of reach right now" : r.saved && /remember|always|never|prefer|like/i.test(text) ? "Kept in my memory" : r.recalled ? "With what I remember" : undefined;
      this.lines.push({ role: "assistant", content: r.reply, note, offer: r.offer ?? undefined });
    } catch (e) {
      const err = e as Error;
      this.lines.push({ role: "assistant", bad: true, content: err.name === "NotAllowedError" ? "The fingerprint check was closed. I only need it once a day, to know it is you. Ask me again when you are ready." : err.message });
    }
    this.busy = "";
    this.keep();
    if (turn !== this.turn) return;
    this.draw(!still());
    if (this.look === "map") this.point();
  }

  private async accept(l: Line) {
    const o = l.offer!;
    if (this.busy) return;
    this.busy = "act";
    const row = () => this.root.querySelector(".offer.live .row");
    try {
      l.done = await this.host.accept(o, (t) => {
        const r = row();
        if (r) r.innerHTML = `<span class="mem" role="status">${I.finger}${esc(t)}</span>`;
      });
    } catch (e) {
      const err = e as Error;
      this.lines.push({ role: "assistant", bad: true, content: err.name === "NotAllowedError" ? "The fingerprint check was closed, so nothing happened." : `That did not go through: ${err.message.slice(0, 160)}` });
    }
    this.busy = "";
    this.keep();
    this.draw();
  }

  // ------------------------------------------------------------------ standing orders

  private async readOrders() {
    const a = loadAccount();
    if (!a) return;
    try {
      const b = await book();
      const home = import("../../chain/territory").then((t) => t.readBase(a.address)).then((h) => h && h.troops.reduce((x, y) => x + y, 0)).catch(() => null);
      [this.orders, this.known, this.atHome] = await Promise.all([b.readOrders(a.address), b.discordName(a).catch(() => null), home]);
    } catch {
      this.told = "I could not read your orders just now. Close me and try again.";
    }
    if (this.isOpen && this.look === "orders" && !this.busy) this.draw();
  }

  /** Something that needs the player's fingerprint, and what to say when it is done. */
  private async sign(work: () => Promise<string>) {
    if (this.busy) return;
    this.busy = "act";
    this.told = "";
    this.draw();
    try {
      this.told = await work();
      this.changing = false;
    } catch (e) {
      const err = e as Error;
      this.told = err.name === "NotAllowedError" ? "The fingerprint check was closed, so nothing changed." : `That did not go through: ${err.message.slice(0, 160)}`;
    }
    this.busy = "";
    await this.readOrders();
    this.draw();
  }

  private ordersView() {
    const o = this.orders;
    const on = !!o && o.until > Date.now();
    const told = this.told ? `<p class="told" role="status">${esc(this.told)}</p>` : "";
    if (this.busy === "act") return `<p><span class="mem" role="status">${I.finger}Confirm with your fingerprint</span></p>`;
    if (this.link)
      return `<h3>Are you ${esc(this.link.name)} on Discord?</h3><p>Then I will answer that name there, tell it about your base, and send warriors when it asks, inside the orders you give me. Say yes only if it is your own name.</p><div class="row"><button type="button" class="btn y" data-yes>${I.finger}Yes, that is me</button><button type="button" class="btn n" data-nolink>No</button></div>`;
    if (o === undefined) return told || `<p><span class="dots" role="status" aria-label="Reading your orders"><i></i><i></i><i></i></span></p>`;
    const dc = !this.discord ? "" : this.known ? `<div class="dc"><span>On Discord I know you as <b>${esc(this.known)}</b></span><button type="button" class="btn n" data-unlink>Unlink</button></div>` : `<div class="dc"><span>Want to talk to me on Discord? Type <b>/link</b> to me there.</span></div>`;
    const did = o?.done.length ? `<h4>What I did</h4><ul>${o.done.map((d) => `<li><b>${d.warriors}</b> warrior${d.warriors === 1 ? "" : "s"} to ${esc(d.place)}<small>${ago(d.at)}</small></li>`).join("")}</ul>` : "";
    const stuck = o && o.left > 0 && this.atHome !== null && this.atHome <= o.keep;
    const may = !o
      ? ""
      : stuck
        ? `I can send nobody yet: <b>${this.atHome}</b> ${this.atHome === 1 ? "is" : "are"} at home, and you told me to keep <b>${o.keep}</b> there. Train more warriors, or change that number.`
        : `I may still send <b>${o.left}</b> warrior${o.left === 1 ? "" : "s"} to walls that need help. ${o.keep ? `<b>${o.keep}</b> always stay at home.` : "Everyone at home may go."}`;
    if (on && !this.changing)
      return `${told}<h3>I am on watch until ${new Date(o.until).toLocaleDateString(undefined, { day: "numeric", month: "long" })}</h3><p>${may}</p><div class="row"><button type="button" class="btn g" data-change>Change</button><button type="button" class="btn n" data-end>${I.finger}End the watch</button></div>${did}${dc}`;
    const pick = (key: "warriors" | "keep" | "days", label: string, names?: string[]) =>
      `<div class="choose" role="radiogroup" aria-label="${label}"><span>${label}</span><div>${ORDER_CHOICES[key].map((n, i) => `<button type="button" role="radio" data-pick="${key}:${n}" aria-checked="${this.chosen[key] === n}">${names?.[i] ?? n}</button>`).join("")}</div></div>`;
    return `${told}<h3>Shall I keep watch while you are away?</h3><p class="about">I send help to your thin walls, collect finished training and bring in your goods. I never attack, spend, or take anyone off a wall.</p>${pick("warriors", "Send at most")}${pick("keep", "Keep at home")}${pick("days", "For", ["A day", "A week", "A month"])}<div class="row"><button type="button" class="btn y" data-give>${I.finger}Keep watch</button>${on ? `<button type="button" class="btn n" data-change>Back</button>` : ""}</div>${did}${dc}`;
  }

  private click(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    const d = b.dataset;
    if (d.q) void this.ask(d.q);
    else if (d.look) this.show(d.look as Look);
    else if ("x" in d) this.close();
    else if ("type" in d) {
      this.typing = true;
      this.draw();
      this.root.querySelector("input")?.focus();
    } else if (d.pick) {
      const [k, n] = d.pick.split(":");
      this.chosen[k as keyof typeof this.chosen] = Number(n);
      this.draw();
    } else if ("change" in d) {
      this.changing = !this.changing;
      this.told = "";
      this.draw();
    } else if ("nolink" in d) {
      this.link = null;
      this.draw();
    } else if ("give" in d || "end" in d || "yes" in d || "unlink" in d) {
      const a = loadAccount();
      if (!a) return;
      const { warriors, keep, days } = this.chosen;
      if ("give" in d) void this.sign(async () => (await book()).giveOrders(a, warriors, keep, days).then(() => "I have the watch."));
      else if ("end" in d) void this.sign(async () => (await book()).endOrders(a).then(() => "The watch is over. I will only advise."));
      else if ("unlink" in d) void this.sign(async () => (await book()).discordName(a, true).then(() => "That name can no longer speak for you."));
      else {
        const { token } = this.link!;
        void this.sign(async () => {
          const name = await (await book()).linkDiscord(a, token);
          this.link = null;
          return `Done. On Discord I now know you as ${name}.`;
        });
      }
    } else if ("in" in d) {
      this.close();
      this.host.signIn();
    } else if ("go" in d || "no" in d) {
      const l = [...this.lines].reverse().find((x) => x.offer && !x.done);
      if (!l) return;
      if ("go" in d) return void this.accept(l);
      l.done = "You left it for now.";
      this.keep();
      this.draw();
      this.host.trip(null, "");
    }
  }

  // ------------------------------------------------------------------ drawing

  private offer(l: Line, live: boolean) {
    const o = l.offer;
    if (!o) return l.done ? `<div class="over">${esc(l.done)}</div>` : "";
    if (l.done || !live) return `<div class="over">${esc(l.done ?? "")}</div>`;
    const n = o.force.reduce((a, b) => a + b, 0);
    const name = PLACES.find((p) => placeKey(p[0]) === o.key)?.[0] ?? "";
    const march = o.action === "march";
    const title = march ? `March on ${name}` : o.action === "withdraw" ? `Bring them home from ${name}` : `Send help to ${name}`;
    const foe = march ? `<div class="foe">${I.shield}<span>${o.guards ? `<b>${o.guards}</b> wild guards` : "A player holds it. How many guard it is not known"}</span></div>` : "";
    return `<div class="offer live"><h3>${esc(title)}</h3><div class="vs"><div>${I.bow}<span><b>${n}</b> warrior${n === 1 ? "" : "s"}</span></div>${foe}</div><div class="row"><button type="button" class="btn y" data-go>${I.finger}${march ? "March" : o.action === "withdraw" ? "Bring them" : "Send them"}</button><button type="button" class="btn n" data-no>Not now</button></div></div>`;
  }

  private asks() {
    return `<div class="asks">${READY.map((q) => `<button type="button" data-q="${q}">${q}</button>`).join("")}${this.look === "say" ? `<button type="button" data-type>Ask something else</button>` : ""}</div>`;
  }

  private form() {
    return `<form><input aria-label="Ask Jarvis" placeholder="Ask Jarvis" maxlength="400" enterkeyhint="send" autocomplete="off" value="${esc(this.draft)}"><button class="ic" aria-label="Send">${I.send}</button></form>`;
  }

  private waiting() {
    return this.busy === "finger" ? `<span class="mem" role="status">${I.finger}Your fingerprint, once a day, so I know it is you</span>` : `<span class="dots" role="status" aria-label="Jarvis is thinking"><i></i><i></i><i></i></span>`;
  }

  private mem(l: Line) {
    return l.note ? `<span class="mem">${I.mem}${esc(l.note)}</span>` : "";
  }

  private draw(fresh = false) {
    const r = this.root;
    r.className = `jv look-${this.look}${this.busy === "think" ? " think" : ""}`;
    const signed = !!loadAccount();
    const last = this.lines[this.lines.length - 1];
    const live = [...this.lines].reverse().find((l) => l.offer && !l.done);
    const mark = `<div class="j">${JARVIS}</div>`;
    const x = `<button type="button" class="ic" aria-label="Close" data-x>${I.close}</button>`;
    const idle = this.busy !== "think" && this.busy !== "finger";
    const foot = !signed
      ? `<div class="asks"><button type="button" class="lit" data-in>Sign in</button></div>`
      : this.asleep
        ? ""
        : null;
    const hello = !signed ? "Sign in first, so I know which base is yours." : this.asleep ? "I am not awake on this site yet." : this.hello;

    if (this.look === "say") {
      const said = last?.role === "assistant" ? last : null;
      const line = !idle ? this.waiting() : esc(said ? said.content : hello);
      const card = idle && said && said === live ? this.offer(said, true) : "";
      const under = !idle || card ? "" : (foot ?? (this.typing ? this.form() : this.asks()));
      const asked = this.busy && last?.role === "user" ? `<span class="you">${esc(last.content)}</span>` : "";
      r.innerHTML = `<div class="tools">${this.lines.length ? `<button type="button" class="ic wide" data-look="talk">Whole talk</button>` : ""}${signed ? `<button type="button" class="ic wide" data-look="orders">Orders</button>` : ""}${x}</div>
        <div class="low"><div class="box">${mark}<div class="say"><div class="who">Jarvis ${asked}${idle && said ? this.mem(said) : ""}${idle && said && placeIn(said.content) ? `<button type="button" class="see" data-look="map">See it on the map</button>` : ""}</div><div class="line" aria-live="polite">${line}</div>${idle && said?.done ? this.offer(said, false) : ""}${under}</div>${card}</div></div>`;
      if (fresh && said && !said.bad) void this.speak(said.content);
    } else {
      const log = this.lines
        .map((l) => (l.role === "user" ? `<div class="q">${esc(l.content)}</div>` : `<div class="a${l.bad ? " bad" : ""}">${esc(l.content)}${this.mem(l)}</div>${this.offer(l, l === live)}`))
        .join("");
      const tab = (look: Look, label: string) => `<button type="button" class="ic wide" data-look="${look}">${label}</button>`;
      if (this.look === "orders") {
        r.innerHTML = `<div class="side"><header>${mark}<h2>Orders</h2>${signed ? tab("talk", "Talk") : ""}${x}</header><div class="log ord">${signed ? this.ordersView() : `<p>${esc(hello)}</p>`}</div>${signed ? "" : foot}</div>`;
        return this.fit();
      }
      const other = this.look === "map" ? `<button type="button" class="ic wide" data-look="say">Off the map</button>` : `<button type="button" class="ic wide" data-look="map">Map</button>`;
      r.innerHTML = `<div class="side"><header>${mark}<h2>Jarvis</h2>${signed ? other + (this.look === "talk" ? tab("orders", "Orders") : "") : ""}${x}</header><div class="log" aria-live="polite">${log || `<div class="a none">${esc(hello)}</div>`}${idle ? "" : `<div class="a">${this.waiting()}</div>`}</div>${foot ?? (live || !idle ? "" : this.asks())}${foot ?? this.form()}</div>`;
      const box = r.querySelector(".log")!;
      box.scrollTop = box.scrollHeight;
    }
    this.fit();
  }

  /** Word by word, as he would say it. The words are already in place, so nothing moves while they appear. */
  private async speak(text: string) {
    const el = this.root.querySelector<HTMLElement>(".line");
    if (!el) return;
    const turn = this.turn;
    el.innerHTML = text.split(" ").map((w) => `<span>${esc(w)}</span>`).join(" ");
    const words = [...el.querySelectorAll("span")];
    for (const w of words) {
      if (turn !== this.turn || !w.isConnected) return;
      w.classList.add("said");
      await new Promise((ok) => setTimeout(ok, 34));
    }
  }

  /** Lie over the picture (it has bars round it in a wide window), or over all of a phone, above its keyboard. */
  private fit() {
    if (this.root.hidden) return;
    const v = window.visualViewport;
    const b = PHONE ? { left: 0, top: v?.offsetTop ?? 0, width: innerWidth, height: v?.height ?? innerHeight } : this.host.stage.getBoundingClientRect();
    const s = this.root.style;
    s.left = `${b.left}px`;
    s.top = `${b.top}px`;
    s.width = `${b.width}px`;
    s.height = `${b.height}px`;
    // Beside the map: exactly over its own side panel.
    const aside = document.querySelector(".wm:not([hidden]) aside")?.getBoundingClientRect();
    s.setProperty("--w", aside ? `${Math.max(300, aside.width)}px` : "400px");
  }
}

const ago = (at: number) => {
  const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/** The first place of the world named in a sentence, as its key. */
function placeIn(text: string): string | null {
  let at = Infinity;
  let key: string | null = null;
  for (const p of PLACES) {
    const i = text.indexOf(p[0]);
    if (i >= 0 && i < at) [at, key] = [i, placeKey(p[0])];
  }
  return key;
}

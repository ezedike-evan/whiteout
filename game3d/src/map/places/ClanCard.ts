// The clan card: found a clan or join one with its code, invite players by name, send troops to a clanmate, leave.

import { WARRIORS } from "../../sim/Siege";
import { loadAccount } from "../../chain/config";
import type { ClanRoom } from "../../chain/orders";
import type { BaseState, ClanState } from "../../chain/territory";
import { PHONE } from "../../ui/touch/phone";
import { Room } from "../Room";
import type { Warning } from "../../sim/Intel";

const chain = () => import("../../chain/territory");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** What a clanmate can be sent: every warrior kind (workers go to work, not to a friend). */
const KINDS = WARRIORS.map((w) => w.name.toLowerCase());

class Card extends Room {
  step(waiting: string, fn: () => Promise<void>) {
    return this.run(waiting, fn);
  }
  say(text: string) {
    this.msg = text;
  }
  get waiting() {
    return !!this.busy;
  }
  foot() {
    return this.status();
  }
  get disabled() {
    return this.off;
  }
}

export class ClanCard {
  private readonly el = document.createElement("div");
  private readonly card = new Card(() => this.draw());
  private base: BaseState | null = null;
  private clan: ClanState | null = null;
  private loaded = false;
  /** Jarvis's report on the places the clan holds, or null while he is still looking. */
  private report: Warning[] | null = null;
  private looked = 0;
  /** The clan's channel on Discord, once it is known. */
  private room: ClanRoom | null = null;

  constructor(ui: HTMLElement) {
    this.el.className = "pl-card";
    this.el.hidden = true;
    ui.append(this.el);
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open() {
    this.el.hidden = false;
    this.loaded = false;
    this.draw();
    void this.read();
  }

  close() {
    this.el.hidden = true;
  }

  private async read() {
    const a = loadAccount();
    const c = await chain();
    try {
      this.base = a ? await c.readBase(a.address) : null;
      this.clan = this.base?.clan ? await c.readClan(this.base.clan) : null;
    } catch (e) {
      this.card.say(`Could not read the chain: ${(e as Error).message.slice(0, 120)}`);
    }
    this.loaded = true;
    this.draw();
    void this.jarvis();
    void this.discord();
  }

  /** Asking also makes the channel, so a clan has one from the moment it is founded. */
  private async discord() {
    const [a, clan] = [loadAccount(), this.clan?.id];
    this.room = null;
    if (!a || !clan) return;
    const room = await import("../../chain/orders").then((o) => o.clanRoom(a.address)).catch(() => null);
    if (this.clan?.id !== clan) return;
    this.room = room;
    this.draw();
  }

  /** Jarvis reads the places the clan holds, compares them with what he saw last time, and remembers what he saw now. */
  private async jarvis() {
    const a = loadAccount();
    if (!a || !this.clan || !this.base) return void ((this.report = null), this.draw());
    this.report = null;
    try {
      const { clanNews } = await import("../../chain/clanNews");
      const { report, places } = await clanNews(a.address, this.base, this.clan);
      this.report = report;
      this.looked = places;
    } catch (e) {
      this.report = [];
      console.warn("jarvis:", (e as Error).message);
    }
    this.draw();
  }

  private doing(waiting: string, fn: (c: Awaited<ReturnType<typeof chain>>) => Promise<void>) {
    void this.card.step(waiting, async () => {
      await fn(await chain());
      await this.read();
    });
  }

  private field(id: string) {
    return (this.el.querySelector(`#${id}`) as HTMLInputElement | null)?.value.trim() ?? "";
  }

  private draw() {
    if (this.el.hidden) return;
    const a = loadAccount();
    const off = this.card.disabled;
    const btn = (cmd: string, label: string, main = false) => `<button data-cmd="${cmd}" class="${main ? "main" : ""}" ${off}>${label}</button>`;
    const input = (id: string, hint: string, type = "text") => `<input id="${id}" type="${type}" placeholder="${hint}" style="flex:1;min-width:${type === "number" ? 104 : 0}px;padding:7px 10px;border-radius:12px;border:2px solid #bfd3f3;background:#0d1124;color:#f4f8ff;font:600 15px system-ui" />`;
    const actions: Record<string, () => void> = { close: () => this.close() };
    let html = `<h2>Clan</h2>`;
    if (!a) html += `<p>${PHONE ? "Close this and tap Sign in, at the top right, first." : "Sign in with the panel at the top right first."}</p>`;
    else if (!this.loaded) html += `<p>Asking the chain...</p>`;
    else if (!this.base) html += `<p>Set up your base first: drive to any named place and open it.</p>`;
    else if (!this.clan) {
      html += `<p>Clans hold places together and send each other troops.</p>
        <div class="row">${input("cname", "Name your clan")}${btn("create", "Found it", true)}</div>
        <p>Or join one you were invited to: ask its leader for the clan code, and to invite you by name.</p>
        <div class="row">${input("ccode", "Clan code (0x...)")}${btn("join", "Join")}</div>`;
      actions.create = () => this.doing("Founding your clan. Check your device...", (c) => c.act(a, "clan-create", { name: this.field("cname") }));
      actions.join = () => this.doing("Joining. Check your device...", (c) => c.act(a, "clan-join", { clan: this.field("ccode") }));
    } else {
      const clan = this.clan;
      const leader = clan.leader === a.address;
      const mates = clan.members.filter((m) => m.address !== a.address);
      html += `<p><b style="color:#ffd166">${esc(clan.name)}</b> · ${clan.members.length} member${clan.members.length === 1 ? "" : "s"}${leader ? " · you lead it" : ""}</p>
        <p>${clan.members.map((m) => esc(m.name ?? `${m.address.slice(0, 8)}...`)).join(", ")}</p>
        <p>Clan code, to share with people you invite: <code style="word-break:break-all;user-select:all">${clan.id}</code></p>`;
      if (this.room) {
        const { name, url, inside } = this.room;
        html += `<p data-room>Your clan has its own Discord channel, <b style="color:#f4f8ff">#${esc(name)}</b>. ${inside ? "Jarvis is there too: write @Jarvis to ask him something." : "Only members see it. Join, send Jarvis <b>/link</b> there once, and it opens for you."}</p><div class="row">${btn("discord", inside ? "Open Discord" : "Join on Discord")}</div>`;
        actions.discord = () => void window.open(url, "_blank", "noopener");
      }
      if (leader) {
        html += `<div class="row">${input("cwho", "Invite: player name")}${btn("invite", "Invite")}</div>`;
        actions.invite = () =>
          this.doing("Inviting. Check your device...", async (c) => {
            const to = await c.resolve(this.field("cwho"));
            if (!to) throw new Error("no player has that name.");
            await c.act(a, "clan-invite", { clan: clan.id, to });
            this.card.say("Invited. Give them the clan code.");
          });
      }
      if (mates.length && this.base) {
        const have = this.base.troops;
        html += `<div class="row"><select id="cto" style="padding:7px;border-radius:12px;background:#0d1124;color:#f4f8ff;border:2px solid #bfd3f3;font:600 15px system-ui">${mates.map((m) => `<option value="${m.address}">${esc(m.name ?? m.address.slice(0, 10))}</option>`).join("")}</select>
          <select id="ckind" style="padding:7px;border-radius:12px;background:#0d1124;color:#f4f8ff;border:2px solid #bfd3f3;font:600 15px system-ui">${KINDS.map((k, i) => `<option value="${i}">${k} (${have[i] ?? 0})</option>`).join("")}</select>
          ${input("ccount", "How many", "number")}${btn("send", "Send troops")}</div>`;
        actions.send = () =>
          this.doing("Sending. Check your device...", async (c) => {
            const count = Number(this.field("ccount"));
            if (!Number.isInteger(count) || count < 1) throw new Error("say how many to send.");
            await c.act(a, "clan-send", { clan: clan.id, to: this.field("cto"), kind: Number(this.field("ckind")), count });
            this.card.say(`Sent ${count}.`);
          });
      }
      html += `<h3 style="margin:14px 0 4px;font:inherit;font-size:19px;color:#ffd166">Jarvis reports</h3>`;
      if (!this.report) html += `<p>Jarvis is looking at your clan's places...</p>`;
      else if (!this.report.length) html += `<p>${this.looked ? "All quiet. Nothing has marched on your clan's places since you last looked." : "Your clan holds no places yet. Take one, and Jarvis will watch it for you."}</p>`;
      else html += this.report.map((w) => `<p data-warn="${w.level}" style="border-left:4px solid ${["", "#bfd3f3", "#ffd166", "#ff6b6b"][w.level]};padding-left:9px"><b style="color:#f4f8ff">${esc(w.text)}</b>${w.advice ? `<br>${esc(w.advice)}` : ""}</p>`).join("");
      html += `<div class="row">${btn("leave", "Leave the clan")}</div>`;
      actions.leave = () => this.doing("Leaving. Check your device...", async (c) => {
        await c.act(a, "clan-leave", { clan: clan.id });
        void import("../../chain/orders").then((o) => o.clanRoom(a.address, clan.id)).catch(() => null); // its channel closes for them
      });
    }
    html += `${this.card.foot()}<div class="row">${btn("close", PHONE ? "Close" : "Close (Esc)")}</div>`;
    // Keep what was typed while the card redraws.
    const typed = ["cname", "ccode", "cwho", "ccount"].map((id) => [id, this.field(id)] as const);
    this.el.innerHTML = html;
    for (const [id, v] of typed) {
      const i = this.el.querySelector(`#${id}`) as HTMLInputElement | null;
      if (i && v) i.value = v;
    }
    for (const [cmd, fn] of Object.entries(actions)) this.el.querySelector(`[data-cmd="${cmd}"]`)?.addEventListener("click", fn);
    // Typing must not drive the truck.
    this.el.onkeydown = (e) => {
      if (e.code === "Escape") this.close();
      e.stopPropagation();
    };
  }
}

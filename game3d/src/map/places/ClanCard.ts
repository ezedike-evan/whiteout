// The clan card: found a clan or join one with its code, invite players by name, send troops to a clanmate, leave.

import { WARRIORS } from "../../sim/Siege";
import { loadAccount } from "../../chain/config";
import type { BaseState, ClanState } from "../../chain/territory";
import { Room } from "../Room";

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
    const input = (id: string, hint: string, type = "text") => `<input id="${id}" type="${type}" placeholder="${hint}" style="flex:1;min-width:0;padding:7px 10px;border-radius:12px;border:2px solid #bfd3f3;background:#0d1124;color:#f4f8ff;font:600 15px system-ui" />`;
    const actions: Record<string, () => void> = { close: () => this.close() };
    let html = `<h2>Clan</h2>`;
    if (!a) html += `<p>Sign in with the panel at the top right first.</p>`;
    else if (!this.loaded) html += `<p>Asking the chain...</p>`;
    else if (!this.base) html += `<p>Set up your base first: drive to any named place and press Enter.</p>`;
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
      html += `<div class="row">${btn("leave", "Leave the clan")}</div>`;
      actions.leave = () => this.doing("Leaving. Check your device...", (c) => c.act(a, "clan-leave", { clan: clan.id }));
    }
    html += `${this.card.foot()}<div class="row">${btn("close", "Close (Esc)")}</div>`;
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

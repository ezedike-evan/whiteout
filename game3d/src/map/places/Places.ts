// The named places on the map: their models and signs, what the chain says about them, and the card at the gate where a
// player sets up a base, trains, marches, and works a place they hold. Chain code is loaded after the map is up.

import * as THREE from "three";
import { loadSiegeRun, clearSiegeRun, saveSiege } from "../../chain/siege";
import type { BaseState, PlaceState } from "../../chain/territory";
import { ACCOUNT_EVENT, loadAccount } from "../../chain/config";
import { GUARDS, siegeSeed } from "../../sim/Siege";
import type { Profile } from "../../sim/Economy";
import { Room } from "../Room";
import { ClanCard } from "./ClanCard";
import { placeModel } from "./PlaceModel";
import { findSites, SITE_KEEP_OUT, type PlaceKey, type Site, type SiteLand } from "./sites";

const chain = () => import("../../chain/territory");
/** How close the lead truck must be to a place to open its card. */
const REACH = 28;
/** A march may be fought for this long; the fight itself needs a little of it. */
const REFRESH_MS = 20_000;
const RESOURCES = ["gold", "cash", "gems", "water", "lumber", "sand"];

const CSS = `
.pl-sign { position:absolute; left:0; top:0; transform:translate(-50%,-100%); padding:8px 16px; border-radius:14px; background:rgba(13,17,36,.86); border:3px solid #ffd166; color:#f4f8ff; text-align:center; white-space:nowrap; pointer-events:none; font:400 18px/1.25 'Lilita One',system-ui; text-shadow:0 2px 0 #14182b; }
.pl-sign b { font-weight:400; color:#ffd166; } .pl-sign small { display:block; font-size:14px; color:#bfd3f3; }
.pl-prompt { position:absolute; left:50%; bottom:92px; transform:translateX(-50%); padding:12px 22px; border-radius:14px; background:rgba(13,17,36,.86); border:3px solid #ffd166; color:#f4f8ff; font:400 20px/1.2 'Lilita One',system-ui; cursor:pointer; pointer-events:auto; }
.pl-card { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(440px,calc(100vw - 32px)); max-height:86vh; overflow:auto; box-sizing:border-box; padding:18px 20px; border-radius:16px; background:rgba(13,17,36,.95); border:3px solid #ffd166; color:#f4f8ff; pointer-events:auto; font:400 19px/1.3 'Lilita One',system-ui; z-index:15; }
.pl-card h2 { margin:0 0 4px; font:inherit; font-size:26px; color:#ffd166; }
.pl-card p { margin:6px 0; font:600 14px/1.45 system-ui,sans-serif; color:#bfd3f3; }
.pl-card .row { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
.pl-card button { padding:8px 14px; border-radius:12px; border:2px solid #ffd166; background:transparent; color:#ffd166; font:inherit; font-size:17px; cursor:pointer; }
.pl-card button.main, .pl-card button:hover:not(:disabled) { background:#ffd166; color:#14182b; }
.pl-card button:disabled { opacity:.45; cursor:default; }
.pl-card .msg { margin-top:8px; font:600 14px/1.4 system-ui,sans-serif; color:#ff9aa4; min-height:1.4em; }
[hidden].pl-card, [hidden].pl-prompt, [hidden].pl-sign { display:none; }
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PlacesHost {
  scene: THREE.Object3D;
  ui: HTMLElement;
  profile(): Profile;
  /** Stop the truck and let go of the keys while the card is open. */
  halt(): void;
  /** Save the map and load the fight page. */
  fight(): void;
}

class Card extends Room {
  step(waiting: string, fn: () => Promise<void>) {
    return this.run(waiting, fn);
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

export class Places {
  readonly sites: Site[];
  private readonly models = new Map<PlaceKey, { group: THREE.Group; held: boolean }>();
  private readonly signs = new Map<PlaceKey, HTMLElement>();
  private readonly prompt = document.createElement("div");
  private readonly el = document.createElement("div");
  private readonly card = new Card(() => this.draw());
  readonly clan: ClanCard;
  private states = new Map<PlaceKey, PlaceState>();
  private base: BaseState | null = null;
  private near: Site | null = null;
  private at: Site | null = null;
  private readAt = 0;
  private reading: Promise<void> | null = null;
  /** Goes up whenever a holder changes, so the minimap redraws. */
  version = 0;

  constructor(
    private host: PlacesHost,
    private land: SiteLand,
    sites = findSites(land),
  ) {
    this.sites = sites;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    for (const s of this.sites) {
      this.build(s, false);
      const sign = document.createElement("div");
      sign.className = "pl-sign";
      sign.hidden = true;
      this.signs.set(s.key, sign);
      host.ui.append(sign);
      this.label(s);
    }
    this.prompt.className = "pl-prompt";
    this.prompt.hidden = true;
    this.prompt.addEventListener("click", () => this.open());
    this.el.className = "pl-card";
    this.el.hidden = true;
    host.ui.append(this.prompt, this.el);
    this.clan = new ClanCard(host.ui);
    window.addEventListener(ACCOUNT_EVENT, () => void this.refresh());
  }

  private build(s: Site, held: boolean) {
    const old = this.models.get(s.key);
    if (old?.held === held) return;
    old?.group.removeFromParent();
    const group = placeModel(s.key, held);
    // Stand on the lowest ground around, so no side hangs in the air.
    let low = this.land.heightAt(s.x, s.z);
    for (let k = 0; k < 8; k++) low = Math.min(low, this.land.heightAt(s.x + Math.cos((k / 8) * Math.PI * 2) * 8, s.z + Math.sin((k / 8) * Math.PI * 2) * 8));
    group.position.set(s.x, low - 0.1, s.z);
    group.rotation.y = s.yaw;
    this.host.scene.add(group);
    this.models.set(s.key, { group, held });
  }

  /** Is this spot on or right beside a place? Keeps caves away. */
  covers(x: number, z: number) {
    return this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < SITE_KEEP_OUT);
  }

  /** The rock and works at the back of each place stop a truck. */
  obstacles(x: number, z: number, r: number, out: number[]) {
    for (const s of this.sites) {
      const cx = s.x - Math.sin(s.yaw) * 3;
      const cz = s.z - Math.cos(s.yaw) * 3;
      if (Math.hypot(cx - x, cz - z) < r + 9) out.push(cx, cz, 9);
    }
  }

  /** Who holds it, for the minimap: "mine", "held" or "free". */
  standing(key: PlaceKey): "mine" | "held" | "free" {
    const holder = this.states.get(key)?.holder;
    return !holder ? "free" : holder === loadAccount()?.address ? "mine" : "held";
  }

  get isOpen() {
    return !this.el.hidden || this.clan.isOpen;
  }
  get canOpen() {
    return !!this.near && !this.isOpen;
  }

  async refresh() {
    this.readAt = Date.now();
    this.reading ??= this.read().finally(() => (this.reading = null));
    return this.reading;
  }

  private async read() {
    const c = await chain();
    if (!c.open()) return;
    const a = loadAccount();
    try {
      const [places, base] = await Promise.all([Promise.all(this.sites.map((s) => c.readPlace(s.key))), a ? c.readBase(a.address) : null]);
      this.base = base;
      for (const p of places) {
        const before = this.states.get(p.key);
        if (before?.holder !== p.holder) this.version++;
        this.states.set(p.key, p);
      }
      for (const s of this.sites) {
        this.build(s, !!this.states.get(s.key)?.holder);
        this.label(s);
      }
    } catch (e) {
      console.warn("places:", (e as Error).message);
    }
    if (!this.el.hidden && !this.card.waiting) this.draw();
  }

  /** Troop numbers are for the holder and their clan only. */
  private insider(p: PlaceState) {
    return p.holder === loadAccount()?.address || (!!p.holderClan && p.holderClan === this.base?.clan);
  }

  private who(p: PlaceState) {
    return p.holder === loadAccount()?.address ? "You" : esc(p.clanName ?? p.holderName ?? "A stranger");
  }

  private label(s: Site) {
    const sign = this.signs.get(s.key)!;
    const p = this.states.get(s.key);
    if (!p) sign.innerHTML = `<b>${s.name}</b><small>${s.resource}</small>`;
    else if (!p.holder) sign.innerHTML = `<b>Unclaimed</b><small>${s.name} · ${s.resource}</small>`;
    else sign.innerHTML = `<b>${this.who(p)}</b><small>${s.name} · ${s.resource}</small><small>${this.insider(p) ? `${p.garrison[0] + p.garrison[1] + p.garrison[2]} fighters · ${p.garrison[3]} cleaners` : "troops unknown"}</small>`;
  }

  /** Each frame: signs over the places, and the prompt at a gate. `show` is false under the base and in clean shots. */
  frame(camera: THREE.PerspectiveCamera, truck: { x: number; z: number }, show: boolean) {
    const v = new THREE.Vector3();
    this.near = null;
    for (const s of this.sites) {
      const sign = this.signs.get(s.key)!;
      const model = this.models.get(s.key)!.group;
      const d = Math.hypot(s.x - truck.x, s.z - truck.z);
      model.visible = Math.hypot(s.x - camera.position.x, s.z - camera.position.z) < 520;
      if (d < REACH) this.near = s;
      v.set(s.x, model.position.y + 13, s.z).project(camera);
      const on = show && !this.isOpen && v.z < 1 && Math.abs(v.x) < 1.05 && v.y > -1 && d < 900;
      sign.hidden = !on;
      if (!on) continue;
      const w = sign.parentElement!.clientWidth;
      const h = sign.parentElement!.clientHeight;
      sign.style.left = `${((v.x + 1) / 2) * w}px`;
      sign.style.top = `${Math.max(sign.offsetHeight + 8, ((1 - v.y) / 2) * h)}px`;
      sign.style.opacity = d > 260 ? "0.75" : "1";
    }
    this.prompt.hidden = !show || !this.canOpen;
    if (!this.prompt.hidden) this.prompt.textContent = `ENTER · ${this.near!.name}`;
    if (show && Date.now() - this.readAt > REFRESH_MS && !document.hidden) void this.refresh();
    // A finished fight is waiting to be reported: show its place's card once, wherever the truck is.
    const run = loadSiegeRun();
    if (show && run && !this.shownRun) {
      this.shownRun = true;
      const s = this.sites.find((x) => this.states.get(x.key)?.id === run.place);
      if (s) this.open(s);
      else this.shownRun = false;
    }
  }
  private shownRun = false;

  open(site = this.near) {
    if (!site) return false;
    this.at = site;
    this.host.halt();
    this.el.hidden = false;
    this.draw();
    void this.refresh();
    return true;
  }

  close() {
    this.el.hidden = true;
    this.at = null;
    this.clan.close();
  }

  openClan() {
    this.host.halt();
    this.clan.open();
  }

  private account() {
    const a = loadAccount();
    if (!a) throw new Error("sign in first, with the panel at the top right.");
    return a;
  }

  /** One action on chain, then read it all again. */
  private doing(waiting: string, fn: (c: Awaited<ReturnType<typeof chain>>) => Promise<void>) {
    void this.card.step(waiting, async () => {
      await fn(await chain());
      this.reading = null;
      await this.read();
    });
  }

  private draw() {
    const s = this.at;
    if (!s || this.el.hidden) return;
    const p = this.states.get(s.key);
    const a = loadAccount();
    const off = this.card.disabled;
    const button = (cmd: string, label: string, main = false, disabled = false) => `<button data-cmd="${cmd}" class="${main ? "main" : ""}" ${disabled ? "disabled" : off}>${label}</button>`;
    let html = `<h2>${s.name}</h2>`;
    const actions: Record<string, () => void> = { close: () => this.close() };

    if (!p) html += `<p>Asking the chain who holds it...</p>`;
    else {
      const total = (g: number[]) => g[0] + g[1] + g[2];
      html += p.holder
        ? `<p>Held by <b>${this.who(p)}</b>. ${this.insider(p) ? `${total(p.garrison)} fighters on the walls, ${p.garrison[3]} cleaners gathering ${s.resource}.` : "Nobody outside their clan knows what is inside."}</p>`
        : `<p>Nobody holds it. Wild guards do. Take it and your cleaners gather ${s.resource} here.</p>`;
      const run = loadSiegeRun();
      const mine = !!a && p.holder === a.address;
      const b = this.base;
      if (!a) html += `<p>Sign in with the panel at the top right to fight for it.</p>`;
      else if (!b) {
        html += `<p>You need a base on chain first. It comes with 30 archers and 100 gold.</p><div class="row">${button("create", "Set up my base", true)}</div>`;
        actions.create = () => this.doing("Setting up your base. Check your device...", (c) => c.act(a, "create", { name: "" }));
      } else {
        const [archers, , , cleaners] = b.troops;
        html += `<p>At home: ${archers} archers, ${cleaners} cleaners · ${b.resources.map((n, i) => (n || i === 0 ? `${n} ${RESOURCES[i]}` : "")).filter(Boolean).join(", ")}</p>`;
        const march = p.march;
        const ours = march?.attacker === a.address;
        if (run?.place === p.id && ours) {
          html += `<p>Your fight is done. Report it: the server replays it and the chain decides.</p><div class="row">${button("report", "Report the fight", true)}</div>`;
          actions.report = () =>
            this.doing("Replaying your fight. Check your device...", async (c) => {
              await c.report(a, run, this.host.profile().commander?.yeti);
              clearSiegeRun();
            });
        } else if (march && ours && Date.now() < march.expiresAt) {
          html += `<p>Your ${march.force[0]} archers are at the gate.</p><div class="row">${button("fight", "Fight", true)}</div>`;
          actions.fight = () => void this.card.step("Forming up...", () => this.startFight(p));
        } else if (march && Date.now() > march.expiresAt && ours) {
          html += `<p>That march ran out of time. Half are lost; bring the rest home.</p><div class="row">${button("expire", "Bring them home", true)}</div>`;
          actions.expire = () => this.doing("Calling them back. Check your device...", (c) => c.act(a, "expire", { place: p.id }));
        } else if (march) html += `<p>It is under attack right now. Try again in a few minutes.</p>`;
        else if (mine) {
          html += `<div class="row">${button("work", `Send ${cleaners} cleaners to work`, true, !cleaners)}${button("guard", "Send 10 archers", false, archers < 10)}${button("claim", `Claim ${s.resource}`)}${button("home", "Bring everyone home")}</div>`;
          actions.work = () => this.doing("Sending them. Check your device...", (c) => c.act(a, "reinforce", { place: p.id, force: [0, 0, 0, cleaners] }));
          actions.guard = () => this.doing("Sending them. Check your device...", (c) => c.act(a, "reinforce", { place: p.id, force: [10, 0, 0, 0] }));
          actions.claim = () => this.doing("Collecting. Check your device...", (c) => c.act(a, "claim", { place: p.id }));
          actions.home = () => this.doing("Coming home. Check your device...", (c) => c.act(a, "withdraw", { place: p.id, force: p.garrison }));
        } else {
          const force = Math.min(200, archers);
          const sameClan = !!p.holderClan && p.holderClan === b.clan;
          html += sameClan ? `<p>Your own clan holds it.</p>` : `<div class="row">${button("march", `March ${force} archers on it`, true, !force)}</div>`;
          actions.march = () =>
            this.doing("Marching. Check your device, then the fight opens...", async (c) => {
              await c.act(a, "march", { place: p.id, force: [force, 0, 0, 0] });
              await this.startFight(await c.readPlace(s.key));
            });
        }
        const t = b.training;
        if (t) {
          const left = Math.ceil((t.readyAt - Date.now()) / 1000);
          html += `<div class="row">${button("collect", left > 0 ? `Training ${t.count} · ${left}s` : `Collect ${t.count} trained`, false, left > 0)}</div>`;
          actions.collect = () => this.doing("Collecting. Check your device...", (c) => c.act(a, "collect"));
        } else {
          html += `<div class="row">${button("archers", "Train 10 archers · 60 gold", false, b.resources[0] < 60)}${button("cleaners", "Train 2 cleaners · 10 gold", false, b.resources[0] < 10)}</div>`;
          actions.archers = () => this.doing("Training. Check your device...", (c) => c.act(a, "train", { kind: 0, count: 10 }));
          actions.cleaners = () => this.doing("Training. Check your device...", (c) => c.act(a, "train", { kind: 3, count: 2 }));
        }
      }
    }
    html += `${this.card.foot()}<div class="row">${button("close", "Close (Esc)")}</div>`;
    this.el.innerHTML = html;
    this.el.onkeydown = (e) => e.stopPropagation();
    for (const [cmd, fn] of Object.entries(actions)) this.el.querySelector(`[data-cmd="${cmd}"]`)?.addEventListener("click", fn);
  }

  /** Leave the fight page what it needs: the same dice and the same defenders the server will use. */
  private async startFight(p: PlaceState) {
    this.account();
    if (!p.march) throw new Error("that march is over.");
    const garrison = p.holder ? p.garrison.slice(0, 3) : GUARDS;
    if (garrison.every((n) => n === 0)) {
      // Nobody left to fight: the walk in only needs reporting.
      const c = await chain();
      await c.report(this.account(), { place: p.id, run: { rules: 3, setup: { seed: 0, tier: 3, soldiers: p.march.force[0], level: 1, power: null, garrison: GUARDS }, inputs: "" } });
      return;
    }
    const commander = this.host.profile().commander;
    saveSiege({ place: p.id, setup: { seed: await siegeSeed(p.id, p.marches), tier: 3, soldiers: p.march.force[0], level: 1, power: commander?.power ?? null, mood: 0, garrison } });
    this.shownRun = false;
    this.host.fight();
  }
}

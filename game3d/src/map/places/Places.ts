// The named places on the map: their models and signs, what the chain says about them, and the card at the gate where a
// player sets up a base, trains, marches, and works a place they hold. Chain code is loaded after the map is up.

import * as THREE from "three";
import { loadSiegeRun, clearSiegeRun, saveSiege } from "../../chain/siege";
import type { JarvisOffer } from "../../chain/jarvisRules";
import type { BaseState, PlaceState } from "../../chain/territory";
import { ACCOUNT_EVENT, DEPLOYMENT, loadAccount } from "../../chain/config";
import { GUARDS, garrisonOf, siegeSeed, soldiersOf, WARRIORS } from "../../sim/Siege";
import { ECON } from "../../sim/Economy";
import { CATS, PLACES, RESOURCE, RESOURCE_NAMES, placeKey, upgradeResource, workerKind, type WorldPlace } from "../../world/catalogue";
import { upgradeCost, WARRIOR_COST, WORKER_COST } from "../../world/costs";
import { WorldMap } from "../../world/WorldMap";
import type { Profile } from "../../sim/Economy";
import { PHONE } from "../../ui/touch/phone";
import { Room } from "../Room";
import { ClanCard } from "./ClanCard";
import { PLACE_SCALE, placeModel } from "./PlaceModel";
import { findSites, SITE_KEEP_OUT, type PlaceKey, type Site, type SiteLand } from "./sites";

const chain = () => import("../../chain/territory");
/** How close the lead truck must be to a place to open its card. */
const REACH = 28;
const UP = new THREE.Vector3(0, 1, 0);
/** A march may be fought for this long; the fight itself needs a little of it. */
const REFRESH_MS = 20_000;
const BY_KEY = new Map<string, WorldPlace>(PLACES.map((p) => [placeKey(p[0]), p]));
/** Where a new traveller lands first. */
export const FIRST_PLACE = placeKey("Erin-Ijesha Falls");
const resName = (n: number) => RESOURCE_NAMES[n] ?? `resource ${n}`;

const CSS = `
.pl-sign { position:absolute; left:0; top:0; transform:translate(-50%,-100%); padding:8px 16px; border-radius:14px; background:rgba(13,17,36,.86); border:3px solid #ffd166; color:#f4f8ff; text-align:center; white-space:nowrap; pointer-events:none; font:400 18px/1.25 var(--game-font,"Lilita One"),system-ui; text-shadow:0 2px 0 #14182b; }
.pl-sign b { font-weight:400; color:#ffd166; } .pl-sign small { display:block; font-size:14px; color:#bfd3f3; }
.pl-prompt { position:absolute; left:50%; bottom:92px; transform:translateX(-50%); padding:12px 22px; border-radius:14px; background:rgba(13,17,36,.86); border:3px solid #ffd166; color:#f4f8ff; font:400 20px/1.2 var(--game-font,"Lilita One"),system-ui; cursor:pointer; pointer-events:auto; }
.pl-card { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(440px,calc(100vw - 32px)); max-height:86vh; overflow:auto; box-sizing:border-box; padding:18px 20px; border-radius:16px; background:rgba(13,17,36,.95); border:3px solid #ffd166; color:#f4f8ff; pointer-events:auto; font:400 19px/1.3 var(--game-font,"Lilita One"),system-ui; z-index:15; }
.pl-card h2 { margin:0 0 4px; font:inherit; font-size:26px; color:#ffd166; }
.pl-card p { margin:6px 0; font:600 14px/1.45 system-ui,sans-serif; color:#bfd3f3; }
.pl-card .row { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
.pl-card button { padding:8px 14px; border-radius:12px; border:2px solid #ffd166; background:transparent; color:#ffd166; font:inherit; font-size:17px; cursor:pointer; }
.pl-card button.main, .pl-card button:hover:not(:disabled) { background:#ffd166; color:#14182b; }
.pl-card button:disabled { opacity:.45; cursor:default; }
.pl-card select, .pl-card input { padding:7px 10px; border-radius:10px; border:2px solid #26305e; background:#0d1124; color:#f4f8ff; font:600 14px system-ui,sans-serif; }
.pl-card input { width:74px; }
.pl-card .tag { display:inline-block; padding:1px 9px; border-radius:9px; color:#14182b; font-size:14px; margin-right:6px; }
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
  /** Put a place on the stage and drive the truck to its gate. */
  travel(key: string): void;
  /** The world map: a pin was tapped, and it was closed. */
  picked(name: string): void;
  worldClosed(): void;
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

/** Place ids by key, as deployed. */
const DEPLOYED_PLACES = (): Record<string, string> => DEPLOYMENT?.territory?.places ?? {};

export class Places {
  readonly sites: Site[];
  private model: { group: THREE.Group; id: string } | null = null;
  private readonly signs = new Map<PlaceKey, HTMLElement>();
  private readonly prompt = document.createElement("div");
  private readonly el = document.createElement("div");
  private readonly card = new Card(() => this.draw());
  readonly clan: ClanCard;
  readonly world: WorldMap;
  /** The place on the stage now, from the catalogue. */
  private current: WorldPlace = BY_KEY.get(FIRST_PLACE)!;
  private states = new Map<PlaceKey, PlaceState>();
  /** Who holds each place, for the pins and the minimap; read when the world map opens. */
  holders: Record<string, string | null> = {};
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
      this.apply(s);
      this.build(s, false, 1);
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
    this.world = new WorldMap({
      ui: host.ui,
      halt: () => host.halt(),
      standing: (k) => this.standing(k),
      current: () => placeKey(this.current[0]),
      travel: (k) => host.travel(k),
      read: async (k) => (await chain()).readPlace(k),
      holders: () => this.loadHolders(),
      mine: () => loadAccount()?.address ?? null,
      picked: (name) => host.picked(name),
      closed: () => host.worldClosed(),
    });
    window.addEventListener(ACCOUNT_EVENT, () => void this.refresh());
  }

  /** The stage shows whichever place the player travelled to: its name, resource and kind. */
  private apply(s: Site) {
    s.key = placeKey(this.current[0]);
    s.name = this.current[0];
    s.resource = resName(RESOURCE[this.current[3]]);
  }

  /** Put another place on the stage. Returns the stage, so the map can drive the truck to its gate. */
  travel(key: PlaceKey) {
    const w = BY_KEY.get(key);
    if (!w) return null;
    this.current = w;
    const s = this.sites[0];
    this.apply(s);
    const p = this.states.get(key);
    this.build(s, !!p?.holder, p?.level ?? 1);
    this.label(s);
    this.version++;
    void this.refresh();
    return s;
  }

  get currentKey() {
    return placeKey(this.current[0]);
  }

  private build(s: Site, held: boolean, level: number) {
    const id = `${this.current[3]}:${held}:${level}`;
    if (this.model?.id === id) return;
    this.model?.group.removeFromParent();
    const group = placeModel(this.current[3], held, level, (x, z, out) => {
      const [c, n] = [Math.cos(s.yaw), Math.sin(s.yaw)];
      this.land.colorAt?.(s.x + x * c + z * n, s.z - x * n + z * c, 0, UP, out);
    });
    // Stand on the lowest ground around, so no side hangs in the air.
    let low = this.land.heightAt(s.x, s.z);
    let high = low;
    for (let k = 0; k < 8; k++) low = Math.min(low, this.land.heightAt(s.x + Math.cos((k / 8) * Math.PI * 2) * 8, s.z + Math.sin((k / 8) * Math.PI * 2) * 8));
    // A place with its own mound stands just clear of the highest ground instead: water lies flat on it.
    for (let k = 0; k < 32; k++) high = Math.max(high, this.land.heightAt(s.x + Math.cos(k * 0.785) * (k % 4) * 4.4, s.z + Math.sin(k * 0.785) * (k % 4) * 4.4));
    group.position.set(s.x, PLACE_SCALE > 1 ? high + 0.12 : low - 0.1, s.z);
    group.rotation.y = s.yaw;
    this.host.scene.add(group);
    this.model = { group, id };
  }

  /** Is this spot on or right beside a place? Keeps caves away. */
  covers(x: number, z: number) {
    return this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < SITE_KEEP_OUT);
  }

  /** The rock and works at the back of each place stop a truck. */
  obstacles(x: number, z: number, r: number, out: number[]) {
    for (const s of this.sites) {
      const back = 3 * PLACE_SCALE;
      const wide = PLACE_SCALE > 1 ? 14 : 9;
      const cx = s.x - Math.sin(s.yaw) * back;
      const cz = s.z - Math.cos(s.yaw) * back;
      if (Math.hypot(cx - x, cz - z) < r + wide) out.push(cx, cz, wide);
    }
  }

  /** Who holds it, for the pins and the minimap: "mine", "held" or "free". */
  standing(key: PlaceKey): "mine" | "held" | "free" {
    const holder = key in this.holders ? this.holders[key] : this.states.get(key)?.holder;
    return !holder ? "free" : holder === loadAccount()?.address ? "mine" : "held";
  }

  get isOpen() {
    return !this.el.hidden || this.clan.isOpen || this.world.isOpen;
  }
  get canOpen() {
    return !!this.near && !this.isOpen;
  }

  private async loadHolders() {
    const c = await chain();
    if (!c.open()) return this.holders;
    this.holders = await c.readHolders();
    this.version++;
    return this.holders;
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
    const key = this.currentKey;
    try {
      const [p, base] = await Promise.all([c.readPlace(key), a ? c.readBase(a.address) : null]);
      this.base = base;
      const before = this.states.get(key);
      if (before?.holder !== p.holder) this.version++;
      this.states.set(key, p);
      this.holders[key] = p.holder;
      // Only the place on the stage is still the one asked about.
      if (key === this.currentKey) {
        const s = this.sites[0];
        this.build(s, !!p.holder, p.level);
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
    const sign = this.signs.get(s.key) ?? [...this.signs.values()][0];
    const p = this.states.get(s.key);
    if (!sign) return;
    if (!p) sign.innerHTML = `<b>${esc(s.name)}</b><small>${s.resource}</small>`;
    else if (!p.holder) sign.innerHTML = `<b>Unclaimed</b><small>${esc(s.name)} · ${s.resource}</small>`;
    else sign.innerHTML = `<b>${this.who(p)}</b><small>${esc(s.name)} · ${s.resource} · machine ${p.level}</small><small>${this.insider(p) ? `${p.garrison.reduce((a, b) => a + b, 0)} warriors · ${p.staff.reduce((a, b) => a + b, 0)} workers` : "troops unknown"}</small>`;
  }

  /** Each frame: the sign over the place, and the prompt at its gate. `show` is false under the base and in clean shots. */
  frame(camera: THREE.PerspectiveCamera, truck: { x: number; z: number }, show: boolean) {
    const v = new THREE.Vector3();
    this.near = null;
    for (const s of this.sites) {
      const sign = [...this.signs.values()][0];
      const model = this.model!.group;
      const d = Math.hypot(s.x - truck.x, s.z - truck.z);
      model.visible = Math.hypot(s.x - camera.position.x, s.z - camera.position.z) < 520;
      if (d < REACH) this.near = s;
      v.set(s.x, model.position.y + 13 * PLACE_SCALE, s.z).project(camera);
      const on = show && !this.isOpen && v.z < 1 && Math.abs(v.x) < 1.05 && v.y > -1 && d < 900;
      sign.hidden = !on;
      if (!on) continue;
      const w = sign.parentElement!.clientWidth;
      const h = sign.parentElement!.clientHeight;
      sign.style.left = `${((v.x + 1) / 2) * w}px`;
      sign.style.top = `${Math.max(sign.offsetHeight + (PHONE ? 66 : 8), ((1 - v.y) / 2) * h)}px`;
      sign.style.opacity = d > 260 ? "0.75" : "1";
    }
    this.prompt.hidden = !show || !this.canOpen;
    if (!this.prompt.hidden) this.prompt.textContent = PHONE ? `Open ${this.near!.name}` : `ENTER · ${this.near!.name}`;
    if (show && Date.now() - this.readAt > REFRESH_MS && !document.hidden) void this.refresh();
    // A finished fight is waiting to be reported: put its place on the stage and show its card once.
    const run = loadSiegeRun();
    if (show && run && !this.shownRun) {
      this.shownRun = true;
      const key = Object.entries(DEPLOYED_PLACES()).find(([, id]) => id === run.place)?.[0];
      if (key) {
        this.host.travel(key);
        this.open(this.sites[0]);
      } else this.shownRun = false;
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
    this.world.close();
  }

  openClan() {
    this.host.halt();
    this.clan.open();
  }

  openWorld() {
    this.host.halt();
    this.world.open();
  }

  /** Do what Jarvis offered and the player agreed to: the same calls the buttons on the card make. */
  async carryOut(o: JarvisOffer, step: (text: string) => void): Promise<string> {
    const a = this.account();
    const c = await chain();
    const n = o.force.reduce((x, y) => x + y, 0);
    const name = BY_KEY.get(o.key)?.[0] ?? "the place";
    step("Confirm with your fingerprint");
    await c.act(a, o.action, { place: o.place, force: o.force });
    if (o.action === "march") {
      step("They are at the gate. The fight is opening");
      await this.startFight(await c.readPlace(o.key));
      return `${n} warriors marched on ${name}.`;
    }
    this.reading = null;
    void this.refresh();
    return o.action === "withdraw" ? `${n} warriors are home from ${name}.` : `${n} warriors are on the walls of ${name}.`;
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

  /** The warriors at home as a force for a march or the wall: every kind, as many as the game's army limit allows. */
  private force(troops: number[], most: number = ECON.maxSoldiers) {
    const out = WARRIORS.map(() => 0);
    let power = 0;
    WARRIORS.forEach((w, k) => {
      const take = Math.min(troops[k] ?? 0, Math.floor((most - power) / w.power));
      if (take > 0) {
        out[k] = take;
        power += take * w.power;
      }
    });
    return out;
  }

  private draw() {
    const s = this.at;
    if (!s || this.el.hidden) return;
    const w = this.current;
    const info = CATS[w[3]];
    const p = this.states.get(this.currentKey);
    const a = loadAccount();
    const off = this.card.disabled;
    const button = (cmd: string, label: string, main = false, disabled = false) => `<button data-cmd="${cmd}" class="${main ? "main" : ""}" ${disabled ? "disabled" : off}>${label}</button>`;
    const res = resName(RESOURCE[w[3]]);
    let html = `<h2>${esc(w[0])}</h2><p><span class="tag" style="background:${info.color}">${info.label}</span>${esc(w[4])}. ${esc(w[5])}.</p>`;
    const actions: Record<string, () => void> = { close: () => this.close() };

    if (!p) html += `<p>Asking the chain who holds it...</p>`;
    else {
      const sum = (g: number[]) => g.reduce((x, y) => x + y, 0);
      const named = (g: number[]) => g.map((n, k) => (n ? `${n} ${WARRIORS[k].name.toLowerCase()}` : "")).filter(Boolean).join(", ") || "none";
      const crew = (st: number[]) => st.map((n, r) => `${n} ${info.workers[r].toLowerCase()}`).join(", ");
      html += p.holder
        ? `<p>Held by <b>${this.who(p)}</b>. Machine level ${p.level} (${info.machine.split(", ")[Math.min(2, p.level - 1)] ?? "machine"}), quality ${p.quality}%. ${this.insider(p) ? `On the walls: ${named(p.garrison)}. At work: ${crew(p.staff)}. ${p.pending} ${res} ready.` : "Nobody outside their clan knows what is inside."}</p>`
        : `<p>Nobody holds it. Wild guards do. Take it with warriors, then bring workers: ${info.workers.join(", ")}. Quality starts at ${p.quality}%.</p>`;
      const run = loadSiegeRun();
      const mine = !!a && p.holder === a.address;
      const b = this.base;
      if (!a) html += `<p>${PHONE ? "Close this and tap Sign in, at the top right, to fight for it." : "Sign in with the panel at the top right to fight for it."}</p>`;
      else if (!b) {
        html += `<p>You need a base on chain first. It comes with 30 archers and 100 gold. Where in the world is it?</p><div class="row"><input id="region" style="width:210px" maxlength="60" placeholder="Your city or region" value="${esc(this.region)}">${button("create", "Set up my base", true)}</div>`;
        actions.create = () => this.doing("Setting up your base. Check your device...", (c) => c.act(a, "create", { name: (this.el.querySelector<HTMLInputElement>("#region")?.value ?? this.region).trim().slice(0, 60) }));
      } else {
        const home = b.troops;
        const workersHome = [0, 1, 2].map((r) => b.workers[workerKind(w[3], r)] ?? 0);
        const money = Object.entries(b.resources).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${resName(Number(k))}`).join(", ") || "nothing";
        html += `<p>At home: ${named(home)}${workersHome.some(Boolean) ? ` · workers: ${crew(workersHome)}` : ""} · ${money}</p>`;
        const ours = p.march?.attacker === a.address;
        const over = !!p.march && Date.now() > p.march.expiresAt;
        // A march someone else left unfinished no longer holds anyone up: the server ends it with the next action here.
        const march = over && !ours ? null : p.march;
        if (run?.place === p.id && ours && !over) {
          html += `<p>Your fight is done. Report it: the server replays it and the chain decides.</p><div class="row">${button("report", "Report the fight", true)}</div>`;
          actions.report = () =>
            this.doing("Replaying your fight. Check your device...", async (c) => {
              await c.report(a, run, this.host.profile().commander?.yeti);
              clearSiegeRun();
            });
        } else if (march && ours && !over) {
          html += `<p>Your warriors (${named(march.force)}) are at the gate.</p><div class="row">${button("fight", "Fight", true)}</div>`;
          actions.fight = () => void this.card.step("Forming up...", () => this.startFight(p));
        } else if (march && ours) {
          html += `<p>That march ran out of time. Half are lost; bring the rest home.</p><div class="row">${button("expire", "Bring them home", true)}</div>`;
          actions.expire = () =>
            this.doing("Calling them back. Check your device...", async (c) => {
              await c.act(a, "expire", { place: p.id });
              clearSiegeRun();
            });
        } else if (march) html += `<p>It is under attack right now. Try again in a few minutes.</p>`;
        else if (mine) {
          const room = () => Math.max(0, 100 * p.level - sum(p.staff));
          html += `<div class="row">${button("claim", `Claim ${p.pending} ${res}`, true)}${button("guard", "Send 10 archers", false, (home[0] ?? 0) < 10)}${button("guardall", "Send all my warriors", false, !sum(home))}${button("home", "Bring warriors and workers home")}</div>`;
          actions.claim = () => this.doing("Collecting. Check your device...", (c) => c.act(a, "claim", { place: p.id }));
          actions.guard = () => this.doing("Sending them. Check your device...", (c) => c.act(a, "reinforce", { place: p.id, force: WARRIORS.map((_, k) => (k === 0 ? 10 : 0)) }));
          actions.guardall = () => this.doing("Sending them. Check your device...", (c) => c.act(a, "reinforce", { place: p.id, force: this.force(home, 1e9) }));
          actions.home = () => this.doing("Coming home. Check your device...", (c) => c.act(a, "withdraw", { place: p.id, force: p.garrison }));
          html += `<p>Workers (they never fight; the warriors guard them):</p><div class="row">`;
          [0, 1, 2].forEach((r) => {
            const n = Math.min(workersHome[r], room());
            html += button(`send${r}`, `Send ${n} ${info.workers[r].toLowerCase()}`, false, !n) + button(`recall${r}`, `Recall ${p.staff[r]} ${info.workers[r].toLowerCase()}`, false, !p.staff[r]);
            actions[`send${r}`] = () => this.doing("Sending them. Check your device...", (c) => c.act(a, "assign", { place: p.id, role: r, count: n }));
            actions[`recall${r}`] = () => this.doing("Calling them back. Check your device...", (c) => c.act(a, "recall", { place: p.id, role: r, count: p.staff[r] }));
          });
          const cost = upgradeCost(p.level);
          const other = upgradeResource(w[3]);
          const can = p.level < 5 && (b.resources[0] ?? 0) >= cost.gold && (b.resources[other] ?? 0) >= cost.other;
          html += `</div><div class="row">${button("upgrade", p.level < 5 ? `Upgrade the machine to ${p.level + 1} · ${cost.gold} gold, ${cost.other} ${resName(other)}` : "Machine at its best", false, !can)}</div>`;
          actions.upgrade = () => this.doing("Building. Check your device...", (c) => c.act(a, "upgrade", { place: p.id }));
        } else {
          const force = this.force(home);
          const sameClan = !!p.holderClan && p.holderClan === b.clan;
          html += sameClan ? `<p>Your own clan holds it.</p>` : `<div class="row">${button("march", `March ${sum(force)} warriors on it`, true, !sum(force))}</div>`;
          actions.march = () =>
            this.doing("Marching. Check your device, then the fight opens...", async (c) => {
              await c.act(a, "march", { place: p.id, force });
              await this.startFight(await c.readPlace(this.currentKey));
            });
        }
        const t = b.training;
        if (t) {
          const left = Math.ceil((t.readyAt - Date.now()) / 1000);
          html += `<div class="row">${button("collect", left > 0 ? `Training ${t.count} · ${left}s` : `Collect ${t.count} trained`, false, left > 0)}</div>`;
          actions.collect = () => this.doing("Collecting. Check your device...", (c) => c.act(a, "collect"));
        } else {
          const options = [...WARRIORS.map((x, k) => [k, x.name] as const), ...info.workers.map((x, r) => [workerKind(w[3], r), `${x} (worker)`] as const)];
          html += `<div class="row"><select id="tkind">${options.map(([k, n]) => `<option value="${k}" ${this.pick === k ? "selected" : ""}>${n}</option>`).join("")}</select><input id="tcount" type="number" min="1" max="1000" value="${this.count}">${button("train", this.trainLabel())}</div>`;
          actions.train = () => this.doing("Training. Check your device...", (c) => c.act(a, "train", { kind: this.pick, count: this.count }));
        }
      }
    }
    html += `${this.card.foot()}<div class="row">${button("close", PHONE ? "Close" : "Close (Esc)")}</div>`;
    this.el.innerHTML = html;
    this.el.onkeydown = (e) => e.stopPropagation();
    for (const [cmd, fn] of Object.entries(actions)) this.el.querySelector(`[data-cmd="${cmd}"]`)?.addEventListener("click", fn);
    const kind = this.el.querySelector<HTMLSelectElement>("#tkind");
    const count = this.el.querySelector<HTMLInputElement>("#tcount");
    const relabel = () => {
      this.pick = Number(kind!.value);
      this.count = Math.max(1, Math.min(1000, Number(count!.value) | 0));
      this.el.querySelector('[data-cmd="train"]')!.textContent = this.trainLabel();
    };
    kind?.addEventListener("change", relabel);
    count?.addEventListener("input", relabel);
  }
  private pick = 0;
  /** Where the player's base is, guessed from their clock: "Africa/Lagos" becomes "Lagos". */
  private region = (Intl.DateTimeFormat().resolvedOptions().timeZone ?? "").split("/").pop()!.replace(/_/g, " ");
  private count = 10;

  private trainLabel() {
    const [gold, cash, secs] = this.pick < WARRIORS.length ? WARRIOR_COST[this.pick] : WORKER_COST;
    return `Train · ${gold * this.count} gold${cash ? `, ${cash * this.count} cash` : ""} · ${secs * this.count}s`;
  }

  /** Leave the fight page what it needs: the same dice and the same defenders the server will use. */
  private async startFight(p: PlaceState) {
    this.account();
    if (!p.march) throw new Error("that march is over.");
    const garrison = p.holder ? garrisonOf(p.garrison) : GUARDS;
    const soldiers = soldiersOf(p.march.force);
    if (garrison.every((n) => n === 0)) {
      // Nobody left to fight: the walk in only needs reporting.
      const c = await chain();
      await c.report(this.account(), { place: p.id, run: { rules: 3, setup: { seed: 0, tier: 3, soldiers, level: 1, power: null, garrison: GUARDS }, inputs: "" } });
      return;
    }
    const commander = this.host.profile().commander;
    // A fight kept from an earlier march here must not be offered as this one's report.
    clearSiegeRun();
    saveSiege({ place: p.id, setup: { seed: await siegeSeed(p.id, p.marches), tier: 3, soldiers, level: 1, power: commander?.power ?? null, mood: 0, garrison } });
    this.shownRun = false;
    this.host.fight();
  }
}

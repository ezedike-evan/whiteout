// The base screen (M10): Lofi's lodge with five rooms. The mansion trains the archers, the vault shows the loot and the last
// fights, the barracks recruits soldiers, the commander room (CommanderRoom.ts) is where a Yeti Commander joins, and the record room (RecordRoom.ts) keeps what Lofi and Jarvis have done. It reads and changes a Profile (see sim/Economy.ts) and tells the map when something
// changed; it knows nothing about the 3D scene.
//
// Look: the game's own HUD (Lilita One, dark navy panel, gold as the one accent, one corner radius of 12 px). Gold buttons carry
// dark ink text (about 12:1); a button that cannot be afforded says how much is missing instead of just going grey.

import { archerStats, ECON, recruit, trucksFor, upgrade, upgradeCost, type Profile } from "../sim/Economy";
import { BOWMEN, VOLLEY } from "../sim/Bowmen";
import { ARCHER_SLOTS } from "../world/layout";
import { CommanderRoom } from "./CommanderRoom";
import { RecordRoom } from "./RecordRoom";

type Tab = "mansion" | "vault" | "barracks" | "commander" | "record";
const TABS: { id: Tab; label: string }[] = [
  { id: "mansion", label: "MANSION" },
  { id: "vault", label: "VAULT" },
  { id: "barracks", label: "BARRACKS" },
  { id: "commander", label: "COMMANDER" },
  { id: "record", label: "RECORD" },
];

const CSS = `
.bv { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(8,11,26,.55); pointer-events:auto; font:400 22px/1.15 'Lilita One',system-ui,sans-serif; color:#f4f8ff; letter-spacing:.03em; z-index:40; }
.bv.on { display:flex; }
.bv .card { width:min(680px,94vw); max-height:88vh; overflow:auto; padding:18px 20px 20px; border-radius:12px; background:#0d1124; border:3px solid #ffd166; box-shadow:0 18px 60px rgba(4,6,18,.6); }
.bv header { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.bv h2 { margin:0; font:inherit; font-size:30px; color:#ffd166; text-shadow:0 2px 0 #14182b; }
.bv .pill { padding:6px 14px; border-radius:12px; background:#1b2244; color:#ffd166; font-size:20px; white-space:nowrap; }
.bv nav { display:flex; flex-wrap:wrap; gap:8px; margin:14px 0 16px; }
.bv nav button { flex:1; padding:9px 6px; border-radius:12px; border:2px solid #3a4673; background:transparent; color:#bfd3f3; font:inherit; font-size:18px; cursor:pointer; }
.bv nav button[aria-selected=true] { background:#ffd166; border-color:#ffd166; color:#14182b; }
.bv nav button:hover:not([aria-selected=true]) { border-color:#ffd166; color:#f4f8ff; }
.bv .body { display:flex; flex-direction:column; gap:14px; min-height:340px; }
.bv .big { font-size:46px; line-height:1; color:#f4f8ff; }
.bv .sub { font:600 15px/1.4 system-ui,sans-serif; color:#bfd3f3; letter-spacing:0; max-width:64ch; }
.bv .sub b { color:#f4f8ff; font-weight:700; }
.bv .stats { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }
.bv .stat { padding:10px 12px; border-radius:12px; background:#151b38; }
.bv .stat span { display:block; font:600 13px/1.2 system-ui,sans-serif; color:#9fb0d4; letter-spacing:0; }
.bv .stat strong { font-weight:400; font-size:26px; }
.bv .act { align-self:flex-start; padding:12px 22px; border-radius:12px; border:0; background:#ffd166; color:#14182b; font:inherit; font-size:22px; cursor:pointer; transition:transform .08s; }
.bv .act:hover:not(:disabled) { background:#ffdf8f; }
.bv .act:active:not(:disabled) { transform:translateY(1px) scale(.98); }
.bv .act:disabled { background:#1b2244; color:#bfd3f3; border:2px solid #3a4673; cursor:default; }
.bv .msg { min-height:20px; font:700 15px/1.3 system-ui,sans-serif; color:#ffd166; letter-spacing:0; }
.bv .runs { display:flex; flex-direction:column; gap:8px; margin:0; padding:0; list-style:none; }
.bv .runs li { display:grid; grid-template-columns:70px 90px 1fr; gap:10px; font:600 16px/1.2 system-ui,sans-serif; color:#f4f8ff; letter-spacing:0; }
.bv .runs .w { color:#ffd166; } .bv .runs .l { color:#ff8a96; } .bv .runs .r { color:#bfd3f3; }
.bv .row { display:flex; flex-wrap:wrap; gap:10px; }
.bv .alt { padding:12px 18px; border-radius:12px; border:2px solid #3a4673; background:transparent; color:#f4f8ff; font:inherit; font-size:20px; cursor:pointer; }
.bv .alt:hover:not(:disabled) { border-color:#ffd166; }
.bv .alt:disabled { color:#9fb0d4; cursor:default; }
.bv .powers { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }
.bv .powers .stat.mine { background:#2a2f4f; box-shadow:inset 0 0 0 2px #ffd166; }
.bv .powers strong { display:block; font-size:20px; }
.bv code { font:600 13px/1.5 ui-monospace,monospace; color:#f4f8ff; word-break:break-all; user-select:all; }
.bv .close { margin-top:16px; background:none; border:0; color:#bfd3f3; font:600 14px system-ui,sans-serif; cursor:pointer; padding:6px 0; letter-spacing:0; }
.bv .close:hover { color:#f4f8ff; }
@media (max-width:560px) { .bv .stats { grid-template-columns:repeat(2,1fr); } .bv .powers { grid-template-columns:1fr; } .bv .big { font-size:38px; } }
`;

export class BaseView {
  readonly el = document.createElement("div");
  tab: Tab = "mansion";
  private card = document.createElement("div");
  private msg = "";
  readonly room: CommanderRoom;
  readonly records: RecordRoom;
  /** Called after the profile changed (spent, recruited, trained), so the map can save and update the convoy. */
  onChange: () => void = () => {};

  constructor(
    root: HTMLElement,
    private profile: () => Profile,
  ) {
    this.room = new CommanderRoom(
      this.profile,
      () => this.onChange(),
      () => this.refresh(),
    );
    this.records = new RecordRoom(
      this.profile,
      () => this.onChange(),
      () => this.refresh(),
      () => this.open("commander"),
    );
    const css = document.createElement("style");
    css.textContent = CSS;
    document.head.append(css);
    this.el.className = "bv";
    this.card.className = "card";
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-label", "Lofi's lodge");
    this.card.tabIndex = -1;
    this.el.append(this.card);
    // A click on the dim backdrop closes it.
    this.el.addEventListener("pointerdown", (e) => {
      if (e.target === this.el) this.close();
    });
    root.append(this.el);
  }

  get isOpen() {
    return this.el.classList.contains("on");
  }

  open(tab?: Tab) {
    // If the mouse is captured for looking around, let it go so the buttons can be clicked.
    if (document.pointerLockElement) document.exitPointerLock();
    if (tab) this.tab = tab;
    this.msg = "";
    this.el.classList.add("on");
    this.render();
    this.card.focus({ preventScroll: true });
  }

  close() {
    this.el.classList.remove("on");
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Spend loot on the next archer level. Returns whether it worked (the button and the tests both call this). */
  train(): boolean {
    const r = upgrade(this.profile());
    this.msg = r.ok ? `Archers are now level ${this.profile().level}.` : r.reason === "max" ? "The archers cannot get any better." : `Not enough loot: ${r.need} more.`;
    if (r.ok) this.onChange();
    this.render();
    return r.ok;
  }

  /** Spend loot on more soldiers. */
  recruit(): boolean {
    const r = recruit(this.profile());
    this.msg = r.ok ? `${ECON.recruitBatch} soldiers joined the convoy.` : r.reason === "max" ? "The barracks are full." : `Not enough loot: ${r.need} more.`;
    if (r.ok) this.onChange();
    this.render();
    return r.ok;
  }

  /** Redraw after the profile changed from outside (a fight came back). */
  refresh() {
    if (this.isOpen) this.render();
  }

  private button(label: string, act: string, enabled: boolean) {
    return `<button class="act" data-act="${act}" ${enabled ? "" : "disabled"}>${label}</button>`;
  }

  private render() {
    const p = this.profile();
    const power = p.commander?.power;
    const s = archerStats(p.level, power);
    const dmg = (l: number) => Math.round(BOWMEN.damage * VOLLEY.damageMul * archerStats(l, power).damageMul);
    const fill = (l: number) => Math.round((1 / archerStats(l, power).cooldownMul - 1) * 100);
    const filling = (l: number) => (fill(l) ? `the volley fills <b>${fill(l)}% faster</b>` : "the volley fills at the normal rate");
    let body = "";
    if (this.tab === "mansion") {
      const cost = upgradeCost(p.level);
      const next = cost === null ? "" : `<div class="sub">Level ${p.level + 1}: arrows hit for <b>${dmg(p.level + 1)}</b>, and ${filling(p.level + 1)}.</div>`;
      const act = cost === null ? this.button("FULLY TRAINED", "none", false) : p.loot >= cost ? this.button(`TRAIN FOR ${cost} LOOT`, "train", true) : this.button(`NEED ${cost - p.loot} MORE LOOT`, "train", false);
      body = `
        <div class="big">ARCHERS LEVEL ${s.level} OF ${ECON.maxLevel}</div>
        <div class="sub">In a cave, your hits fill the volley meter; call it and every soldier's arrows hit for <b>${dmg(p.level)}</b>. Right now ${filling(p.level)}.</div>
        ${next}
        ${act}
        <div class="stats">
          <div class="stat"><span>Caves cleared</span><strong>${p.cleared}</strong></div>
          <div class="stat"><span>Soldiers</span><strong>${p.soldiers}</strong></div>
          <div class="stat"><span>Trucks</span><strong>${trucksFor(p.soldiers)}</strong></div>
          <div class="stat"><span>Soldiers lost</span><strong>${p.lost}</strong></div>
        </div>`;
    } else if (this.tab === "vault") {
      const runs = p.log.length
        ? `<ul class="runs">${p.log
            .map((e) => `<li><span>Tier ${e.tier}</span><span class="${e.result === "won" ? "w" : e.result === "lost" ? "l" : "r"}">${e.result === "won" ? "Cleared" : e.result === "lost" ? "Lofi fell" : "Retreated"}</span><span>${e.loot ? `+${e.loot} loot` : "no loot"}${e.lost ? `, ${e.lost} soldier${e.lost === 1 ? "" : "s"} lost` : ""}</span></li>`)
            .join("")}</ul>`
        : `<div class="sub">The vault is empty. Clear a cave and its loot lands here.</div>`;
      body = `
        <div class="big">${p.loot} LOOT</div>
        <div class="sub">${p.earned} earned so far, ${p.cleared} cave${p.cleared === 1 ? "" : "s"} cleared. Loot buys soldiers in the barracks and training in the mansion.</div>
        ${runs}`;
    } else if (this.tab === "commander") {
      body = this.room.html();
    } else if (this.tab === "record") {
      body = this.records.html();
    } else {
      const full = p.soldiers + ECON.recruitBatch > ECON.maxSoldiers;
      const act = full ? this.button("BARRACKS FULL", "none", false) : p.loot >= ECON.recruitCost ? this.button(`RECRUIT ${ECON.recruitBatch} FOR ${ECON.recruitCost} LOOT`, "recruit", true) : this.button(`NEED ${ECON.recruitCost - p.loot} MORE LOOT`, "recruit", false);
      body = `
        <div class="big">${p.soldiers} SOLDIERS</div>
        <div class="sub">${trucksFor(p.soldiers)} truck${trucksFor(p.soldiers) === 1 ? "" : "s"} in the convoy, one for every ten soldiers. The ledges hold ${ARCHER_SLOTS.length} archers; with more soldiers each archer stands for a squad and hits harder.</div>
        ${act}
        <div class="sub">Soldiers lost in fights come back only by recruiting here. The convoy never drops below ${ECON.minSoldiers}.</div>`;
    }
    this.card.innerHTML = `
      <header><h2>LOFI'S LODGE</h2><div class="pill">LOOT ${p.loot}</div></header>
      <nav role="tablist">${TABS.map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${t.id === this.tab}">${t.label}</button>`).join("")}</nav>
      <div class="body">${body}<div class="msg" role="status">${this.msg}</div></div>
      <button class="close" data-act="close">Close (B or Esc)</button>`;
    for (const b of this.card.querySelectorAll<HTMLButtonElement>("[data-tab]"))
      b.addEventListener("click", () => {
        this.tab = b.dataset.tab as Tab;
        this.msg = "";
        this.render();
      });
    this.card.querySelector('[data-act="train"]')?.addEventListener("click", () => this.train());
    this.card.querySelector('[data-act="recruit"]')?.addEventListener("click", () => this.recruit());
    if (this.tab === "commander") this.room.bind(this.card);
    if (this.tab === "record") this.records.bind(this.card);
    this.card.querySelector('[data-act="close"]')?.addEventListener("click", () => this.close());
  }
}

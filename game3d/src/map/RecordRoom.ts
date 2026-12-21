// The lodge's record room: what the chain holds about this player's Lofi and Jarvis, the last fight waiting to be put on
// record, and the base backup that follows them to another device. Styles live with the lodge in BaseView.ts.

import type { Record } from "../chain/records";
import { DEPLOYMENT, loadAccount } from "../chain/config";
import { loadRun, saveRun } from "../chain/runs";
import { sanitize, type Profile } from "../sim/Economy";
import { Room } from "./Room";

const chain = () => import("../chain/records");

/** The part of the base worth carrying to another device. The Commander is not here: the chain already knows it. */
const pack = (p: Profile) => JSON.stringify({ loot: p.loot, cash: p.cash, gems: p.gems, soldiers: p.soldiers, trucks: p.trucks, stock: Math.round(p.stock), level: p.level, cleared: p.cleared, earned: p.earned, lost: p.lost });

export class RecordRoom extends Room {
  private record: Record | null = null;
  /** Whose record is loaded. */
  private loaded = "";
  private sure = false;

  constructor(
    private profile: () => Profile,
    private changed: () => void,
    redraw: () => void,
    private toAccount: () => void,
  ) {
    super(redraw);
  }

  private async load(address: string) {
    this.record = await (await chain()).readRecord(address);
    this.loaded = address;
  }

  private submit() {
    const a = loadAccount();
    const run = loadRun();
    if (!a || !run) return;
    return this.run("Checking your fight, then confirm with your face or fingerprint.", async () => {
      await (await chain()).recordFight(a, run, pack(this.profile()), this.profile().commander?.yeti);
      saveRun({ ...run, recorded: true });
      await this.load(a.address);
      this.msg = "That fight is on your record.";
    });
  }

  private backUp() {
    const a = loadAccount();
    if (!a) return;
    return this.run("Backing up. Confirm with your face or fingerprint.", async () => {
      await (await chain()).backUp(a, pack(this.profile()));
      await this.load(a.address);
      this.msg = "Your base is backed up.";
    });
  }

  /** Replace this device's base with the backed-up one. Pressed twice, because it overwrites. */
  private restore() {
    const save = this.record?.lofi.save;
    if (!save) return;
    if (!this.sure) {
      this.sure = true;
      this.msg = "This replaces the base on this device. Press it again to go ahead.";
      return this.redraw();
    }
    this.sure = false;
    try {
      const p = this.profile();
      const s = sanitize(JSON.parse(save));
      Object.assign(p, { loot: s.loot, soldiers: s.soldiers, trucks: s.trucks, stock: s.stock, stockAt: Date.now(), level: s.level, cleared: s.cleared, earned: s.earned, lost: s.lost, log: [] });
      this.msg = "Your base is back.";
      this.changed();
    } catch {
      this.msg = "That backup could not be read.";
    }
    this.redraw();
  }

  html(): string {
    const a = loadAccount();
    if (!DEPLOYMENT) return `<div class="big">RECORDS OPEN SOON</div><div class="sub">Lofi and Jarvis will keep a record of the caves they clear together.</div>`;
    if (!a) {
      return `<div class="big">NO RECORD YET</div>
        <div class="sub">With an account, Lofi and Jarvis become yours: their numbers grow with every fight you put on record, and your base follows you to any device.</div>
        <div class="row"><button class="act" data-cmd="account">MAKE AN ACCOUNT</button></div>`;
    }
    if (this.loaded !== a.address && !this.busy) {
      this.loaded = a.address;
      void this.run("Reading your record...", () => this.load(a.address));
    }
    const r = this.record;
    const run = loadRun();
    const stat = (label: string, v: number | string) => `<div class="stat"><span>${label}</span><strong>${v}</strong></div>`;
    const numbers = r
      ? `<div class="big">JARVIS RANK ${r.jarvis.rank}</div>
         <div class="stats">${stat("Fights", r.lofi.runs)}${stat("Caves cleared", r.lofi.wins)}${stat("Snowbeasts", r.lofi.kills)}${stat("Best tier", r.lofi.bestTier)}</div>
         <div class="sub">Jarvis has ${r.jarvis.xp} experience from ${r.jarvis.fights} fight${r.jarvis.fights === 1 ? "" : "s"} beside Lofi.</div>`
      : `<div class="big">NOTHING RECORDED</div><div class="sub">Your first recorded fight makes your Lofi and Jarvis.</div>`;
    const last = !run
      ? `<div class="sub">Fight in a cave, then come back here to put it on record.</div>`
      : run.recorded
        ? `<div class="sub">Your last fight is on record.</div>`
        : `<div class="sub">Last fight: <b>tier ${run.tier}, ${run.result === "won" ? "cleared" : "Lofi fell"}</b>. It is replayed and checked before it counts.</div>
           <div class="row"><button class="act" data-cmd="submit" ${this.off}>PUT IT ON RECORD</button></div>`;
    const backup = r
      ? `<div class="row"><button class="alt" data-cmd="backup" ${this.off}>BACK UP MY BASE</button>${r.lofi.save && r.lofi.save !== pack(this.profile()) ? `<button class="alt" data-cmd="restore" ${this.off}>${this.sure ? "REPLACE THIS BASE" : "RESTORE MY BASE"}</button>` : ""}</div>`
      : "";
    return `${numbers}${last}${backup}${this.status()}`;
  }

  bind(card: HTMLElement) {
    this.on(card, "account", () => this.toAccount());
    this.on(card, "submit", () => this.submit());
    this.on(card, "backup", () => this.backUp());
    this.on(card, "restore", () => this.restore());
  }
}

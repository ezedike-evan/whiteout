// The lodge's commander room: get an account with a face or fingerprint, then recruit a Yeti Commander whose power
// applies to the whole game. It keeps the chain out of the player's way (no wallet, no addresses unless something needs
// one) and loads the Sui code only when this room is used. Styles live with the lodge in BaseView.ts.

import { DEPLOYMENT, loadAccount, NETWORK, saveAccount } from "../chain/config";
import type { Owned } from "../chain/commanders";
import type { Profile } from "../sim/Economy";
import { POWERS } from "../sim/Commander";

const chain = () => import("../chain/commanders");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class CommanderRoom {
  private busy = "";
  private msg = "";
  private needGas = false;
  private checked = false;
  /** Is free recruiting open? Null until the chain has answered. */
  private free: boolean | null = null;

  constructor(
    private profile: () => Profile,
    /** The Commander changed: save it and let the game use it. */
    private changed: () => void,
    private redraw: () => void,
  ) {}

  /** Make the saved Commander match the chain's answer. */
  private take(list: Owned[]) {
    const c = list[0] ? { number: list[0].number, power: list[0].power, net: NETWORK } : null;
    if (JSON.stringify(c) === JSON.stringify(this.profile().commander)) return;
    this.profile().commander = c;
    this.changed();
  }

  /** Run one slow step with a waiting message, and turn any failure into a plain sentence. */
  private async run(waiting: string, step: () => Promise<void>) {
    if (this.busy) return;
    this.busy = waiting;
    this.msg = "";
    this.needGas = false;
    this.redraw();
    try {
      await step();
    } catch (e) {
      const err = e as Error;
      if (err.name === "NotAllowedError") this.msg = "The face or fingerprint check was closed. Press the button to try again.";
      else if (err.name === "NeedGas") this.needGas = true;
      else this.msg = `That did not work: ${err.message.slice(0, 160)}`;
    }
    this.busy = "";
    this.redraw();
  }

  /** Once per visit, ask the chain what this account really owns. */
  private check() {
    const a = loadAccount();
    if (this.checked || !a || !DEPLOYMENT) return;
    this.checked = true;
    void this.run("Looking for your Commander...", () => this.load(a.address));
  }

  /** What the chain says: the Commander this account owns, and whether a free one can be had. */
  private async load(address: string) {
    const c = await chain();
    const [list, free] = await Promise.all([c.owned(address), c.recruitOpen()]);
    this.free = free;
    this.take(list);
  }

  private signIn(fresh: boolean) {
    return this.run("Follow your device's prompts. It will ask twice.", async () => {
      const c = await chain();
      const a = fresh ? await c.createAccount() : await c.recoverAccount();
      this.checked = true;
      await this.load(a.address);
    });
  }

  recruit() {
    const a = loadAccount();
    if (!a) return Promise.resolve();
    return this.run("Recruiting. Confirm with your face or fingerprint when asked.", async () => {
      const c = await chain();
      // One Commander each: if this account already has one, show it instead of asking the chain to refuse.
      const have = await c.owned(a.address);
      this.take(have.length ? have : await c.recruitCommander(a));
    });
  }

  private signOut() {
    saveAccount(null);
    this.checked = false;
    this.needGas = false;
    this.msg = "Signed out. Your passkey is still on your device.";
    this.take([]);
    this.redraw();
  }

  html(): string {
    this.check();
    const a = loadAccount();
    const mine = this.profile().commander;
    const off = this.busy ? "disabled" : "";
    const powers = `<div class="powers">${POWERS.map((p, i) => `<div class="stat${mine?.power === i ? " mine" : ""}"><strong>${p.name}</strong><span>${p.does}</span></div>`).join("")}</div>`;
    let body: string;
    if (!DEPLOYMENT) {
      body = `<div class="big">COMMANDERS OPEN SOON</div><div class="sub">Yeti Commanders each bring one of these powers.</div>${powers}`;
    } else if (!window.PublicKeyCredential) {
      body = `<div class="big">NOT ON THIS BROWSER</div><div class="sub">Commander accounts use passkeys (face, fingerprint or security key), and this browser does not offer them. Try a current Chrome, Safari or Firefox.</div>${powers}`;
    } else if (!a) {
      body = `
        <div class="big">GET A COMMANDER</div>
        <div class="sub">A Yeti Commander leads your convoy and brings one of these powers. Your face or fingerprint is your account: no password, no wallet app.</div>
        <div class="row"><button class="act" data-cmd="create" ${off}>CREATE ACCOUNT</button><button class="alt" data-cmd="recover" ${off}>I HAVE ONE</button></div>
        ${powers}`;
    } else {
      body = mine
        ? `<div class="big">COMMANDER #${mine.number}</div><div class="sub"><b>${POWERS[mine.power].name}.</b> ${POWERS[mine.power].does} It is working in your caves now.</div>`
        : this.free === false
          ? `<div class="big">ON SALE SOON</div><div class="sub">Your account is ready. A Commander will show here once you have one.</div>`
          : `<div class="big">NO COMMANDER YET</div>
           <div class="sub">Recruit your first one. It is free, and which of the four powers you get is luck.</div>
           <div class="row"><button class="act" data-cmd="recruit" ${off}>RECRUIT COMMANDER</button></div>`;
      if (this.needGas) {
        const how = NETWORK === "testnet" ? "get free test coins for this account at <b>faucet.sui.io</b>" : "send a little SUI for the network fee to this account";
        body += `<div class="sub">We cannot pay the network fee for you right now. You can still do it: ${how}, then press the button again.<br><code>${a.address}</code></div>`;
      }
      body += `${powers}<div class="row"><button class="close" data-cmd="signout" ${off}>Sign out (account ends ${a.address.slice(-4)})</button></div>`;
    }
    const practice = NETWORK === "testnet" && DEPLOYMENT ? `<div class="sub">Practice network: Commanders are free here and will not carry over to the real launch.</div>` : "";
    return `${body}${practice}<div class="msg">${esc(this.busy || this.msg)}</div>`;
  }

  bind(card: HTMLElement) {
    const on = (cmd: string, fn: () => unknown) => card.querySelector(`[data-cmd="${cmd}"]`)?.addEventListener("click", () => void fn());
    on("create", () => this.signIn(true));
    on("recover", () => this.signIn(false));
    on("recruit", () => this.recruit());
    on("signout", () => this.signOut());
  }
}

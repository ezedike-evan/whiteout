// The lodge's commander room: get an account with a face or fingerprint, then recruit a Yeti Commander whose power
// applies to the whole game. It keeps the chain out of the player's way (no wallet, no addresses unless something needs
// one) and loads the Sui code only when this room is used. Styles live with the lodge in BaseView.ts.

import { DEPLOYMENT, loadAccount, NETWORK, saveAccount } from "../chain/config";
import type { Owned } from "../chain/commanders";
import type { Profile } from "../sim/Economy";
import { POWERS, yetiPower } from "../sim/Commander";
import type { Holding } from "../chain/wallet";
import { Room } from "./Room";

const chain = () => import("../chain/commanders");
const wallets = () => import("../chain/wallet");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class CommanderRoom extends Room {
  private needGas = false;
  private checked = false;
  /** Is free recruiting open? Null until the chain has answered. */
  private free: boolean | null = null;
  /** Card price in cents, when buying is set up. */
  private cents: number | null = null;
  /** Choosing a Mystic Yeti: the wallets found, then what the chosen one holds. */
  private names: string[] | null = null;
  private holding: Holding | null = null;

  constructor(
    private profile: () => Profile,
    /** The Commander changed: save it and let the game use it. */
    private changed: () => void,
    redraw: () => void,
  ) {
    super(redraw);
  }

  /** Make the saved Commander match the chain's answer. */
  private take(list: Owned[]) {
    // A Mystic Yeti the player picked stays until they drop it.
    if (this.profile().commander?.yeti) return;
    const c = list[0] ? { number: list[0].number, power: list[0].power, net: NETWORK } : null;
    if (JSON.stringify(c) === JSON.stringify(this.profile().commander)) return;
    this.profile().commander = c;
    this.changed();
  }

  protected override run(waiting: string, step: () => Promise<void>) {
    if (!this.busy) this.needGas = false;
    return super.run(waiting, step);
  }

  protected override failed(err: Error) {
    if (err.name === "NeedGas") this.needGas = true;
    else super.failed(err);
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
    const [list, free, cents] = await Promise.all([c.owned(address), c.recruitOpen(), c.cardPrice()]);
    this.free = free;
    this.cents = cents;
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

  private buy() {
    const a = loadAccount();
    if (!a) return;
    return this.run("Opening the payment page...", async () => {
      location.assign(await (await chain()).buyByCard(a));
    });
  }

  /** Someone signed in or out (maybe from the account panel): forget what was loaded, then look again. */
  accountChanged() {
    this.holding = this.names = null;
    this.needGas = false;
    this.checked = false;
    if (!loadAccount()) {
      if (this.profile().commander) {
        this.profile().commander = null;
        this.changed();
      }
      this.redraw();
      return;
    }
    this.check();
  }

  /** Back from the payment page: the Commander arrives a few seconds after the payment does. */
  awaitPurchase() {
    const a = loadAccount();
    if (!a) return Promise.resolve();
    this.checked = true;
    return this.run("Payment received. Your Commander is on the way...", async () => {
      for (let i = 0; i < 20; i++) {
        await this.load(a.address);
        if (this.profile().commander) return;
        await new Promise((r) => setTimeout(r, 3000));
      }
      this.msg = "It has not arrived yet. Look again in a few minutes.";
    });
  }

  private findWallets() {
    return this.run("Looking for your wallet...", async () => {
      this.holding = null;
      this.names = (await wallets()).walletNames();
      if (!this.names.length) this.msg = "No Sui wallet found in this browser. Install one (Slush, for example), then try again.";
    });
  }

  private useWallet(name: string) {
    const a = loadAccount();
    if (!a) return;
    return this.run("Approve the request in your wallet. It only signs a message: nothing moves.", async () => {
      this.holding = await (await wallets()).readHolding(name, a.address);
      this.names = null;
      if (!this.holding.yetis.length) this.msg = `No Mystic Yeti found in the wallet ending ${this.holding.wallet.slice(-4)}.`;
    });
  }

  private pick(id: string) {
    const h = this.holding;
    const y = h?.yetis.find((x) => x.id === id);
    if (!h || !y) return;
    this.profile().commander = { number: y.number, power: yetiPower(y.number), net: NETWORK, yeti: { id: y.id, wallet: h.wallet, signature: h.signature } };
    this.holding = null;
    this.msg = `Mystic Yeti #${y.number} now leads the convoy.`;
    this.changed();
    this.redraw();
  }

  private dropYeti() {
    this.profile().commander = null;
    this.changed();
    this.checked = false;
    this.redraw();
  }

  private yetiChoices(using: boolean) {
    const off = this.off;
    if (using) return `<div class="row"><button class="alt" data-cmd="drop" ${off}>STOP USING THIS YETI</button></div>`;
    if (this.holding?.yetis.length) {
      return `<div class="sub">Pick the Yeti that leads. Its number decides its power.</div><div class="row">${this.holding.yetis
        .slice(0, 12)
        .map((y) => `<button class="alt" data-yeti="${esc(y.id)}" ${off}>#${y.number} ${POWERS[yetiPower(y.number)].name.toUpperCase()}</button>`)
        .join("")}</div>`;
    }
    if (this.names?.length) return `<div class="row">${this.names.map((n) => `<button class="alt" data-wallet="${esc(n)}" ${off}>${esc(n.toUpperCase())}</button>`).join("")}</div>`;
    return `<div class="row"><button class="alt" data-cmd="yeti" ${off}>I OWN A MYSTIC YETI</button></div>`;
  }

  private signOut() {
    saveAccount(null);
    if (this.profile().commander?.yeti) this.profile().commander = null;
    this.holding = this.names = null;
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
    const off = this.off;
    const card = this.cents === null ? "" : `<button class="${this.free ? "alt" : "act"}" data-cmd="buy" ${off}>BUY BY CARD, $${(this.cents / 100).toFixed(2)}</button>`;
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
        ? `<div class="big">${mine.yeti ? "MYSTIC YETI" : "COMMANDER"} #${mine.number}</div><div class="sub"><b>${POWERS[mine.power].name}.</b> ${POWERS[mine.power].does} It is working in your caves now.</div>`
        : this.free === false
          ? card
            ? `<div class="big">NO COMMANDER YET</div><div class="sub">Which of the four powers you get is luck.</div><div class="row">${card}</div>`
            : `<div class="big">ON SALE SOON</div><div class="sub">Your account is ready. A Commander will show here once you have one.</div>`
          : `<div class="big">NO COMMANDER YET</div>
           <div class="sub">Recruit your first one. It is free, and which of the four powers you get is luck.</div>
           <div class="row"><button class="act" data-cmd="recruit" ${off}>RECRUIT COMMANDER</button>${card}</div>`;
      if (this.needGas) {
        const how = NETWORK === "testnet" ? "get free test coins for this account at <b>faucet.sui.io</b>" : "send a little SUI for the network fee to this account";
        body += `<div class="sub">We cannot pay the network fee for you right now. You can still do it: ${how}, then press the button again.<br><code>${a.address}</code></div>`;
      }
      body += `${this.yetiChoices(!!mine?.yeti)}${powers}<div class="row"><button class="close" data-cmd="signout" ${off}>Sign out${a.name ? ` (${a.name.replace(/[^A-Za-z0-9_]/g, "")})` : ""}</button></div>`;
    }
    const practice = NETWORK === "testnet" && DEPLOYMENT ? `<div class="sub">Practice network: Commanders are free here and will not carry over to the real launch.</div>` : "";
    return `${body}${practice}${this.status()}`;
  }

  bind(card: HTMLElement) {
    this.on(card, "create", () => this.signIn(true));
    this.on(card, "recover", () => this.signIn(false));
    this.on(card, "recruit", () => this.recruit());
    this.on(card, "buy", () => this.buy());
    this.on(card, "signout", () => this.signOut());
    this.on(card, "yeti", () => this.findWallets());
    this.on(card, "drop", () => this.dropYeti());
    for (const b of card.querySelectorAll<HTMLButtonElement>("[data-wallet]")) b.addEventListener("click", () => void this.useWallet(b.dataset.wallet!));
    for (const b of card.querySelectorAll<HTMLButtonElement>("[data-yeti]")) b.addEventListener("click", () => this.pick(b.dataset.yeti!));
  }
}

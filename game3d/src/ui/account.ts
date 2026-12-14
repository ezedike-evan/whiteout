// The account panel on the first screen and the map: sign in with a passkey (face, fingerprint or security key), or make
// one. Playing without an account stays open to everyone. The Sui SDK is loaded only when a button is pressed.

import { ACCOUNT_EVENT, loadAccount, saveAccount } from "../chain/config";
import { loadProfile, saveProfile } from "../map/Profile";

const chain = () => import("../chain/commanders");

const CSS = `
.wa { position:fixed; z-index:20; right:16px; width:min(272px,calc(100vw - 32px)); box-sizing:border-box; padding:12px 14px 13px;
  border-radius:12px; background:rgba(13,17,36,.86); color:#f4f8ff; font:400 19px/1.15 'Lilita One',system-ui,sans-serif; letter-spacing:.03em; }
.wa[hidden] { display:none; }
.wa p { margin:5px 0 0; font:600 13px/1.45 system-ui,sans-serif; letter-spacing:0; color:#bfd3f3; }
.wa .row { display:flex; gap:8px; margin-top:10px; }
.wa button { flex:1; padding:7px 6px; border-radius:12px; border:2px solid #ffd166; background:transparent; color:#ffd166; font:inherit; font-size:16px; cursor:pointer; transition:transform .12s, background-color .12s; white-space:nowrap; }
.wa button.main { background:#ffd166; color:#14182b; }
.wa button:hover:not(:disabled) { background:#ffd166; color:#14182b; }
.wa button.main:hover:not(:disabled) { background:#ffdd8f; }
.wa button:active:not(:disabled) { transform:scale(.97); }
.wa button:focus-visible { outline:3px solid #f4f8ff; outline-offset:2px; }
.wa button:disabled { opacity:.45; cursor:default; }
.wa code { font:600 13px/1 ui-monospace,monospace; color:#f4f8ff; }
.wa .bad { color:#ff9aa4; }
`;

export class AccountPanel {
  private readonly el = document.createElement("div");
  private busy = "";
  private error = "";
  private readonly redraw = () => this.draw();

  constructor(top: number) {
    if (!document.getElementById("wa-css")) {
      const style = document.createElement("style");
      style.id = "wa-css";
      style.textContent = CSS;
      document.head.append(style);
    }
    this.el.className = "wa";
    this.el.style.top = `${top}px`;
    // Keys and clicks here belong to the panel: Enter on a button must not also start the game.
    for (const type of ["keydown", "keyup", "click", "mousedown", "pointerdown"]) this.el.addEventListener(type, (e) => e.stopPropagation());
    window.addEventListener(ACCOUNT_EVENT, this.redraw);
    document.body.append(this.el);
    this.draw();
  }

  show(on: boolean) {
    if (this.el.hidden === on) this.el.hidden = !on;
  }

  private draw() {
    const a = loadAccount();
    const off = this.busy ? "disabled" : "";
    const note = this.busy ? `<p role="status">${this.busy}</p>` : this.error ? `<p class="bad" role="alert">${this.error}</p>` : "";
    if (a) {
      this.el.innerHTML = `Signed in <code>${a.address.slice(0, 6)}…${a.address.slice(-4)}</code>${note}<div class="row"><button data-a="out" ${off}>Sign out</button></div>`;
    } else if (!("PublicKeyCredential" in window)) {
      this.el.innerHTML = `Playing as a guest<p>This browser has no passkey support, so there is no account here. Everything else works.</p>`;
    } else {
      this.el.innerHTML = `Your account
        <p>Your face, fingerprint or security key. No password. Or just play as a guest.</p>${note}
        <div class="row"><button class="main" data-a="in" ${off}>Sign in</button><button data-a="new" ${off}>New account</button></div>`;
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("button")) b.addEventListener("click", () => this.press(b.dataset.a!));
  }

  private async press(act: string) {
    if (this.busy) return;
    this.error = "";
    if (act === "out") {
      saveAccount(null);
      // The Commander belongs to the account that just left.
      const p = loadProfile();
      p.commander = null;
      saveProfile(p);
      return;
    }
    this.busy = act === "in" ? "Follow your device's prompts. It asks twice." : "Follow your device's prompts.";
    this.draw();
    try {
      const c = await chain();
      await (act === "new" ? c.createAccount() : c.recoverAccount());
    } catch (e) {
      const err = e as Error;
      this.error = err.name === "NotAllowedError" ? "Cancelled, or your device said no. Try again when ready." : `That did not work: ${err.message}`;
    }
    this.busy = "";
    this.draw();
  }
}

// The account box: the card on the landing page, and the small panel on the title screen and the map. Sign in with a
// face, fingerprint or security key (a passkey), or make an account, then pick the name you are known by. Playing
// without one stays open to everyone. The Sui SDK is loaded only when it is needed.

import { ACCOUNT_EVENT, loadAccount, saveAccount, type Account } from "../chain/config";
import { NAME_RULE, NAME_WAIT_MS } from "../chain/nameRules";
import { loadProfile, saveProfile } from "../map/Profile";

const chain = () => import("../chain/commanders");
const names = () => import("../chain/names");
const PLAY = "?map";

const CSS = `
.wa { position:fixed; z-index:20; right:16px; width:min(272px,calc(100vw - 32px)); box-sizing:border-box; padding:12px 14px 13px;
  border-radius:12px; background:rgba(13,17,36,.86); color:#f4f8ff; font:400 19px/1.15 var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; }
.wa[hidden], body:has(.wm:not([hidden])) .wa:not(.card) { display:none; }
.wa h2 { margin:0; font:inherit; overflow-wrap:anywhere; }
.wa p { margin:5px 0 0; font:600 13px/1.45 system-ui,sans-serif; letter-spacing:0; color:#bfd3f3; }
.wa .row { display:flex; gap:8px; margin-top:10px; }
.wa button, .wa .row a { flex:1; display:inline-flex; align-items:center; justify-content:center; padding:7px 8px; border-radius:12px; border:2px solid #ffd166; background:transparent; color:#ffd166; font:inherit; font-size:16px; cursor:pointer; text-decoration:none; transition:transform .12s, background-color .12s; white-space:nowrap; }
.wa button.main, .wa .row a.main { background:#ffd166; color:#14182b; }
.wa button:hover:not(:disabled), .wa .row a:hover { background:#ffd166; color:#14182b; }
.wa button.main:hover:not(:disabled), .wa .row a.main:hover { background:#ffdd8f; }
.wa button:active:not(:disabled), .wa .row a:active { transform:scale(.97); }
.wa :focus-visible { outline:3px solid #f4f8ff; outline-offset:2px; }
.wa button:disabled { opacity:.45; cursor:default; }
.wa input { flex:1; min-width:0; padding:6px 10px; border-radius:12px; border:2px solid #bfd3f3; background:#0d1124; color:#f4f8ff; font:600 16px/1.3 system-ui,sans-serif; letter-spacing:0; }
.wa .row input + button { flex:0 0 auto; }
.wa .links { display:flex; justify-content:center; flex-wrap:wrap; gap:4px 16px; margin-top:8px; }
.wa .links:empty { display:none; }
.wa .links button, .wa .links a { flex:none; border:0; background:none; padding:2px 0; color:#f4f8ff; font:600 13px/1.4 system-ui,sans-serif; letter-spacing:0; text-decoration:underline; text-underline-offset:4px; cursor:pointer; }
.wa .links button:hover:not(:disabled), .wa .links a:hover { background:none; color:#ffd166; }
.wa .bad { color:#ff9aa4; }
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

export class AccountPanel {
  private readonly el = document.createElement("div");
  private readonly card: boolean;
  private busy = "";
  private error = "";
  /** Typing a new name. Also open by itself when an account has none, unless the player said later. */
  private renaming = false;
  private later = false;
  private draft = "";
  private looked = "";
  private readonly redraw = () => this.draw();

  /**
   * `place`: the height of a floating panel, or the element the landing page's card lives in. `under`: something a
   * floating panel must stay clear of, so it hangs below that wherever the window puts it.
   */
  constructor(place: number | HTMLElement, under?: Element) {
    if (!document.getElementById("wa-css")) {
      const style = document.createElement("style");
      style.id = "wa-css";
      style.textContent = CSS;
      document.head.prepend(style);
    }
    this.card = typeof place !== "number";
    this.el.className = this.card ? "wa card" : "wa";
    // Keys and clicks here belong to the box: Enter on a button must not also start the game.
    for (const type of ["keydown", "keyup", "click", "mousedown", "pointerdown"]) this.el.addEventListener(type, (e) => e.stopPropagation());
    window.addEventListener(ACCOUNT_EVENT, this.redraw);
    if (typeof place === "number") {
      this.el.style.top = `${place}px`;
      document.body.append(this.el);
      if (under) {
        const follow = () => {
          const r = under.getBoundingClientRect();
          if (r.height) Object.assign(this.el.style, { top: `${r.bottom + 10}px`, right: `${Math.max(0, innerWidth - r.right)}px` });
        };
        window.addEventListener("resize", () => requestAnimationFrame(follow));
        requestAnimationFrame(follow);
      }
    } else place.append(this.el);
    this.draw();
  }

  show(on: boolean) {
    if (this.el.hidden === on) this.el.hidden = !on;
  }

  /** An account kept from before names existed: ask the chain once what it is called. */
  private lookUp(a: Account) {
    if (a.name !== undefined || this.looked === a.address) return;
    this.looked = a.address;
    names()
      .then((n) => n.withName(a))
      .catch(() => {});
  }

  private draw() {
    const a = loadAccount();
    const off = this.busy ? "disabled" : "";
    let title: string;
    let text: string;
    let row = "";
    let links = "";
    let settled = false;
    let needed = false;
    if (a) {
      this.lookUp(a);
      const name = a.name && NAME_RULE.test(a.name) ? a.name : null;
      const picking = this.renaming || (a.name === null && !this.later);
      const free = !a.nameAt || Date.now() >= a.nameAt + NAME_WAIT_MS;
      const play = this.card ? `<a class="main" href="${PLAY}">Play</a>` : "";
      if (picking) {
        needed = true;
        title = name ? "Change your name" : "Pick your name";
        text = "3 to 16 letters, numbers or _. You can change it once every 30 days.";
        row = `<input name="name" maxlength="16" autocomplete="nickname" autocapitalize="off" spellcheck="false" aria-label="Your name" placeholder="Your name" value="${esc(this.draft)}" ${off}><button class="main" type="submit" ${off}>Save</button>`;
        links = `<button type="button" data-a="later" ${off}>${name ? "Cancel" : "Later"}</button>`;
      } else {
        title = name ? `Hi, ${name}` : "You're in";
        settled = !!name;
        text = name ? (free ? "Your progress follows this name." : `You can change your name again on ${dayOf(a.nameAt! + NAME_WAIT_MS)}.`) : a.name === undefined ? "Your progress follows this account." : "Pick a name so others know you.";
        const change = a.name === undefined || (name && !free) ? "" : `<button type="button" data-a="rename" ${off}>${name ? "Change name" : "Pick a name"}</button>`;
        row = play;
        links = `${change}<button type="button" data-a="out" ${off}>Sign out</button>`;
      }
    } else if (!("PublicKeyCredential" in window)) {
      title = "Playing as a guest";
      text = "This browser cannot use a face, fingerprint or security key, so there is no account here.";
      if (this.card) row = `<a class="main" href="${PLAY}">Play</a>`;
    } else {
      title = "Your account";
      text = "Your face, fingerprint or security key. No password.";
      row = `<button class="main" type="button" data-a="new" ${off}>New account</button><button type="button" data-a="in" ${off}>Sign in</button>`;
      if (this.card) links = `<a href="${PLAY}">Play as guest</a>`;
    }
    const note = this.busy ? `<p class="note" role="status">${esc(this.busy)}</p>` : !this.card && settled ? "" : `<p class="note${needed ? " keep" : ""}">${esc(text)}</p>`;
    const error = !this.busy && this.error ? `<p class="bad" role="alert">${esc(this.error)}</p>` : "";
    this.el.innerHTML = `<h2>${esc(title)}</h2>${note}<form class="row" novalidate>${row}</form><div class="links">${links}</div>${error}`;

    for (const b of this.el.querySelectorAll<HTMLButtonElement>("button[data-a]")) b.addEventListener("click", () => this.press(b.dataset.a!));
    this.el.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.save();
    });
    this.el.querySelector("input")?.addEventListener("input", (e) => (this.draft = (e.target as HTMLInputElement).value));
  }

  private press(act: string) {
    if (this.busy) return;
    this.error = "";
    if (act === "rename") {
      this.renaming = true;
      this.later = false;
      this.draft = loadAccount()?.name ?? "";
      this.draw();
      this.el.querySelector("input")?.focus();
    } else if (act === "later") {
      this.renaming = false;
      this.later = true;
      this.draw();
    } else if (act === "out") {
      this.renaming = this.later = false;
      this.draft = this.looked = "";
      saveAccount(null);
      // The Commander belongs to the account that just left.
      const p = loadProfile();
      p.commander = null;
      saveProfile(p);
    } else void this.sign(act === "new");
  }

  private async sign(fresh: boolean) {
    await this.work(fresh ? "Follow your device's prompts." : "Follow your device's prompts. It asks twice.", async () => {
      const c = await chain();
      const a = await (fresh ? c.createAccount() : c.recoverAccount());
      this.looked = a.address;
      if (fresh) saveAccount({ ...a, name: null });
      // A failed look-up is not a failed sign-in: the name is asked for again on the next visit.
      else await (await names()).withName(a).catch(() => {});
    });
  }

  private async save() {
    const a = loadAccount();
    if (!a || this.busy) return;
    const name = this.draft.trim();
    if (name === a.name) {
      this.renaming = false;
      return this.draw();
    }
    await this.work("Confirm on your device.", async () => {
      await (await names()).setName(a, name);
      this.renaming = false;
      this.draft = "";
    });
  }

  private async work(status: string, job: () => Promise<void>) {
    if (this.busy) return;
    this.error = "";
    this.busy = status;
    this.draw();
    try {
      await job();
    } catch (e) {
      const err = e as Error;
      this.error = err.name === "NotAllowedError" ? "Cancelled, or your device said no. Try again when ready." : err.message;
    }
    this.busy = "";
    this.draw();
  }
}

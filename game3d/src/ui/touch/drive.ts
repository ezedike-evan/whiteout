// The drive under two thumbs: the truck, the places to go, and the way to the world, the clan, the base and Jarvis.
// Three layouts, like the fight: a (stick, brake, camera), b (arrows and pedals), c (tap a place and it drives there).

import { I, JARVIS } from "./icons";
import { Pads, turnNote } from "./pads";
import { buzz, onTouchLayout, touchLayout } from "./phone";
import { Sheet } from "./sheet";

export interface Goal {
  id: string;
  name: string;
  about: string;
  far: string;
  color?: string;
  /** The truck is driving there, or stands there. */
  on: boolean;
}

export interface TouchDriveHost {
  /** Filled in here, read by the truck. */
  drive: { throttle: number; steer: number; handbrake: boolean };
  look(dx: number, dy: number): void;
  tap(x: number, y: number): void;
  /** Where the truck could go, nearest first. */
  goals(): Goal[];
  go(id: string): void;
  nearest(): void;
  camera(): void;
  world(): void;
  clan(): void;
  base(): void;
  jarvis(): void;
  account(): void;
  /** One line on what is going on or what to do. */
  line(): string;
  gold(): string;
  who(): string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class TouchDrive {
  private readonly pads = new Pads("tc-drive");
  private readonly sheet: Sheet;
  private built = "";
  private draw = () => {};
  private at = 0;

  constructor(private host: TouchDriveHost) {
    turnNote();
    this.sheet = new Sheet({ title: "Driving", done: { label: "Keep driving", act: () => this.sheet.show(false) } });
    onTouchLayout(() => (this.built = ""));
  }

  /** Every frame. `show` is false under the base, a card, the world map or the talk with Jarvis. */
  update(show: boolean) {
    const d = this.host.drive;
    this.pads.show(show && !this.sheet.open);
    const want = touchLayout();
    if (want !== this.built) this.build(want);
    if (!show || this.sheet.open) {
      d.throttle = d.steer = 0;
      d.handbrake = false;
      return;
    }
    if (want !== "b") {
      const { x, y } = this.pads.stick;
      // Mostly sideways is a turn: keep some gas in it, or a truck would just turn its wheels where it stands.
      d.throttle = Math.abs(y) < 0.25 && Math.abs(x) > 0.35 ? 0.55 : Math.max(-1, Math.min(1, y * 1.25));
      d.steer = x;
    }
    const now = performance.now();
    if (now - this.at < 200) return;
    this.at = now;
    this.draw();
  }

  private build(layout: string) {
    this.built = layout;
    document.documentElement.dataset.pads = layout;
    const p = this.pads;
    const h = this.host;
    const d = h.drive;
    p.clear();
    d.throttle = d.steer = 0;
    d.handbrake = false;
    p.addLook((x, y) => h.look(x, y), (x, y) => h.tap(x, y));

    let list: HTMLElement | null = null;
    if (layout === "b") {
      const side = (name: string, icon: string, left: number, steer: number) => {
        const b = p.add<HTMLButtonElement>(`<button type="button" class="k" tabindex="-1" aria-label="${name}" style="left:calc(var(--l) + ${left}px);bottom:var(--b);width:88px;height:88px;border-radius:22px">${icon}</button>`);
        p.hold(b, { down: () => (d.steer = steer), up: () => (d.steer = d.steer === steer ? 0 : d.steer) });
      };
      side("Left", I.left, 0, -1);
      side("Right", I.right, 100, 1);
      const gas = p.key("Gas", I.gas, 96, 0, 0, { main: true, down: () => (d.throttle = 1), up: () => (d.throttle = 0) });
      gas.style.height = "118px";
      gas.style.borderRadius = "24px";
      const brake = p.key("Brake, then reverse", I.brake, 78, 110, 0, { down: () => (d.throttle = -1), up: () => (d.throttle = 0) });
      brake.style.borderRadius = "22px";
      p.key("Drive to the nearest cave", I.cave, 54, 202, 0, { down: () => h.nearest() });
    } else {
      p.addStick();
      if (layout === "a") {
        p.key("Brake", I.brake, 76, 6, 6, { down: () => (d.handbrake = true), up: () => (d.handbrake = false) });
        p.key("Drive to the nearest cave", I.cave, 60, 96, 10, { down: () => h.nearest() });
        p.key("Camera", I.cam, 50, 22, 98, { down: () => h.camera() });
      } else {
        list = p.add(`<div class="go" role="group" aria-label="Drive to"></div>`);
        list.addEventListener("click", (e) => {
          const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
          if (!b) return;
          buzz(8);
          h.go(b.dataset.go!);
          this.at = 0;
        });
      }
    }

    const row = p.add(`<div class="row"><button type="button" data-a="world">World</button><button type="button" data-a="clan">Clan</button><button type="button" data-a="base">Base</button><button type="button" data-a="jarvis" class="jarvis">${JARVIS}Jarvis</button></div>`);
    const end = p.add(`<div class="row end"><button type="button" data-a="account"></button><button type="button" data-a="settings" aria-label="Controls and settings">${GEAR}</button></div>`);
    const act = (e: Event) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
      if (a === "settings") this.sheet.show(true);
      else if (a === "world" || a === "clan" || a === "base" || a === "jarvis" || a === "account") h[a]();
    };
    row.addEventListener("click", act);
    end.addEventListener("click", act);
    const who = end.firstElementChild as HTMLElement;
    const line = p.add(`<div class="next" role="status"></div>`);
    const gold = p.add(`<div class="gold"></div>`);
    let drawn = "";
    this.draw = () => {
      const set = (e: HTMLElement, t: string) => e.textContent !== t && (e.textContent = t);
      set(line, h.line());
      set(gold, h.gold());
      set(who, h.who());
      if (!list) return;
      const html = h
        .goals()
        .map((g) => `<button type="button" data-go="${esc(g.id)}" aria-pressed="${g.on}"${g.color ? ` style="--tier:${g.color}"` : ""}>${g.id === "place" ? I.shield : I.cave}<span>${esc(g.name)}<small>${esc(g.about)}</small></span><em>${g.far}</em></button>`)
        .join("");
      if (html !== drawn) list.innerHTML = drawn = html;
    };
    this.draw();
  }
}

const GEAR = `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M8 14h14M34 14h6M8 34h6M26 34h14"/><circle cx="28" cy="14" r="5"/><circle cx="20" cy="34" r="5"/></svg>`;

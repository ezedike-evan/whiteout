// Debug overlay for Jarvis (M8): a line from every archer to the enemy it last shot at, coloured by why it chose it, and a
// small panel listing each enemy with its health, the damage already on its way and how many archers are on it.
// Toggle with F3 or ?jarvis. Reads the simulation; changes nothing in it.

import * as THREE from "three";
import { LEDGE } from "../world/layout";
import type { Bowmen } from "../sim/Bowmen";

export const REASON_COLOR: Record<string, number> = { KILL: 0xff4d5e, WEAK: 0xffd166, THREAT: 0xff7a3d, CLOSE: 0x7fe3ff, closest: 0xf4f8ff };
const REASON_CSS = (r: string) => "#" + (REASON_COLOR[r] ?? 0xffffff).toString(16).padStart(6, "0");
const MAX = 64;

export class JarvisOverlay {
  readonly group = new THREE.Group();
  on = false;
  private pos = new Float32Array(MAX * 6);
  private col = new Float32Array(MAX * 6);
  private geo = new THREE.BufferGeometry();
  private lines: THREE.LineSegments;
  private panel: HTMLDivElement;
  private panelAt = 0;
  private _c = new THREE.Color();

  constructor(root: HTMLElement) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.lines = new THREE.LineSegments(this.geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthTest: false, fog: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 999;
    this.group.add(this.lines);
    this.group.visible = false;
    this.panel = document.createElement("div");
    this.panel.style.cssText = "position:absolute;left:12px;bottom:44px;font:12px/1.35 ui-monospace,Menlo,monospace;color:#f4f8ff;background:rgba(13,17,36,.78);padding:8px 10px;border-radius:8px;pointer-events:none;display:none;white-space:pre;z-index:30";
    root.appendChild(this.panel);
  }

  toggle(on = !this.on) {
    this.on = on;
    this.group.visible = on;
    this.panel.style.display = on ? "block" : "none";
  }

  update(b: Bowmen<any>, now: number) {
    if (!this.on) return;
    let n = 0;
    for (const m of b.men) {
      const t = m.last;
      if (!t || !t.targetable || t.hp <= 0 || n >= MAX) continue;
      const i = n * 6;
      this.pos[i] = m.slot.x;
      this.pos[i + 1] = m.slot.y + LEDGE.eye;
      this.pos[i + 2] = m.slot.z;
      this.pos[i + 3] = t.x;
      this.pos[i + 4] = 0.7;
      this.pos[i + 5] = t.z;
      this._c.setHex(REASON_COLOR[m.lastReason] ?? 0xffffff);
      this.col.set([this._c.r, this._c.g, this._c.b, this._c.r, this._c.g, this._c.b], i);
      n++;
    }
    this.geo.setDrawRange(0, n * 2);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    if (now - this.panelAt < 0.2) return;
    this.panelAt = now;
    const rows: string[] = [`JARVIS · ${b.count} archers · ${b.shots} shots · ${b.hits} hits`];
    const live = new Map<unknown, { on: number; why: Record<string, number> }>();
    for (const m of b.men) {
      if (!m.last) continue;
      const r = live.get(m.last) ?? { on: 0, why: {} };
      r.on++;
      r.why[m.lastReason] = (r.why[m.lastReason] ?? 0) + 1;
      live.set(m.last, r);
    }
    for (const t of b.world.targets()) {
      if (!t.targetable || t.hp <= 0) continue;
      const r = live.get(t);
      const why = r ? Object.entries(r.why).map(([k, v]) => `<span style="color:${REASON_CSS(k)}">${k}×${v}</span>`).join(" ") : "";
      rows.push(`${String((t as any).kind ?? "?").padEnd(6)} ${String(Math.ceil(t.hp)).padStart(4)}/${(t as any).maxHp ?? "?"}  in flight ${String(Math.round(b.pending(t))).padStart(3)}  ${why}`);
    }
    this.panel.innerHTML = rows.join("\n");
  }

  dispose() {
    this.geo.dispose();
    (this.lines.material as THREE.Material).dispose();
    this.panel.remove();
  }
}

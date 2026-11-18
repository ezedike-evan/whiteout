// Small DOM helpers for the overlay.
//
// update() runs every frame on a weak CPU, so nothing here touches the DOM unless a value really
// changed: each writer remembers what it wrote last. Values are quantized (opacity to 8 bits,
// positions to 0.1 px) so that a still picture costs no writes and no strings at all.

const SVG_NS = "http://www.w3.org/2000/svg";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

type Styled = HTMLElement | SVGElement;

/** Create an element, give it a class and optional text, and append it to `parent`. */
export function el<K extends keyof HTMLElementTagNameMap>(parent: Node | null, tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

function svgEl<K extends keyof SVGElementTagNameMap>(parent: Node, tag: K, cls = ""): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  if (cls) e.setAttribute("class", cls);
  // Keep runs of spaces (the controls hint is spaced with three).
  if (tag === "text") e.setAttributeNS(XML_NS, "xml:space", "preserve");
  parent.appendChild(e);
  return e;
}

/** Outlined text: `box` is what gets moved, scaled and faded; `text` holds the characters. */
export interface Label {
  box: SVGSVGElement;
  text: SVGTextElement;
}

/**
 * Outlined text (see "Text" in ui.css): a tiny <svg> that sits on the text's origin point and holds
 * one <text>. It is SVG because only there the outline can have round joins, like the 2D game's
 * canvas text; the stroke of HTML text draws spikes on sharp corners ("4", "k").
 * `cls` takes the text's own class plus the origin: t-c / t-r (center, right), t-m / t-b (middle, bottom).
 */
export function label(parent: Node, cls: string, str = ""): Label {
  const box = svgEl(parent, "svg", `wo-t ${cls}`);
  const text = svgEl(box, "text");
  if (str) text.textContent = str;
  return { box, text };
}

/** Outlined text that moves or scales: `box` is a plain element around the <svg>, and takes the transform. */
export interface PopLabel {
  box: HTMLElement;
  text: SVGTextElement;
}

/**
 * Outlined text that is moved or scaled while the game runs. The transform must not go on the <svg>:
 * the browser lays SVG text out again every time its own <svg> is transformed (measured at about
 * 1 ms a time on the target laptop while it was busy). A plain box around it needs no layout.
 * `cls` places the box on the text's origin point; `origin` is t-c / t-r / t-m / t-b as for label().
 */
export function popLabel(parent: Node, cls: string, origin: string, str = ""): PopLabel {
  const box = el(parent, "div", `wo-pop ${cls}`);
  return { box, text: label(box, origin, str).text };
}

/** Phaser's Back.easeOut (overshoot 1.70158): every pop in the 2D game uses it. */
export function backOut(v: number): number {
  const t = v - 1;
  return t * t * (2.70158 * t + 1.70158) + 1;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Opacity strings for the 256 values a screen can show, built once. */
const OPACITY: string[] = [];
for (let i = 0; i <= 255; i++) OPACITY.push(String(Math.round((i / 255) * 1000) / 1000));

/** Opacity writer. At 0 the element is also taken out of painting (visibility), so it costs nothing. */
export class Fade {
  private q = -1;
  private readonly style: CSSStyleDeclaration;
  constructor(e: Styled) {
    this.style = e.style;
  }
  set(a: number): void {
    const q = a >= 1 ? 255 : a > 0 ? (a * 255 + 0.5) | 0 : 0;
    if (q === this.q) return;
    // "" (not "visible") so a hidden parent still hides this element.
    if (q === 0) this.style.visibility = "hidden";
    else if (this.q <= 0) this.style.visibility = "";
    this.style.opacity = OPACITY[q];
    this.q = q;
  }
}

/** Text writer. Pass constant strings, or guard the call so no string is built for an unchanged value. */
export class Txt {
  private last: string;
  private readonly node: Text;
  constructor(parent: Node, s = "") {
    this.last = s;
    this.node = document.createTextNode(s);
    parent.appendChild(this.node);
  }
  set(s: string): void {
    if (s === this.last) return;
    this.last = s;
    this.node.data = s;
  }
}

/** Number writer: the string is made only when the number changes. */
export class Num {
  private last = NaN;
  private readonly node: Text;
  constructor(parent: Node) {
    this.node = document.createTextNode("");
    parent.appendChild(this.node);
  }
  set(n: number): void {
    if (n === this.last) return;
    this.last = n;
    this.node.data = String(n);
  }
}

/** Class toggle. */
export class Cls {
  private on = false;
  private readonly list: DOMTokenList;
  private readonly name: string;
  constructor(e: Element, name: string) {
    this.list = e.classList;
    this.name = name;
  }
  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.list.toggle(this.name, on);
  }
}

/** display: none toggle. */
export class Show {
  private on: boolean;
  private readonly style: CSSStyleDeclaration;
  constructor(e: Styled, on: boolean) {
    this.style = e.style;
    this.on = on;
    this.style.display = on ? "" : "none";
  }
  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.style.display = on ? "" : "none";
  }
}

/**
 * Writes scale(s) in steps of 0.001. The element scales around its transform-origin.
 * `unit` is multiplied in: art drawn at 2x uses unit 0.5 (see "Sharpness" in ui.css).
 */
export class Scale {
  private q = -1;
  private readonly style: CSSStyleDeclaration;
  private readonly unit: number;
  constructor(e: Styled, unit = 1) {
    this.style = e.style;
    this.unit = unit;
  }
  set(s: number): void {
    const q = Math.round(s * this.unit * 1000);
    if (q === this.q) return;
    this.q = q;
    this.style.transform = `scale(${q / 1000})`;
  }
}

/**
 * Places a point-sized element at a screen point, with a scale and a rotation around that point.
 * `unit` is multiplied into the scale: art drawn at 2x uses unit 0.5 (see "Sharpness" in ui.css).
 */
export class Anchor {
  private x = NaN;
  private y = NaN;
  private s = NaN;
  private r = NaN;
  private readonly style: CSSStyleDeclaration;
  private readonly unit: number;
  constructor(e: Styled, unit: number) {
    this.style = e.style;
    this.unit = unit;
  }
  set(x: number, y: number, scale: number, rot: number): void {
    const qx = Math.round(x * 10);
    const qy = Math.round(y * 10);
    const qs = Math.round(scale * this.unit * 1000);
    const qr = Math.round(rot * 500);
    if (qx === this.x && qy === this.y && qs === this.s && qr === this.r) return;
    this.x = qx;
    this.y = qy;
    this.s = qs;
    this.r = qr;
    this.style.transform =
      qr === 0 ? `translate3d(${qx / 10}px,${qy / 10}px,0) scale(${qs / 1000})` : `translate3d(${qx / 10}px,${qy / 10}px,0) rotate(${qr / 500}rad) scale(${qs / 1000})`;
  }
}

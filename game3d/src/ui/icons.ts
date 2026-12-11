// Inline SVG for the overlay. No image files: everything is markup.
//
// The two head icons are the LOFI_HEAD and CUB_HEAD drawings of the 2D game (game/src/art/svgs.ts),
// copied unchanged, with the same crop boxes the 2D HUD used for its "lofi_head" / "cub_head" textures.

import { CSS } from "../config";

const INK = CSS.ink;
const SNOW = CSS.snow;
const BLUE = CSS.lofiBlue;
const BLUE_DK = "#3a6fb0";
const GOLD = CSS.gold;
const EMBER = CSS.ember;

const art = (viewBox: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" aria-hidden="true">` +
  `<g stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;

/** 92 x 78 art units (2D texture "lofi_head"). */
export const LOFI_HEAD = art(
  "14 0 92 78",
  `<path d="M60 6 L70 12 L82 10 L86 20 L96 26 L94 38 L100 48 L92 58 L94 66 L80 70 L60 72 L40 70 L26 66 L28 58 L20 48 L26 38 L24 26 L34 20 L38 10 L50 12 Z" fill="${SNOW}"/>
  <path d="M40 30 Q60 22 80 30 Q87 46 80 58 Q60 66 40 58 Q33 46 40 30 Z" fill="${BLUE}"/>
  <ellipse cx="51" cy="41" rx="7.5" ry="6.5" fill="${SNOW}" stroke-width="3"/>
  <ellipse cx="69" cy="41" rx="7.5" ry="6.5" fill="${SNOW}" stroke-width="3"/>
  <circle cx="52" cy="43" r="2.8" fill="${INK}" stroke="none"/>
  <circle cx="70" cy="43" r="2.8" fill="${INK}" stroke="none"/>
  <path d="M43.5 41 A7.5 6.5 0 0 1 58.5 41 Z" fill="${BLUE}" stroke-width="3"/>
  <path d="M61.5 41 A7.5 6.5 0 0 1 76.5 41 Z" fill="${BLUE}" stroke-width="3"/>
  <path d="M45 52 Q60 47 75 52 Q60 60 45 52 Z" fill="${BLUE_DK}" stroke-width="3"/>`,
);

/** 72 x 64 art units (2D texture "cub_head"). */
export const CUB_HEAD = art(
  "6 0 72 64",
  `<path d="M22 46 Q42 54 62 46 L64 55 Q42 63 20 55 Z" fill="${GOLD}" stroke-width="4"/>
  <path d="M42 4 L50 10 L60 8 L62 18 L72 24 L68 34 L74 42 L62 48 L42 50 L22 48 L10 42 L16 34 L12 24 L22 18 L24 8 L34 10 Z" fill="${SNOW}"/>
  <path d="M26 22 Q42 16 58 22 Q62 33 58 41 Q42 47 26 41 Q22 33 26 22 Z" fill="${BLUE}"/>
  <ellipse cx="35" cy="30" rx="6" ry="7" fill="${SNOW}" stroke-width="3"/>
  <ellipse cx="49" cy="30" rx="6" ry="7" fill="${SNOW}" stroke-width="3"/>
  <circle cx="36" cy="31" r="3.4" fill="${INK}" stroke="none"/>
  <circle cx="50" cy="31" r="3.4" fill="${INK}" stroke="none"/>
  <circle cx="37.2" cy="29.6" r="1.2" fill="#ffffff" stroke="none"/>
  <circle cx="51.2" cy="29.6" r="1.2" fill="#ffffff" stroke="none"/>
  <path d="M37 39 Q42 43 47 39" fill="none" stroke-width="3"/>`,
);

/**
 * Threat arrow: a chunky ember chevron pointing right (+x), 40 x 40 units, centered on 0,0.
 * The ink outline is painted under the fill so the chevron keeps its full width.
 */
export const CHEVRON =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 40 40" aria-hidden="true">` +
  `<path d="M-11 -14 L-2 -14 L12 0 L-2 14 L-11 14 L3 0 Z" fill="${EMBER}" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round" paint-order="stroke"/></svg>`;

/** Lock-on reticle: four gold brackets on a 28-unit circle (66 units across with the outline), centered on 0,0. */
const BRACKETS = "M26.63 8.65 A28 28 0 0 1 8.65 26.63 M-8.65 26.63 A28 28 0 0 1 -26.63 8.65 M-26.63 -8.65 A28 28 0 0 1 -8.65 -26.63 M8.65 -26.63 A28 28 0 0 1 26.63 -8.65";
export const RETICLE =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-36 -36 72 72" aria-hidden="true"><g fill="none" stroke-linecap="round">` +
  `<path d="${BRACKETS}" stroke="${INK}" stroke-width="10"/><path d="${BRACKETS}" stroke="${GOLD}" stroke-width="5"/></g></svg>`;

/** Focus marker of the pause menu: a small gold wedge pointing right. */
export const WEDGE =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 20" aria-hidden="true">` +
  `<path d="M4 3 L14 10 L4 17 Z" fill="${GOLD}" stroke="${INK}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/></svg>`;

/** P2's head (2-player mode): the same drawing in P2's berry trim. */
export const LOFI_HEAD_P2 = LOFI_HEAD.replaceAll(BLUE, CSS.lofiPink).replaceAll(BLUE_DK, "#b0447a");

/** P2's lock-on reticle: P2's color instead of gold. */
export const RETICLE_P2 = RETICLE.replaceAll(GOLD, CSS.lofiPink);

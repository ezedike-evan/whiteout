// Jarvis, the targeting brain of the archers (M8). A pure function of the fight: no clock, no randomness, no
// three.js. For each archer that is ready to shoot it scores every enemy and picks the best:
//
//   KILL    this arrow (with what is already on its way) can finish the enemy: it takes the threat off Lofi at once
//   WEAK    the more of its health is gone, the closer it is to dying
//   THREAT  the harder it hits (the top damage dealer first)
//   CLOSE   near Lofi: it is the one about to hurt
//
// and never shoots an enemy that arrows in the air already kill (no overkill), so a volley spreads over the field
// instead of piling into one target. This is the seat the language-model agent takes later: it only has to return a
// Choice, and the scoring here stays as its fallback and as the thing to beat.

import type { Vec } from "../core/math";
import { BOWMEN, type Bowman, type Bowmen, type BowTarget, type Choice, type Targeter } from "./Bowmen";

/** An enemy as Jarvis sees it. */
export interface JarvisTarget extends BowTarget {
  kind: string;
  maxHp: number;
}

/** How hard each kind hits in one blow (HP). Anything else counts as DEFAULT_THREAT. */
export const THREAT: Record<string, number> = { imp: 12, archer: 10, brute: 22, bomber: 20, boss: 30 };
export const DEFAULT_THREAT = 12;

export const JARVIS = {
  /** Score weights. */
  kill: 1.0,
  weak: 0.9,
  threat: 0.8,
  close: 0.6,
  /** Far shots take longer and are easier to miss: a small penalty per meter. */
  far: 0.004,
  /** An enemy within this distance of Lofi counts as close (m). */
  closeRange: 12,
  /** The biggest hit in THREAT, for scaling. */
  maxThreat: 30,
} as const;

export interface Scored<T> {
  target: T;
  score: number;
  reason: string;
  /** Health still to take off after the arrows already on their way (never below 0). */
  left: number;
}

/**
 * Score one enemy for one archer. `pending` is the damage already on its way to it, `dmg` this archer's arrow.
 * Returns null when the enemy is not worth an arrow: out of reach, dead, or already as good as dead.
 */
export function scoreTarget(t: JarvisTarget, from: Vec, focus: Vec | null, pending: number, dmg: number): Scored<JarvisTarget> | null {
  if (!t.targetable || t.hp <= 0) return null;
  const dist = Math.hypot(t.x - from.x, t.z - from.z);
  if (dist > BOWMEN.range) return null;
  const left = t.hp - pending;
  // No overkill: arrows in the air already finish it.
  if (left <= 0) return null;
  const J = JARVIS;
  const kill = dmg >= left ? 1 : 0;
  const weak = 1 - left / t.maxHp;
  const threat = (THREAT[t.kind] ?? DEFAULT_THREAT) / J.maxThreat;
  const dl = focus ? Math.hypot(t.x - focus.x, t.z - focus.z) : J.closeRange;
  const close = 1 - Math.min(1, dl / J.closeRange);
  const parts: [string, number][] = [
    ["KILL", J.kill * kill],
    ["WEAK", J.weak * weak],
    ["THREAT", J.threat * threat],
    ["CLOSE", J.close * close],
  ];
  const score = parts.reduce((s, p) => s + p[1], 0) - J.far * dist;
  // The reason is the biggest part of the score.
  let top = parts[0];
  for (const p of parts) if (p[1] > top[1]) top = p;
  return { target: t, score, reason: top[0], left };
}

/**
 * Rank everyone for one archer, best first. Ties go to the earlier enemy in the list, so the same fight
 * always gives the same order.
 */
export function rank(targets: readonly JarvisTarget[], from: Vec, focus: Vec | null, pending: (t: JarvisTarget) => number, dmg: number): Scored<JarvisTarget>[] {
  const out: Scored<JarvisTarget>[] = [];
  for (const t of targets) {
    const s = scoreTarget(t, from, focus, pending(t), dmg);
    if (s) out.push(s);
  }
  // Array.prototype.sort is stable.
  return out.sort((a, b) => b.score - a.score);
}

/** The targeter archers use: Jarvis. */
export const jarvis: Targeter<any> = (b: Bowman<any>, targets: readonly JarvisTarget[], focus: Vec | null, bm: Bowmen<any>): Choice<any> | null => {
  const r = rank(targets, b.slot, focus, (t) => bm.pending(t), bm.damage);
  if (!r.length) return null;
  const best = r[0];
  return { target: best.target, reason: best.reason, score: best.score };
};

// What troops cost and are called, for the cards. The contract has the real numbers (base.move `default_units`); these
// are the same, shown to the player before they pay.

import { CATS, type Kind } from "./catalogue";

/** Gold, cash and seconds for one of each warrior kind (0 to 12). */
export const WARRIOR_COST: [gold: number, cash: number, seconds: number][] = [
  [6, 0, 18], [8, 0, 24], [20, 5, 60], [14, 0, 40], [12, 2, 36], [10, 0, 30], [18, 4, 50], [9, 0, 28], [15, 3, 45], [8, 0, 24], [25, 8, 70], [10, 2, 30], [50, 20, 120],
];
export const WORKER_COST: [number, number, number] = [5, 0, 12];

/** What a warrior kind does, in a line. */
export const WARRIOR_NOTE = [
  "Ranged. Watches from the towers.",
  "Holds the gate and draws fire.",
  "Heavy and slow. Hits hardest.",
  "Long range, big damage.",
  "Fast raider. Goes round the wall.",
  "Heals the garrison.",
  "Breaks the palisade.",
  "Defends boats and shores.",
  "Blasts a way in.",
  "Lays traps on the road.",
  "A banner the troops rally to.",
  "Looks for weak spots.",
  "Rare. Worth four.",
];

/** What the three roles at a kind of place do: the first two gather, the third raises the place's quality. */
export const ROLE_NOTE = ["gathers", "gathers", "makes the place cleaner and richer"];

export const rolesAt = (k: Kind) => CATS[k].workers;

/** Gold for an upgrade from `level` and the second resource it needs: 50 and 10 times the level squared. */
export const upgradeCost = (level: number) => ({ gold: 50 * level * level, other: 10 * level * level });

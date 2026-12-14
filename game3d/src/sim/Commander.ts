// What a Yeti Commander does for you. A Commander has one of four powers (the number stored on chain); each changes one
// rule of the game. Pure data and functions, like the rest of sim/.

export interface Buffs {
  damageMul: number;
  cooldownMul: number;
  lootMul: number;
  lossMul: number;
}

const NONE: Buffs = { damageMul: 1, cooldownMul: 1, lootMul: 1, lossMul: 1 };

/** Index = the contract's power number. */
export const POWERS: { name: string; does: string; buffs: Partial<Buffs> }[] = [
  { name: "Marksman", does: "Arrows hit 25% harder.", buffs: { damageMul: 1.25 } },
  { name: "Quickdraw", does: "Archers wait 20% less between shots.", buffs: { cooldownMul: 0.8 } },
  { name: "Quartermaster", does: "Caves give 25% more loot.", buffs: { lootMul: 1.25 } },
  { name: "Medic", does: "Half as many soldiers are lost.", buffs: { lossMul: 0.5 } },
];

export const buffsOf = (power: number | null | undefined): Buffs => ({ ...NONE, ...(power == null ? {} : POWERS[power]?.buffs) });

// Which model class draws which actor. The game only talks to this file.

import type { BossView, CubView, EnemyKind, EnemyView, PlayerView } from "../../sim/views";
import { ArcherModel } from "./archer";
import { BruteModel } from "./brute";
import { CinderModel } from "./cinder";
import { CubModel } from "./cub";
import { FpArmsModel } from "./fparms";
import { ImpModel } from "./imp";
import { LOFI_P1, LOFI_P2, LofiModel } from "./lofi";
import { RimejawModel } from "./rimejaw";
import type { Model } from "./types";

export interface ModelSet {
  /** `player` 1 = P2's look (2-player mode). */
  lofi(player?: number): Model<PlayerView>;
  cub(): Model<CubView>;
  /** Lofi's arms in first-person. Its root is parented to the camera. */
  fpArms(): Model<PlayerView> | null;
  enemy(kind: Exclude<EnemyKind, "boss">): Model<EnemyView>;
  boss(): Model<BossView>;
}

export const MODELS: ModelSet = {
  lofi: (player = 0) => new LofiModel(player === 1 ? LOFI_P2 : LOFI_P1),
  cub: () => new CubModel(),
  fpArms: () => new FpArmsModel(),
  enemy: (kind) => {
    if (kind === "imp") return new ImpModel();
    if (kind === "archer") return new ArcherModel();
    if (kind === "brute") return new BruteModel();
    return new CinderModel(); // the walking coal bomb (its blast ring is drawn with the telegraphs)
  },
  boss: () => new RimejawModel(),
};

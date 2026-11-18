// Which model class draws which actor. The game only talks to this file.

import type { BossView, CubView, EnemyKind, EnemyView, PlayerView } from "../../sim/views";
import { ArcherModel } from "./archer";
import { BruteModel } from "./brute";
import { CubModel } from "./cub";
import { FpArmsModel } from "./fparms";
import { ImpModel } from "./imp";
import { LofiModel } from "./lofi";
import { RimejawModel } from "./rimejaw";
import type { Model } from "./types";

export interface ModelSet {
  lofi(): Model<PlayerView>;
  cub(): Model<CubView>;
  /** Lofi's arms in first-person. Its root is parented to the camera. */
  fpArms(): Model<PlayerView> | null;
  enemy(kind: Exclude<EnemyKind, "boss">): Model<EnemyView>;
  boss(): Model<BossView>;
}

export const MODELS: ModelSet = {
  lofi: () => new LofiModel(),
  cub: () => new CubModel(),
  fpArms: () => new FpArmsModel(),
  enemy: (kind) => (kind === "imp" ? new ImpModel() : kind === "archer" ? new ArcherModel() : new BruteModel()),
  boss: () => new RimejawModel(),
};

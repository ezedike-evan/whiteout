// Keeps one model per simulated actor: creates them when actors appear, places them at the
// interpolated position every frame, lets them pose themselves, and drops them when actors go.

import * as THREE from "three";
import { Boss } from "../sim/Boss";
import type { Enemy } from "../sim/Enemy";
import type { BossView, CubView, EnemyView, PlayerView } from "../sim/views";
import type { Arena } from "../world/Arena";
import { MODELS, type ModelSet } from "./models";
import { placeModel, type Model } from "./models/types";

/** RIMEJAW's leap is drawn higher than it is simulated, so it really leaves the view. */
const BOSS_LEAP_SCALE = 1.6;

interface Foe {
  model: Model<EnemyView> | Model<BossView>;
  boss: boolean;
}

export class Entities {
  readonly group = new THREE.Group();
  private lofi: Model<PlayerView>;
  /** P2's Lofi (2-player mode), made the first time it is needed. */
  private lofi2: Model<PlayerView> | null = null;
  private cub: Model<CubView>;
  private arms: Model<PlayerView> | null;
  private foes = new Map<Enemy, Foe>();

  constructor(
    camera: THREE.Camera,
    private models: ModelSet = MODELS,
  ) {
    this.lofi = models.lofi();
    this.cub = models.cub();
    this.arms = models.fpArms();
    this.group.add(this.lofi.root, this.cub.root);
    if (this.arms) {
      this.arms.root.visible = false;
      camera.add(this.arms.root);
    }
  }

  /**
   * Build one of everything and compile its shaders now, so the first imp or the boss does not
   * cause a hitch when it appears mid-fight.
   */
  prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const temp: Array<Model<EnemyView> | Model<BossView>> = [this.models.enemy("imp"), this.models.enemy("archer"), this.models.enemy("brute"), this.models.enemy("bomber"), this.models.boss()];
    for (const t of temp) this.group.add(t.root);
    const armsWere = this.arms?.root.visible ?? false;
    if (this.arms) this.arms.root.visible = true;
    renderer.compile(scene, camera);
    if (this.arms) this.arms.root.visible = armsWere;
    for (const t of temp) {
      this.group.remove(t.root);
      t.dispose();
    }
  }

  /**
   * @param alpha     interpolation between the last two simulation steps (0..1)
   * @param dt        seconds for model animation (slowed by slow-mo, 0 in hit-stop / pause)
   * @param time      running animation clock
   * @param hideLofi  do not draw Lofi's body (first-person, or the camera is inside them)
   * @param showArms  draw the first-person arms
   */
  sync(arena: Arena, alpha: number, dt: number, time: number, hideLofi: boolean, showArms: boolean) {
    const p = arena.player;
    placeModel(this.lofi.root, p.renderX(alpha), p.renderY(alpha), p.renderZ(alpha), p.renderHeading(alpha));
    this.lofi.root.visible = !hideLofi;
    this.lofi.update(p, dt, time);
    const p2 = arena.players[1];
    if (p2) {
      if (!this.lofi2) {
        this.lofi2 = this.models.lofi(1);
        this.group.add(this.lofi2.root);
      }
      this.lofi2.root.visible = true;
      placeModel(this.lofi2.root, p2.renderX(alpha), p2.renderY(alpha), p2.renderZ(alpha), p2.renderHeading(alpha));
      this.lofi2.update(p2, dt, time);
    } else if (this.lofi2) this.lofi2.root.visible = false;
    if (this.arms) {
      this.arms.root.visible = showArms;
      if (showArms) this.arms.update(p, dt, time);
    }

    const c = arena.cub;
    placeModel(this.cub.root, c.renderX(alpha), c.renderY(alpha), c.renderZ(alpha), c.renderHeading(alpha));
    this.cub.update(c, dt, time);

    for (const e of arena.enemies) {
      let foe = this.foes.get(e);
      if (!foe) {
        const boss = e instanceof Boss;
        foe = { model: boss ? this.models.boss() : this.models.enemy(e.kind as Exclude<typeof e.kind, "boss">), boss };
        this.foes.set(e, foe);
        this.group.add(foe.model.root);
      }
      const lift = e.renderY(alpha) * (foe.boss ? BOSS_LEAP_SCALE : 1);
      placeModel(foe.model.root, e.renderX(alpha), lift, e.renderZ(alpha), e.renderHeading(alpha));
      if (foe.boss) (foe.model as Model<BossView>).update(e as Boss, dt, time);
      else (foe.model as Model<EnemyView>).update(e, dt, time);
    }
    if (this.foes.size > arena.enemies.length) {
      for (const [e, foe] of this.foes) {
        if (arena.enemies.includes(e)) continue;
        this.group.remove(foe.model.root);
        foe.model.dispose();
        this.foes.delete(e);
      }
    }
  }

  dispose() {
    for (const foe of this.foes.values()) foe.model.dispose();
    this.foes.clear();
    this.lofi.dispose();
    this.lofi2?.dispose();
    this.cub.dispose();
    this.arms?.dispose();
  }
}

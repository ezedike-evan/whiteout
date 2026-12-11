// The visible half of core/Fx.ts: bursts, shockwave rings, slash crescents, after-images, ice
// spikes, flying shards. Everything is pooled and instanced; nothing here allocates per frame.

import * as THREE from "three";
import { COLOR, m, SHARD_LIFT } from "../config";
import type { At, BurstKind, FxSink, LabelHandle } from "../core/Fx";
import { backOut, cubicOut, lerp } from "../core/math";
import type { WorldLabels } from "../ui/contract";
import { ICEFALL, type Icicle, type Shard } from "../world/Arena";
import type { Decals } from "./Decals";
import { Particles } from "./Particles";
import { G, InstancedProp, mergeParts, OUTLINE, outlineMat } from "./toon";

interface RingFx {
  x: number;
  z: number;
  radius: number;
  color: number;
  t: number;
  dur: number;
  width: number;
}
interface SlashFx {
  x: number;
  y: number;
  z: number;
  angle: number;
  scale: number;
  flip: boolean;
  t: number;
}
interface GhostFx {
  x: number;
  y: number;
  z: number;
  color: number;
  size: number;
  t: number;
}
interface SpikeFx {
  x: number;
  z: number;
  yaw: number;
  t: number;
}

const SLASH_TIME = 0.15;
const GHOST_TIME = 0.22;
const SPIKE_RISE = 0.09;
const SPIKE_HOLD = 0.6;
const SPIKE_FADE = 0.26;
const MAX_SPIKES = 48;
const MAX_SHARDS = 48;
const MAX_ICICLES = ICEFALL.max;
const NO_LABEL: LabelHandle = { remove() {} };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

export class FxRender implements FxSink {
  readonly group = new THREE.Group();
  readonly particles = new Particles();
  /** Floating text lives in the HTML overlay. Set once the overlay exists. */
  labels: WorldLabels | null = null;

  private rings: RingFx[] = [];
  private slashes: SlashFx[] = [];
  private ghosts: GhostFx[] = [];
  private spikes: SpikeFx[] = [];
  private spikeProp: InstancedProp;
  private shardFill: THREE.InstancedMesh;
  private shardHull: THREE.InstancedMesh;
  private icicleProp: InstancedProp;

  constructor() {
    // Falling icicle: a long crystal hanging point down, with two shorter ones fused to its side.
    this.icicleProp = new InstancedProp(
      [
        // Deep blue so it reads against the pale ice of the pass, with a snow cap where it broke off.
        { geo: G.cone(0.36, 2.2, 6), color: COLOR.iceDeep, pos: [0, -1.1, 0], rot: [Math.PI, 0, 0], flat: true },
        { geo: G.cone(0.2, 1.1, 5), color: COLOR.iceArt, pos: [0.27, -0.5, 0.06], rot: [Math.PI, 0, 0.2], flat: true },
        { geo: G.cone(0.17, 0.9, 5), color: COLOR.ice, pos: [-0.24, -0.42, -0.1], rot: [Math.PI, 0, -0.22], flat: true },
        { geo: G.cyl(0.42, 0.36, 0.22, 6), color: COLOR.snow, pos: [0, 0.08, 0], flat: true },
      ],
      MAX_ICICLES,
      { outline: OUTLINE.character },
    );
    // Ice spike cluster, like the 2D `spike` art: a tall middle crystal with two shorter ones.
    this.spikeProp = new InstancedProp(
      [
        { geo: G.cone(0.21, 1.5, 6), color: COLOR.iceArt, pos: [0, 0.75, 0], flat: true },
        { geo: G.cone(0.17, 0.92, 6), color: COLOR.snow, pos: [-0.3, 0.46, 0.08], rot: [0, 0, 0.13], flat: true },
        { geo: G.cone(0.18, 1.1, 6), color: COLOR.iceArt, pos: [0.31, 0.55, -0.06], rot: [0, 0, -0.15], flat: true },
        { geo: G.cone(0.12, 0.6, 5), color: COLOR.ice, pos: [0.03, 0.3, 0.3], rot: [0.22, 0, 0], flat: true },
      ],
      MAX_SPIKES,
      { outline: OUTLINE.character },
    );

    // Shard: a stretched crystal that flies point first along +X. Ember when it is the enemy's,
    // snow-white once Lofi has parried it (instance color).
    const shard = mergeParts([{ geo: G.octa(1), color: 0xffffff, scale: [0.33, 0.1, 0.15], flat: true }]);
    this.shardFill = new THREE.InstancedMesh(shard.fill, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_SHARDS);
    this.shardFill.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardFill.setColorAt(0, _c.set(0xffffff));
    this.shardFill.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.shardHull = new THREE.InstancedMesh(shard.hull!, outlineMat(OUTLINE.character), MAX_SHARDS);
    this.shardHull.instanceMatrix = this.shardFill.instanceMatrix;
    this.shardFill.frustumCulled = this.shardHull.frustumCulled = false;
    this.shardFill.count = this.shardHull.count = 0;

    this.group.add(this.particles.group, this.spikeProp.group, this.shardFill, this.shardHull, this.icicleProp.group);
  }

  // ------------------------------------------------------------ FxSink

  burst(kind: BurstKind, x: number, y: number, z: number, n: number) {
    this.particles.burst(kind, x, y, z, n);
  }

  ring(x: number, z: number, radius: number, color: number, seconds: number, width: number) {
    this.rings.push({ x, z, radius, color, t: 0, dur: Math.max(0.01, seconds), width });
  }

  slash(x: number, y: number, z: number, angle: number, scale: number, flip: boolean) {
    this.slashes.push({ x, y, z, angle, scale, flip, t: 0 });
  }

  ghost(x: number, y: number, z: number, color: number, size: number) {
    this.ghosts.push({ x, y, z, color, size, t: 0 });
  }

  spike(x: number, z: number) {
    if (this.spikes.length >= MAX_SPIKES) this.spikes.shift();
    this.spikes.push({ x, z, yaw: Math.random() * Math.PI * 2, t: 0 });
  }

  number(at: At, value: number, big: boolean, color: string) {
    this.labels?.number(at, value, big, color);
  }

  say(at: At | (() => At), text: string, color: string, ms: number, size?: number): LabelHandle {
    return this.labels?.say(at, text, color, ms, size) ?? NO_LABEL;
  }

  clear() {
    this.rings.length = this.slashes.length = this.ghosts.length = this.spikes.length = 0;
    this.particles.clear();
    this.spikeProp.count = 0;
    this.shardFill.count = this.shardHull.count = 0;
    this.labels?.clear();
  }

  // ------------------------------------------------------------ per frame

  /**
   * Advance the effects by `dt` real seconds and draw the flat ones into `decals` (call between
   * decals.begin() and decals.end(), after the telegraphs).
   */
  update(dt: number, decals: Decals, camera: THREE.Camera) {
    this.particles.update(dt, camera, decals);

    // Shockwave rings: grow with a cubic ease-out, thin out and fade (2D Fx.ring).
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      // One eased value drives size, width and alpha, as in 2D (Cubic.easeOut).
      const e = cubicOut(k);
      decals.ring(r.x, r.z, r.radius * e, m(r.width * (1 - e) + 1.5) * 1.7, r.color, 1 - e);
    }

    // Slash crescents: fade over 150 ms while growing 1.25x (2D Fx.slash).
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.t += dt;
      const k = s.t / SLASH_TIME;
      if (k >= 1) {
        this.slashes.splice(i, 1);
        continue;
      }
      const grow = 1 + 0.25 * (1 - (1 - k) * (1 - k));
      const radius = 1.05 * s.scale * grow;
      // The sim hands over a point in front of the attacker; the arc is centered a bit behind it.
      const cx = s.x - Math.cos(s.angle) * 0.45 * s.scale;
      const cz = s.z - Math.sin(s.angle) * 0.45 * s.scale;
      const roll = s.flip ? -0.42 : 0.42;
      const a = (1 - k) * (1 - k); // Quad.easeOut on alpha, as in 2D
      decals.crescent(cx, s.y, cz, radius * 1.05, s.angle, 1.12, 0.46, 0.22, roll, COLOR.ice, a * 0.9);
      decals.crescent(cx, s.y + 0.01, cz, radius, s.angle, 1.05, 0.34, 0.22, roll, 0xffffff, a);
    }

    // After-images (2D Fx.ghost): alpha 0.55 to 0 over 220 ms.
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt;
      const k = g.t / GHOST_TIME;
      if (k >= 1) {
        this.ghosts.splice(i, 1);
        continue;
      }
      decals.orb(g.x, g.y, g.z, g.size * 0.5 * (1 + 0.2 * k), g.color, 0.55 * (1 - k));
    }

    // Ice spikes: pop up in 90 ms with overshoot, stand, then sink away.
    let n = 0;
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.t += dt;
      if (s.t >= SPIKE_HOLD + SPIKE_FADE) {
        this.spikes.splice(i, 1);
        continue;
      }
      let sy: number;
      let sxz = 1;
      if (s.t < SPIKE_RISE) sy = lerp(0.05, 1, backOut(s.t / SPIKE_RISE));
      else if (s.t < SPIKE_HOLD) sy = 1;
      else {
        const k = (s.t - SPIKE_HOLD) / SPIKE_FADE;
        sy = lerp(1, 0.3, k);
        sxz = 1 - k;
      }
      _q.setFromAxisAngle(_up, s.yaw);
      _m.compose(_p.set(s.x, 0, s.z), _q, _s.set(sxz, sy, sxz));
      this.spikeProp.setAt(n++, _m);
    }
    this.spikeProp.count = n;
    if (n) this.spikeProp.commit();
  }

  /** Draw the flying shards at their interpolated positions. */
  drawShards(shards: Shard[], alpha: number) {
    const n = Math.min(shards.length, MAX_SHARDS);
    for (let i = 0; i < n; i++) {
      const sh = shards[i];
      _q.setFromAxisAngle(_up, -Math.atan2(sh.vz, sh.vx));
      _m.compose(_p.set(lerp(sh.px, sh.x, alpha), SHARD_LIFT, lerp(sh.pz, sh.z, alpha)), _q, _s.set(1, 1, 1));
      this.shardFill.setMatrixAt(i, _m);
      this.shardFill.setColorAt(i, _c.setHex(sh.owner === "enemy" ? COLOR.ember : COLOR.snow));
    }
    this.shardFill.count = this.shardHull.count = n;
    this.shardFill.visible = this.shardHull.visible = n > 0;
    if (n) {
      this.shardFill.instanceMatrix.needsUpdate = true;
      this.shardFill.instanceColor!.needsUpdate = true;
    }
  }

  /** Icicles: hanging high while their shadow grows, then dropping point first in the last moment. */
  drawIcicles(icicles: Icicle[]) {
    const n = Math.min(icicles.length, MAX_ICICLES);
    for (let i = 0; i < n; i++) {
      const ic = icicles[i];
      const fallStart = ic.dur - ICEFALL.fall;
      const k = ic.t <= fallStart ? 0 : Math.min(1, (ic.t - fallStart) / ICEFALL.fall);
      // Gravity-like: slow off the top, fast into the ground. A little sway while it hangs.
      const y = ICEFALL.height * (1 - k * k) + (k === 0 ? 0.15 * Math.sin(ic.t * 9 + i) : 0);
      _q.setFromAxisAngle(_up, i * 1.7);
      const grow = Math.min(1, ic.t / 0.2);
      _m.compose(_p.set(ic.x, y + 2.2, ic.z), _q, _s.set(grow, grow, grow));
      this.icicleProp.setAt(i, _m);
    }
    this.icicleProp.count = n;
    if (n) this.icicleProp.commit();
  }

  dispose() {
    this.icicleProp.dispose();
    this.particles.dispose();
    this.spikeProp.dispose();
    this.shardFill.geometry.dispose();
    this.shardHull.geometry.dispose();
  }
}

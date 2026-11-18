// Burst particles as instanced camera-facing shapes: two draw calls for every burst in the game.
// Port of the four Phaser emitters in game/src/core/Fx.ts (snow, ice bits, ember bits, dust).

import * as THREE from "three";
import { COLOR, m } from "../config";
import type { BurstKind } from "../core/Fx";
import type { Decals } from "./Decals";

interface Spec {
  /** 0 = round flake, 1 = diamond bit, 2 = soft dust puff that fades (drawn through the decal batch). */
  shape: 0 | 1 | 2;
  speed: [number, number];
  life: [number, number];
  /** Radius at birth and at death, meters. */
  size: [number, number];
  gravity: number;
  colors: number[];
  /** How far above the horizon particles launch (radians). */
  lift: [number, number];
}

// Numbers from the 2D emitters: speeds and gravity in px / 64, sizes from the 10 px flake and 12 px bit.
const SPECS: Record<BurstKind, Spec> = {
  snow: { shape: 0, speed: [m(120), m(420)], life: [0.3, 0.65], size: [m(6.5), 0], gravity: m(380), colors: [COLOR.snow, 0xdfe9f7], lift: [0.15, 1.3] },
  ice: { shape: 1, speed: [m(160), m(520)], life: [0.28, 0.56], size: [m(7.2), m(1.2)], gravity: m(700), colors: [COLOR.ice, COLOR.snow, COLOR.iceDeep], lift: [0.2, 1.35] },
  ember: { shape: 1, speed: [m(140), m(460)], life: [0.3, 0.7], size: [m(6.6), 0], gravity: m(500), colors: [COLOR.curse, COLOR.ember, 0x3b3f66], lift: [0.2, 1.35] },
  puff: { shape: 2, speed: [m(30), m(110)], life: [0.25, 0.45], size: [m(4.5), 0], gravity: 0, colors: [COLOR.snow], lift: [0, 0.5] },
  // 3D only: the pieces a cursed body breaks into.
  chunk: { shape: 1, speed: [m(170), m(600)], life: [0.55, 1.15], size: [0.3, 0.06], gravity: m(760), colors: [COLOR.curse, COLOR.curseHi, COLOR.curse, COLOR.iceArt, COLOR.ember], lift: [0.3, 1.4] },
};

const MAX = 420;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _z = new THREE.Vector3(0, 0, 1);

export class Particles {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[];
  // Struct of arrays; `life <= 0` means the slot is free.
  private px = new Float32Array(MAX);
  private py = new Float32Array(MAX);
  private pz = new Float32Array(MAX);
  private vx = new Float32Array(MAX);
  private vy = new Float32Array(MAX);
  private vz = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private s0 = new Float32Array(MAX);
  private s1 = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private rot = new Float32Array(MAX);
  private shape = new Uint8Array(MAX);
  private col = new Float32Array(MAX * 3);
  private next = 0;
  private alive = 0;
  private counts = [0, 0];

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flake = new THREE.CircleGeometry(1, 8);
    const bit = new THREE.CircleGeometry(1, 4);
    this.meshes = [flake, bit].map((geo) => {
      const mesh = new THREE.InstancedMesh(geo, mat, MAX);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, _c.set(0xffffff));
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    });
  }

  burst(kind: BurstKind, x: number, y: number, z: number, n: number) {
    const sp = SPECS[kind];
    for (let i = 0; i < n; i++) {
      const j = this.next;
      this.next = (this.next + 1) % MAX;
      const a = Math.random() * Math.PI * 2;
      const el = sp.lift[0] + Math.random() * (sp.lift[1] - sp.lift[0]);
      const v = sp.speed[0] + Math.random() * (sp.speed[1] - sp.speed[0]);
      this.px[j] = x;
      this.py[j] = Math.max(0.03, y);
      this.pz[j] = z;
      this.vx[j] = Math.cos(a) * Math.cos(el) * v;
      this.vy[j] = Math.sin(el) * v;
      this.vz[j] = Math.sin(a) * Math.cos(el) * v;
      this.life[j] = this.span[j] = sp.life[0] + Math.random() * (sp.life[1] - sp.life[0]);
      this.s0[j] = sp.size[0];
      this.s1[j] = sp.size[1];
      this.grav[j] = sp.gravity;
      this.rot[j] = Math.random() * Math.PI * 2;
      this.shape[j] = sp.shape;
      _c.setHex(sp.colors[Math.floor(Math.random() * sp.colors.length)]);
      this.col[j * 3] = _c.r;
      this.col[j * 3 + 1] = _c.g;
      this.col[j * 3 + 2] = _c.b;
    }
    this.alive = Math.min(MAX, this.alive + n);
  }

  clear() {
    this.life.fill(0);
    this.alive = 0;
    for (const mesh of this.meshes) mesh.count = 0;
  }

  /**
   * Advance and draw. `dt` is real seconds: the 2D particles did not freeze in hit-stop either.
   * Dust puffs go into `decals` (call between its begin() and end()).
   */
  update(dt: number, camera: THREE.Camera, decals: Decals) {
    if (this.alive === 0) {
      for (const mesh of this.meshes) if (mesh.count) mesh.count = 0;
      return;
    }
    const n = this.counts;
    n[0] = n[1] = 0;
    let live = 0;
    for (let j = 0; j < MAX; j++) {
      if (this.life[j] <= 0) continue;
      this.life[j] -= dt;
      if (this.life[j] <= 0) continue;
      live++;
      this.vy[j] -= this.grav[j] * dt;
      this.px[j] += this.vx[j] * dt;
      this.py[j] += this.vy[j] * dt;
      this.pz[j] += this.vz[j] * dt;
      if (this.py[j] < 0.03) {
        // Landed: skid a little and stay on the snow.
        this.py[j] = 0.03;
        this.vy[j] = 0;
        this.vx[j] *= 0.8;
        this.vz[j] *= 0.8;
      }
      const k = 1 - this.life[j] / this.span[j];
      const size = this.s0[j] + (this.s1[j] - this.s0[j]) * k;
      if (size <= 0.001) continue;
      const sh = this.shape[j];
      if (sh === 2) {
        // Dust: alpha 0.8 -> 0 while it shrinks, as the 2D emitter did.
        decals.orb(this.px[j], this.py[j] + size, this.pz[j], size * 1.6, COLOR.snow, 0.8 * (1 - k), 0.55);
        continue;
      }
      const mesh = this.meshes[sh];
      _q.copy(camera.quaternion);
      if (sh === 1) _q.multiply(_spin.setFromAxisAngle(_z, this.rot[j]));
      _m.compose(_p.set(this.px[j], this.py[j], this.pz[j]), _q, _s.set(size, size, size));
      const i = n[sh]++;
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c.setRGB(this.col[j * 3], this.col[j * 3 + 1], this.col[j * 3 + 2]));
    }
    this.alive = live;
    for (let sh = 0; sh < 2; sh++) {
      const mesh = this.meshes[sh];
      mesh.count = n[sh];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of this.meshes) mesh.geometry.dispose();
    (this.meshes[0].material as THREE.Material).dispose();
  }
}

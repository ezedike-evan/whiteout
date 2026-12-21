// Fire, smoke and lamplight: the base is alive. Flames are cones, smoke is puffs of one shared sphere that fade to the haze colour (no
// transparency to sort), lamp glows are flat additive discs on the snow, sparks are tiny octahedra.

import * as THREE from "three";
import { G, staticMesh } from "../../render/toon";
import { FIRE } from "./layout";

/** What the scenes need to know about the land: how high the snow is at a spot. */
export interface Ground {
  gy: (x: number, z: number) => number;
}
/** The haze colour of the map (same as MapView's fog), which the smoke fades into. */
const HAZE = 0x6a73ad;

export interface Source { x: number; y: number; z: number; rate: number }
export interface Spot { x: number; y: number; z: number; r: number; warm?: boolean }

export class Fx {
  readonly group = new THREE.Group();
  private flames: THREE.Mesh[] = [];
  private fireGlow: THREE.Mesh;
  private puffs: THREE.InstancedMesh;
  private glows: THREE.InstancedMesh;
  private sources: Source[] = [];
  private mm = new THREE.Matrix4();
  private col = new THREE.Color();
  private hazeC = new THREE.Color(HAZE);
  private white = new THREE.Color(0xf4f8ff);
  private embers: THREE.InstancedMesh;
  private hearth: THREE.Group;
  private hearthFlames: THREE.Mesh[] = [];

  constructor(private world: Ground) {
    const g = this.group;
    const gy = world.gy;
    const { x, z } = FIRE;
    const y = gy(x, z);
    // The fire pit: a ring of stones, three logs, five flames.
    const ring: { geo: THREE.BufferGeometry; color: number; pos: [number, number, number]; flat: boolean }[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      ring.push({ geo: G.ico(0.3, 0), color: i % 2 ? 0x6c78a8 : 0x8a96c4, pos: [Math.cos(a) * 0.95, 0.15, Math.sin(a) * 0.95], flat: true });
    }
    for (const t of [0.3, 1.9, -0.9]) ring.push({ geo: G.cyl(0.13, 0.13, 1.2, 7), color: 0x5a3b33, pos: [Math.cos(t) * 0.2, 0.22, Math.sin(t) * 0.2], flat: false } as never);
    const pit = staticMesh(ring as never);
    pit.position.set(x, y, z);
    g.add(pit);
    for (const [color, r, h, dx, dz] of [[0xff7a3d, 0.34, 1.2, -0.25, 0], [0xff7a3d, 0.3, 1.0, 0.32, 0.06], [0xff9a4a, 0.36, 1.5, 0.02, -0.12], [0xffd166, 0.24, 0.95, -0.04, 0.2], [0xfff1c4, 0.13, 0.55, 0.03, 0.32]] as const) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6).translate(0, h / 2, 0), new THREE.MeshBasicMaterial({ color }));
      f.position.set(x + dx, y + 0.22, z + dz);
      this.flames.push(f);
      g.add(f);
    }
    const disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    this.fireGlow = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0.2, depthWrite: false }));
    this.fireGlow.position.set(x, y + 0.06, z);
    g.add(this.fireGlow);

    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 120);
    this.puffs.frustumCulled = false;
    this.puffs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(120 * 3), 3);
    g.add(this.puffs);
    this.glows = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0.14, depthWrite: false }), 64);
    this.glows.frustumCulled = false;
    g.add(this.glows);
    this.embers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xffb35c }), 14);
    this.embers.frustumCulled = false;
    g.add(this.embers);
    // The tavern's hearth: three little flames, placed by the surface once it knows where the hearth is.
    this.hearth = new THREE.Group();
    for (const [color, r, h, dx] of [[0xff7a3d, 0.26, 0.9, -0.3], [0xff9a4a, 0.3, 1.1, 0.05], [0xffd166, 0.2, 0.75, 0.34]] as const) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6).translate(0, h / 2, 0), new THREE.MeshBasicMaterial({ color }));
      f.position.set(dx, 0, 0);
      this.hearthFlames.push(f);
      this.hearth.add(f);
    }
    g.add(this.hearth);
  }

  setHearth(x: number, y: number, z: number, yaw: number) {
    this.hearth.position.set(x, y, z);
    this.hearth.rotation.y = yaw;
  }

  refresh(sources: Source[], spots: Spot[]) {
    this.sources = sources;
    const n = Math.min(64, spots.length);
    for (let i = 0; i < n; i++) {
      const s = spots[i];
      this.glows.setMatrixAt(i, this.mm.compose(new THREE.Vector3(s.x, s.y + 0.05, s.z), new THREE.Quaternion(), new THREE.Vector3(s.r, 1, s.r)));
    }
    this.glows.count = n;
    this.glows.instanceMatrix.needsUpdate = true;
  }

  update(clock: number) {
    this.flames.forEach((f, i) => f.scale.set(1 + Math.sin(clock * 11 + i * 2) * 0.12, 1 + Math.sin(clock * 8 + i) * 0.22 + Math.sin(clock * 17 + i * 3) * 0.1, 1));
    this.hearthFlames.forEach((f, i) => f.scale.set(1 + Math.sin(clock * 12 + i * 2) * 0.12, 1 + Math.sin(clock * 9 + i) * 0.22 + Math.sin(clock * 19 + i * 3) * 0.1, 1));
    this.fireGlow.scale.setScalar(4.4 + Math.sin(clock * 9) * 0.3 + Math.sin(clock * 5.3) * 0.2);
    (this.glows.material as THREE.MeshBasicMaterial).opacity = 0.14 + Math.sin(clock * 3.1) * 0.02;
    // Smoke: each source breathes out a puff every few tenths of a second; a puff lives three seconds.
    const LIFE = 3.4;
    const per = 120 / Math.max(1, this.sources.length);
    let n = 0;
    this.sources.forEach((s, si) => {
      const count = Math.min(per, Math.floor(26 * s.rate));
      for (let i = 0; i < count; i++) {
        if (n >= 120) return;
        const age = (clock * 1.0 + (i / count) * LIFE + si * 0.7) % LIFE;
        const k = age / LIFE;
        const wind = 0.62;
        const x = s.x + Math.cos(wind) * k * 3.2 + Math.sin(i * 3.1 + si) * 0.25 * k;
        const y = s.y + k * 4.2;
        const z = s.z + Math.sin(wind) * k * 1.4 + Math.cos(i * 2.3) * 0.25 * k;
        const sc = (si === 0 ? 0.45 : 0.55) + k * 1.1;
        this.puffs.setMatrixAt(n, this.mm.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc)));
        this.col.copy(this.white).lerp(this.hazeC, Math.pow(k, 0.8) * 0.95);
        this.puffs.setColorAt(n, this.col);
        n++;
      }
    });
    this.puffs.count = n;
    this.puffs.instanceMatrix.needsUpdate = true;
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
    const f = FIRE;
    const y0 = this.world.gy(f.x, f.z) + 0.8;
    for (let i = 0; i < 14; i++) {
      const k = (clock * 0.55 + i / 14) % 1;
      this.embers.setMatrixAt(i, this.mm.compose(new THREE.Vector3(f.x + Math.sin(i * 5 + clock) * 0.5 * k, y0 + k * 3.2, f.z + Math.cos(i * 3 + clock * 0.7) * 0.5 * k), new THREE.Quaternion(), new THREE.Vector3().setScalar(1 - k)));
    }
    this.embers.instanceMatrix.needsUpdate = true;
  }
}

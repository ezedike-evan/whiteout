// What is beyond the walls: the dusk-to-night sky (one dome with the stars baked into it) and the
// far mountains (one unlit mesh with the haze painted into its vertex colors).
//
// Neither uses the scene fog: the sky ignores it by definition, and the mountains stand past the
// fog's far distance, where the fog would flatten them into one color. Their haze is baked instead.

import * as THREE from "three";
import { SKY } from "../config";
import { CINE } from "../render/look";
import { createCineSky } from "./cine-sky";
import { seeded } from "./level-geo";
import { CENTER } from "./layout";

const DEG = Math.PI / 180;

/** Ground direction of the key light (stage.ts puts it at (-9, 14, 11)): the afterglow sits there. */
const SUN = { x: -9 / Math.hypot(9, 11), z: 11 / Math.hypot(9, 11) };
/** Direction to the key light, for the cel shading baked into the far mountains. */
const LIGHT = new THREE.Vector3(-9, 14, 11).normalize();

type Stop = readonly [number, number];

function ramp(stops: readonly Stop[], x: number): number {
  if (x <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const a = stops[i - 1];
      const b = stops[i];
      return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
  }
  return stops[stops.length - 1][1];
}

const chan = (hex: number, i: number) => ((hex >> (16 - 8 * i)) & 255) / 255;

/** Night side of the sky by elevation (degrees): how far along fog -> horizon -> mid -> top. */
const SKY_T: readonly Stop[] = [
  [-1.5, 0],
  [3, 1],
  [26, 2],
  [90, 3],
];
/** How much of the dusk glow shows by elevation, at the sun's bearing. */
const GLOW_W: readonly Stop[] = [
  [-1.5, 0],
  [1, 0.55],
  [4, 0.92],
  [8, 0.8],
  [13, 0.58],
  [20, 0.34],
  [30, 0.14],
  [44, 0],
];
const SKY_COLORS = [SKY.fog, SKY.horizon, SKY.mid, SKY.top];

/** Sky color (sRGB 0..1) for a unit direction. Written into `out`. */
function skyColor(dx: number, dy: number, dz: number, out: number[]): number[] {
  const elev = Math.asin(Math.max(-1, Math.min(1, dy))) / DEG;
  const t = ramp(SKY_T, elev);
  const i = Math.min(2, Math.floor(t));
  let f = t - i;
  // Ease the upper sky so the horizon band stays low and the zenith goes properly dark.
  if (i >= 1) f = Math.pow(f, 0.8);
  const h = Math.hypot(dx, dz) || 1;
  const toSun = (dx / h) * SUN.x + (dz / h) * SUN.z;
  const side = 0.13 + 0.87 * Math.pow(Math.max(0, toSun * 0.5 + 0.5), 2.4);
  const glow = ramp(GLOW_W, elev) * side;
  for (let c = 0; c < 3; c++) {
    const cool = chan(SKY_COLORS[i], c) + (chan(SKY_COLORS[i + 1], c) - chan(SKY_COLORS[i], c)) * f;
    out[c] = cool + (chan(SKY.glow, c) - cool) * glow;
  }
  return out;
}

export interface Sky {
  mesh: THREE.Mesh;
  setTime(t: number): void;
  dispose(): void;
}

export function createSky(): Sky {
  if (CINE) return createCineSky();
  const ELEV = [-90, -8, -1.5, 1, 4, 8, 13, 20, 30, 44, 60, 76, 90];
  const SEG = 20;
  const pos: number[] = [];
  const col: number[] = [];
  const sky: number[] = [];
  const tw: number[] = [];
  const idx: number[] = [];
  const c = [0, 0, 0];

  for (const e of ELEV) {
    for (let s = 0; s <= SEG; s++) {
      const az = (s / SEG) * Math.PI * 2;
      const ce = Math.cos(e * DEG);
      const dx = Math.sin(az) * ce;
      const dy = Math.sin(e * DEG);
      const dz = -Math.cos(az) * ce;
      skyColor(dx, dy, dz, c);
      pos.push(dx, dy, dz);
      col.push(c[0], c[1], c[2]);
      sky.push(c[0], c[1], c[2]);
      tw.push(0);
    }
  }
  for (let r = 0; r + 1 < ELEV.length; r++) {
    for (let s = 0; s < SEG; s++) {
      const a = r * (SEG + 1) + s;
      const b = a + SEG + 1;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }

  // Stars: small diamonds drawn after the dome in the same draw call. Fewer and dimmer in the glow.
  const rnd = seeded(77);
  const d = new THREE.Vector3();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const STAR_TINTS = [0xf4f8ff, 0xf4f8ff, 0xbfe6ff, 0xdfe6ff, 0xffe9c9];
  let made = 0;
  for (let i = 0; i < 400 && made < 150; i++) {
    const az = rnd() * Math.PI * 2;
    const sinE = Math.sin(12 * DEG) + rnd() * (0.995 - Math.sin(12 * DEG));
    const cosE = Math.sqrt(1 - sinE * sinE);
    d.set(Math.sin(az) * cosE, sinE, -Math.cos(az) * cosE);
    skyColor(d.x, d.y, d.z, c);
    // Skip stars where the sky is bright (the afterglow would wash them out).
    const lum = c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2;
    if (lum > 0.3 + rnd() * 0.12) continue;
    const big = Math.pow(rnd(), 3);
    const size = 0.0013 + big * 0.0034;
    const strength = (0.5 + rnd() * 0.5) * (1 - Math.max(0, lum - 0.12) * 2.2);
    const tint = STAR_TINTS[Math.floor(rnd() * STAR_TINTS.length)];
    const phase = 0.05 + rnd() * 0.95;
    t1.crossVectors(d, up).normalize();
    t2.crossVectors(d, t1).normalize();
    const base = pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const u = k === 0 ? size : k === 2 ? -size : 0;
      const v = k === 1 ? size : k === 3 ? -size : 0;
      pos.push(d.x + t1.x * u + t2.x * v, d.y + t1.y * u + t2.y * v, d.z + t1.z * u + t2.z * v);
      for (let ch = 0; ch < 3; ch++) col.push(c[ch] + (chan(tint, ch) - c[ch]) * strength);
      sky.push(c[0], c[1], c[2]);
      tw.push(phase);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    made++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSky", new THREE.Float32BufferAttribute(sky, 3));
  geo.setAttribute("aTw", new THREE.Float32BufferAttribute(tw, 1));
  geo.setIndex(idx);

  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aSky;
      attribute float aTw;
      uniform float uTime;
      varying vec3 vColor;
      void main() {
        // Stars breathe a little; the dome itself (aTw = 0) never changes.
        float tw = aTw > 0.0 ? 0.5 + 0.5 * sin( uTime * ( 0.8 + fract( aTw * 7.31 ) * 2.4 ) + aTw * 31.0 ) : 0.0;
        vColor = mix( aColor, aSky, tw * 0.7 );
        // Rotation only: the sky is infinitely far away, and it sits exactly on the far plane.
        vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        // The colors are authored in sRGB and written as they are. A pinch of noise hides banding.
        float n = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        gl_FragColor = vec4( vColor + ( n - 0.5 ) / 255.0, 1.0 );
      }`,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = "level-sky";
  return {
    mesh,
    setTime(t: number) {
      uTime.value = t;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------- far mountains

interface PeakDef {
  /** Bearing from the arena center in degrees: 0 = north (behind the gate), 90 = east. */
  at: number;
  /** Distance of the summit from the arena center, base radius and height, in meters. */
  d: number;
  r: number;
  h: number;
  /** Corners of the base (default 8). */
  n?: number;
  /** Where the snow starts, as a fraction of the height (default 0.42). */
  snow?: number;
  /** Add a lower second summit on its flank (the big ones: a ridge instead of a cone). */
  spur?: boolean;
}

// Nothing here rises within about 44 m of the arena center, so a title-screen orbit has room.
const PEAKS: PeakDef[] = [
  // The mountain the gate is cut into, and its shoulders.
  { at: 4, d: 96, r: 52, h: 82, n: 9, snow: 0.36, spur: true },
  { at: -24, d: 86, r: 33, h: 50, spur: true },
  { at: 31, d: 90, r: 35, h: 57, spur: true },
  { at: -6, d: 62, r: 17, h: 19, n: 7, snow: 0.55 },
  { at: 16, d: 64, r: 16, h: 17, n: 7, snow: 0.55 },
  // East and west walls of the pass.
  { at: 60, d: 94, r: 30, h: 40, spur: true },
  { at: 91, d: 98, r: 33, h: 47, spur: true },
  { at: 122, d: 102, r: 28, h: 34 },
  { at: 268, d: 96, r: 33, h: 45, spur: true },
  { at: 298, d: 92, r: 30, h: 42 },
  { at: 324, d: 90, r: 30, h: 47, spur: true },
  // South: lower, with gaps, so the afterglow shows between them.
  { at: 150, d: 114, r: 30, h: 30, spur: true },
  { at: 176, d: 126, r: 30, h: 25 },
  { at: 203, d: 120, r: 26, h: 23 },
  { at: 236, d: 118, r: 28, h: 26, spur: true },
  // A farther, hazier row in the gaps.
  { at: 44, d: 138, r: 34, h: 52, n: 7 },
  { at: 76, d: 142, r: 30, h: 44, n: 7 },
  { at: 107, d: 146, r: 32, h: 46, n: 7 },
  { at: 136, d: 150, r: 34, h: 40, n: 7 },
  { at: 163, d: 156, r: 32, h: 37, n: 7 },
  { at: 190, d: 158, r: 30, h: 33, n: 7 },
  { at: 219, d: 156, r: 30, h: 30, n: 7 },
  { at: 250, d: 150, r: 34, h: 42, n: 7 },
  { at: 283, d: 144, r: 32, h: 50, n: 7 },
  { at: 311, d: 140, r: 32, h: 54, n: 7 },
  { at: 343, d: 150, r: 36, h: 60, n: 7 },
  // Foothills just past the cliffs (low: a camera can fly over them).
  { at: 47, d: 52, r: 13, h: 10, n: 6, snow: 0.5 },
  { at: 74, d: 58, r: 14, h: 12, n: 6, snow: 0.5 },
  { at: 104, d: 56, r: 12, h: 9, n: 6, snow: 0.5 },
  { at: 133, d: 54, r: 11, h: 7, n: 6, snow: 0.55 },
  { at: 228, d: 55, r: 11, h: 7, n: 6, snow: 0.55 },
  { at: 256, d: 57, r: 13, h: 10, n: 6, snow: 0.5 },
  { at: 286, d: 56, r: 14, h: 12, n: 6, snow: 0.5 },
  { at: 313, d: 52, r: 13, h: 11, n: 6, snow: 0.5 },
];

/**
 * Baked palette (sRGB): rock and snow in three cel steps (facing the key light, grazing it, turned
 * away), before the haze. Dusk blues: the rock stays near the sky's own darkness, the snow lifts off it.
 */
const FAR = {
  rock: [0x29325f, 0x384277, 0x47518b],
  snow: [0x6d83c6, 0x9db0e2, 0xc8d5f5],
} as const;

export interface Backdrop {
  mesh: THREE.Mesh;
  dispose(): void;
}

export function createBackdrop(): Backdrop {
  const rnd = seeded(4242);
  const pos: number[] = [];
  const col: number[] = [];
  const cTmp = new THREE.Color();
  const cFog = new THREE.Color(SKY.fog);
  const cHaze = new THREE.Color();
  const cGlow = new THREE.Color(SKY.glow);
  const cHorizon = new THREE.Color(SKY.horizon);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();

  /** One triangle with baked cel shading, snow line, haze and a fade into the fog at the foot. */
  const tri = (p0: number[], p1: number[], p2: number[], h: number, snowLine: number, dist: number, steepRock: boolean) => {
    a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    n.crossVectors(a, b).normalize();
    const cy = (p0[1] + p1[1] + p2[1]) / 3;
    const facing = n.dot(LIGHT);
    const step = facing > 0.3 ? 2 : facing > -0.05 ? 1 : 0;
    const snowy = cy > h * snowLine && !(steepRock && n.y < 0.58);
    cTmp.setHex((snowy ? FAR.snow : FAR.rock)[step]);
    cTmp.multiplyScalar(0.94 + rnd() * 0.12);
    // Last light on the snow that faces the sunset.
    const toSun = n.x * SUN.x + n.z * SUN.z;
    if (snowy && step === 2 && toSun > 0.15) cTmp.lerp(cGlow, 0.24 * toSun);
    // Haze: the near mountains sink toward the fog, the farthest toward the horizon band. Bluer
    // and flatter with distance.
    cHaze.copy(cFog).lerp(cHorizon, Math.min(0.6, Math.max(0, (dist - 80) / 100)));
    cTmp.lerp(cHaze, Math.min(0.66, 0.14 + Math.max(0, dist - 55) / 190));
    for (const p of [p0, p1, p2]) {
      const k = Math.min(1, Math.max(0, p[1] / (h * 0.3)));
      const f = k * k * (3 - 2 * k);
      pos.push(p[0], p[1], p[2]);
      col.push(cFog.r + (cTmp.r - cFog.r) * f, cFog.g + (cTmp.g - cFog.g) * f, cFog.b + (cTmp.b - cFog.b) * f);
    }
  };

  /** One mountain: three rings that crowd toward an off-center summit. */
  const peak = (cx: number, cz: number, r: number, h: number, count: number, snowLine: number, dist: number) => {
    const start = rnd() * Math.PI * 2;
    const ox = (rnd() - 0.5) * r * 0.36;
    const oz = (rnd() - 0.5) * r * 0.36;
    const angles: number[] = [];
    for (let i = 0; i < count; i++) angles.push(start + ((i + (rnd() - 0.5) * 0.5) / count) * Math.PI * 2);
    const levels = [
      { y: -0.6, r: 1, shift: 0, wob: 0.14, jag: 0 },
      { y: h * 0.36, r: 0.6, shift: 0.45, wob: 0.24, jag: 0.08 },
      { y: h * 0.7, r: 0.27, shift: 0.85, wob: 0.3, jag: 0.07 },
    ];
    const rings: number[][][] = levels.map((lv) =>
      angles.map((t) => {
        const rr = r * lv.r * (1 + (rnd() - 0.5) * 2 * lv.wob);
        return [cx + ox * lv.shift + Math.cos(t) * rr, lv.y + (rnd() - 0.5) * 2 * lv.jag * h, cz + oz * lv.shift + Math.sin(t) * rr];
      }),
    );
    const apex = [cx + ox, h, cz + oz];
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const steep = rnd() < 0.45;
        tri(rings[k][i], rings[k + 1][i], rings[k + 1][j], h, snowLine, dist, steep);
        tri(rings[k][i], rings[k + 1][j], rings[k][j], h, snowLine, dist, steep);
      }
    }
    const top = rings[rings.length - 1];
    for (let i = 0; i < count; i++) tri(apex, top[(i + 1) % count], top[i], h, snowLine, dist, false);
  };

  for (const def of PEAKS) {
    const ang = def.at * DEG;
    const cx = CENTER.x + Math.sin(ang) * def.d;
    const cz = CENTER.z - Math.cos(ang) * def.d;
    peak(cx, cz, def.r, def.h, def.n ?? 8, def.snow ?? 0.42, def.d);
    if (def.spur) {
      // Sideways along the ring (so it shows beside the main summit, not behind it).
      const side = rnd() < 0.5 ? -1 : 1;
      const sa = ang + side * (Math.PI / 2 + (rnd() - 0.5) * 0.7);
      const sd = def.r * (0.55 + rnd() * 0.2);
      peak(cx + Math.sin(sa) * sd, cz - Math.cos(sa) * sd, def.r * 0.56, def.h * (0.5 + rnd() * 0.17), 6, (def.snow ?? 0.42) + 0.1, def.d);
    }
  }

  // The plain the mountains stand on: flat fog color, just under the snowfield.
  const far = 420;
  const y = -0.08;
  const quad = [
    [CENTER.x - far, y, CENTER.z - far],
    [CENTER.x - far, y, CENTER.z + far],
    [CENTER.x + far, y, CENTER.z + far],
    [CENTER.x + far, y, CENTER.z - far],
  ];
  for (const i of [0, 1, 2, 0, 2, 3]) {
    pos.push(quad[i][0], quad[i][1], quad[i][2]);
    col.push(cFog.r, cFog.g, cFog.b);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = "level-backdrop";
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

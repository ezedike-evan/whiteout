// The snowfield: one flat quad at y = 0 with a texture painted in code (the 3D version of the 2D
// game's makeFloor()). Unlit, so the colors below are exactly what reaches the screen (before fog).
//
// Readability rule: the playfield is a MID-TONE dusk blue. White Lofi, near-black enemies and the
// ember telegraph decals all have to pop against it, so no warm tones and no busy detail here.
//
// The soft parts (wide clouds of lighter and darker snow, contact shadows) are computed as a small
// float image and stretched over the texture. Canvas gradients are not used for them: the browser
// dithers gradients with a regular pattern, which shows as a grid when the ground is magnified at
// the player's feet. (Filling the 2048 x 1024 texture pixel by pixel in JS was tried and cost over
// a second of start-up; the stretch is done by the canvas instead.)

import * as THREE from "three";
import { SKY } from "../config";
import { css, outside, rgba, seeded } from "./level-geo";
import { CINE } from "../render/look";
import { toonMat } from "../render/toon";
import { BOSS_SPAWN, BOUNDS, CUB_START, GATE, PILLARS, PLAYER_START, RIM } from "./layout";

/** Playfield palette (sRGB). */
const C = {
  base: 0x4c5d97,
  hi: 0x596ca6,
  lo: 0x44548c,
  sheen: 0x5d70a8,
  crack: 0x3a497f,
  glint: 0x7d93cc,
  shade: 0x2f3c72,
  drift1: 0x6176b3,
  drift2: 0x7489c6,
  drift3: 0x8a9fd6,
  /** Ground under the rim banks (outside the playfield). */
  rim: 0x93a7dd,
} as const;

/** Meters of painted ground outside BOUNDS: the rim plus a strip that hides under the cliffs. */
const PAD = RIM.band + 2;
const X0 = BOUNDS.minX - PAD;
const X1 = BOUNDS.maxX + PAD;
const Z0 = BOUNDS.minZ - PAD;
const Z1 = BOUNDS.maxZ + PAD;
const TEX_W = 2048;
const TEX_H = 1024;
/** Size of the soft layer (cells of about 16 x 21 cm). */
const SOFT_W = 320;
const SOFT_H = 160;
/** Size of the grain tile. */
const GRAIN = 128;
const TAU = Math.PI * 2;

/** The soft layer: base color with wide clouds, pillar contact shadows and the worn gate approach. */
function softLayer(rnd: () => number): Float32Array {
  const R = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const f = new Float32Array(SOFT_W * SOFT_H * 3);
  for (let i = 0; i < f.length; i += 3) {
    f[i] = (C.base >> 16) & 255;
    f[i + 1] = (C.base >> 8) & 255;
    f[i + 2] = C.base & 255;
  }
  const cellX = (X1 - X0) / SOFT_W;
  const cellZ = (Z1 - Z0) / SOFT_H;
  /** Blend an ellipse of `color` in: full `alpha` at the center, smoothly to nothing at its edge. */
  const blob = (x: number, z: number, rx: number, rz: number, rot: number, color: number, alpha: number, core = 0) => {
    const reach = Math.max(rx, rz);
    const i0 = Math.max(0, Math.floor((x - reach - X0) / cellX));
    const i1 = Math.min(SOFT_W - 1, Math.ceil((x + reach - X0) / cellX));
    const j0 = Math.max(0, Math.floor((z - reach - Z0) / cellZ));
    const j1 = Math.min(SOFT_H - 1, Math.ceil((z + reach - Z0) / cellZ));
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const r = (color >> 16) & 255;
    const g = (color >> 8) & 255;
    const b = color & 255;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = X0 + (i + 0.5) * cellX - x;
        const dz = Z0 + (j + 0.5) * cellZ - z;
        const u = (dx * cr + dz * sr) / rx;
        const v = (-dx * sr + dz * cr) / rz;
        const d = Math.sqrt(u * u + v * v);
        if (d >= 1) continue;
        const k = d <= core ? 1 : 1 - (d - core) / (1 - core);
        const a = alpha * k * k * (3 - 2 * k);
        const o = (j * SOFT_W + i) * 3;
        f[o] += (r - f[o]) * a;
        f[o + 1] += (g - f[o + 1]) * a;
        f[o + 2] += (b - f[o + 2]) * a;
      }
    }
  };
  // Wide clouds of lighter and darker snow, stretched along the wind (east-west).
  for (let i = 0; i < 80; i++) {
    const r = R(2.2, 5.5);
    blob(R(BOUNDS.minX - 2, BOUNDS.maxX + 2), R(BOUNDS.minZ - 2, BOUNDS.maxZ + 2), r * R(1.4, 2.2), r * R(0.6, 0.9), R(-0.25, 0.25), rnd() < 0.55 ? C.hi : C.lo, R(0.4, 0.7));
  }
  // The approach to the gate: packed, slightly lighter snow.
  blob(GATE.x, BOUNDS.minZ - 0.6, 6.8, 4.6, 0, C.drift2, 0.75, 0.25);
  // Contact shadow around each pillar.
  for (const p of PILLARS) blob(p.x, p.z, p.r * 2.2, p.r * 2.2, 0, C.shade, 0.72, 0.3);
  return f;
}

function paint(ctx: CanvasRenderingContext2D): void {
  const rnd = seeded(20261117);
  const R = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const { minX, maxX, minZ, maxZ } = BOUNDS;

  // ---- soft layer: a small image, stretched over the whole texture by the canvas (smooth), then a
  // faint random grain on top so the stretched 8-bit steps never line up into visible bands.
  const soft = softLayer(rnd);
  const small = document.createElement("canvas");
  small.width = SOFT_W;
  small.height = SOFT_H;
  const sctx = small.getContext("2d");
  if (sctx) {
    const img = sctx.createImageData(SOFT_W, SOFT_H);
    for (let i = 0; i < SOFT_W * SOFT_H; i++) {
      const dither = rnd() - 0.5;
      img.data[i * 4] = soft[i * 3] + dither;
      img.data[i * 4 + 1] = soft[i * 3 + 1] + dither;
      img.data[i * 4 + 2] = soft[i * 3 + 2] + dither;
      img.data[i * 4 + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, TEX_W, TEX_H);
  }
  const grain = document.createElement("canvas");
  grain.width = grain.height = GRAIN;
  const gctx = grain.getContext("2d");
  if (gctx) {
    const img = gctx.createImageData(GRAIN, GRAIN);
    for (let i = 0; i < GRAIN * GRAIN; i++) {
      const v = rnd() * 255;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    const pattern = ctx.createPattern(grain, "repeat");
    if (pattern) {
      ctx.globalAlpha = 0.024;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, TEX_W, TEX_H);
      ctx.globalAlpha = 1;
    }
  }

  // ---- crisp layer. Draw in meters from here on. Flat fills and strokes only.
  ctx.setTransform(TEX_W / (X1 - X0), 0, 0, TEX_H / (Z1 - Z0), (-X0 * TEX_W) / (X1 - X0), (-Z0 * TEX_H) / (Z1 - Z0));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Ice sheen patches: flat ellipses with a clean edge, like the 2D floor.
  for (let i = 0; i < 58; i++) {
    ctx.fillStyle = rgba(C.sheen, R(0.25, 0.55));
    ctx.beginPath();
    ctx.ellipse(R(minX, maxX), R(minZ, maxZ), R(0.95, 2.95), R(0.4, 1.1), R(-0.2, 0.2), 0, TAU);
    ctx.fill();
  }

  // Cracks.
  ctx.strokeStyle = rgba(C.crack, 0.85);
  ctx.lineWidth = 0.065;
  for (let i = 0; i < 50; i++) {
    let x = R(minX, maxX);
    let z = R(minZ, maxZ);
    ctx.beginPath();
    ctx.moveTo(x, z);
    for (let s = 0; s < 4; s++) {
      x += R(-0.94, 0.94);
      z += R(-0.47, 0.47);
      ctx.lineTo(x, z);
    }
    ctx.stroke();
  }

  // Glints.
  ctx.strokeStyle = rgba(C.glint, 0.55);
  ctx.lineWidth = 0.055;
  for (let i = 0; i < 90; i++) {
    const x = R(minX, maxX);
    const z = R(minZ, maxZ);
    ctx.beginPath();
    ctx.moveTo(x - 0.125, z);
    ctx.lineTo(x + 0.125, z);
    ctx.stroke();
  }

  // The frozen pool RIMEJAW rises through: a wide lens of clear ice with a few long cracks running
  // out of its middle. Quiet enough to fight on, but it tells you where to look.
  {
    const { x, z } = BOSS_SPAWN;
    ctx.fillStyle = rgba(C.sheen, 0.5);
    ctx.beginPath();
    ctx.ellipse(x, z, 3.5, 3.0, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(C.drift1, 0.4);
    ctx.beginPath();
    ctx.ellipse(x - 0.2, z + 0.1, 2.3, 1.9, 0.2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(C.crack, 0.6);
    ctx.lineWidth = 0.055;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + R(-0.3, 0.3);
      let px = x + Math.cos(a) * 0.35;
      let pz = z + Math.sin(a) * 0.3;
      ctx.beginPath();
      ctx.moveTo(px, pz);
      for (let k = 0; k < 3; k++) {
        const b = a + R(-0.45, 0.45);
        const len = R(0.7, 1.15);
        px += Math.cos(b) * len;
        pz += Math.sin(b) * len * 0.85;
        ctx.lineTo(px, pz);
      }
      ctx.stroke();
    }
  }

  // Two lines of footprints: how Lofi and the Cub came up from the saddle in the south wall,
  // around the pillar, to where they stand when the run starts.
  const prints = (from: [number, number], via: [number, number], to: [number, number], stride: number, size: number, gap: number) => {
    ctx.fillStyle = rgba(C.crack, 0.5);
    let side = 1;
    const len = Math.hypot(via[0] - from[0], via[1] - from[1]) + Math.hypot(to[0] - via[0], to[1] - via[1]);
    const steps = Math.floor(len / stride);
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      // Quadratic curve from -> via -> to, and its direction.
      const x = u * u * from[0] + 2 * u * t * via[0] + t * t * to[0];
      const z = u * u * from[1] + 2 * u * t * via[1] + t * t * to[1];
      const dx = 2 * u * (via[0] - from[0]) + 2 * t * (to[0] - via[0]);
      const dz = 2 * u * (via[1] - from[1]) + 2 * t * (to[1] - via[1]);
      const dl = Math.hypot(dx, dz) || 1;
      ctx.beginPath();
      ctx.ellipse(x + (-dz / dl) * gap * side + R(-0.02, 0.02), z + (dx / dl) * gap * side + R(-0.02, 0.02), size, size * 0.62, Math.atan2(dz, dx), 0, TAU);
      ctx.fill();
      side = -side;
    }
  };
  prints([GATE.x + 1.9, maxZ + 0.2], [GATE.x + 2.3, PLAYER_START.z + 4.5], [PLAYER_START.x, PLAYER_START.z + 0.35], 0.5, 0.13, 0.15);
  prints([GATE.x + 1.2, maxZ + 0.2], [GATE.x + 1.3, CUB_START.z + 4.2], [CUB_START.x, CUB_START.z + 0.3], 0.36, 0.09, 0.1);

  // A drift of snow on the lee (east) side of each pillar.
  for (const p of PILLARS) {
    ctx.save();
    ctx.translate(p.x + 0.55, p.z + 0.1);
    ctx.fillStyle = rgba(C.drift1, 0.75);
    ctx.beginPath();
    ctx.moveTo(-0.3, -0.85);
    ctx.quadraticCurveTo(1.5, -0.8, 2.7, 0.1);
    ctx.quadraticCurveTo(1.4, 0.75, -0.3, 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba(C.drift2, 0.7);
    ctx.beginPath();
    ctx.moveTo(-0.2, -0.5);
    ctx.quadraticCurveTo(0.9, -0.45, 1.6, 0.08);
    ctx.quadraticCurveTo(0.8, 0.45, -0.2, 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Snow drifts creeping in from the walls: three scalloped layers, lighter toward the edge.
  // (Paint only: nothing solid reaches inside BOUNDS.)
  const inGate = (x: number, z: number) => z < (minZ + maxZ) / 2 && Math.abs(x - GATE.x) < GATE.width / 2 + 1.9;
  const scallops = (color: string, off: number, rMin: number, rMax: number, step: number) => {
    ctx.fillStyle = color;
    const row = (x: number, z: number) => {
      if (inGate(x, z)) return;
      ctx.beginPath();
      ctx.arc(x, z, R(rMin, rMax), 0, TAU);
      ctx.fill();
    };
    for (let x = minX - off; x <= maxX + off; x += step * R(0.75, 1.25)) {
      row(x, minZ - off + R(-0.15, 0.15));
      row(x + R(-0.3, 0.3), maxZ + off + R(-0.15, 0.15));
    }
    for (let z = minZ - off; z <= maxZ + off; z += step * R(0.75, 1.25)) {
      row(minX - off + R(-0.15, 0.15), z);
      row(maxX + off + R(-0.15, 0.15), z + R(-0.3, 0.3));
    }
  };
  scallops(rgba(C.drift1, 0.6), 0.25, 1.0, 1.75, 1.3);
  scallops(rgba(C.drift2, 0.85), 0.5, 0.75, 1.25, 1.0);
  scallops(css(C.drift3), 0.85, 0.65, 1.05, 0.8);

  // Everything past the scallops is rim ground, fading to the fog color where the cliffs stand.
  const frame = (grow: number, style: string) => {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.rect(X0 - 1, Z0 - 1, X1 - X0 + 2, Z1 - Z0 + 2);
    ctx.rect(minX - grow, minZ - grow, maxX - minX + 2 * grow, maxZ - minZ + 2 * grow);
    ctx.fill("evenodd");
  };
  frame(1.0, css(C.drift3));
  frame(1.5, css(C.rim));
  for (let i = 0; i <= 8; i++) frame(RIM.band + 0.2 + i * 0.16, rgba(SKY.fog, 0.3));
  frame(RIM.band + 1.6, css(SKY.fog));
}

export interface Ground {
  mesh: THREE.Mesh;
  dispose(): void;
}

/** The cine look's floor: dark ice under blown snow. The snow lies thicker toward the walls (stored in the vertex color). */
function createIceFloor(): Ground {
  const geo = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, 48, 32);
  geo.rotateX(-Math.PI / 2);
  geo.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  const p = geo.getAttribute("position");
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = Math.max(0, Math.min(1, (outside(p.getX(i), p.getZ(i)) + 6) / 9));
    col[i * 3] = k * 0.4 - 0.02;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = toonMat({ vertexColors: true, surface: "ice" });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "level-ground";
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function createGround(): Ground {
  if (CINE) return createIceFloor();
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d");
  if (ctx) paint(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const geo = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  mesh.name = "level-ground";
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}

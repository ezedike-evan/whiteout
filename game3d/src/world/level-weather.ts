// Life in the air: falling snow and low drifting mist.
//
// Snow: one draw call, animated entirely in the vertex shader. Each flake is one triangle with a
// round dot cut out of it. The flakes live in a box that follows the camera (pushed ahead of where
// it looks), and wrap around inside it, so it snows everywhere for the price of ~400 flakes.
//
// Mist: a handful of big soft sheets lying just over the ground, drifting east with the wind. One
// instanced draw call. They are drawn before the other transparent things (renderOrder -1), so the
// ember telegraph decals on the ground stay crisp on top of them.

import * as THREE from "three";
import { SCREEN_TO_BUFFER } from "../render/look";
import { seeded } from "./level-geo";
import { BOUNDS } from "./layout";

const FLAKES = 420;
/** The flake box around the camera, in meters. */
const BOX = { x: 18, y: 12, z: 18 } as const;
/** All flake motion repeats after this many seconds, so the shader clock can wrap without a jump. */
const PERIOD = 240;

export interface Weather {
  snow: THREE.Mesh;
  mist: THREE.InstancedMesh;
  /** `time` is the running clock in seconds. Allocation-free. */
  update(time: number): void;
  dispose(): void;
}

function createSnow(): { mesh: THREE.Mesh; uTime: { value: number }; dispose(): void } {
  const rnd = seeded(60606);
  const base = new Float32Array(FLAKES * 9);
  const vel = new Float32Array(FLAKES * 9);
  const corner = new Float32Array(FLAKES * 6);
  const seed = new Float32Array(FLAKES * 9);
  // A triangle around the unit circle: the dot is drawn inside it.
  const CORNERS = [0, 2, -1.7321, -1, 1.7321, -1];
  for (let i = 0; i < FLAKES; i++) {
    const bx = rnd();
    const by = rnd();
    const bz = rnd();
    // Speeds are whole numbers of box lengths per PERIOD, so wrapping the clock is seamless.
    const vx = (Math.round((0.55 + rnd() * 0.85) * (PERIOD / BOX.x)) * BOX.x) / PERIOD;
    const vy = (-Math.round((1.0 + rnd() * 1.25) * (PERIOD / BOX.y)) * BOX.y) / PERIOD;
    const vz = (Math.round((0.1 + rnd() * 0.3) * (PERIOD / BOX.z)) * BOX.z) / PERIOD;
    const size = 0.021 + Math.pow(rnd(), 2.2) * 0.03;
    const phase = rnd() * Math.PI * 2;
    const freq = (Math.round(PERIOD / (2.2 + rnd() * 2.6)) * Math.PI * 2) / PERIOD;
    for (let k = 0; k < 3; k++) {
      base.set([bx, by, bz], i * 9 + k * 3);
      vel.set([vx, vy, vz], i * 9 + k * 3);
      seed.set([size, phase, freq], i * 9 + k * 3);
      corner.set([CORNERS[k * 2], CORNERS[k * 2 + 1]], i * 6 + k * 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(base, 3));
  geo.setAttribute("aVel", new THREE.BufferAttribute(vel, 3));
  geo.setAttribute("aCorner", new THREE.BufferAttribute(corner, 2));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));

  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uBox: { value: new THREE.Vector3(BOX.x, BOX.y, BOX.z) },
      // sRGB, written to the screen as it is.
      uColor: { value: new THREE.Vector3(0.93, 0.955, 1.0) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aVel;
      attribute vec2 aCorner;
      attribute vec3 aSeed;
      uniform float uTime;
      uniform vec3 uBox;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        // Box center: ahead of the camera along its ground heading, and a little above it.
        vec2 ahead = -vec2( viewMatrix[0][2], viewMatrix[2][2] );
        float al = length( ahead );
        ahead = al > 0.001 ? ahead / al : vec2( 0.0 );
        vec3 center = cameraPosition + vec3( ahead.x * 5.5, 2.6, ahead.y * 5.5 );

        vec3 p = position * uBox + aVel * uTime;
        float w = uTime * aSeed.z + aSeed.y;
        p.x += sin( w ) * 0.22;
        p.z += cos( w + aSeed.y ) * 0.22;
        vec3 local = mod( p - center, uBox ) - uBox * 0.5;

        vec4 mv = viewMatrix * vec4( center + local, 1.0 );
        mv.xy += aCorner * aSeed.x;
        gl_Position = projectionMatrix * mv;

        // Fade toward the faces of the box (no popping when a flake wraps) and right at the lens.
        vec3 q = abs( local ) / ( uBox * 0.5 );
        float edge = max( q.x, max( q.y, q.z ) );
        vAlpha = ( 1.0 - smoothstep( 0.7, 1.0, edge ) ) * smoothstep( 1.1, 2.6, -mv.z );
        vUv = aCorner;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float a = ( 1.0 - smoothstep( 0.82, 1.0, length( vUv ) ) ) * vAlpha * 0.92;
        if ( a < 0.02 ) discard;
        gl_FragColor = vec4( uColor, a );
        ${SCREEN_TO_BUFFER}
      }`,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = "level-snow";
  return {
    mesh,
    uTime,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

interface Sheet {
  x0: number;
  z0: number;
  y: number;
  speed: number;
  sway: number;
  swayRate: number;
  phase: number;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

const MIST = 9;
/** The sheets travel from inside the west cliffs to inside the east cliffs and start over, unseen. */
const MIST_X0 = BOUNDS.minX - 12;
const MIST_SPAN = BOUNDS.maxX - BOUNDS.minX + 24;

const _pos = new THREE.Vector3();
const _mat = new THREE.Matrix4();

function mistTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Many faint, long smears laid over each other: a streaky bank with no single blob standing out.
    const rnd = seeded(909);
    for (let i = 0; i < 34; i++) {
      const x = w * (0.26 + rnd() * 0.48);
      const y = h * (0.36 + rnd() * 0.28);
      const r = h * (0.13 + rnd() * 0.15);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((rnd() - 0.5) * 0.25);
      ctx.scale(2.3 + rnd() * 1.2, 1);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, "rgba(255,255,255,0.17)");
      g.addColorStop(0.45, "rgba(255,255,255,0.09)");
      g.addColorStop(0.8, "rgba(255,255,255,0.02)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWeather(): Weather {
  const snow = createSnow();

  const rnd = seeded(1203);
  const map = mistTexture();
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map, color: 0xc3d0f6, transparent: true, opacity: 0.3, depthWrite: false });
  const mist = new THREE.InstancedMesh(geo, mat, MIST);
  mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mist.frustumCulled = false;
  mist.renderOrder = -1;
  mist.name = "level-mist";
  const sheets: Sheet[] = [];
  const euler = new THREE.Euler();
  for (let i = 0; i < MIST; i++) {
    // Nearly level, and kept over the playfield: where a sheet cuts through something solid it
    // shows a hard edge (worst against the dark of the open gate), so they stay clear of the walls.
    euler.set((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.024);
    sheets.push({
      x0: (i / MIST + rnd() * 0.06) * MIST_SPAN,
      z0: BOUNDS.minZ + 5.5 + ((i * 4) % MIST) * ((BOUNDS.maxZ - BOUNDS.minZ - 10) / (MIST - 1)),
      y: 0.32 + rnd() * 0.3,
      speed: 0.55 + rnd() * 0.5,
      sway: 0.8 + rnd() * 1.2,
      swayRate: 0.1 + rnd() * 0.12,
      phase: rnd() * Math.PI * 2,
      quat: new THREE.Quaternion().setFromEuler(euler),
      scale: new THREE.Vector3(9 + rnd() * 6, 1, 3.4 + rnd() * 2.2),
    });
  }

  const update = (time: number) => {
    snow.uTime.value = time % PERIOD;
    for (let i = 0; i < MIST; i++) {
      const s = sheets[i];
      const x = MIST_X0 + ((s.x0 + s.speed * time) % MIST_SPAN);
      _pos.set(x, s.y, s.z0 + Math.sin(time * s.swayRate + s.phase) * s.sway);
      _mat.compose(_pos, s.quat, s.scale);
      mist.setMatrixAt(i, _mat);
    }
    mist.instanceMatrix.needsUpdate = true;
  };
  update(0);

  return {
    snow: snow.mesh,
    mist,
    update,
    dispose() {
      snow.dispose();
      mist.dispose();
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}

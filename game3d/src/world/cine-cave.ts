// What the cine look adds to a cave: two iron fire bowls by the gate that light the ice around them, and shafts of low
// sun falling through the open roof. The warm light against the blue ice is what gives the room its depth.

import * as THREE from "three";
import { G, staticMesh, type StaticPart } from "../render/toon";
import { noiseMap, SUN_DIR } from "../render/look";
import { BOUNDS, GATE } from "./layout";

const IRON = 0x232838;
const BOWL_Y = 2.15;

export interface CaveDressing {
  root: THREE.Group;
  update(time: number): void;
  dispose(): void;
}

export function createCaveDressing(): CaveDressing {
  const root = new THREE.Group();
  root.name = "level-fires";
  const spots = [-1, 1].map((s) => new THREE.Vector3(GATE.x + s * 6.4, 0, BOUNDS.minZ - 1.1));
  const parts: StaticPart[] = [];
  for (const p of spots) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      parts.push({ geo: G.cyl(0.05, 0.07, 2.2, 6), color: IRON, pos: [p.x + Math.cos(a) * 0.3, 1.05, p.z + Math.sin(a) * 0.3], rot: [Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16] });
    }
    parts.push({ geo: G.cyl(0.62, 0.34, 0.42, 12), color: IRON, pos: [p.x, BOWL_Y, p.z] });
    parts.push({ geo: G.torus(0.61, 0.05, 6, 16), color: 0x3a4156, pos: [p.x, BOWL_Y + 0.2, p.z], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 5; i++) parts.push({ geo: G.ico(0.17, 0), color: 0xff5a1c, glow: 2.4, pos: [p.x + Math.cos(i * 2.4) * 0.28, BOWL_Y + 0.22, p.z + Math.sin(i * 2.4) * 0.28], flat: true });
  }
  const iron = staticMesh(parts, { outline: false, surface: "plain" });
  root.add(iron);

  // Flames: upright cards that always face the camera, shaped by scrolling noise.
  const uTime = { value: 0 };
  const flame = new THREE.ShaderMaterial({
    uniforms: { uTime, uNoise: { value: noiseMap() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = modelMatrix[ 3 ].x * 0.37;
        vec4 c = modelViewMatrix * vec4( 0.0, position.y, 0.0, 1.0 );
        c.x += position.x;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed; uniform float uTime; uniform sampler2D uNoise;
      void main() {
        vec2 p = vec2( vUv.x - 0.5, vUv.y );
        float n = texture2D( uNoise, vec2( p.x * 0.5 + vSeed, p.y * 0.32 - uTime * 0.62 ) ).r;
        float m = texture2D( uNoise, vec2( p.x * 1.1 - vSeed, p.y * 0.6 - uTime * 1.05 ) ).r;
        p.x += ( n - 0.5 ) * 0.5 * p.y;
        float w = 0.34 * ( 1.0 - p.y ) * smoothstep( -0.05, 0.22, p.y ) + 0.02;
        float f = smoothstep( w, w * 0.25, abs( p.x ) ) * smoothstep( 0.0, 0.35, m * 1.5 - p.y * 0.95 );
        vec3 c = mix( vec3( 1.6, 0.26, 0.04 ), vec3( 4.2, 2.1, 0.7 ), f * ( 1.0 - p.y * 0.6 ) );
        gl_FragColor = vec4( c * f, 1.0 );
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const card = new THREE.PlaneGeometry(1.5, 1.9).translate(0, 0.9, 0);
  const lights: THREE.PointLight[] = [];
  for (const p of spots) {
    const f = new THREE.Mesh(card, flame);
    f.position.set(p.x, BOWL_Y + 0.1, p.z);
    f.renderOrder = 6;
    const l = new THREE.PointLight(0xff7424, 34, 15, 1.6);
    l.position.set(p.x, BOWL_Y + 1.0, p.z + 0.5);
    lights.push(l);
    root.add(f, l);
  }

  // Light shafts: long soft cards laid along the sun, brighter where the dust drifts.
  const shaft = new THREE.ShaderMaterial({
    uniforms: { uTime, uNoise: { value: noiseMap() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vP;
      void main() { vUv = uv; vP = ( modelMatrix * vec4( position, 1.0 ) ).xyz; gl_Position = projectionMatrix * viewMatrix * vec4( vP, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vP; uniform float uTime; uniform sampler2D uNoise;
      void main() {
        float e = sin( vUv.x * 3.14159 );
        float streak = texture2D( uNoise, vec2( vUv.x * 0.7 + vP.z * 0.013, uTime * 0.004 ) ).r;
        float dust = texture2D( uNoise, vP.xy * 0.06 + uTime * vec2( 0.006, -0.004 ) ).r;
        float a = e * e * smoothstep( 0.35, 0.7, streak ) * smoothstep( 0.0, 0.3, vUv.y ) * smoothstep( 1.0, 0.6, vUv.y ) * ( 0.5 + dust ) * smoothstep( 2.5, 7.0, distance( cameraPosition, vP ) );
        gl_FragColor = vec4( vec3( 1.0, 0.68, 0.42 ) * a * 0.12, 1.0 );
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const beam = new THREE.PlaneGeometry(1, 1);
  const cx = (BOUNDS.minX + BOUNDS.maxX) / 2;
  const cz = (BOUNDS.minZ + BOUNDS.maxZ) / 2;
  const x = new THREE.Vector3();
  const z = new THREE.Vector3();
  for (const [dx, dz, w] of [[-5, -5.5, 5], [3, -3.5, 4], [8.5, -6.5, 5.5]] as const) {
    const m = new THREE.Mesh(beam, shaft);
    // Width runs across the view (east-west, bent square to the sun), length runs up along the light.
    x.set(1, 0, 0).addScaledVector(SUN_DIR, -SUN_DIR.x).normalize();
    z.crossVectors(x, SUN_DIR);
    m.matrix.makeBasis(x, SUN_DIR, z).scale(new THREE.Vector3(w, 17, 1)).setPosition(cx + dx + SUN_DIR.x * 8, SUN_DIR.y * 8, cz + dz + SUN_DIR.z * 8);
    m.matrixAutoUpdate = false;
    m.renderOrder = 5;
    root.add(m);
  }

  return {
    root,
    update(time) {
      uTime.value = time;
      lights.forEach((l, i) => (l.intensity = 34 * (0.86 + 0.1 * Math.sin(time * 11 + i * 2) + 0.08 * Math.sin(time * 23.7 + i))));
    },
    dispose() {
      iron.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      card.dispose();
      beam.dispose();
      flame.dispose();
      shaft.dispose();
    },
  };
}

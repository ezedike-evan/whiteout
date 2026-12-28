// Water, oil and falling water at the named places in the cine look: one mesh, one shader. Flat pools mirror the sky and
// catch the sun; oil is near black with a thin rainbow; a fall is a curtain of streaks running down.

import * as THREE from "three";
import { LOOK_TIME, SUN_DIR, noiseMap } from "../../render/look";

export interface Pool {
  x: number;
  z: number;
  rx: number;
  rz: number;
  color: number;
  /** 0 water, 1 oil. */
  oil?: number;
  y?: number;
}
export interface Fall {
  x: number;
  z: number;
  w: number;
  h: number;
  /** How far the curtain bows toward the front. */
  bow?: number;
}

let mat: THREE.ShaderMaterial | null = null;
const material = () =>
  (mat ??= new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: LOOK_TIME, uNoise: { value: noiseMap() }, uSun: { value: SUN_DIR } },
    vertexShader: /* glsl */ `
      attribute vec3 tint; attribute vec3 kind; // kind: x = distance to the rim (0 middle, 1 edge), y = oil, z = fall
      varying vec3 vP; varying vec3 vTint; varying vec3 vKind; varying vec2 vAt;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vP = w.xyz; vTint = tint; vKind = kind; vAt = uv;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uNoise; uniform vec3 uSun;
      varying vec3 vP; varying vec3 vTint; varying vec3 vKind; varying vec2 vAt;
      #include <fog_pars_fragment>
      vec3 sky( vec3 d ) { return mix( vec3( 0.62, 0.42, 0.52 ), vec3( 0.07, 0.16, 0.46 ), smoothstep( 0.0, 0.55, d.y ) ); }
      void main() {
        vec3 c;
        if ( vKind.z > 0.5 ) {
          float a = texture2D( uNoise, vec2( vAt.x * 0.55, vAt.y * 0.045 + uTime * 0.17 ) ).r;
          float b = texture2D( uNoise, vec2( vAt.x * 1.7, vAt.y * 0.11 + uTime * 0.36 ) ).r;
          float s = smoothstep( 0.34, 0.68, a * 0.6 + b * 0.4 );
          float foot = smoothstep( 1.9, 0.0, vAt.y + b );
          if ( vKind.x + b * 0.5 > 1.22 ) discard;
          c = mix( vTint * 0.42, vec3( 0.95, 1.05, 1.2 ), max( s * 0.85, foot ) );
        } else {
          float rim = vKind.x + ( texture2D( uNoise, vP.xz * 0.09 ).r - 0.5 ) * 0.62;
          if ( rim > 0.86 ) discard;
          vec2 r = texture2D( uNoise, vP.xz * 0.07 + uTime * 0.006 ).ba + texture2D( uNoise, vP.xz * 0.19 - uTime * 0.011 ).ba - 1.0;
          vec3 n = normalize( vec3( r.x * mix( 0.3, 0.12, vKind.y ), 1.0, r.y * mix( 0.3, 0.12, vKind.y ) ) );
          vec3 v = normalize( cameraPosition - vP );
          vec3 m = reflect( - v, n );
          float f = 0.05 + 0.95 * pow( 1.0 - max( dot( n, v ), 0.0 ), 3.5 );
          c = vTint * mix( 1.15, 0.6, vKind.y );
          float band = texture2D( uNoise, vP.xz * 0.045 + uTime * 0.004 ).r * 1.5 + f * 1.4;
          vec3 film = 0.5 + 0.5 * cos( 6.2832 * ( band + vec3( 0.0, 0.33, 0.67 ) ) );
          // Oil gives back far less of the sky than water, or the dusk turns a black slick purple.
          c += sky( m ) * f * mix( vec3( 1.0 ), 0.1 + film * 0.2, vKind.y );
          c += film * vKind.y * 0.012 * smoothstep( 0.45, 0.7, texture2D( uNoise, vP.xz * 0.11 ).r );
          c += vec3( 5.0, 3.6, 2.4 ) * pow( max( dot( m, uSun ), 0.0 ), mix( 140.0, 60.0, vKind.y ) );
          // Ice and foam (or a tar line) where it meets the snow.
          c = mix( c, mix( vec3( 0.62, 0.74, 0.88 ), vec3( 0.02 ), vKind.y ), smoothstep( 0.72, 0.84, rim ) );
        }
        gl_FragColor = vec4( c, 1.0 );
        #include <fog_fragment>
      }`,
  }));

export function waterMesh(pools: Pool[], falls: Fall[]): THREE.Mesh {
  const pos: number[] = [], tint: number[] = [], kind: number[] = [], uv: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  const RINGS = 4, SIDES = 36;
  pools.forEach((p, k) => {
    c.set(p.color);
    const from = pos.length / 3;
    const y = p.y ?? 0.06 + k * 0.012;
    for (let i = 0; i <= RINGS; i++)
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, r = i / RINGS;
        pos.push(p.x + Math.cos(a) * p.rx * r, y, p.z + Math.sin(a) * p.rz * r);
        tint.push(c.r, c.g, c.b);
        kind.push(r, p.oil ?? 0, 0);
        uv.push(0, 0);
        if (i < RINGS) {
          const n = (j + 1) % SIDES, u = from + i * SIDES;
          idx.push(u + j, u + n, u + SIDES + j, u + n, u + SIDES + n, u + SIDES + j);
        }
      }
  });
  for (const f of falls) {
    c.set(0x5aa9e6);
    const from = pos.length / 3, N = 14;
    for (let i = 0; i <= N; i++)
      for (const t of [0, 0.12, 1]) {
        const u = i / N - 0.5;
        const bow = (1 - 4 * u * u) * (f.bow ?? 0.6);
        // Over the lip, then straight down and a little out.
        pos.push(f.x + u * f.w, f.h * (1 - t) + (t === 0 ? 0.1 : 0), f.z + bow + (t === 0 ? -0.7 : t * 0.5));
        tint.push(c.r, c.g, c.b);
        kind.push(Math.abs(u) * 2, 0, 1);
        uv.push(u * f.w, f.h * (1 - t));
      }
    for (let i = 0; i < N; i++) for (const t of [0, 1]) {
      const a = from + i * 3 + t;
      idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
  g.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material());
  m.userData.noShadow = true;
  return m;
}

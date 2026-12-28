// The sky of the cine look: a low sun in the west with a warm bank of light around it, thin lit clouds, stars and a
// slow aurora in the north. One triangle-cheap dome, drawn last, so only open sky pays for it.

import * as THREE from "three";
import { noiseMap, SUN_DIR } from "../render/look";

export function createCineSky(): { mesh: THREE.Mesh; setTime(t: number): void; dispose(): void } {
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uSun: { value: SUN_DIR.clone() }, uNoise: { value: noiseMap() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSun;
      uniform float uTime;
      uniform sampler2D uNoise;
      void main() {
        vec3 d = normalize( vDir );
        float h = max( d.y, 0.0 );
        float toSun = max( dot( d, uSun ), 0.0 );
        float side = dot( normalize( d.xz + vec2( 1e-4 ) ), normalize( uSun.xz ) ) * 0.5 + 0.5;
        vec3 top = vec3( 0.012, 0.028, 0.095 );
        vec3 mid = vec3( 0.06, 0.115, 0.31 );
        vec3 low = mix( vec3( 0.17, 0.2, 0.42 ), vec3( 0.95, 0.42, 0.2 ), side * side * side );
        vec3 c = mix( low, mid, smoothstep( 0.0, 0.26, h ) );
        c = mix( c, top, smoothstep( 0.2, 0.85, h ) );
        float s2 = toSun * toSun; float s8 = s2 * s2 * s2 * s2;
        c += vec3( 1.0, 0.46, 0.18 ) * ( s8 * 0.4 + pow( max( toSun, 0.0001 ), 90.0 ) * 1.2 );
        // Clouds on a flat layer overhead, thinning out toward the horizon.
        vec2 cp = d.xz / ( h + 0.14 );
        float n = texture2D( uNoise, cp * vec2( 0.055, 0.12 ) + uTime * 0.0006 ).r * 0.65 + texture2D( uNoise, cp * vec2( 0.17, 0.33 ) - uTime * 0.0009 ).r * 0.35;
        float cloud = smoothstep( 0.52, 0.78, n ) * smoothstep( 0.02, 0.2, h );
        vec3 lit = mix( vec3( 0.13, 0.17, 0.36 ), vec3( 1.25, 0.6, 0.38 ), side * side * ( 1.0 - 0.6 * h ) );
        c = mix( c, lit, cloud * 0.62 );
        // Stars.
        vec2 sp = d.xz / ( h + 0.4 ) * 90.0;
        float r = fract( sin( dot( floor( sp ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
        float star = step( 0.986, r ) * ( 1.0 - smoothstep( 0.05, 0.24, length( fract( sp ) - 0.5 ) ) );
        c += vec3( 0.9, 0.95, 1.1 ) * star * ( 0.5 + 0.5 * sin( uTime * 1.7 + r * 900.0 ) ) * smoothstep( 0.22, 0.6, h ) * ( 1.0 - cloud );
        // Aurora: hanging curtains, north and east.
        float az = atan( d.x, -d.z );
        float wave = texture2D( uNoise, vec2( az * 0.16 + uTime * 0.0016, 0.37 ) ).r;
        float base = 0.17 + wave * 0.26;
        float up = ( h - base ) * 5.5;
        float curtain = smoothstep( 0.0, 0.12, up ) * exp( - max( up, 0.0 ) * 1.7 );
        float rays = 0.35 + 0.9 * texture2D( uNoise, vec2( az * 1.6 + uTime * 0.004, 0.11 ) ).r;
        float where = smoothstep( 1.75, 0.5, abs( az - 0.35 ) );
        c += mix( vec3( 0.1, 0.95, 0.6 ), vec3( 0.42, 0.25, 0.95 ), clamp( up * 0.75, 0.0, 1.0 ) ) * curtain * rays * where * 0.55 * ( 1.0 - cloud * 0.6 );
        gl_FragColor = vec4( c, 1.0 );
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = "level-sky";
  return {
    mesh,
    setTime: (t) => void (uTime.value = t),
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

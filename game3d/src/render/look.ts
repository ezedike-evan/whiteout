// The two looks of the game, and everything the cinematic one shares.
//
//   toon  flat cel shading with ink outlines (the first look)
//   cine  a low sun with real shadows, soft light with a sky bounce, snow / rock / ice surfaces, no ink on scenery,
//         bevelled edges, and a film finish (tone curve, glow on bright things, vignette)
//
// Pick with ?look=cine or ?look=toon. The choice is kept for the tab, so going from the map into a cave keeps it.
// Materials all come from toon.ts, which reads CINE; the finish is stage.ts.

import * as THREE from "three";

export type Look = "toon" | "cine";
const DEFAULT: Look = "cine";

function pick(): Look {
  if (typeof location === "undefined") return DEFAULT;
  const asked = new URLSearchParams(location.search).get("look");
  try {
    if (asked === "cine" || asked === "toon") sessionStorage.setItem("whiteout.look", asked);
    const kept = sessionStorage.getItem("whiteout.look");
    if (kept === "cine" || kept === "toon") return kept;
  } catch {}
  return asked === "cine" || asked === "toon" ? asked : DEFAULT;
}
export const CINE = pick() === "cine";
/** Ink on characters in the cine look, as a share of the toon width (?ink=0 to 1). Scenery never has any. */
export const RIG_INK = !CINE ? 1 : typeof location === "undefined" ? 0 : Number(new URLSearchParams(location.search).get("ink") ?? 0);

/** Where the sun stands: low in the west, so everything throws a long shadow across the view. */
export const SUN_DIR = CINE ? new THREE.Vector3(-10.5, 7.6, 3.2).normalize() : new THREE.Vector3(-9, 14, 11).normalize();

/** For shaders that write screen colors directly: the cine look draws into a linear buffer first. */
export const SCREEN_TO_BUFFER = CINE ? "gl_FragColor.rgb = pow( max( gl_FragColor.rgb, vec3( 0.0 ) ), vec3( 2.2 ) );" : "";

// ---------------------------------------------------------------- shared noise

let noise: THREE.DataTexture | null = null;
const N = 256;

/** One tiling texture for every surface: r = soft fbm, g = cracks, b / a = slope of r (for bump). */
export function noiseMap(): THREE.DataTexture {
  if (noise) return noise;
  const hash = (x: number, y: number, s: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483629);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const value = (x: number, y: number, period: number, s: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = x - i;
    const v = y - j;
    const a = u * u * (3 - 2 * u);
    const b = v * v * (3 - 2 * v);
    const w = (k: number) => ((k % period) + period) % period;
    const p = hash(w(i), w(j), s);
    const q = hash(w(i + 1), w(j), s);
    const r = hash(w(i), w(j + 1), s);
    const t = hash(w(i + 1), w(j + 1), s);
    return p + (q - p) * a + (r - p) * b + (p - q - r + t) * a * b;
  };
  const soft = new Float32Array(N * N);
  const crack = new Float32Array(N * N);
  const CELLS = 7;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let sum = 0;
      let amp = 0.5;
      for (let o = 0, f = 4; o < 5; o++, f *= 2, amp *= 0.5) sum += amp * value((x / N) * f, (y / N) * f, f, 11 + o);
      soft[y * N + x] = sum / 0.97;
      // Distance to the border between the two nearest cells: thin where they meet.
      const cx = (x / N) * CELLS;
      const cy = (y / N) * CELLS;
      let d1 = 9;
      let d2 = 9;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const gx = Math.floor(cx) + i;
          const gy = Math.floor(cy) + j;
          const mx = ((gx % CELLS) + CELLS) % CELLS;
          const my = ((gy % CELLS) + CELLS) % CELLS;
          const d = Math.hypot(gx + hash(mx, my, 3) - cx, gy + hash(mx, my, 5) - cy);
          if (d < d1) (d2 = d1), (d1 = d);
          else if (d < d2) d2 = d;
        }
      crack[y * N + x] = Math.min(1, (d2 - d1) * 2.2);
    }
  }
  const px = new Uint8Array(N * N * 4);
  const at = (x: number, y: number) => soft[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      px[k] = soft[y * N + x] * 255;
      px[k + 1] = crack[y * N + x] * 255;
      px[k + 2] = Math.max(0, Math.min(255, 127.5 + (at(x + 1, y) - at(x - 1, y)) * 900));
      px[k + 3] = Math.max(0, Math.min(255, 127.5 + (at(x, y + 1) - at(x, y - 1)) * 900));
    }
  noise = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.magFilter = THREE.LinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;
  return noise;
}

// ---------------------------------------------------------------- surfaces

/**
 * What a surface is made of in the cine look.
 *   plain  painted things and indoor props: soft light only
 *   body   characters: a stronger rim of sky light around the outline
 *   fur    the hair layers over a yeti (RigInstance adds them)
 *   snowy  outdoor props: snow settles on whatever faces up
 *   built  what people made: laid stone on blue-grey walls, planks on brown ones, snow on top
 *   snow   the open ground: drifts, sparkle, bare rock where it is steep
 *   ice    the cave floor: dark ice with cracks and blown snow
 *   rock   cliff walls: broken stone, snow on the ledges
 */
export type Surface = "plain" | "body" | "fur" | "snowy" | "built" | "snow" | "ice" | "rock";

/** Seconds, for surfaces that move (snow blowing over the ground). stage.ts sets it. */
export const LOOK_TIME = { value: 0 };
/** Layers of fur drawn over a yeti. Each is the same skin pushed a little further out, with fewer hairs left. */
export const FUR_LAYERS = 9;

const NEEDS_WORLD: Record<Surface, boolean> = { plain: false, body: false, fur: false, snowy: true, built: true, snow: true, ice: true, rock: true };
const RIM: Record<Surface, string> = { plain: "0.10", body: "0.5", fur: "0.5", snowy: "0.16", built: "0.12", snow: "0.05", ice: "0.22", rock: "0.10" };

const ALBEDO: Partial<Record<Surface, string>> = {
  snowy: /* glsl */ `
    float sN = texture2D( uNoise, vWPos.xz * 0.23 + vWPos.y * 0.11 ).r;
    float sK = smoothstep( 0.62, 0.8, normalize( vWNor ).y + ( sN - 0.5 ) * 0.55 );
    float sG = texture2D( uNoise, vec2( vWPos.x + vWPos.z, vWPos.y ) * 0.61 ).r;
    diffuseColor.rgb *= ( 0.8 + 0.4 * sN ) * ( 0.74 + 0.5 * sG );
    diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) ), diffuseColor.rgb, 0.82 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.97 ), sK );`,
  built: /* glsl */ `
    vec3 bN = normalize( vWNor );
    vec2 bT = normalize( vec2( - bN.z, bN.x ) + 1e-4 );
    vec2 bP = vec2( dot( vWPos.xz, bT ), vWPos.y );
    float bWall = 1.0 - smoothstep( 0.3, 0.5, abs( bN.y ) );
    float sN = texture2D( uNoise, bP * 0.31 ).r;
    float sG = texture2D( uNoise, bP * vec2( 1.3, 1.1 ) ).r;
    float bFar = 1.0 - smoothstep( 35.0, 90.0, length( vViewPosition ) );
    float bLum = dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) );
    float bStone = step( diffuseColor.r, diffuseColor.g ) * step( diffuseColor.g, diffuseColor.b ) * step( 0.045, bLum ) * step( bLum, 0.5 );
    float bWood = step( diffuseColor.g, diffuseColor.r * 0.95 ) * step( bLum, 0.4 );
    vec2 bBend = vec2( 0.0 );
    // Laid stone: uneven courses, every stone its own tone, dark joints.
    float bRow = floor( bP.y / 0.34 );
    vec2 bCell = vec2( bP.x / 0.62 + fract( sin( bRow * 12.99 ) * 437.58 ), bP.y / 0.34 );
    bCell += ( vec2( sG, sN ) - 0.5 ) * vec2( 0.16, 0.2 );
    vec2 bId = floor( bCell ); vec2 bF = fract( bCell );
    vec2 bEdge = min( bF, 1.0 - bF ) * vec2( 0.62, 0.34 );
    float bJoint = 1.0 - smoothstep( 0.012, 0.045, min( bEdge.x, bEdge.y ) );
    float bR = fract( sin( dot( bId, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
    vec3 bRockCol = mix( vec3( bLum ), diffuseColor.rgb, 0.42 ) * mix( vec3( 0.82, 0.9, 1.05 ), vec3( 1.12, 1.0, 0.86 ), fract( bR * 7.3 ) );
    bRockCol *= ( 0.66 + 0.62 * bR ) * ( 0.7 + 0.6 * sG );
    bRockCol *= 1.0 - 0.72 * bJoint;
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( mix( vec3( bLum ), diffuseColor.rgb, 0.5 ) * ( 0.7 + 0.6 * sG ), bRockCol, bWall * bFar ), bStone );
    bBend += bStone * bWall * bFar * ( smoothstep( 0.09, 0.0, bEdge.x ) * vec2( bF.x < 0.5 ? -1.0 : 1.0, 0.0 ) + smoothstep( 0.08, 0.0, bEdge.y ) * vec2( 0.0, bF.y < 0.5 ? -1.0 : 1.0 ) ) * 0.55;
    // Planks: boards with a gap between them and grain along each.
    float bBoard = bP.x / 0.27;
    float bGap = 1.0 - smoothstep( 0.02, 0.09, min( fract( bBoard ), 1.0 - fract( bBoard ) ) );
    float bGrain = texture2D( uNoise, vec2( bP.x * 1.7 + floor( bBoard ) * 0.37, bP.y * 0.12 + floor( bBoard ) * 0.61 ) ).r;
    vec3 bWoodCol = vec3( 1.25, 0.86, 0.6 ) * bLum * ( 0.45 + 1.1 * bGrain ) * ( 0.8 + 0.4 * fract( sin( floor( bBoard ) * 91.7 ) * 437.5 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, bWoodCol * ( 1.0 - 0.6 * bGap * bWall * bFar ), bWood * 0.85 );
    // Snow on top, frost creeping up from below and blown against the windward side.
    float sK = smoothstep( 0.6, 0.78, bN.y + ( sN - 0.5 ) * 0.5 );
    float bFrost = smoothstep( 0.52, 0.8, sN * 0.7 + sG * 0.3 + max( dot( bN.xz, vec2( -0.57, 0.8 ) ), 0.0 ) * 0.18 ) * 0.5 * bWall;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.84, 0.89, 0.97 ), max( sK, bFrost ) );
    bBend *= 1.0 - max( sK, bFrost );`,
  snow: /* glsl */ `
    float sD = length( vViewPosition );
    vec4 sA = texture2D( uNoise, vWPos.xz * 0.021 );
    vec4 sB = texture2D( uNoise, vec2( vWPos.x * 0.16 + vWPos.z * 0.05, vWPos.z * 0.055 - vWPos.x * 0.02 ) );
    vec4 sC = texture2D( uNoise, vWPos.xz * 0.47 );
    float sNear = 1.0 - smoothstep( 30.0, 130.0, sD );
    float sFine = 1.0 - smoothstep( 8.0, 40.0, sD );
    float sSteep = 1.0 - normalize( vWNor ).y;
    float sRock = smoothstep( 0.2, 0.34, sSteep + ( sA.r - 0.5 ) * 0.22 + ( sB.r - 0.5 ) * 0.16 * sNear );
    diffuseColor.rgb *= 0.88 + 0.2 * sA.r + ( sB.r - 0.5 ) * 0.05 * sNear;
    vec3 sStone = mix( vec3( 0.085, 0.095, 0.15 ), vec3( 0.23, 0.24, 0.33 ), sC.r * 0.55 + sB.r * 0.45 );
    diffuseColor.rgb = mix( diffuseColor.rgb, sStone, sRock );
    // Cloud shadows drift over the land, and loose snow streams along the ground in the wind.
    float sCloud = smoothstep( 0.4, 0.62, texture2D( uNoise, vWPos.xz * 0.0032 + uTime * vec2( 0.0016, 0.0009 ) ).r );
    vec2 sW = vec2( dot( vWPos.xz, vec2( 0.81, 0.58 ) ), dot( vWPos.xz, vec2( -0.58, 0.81 ) ) );
    float sBlow = texture2D( uNoise, vec2( sW.x * 0.018 - uTime * 0.11, sW.y * 0.13 + sin( sW.x * 0.09 ) * 0.05 ) ).r * texture2D( uNoise, vec2( sW.x * 0.041 - uTime * 0.19, sW.y * 0.31 ) ).r;
    sBlow = smoothstep( 0.27, 0.46, sBlow ) * ( 1.0 - smoothstep( 50.0, 120.0, sD ) );`,
  ice: /* glsl */ `
    vec4 sA = texture2D( uNoise, vWPos.xz * 0.031 );
    vec4 sB = texture2D( uNoise, vWPos.xz * 0.115 + 0.3 );
    vec4 sC = texture2D( uNoise, vWPos.xz * 0.52 );
    float sCrack = 1.0 - smoothstep( 0.0, 0.07, sA.g + ( sC.r - 0.5 ) * 0.05 );
    float sFineCrack = ( 1.0 - smoothstep( 0.0, 0.06, sB.g ) ) * 0.45;
    float sDrift = smoothstep( 0.5, 0.66, sA.r * 0.72 + sB.r * 0.28 + ( sC.r - 0.5 ) * 0.12 + vColor.r * 0.9 );
    vec3 sIce = mix( vec3( 0.035, 0.075, 0.17 ), vec3( 0.1, 0.2, 0.36 ), sB.r );
    sIce = mix( sIce, vec3( 0.42, 0.62, 0.82 ), max( sCrack * 0.75, sFineCrack ) );
    diffuseColor.rgb = mix( sIce, vec3( 0.52, 0.6, 0.76 ), sDrift );
    float sNear = 1.0; float sFine = 1.0; float sRock = 0.0;`,
  rock: /* glsl */ `
    vec2 sUv = vec2( vWPos.x + vWPos.z, vWPos.y );
    vec4 sA = texture2D( uNoise, sUv * vec2( 0.06, 0.035 ) );
    vec4 sB = texture2D( uNoise, sUv * vec2( 0.21, 0.4 ) );
    diffuseColor.rgb *= 0.55 + 0.75 * sA.r * ( 0.6 + 0.8 * sB.r );
    diffuseColor.rgb *= 0.72 + 0.28 * smoothstep( 0.0, 0.12, sA.g );
    float sK = smoothstep( 0.45, 0.72, normalize( vWNor ).y + ( sB.r - 0.5 ) * 0.5 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.74, 0.8, 0.92 ), sK );
    // The foot of the wall sits in its own shade.
    diffuseColor.rgb *= mix( 0.5, 1.0, smoothstep( -0.2, 3.2, vWPos.y ) );`,
};

/** Bump, from the noise's own slope. World up is the ground's normal, so the slope goes straight into x and z. */
const BUMP: Partial<Record<Surface, string>> = {
  snow: /* glsl */ `
    vec2 sSlope = ( sB.ba - 0.5 ) * 0.7 * sNear + ( sC.ba - 0.5 ) * 0.5 * sFine + ( sA.ba - 0.5 ) * 0.75;
    normal = normalize( normal - ( viewMatrix * vec4( sSlope.x, 0.0, sSlope.y, 0.0 ) ).xyz * ( 1.0 + sRock ) );`,
  ice: /* glsl */ `
    vec2 sSlope = ( sB.ba - 0.5 ) * 0.4 * sDrift + ( sC.ba - 0.5 ) * 0.22;
    normal = normalize( normal - ( viewMatrix * vec4( sSlope.x, 0.0, sSlope.y, 0.0 ) ).xyz );`,
  built: /* glsl */ `
    normal = normalize( normal + ( viewMatrix * vec4( bT.x * bBend.x, bBend.y, bT.y * bBend.x, 0.0 ) ).xyz );`,
  body: /* glsl */ `
    normal = normalize( normal + vec3( hStrand, hStrand * 0.4, 0.0 ) * hFur * 0.55 );`,
  rock: /* glsl */ `
    vec3 sBend = vec3( sB.b - 0.5, sB.a - 0.5, sB.b - 0.5 ) * 0.9 + vec3( sA.b - 0.5, sA.a - 0.5, sA.b - 0.5 ) * 0.7;
    normal = normalize( normal - ( viewMatrix * vec4( sBend, 0.0 ) ).xyz );`,
};

const SUN_GLSL = `vec3( ${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.y.toFixed(4)}, ${SUN_DIR.z.toFixed(4)} )`;

/** Light that depends on where you look from: glints in the snow, the low sun sliding over ice. */
const SHINE: Partial<Record<Surface, string>> = {
  snow: /* glsl */ `
    outgoingLight *= mix( vec3( 0.62, 0.68, 0.84 ), vec3( 1.04 ), sCloud );
    outgoingLight = mix( outgoingLight, vec3( 1.02, 0.98, 1.0 ), sBlow * 0.42 );
    {
      vec2 gCell = vWPos.xz * 9.0;
      vec2 gId = floor( gCell );
      float gR = fract( sin( dot( gId, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      vec3 gView = normalize( cameraPosition - vWPos );
      float gTwinkle = fract( gR * 17.0 + dot( gView, vec3( 3.1, 5.7, 4.3 ) ) * 2.2 );
      float gDot = 1.0 - smoothstep( 0.06, 0.2, length( fract( gCell ) - 0.5 ) );
      outgoingLight += vec3( 1.5, 1.35, 1.15 ) * step( 0.985, gR ) * smoothstep( 0.72, 1.0, gTwinkle ) * gDot * sFine * ( 1.0 - sRock ) * dot( reflectedLight.directDiffuse, vec3( 0.5 ) );
    }`,
  ice: /* glsl */ `
    {
      vec3 iV = normalize( vViewPosition );
      vec3 iSun = normalize( ( viewMatrix * vec4( ${SUN_GLSL}, 0.0 ) ).xyz );
      float iH = max( dot( normal, normalize( iV + iSun ) ), 0.0 );
      float iF = 1.0 - max( dot( normal, iV ), 0.0 );
      iF *= iF; iF *= iF;
      outgoingLight += ( vec3( 1.0, 0.72, 0.48 ) * pow( max( iH, 0.0001 ), 60.0 ) * 0.7 + vec3( 0.3, 0.42, 0.72 ) * iF * 0.55 ) * ( 1.0 - sDrift );
    }`,
};

/** Rewrites a toon shader for the cine look. Called from toonMat(). */
export function cineShader(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, surface: Surface) {
  if (surface === "snow") shader.uniforms.uTime = LOOK_TIME;
  if (surface === "body" || surface === "fur") {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest;");
  }
  if (surface === "body") {
    // Short coat on everything pale or dark; painted things (mitts, face, embers) stay smooth.
    shader.uniforms.uNoise = { value: noiseMap() };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uNoise;")
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        float hMax = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
        float hSat = ( hMax - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) ) / max( hMax, 0.001 );
        float hFur = 1.0 - smoothstep( 0.35, 0.72, hSat ) * step( 0.06, hMax );
        vec3 hR = vRest / uCoat;
        float hA = texture2D( uNoise, vec2( atan( hR.x, hR.z ) * 1.9, hR.y * 0.55 ) ).r;
        float hB = texture2D( uNoise, vec2( ( hR.x + hR.z ) * 5.3, ( hR.y - hR.z * 0.4 ) * 1.3 ) ).r;
        float hStrand = ( hA * 0.45 + hB * 0.55 - 0.5 ) * 2.0;
        diffuseColor.rgb *= 1.0 + hStrand * 0.55 * hFur;`,
      )
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${BUMP.body}`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uCoat;");
  }
  if (surface === "fur") {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uFurLen;\nuniform float uNear;\nvarying float vFur;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vFur = ( float( gl_InstanceID ) + 1.0 ) / ${FUR_LAYERS}.0;
        transformed += normal * uFurLen * vFur;`,
      )
      // Hair hangs: the tips sink, whatever way the limb points.
      .replace("#include <skinning_vertex>", "#include <skinning_vertex>\ntransformed.y -= uFurLen * 0.55 * vFur * vFur;")
      // Far away half the layers read the same; right at the lens the body is see-through and needs none.
      .replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
        if ( ( - mvPosition.z > 7.0 && gl_InstanceID % 2 == 0 ) || - mvPosition.z < uNear - 0.6 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFur;\nuniform float uFurLen;")
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          vec3 fP = vRest / ( 0.016 + uFurLen * 0.2 );
          float hPale = step( 0.3, diffuseColor.g );
          vec3 fC = floor( fP );
          vec3 fH = fract( sin( vec3( dot( fC, vec3( 127.1, 311.7, 74.7 ) ), dot( fC, vec3( 269.5, 183.3, 246.1 ) ), dot( fC, vec3( 113.5, 271.9, 124.6 ) ) ) ) * 43758.5453 );
          float fD = length( fract( fP ) - 0.5 - ( fH - 0.5 ) * 0.55 );
          if ( fD > 0.74 * ( 1.0 - vFur / ( 0.55 + 0.5 * fH.x ) ) ) discard;
          diffuseColor.rgb *= mix( mix( 0.4, 0.74, hPale ), mix( 1.35, 1.04, hPale ), vFur ) * ( 0.88 + 0.2 * fH.y );
        }`,
      );
  }
  if (NEEDS_WORLD[surface]) {
    shader.uniforms.uNoise = { value: noiseMap() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;")
      .replace(
        "#include <fog_vertex>",
        /* glsl */ `#include <fog_vertex>
        {
          vec4 wP = vec4( transformed, 1.0 );
          vec3 wN = objectNormal;
          #ifdef USE_INSTANCING
            wP = instanceMatrix * wP;
            wN = mat3( instanceMatrix ) * wN;
          #endif
          vWPos = ( modelMatrix * wP ).xyz;
          vWNor = mat3( modelMatrix ) * wN;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nuniform sampler2D uNoise;\nuniform float uTime;")
      .replace("#include <color_fragment>", `#include <color_fragment>\n${ALBEDO[surface] ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${BUMP[surface] ?? ""}`);
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <opaque_fragment>",
    /* glsl */ `${SHINE[surface] ?? ""}
      {
        // The sky wraps around every outline, stronger from above.
        float rF = 1.0 - max( dot( normal, normalize( vViewPosition ) ), 0.0 );
        float rUp = dot( normal, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) * 0.5 + 0.5;
        outgoingLight += vec3( 0.5, 0.66, 1.0 ) * rF * rF * rF * rUp * ${RIM[surface]};
      }
      #include <opaque_fragment>`,
  );
}

/** Soft light instead of three flat steps: a gentle wrap past the edge, as snow and fur scatter light. */
export function softRamp(): THREE.DataTexture {
  const px = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const ndl = (i / 63) * 2 - 1;
    const v = Math.max(0, (ndl + 0.16) / 1.16);
    px[i] = Math.round(255 * Math.pow(v, 1.12));
  }
  const t = new THREE.DataTexture(px, 64, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Haze that glows toward the sun and lies thicker in the low ground. Replaces three.js' fog for every material. */
export function installHaze() {
  if (!CINE) return;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex = "#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogView;\n#endif";
  C.fog_vertex = "#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogView = mvPosition.xyz;\n#endif";
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor;
    varying float vFogDepth;
    varying vec3 vFogView;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    #else
      float fogT = clamp( vFogDepth / fogFar, 0.0, 1.0 );
      float fogFactor = max( smoothstep( fogNear, fogFar, vFogDepth ), 1.0 - exp( - fogT * fogT * 2.6 ) );
    #endif
    vec3 fogDir = normalize( vFogView );
    float fogSun = max( dot( fogDir, normalize( ( viewMatrix * vec4( ${SUN_GLSL}, 0.0 ) ).xyz ) ), 0.0 );
    vec3 fogTint = fogColor + vec3( 0.85, 0.36, 0.14 ) * ( fogSun * fogSun * fogSun * 0.55 );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
  #endif`;
}
installHaze();

// ---------------------------------------------------------------- geometry

/** A box with its edges cut and shaded round: the edge catches the light, which is what makes a thing look solid. */
export function bevelBox(w: number, h: number, d: number, bevel = Math.min(0.09, Math.min(w, h, d) * 0.2)): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  /** Vertex of corner (sx, sy, sz) on the face of axis a. */
  const id = (a: number, s: readonly number[]) => a * 8 + (s[0] > 0 ? 1 : 0) + (s[1] > 0 ? 2 : 0) + (s[2] > 0 ? 4 : 0);
  for (let a = 0; a < 3; a++)
    for (let k = 0; k < 8; k++) {
      const s = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
      for (let c = 0; c < 3; c++) {
        pos.push(s[c] * (half[c] - (c === a ? 0 : bevel)));
        nor.push(c === a ? s[c] : 0);
      }
    }
  /** Push a triangle wound to face away from the middle of the box. */
  const tri = (a: number, b: number, c: number) => {
    const P = (i: number) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const [p, q, r] = [P(a), P(b), P(c)];
    const u = q.map((v, i) => v - p[i]);
    const v = r.map((t, i) => t - p[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = n[0] * (p[0] + q[0] + r[0]) + n[1] * (p[1] + q[1] + r[1]) + n[2] * (p[2] + q[2] + r[2]);
    if (out >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const signs = [-1, 1];
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const c = (a + 2) % 3;
    const S = (sa: number, sb: number, sc: number) => {
      const s = [0, 0, 0];
      s[a] = sa;
      s[b] = sb;
      s[c] = sc;
      return s;
    };
    for (const sa of signs) {
      const [p, q, r, t] = [id(a, S(sa, -1, -1)), id(a, S(sa, 1, -1)), id(a, S(sa, 1, 1)), id(a, S(sa, -1, 1))];
      tri(p, q, r);
      tri(p, r, t);
    }
    // The edge that runs along axis a, between the faces of b and c.
    for (const sb of signs)
      for (const sc of signs) {
        const [p, q, r, t] = [id(b, S(-1, sb, sc)), id(b, S(1, sb, sc)), id(c, S(1, sb, sc)), id(c, S(-1, sb, sc))];
        tri(p, q, r);
        tri(p, r, t);
      }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) tri(id(0, [x, y, z]), id(1, [x, y, z]), id(2, [x, y, z]));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

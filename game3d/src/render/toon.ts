// The look: flat cel shading + thick ink outlines (inverted hull). Everything visible is built from
// primitives through this file, so the whole game shares one ramp, one outline shader and one palette.
//
// Performance rules baked in here (target: Intel HD 520, < 150 draw calls):
//  - A character is ONE skinned mesh and ONE draw call however many parts it has: all parts are
//    merged with rigid 1-bone skinning, and the ink outline hull and the unlit glow parts (eyes,
//    ember cracks) live in the same geometry, told apart by a per-vertex `aKind` attribute.
//  - Static scenery is merged into a single geometry with vertex colors (mergeParts) or instanced.
//  - No textures on characters: color lives in vertex colors.

import * as THREE from "three";
import { COLOR } from "../config";
import { bevelBox, CINE, cineShader, FUR_LAYERS, RIG_INK, softRamp, type Surface } from "./look";

export type V3 = readonly [number, number, number];

// ---------------------------------------------------------------- materials

let ramp: THREE.DataTexture | null = null;

/**
 * The shared 3-step cel ramp: shadow, a thin mid band at the terminator, lit. Used by every toon
 * material. 16 texels wide so the steps sit where we want them: the side facing the key light is
 * flat lit color, the far side flat shadow (ambient only).
 */
export function gradientMap(): THREE.DataTexture {
  if (!ramp && CINE) ramp = softRamp();
  if (!ramp) {
    const SHADOW = 0;
    const MID = 140;
    const LIT = 255;
    const px = new Uint8Array(16);
    for (let i = 0; i < 16; i++) px[i] = i < 6 ? SHADOW : i < 8 ? MID : LIT;
    ramp = new THREE.DataTexture(px, 16, 1, THREE.RedFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.generateMipmaps = false;
    ramp.needsUpdate = true;
  }
  return ramp;
}

/**
 * Cel-shaded material. Pass `vertexColors: true` for merged geometry (the usual case).
 * Every toon material can be flat-tinted with setTint() (hit flash, telegraph flicker).
 *
 * `rig: true` is the character variant used by RigInstance. Its geometry carries an `aKind`
 * attribute per vertex: 0 = lit toon surface, 1 = unlit glow (eyes, ember cracks), 2 = ink outline
 * hull (pushed out along the normal, triangles wound inside-out). That puts a whole character,
 * outline and glow included, in ONE draw call.
 */
export function toonMat(o: { color?: number; vertexColors?: boolean; rig?: boolean; outline?: number; surface?: Surface; fur?: { of: THREE.MeshToonMaterial; length: number } } = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({ color: o.color ?? 0xffffff, vertexColors: o.vertexColors ?? false, gradientMap: gradientMap() });
  // Fur is lit, tinted and faded together with the body it grows on: it shares those values.
  const body = o.fur?.of.userData;
  const tint = (body?.tint as { value: THREE.Vector4 }) ?? { value: new THREE.Vector4(1, 1, 1, 0) };
  const glow = (body?.glow as { value: number }) ?? { value: 1 };
  const boneBase = (body?.boneBase as { value: number }) ?? { value: 0 };
  const coat = { value: 1 };
  const lift = { value: 0 };
  mat.userData.lift = lift;
  mat.userData.coat = coat;
  mat.userData.tint = tint;
  mat.userData.glow = glow;
  mat.userData.boneBase = boneBase;
  const rig = o.rig === true;
  const surface: Surface = o.surface ?? (rig ? "body" : "plain");
  mat.userData.surface = surface;
  const near = (body?.near as { value: number }) ?? { value: 0 };
  mat.userData.near = near;
  const seen = (body?.seen as { value: number }) ?? { value: 1 };
  mat.userData.seen = seen;
  if (rig) mat.defines = { ...mat.defines, WHITEOUT_RIG: "" };
  const width = o.outline ?? OUTLINE.character;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = tint;
    shader.uniforms.uCoat = coat;
    if (o.fur) shader.uniforms.uFurLen = { value: o.fur.length };
    if (rig) {
      shader.uniforms.uGlow = glow;
      shader.uniforms.uOutline = { value: width * RIG_INK };
      shader.uniforms.uNear = near;
      shader.uniforms.uSeen = seen;
      shader.uniforms.uInk = { value: new THREE.Color(COLOR.ink) };
      shader.uniforms.uBoneBase = boneBase;
      shader.vertexShader = shader.vertexShader
        .replace("#include <skinning_pars_vertex>", RIG_SKINNING_PARS)
        .replace("#include <common>", "#include <common>\nattribute float aKind;\nuniform float uOutline;\nvarying float vKind;")
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `#include <begin_vertex>
          vKind = aKind;
          if ( aKind > 1.5 ) {
            // Outline hull. Thickness grows with distance so the line stays readable, within limits.
            vec4 oMv = modelViewMatrix * vec4( position, 1.0 );
            float oK = clamp( -oMv.z / 7.0, 0.75, 2.4 );
            transformed += normalize( normal ) * uOutline * oK;
            ${RIG_INK === 0 ? "transformed = vec3( 0.0 );" : ""}
          }`,
        );
    }
    if (CINE && rig && !o.fur) {
      // Faces and glowing cracks lie on the skin, under the hair: draw them as if they lay on top of it.
      shader.uniforms.uLift = lift;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uLift;")
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nif ( aKind > 0.1 && aKind < 1.5 ) { vec4 lP = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - uLift / max( length( mvPosition.xyz ), 0.5 ) ), 1.0 ); gl_Position.z = lP.z / lP.w * gl_Position.w; }",
        );
    }
    if (CINE) cineShader(shader, surface);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#define GLOW_GAIN ${CINE ? "2.4" : "1.0"}
#include <common>\nuniform vec4 uTint;${rig ? "\nuniform float uGlow;\n#define HOT GLOW_GAIN\nuniform vec3 uInk;\nuniform float uNear;\nuniform float uSeen;\nvarying float vKind;" : ""}`)
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        ${rig ? (o.fur ? `if ( vViewPosition.z < uNear || ( uSeen < 1.0 && ${DITHER} >= uSeen ) ) discard;` : NEAR_FADE) : ""}`,
      )
      .replace(
        "#include <opaque_fragment>",
        `${
          CINE
            ? // A flash of light over the body, strongest round its edge: a solid fill hides the whole fight when the body is a boss.
              `float tRim = 1.0 - max( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0 );
        outgoingLight = outgoingLight * ( 1.0 - 0.3 * uTint.a ) + uTint.rgb * uTint.a * ( 0.13 + 0.95 * tRim * tRim * tRim );`
            : "outgoingLight = mix( outgoingLight, uTint.rgb, uTint.a );"
        }
        ${rig ? "if ( vKind > 1.5 ) outgoingLight = uInk; else if ( vKind > 0.5 ) outgoingLight = vColor.rgb * uGlow * HOT;" : ""}
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => (rig ? `whiteout-toon-rig-${surface}` : `whiteout-toon-${surface}`);
  return mat;
}

const _tint = new THREE.Color();
const DITHER = "fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) )";
/** Big bodies: drop pixels in a fine pattern the closer they are to the lens, so the camera never stares into a wall of fur. */
const NEAR_FADE = /* glsl */ `if ( uNear > 0.0 || uSeen < 1.0 ) {
          float keep = uSeen * ( uNear > 0.0 ? smoothstep( uNear * 0.45, uNear, vViewPosition.z ) : 1.0 );
          if ( ${DITHER} >= keep ) discard;
        }`;
/** Start fading a character's surface when it is nearer to the camera than this many meters (0 = never). */
export function setNearFade(mat: THREE.MeshToonMaterial, meters: number) {
  (mat.userData.near as { value: number }).value = meters;
}
/**
 * Fill a toon material with a flat color: `strength` 1 = solid (what the 2D game's FILL tint did),
 * 0 or `color` null = off.
 */
export function setTint(mat: THREE.MeshToonMaterial, color: number | null, strength = 1) {
  const t = (mat.userData.tint as { value: THREE.Vector4 }).value;
  if (color === null || strength <= 0) {
    t.w = 0;
    return;
  }
  _tint.setHex(color);
  t.set(_tint.r, _tint.g, _tint.b, Math.min(1, strength));
}

/** Ink outline widths in meters (at about 7 m from the camera; the shader thickens them with distance). */
export const OUTLINE = { thin: 0.018, character: 0.03, prop: 0.05, big: 0.075 } as const;

/**
 * Inverted-hull outline: back faces only, pushed out along the normal, flat ink. Works with skinning
 * and instancing. All outline materials share one shader program; only the width uniform differs.
 */
export function outlineMat(width: number = OUTLINE.character, color: number = COLOR.ink): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  // The cine look has no ink on scenery: the light draws the edges.
  if (CINE) mat.visible = false;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutline = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uOutline;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        vec3 transformed = vec3( position );
        {
          #ifdef USE_INSTANCING
            vec4 oMv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
          #else
            vec4 oMv = modelViewMatrix * vec4( position, 1.0 );
          #endif
          // Keep the line readable far away without letting it swallow distant shapes.
          float oK = clamp( -oMv.z / 7.0, 0.75, 2.4 );
          transformed += normalize( normal ) * uOutline * oK;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "whiteout-outline";
  return mat;
}

// ---------------------------------------------------------------- primitives

/** Low-poly primitive presets. Keep segment counts low: spheres 12-16 around. */
export const G = {
  ball: (r = 1, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h),
  box: (w = 1, h = 1, d = 1): THREE.BufferGeometry => (CINE ? bevelBox(w, h, d) : new THREE.BoxGeometry(w, h, d)),
  /** Cone with its base at y = -h/2 and tip at y = +h/2. */
  cone: (r = 1, h = 1, seg = 8) => new THREE.ConeGeometry(r, h, seg),
  cyl: (rTop = 1, rBot = 1, h = 1, seg = 10) => new THREE.CylinderGeometry(rTop, rBot, h, seg),
  /** Capsule along Y. `len` is the straight middle part; total height = len + 2r. */
  capsule: (r = 0.5, len = 1, seg = 8) => new THREE.CapsuleGeometry(r, len, 3, seg),
  /** Faceted rock / crystal lump. Detail 0 = 20 faces, 1 = 80. */
  ico: (r = 1, detail = 0) => new THREE.IcosahedronGeometry(r, detail),
  octa: (r = 1) => new THREE.OctahedronGeometry(r, 0),
  torus: (r = 1, tube = 0.2, radial = 6, tubular = 14, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, radial, tubular, arc),
  disc: (r = 1, seg = 20) => new THREE.CircleGeometry(r, seg),
} as const;

// ---------------------------------------------------------------- merging

export interface PartOpts {
  /** Vertex color (hex, sRGB). */
  color: number;
  /** Where the primitive goes, in model space. */
  pos?: V3;
  /** Euler XYZ rotation in radians. */
  rot?: V3;
  /** Uniform or per-axis scale. A negative axis mirrors the part (winding is fixed for you). */
  scale?: number | V3;
  /** Brighter than its color by this factor: lamps. Only the cine look shows it (toon would clip to white). */
  glow?: number;
  /** Faceted shading (ice, rock). Default is smooth. */
  flat?: boolean;
}

interface Baked {
  pos: Float32Array;
  nor: Float32Array;
  idx: Uint32Array;
  color: THREE.Color;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function bake(src: THREE.BufferGeometry, o: PartOpts): Baked {
  let g = src.clone();
  if (o.flat) {
    if (g.index) g = g.toNonIndexed();
    g.computeVertexNormals();
  }
  const sc = o.scale ?? 1;
  if (typeof sc === "number") _s.set(sc, sc, sc);
  else _s.set(sc[0], sc[1], sc[2]);
  _e.set(o.rot?.[0] ?? 0, o.rot?.[1] ?? 0, o.rot?.[2] ?? 0);
  _q.setFromEuler(_e);
  _p.set(o.pos?.[0] ?? 0, o.pos?.[1] ?? 0, o.pos?.[2] ?? 0);
  _m.compose(_p, _q, _s);
  g.applyMatrix4(_m);
  const pos = g.getAttribute("position").array as Float32Array;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const nor = g.getAttribute("normal").array as Float32Array;
  const n = pos.length / 3;
  let idx: Uint32Array;
  if (g.index) idx = Uint32Array.from(g.index.array as ArrayLike<number>);
  else {
    idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
  }
  // Mirrored parts come out inside-out: flip the triangles back.
  if (_m.determinant() < 0) {
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
  }
  const out = { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx, color: new THREE.Color(o.color).multiplyScalar(CINE ? (o.glow ?? 1) : 1) };
  g.dispose();
  return out;
}

interface Chunk extends Baked {
  bone: number;
  /** Lies on the skin (faces, marks): drawn over the hair in the cine look. */
  painted?: boolean;
}

function assemble(chunks: Chunk[], withColor: boolean, withSkin: boolean, smoothOutline: boolean): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const c of chunks) {
    nv += c.pos.length / 3;
    ni += c.idx.length;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const col = withColor ? new Float32Array(nv * 3) : null;
  const skinI = withSkin ? new Uint16Array(nv * 4) : null;
  const skinW = withSkin ? new Float32Array(nv * 4) : null;
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0;
  let k = 0;
  for (const c of chunks) {
    const n = c.pos.length / 3;
    pos.set(c.pos, v * 3);
    nor.set(c.nor, v * 3);
    for (let i = 0; i < n; i++) {
      if (col) {
        col[(v + i) * 3] = c.color.r;
        col[(v + i) * 3 + 1] = c.color.g;
        col[(v + i) * 3 + 2] = c.color.b;
      }
      if (skinI && skinW) {
        skinI[(v + i) * 4] = c.bone;
        skinW[(v + i) * 4] = 1;
      }
    }
    for (let i = 0; i < c.idx.length; i++) idx[k + i] = c.idx[i] + v;
    v += n;
    k += c.idx.length;
  }
  if (smoothOutline) {
    // Average normals of vertices that share a position (per bone), so hard edges and cone tips
    // get a closed hull instead of cracks.
    const acc = new Map<string, [number, number, number]>();
    const keys: string[] = new Array(nv);
    let vi = 0;
    for (const c of chunks) {
      const n = c.pos.length / 3;
      for (let i = 0; i < n; i++, vi++) {
        const key = `${c.bone}|${Math.round(pos[vi * 3] * 4000)}|${Math.round(pos[vi * 3 + 1] * 4000)}|${Math.round(pos[vi * 3 + 2] * 4000)}`;
        keys[vi] = key;
        const a = acc.get(key);
        if (a) {
          a[0] += nor[vi * 3];
          a[1] += nor[vi * 3 + 1];
          a[2] += nor[vi * 3 + 2];
        } else acc.set(key, [nor[vi * 3], nor[vi * 3 + 1], nor[vi * 3 + 2]]);
      }
    }
    for (let i = 0; i < nv; i++) {
      const a = acc.get(keys[i])!;
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      nor[i * 3] = a[0] / l;
      nor[i * 3 + 1] = a[1] / l;
      nor[i * 3 + 2] = a[2] / l;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  if (skinI && skinW) {
    g.setAttribute("skinIndex", new THREE.BufferAttribute(skinI, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(skinW, 4));
  }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export interface StaticPart extends PartOpts {
  geo: THREE.BufferGeometry;
  /** Leave this part out of the outline hull (decals, tiny details). Default: outlined. */
  outline?: boolean;
}

export interface MergedGeo {
  /** position + normal + color. Draw with toonMat({ vertexColors: true }). */
  fill: THREE.BufferGeometry;
  /** Hull geometry for outlineMat(), or null if no part asked for an outline. */
  hull: THREE.BufferGeometry | null;
}

/** Merge static parts into one vertex-colored geometry (+ its outline hull). One draw call each. */
export function mergeParts(parts: StaticPart[]): MergedGeo {
  const chunks: Chunk[] = [];
  const hull: Chunk[] = [];
  for (const p of parts) {
    const c: Chunk = { ...bake(p.geo, p), bone: 0 };
    chunks.push(c);
    if (p.outline !== false) hull.push(c);
  }
  return {
    fill: assemble(chunks, true, false, false),
    hull: hull.length ? assemble(hull, false, false, true) : null,
  };
}

/**
 * Build an outlined static object: a toon mesh and its ink hull in one Group (2 draw calls).
 * `outline: false` skips the hull.
 */
export function staticMesh(parts: StaticPart[], o: { outline?: number | false; surface?: Surface } = {}): THREE.Group {
  const { fill, hull } = mergeParts(parts);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(fill, toonMat({ vertexColors: true, surface: o.surface })));
  if (hull && o.outline !== false) {
    const line = new THREE.Mesh(hull, outlineMat(o.outline ?? OUTLINE.prop));
    line.renderOrder = 1; // after the surfaces, so hidden hull pixels fail the depth test early
    group.add(line);
  }
  return group;
}

/**
 * Many copies of one outlined shape in 2 draw calls. Set transforms with `setAt`, then `commit()`.
 * Lower `count` to draw fewer (it never exceeds `max`).
 */
export class InstancedProp {
  readonly group = new THREE.Group();
  readonly fill: THREE.InstancedMesh;
  readonly hull: THREE.InstancedMesh | null;

  constructor(parts: StaticPart[], max: number, o: { outline?: number | false; material?: THREE.Material } = {}) {
    const geo = mergeParts(parts);
    this.fill = new THREE.InstancedMesh(geo.fill, o.material ?? toonMat({ vertexColors: true }), max);
    this.fill.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fill.frustumCulled = false;
    this.group.add(this.fill);
    if (geo.hull && o.outline !== false) {
      this.hull = new THREE.InstancedMesh(geo.hull, outlineMat(o.outline ?? OUTLINE.prop), max);
      // Share the transforms: one upload, two draws.
      this.hull.instanceMatrix = this.fill.instanceMatrix;
      this.hull.frustumCulled = false;
      this.hull.renderOrder = 1;
      this.group.add(this.hull);
    } else this.hull = null;
    this.count = 0;
  }

  get count() {
    return this.fill.count;
  }
  set count(n: number) {
    this.fill.count = n;
    if (this.hull) this.hull.count = n;
    this.group.visible = n > 0;
  }

  setAt(i: number, matrix: THREE.Matrix4) {
    this.fill.setMatrixAt(i, matrix);
  }

  commit() {
    this.fill.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.fill.geometry.dispose();
    (this.fill.material as THREE.Material).dispose();
    this.hull?.geometry.dispose();
    (this.hull?.material as THREE.Material | undefined)?.dispose();
  }
}

// ---------------------------------------------------------------- shared bone texture
//
// three.js gives every skeleton its own bone texture and uploads each one every frame. On the
// target GPU that upload, not the drawing, was the biggest cost of having many characters. So all
// characters write their bone matrices into ONE float texture, which is uploaded once per frame,
// and each character's shader reads from its own offset (uBoneBase).

const BONE_W = 64;
const BONE_H = 32;
/** 4 texels per matrix. */
const MAX_BONES = (BONE_W * BONE_H) / 4;
let boneData: Float32Array | null = null;
let boneTexture: THREE.DataTexture | null = null;
const boneFree: { start: number; n: number }[] = [];

function sharedBones(): { data: Float32Array; texture: THREE.DataTexture } {
  if (!boneTexture || !boneData) {
    boneData = new Float32Array(BONE_W * BONE_H * 4);
    boneTexture = new THREE.DataTexture(boneData, BONE_W, BONE_H, THREE.RGBAFormat, THREE.FloatType);
    boneTexture.needsUpdate = true;
    boneFree.length = 0;
    boneFree.push({ start: 0, n: MAX_BONES });
  }
  return { data: boneData, texture: boneTexture };
}

/** Reserve `n` bone slots. Returns the first slot, or -1 when the texture is full. */
function allocBones(n: number): number {
  sharedBones();
  for (let i = 0; i < boneFree.length; i++) {
    const f = boneFree[i];
    if (f.n < n) continue;
    const start = f.start;
    f.start += n;
    f.n -= n;
    if (f.n === 0) boneFree.splice(i, 1);
    return start;
  }
  return -1;
}

function freeBones(start: number, n: number) {
  boneFree.push({ start, n });
  // Keep the list sorted and merge neighbours, so slots do not fragment as enemies come and go.
  boneFree.sort((a, b) => a.start - b.start);
  for (let i = boneFree.length - 1; i > 0; i--) {
    const a = boneFree[i - 1];
    const b = boneFree[i];
    if (a.start + a.n === b.start) {
      a.n += b.n;
      boneFree.splice(i, 1);
    }
  }
}

/** three.js' skinning_pars_vertex chunk, reading bones from an offset in the shared texture. */
const RIG_SKINNING_PARS = /* glsl */ `
#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	uniform int uBoneBase;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = ( int( i ) + uBoneBase ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif
`;

// ---------------------------------------------------------------- rigged characters

export interface RigPartOpts extends PartOpts {
  /** Bone this part is rigidly attached to. Default: "root". */
  bone?: string;
  /** "glow" parts are unlit and never outlined: eyes, ember cracks, anything that should shine. */
  layer?: "toon" | "glow";
  /** Ink outline for this part. Default: true for toon parts. */
  outline?: boolean;
}

interface BoneDef {
  name: string;
  parent: number;
  pos: V3;
}

/**
 * Character builder. Declare bones (pivots in model space, in the rest pose), add primitive parts in
 * model space and say which bone each follows. build() merges everything into one shared geometry;
 * spawn() makes an instance (its own bones and materials, shared geometry).
 *
 * Model space: +Y up, the character FACES +Z, feet on y = 0, units are meters.
 */
export class Rig {
  private defs: BoneDef[] = [{ name: "root", parent: -1, pos: [0, 0, 0] }];
  private names = new Map<string, number>([["root", 0]]);
  private toon: Chunk[] = [];
  private hull: Chunk[] = [];
  private glow: Chunk[] = [];
  /** Cine look: grow real hair on the parts of this color, this long (meters). Painted-on parts (no outline) stay bare. */
  fur: { color: number; length: number } | null = null;

  /** Declare a bone. `pos` is its pivot in model space. Declare parents before children. */
  bone(name: string, parent: string, pos: V3): this {
    const p = this.names.get(parent);
    if (p === undefined) throw new Error(`Rig: unknown parent bone "${parent}"`);
    if (this.names.has(name)) throw new Error(`Rig: duplicate bone "${name}"`);
    this.names.set(name, this.defs.length);
    this.defs.push({ name, parent: p, pos });
    return this;
  }

  /** Pivot of a bone in model space (handy for placing parts relative to it). */
  pivot(name: string): V3 {
    const i = this.names.get(name);
    if (i === undefined) throw new Error(`Rig: unknown bone "${name}"`);
    return this.defs[i].pos;
  }

  /** Add a primitive. `pos` / `rot` / `scale` are in model space (not relative to the bone). */
  add(geo: THREE.BufferGeometry, o: RigPartOpts): this {
    const bone = this.names.get(o.bone ?? "root");
    if (bone === undefined) throw new Error(`Rig: unknown bone "${o.bone}"`);
    const c: Chunk = { ...bake(geo, o), bone, painted: o.outline === false };
    if (o.layer === "glow") this.glow.push(c);
    else {
      this.toon.push(c);
      if (o.outline !== false) this.hull.push(c);
    }
    return this;
  }

  build(): RigBlueprint {
    if (!this.toon.length) throw new Error("Rig: no toon parts");
    const skin0 = this.toon.filter((c) => !c.painted);
    const painted = this.toon.filter((c) => c.painted);
    const layers: Layer[] = [];
    if (skin0.length) layers.push({ geo: assemble(skin0, true, true, false), kind: 0, flip: false });
    if (painted.length) layers.push({ geo: assemble(painted, true, true, false), kind: 0.3, flip: false });
    if (this.glow.length) layers.push({ geo: assemble(this.glow, true, true, false), kind: 1, flip: false });
    // The hull goes last, so the surface in front of it is already in the depth buffer.
    if (this.hull.length) layers.push({ geo: assemble(this.hull, false, true, true), kind: 2, flip: true });
    const bp = new RigBlueprint(combine(layers), this.defs);
    bp.geometry.userData.height = bp.geometry.boundingBox?.max.y ?? 1;
    if (CINE && this.fur) {
      const hex = new THREE.Color(this.fur.color).getHex();
      const skin = this.hull.filter((c) => c.color.getHex() === hex);
      if (skin.length) {
        const g = combine([{ geo: assemble(skin, true, true, false), kind: 0, flip: false }]);
        const many = new THREE.InstancedBufferGeometry();
        for (const n of Object.keys(g.attributes)) many.setAttribute(n, g.getAttribute(n));
        many.setIndex(g.index);
        many.instanceCount = FUR_LAYERS;
        bp.fur = { geometry: many, length: this.fur.length };
      }
    }
    return bp;
  }
}

interface Layer {
  geo: THREE.BufferGeometry;
  /** 0 = toon, 0.3 = toon painted on the skin, 1 = glow, 2 = outline hull. */
  kind: number;
  /** Reverse the triangle winding (the hull is seen from inside). */
  flip: boolean;
}

/** Join the layers of a character into one indexed geometry with an `aKind` attribute. */
function combine(layers: Layer[]): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const l of layers) {
    nv += l.geo.getAttribute("position").count;
    ni += l.geo.index!.count;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const skinI = new Uint16Array(nv * 4);
  const skinW = new Float32Array(nv * 4);
  const kind = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0;
  let k = 0;
  for (const l of layers) {
    const g = l.geo;
    const n = g.getAttribute("position").count;
    pos.set(g.getAttribute("position").array as Float32Array, v * 3);
    nor.set(g.getAttribute("normal").array as Float32Array, v * 3);
    const c = g.getAttribute("color");
    if (c) col.set(c.array as Float32Array, v * 3);
    skinI.set(g.getAttribute("skinIndex").array as Uint16Array, v * 4);
    skinW.set(g.getAttribute("skinWeight").array as Float32Array, v * 4);
    kind.fill(l.kind, v, v + n);
    const src = g.index!.array;
    for (let i = 0; i < src.length; i += 3) {
      idx[k + i] = src[i] + v;
      idx[k + i + 1] = src[l.flip ? i + 2 : i + 1] + v;
      idx[k + i + 2] = src[l.flip ? i + 1 : i + 2] + v;
    }
    v += n;
    k += src.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.setAttribute("skinIndex", new THREE.BufferAttribute(skinI, 4));
  out.setAttribute("skinWeight", new THREE.BufferAttribute(skinW, 4));
  out.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Shared geometry of one character type. Build once (module level), spawn many. */
export class RigBlueprint {
  /** Hair layers (cine look only). */
  fur: { geometry: THREE.InstancedBufferGeometry; length: number } | null = null;
  constructor(
    /** Surface, glow parts and outline hull in one geometry (see toonMat's `rig` variant). */
    readonly geometry: THREE.BufferGeometry,
    private defs: BoneDef[],
  ) {}

  /** Triangles drawn per instance (surface + glow + outline hull). */
  get triangles(): number {
    return this.geometry.index ? this.geometry.index.count / 3 : 0;
  }

  spawn(o: { outline?: number } = {}): RigInstance {
    return new RigInstance(this, this.defs, o.outline ?? OUTLINE.character);
  }
}

const IDENTITY = new THREE.Matrix4();

/** Shadow pass for a character: same shared bone texture, without the ink hull. */
function rigDepth(boneBase: { value: number }): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoneBase = boneBase;
    shader.vertexShader = shader.vertexShader
      .replace("#include <skinning_pars_vertex>", RIG_SKINNING_PARS)
      .replace("#include <common>", "#include <common>\nattribute float aKind;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nif ( aKind > 1.5 ) transformed = vec3( 0.0 );");
  };
  mat.customProgramCacheKey = () => "whiteout-rig-depth";
  return mat;
}
/** How solid the colored telegraph flicker is (1 = the 2D game's flat fill). */
const WARN_FILL = 0.78;

/** One character on screen: ONE draw call, outline and glow included. Animate by moving `bones`. */
export class RigInstance {
  /** Add this to the scene (or to a parent you position). */
  readonly root = new THREE.Group();
  /** Bones by name. Rotate / move / scale these to animate. `bones.root` moves everything. */
  readonly bones: Record<string, THREE.Bone> = {};
  readonly toon: THREE.MeshToonMaterial;
  private skeleton: THREE.Skeleton;
  private hair: THREE.MeshToonMaterial | null = null;
  private boneBase = -1;
  private boneCount = 0;

  constructor(bp: RigBlueprint, defs: BoneDef[], outlineWidth: number) {
    const list = defs.map((d) => {
      const b = new THREE.Bone();
      b.name = d.name;
      this.bones[d.name] = b;
      return b;
    });
    defs.forEach((d, i) => {
      if (d.parent < 0) return;
      const pp = defs[d.parent].pos;
      list[i].position.set(d.pos[0] - pp[0], d.pos[1] - pp[1], d.pos[2] - pp[2]);
      list[d.parent].add(list[i]);
    });
    this.root.add(list[0]);
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(list);

    this.toon = toonMat({ vertexColors: true, rig: true, outline: outlineWidth });
    // Bone matrices go into the shared texture (one upload per frame for everybody). If it is
    // full (a viewer sheet with dozens of models), this skeleton keeps three.js' own texture.
    this.boneCount = list.length;
    this.boneBase = allocBones(list.length);
    if (this.boneBase >= 0) {
      const { data, texture } = sharedBones();
      this.skeleton.boneMatrices = data.subarray(this.boneBase * 16, (this.boneBase + list.length) * 16);
      this.skeleton.boneTexture = texture;
      (this.toon.userData.boneBase as { value: number }).value = this.boneBase;
    }
    const mesh = new THREE.SkinnedMesh(bp.geometry, this.toon);
    mesh.frustumCulled = false;
    mesh.bind(this.skeleton, IDENTITY);
    // Set from the start: changing this later makes the browser build the shader a second time, in the middle of a fight.
    mesh.receiveShadow = mesh.castShadow = CINE;
    if (CINE) mesh.customDepthMaterial = rigDepth(this.toon.userData.boneBase as { value: number });
    this.root.add(mesh);
    (this.toon.userData.coat as { value: number }).value = Math.max(0.3, (bp.geometry.userData.height as number) / 1.4);
    if (bp.fur) {
      (this.toon.userData.lift as { value: number }).value = bp.fur.length * 1.5;
      this.hair = toonMat({ vertexColors: true, rig: true, surface: "fur", fur: { of: this.toon, length: bp.fur.length } });
      const hair = new THREE.SkinnedMesh(bp.fur.geometry, this.hair);
      hair.frustumCulled = false;
      hair.userData.noShadow = true;
      hair.receiveShadow = true;
      hair.bind(this.skeleton, IDENTITY);
      this.root.add(hair);
    }
  }

  /**
   * Flat tint over the whole body, like the 2D game's sprite FILL tint. White = hit flash,
   * ember = telegraph warning, null = off. `strength` 1 = solid color. Glow parts and the outline
   * keep their own colors.
   */
  setTint(color: number | null, strength = 1) {
    // A full-strength colored fill (the telegraph flicker) keeps a little of the model's own
    // shading, so a big body stays a readable shape instead of a flat cut-out. White stays solid.
    setTint(this.toon, color, strength === 1 && color !== null && color !== 0xffffff ? WARN_FILL : strength);
  }

  /** Brightness of the glow parts: 1 = as authored, 0 = dark, > 1 = hotter. */
  setGlow(k: number) {
    (this.toon.userData.glow as { value: number }).value = k;
  }

  /** Fade the whole character (0..1). Used for the post-hit blink. */
  setOpacity(a: number) {
    const mat = this.toon;
    if (CINE) {
      // A fine pixel pattern instead of real transparency: hair and body fade together, and no new shader is needed.
      (mat.userData.seen as { value: number }).value = a < 0.999 ? a : 1;
      return;
    }
    const on = a < 0.999;
    if (mat.transparent !== on) {
      mat.transparent = on;
      mat.needsUpdate = true;
    }
    mat.opacity = a;
  }

  dispose() {
    this.root.removeFromParent();
    this.toon.dispose();
    this.hair?.dispose();
    if (this.boneBase >= 0) {
      // The texture is shared: hand the slots back and keep three.js from disposing it.
      freeBones(this.boneBase, this.boneCount);
      this.skeleton.boneTexture = null;
      this.boneBase = -1;
    }
    this.skeleton.dispose();
  }
}

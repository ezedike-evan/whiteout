// Everything flat and glowing, in three draw calls for the whole game:
//   Decals  one instanced quad batch: blob shadows, attack telegraphs (discs, cones, lines), shockwave
//           rings, slash crescents and after-image blobs. The shape is drawn in the fragment shader.
//   Walls   two instanced batches of faint vertical glow (round and straight), so a telegraph can
//           still be read at a shallow angle, e.g. in first-person.
//
// Usage per frame: begin(), push shapes in back-to-front order, end().

import * as THREE from "three";

const KIND = { disc: 0, sector: 1, ring: 2, strip: 3, blob: 4, crescent: 5 } as const;

/** Width of an arrow's shaft as a fraction of the arrow's full (head) width. */
export const ARROW_SHAFT = 0.7;

const DECAL_VERT = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aP1;
attribute vec4 aP2;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vP1;
varying vec4 vP2;
void main() {
  vUv = position.xz;
  vColor = aColor;
  vP1 = aP1;
  vP2 = aP2;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
}`;

// aP1 = (kind, a, b, c), aP2 = (d, e, f, g). Meaning per kind:
//   disc / sector : a = filled radius (0..1), b = fill alpha, c = rim alpha, d = rim width (0..1), e = half arc (sector)
//   ring          : a = line width (0..1), b = alpha
//   strip         : a = edge alpha, b = core alpha, c = fade of the far end (0..1); d = 1 draws an arrow (a = fill, b = rim)
//   blob          : a = solid core radius (0..1), b = alpha
//   crescent      : a = half arc, b = alpha, c = thickness (0..1)
const DECAL_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vP1;
varying vec4 vP2;
void main() {
  float kind = vP1.x;
  float r = length( vUv );
  float aa = max( fwidth( r ) * 1.25, 0.002 );
  float a = 0.0;
  if ( kind < 1.5 ) {
    float inFill = 1.0 - smoothstep( vP1.y - aa, vP1.y + aa, r );
    float rim = smoothstep( 1.0 - vP2.x - aa, 1.0 - vP2.x + aa, r ) * ( 1.0 - smoothstep( 1.0 - aa, 1.0, r ) );
    a = max( inFill * vP1.z, rim * vP1.w );
    if ( kind > 0.5 ) {
      float ang = abs( atan( vUv.y, vUv.x ) );
      float aw = max( fwidth( ang ) * 1.25, 0.004 );
      a *= 1.0 - smoothstep( vP2.y - aw, vP2.y + aw, ang );
    }
  } else if ( kind < 2.5 ) {
    a = smoothstep( 1.0 - vP1.y - aa, 1.0 - vP1.y + aa, r ) * ( 1.0 - smoothstep( 1.0 - aa, 1.0, r ) ) * vP1.z;
  } else if ( kind < 3.5 ) {
    float across = abs( vUv.y );
    if ( vP2.x > 0.5 ) {
      // Arrow: a bar that narrows to a point over its last part, filled, with a brighter edge.
      float head = 0.3;
      float halfW = vUv.x < 1.0 - 2.0 * head ? ${ARROW_SHAFT.toFixed(2)} : ( 1.0 - vUv.x ) / ( 2.0 * head );
      float inside = 1.0 - smoothstep( halfW - 0.07, halfW, across );
      float rim = smoothstep( halfW - 0.24, halfW - 0.1, across ) * inside;
      a = max( inside * vP1.y, rim * vP1.z ) * smoothstep( -1.0, -0.9, vUv.x );
    } else {
      float edge = 1.0 - smoothstep( 0.55, 1.0, across );
      float core = 1.0 - smoothstep( 0.12, 0.34, across );
      float ends = smoothstep( -1.0, -0.94, vUv.x ) * ( 1.0 - smoothstep( 1.0 - vP1.w, 1.0, vUv.x ) );
      a = max( edge * vP1.y, core * vP1.z ) * ends;
    }
  } else if ( kind < 4.5 ) {
    a = ( 1.0 - smoothstep( vP1.y, 1.0, r ) ) * vP1.z;
  } else {
    float ang = abs( atan( vUv.y, vUv.x ) );
    float k = clamp( ang / vP1.y, 0.0, 1.0 );
    float w = vP1.w * ( 1.0 - k * k );
    a = smoothstep( 1.0 - w - aa, 1.0 - w + aa, r ) * ( 1.0 - smoothstep( 1.0 - aa, 1.0, r ) ) * step( k, 0.999 ) * vP1.z;
  }
  if ( a * vColor.a < 0.004 ) discard;
  gl_FragColor = vec4( vColor.rgb, vColor.a * a );
  #include <colorspace_fragment>
}`;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _axisY = new THREE.Vector3(0, 1, 0);
const _qTilt = new THREE.Quaternion();
const _axisZ = new THREE.Vector3(0, 0, 1);
const _axisX = new THREE.Vector3(1, 0, 0);
/** Rotates the ground-plane quad to stand up facing +Z, for billboards. */
const UPRIGHT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

export class Decals {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private color: Float32Array;
  private p1: Float32Array;
  private p2: Float32Array;
  private aColor: THREE.InstancedBufferAttribute;
  private aP1: THREE.InstancedBufferAttribute;
  private aP2: THREE.InstancedBufferAttribute;
  /** Camera orientation for billboards. Set before begin(). */
  readonly billboard = new THREE.Quaternion();

  constructor(readonly max = 320) {
    // A quad lying on the ground: x and z from -1 to 1.
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    this.color = new Float32Array(max * 4);
    this.p1 = new Float32Array(max * 4);
    this.p2 = new Float32Array(max * 4);
    this.aColor = new THREE.InstancedBufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.aP1 = new THREE.InstancedBufferAttribute(this.p1, 4).setUsage(THREE.DynamicDrawUsage);
    this.aP2 = new THREE.InstancedBufferAttribute(this.p2, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aColor", this.aColor);
    g.setAttribute("aP1", this.aP1);
    g.setAttribute("aP2", this.aP2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
  }

  begin() {
    this.n = 0;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aP1.needsUpdate = true;
    this.aP2.needsUpdate = true;
  }

  private put(color: number, alpha: number, kind: number, a: number, b: number, c: number, d = 0, e = 0): boolean {
    if (this.n >= this.max || alpha <= 0) return false;
    const i = this.n++;
    this.mesh.setMatrixAt(i, _m);
    _c.setHex(color);
    const o = i * 4;
    this.color[o] = _c.r;
    this.color[o + 1] = _c.g;
    this.color[o + 2] = _c.b;
    this.color[o + 3] = alpha;
    this.p1[o] = kind;
    this.p1[o + 1] = a;
    this.p1[o + 2] = b;
    this.p1[o + 3] = c;
    this.p2[o] = d;
    this.p2[o + 1] = e;
    this.p2[o + 2] = 0;
    this.p2[o + 3] = 0;
    return true;
  }

  private ground(x: number, y: number, z: number, angle: number, sx: number, sz: number) {
    _q.setFromAxisAngle(_axisY, -angle);
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, 1, sz));
  }

  /**
   * Circle on the ground: filled out to `fill` (0..1 of the radius) and a rim line at the edge.
   * `rimWidth` is in meters.
   */
  disc(x: number, z: number, radius: number, color: number, fill: number, fillAlpha: number, rimAlpha: number, rimWidth = 0.09, y = 0.03) {
    this.ground(x, y, z, 0, radius, radius);
    this.put(color, 1, KIND.disc, fill, fillAlpha, rimAlpha, Math.min(0.5, rimWidth / radius));
  }

  /** Cone on the ground from (x, z) along `angle`, `arc` radians wide. */
  sector(x: number, z: number, radius: number, angle: number, arc: number, color: number, fill: number, fillAlpha: number, rimAlpha: number, rimWidth = 0.1, y = 0.03) {
    this.ground(x, y, z, angle, radius, radius);
    this.put(color, 1, KIND.sector, fill, fillAlpha, rimAlpha, Math.min(0.5, rimWidth / radius), arc / 2);
  }

  /** Thin ring of `radius` on the ground. `width` in meters. */
  ring(x: number, z: number, radius: number, width: number, color: number, alpha: number, y = 0.04) {
    if (radius <= 0.001) return;
    this.ground(x, y, z, 0, radius, radius);
    this.put(color, alpha, KIND.ring, Math.min(0.95, width / radius), 1, 0);
  }

  /** Line on the ground from a point along `angle`. `fade` (0..1) softens the far end. */
  strip(x: number, z: number, angle: number, length: number, width: number, color: number, edgeAlpha: number, coreAlpha: number, fade = 0.25, y = 0.035) {
    const half = length / 2;
    this.ground(x + Math.cos(angle) * half, y, z + Math.sin(angle) * half, angle, half, width / 2);
    this.put(color, 1, KIND.strip, edgeAlpha, coreAlpha, Math.max(0.02, fade));
  }

  /** Arrow on the ground from a point along `angle`: "something is about to dash along here". */
  arrow(x: number, z: number, angle: number, length: number, width: number, color: number, fillAlpha: number, rimAlpha: number, y = 0.035) {
    const half = length / 2;
    this.ground(x + Math.cos(angle) * half, y, z + Math.sin(angle) * half, angle, half, width / 2);
    this.put(color, 1, KIND.strip, fillAlpha, rimAlpha, 0.02, 1);
  }

  /** Soft round blob flat on the ground (shadows, glows). */
  blob(x: number, z: number, radius: number, color: number, alpha: number, core = 0.35, y = 0.02) {
    this.ground(x, y, z, 0, radius, radius);
    this.put(color, alpha, KIND.blob, core, 1, 0);
  }

  /** Soft round blob facing the camera (after-images). */
  orb(x: number, y: number, z: number, radius: number, color: number, alpha: number, core = 0.25) {
    _q.copy(this.billboard).multiply(UPRIGHT);
    _m.compose(_p.set(x, y, z), _q, _s.set(radius, 1, radius));
    this.put(color, alpha, KIND.blob, core, 1, 0);
  }

  /**
   * Crescent slash: an arc of `radius` centered on (x, y, z), opening along `angle`.
   * `tilt` lifts the far side, `roll` banks it left / right (radians).
   */
  crescent(x: number, y: number, z: number, radius: number, angle: number, halfArc: number, thickness: number, tilt: number, roll: number, color: number, alpha: number) {
    _q.setFromAxisAngle(_axisY, -angle);
    _q.multiply(_qTilt.setFromAxisAngle(_axisZ, tilt));
    _q.multiply(_qTilt.setFromAxisAngle(_axisX, roll));
    _m.compose(_p.set(x, y, z), _q, _s.set(radius, 1, radius));
    this.put(color, alpha, KIND.crescent, halfArc, 1, thickness);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------- vertical glow walls

const WALL_VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aArc;
varying vec4 vColor;
varying float vArc;
varying vec2 vXZ;
varying float vH;
void main() {
  vColor = aColor;
  vArc = aArc;
  vXZ = position.xz;
  vH = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
}`;

const WALL_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vArc;
varying vec2 vXZ;
varying float vH;
void main() {
  // The angle is taken per pixel: interpolating it per vertex would break where it wraps.
  if ( abs( atan( vXZ.y, vXZ.x ) ) > vArc ) discard;
  float a = ( 1.0 - vH );
  a = a * a * vColor.a;
  gl_FragColor = vec4( vColor.rgb * a, a );
  #include <colorspace_fragment>
}`;

class WallBatch {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private color: Float32Array;
  private arc: Float32Array;
  private aColor: THREE.InstancedBufferAttribute;
  private aArc: THREE.InstancedBufferAttribute;

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly max: number) {
    this.color = new Float32Array(max * 4);
    this.arc = new Float32Array(max);
    this.aColor = new THREE.InstancedBufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.aArc = new THREE.InstancedBufferAttribute(this.arc, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aColor", this.aColor);
    geo.setAttribute("aArc", this.aArc);
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
  }

  put(color: number, alpha: number, arc: number) {
    if (this.n >= this.max || alpha <= 0) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, _m);
    _c.setHex(color);
    this.color[i * 4] = _c.r;
    this.color[i * 4 + 1] = _c.g;
    this.color[i * 4 + 2] = _c.b;
    this.color[i * 4 + 3] = alpha;
    this.arc[i] = arc;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aArc.needsUpdate = true;
  }
}

/** Faint glowing curtains standing on the edge of a telegraph. */
export class Walls {
  readonly group = new THREE.Group();
  private round: WallBatch;
  private flat: WallBatch;

  constructor() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: WALL_VERT,
      fragmentShader: WALL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    // Open cylinder, radius 1, from y = 0 to 1.
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
    cyl.translate(0, 0.5, 0);
    // Standing strip along +X from 0 to 1, from y = 0 to 1.
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.translate(0.5, 0.5, 0);
    this.round = new WallBatch(cyl, mat, 64);
    this.flat = new WallBatch(plane, mat, 32);
    this.group.add(this.round.mesh, this.flat.mesh);
  }

  begin() {
    this.round.n = 0;
    this.flat.n = 0;
  }

  end() {
    this.round.end();
    this.flat.end();
  }

  /** Curtain around a circle (or along part of it: `arc` radians centered on `angle`). */
  circle(x: number, z: number, radius: number, height: number, color: number, alpha: number, angle = 0, arc = Math.PI * 2) {
    _q.setFromAxisAngle(_axisY, -angle);
    _m.compose(_p.set(x, 0.02, z), _q, _s.set(radius, height, radius));
    this.round.put(color, alpha, arc >= Math.PI * 2 - 1e-3 ? 4 : arc / 2);
  }

  /** Curtain along a line. */
  line(x: number, z: number, angle: number, length: number, height: number, color: number, alpha: number) {
    _q.setFromAxisAngle(_axisY, -angle);
    _m.compose(_p.set(x, 0.02, z), _q, _s.set(length, height, 1));
    this.flat.put(color, alpha, 4);
  }

  dispose() {
    this.round.mesh.geometry.dispose();
    this.flat.mesh.geometry.dispose();
    (this.round.mesh.material as THREE.Material).dispose();
  }
}

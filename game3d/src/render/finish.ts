// The film finish of the cine look: the scene is drawn into a linear half-float buffer, bright things bleed a little
// light, and one last pass applies the tone curve, a cool-shadow / warm-light grade and a vignette.
// Cost on the target GPU is one full-size pass and three at a quarter of the width.

import * as THREE from "three";

const VERT = "varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
const raw = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

export class Finish {
  private scene: THREE.WebGLRenderTarget;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private stage = new THREE.Scene();
  private cam = new THREE.Camera();
  private bright = raw(
    `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx;
     void main(){
       vec3 c = vec3( 0.0 );
       for ( int i = 0; i < 4; i++ ) {
         vec2 o = vec2( i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0 );
         vec3 s = min( texture2D( tMap, vUv + o * uPx ).rgb, vec3( 6.0 ) );
         float l = max( s.r, max( s.g, s.b ) );
         c += s * max( l - 1.0, 0.0 ) / max( l, 0.001 );
       }
       gl_FragColor = vec4( c * 0.25, 1.0 );
     }`,
    { tMap: { value: null }, uPx: { value: new THREE.Vector2() } },
  );
  private blur = raw(
    `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uDir;
     void main(){
       vec3 c = texture2D( tMap, vUv ).rgb * 0.2;
       c += ( texture2D( tMap, vUv + uDir * 1.4 ).rgb + texture2D( tMap, vUv - uDir * 1.4 ).rgb ) * 0.2;
       c += ( texture2D( tMap, vUv + uDir * 3.4 ).rgb + texture2D( tMap, vUv - uDir * 3.4 ).rgb ) * 0.13;
       c += ( texture2D( tMap, vUv + uDir * 5.9 ).rgb + texture2D( tMap, vUv - uDir * 5.9 ).rgb ) * 0.07;
       gl_FragColor = vec4( c, 1.0 );
     }`,
    { tMap: { value: null }, uDir: { value: new THREE.Vector2() } },
  );
  private out = raw(
    `varying vec2 vUv; uniform sampler2D tMap; uniform sampler2D tGlow; uniform float uExposure;
     vec3 film( vec3 x ) { return clamp( ( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 ); }
     void main(){
       vec3 c = texture2D( tMap, vUv ).rgb + texture2D( tGlow, vUv ).rgb * 0.85;
       c = film( c * uExposure );
       float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
       c = mix( vec3( l ), c, 1.12 );
       c *= mix( vec3( 0.93, 0.98, 1.1 ), vec3( 1.04, 1.0, 0.95 ), smoothstep( 0.05, 0.75, l ) );
       vec2 d = ( vUv - 0.5 ) * vec2( 1.1, 1.0 );
       c *= 1.0 - smoothstep( 0.16, 0.62, dot( d, d ) * 1.7 ) * 0.42;
       c = pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
       c += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
       gl_FragColor = vec4( c, 1.0 );
     }`,
    { tMap: { value: null }, tGlow: { value: null }, uExposure: { value: 0.92 } },
  );

  constructor(private renderer: THREE.WebGLRenderer, samples: number) {
    // 11/11/10-bit floats: as bright as half floats for this, at half the memory traffic. No alpha, which nothing here reads.
    const o = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.scene = new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: true, samples });
    this.a = new THREE.WebGLRenderTarget(4, 4, o);
    this.b = new THREE.WebGLRenderTarget(4, 4, o);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.out);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  set exposure(v: number) {
    this.out.uniforms.uExposure.value = v;
  }

  resize(w: number, h: number) {
    this.scene.setSize(w, h);
    this.a.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.b.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.cam);
  }

  /** Build the shaders of everything in the scene for this buffer (they differ from the ones for the screen). */
  compile(scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer.setRenderTarget(this.scene);
    this.renderer.compile(scene, camera);
    this.renderer.setRenderTarget(null);
  }

  draw(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, camera);
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    const { width: w, height: h } = this.a;
    this.bright.uniforms.tMap.value = this.scene.texture;
    this.bright.uniforms.uPx.value.set(0.25 / w, 0.25 / h);
    this.pass(this.bright, this.a);
    this.blur.uniforms.tMap.value = this.a.texture;
    this.blur.uniforms.uDir.value.set(1 / w, 0);
    this.pass(this.blur, this.b);
    this.blur.uniforms.tMap.value = this.b.texture;
    this.blur.uniforms.uDir.value.set(0, 1 / h);
    this.pass(this.blur, this.a);
    this.out.uniforms.tMap.value = this.scene.texture;
    this.out.uniforms.tGlow.value = this.a.texture;
    this.pass(this.out, null);
    r.shadowMap.autoUpdate = auto;
  }
}

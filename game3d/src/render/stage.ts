// Renderer + lighting shared by the game and the model viewer, so both look the same.

import * as THREE from "three";
import { COLOR, SKY, VIEW } from "../config";
import { Finish } from "./finish";
import { CINE, LOOK_TIME, SUN_DIR } from "./look";

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** Key light: toon bands come from this one. */
  key: THREE.DirectionalLight;
  ambient: THREE.AmbientLight;
  /** True when the page was opened with ?hd (1.5x pixel ratio). */
  hd: boolean;
  /** Resize the drawing buffer. `scale` (0..1) is the dynamic-resolution factor. */
  resize(scale?: number): void;
  /** Draw a frame. Use this instead of renderer.render(), so the cine look gets its shadows and film finish. */
  draw(camera: THREE.Camera): void;
  /** Build every shader the scene needs now, so nothing stalls later. */
  warm(camera: THREE.Camera): void;
  /** Cine look: keep the sun's shadows on the `half` meters around this spot. */
  shadeAround(x: number, y: number, z: number, half: number): void;
  /** Lamplight instead of sun and sky, for the hold under the base. */
  indoors(on: boolean): void;
  /** Current drawing buffer size in pixels. */
  bufferSize(): { w: number; h: number };
}

/**
 * Build the WebGL renderer for `canvas`. The drawing buffer is 1280x720 by default
 * (pixel ratio capped at 1), or 1.5x with ?hd. The canvas is stretched to its CSS box.
 * No shadow maps: actors get blob shadows.
 */
export function createStage(canvas: HTMLCanvasElement): Stage {
  const q = new URLSearchParams(location.search);
  const hd = q.has("hd");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !q.has("noaa"),
    alpha: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(hd ? 1.5 : Math.min(window.devicePixelRatio, 1));
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(COLOR.night, 1);
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY.fog);
  scene.fog = new THREE.Fog(SKY.fog, SKY.fogNear, SKY.fogFar);

  // Dusk: cool sky fill + a warm key light from behind the default camera (south-west), so faces
  // turned toward the player and the backs the camera sees both catch light.
  // The two add up to white on lit surfaces: lit = the flat authored color, shadow = the same color
  // pulled toward periwinkle. (Intensities carry a factor of PI: three.js divides diffuse by PI.)
  const ambient = new THREE.AmbientLight(0xc2d1ff, 0.78 * Math.PI);
  const key = new THREE.DirectionalLight(0xfff0a6, 0.58 * Math.PI);
  key.position.set(-9, 14, 11);
  if (CINE) {
    // Low warm sun, deep blue shade: the snow does the rest.
    ambient.intensity = 0;
    key.color.setHex(0xffd8b0);
    key.intensity = 4.3;
    key.position.copy(SUN_DIR).multiplyScalar(60);
    const sky = new THREE.HemisphereLight(0x93aef0, 0x626c98, 1.5);
    sky.name = "sky-light";
    scene.add(sky);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.05;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 220;
  }
  scene.add(ambient, key, key.target);

  // Underground there is no sun and no blue sky, only lamps: the same two lights, turned warm.
  const sky = scene.getObjectByName("sky-light") as THREE.HemisphereLight | undefined;
  const out = { key: key.color.clone(), keyI: key.intensity, sky: sky?.color.clone(), ground: sky?.groundColor.clone(), skyI: sky?.intensity ?? 0 };
  let inside = false;
  const indoors = (on: boolean) => {
    if (!sky || on === inside) return;
    inside = on;
    key.color.copy(on ? new THREE.Color(0xffc489) : out.key);
    key.intensity = on ? 3.1 : out.keyI;
    sky.color.copy(on ? new THREE.Color(0xffd9b8) : out.sky!);
    sky.groundColor.copy(on ? new THREE.Color(0x7a5f5a) : out.ground!);
    sky.intensity = on ? 1.7 : out.skyI;
    // The sun does not reach down here, so neither do its shadows.
    key.shadow.intensity = on ? 0 : 1;
  };

  const finish = CINE ? new Finish(renderer, q.has("noaa") ? 0 : 2) : null;
  let tick = 0;
  let shadeHalf = 0;
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const upish = new THREE.Vector3().crossVectors(SUN_DIR, right).normalize();
  const at = new THREE.Vector3();
  const shadeAround = (x: number, y: number, z: number, half: number) => {
    if (!CINE) return;
    const cam = key.shadow.camera;
    if (half !== shadeHalf) {
      shadeHalf = half;
      // The arena is small: half the shadow pixels look the same there and cost a quarter.
      const size = half < 30 ? 1024 : 2048;
      if (key.shadow.mapSize.x !== size) {
        key.shadow.mapSize.set(size, size);
        key.shadow.map?.dispose();
        key.shadow.map = null;
      }
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.updateProjectionMatrix();
    }
    // Move in whole shadow pixels, so edges do not crawl while the view moves.
    const px = (half * 2) / key.shadow.mapSize.x;
    at.set(x, y, z);
    const u = Math.round(at.dot(right) / px) * px;
    const v = Math.round(at.dot(upish) / px) * px;
    const w = at.dot(SUN_DIR);
    key.target.position.set(0, 0, 0).addScaledVector(right, u).addScaledVector(upish, v).addScaledVector(SUN_DIR, w);
    key.position.copy(key.target.position).addScaledVector(SUN_DIR, 110);
  };
  shadeAround(0, 0, 0, 24);
  const warm = (camera: THREE.Camera) => {
    if (!finish) return void renderer.compile(scene, camera);
    // Shaders are built per kind of target, and shadows have their own: one real frame, with everything
    // hidden or out of view put in it, builds exactly what the game uses.
    const was: [THREE.Object3D, boolean, boolean][] = [];
    scene.traverse((o) => void was.push([o, o.visible, o.frustumCulled]));
    for (const [o] of was) {
      if (!(o as THREE.Light).isLight) o.visible = true;
      o.frustumCulled = false;
    }
    tick = 0;
    finish.compile(scene, camera);
    draw(camera);
    tick = 0;
    for (const [o, v, f] of was) {
      o.visible = v;
      o.frustumCulled = f;
    }
  };
  const draw = (camera: THREE.Camera) => {
    if (!finish) return renderer.render(scene, camera);
    // Anything lit by the sun casts and catches its shadow. New things join within half a second.
    LOOK_TIME.value = (performance.now() / 1000) % 3600;
    if (tick++ % 30 === 0)
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mat = mesh.material as THREE.Material | undefined;
        if (!mesh.isMesh || !mat || !(mat as THREE.MeshToonMaterial).isMeshToonMaterial) return;
        mesh.receiveShadow = true;
        mesh.castShadow = !mesh.userData.noShadow && mat.userData.surface !== "snow" && mat.userData.surface !== "ice";
      });
    // In a fight the shadows are redrawn every second frame, which nobody sees.
    renderer.shadowMap.autoUpdate = shadeHalf >= 30;
    if (tick % 2 === 0 || tick === 1) renderer.shadowMap.needsUpdate = true;
    finish.draw(scene, camera);
  };

  let scale = 1;
  const size = { w: VIEW.w, h: VIEW.h };
  const resize = (s?: number) => {
    if (s !== undefined) scale = s;
    size.w = Math.max(2, Math.round(VIEW.w * scale));
    size.h = Math.max(2, Math.round(VIEW.h * scale));
    renderer.setSize(size.w, size.h, false);
    const px = renderer.getPixelRatio();
    finish?.resize(Math.round(size.w * px), Math.round(size.h * px));
  };
  resize(1);

  return {
    renderer,
    scene,
    key,
    ambient,
    hd,
    resize,
    draw,
    warm,
    shadeAround,
    indoors,
    bufferSize: () => {
      const v = renderer.getDrawingBufferSize(new THREE.Vector2());
      return { w: v.x, h: v.y };
    },
  };
}

// Renderer + lighting shared by the game and the model viewer, so both look the same.

import * as THREE from "three";
import { COLOR, SKY, VIEW } from "../config";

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
  scene.add(ambient, key, key.target);

  let scale = 1;
  const size = { w: VIEW.w, h: VIEW.h };
  const resize = (s?: number) => {
    if (s !== undefined) scale = s;
    size.w = Math.max(2, Math.round(VIEW.w * scale));
    size.h = Math.max(2, Math.round(VIEW.h * scale));
    renderer.setSize(size.w, size.h, false);
  };
  resize(1);

  return {
    renderer,
    scene,
    key,
    ambient,
    hd,
    resize,
    bufferSize: () => {
      const v = renderer.getDrawingBufferSize(new THREE.Vector2());
      return { w: v.x, h: v.y };
    },
  };
}

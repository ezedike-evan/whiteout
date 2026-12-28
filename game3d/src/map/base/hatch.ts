// The hatch in the yard: a low steel collar with a ramp on its north side, two door leaves, a pit that looks deep (one quad that draws a
// square shaft by ray-walking a box in its shader: the terrain has no hole) and a beam of light that spills out when it opens.
// The lift car rises into the collar and the troops walk off it down the ramp.

import * as THREE from "three";
import { G, OUTLINE, mergeParts, staticMesh, type StaticPart } from "../../render/toon";
import { COLOR } from "../../config";
import { SCREEN_TO_BUFFER } from "../../render/look";
import { HATCH } from "./layout";

export const CURB = 0.8;
/** Height of the car's floor above the ground when it is up. */
export const CAR_TOP = CURB + 0.05;

const C = { steel: 0x39467a, steelLt: 0x8a96bd, gold: COLOR.gold };
const B = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, o: Partial<StaticPart> = {}): StaticPart =>
  ({ geo: G.box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], color, ...o });

export function createHatch(gy: number) {
  const group = new THREE.Group();
  group.position.set(HATCH.x, gy, HATCH.z);
  const H = CURB;
  const collar = staticMesh([
    // South, west and east walls. The north side is the ramp.
    B(-3.4, 3.4, -0.1, H, 2.6, 3.4, C.steel), B(-3.4, -2.6, -0.1, H, -2.6, 2.6, C.steel), B(2.6, 3.4, -0.1, H, -2.6, 2.6, C.steel),
    B(-3.4, -2.6, -0.1, H, -3.4, -2.6, C.steel), B(2.6, 3.4, -0.1, H, -3.4, -2.6, C.steel),
    // The flange on the ground.
    B(-3.7, 3.7, -0.1, 0.3, 2.5, 3.7, C.steelLt), B(-3.7, -2.5, -0.1, 0.3, -2.5, 2.5, C.steelLt), B(2.5, 3.7, -0.1, 0.3, -2.5, 2.5, C.steelLt),
    // Gold trim along the top of the walls.
    B(-3.45, 3.45, H, H + 0.1, 2.55, 3.45, C.gold, { outline: false }), B(-3.45, -2.55, H, H + 0.1, -3.45, 2.55, C.gold, { outline: false }), B(2.55, 3.45, H, H + 0.1, -3.45, 2.55, C.gold, { outline: false }),
    // The ramp down to the north: a plank wedge with two rails.
    { geo: G.box(4.4, 0.2, 3.1), pos: [0, 0.4, -4.05], rot: [-0.27, 0, 0], color: 0x8b6b5c },
    { geo: G.box(0.14, 0.7, 3.2), pos: [-2.25, 0.62, -4.05], rot: [-0.27, 0, 0], color: C.steel },
    { geo: G.box(0.14, 0.7, 3.2), pos: [2.25, 0.62, -4.05], rot: [-0.27, 0, 0], color: C.steel },
  ]);
  group.add(collar);
  // The inside of the collar, seen from within it (the camera dives through here).
  const liner = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 1.5, 4, 1, true).rotateY(Math.PI / 4), new THREE.MeshBasicMaterial({ color: 0x131a3a, side: THREE.BackSide }));
  liner.position.y = 0.65;
  group.add(liner);
  const pitMat = new THREE.ShaderMaterial({
    uniforms: { uOpen: { value: 0 } },
    vertexShader: "varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `varying vec3 vP; uniform float uOpen;
      void main(){
        vec3 d = normalize(vP - cameraPosition);
        vec3 o = vP - vec3(HX_C, GY_C, HZ_C);
        float hw = 2.5;
        float tx = d.x > 0.0 ? (hw - o.x) / d.x : (-hw - o.x) / d.x;
        float tz = d.z > 0.0 ? (hw - o.z) / d.z : (-hw - o.z) / d.z;
        float ty = d.y < -0.001 ? (-9.0 - o.y) / d.y : 1e5;
        float t = min(min(tx, tz), ty);
        vec3 h = o + d * t;
        vec3 wall = vec3(0.075, 0.1, 0.23);
        float band = step(0.82, fract(h.y * 0.5));
        vec3 col = wall + band * vec3(1.0, 0.72, 0.28) * 0.5;
        float rung = step(0.86, fract(h.y * 1.6)) * step(abs(h.x), 0.7) * (t == tz ? 1.0 : 0.0);
        col += rung * vec3(0.35, 0.4, 0.6);
        float depth = clamp(-h.y / 9.0, 0.0, 1.0);
        col = mix(col * 1.2, vec3(0.04, 0.05, 0.12), smoothstep(0.0, 0.9, depth));
        if (t == ty) col = mix(vec3(0.04,0.05,0.1), vec3(1.0, 0.82, 0.4), 0.55 * uOpen);
        gl_FragColor = vec4(col, 1.0);
        ${SCREEN_TO_BUFFER}
      }`
      .replace(/HX_C/g, HATCH.x.toFixed(2))
      .replace(/HZ_C/g, HATCH.z.toFixed(2))
      .replace(/GY_C/g, gy.toFixed(2)),
  });
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2).rotateX(-Math.PI / 2), pitMat);
  pit.position.y = 0.04;
  group.add(pit);
  // Door leaves, hinged on the left and right edges of the collar, so the way down stays clear in the middle.
  const doors: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 3.35, H + 0.05, 0);
    pivot.add(
      staticMesh([
        B(0, -s * 3.4, 0, 0.3, -3.5, 3.5, C.steelLt),
        B(0, -s * 3.4, 0.3, 0.38, -3.5, 3.5, C.steel, { outline: false }),
        ...[-2.4, 0, 2.4].map((z) => B(-s * 0.4, -s * 3.0, 0.38, 0.5, z - 0.5, z + 0.5, C.gold, { outline: false })),
      ]),
    );
    group.add(pivot);
    doors.push(pivot);
  }
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 3.3, 16, 4, 1, true).rotateY(Math.PI / 4).translate(0, 8, 0),
    new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  );
  beam.position.y = H;
  beam.renderOrder = 4;
  group.add(beam);
  void mergeParts;
  void OUTLINE;
  return {
    group,
    /** 0 shut .. 1 wide open. */
    setOpen(open: number, clock: number, beamOn: number) {
      doors[0].rotation.z = open * 1.75;
      doors[1].rotation.z = -open * 1.75;
      pitMat.uniforms.uOpen.value = open;
      (beam.material as THREE.MeshBasicMaterial).opacity = 0.2 * open * beamOn * (0.85 + 0.15 * Math.sin(clock * 3));
    },
  };
}

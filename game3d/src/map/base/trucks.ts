// A parked truck that costs almost nothing: the game's own far truck model (one merged mesh) drawn many times at once, two draw calls for
// the whole set. Used for the factory's ready lane and for the trucks the convoy leaves parked in the depot.

import * as THREE from "three";
import { OUTLINE, outlineMat, toonMat } from "../../render/toon";
import { createTruckView } from "../TruckModel";

/** The far truck model (one merged mesh) drawn many times at once: two draw calls for every parked truck in the hold. */
export function instancedFar(max: number): { group: THREE.Group; mesh: THREE.InstancedMesh; hull: THREE.InstancedMesh; set(i: number, m: THREE.Matrix4): void; count(n: number): void; commit(): void } {
  const tv = createTruckView();
  const far = tv.root.children[1] as THREE.Group;
  const fillG = (far.children[0] as THREE.Mesh).geometry;
  const hullG = (far.children[1] as THREE.Mesh).geometry;
  const mesh = new THREE.InstancedMesh(fillG, toonMat({ vertexColors: true }), max);
  const hull = new THREE.InstancedMesh(hullG, outlineMat(OUTLINE.prop), max);
  hull.instanceMatrix = mesh.instanceMatrix;
  hull.renderOrder = 1;
  mesh.frustumCulled = hull.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const group = new THREE.Group();
  group.add(mesh, hull);
  mesh.count = hull.count = 0;
  return {
    group, mesh, hull,
    set: (i, m) => mesh.setMatrixAt(i, m),
    count: (n) => { mesh.count = hull.count = n; group.visible = n > 0; },
    commit: () => { mesh.instanceMatrix.needsUpdate = true; },
  };
}


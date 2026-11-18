// Bare test floor used by headless logic tests (?stub) so they do not depend on the level art.

import * as THREE from "three";
import { ARENA } from "../config";
import type { Level } from "./levelTypes";
import { PILLARS } from "./layout";

export function createLevelStub(): Level {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.w + 30, ARENA.h + 30), new THREE.MeshBasicMaterial({ color: 0x4a5c94 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ARENA.w / 2, 0, ARENA.h / 2);
  root.add(floor);
  const mat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff });
  for (const p of PILLARS) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.7, p.r, 3.6, 8), mat);
    mesh.position.set(p.x, 1.8, p.z);
    root.add(mesh);
  }
  return {
    root,
    update() {},
    setGateBurst() {},
    dispose() {},
  };
}

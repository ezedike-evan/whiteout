// The frozen mountain pass: everything visible that is not an actor or an effect.
// Contract: levelTypes.ts. Collision is NOT here (layout.ts owns it); this art is drawn to match.
//
// Draw calls (budget 16): ground 1, props 2 (pillars, boulders, steps: fill + ink), snow banks 2,
// cliffs 2 (walls + gate), gate ice 1, far mountains 1, sky 1, snow 1, mist 1 = 12.
// Only the props and the gate ice use the toon material; everything else is unlit (the walls and
// banks have their cel shading baked into vertex colors, see bakeLight()).
//
//   level-ground.ts   the snowfield texture and quad
//   level-rock.ts     pillars, rim banks and boulders, cliff walls
//   level-gate.ts     the gate in the north cliff and its ice seal
//   level-sky.ts      sky dome with stars, far mountains
//   level-weather.ts  falling snow, drifting mist

import * as THREE from "three";
import { CINE, type Surface } from "../render/look";
import { createCaveDressing } from "./cine-cave";
import { mergeParts, OUTLINE, outlineMat, type StaticPart, staticMesh } from "../render/toon";
import { buildGate, createSeal } from "./level-gate";
import { bakeLight, dropParts, Lumps, Soup } from "./level-geo";
import { createGround } from "./level-ground";
import { buildCliffs, buildPillars, buildRim } from "./level-rock";
import { createBackdrop, createSky } from "./level-sky";
import { createWeather } from "./level-weather";
import type { Level } from "./levelTypes";

/** Ink line of the rim's snow mounds, in meters (between OUTLINE.thin and OUTLINE.character). */
const BANK_OUTLINE = 0.024;

/**
 * Like staticMesh(), but lit once on the CPU: an unlit fill (cel shading baked into the vertex
 * colors) and the usual ink hull. Same look, a fraction of the per-pixel cost.
 */
function bakedMesh(parts: StaticPart[], outline: number, material: THREE.Material, surface: Surface): THREE.Group {
  // The cine look lights everything for real: the walls need the sun and the shadows on them.
  if (CINE) return staticMesh(parts, { outline: false, surface });
  const { fill, hull } = mergeParts(parts);
  bakeLight(fill);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(fill, material));
  if (hull) {
    const line = new THREE.Mesh(hull, outlineMat(outline));
    line.renderOrder = 1; // after the surfaces: hidden hull pixels then fail the depth test early
    group.add(line);
  }
  return group;
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });
}

export function createLevel(): Level {
  const root = new THREE.Group();
  root.name = "level";

  // ---- props: close to the action, prop-width ink line
  const propIce = new Soup();
  const propSnow = new Lumps();
  // ---- snow banks of the rim: a thin ink line (they are small and there are many of them)
  const bankSnow = new Lumps();
  const bankPlain = new Lumps();
  buildPillars(propIce, propSnow);
  buildRim(propIce, propSnow, bankSnow, bankPlain);

  // ---- cliffs and the gate: big ink line
  const rock = new Soup();
  const rockSnow = new Lumps();
  const bare = new Soup();
  buildCliffs(rock, rockSnow, bare);
  buildGate({ rock, rockSnow, bare, steps: propIce });

  const propParts = [...propIce.parts(), ...propSnow.parts()];
  const bankParts = [...bankSnow.parts(), ...bankPlain.parts(false)];
  const cliffParts = [...rock.parts(), ...rockSnow.parts(), ...bare.parts(false)];
  // Pillars, boulders and steps keep the real toon material (they stand in the fight, next to the
  // characters). The walls and the snow banks are lit once and drawn unlit.
  const baked = new THREE.MeshBasicMaterial({ vertexColors: true });
  const props = staticMesh(propParts, { outline: OUTLINE.prop, surface: "snowy" });
  const banks = bakedMesh(bankParts, BANK_OUTLINE, baked, "snowy");
  const cliffs = bakedMesh(cliffParts, OUTLINE.big, baked, "rock");
  dropParts(propParts);
  dropParts(bankParts);
  dropParts(cliffParts);
  props.name = "level-props";
  banks.name = "level-banks";
  cliffs.name = "level-cliffs";

  const ground = createGround();
  const seal = createSeal();
  const backdrop = createBackdrop();
  const sky = createSky();
  const weather = createWeather();
  const fires = CINE ? createCaveDressing() : null;
  if (fires) root.add(fires.root);

  // Opaque draw order: solid scenery first, then the ground, the far mountains and the sky last,
  // so each only shades the pixels the earlier ones left open.
  ground.mesh.renderOrder = 1;
  backdrop.mesh.renderOrder = 2;
  sky.mesh.renderOrder = 3;

  root.add(props, banks, cliffs, seal.mesh, ground.mesh, backdrop.mesh, sky.mesh, weather.mist, weather.snow);

  return {
    root,
    update(_dt: number, time: number, _camera: THREE.Camera) {
      // Everything ambient is a pure function of the clock; the snow box finds the camera in its
      // own vertex shader, so there is nothing to do with dt or the camera here.
      weather.update(time);
      fires?.update(time);
      sky.setTime(time);
    },
    setGateBurst(k: number) {
      seal.setBurst(k);
    },
    dispose() {
      root.removeFromParent();
      disposeGroup(props);
      disposeGroup(banks);
      disposeGroup(cliffs);
      ground.dispose();
      seal.dispose();
      backdrop.dispose();
      sky.dispose();
      fires?.dispose();
      weather.dispose();
    },
  };
}

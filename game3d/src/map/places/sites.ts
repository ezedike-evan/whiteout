// Where the three named places stand. Worked out from the land itself (same seed, same spots), before the caves are
// raised, so neither sits on the other.

export type PlaceKey = "waterfall" | "mine" | "forest";

export interface Site {
  key: PlaceKey;
  name: string;
  resource: string;
  x: number;
  z: number;
  /** Turns the gate (local +z) toward the base. */
  yaw: number;
}

export interface SiteLand {
  heightAt(x: number, z: number): number;
  lakeAt(x: number, z: number): number;
  edgeAt(x: number, z: number): number;
  onRoad(x: number, z: number): boolean;
  solidsNear(x: number, z: number, r: number, out: number[]): void;
}

/** Nothing else stands closer than this: no cave, no tree. */
export const SITE_RADIUS = 14;
export const SITE_KEEP_OUT = 45;

const WANTED: [PlaceKey, string, string, number, number][] = [
  ["waterfall", "East Waterfall", "water", 210, -170],
  ["mine", "Old Mine", "gold", -230, -130],
  ["forest", "North Forest", "lumber", 30, -330],
];

/** How far from level and clear a spot is: 0 is good, Infinity unusable. */
function roughness(land: SiteLand, x: number, z: number, scratch: number[]) {
  if (land.edgeAt(x, z) < 140 || land.onRoad(x, z) || land.lakeAt(x, z) > 0.01) return Infinity;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    for (const r of [5, 9, SITE_RADIUS]) {
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (land.lakeAt(px, pz) > 0.01) return Infinity;
      const h = land.heightAt(px, pz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  scratch.length = 0;
  land.solidsNear(x, z, SITE_RADIUS, scratch);
  return hi - lo + scratch.length;
}

/** The first good spot spiralling out from where each place is wanted, or failing that the flattest one seen. */
export function findSites(land: SiteLand): Site[] {
  const scratch: number[] = [];
  return WANTED.map(([key, name, resource, wx, wz]) => {
    let best = { x: wx, z: wz, score: Infinity };
    for (let i = 0; i < 2500 && best.score > 2.5; i++) {
      const r = 4 * Math.sqrt(i);
      const a = i * 2.39996;
      const x = wx + Math.cos(a) * r;
      const z = wz + Math.sin(a) * r;
      const score = roughness(land, x, z, scratch);
      if (score < best.score) best = { x, z, score };
    }
    return { key, name, resource, x: best.x, z: best.z, yaw: Math.atan2(-best.x, -best.z) };
  });
}

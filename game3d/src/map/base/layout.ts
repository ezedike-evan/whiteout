// Where things stand, in the map's own coordinates (the old road runs along z at x = 0; north is -z; the convoy lines up south of the
// base gate and the caves are to the north). The village ruins are the game's own Scenery; the base is built among them.

export const GATE_Z = 19.5;
/** The lead truck's z when the convoy is lined up at the gate (d = 0). Trucks follow at 10.5 m. */
export const LINE_Z = 25;
export const TRUCK_GAP = 10.5;
/** Hatch in the yard. The hold hangs under it (hold-local x, z = 0 is this spot). */
export const HATCH = { x: -8, z: 2 };
export const FIRE = { x: -6, z: 14.5 };
export const HALL = { x: -24, z: -19, yaw: 0 };
export const PARADE = { x: -24, z: -4.5, w: 18, d: 13 };
export const TAVERN = { x: 26, z: 1, yaw: 0.22 };
export const TOWER = { x: 27.5, z: -27, yaw: -0.2 };
export const TABLE = { x: 19.5, z: -17.5, yaw: 0.1 };
/** Two columns of bays for the parked convoy, north of the gate. */
export const DEPOT_X = [4.9, 8.7];
export const DEPOT_Z0 = 13;
export const DEPOT_STEP = 10;
export const bay = (i: number) => ({ x: DEPOT_X[i % 2], z: DEPOT_Z0 - DEPOT_STEP * Math.floor(i / 2) });

/** The old road wanders once it leaves the village (the same curve Scenery paints the ruts with). */
export const roadX = (z: number) => (z < -70 ? Math.sin((z + 70) / 38) * 4 * Math.min(1, (-z - 70) / 50) : z > 110 ? Math.sin((z - 110) / 45) * 3 : 0);

// ---------------------------------------------------------------- the parade ground's ranks and the way up from the hatch

export const PARADE_COLS = 20;
/** Where the i-th trained soldier stands: rows from the dais, filled from the west, so new troops join at the east end. */
export const paradeSlot = (i: number) => {
  const row = Math.floor(i / PARADE_COLS);
  const col = i % PARADE_COLS;
  return { x: PARADE.x - PARADE.w / 2 + 1.1 + col * 0.82, z: PARADE.z - PARADE.d / 2 + 1.6 + row * 1.1 };
};
/** Down the ramp on the hatch's north side and across to the parade ground. */
export function gradRoute(slot: number): { x: number; z: number }[] {
  const p = paradeSlot(slot);
  return [
    { x: HATCH.x, z: HATCH.z - 2.6 },
    { x: HATCH.x, z: HATCH.z - 5.4 },
    { x: HATCH.x - 4.5, z: HATCH.z - 6.3 },
    { x: p.x, z: p.z },
  ];
}
export const routeLength = (pts: { x: number; z: number }[]) => pts.reduce((a, p, i) => (i ? a + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : a), 0);
export const WALK = 3.0;

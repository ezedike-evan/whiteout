// A cave fight as data: the seed, the army that went in, and what the player did on every step. Feeding that back into
// the same Arena gives the same fight, so a server can check a win without trusting the browser that claims it.
//
// The live game must see exactly the numbers that get stored, so inputs are rounded *before* the sim uses them
// (Recorder.next). Anything that changes the fight from outside (god mode, a test hook, ?cooldown=) simply makes the
// replay come out differently, and the run is refused. Change how a fight plays and RULES must go up.
//
// One limit worth knowing: the army (soldiers, archer level) is what the player's browser says it had. The fight is
// checked; the size of the army is only held within the game's limits.

import type { Actions } from "../core/Input";
import { seedSim, type Vec } from "../core/math";
import { Arena, type ViewLink } from "../world/Arena";
import { BOWMEN } from "./Bowmen";
import { caveSpec } from "./CaveSpec";
import { siegeSpec, validGarrison } from "./Siege";
import { archerStats, ECON } from "./Economy";

export const RULES = 3;
/** Ten minutes at 60 steps a second; no fight needs more. */
export const MAX_TICKS = 36000;

export interface RunSetup {
  seed: number;
  tier: number;
  soldiers: number;
  level: number;
  /** The Commander's power, or null without one. */
  power: number | null;
  /**
   * How the soldiers felt when they went in (0 fine, 1 thirsty, 2 unhappy; see Economy.moraleOf): it scales the arrows' damage. Left out it
   * means 0, so every fight recorded before the tavern replays exactly as it did and RULES stays the same.
   */
  mood?: number;
  /** A fight for a named place: the defending troops [archers, melee, brutes] instead of a cave. `tier` is ignored. */
  garrison?: number[];
}

export interface RunOutcome {
  result: "won" | "lost" | "unfinished";
  kills: number;
  seconds: number;
  /** Steps played until the fight was decided. */
  ticks: number;
}

/** Bytes per step: stick x, stick y, camera angle (2), buttons (2). */
export const FRAME = 6;
const BUTTONS = ["light", "heavy", "dodge", "toss", "order", "lock", "confirm", "volley"] as const;
const FIRST_PERSON = 1 << 15;
const TURN = 4096;

export function setupArena(arena: Arena, s: RunSetup) {
  const c = s.garrison ? siegeSpec(s.garrison) : caveSpec(s.tier);
  arena.waves = c.waves;
  arena.hasBoss = c.boss;
  arena.iceWave = c.iceWave;
  arena.cave = { tier: c.tier, name: c.name, hpMul: c.hpMul, dmgMul: c.dmgMul, loot: c.loot, twist: c.twist, siege: c.siege };
  const a = archerStats(s.level, s.power, s.mood ?? 0);
  if (s.soldiers > 0) arena.setArchers(s.soldiers, BOWMEN.cooldown * a.cooldownMul, a.damageMul);
}

/** Reset the dice and the arena together, so both sides start from the same place. */
export function startRun(arena: Arena, seed: number) {
  seedSim(seed);
  arena.reset();
  arena.begin();
}

/** The camera as the sim sees it: only what was stored. */
class StoredView implements ViewLink {
  protected fwd: Vec = { x: 1, z: 0 };
  protected first = false;
  forward() {
    return { x: this.fwd.x, z: this.fwd.z };
  }
  firstPerson() {
    return this.first;
  }

  /** Point the camera as frame `at` had it and return that frame's buttons. */
  play(bytes: ArrayLike<number>, at: number): Actions {
    const i = at * FRAME;
    const angle = ((bytes[i + 2] | (bytes[i + 3] << 8)) / TURN) * Math.PI * 2;
    const flags = bytes[i + 4] | (bytes[i + 5] << 8);
    this.fwd = { x: Math.cos(angle), z: Math.sin(angle) };
    this.first = (flags & FIRST_PERSON) !== 0;
    const on = (k: (typeof BUTTONS)[number]) => (flags & (1 << BUTTONS.indexOf(k))) !== 0;
    return {
      move: { x: 0, z: 0 },
      stick: { x: ((bytes[i] << 24) >> 24) / 127, y: ((bytes[i + 1] << 24) >> 24) / 127 },
      light: on("light"),
      heavy: on("heavy"),
      dodge: on("dodge"),
      toss: on("toss"),
      order: on("order"),
      volley: on("volley"),
      lock: on("lock"),
      confirm: on("confirm"),
      pause: false,
      camera: false,
      any: false,
    };
  }
}

/** Sits between the real camera and the arena while a fight is played, keeping every step. */
export class Recorder extends StoredView {
  seed = 0;
  private bytes: number[] = [];

  constructor(private camera: ViewLink) {
    super();
  }

  clear(seed: number) {
    this.seed = seed;
    this.bytes = [];
  }

  get ticks() {
    return this.bytes.length / FRAME;
  }

  /** Store this step's input and hand back the rounded version, which is what the sim must be given. */
  next(a: Actions): Actions {
    if (this.ticks >= MAX_TICKS) return a;
    const f = this.camera.forward();
    const angle = Math.round((Math.atan2(f.z, f.x) / (Math.PI * 2)) * TURN) & (TURN - 1);
    const stick = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127) & 255;
    let flags = this.camera.firstPerson() ? FIRST_PERSON : 0;
    BUTTONS.forEach((k, i) => {
      if (a[k]) flags |= 1 << i;
    });
    this.bytes.push(stick(a.stick.x), stick(a.stick.y), angle & 255, angle >> 8, flags & 255, flags >> 8);
    return this.play(this.bytes, this.ticks - 1);
  }

  /** The inputs as base64, for storage and sending. */
  encode(): string {
    let s = "";
    for (let i = 0; i < this.bytes.length; i += 4096) s += String.fromCharCode(...this.bytes.slice(i, i + 4096));
    return btoa(s);
  }
}

export const decode = (inputs: string): Uint8Array => Uint8Array.from(atob(inputs), (c) => c.charCodeAt(0));

/** Is this a setup the game could really produce? */
export function validSetup(s: RunSetup): boolean {
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  return !!s && int(s.seed, 0, 0xffffffff) && int(s.tier, 1, 5) && int(s.soldiers, 0, ECON.maxSoldiers) && int(s.level, 1, ECON.maxLevel) && (s.power === null || int(s.power, 0, 3)) && (s.mood === undefined || int(s.mood, 0, 2)) && (s.garrison === undefined || validGarrison(s.garrison));
}

/** Play the whole fight again from its inputs. */
export function replay(setup: RunSetup, bytes: Uint8Array): RunOutcome {
  const view = new StoredView();
  const arena = new Arena({ rumble() {} }, view);
  setupArena(arena, setup);
  startRun(arena, setup.seed);
  const n = Math.min(MAX_TICKS, Math.floor(bytes.length / FRAME));
  let ticks = 0;
  while (ticks < n && arena.state !== "won" && arena.state !== "lost") arena.tick(view.play(bytes, ticks++));
  const result = arena.state === "won" ? "won" : arena.state === "lost" ? "lost" : "unfinished";
  return { result, kills: arena.kills, seconds: Math.round(arena.elapsed), ticks };
}

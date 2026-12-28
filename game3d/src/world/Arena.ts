// Port of game/src/scenes/ArenaScene.ts: waves, the boss hand-off, strikes, shards, body separation,
// combo, win / lose. Simulation only: nothing here draws. One tick() = one fixed 60 Hz step.

import { AIM, ARENA, COLOR, CSS, m, SHARD_LIFT, STEP, TUNE } from "../config";
import { Fx } from "../core/Fx";
import type { Actions } from "../core/Input";
import { angleDiff, clamp, dist, norm, type Vec, simRand, simRandom } from "../core/math";
import { sfx } from "../core/Sfx";
import type { Actor } from "../sim/Actor";
import { BOSS_NAME, BOSS_TITLE, Boss } from "../sim/Boss";
import { Bowmen, BOWMEN, VOLLEY } from "../sim/Bowmen";
import { jarvis } from "../sim/Jarvis";
import { Cub } from "../sim/Cub";
import { Enemy, type EnemyKind } from "../sim/Enemy";
import { Player } from "../sim/Player";
import type { HitSource, Obstacle, Rumbler, Strike, World } from "../sim/World";
import { PHONE } from "../ui/touch/phone";
import { BOSS_SPAWN, BOUNDS, CUB_START, PILLARS, PLAYER_START } from "./layout";

/** How to go on, under an end banner. A phone has a button for it on the screen. */
const press = (then: string) => (PHONE ? "" : `Press A / Enter ${then}`);

export interface Shard {
  x: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  owner: "enemy" | "lofi";
  /** Position at the previous step, for render interpolation. */
  px: number;
  pz: number;
}

/** The Cub's healing circle. `t` counts up to TUNE.heal.time. */
export interface HealZone {
  x: number;
  z: number;
  r: number;
  t: number;
  /** HP healed per actor since the last floating number. */
  shown: Map<Actor, number>;
  /** Seconds to the next pulse ring / number. */
  beat: number;
  /** Seconds to the next "+" floating up out of it. */
  sparkle: number;
}

export const WAVES: EnemyKind[][] = [
  ["imp", "imp", "imp", "imp", "imp", "imp"],
  ["imp", "archer", "imp", "imp", "archer", "imp", "archer"],
  ["brute", "imp", "archer", "imp", "imp", "archer", "imp", "archer"],
  // ICEFALL: icicles rain down the whole wave (see ICEFALL).
  ["imp", "archer", "imp", "imp", "archer", "brute", "imp", "archer", "imp"],
];

/** A falling icicle: its shadow grows for `dur` seconds, the last FALL of them it drops, then it shatters. */
export interface Icicle {
  x: number;
  z: number;
  /** Seconds since it appeared. */
  t: number;
  dur: number;
}

/**
 * Icicles falling from the cliffs. Each one is telegraphed by a growing shadow and a ring, so it can
 * always be dodged; it hurts anyone under it when it lands (enemies too: lure them in).
 */
export const ICEFALL = {
  /** Wave index (0-based) that is the icefall wave, and its icicles per second. */
  wave: 3,
  rate: 1.7,
  /** Icicles per second during the final stage. */
  bossRate: 0.75,
  /** Share of icicles aimed at a Lofi (the rest fall anywhere). */
  aimed: 0.4,
  /** Warning time before impact, and the drop at its end (seconds). */
  warn: 1.25,
  fall: 0.55,
  /** Height it falls from (meters), impact radius, damage, knockback. */
  height: 5,
  radius: m(72),
  dmg: 14,
  kb: m(320),
  max: 24,
} as const;

/**
 * The final stage: two RIMEJAWs side by side at the gate, each with this share of the usual health,
 * and a horde that arrives as the intro ends. While either stands, reinforcements keep coming.
 */
export const FINAL = {
  twins: 2,
  hp: 0.7,
  /** Ground offset (meters, along x) of each twin from BOSS_SPAWN. */
  spread: m(420),
  horde: ["imp", "imp", "archer", "imp", "brute", "imp", "archer", "imp", "imp", "brute", "archer", "imp"] as EnemyKind[],
  /** Seconds between horde arrivals. */
  hordeGap: 0.55,
  /** Every this many seconds, a few more come if the field has thinned out. */
  reinforceEvery: 11,
  reinforce: ["imp", "archer", "imp"] as EnemyKind[],
  /** No more than this many non-boss enemies at once (horde, reinforcements and roar summons). */
  cap: 14,
} as const;

export type ArenaState = "fight" | "between" | "won" | "lost";

/** No input: what a Lofi without a controller this step does. */
const IDLE: Actions = {
  move: { x: 0, z: 0 },
  stick: { x: 0, y: 0 },
  light: false,
  heavy: false,
  dodge: false,
  toss: false,
  order: false,
  volley: false,
  pause: false,
  camera: false,
  lock: false,
  confirm: false,
  any: false,
};

/** What the simulation needs to know about the camera. Implemented by the camera rig. */
export interface ViewLink {
  /** The camera's forward direction flattened onto the ground (unit). */
  forward(): Vec;
  /** True while the player looks through Lofi's eyes. */
  firstPerson(): boolean;
}

/** Scripted camera moment. While one with `locksInput` runs, Lofi does not take input. */
export interface Cine {
  kind: "boss" | "clear" | "enter";
  /** Seconds since it began. */
  t: number;
  dur: number;
  locksInput: boolean;
}

/** How much each of Lofi's hits adds to the volley meter. */
const CHARGE: Partial<Record<HitSource, number>> = { lofi: 0.07, heavy: 0.14, toss: 0.12, slam: 0.18, reflect: 0.2, blast: 0.1 };

export class Arena implements World {
  readonly fx = new Fx();
  /** Every Lofi: [P1] or, in 2-player mode, [P1, P2]. */
  players: Player[] = [];
  /** 2-player mode (shared screen). Set with setCoop() before a run. */
  coop = false;
  /** Index of the Lofi the Yeti stays with (the last one to call it). */
  private leadIdx = 0;
  cub!: Cub;
  enemies: Enemy[] = [];
  readonly obstacles: Obstacle[] = PILLARS;
  shards: Shard[] = [];
  /** Active healing circles (normally zero or one). */
  heals: HealZone[] = [];
  /** Icicles on their way down. */
  icicles: Icicle[] = [];
  private iceAcc = 0;
  private act: Actions | null = null;
  private pending = 0;

  state: ArenaState = "between";
  wave = 0;
  /** Waves before the boss (the base game's, or a cave's: see CaveSpec). */
  waves: EnemyKind[][] = WAVES;
  get totalWaves() {
    return this.waves.length;
  }
  /** Whether a boss waits after the last wave. A cave of tier 1-4 has none: clearing the waves wins. */
  hasBoss = true;
  /** The wave icicles rain through (0-based), or -1 for none; a cave sets its own. */
  iceWave: number = ICEFALL.wave;
  /** A cave fight: enemies are tougher and hit harder by these factors, and the run ends by going back to the map. */
  cave: { tier: number; name: string; hpMul: number; dmgMul: number; loot: number; twist: string; siege?: boolean } | null = null;
  /**
   * The convoy's soldiers on the ledges, shooting down (see sim/Bowmen). Empty unless a run brings
   * soldiers: setArchers() fills it, and reset() puts them back for a fresh run.
   */
  readonly bowmen = new Bowmen<Enemy>({
    targets: () => this.enemies,
    focus: () => {
      const p = this.players.find((q) => !q.dead);
      return p ? { x: p.x, z: p.z } : null;
    },
    hit: (e, dmg, dir, kb) => this.hitEnemy(e, Math.max(1, Math.round(dmg)), dir, kb, "arrow"),
  });
  /** The volley meter, 0 to 1. Lofi's own hits fill it; full, the archers can be called. */
  charge = 0;
  /** Seconds a volley press is remembered, so one that lands in a hit-stop is not lost. */
  private volleyAsked = 0;
  private archerSoldiers = 0;
  private archerDamageMul = 1;
  private archerCooldown: number = this.bowmen.cooldown;
  /** Every RIMEJAW of the final stage (dead ones included, until the next run). */
  bosses: Boss[] = [];
  private reinforceT = 0;
  /** Camera looks at the boss instead of at Lofi while > 0 (boss intro). */
  focusT = 0;
  /** Seconds since RIMEJAW started to wake (the ground ring and rumble), or -1. Drives the gate burst. */
  bossWake = -1;
  cine: Cine | null = null;
  combo = 0;
  bestCombo = 0;
  private comboT = 0;
  kills = 0;
  elapsed = 0;
  /** Bumped on every hit Lofi takes, so the HUD can flash. */
  hurtTick = 0;
  comboTick = 0;
  /** Set when the player confirmed on the win / lose screen: the game restarts the run. */
  wantsRestart = false;
  /** Total simulation steps taken this run (tests wait on this). */
  ticks = 0;
  /** ?quiet: no waves are started (screenshot staging). */
  private quiet = false;

  /** The un-slowed clock that delayed calls run on (Phaser's scene clock in the 2D game). */
  private clock = 0;
  private timers: { at: number; fn: () => void }[] = [];
  /** The pending "RIMEJAW wakes" call after ROOM CLEAR, so confirm can bring it forward. */
  private bossTimer: { at: number; fn: () => void } | null = null;

  /** Big center banner. The game points this at the overlay. */
  onBanner: (title: string, sub: string, persistent: boolean) => void = () => {};

  constructor(
    readonly controls: Rumbler,
    private view: ViewLink,
  ) {
    // Jarvis picks the archers' targets (?targeting=nearest swaps in the plain chooser, see Game).
    this.bowmen.choose = jarvis;
    // They wait for Lofi's call: the army is what good fighting earns, not what fights instead.
    this.bowmen.held = true;
    this.reset();
  }

  get now() {
    return this.clock;
  }

  /**
   * The RIMEJAW the HUD and the camera follow: the one P1 has locked, else the one still standing
   * nearest P1. Null before the final stage.
   */
  get boss(): Boss | null {
    const live = this.bosses.filter((b) => !b.dead);
    if (!live.length) return this.bosses[0] ?? null;
    const lock = this.players[0]?.lock;
    if (lock instanceof Boss && live.includes(lock)) return lock;
    const p = this.players[0];
    let best = live[0];
    for (const b of live) if (dist(b, p) < dist(best, p)) best = b;
    return best;
  }

  /** RIMEJAWs still standing. */
  get bossesLeft() {
    return this.bosses.filter((b) => !b.dead).length;
  }

  /** Non-boss enemies on the field plus those about to arrive. */
  private get minions() {
    return this.enemies.filter((e) => !(e instanceof Boss)).length + this.pending;
  }

  /** Player one. */
  get player(): Player {
    return this.players[0];
  }

  /** P1's lock-on target (the camera frames it in 1-player mode). */
  get lock(): Enemy | null {
    return this.players[0].lock;
  }

  /** Switch between 1 and 2 players. Takes effect now: the arena is reset. */
  setCoop(on: boolean) {
    this.coop = on;
    this.reset();
  }

  get allDown() {
    return this.players.every((p) => p.dead);
  }

  nearestPlayer(from: Vec): Player {
    let best = this.players[0];
    let bd = Infinity;
    for (const p of this.players) {
      if (p.dead) continue;
      const d = dist(p, from);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  get lead(): Player {
    const p = this.players[this.leadIdx] ?? this.players[0];
    if (!p.dead) return p;
    return this.players.find((q) => !q.dead) ?? p;
  }

  /** Bring `soldiers` soldiers to shoot from the ledges, one arrow per archer every `cooldown` seconds. */
  setArchers(soldiers: number, cooldown: number = this.archerCooldown, damageMul = 1) {
    this.archerSoldiers = soldiers;
    this.archerCooldown = cooldown;
    this.archerDamageMul = damageMul;
    this.bowmen.set(soldiers, cooldown, damageMul);
  }

  /** Fresh run: Lofi and the Cub at their start points, nothing scheduled. */
  reset() {
    this.enemies = [];
    this.shards = [];
    this.heals = [];
    this.icicles = [];
    this.iceAcc = 0;
    this.timers = [];
    this.bossTimer = null;
    this.clock = 0;
    this.ticks = 0;
    this.state = "between";
    this.wave = 0;
    this.combo = this.bestCombo = this.kills = 0;
    this.comboT = 0;
    this.elapsed = 0;
    this.pending = 0;
    this.bosses = [];
    this.reinforceT = 0;
    this.focusT = 0;
    this.bossWake = -1;
    this.cine = null;
    this.wantsRestart = false;
    this.act = null;
    this.leadIdx = 0;
    this.charge = 0;
    this.volleyAsked = 0;
    this.bowmen.set(this.archerSoldiers, this.archerCooldown, this.archerDamageMul);
    this.fx.reset();
    // Two players start side by side, a little apart, with the Yeti behind them.
    const gap = this.coop ? m(70) : 0;
    this.players = [new Player(this, PLAYER_START.x - gap, PLAYER_START.z, 0)];
    if (this.coop) this.players.push(new Player(this, PLAYER_START.x + gap, PLAYER_START.z, 1));
    this.cub = new Cub(this, CUB_START.x, CUB_START.z);
  }

  /**
   * Start the run. Dev / demo shortcuts: ?boss jumps to the boss, ?wave=2 to a wave, and ?quiet
   * starts an empty arena with no waves (used to stage screenshots with spawnNow()).
   */
  begin() {
    // No `location` when a server replays the fight.
    const q = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
    this.quiet = q.has("quiet");
    if (this.quiet) return;
    const first = q.has("boss") ? this.waves.length : clamp(Number(q.get("wave") ?? 1) - 1 || 0, 0, this.waves.length);
    // A cave opens with a camera move in from outside; the first wave comes after it.
    if (this.cave) {
      this.banner(this.cave.name.toUpperCase(), `${this.cave.siege ? "A FIGHT FOR THIS PLACE" : `TIER ${this.cave.tier} CAVE`} · ${this.cave.twist || (this.bowmen.count ? "YOUR HITS CALL THE ARCHERS" : "CLEAR IT OUT")}`, false);
      this.cine = { kind: "enter", t: 0, dur: 2.6, locksInput: true };
    }
    this.after(this.cave ? 2.4 : 0.7, () => this.startWave(first));
  }

  get bossStage() {
    return this.hasBoss && this.wave >= this.waves.length;
  }

  after(seconds: number, fn: () => void) {
    const timer = { at: this.clock + seconds, fn };
    this.timers.push(timer);
    return timer;
  }

  banner(title: string, sub: string, persistent: boolean) {
    this.onBanner(title, sub, persistent);
  }

  // ---------------------------------------------------------------- waves

  /** Public so tests can jump around the run. */
  startWave(i: number) {
    if (i >= this.waves.length) return this.startBoss();
    this.wave = i;
    this.state = "fight";
    // What is new in this wave, said once.
    const firstWith = (kind: EnemyKind) => this.waves.findIndex((w) => w.includes(kind)) === i;
    const sub = i === this.iceWave ? "ICEFALL: watch the shadows" : firstWith("bomber") ? "CINDERS: strike them into the others" : firstWith("brute") ? "The Brute wakes up" : "";
    this.banner(`WAVE ${i + 1}`, sub, false);
    sfx.wave();
    this.waves[i].forEach((kind, n) => this.after(0.25 + n * 0.26, () => this.spawnAt(kind)));
    this.pending = this.waves[i].length;
  }

  private startBoss() {
    this.wave = this.waves.length;
    this.state = "fight";
    this.pending = 0;
    const { x, z } = BOSS_SPAWN;
    this.fx.ring(x, z, m(260), COLOR.ember, 900, 10);
    this.fx.shake(1200, 0.004);
    sfx.telegraph();
    this.bossWake = 0;
    // 3D: the camera swings to the gate while the ground shakes, then holds on RIMEJAW (2.4 s, as 2D).
    this.cine = { kind: "boss", t: 0, dur: 0.5 + 2.4, locksInput: true };
    this.after(0.5, () => {
      if (this.state === "lost") return;
      // The twins rise together, one each side of the gate.
      for (let i = 0; i < FINAL.twins; i++) {
        const off = (i - (FINAL.twins - 1) / 2) * 2 * FINAL.spread;
        const b = new Boss(this, clamp(x + off, BOUNDS.minX + m(120), BOUNDS.maxX - m(120)), z);
        b.hp = b.maxHp = Math.round(b.maxHp * FINAL.hp * (this.cave?.hpMul ?? 1));
        this.bosses.push(b);
        this.enemies.push(b);
      }
      this.focusT = 2.4;
      this.banner(FINAL.twins > 1 ? `${BOSS_NAME} x${FINAL.twins}` : BOSS_NAME, FINAL.twins > 1 ? "There are two of them. And they brought friends." : BOSS_TITLE, false);
    });
    // The horde pours in as the intro ends.
    FINAL.horde.forEach((kind, n) => this.after(3.2 + n * FINAL.hordeGap, () => this.spawnAt(kind)));
    this.pending = FINAL.horde.length;
    this.reinforceT = 3.2 + FINAL.horde.length * FINAL.hordeGap + FINAL.reinforceEvery;
    this.after(4.2, () => {
      if (this.state === "fight") this.cub.bark("boss", true);
    });
  }

  summon(kind: EnemyKind, x: number, z: number) {
    if (this.state === "lost" || this.state === "won") return;
    // The final stage has a lot going on already: roar summons stop at the cap.
    if (this.bossStage && this.minions >= FINAL.cap) return;
    // Counted as on its way, so a burst of summons in one step still respects the cap.
    this.pending++;
    this.fx.ring(x, z, m(60), COLOR.ember, 600, 6);
    this.fx.puff(x, z, 10);
    this.after(0.45, () => {
      this.pending = Math.max(0, this.pending - 1);
      if (this.state === "lost" || this.state === "won") return;
      this.enemies.push(this.toughen(new Enemy(this, kind, x, z)));
      this.fx.snow(x, z, 14);
    });
  }

  /** Put an enemy straight into the fight, past its spawn-in (tests and screenshots). */
  spawnNow(kind: Exclude<EnemyKind, "boss">, x: number, z: number): Enemy {
    const e = new Enemy(this, kind, x, z);
    e.state = "chase";
    e.solid = true;
    e.sx = e.sy = 1;
    this.enemies.push(e);
    if (this.state === "between") this.state = "fight";
    return e;
  }

  /** A cave's enemies are tougher the higher its tier. */
  private toughen<T extends Enemy>(e: T): T {
    if (this.cave && this.cave.hpMul !== 1) e.hp = e.maxHp = Math.round(e.maxHp * this.cave.hpMul);
    return e;
  }

  private spawnPoint(): Vec {
    for (let tries = 0; tries < 40; tries++) {
      const p = { x: simRand(BOUNDS.minX + m(60), BOUNDS.maxX - m(60)), z: simRand(ARENA.margin + m(100), BOUNDS.maxZ - m(40)) };
      // Close enough to arrive on screen quickly, far enough to be fair.
      const d = dist(p, this.nearestPlayer(p));
      if (d < m(360) || (d > m(950) && tries < 30)) continue;
      if (this.obstacles.some((o) => dist(p, o) < o.r + m(80))) continue;
      return p;
    }
    return { x: ARENA.margin + m(100), z: ARENA.margin + m(140) };
  }

  private spawnAt(kind: EnemyKind) {
    if (this.state === "lost") return;
    const p = this.spawnPoint();
    // Telegraph the spawn so it is never unfair.
    this.fx.ring(p.x, p.z, kind === "brute" ? m(120) : m(60), COLOR.ember, 600, 6);
    this.fx.puff(p.x, p.z, 10);
    this.after(0.45, () => {
      if (this.state === "lost" || this.state === "won") {
        this.pending = Math.max(0, this.pending - 1);
        return;
      }
      this.enemies.push(this.toughen(new Enemy(this, kind, p.x, p.z)));
      this.pending = Math.max(0, this.pending - 1);
      this.fx.snow(p.x, p.z, 14);
    });
  }

  private checkWaveDone() {
    if (this.state !== "fight") return;
    if (this.bossStage) {
      if (this.bosses.length === 0 || this.bosses.some((b) => !b.dead)) return;
      // The curse breaks: everything it summoned shatters too.
      for (const e of this.enemies) {
        if (e.targetable) e.onHit(9999, { x: 0, z: -1 }, 0, "slam");
        else e.dead = true;
      }
      this.state = "won";
      this.focusT = 0;
      this.after(0.9, () => this.banner(this.bosses.length > 1 ? `${BOSS_NAME}S FALL` : `${BOSS_NAME} FALLS`, this.cave ? press("to go back to the map") : `The pass is open. ${press("to go again")}`, true));
      return;
    }
    if (this.pending > 0 || this.enemies.length > 0) return;
    this.state = "between";
    // 2 players: a Lofi who went down gets back up when the room is clear.
    for (const p of this.players) if (p.dead) this.revivePlayer(p, 0.4);
    if (this.quiet) return;
    // The state guards fix a bug the 2D game has: Lofi can still be killed between waves by a
    // shard already in the air, and the timer would then flip the lost run back to "fight".
    if (this.wave + 1 < this.waves.length) {
      this.after(1.3, () => {
        if (this.state === "between") this.startWave(this.wave + 1);
      });
    } else if (!this.hasBoss) {
      // A cave without a boss: the last wave down wins it.
      this.state = "won";
      this.fx.slowmo(0.25, 1.2);
      sfx.clear();
      this.after(0.9, () => this.banner(this.cave ? `${this.cave.name.toUpperCase()} CLEARED` : "ROOM CLEAR", press("to go back to the map"), true));
    } else {
      // Last wave down: a breath, then the ground starts shaking.
      this.fx.slowmo(0.2, 1.2);
      sfx.clear();
      this.banner("ROOM CLEAR", "Something big is waking up...", false);
      this.cine = { kind: "clear", t: 0, dur: 1.6, locksInput: false };
      this.bossTimer = this.after(2.4, () => {
        this.bossTimer = null;
        if (this.state === "between") this.startWave(this.waves.length);
      });
    }
  }

  // ---------------------------------------------------------------- World

  /**
   * Where Lofi's attacks go: at the lock-on target if there is one, else where the camera faces on
   * the ground, snapped to the nearest targetable enemy inside the assist cone (the 2D gamepad assist).
   */
  aimDir(p: Player = this.player): Vec {
    if (p.lock && p.lock.targetable) {
      const d = norm(p.lock.x - p.x, p.lock.z - p.z);
      if (d.x || d.z) return d;
    }
    let dir = this.coop ? this.bodyDir(p) : this.view.forward();
    let best: Enemy | null = null;
    let bestScore = Infinity;
    const base = Math.atan2(dir.z, dir.x);
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const d = dist(e, p);
      if (d > AIM.range + e.r) continue;
      const off = Math.abs(angleDiff(base, Math.atan2(e.z - p.z, e.x - p.x)));
      if (off > AIM.cone) continue;
      const score = d * (1 + off * 1.5);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      const d = norm(best.x - p.x, best.z - p.z);
      if (d.x || d.z) dir = d;
    }
    return dir;
  }

  faceDir(p: Player = this.player): Vec | null {
    if (!this.coop && this.view.firstPerson()) return this.view.forward();
    if (p.lock && this.lockable(p.lock)) {
      const d = norm(p.lock.x - p.x, p.lock.z - p.z);
      if (d.x || d.z) return d;
    }
    return null;
  }

  heelAhead() {
    return !this.coop && this.view.firstPerson();
  }

  /** 2 players: a Lofi aims where they are running, or where they face when standing still. */
  private bodyDir(p: Player): Vec {
    const mv = p.moveInput;
    if (Math.hypot(mv.x, mv.z) > 0.2) return norm(mv.x, mv.z);
    return { x: Math.cos(p.heading), z: Math.sin(p.heading) };
  }

  private lockable(e: Enemy) {
    if (e.dead || e.state === "dying" || e.state === "spawn") return false;
    if (e instanceof Boss && (e.bs === "intro" || e.bs === "dying")) return false;
    return this.enemies.includes(e);
  }

  /**
   * Lock-on: the first press locks the enemy the camera looks at. Each further press moves to the
   * nearest enemy not yet visited in this cycle; once every enemy has had its turn, the next press
   * releases the lock. (Visiting each once keeps the cycle predictable while enemies move around.)
   */
  cycleLock(p: Player = this.player) {
    const list = this.enemies.filter((e) => this.lockable(e));
    if (!list.length) {
      p.lock = null;
      p.lockSeen.clear();
      return;
    }
    let next: Enemy | null = null;
    if (!p.lock || !list.includes(p.lock)) {
      p.lockSeen.clear();
      const f = this.coop ? this.bodyDir(p) : this.view.forward();
      const base = Math.atan2(f.z, f.x);
      let bestScore = Infinity;
      for (const e of list) {
        const off = Math.abs(angleDiff(base, Math.atan2(e.z - p.z, e.x - p.x)));
        const score = dist(e, p) * (1 + off * 1.5);
        if (score < bestScore) {
          bestScore = score;
          next = e;
        }
      }
    } else {
      let bd = Infinity;
      for (const e of list) {
        if (p.lockSeen.has(e)) continue;
        const d = dist(e, p);
        if (d < bd) {
          bd = d;
          next = e;
        }
      }
    }
    p.lock = next;
    if (next) p.lockSeen.add(next);
    else p.lockSeen.clear();
    sfx.ui();
  }

  strike(s: Strike): number {
    let n = 0;
    const dirAng = s.dir ? Math.atan2(s.dir.z, s.dir.x) : 0;
    const inCone = (x: number, z: number, r: number) => {
      const dx = x - s.x;
      const dz = z - s.z;
      const d = Math.hypot(dx, dz);
      if (d > s.reach + r) return false;
      if (s.dir && s.arc && d > r) {
        if (Math.abs(angleDiff(dirAng, Math.atan2(dz, dx))) > s.arc / 2) return false;
      }
      return true;
    };
    for (const e of this.enemies) {
      if (!e.targetable || s.hitSet?.has(e)) continue;
      if (!inCone(e.x, e.z, e.r)) continue;
      s.hitSet?.add(e);
      const d = Math.hypot(e.x - s.x, e.z - s.z) > m(1) ? norm(e.x - s.x, e.z - s.z) : (s.dir ?? { x: 1, z: 0 });
      this.hitEnemy(e, s.dmg, d, s.kb, s.source);
      n++;
    }
    if (s.reflect) {
      for (const sh of this.shards) {
        if (sh.owner !== "enemy" || !inCone(sh.x, sh.z, TUNE.shard.radius + m(10))) continue;
        this.reflectShard(sh);
      }
    }
    return n;
  }

  /** Where a volley called by `p` would fall: the locked enemy, else the thickest crowd ahead, else a spot ahead. */
  volleyAim(p: Player = this.player): Vec {
    const lock = p.lock;
    if (lock && lock.targetable) return { x: lock.x, z: lock.z };
    const f = this.view.forward();
    let best: Enemy | null = null;
    let bestScore = 0;
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      // Ahead means within about 60 degrees of the camera, or right on top of Lofi.
      if (d > 16 || (d > 3 && (dx * f.x + dz * f.z) / d < 0.5)) continue;
      let near = 0;
      for (const o of this.enemies) if (o.targetable && Math.hypot(o.x - e.x, o.z - e.z) <= VOLLEY.radius) near++;
      const score = near * 100 - d;
      if (!best || score > bestScore) {
        best = e;
        bestScore = score;
      }
    }
    return best ? { x: best.x, z: best.z } : { x: p.x + f.x * 6, z: p.z + f.z * 6 };
  }

  get volleyReady() {
    return this.bowmen.count > 0 && this.charge >= 1 && !this.bowmen.area;
  }

  callVolley(p: Player): boolean {
    if (!this.volleyReady) return false;
    this.charge = 0;
    this.bowmen.volley(this.volleyAim(p));
    sfx.telegraph();
    return true;
  }

  private chargeVolley(source: HitSource) {
    const gain = CHARGE[source];
    if (!gain || !this.bowmen.count) return;
    // Trained archers (and a Quickdraw Commander) shorten their cooldown: here that fills the meter faster.
    this.charge = Math.min(1, this.charge + (gain * BOWMEN.cooldown) / this.bowmen.cooldown);
  }

  hitEnemy(e: Enemy, dmg: number, dir: Vec, kb: number, source: HitSource) {
    // RIMEJAW's hide turns some of each arrow: a great army helps a lot against it, but cannot end the fight alone.
    if (source === "arrow" && e instanceof Boss) dmg = Math.max(1, Math.round(dmg * 0.6));
    this.chargeVolley(source);
    const big = source === "heavy" || source === "slam" || source === "reflect";
    e.onHit(dmg, dir, kb, source);
    this.fx.number({ x: e.x, y: e.y + e.r * 2.6, z: e.z }, dmg, big, source === "slam" || source === "toss" ? CSS.gold : CSS.snow);
    this.fx.ice(e.x, e.z, big ? 8 : 4, e.y + e.r);
    sfx.hit(big);
    if (source !== "cub" && source !== "arrow") {
      this.combo++;
      this.comboT = 2.2;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.comboTick++;
    }
  }

  hurtPlayer(p: Player, dmg: number, from: Vec, kb: number) {
    if (this.state === "won" || this.state === "lost") return;
    if (!p.hurt(this.cave ? Math.round(dmg * this.cave.dmgMul) : dmg, from, kb)) return;
    this.fx.shake(220, 0.012);
    this.fx.freeze(0.07);
    this.fx.number({ x: p.x, y: m(110), z: p.z }, dmg, false, CSS.danger);
    this.controls.rumble(220, 1, 0.6);
    sfx.hurt();
    this.combo = 0;
    this.hurtTick++;
    if (p.dead) {
      p.lock = null;
      if (this.allDown) this.onLose();
      else this.fx.say(() => ({ x: p.x, y: m(130), z: p.z }), `P${p.index + 1} DOWN · STAND CLOSE TO REVIVE`, CSS.snow, 2600, 20);
    }
  }

  /** 2 players: stand next to a fallen partner for this long to get them back up. */
  static readonly REVIVE_TIME = 2;
  /** ...within this distance (meters). */
  static readonly REVIVE_RANGE = m(110);

  private revivePlayer(p: Player, frac: number) {
    p.revive(frac);
    this.fx.ring(p.x, p.z, m(90), COLOR.gold, 420, 10);
    this.fx.snow(p.x, p.z, 18);
    this.fx.say({ x: p.x, y: m(130), z: p.z }, `P${p.index + 1} IS BACK!`, CSS.gold, 1200);
    sfx.clear();
  }

  inHeal(x: number, z: number) {
    return this.heals.some((h) => Math.hypot(x - h.x, z - h.z) <= h.r);
  }

  plantHeal(x: number, z: number) {
    const H = TUNE.heal;
    this.heals = [{ x, z, r: H.radius, t: 0, shown: new Map(), beat: 0, sparkle: 0 }];
    this.fx.ring(x, z, H.radius, COLOR.heal, 500, 12);
    this.fx.snow(x, z, 24);
    sfx.clear();
  }

  /** Heal whoever stands in a circle; a fallen Lofi in it gets back up on their own, slowly. */
  private updateHeals(dt: number) {
    if (!this.heals.length) return;
    const H = TUNE.heal;
    this.heals = this.heals.filter((h) => {
      h.t += dt;
      h.beat -= dt;
      // Health pluses drift up out of the circle.
      h.sparkle -= dt;
      if (h.sparkle <= 0 && h.t < H.time - 0.5) {
        h.sparkle = 0.16;
        const a = simRand(0, Math.PI * 2);
        const r = h.r * Math.sqrt(simRandom()) * 0.9;
        this.fx.say({ x: h.x + Math.cos(a) * r, y: simRand(0.1, 0.6), z: h.z + Math.sin(a) * r }, "+", CSS.heal, 380, simRand(26, 38));
      }
      const pulse = h.beat <= 0;
      if (pulse) {
        h.beat = 1;
        this.fx.ring(h.x, h.z, h.r * 0.9, COLOR.heal, 700, 6);
      }
      const inside = (a: Actor) => Math.hypot(a.x - h.x, a.z - h.z) <= h.r + a.r * 0.5;
      const actors: Actor[] = [...this.players, this.cub];
      for (const a of actors) {
        if (!inside(a)) continue;
        if (a instanceof Player && a.dead) {
          if (this.coop && this.state !== "lost") {
            a.reviveK += dt / (Arena.REVIVE_TIME * 1.25);
            if (a.reviveK >= 1) this.revivePlayer(a, 0.5);
          }
          continue;
        }
        if (a === this.cub && this.cub.down) continue;
        const before = a.hp;
        a.hp = Math.min(a.maxHp, a.hp + H.perSec * dt);
        h.shown.set(a, (h.shown.get(a) ?? 0) + (a.hp - before));
      }
      if (pulse) {
        for (const [a, n] of h.shown) {
          if (n >= 1) this.fx.number({ x: a.x, y: m(120), z: a.z }, Math.round(n), false, CSS.heal);
        }
        h.shown.clear();
      }
      return h.t < H.time;
    });
  }

  /** 2 players: the two Lofis can't get further apart than this (meters), so the shared camera stays close. */
  static readonly TETHER = 12.5;

  /** Pull two Lofis that are too far apart back toward each other (a Yeti Toss in flight is left alone). */
  private tether() {
    if (!this.coop) return;
    const [a, b] = this.players;
    if (a.dead || b.dead) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    const over = d - Arena.TETHER;
    if (over <= 0) return;
    const nx = dx / d;
    const nz = dz / d;
    const free = (p: Player) => p.state !== "tossed" && p.state !== "grabbed";
    const ka = free(a) ? (free(b) ? 0.5 : 1) : 0;
    const kb = free(b) ? 1 - ka : 0;
    a.x += nx * over * ka;
    a.z += nz * over * ka;
    b.x -= nx * over * kb;
    b.z -= nz * over * kb;
    // Kill the velocity that pulls them apart, so it reads as a wall and not as jitter.
    for (const [p, s] of [[a, -1], [b, 1]] as const) {
      const out = (p.vx * nx + p.vz * nz) * s;
      if (out > 0) {
        p.vx -= nx * out * s;
        p.vz -= nz * out * s;
      }
    }
  }

  /** 2 players: a standing Lofi close to a fallen one fills their revive meter. */
  private updateRevives(dt: number) {
    if (!this.coop || this.state === "lost" || this.state === "won") return;
    for (const p of this.players) {
      if (!p.dead) continue;
      const helper = this.players.some((q) => q !== p && !q.dead && dist(q, p) < Arena.REVIVE_RANGE);
      // (A healing circle fills the meter on its own: see updateHeals. No decay while in one.)
      const healing = this.heals.some((h) => Math.hypot(p.x - h.x, p.z - h.z) <= h.r);
      if (helper) p.reviveK += dt / Arena.REVIVE_TIME;
      else if (!healing) p.reviveK = Math.max(0, p.reviveK - dt * 0.5);
      if (p.reviveK >= 1) this.revivePlayer(p, 0.5);
    }
  }

  hurtCub(dmg: number, from: Vec, kb: number) {
    if (!this.cub.hurt(dmg, from, kb)) return;
    this.fx.number({ x: this.cub.x, y: m(80), z: this.cub.z }, dmg, false, CSS.ice);
    sfx.hurt();
  }

  fireShard(x: number, z: number, dir: Vec) {
    const sp = TUNE.enemy.archer.shardSpeed;
    this.shards.push({ x, z, vx: dir.x * sp, vz: dir.z * sp, life: 2.4, owner: "enemy", px: x, pz: z });
    sfx.shardFire();
  }

  private reflectShard(sh: Shard) {
    sh.owner = "lofi";
    sh.life = 2;
    // Send it back at the nearest enemy.
    let target: Enemy | null = null;
    let bd = Infinity;
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const d = dist(e, sh);
      if (d < bd) {
        bd = d;
        target = e;
      }
    }
    const dir = target ? norm(target.x - sh.x, target.z - sh.z) : norm(-sh.vx, -sh.vz);
    sh.vx = dir.x * TUNE.shard.reflectSpeed;
    sh.vz = dir.z * TUNE.shard.reflectSpeed;
    this.fx.say({ x: sh.x, y: m(60), z: sh.z }, "PARRY!", CSS.ice, 500);
    this.fx.freeze(0.06);
    sfx.reflect();
  }

  private onLose() {
    this.state = "lost";
    this.fx.slowmo(0.25, 1.4);
    this.banner(this.coop ? "BOTH LOFIS ARE DOWN" : "LOFI IS DOWN", this.cave ? press("to go back to the map") : press("to try again"), true);
  }

  // ---------------------------------------------------------------- loop

  /**
   * One fixed simulation step (STEP seconds of real time). `input` is one set of actions per Lofi
   * (a single set drives P1; a missing P2 set means P2 does nothing this step).
   */
  tick(input: Actions | Actions[]) {
    const acts = Array.isArray(input) ? input : [input];
    const a = acts[0];
    const realDt = STEP;
    this.ticks++;
    for (const p of this.players) p.savePrev();
    this.cub.savePrev();
    for (const e of this.enemies) e.savePrev();
    for (const sh of this.shards) {
      sh.px = sh.x;
      sh.pz = sh.z;
    }

    // Camera-relative movement: the stick's forward is the camera's forward on the ground.
    const f = this.view.forward();
    for (const ac of acts) ac.move = { x: -f.z * ac.stick.x + f.x * ac.stick.y, z: f.x * ac.stick.x + f.z * ac.stick.y };
    // Confirm from any player skips the scripted moments and restarts after a win / loss.
    const confirm = acts.some((ac) => ac.confirm);
    if (this.cine) {
      this.cine.t += realDt;
      const locked = this.cine.locksInput;
      // "Skippable with confirm."
      if (this.cine.t >= this.cine.dur || (locked && confirm && this.cine.t > 0.3)) this.cine = null;
      if (locked) {
        // Lofi waits while the camera is away (this step too, so the skip press is not also a dodge).
        for (const ac of acts) {
          ac.move = { x: 0, z: 0 };
          ac.light = ac.heavy = ac.dodge = ac.toss = ac.order = ac.lock = ac.volley = false;
        }
      }
    }
    this.act = a;

    // "Skippable with confirm": the scripted slow moments (ROOM CLEAR, the boss breaking, its death,
    // defeat) end early on confirm, and ROOM CLEAR goes straight to the boss.
    if (confirm && this.fx.slowAge > 0.35 && (this.state === "fight" || this.state === "between")) {
      this.fx.endSlowmo();
      if (this.cine && this.cine.kind === "clear") this.cine = null;
      if (this.bossTimer) this.bossTimer.at = this.clock;
    }

    // Delayed calls run on the un-slowed clock, like Phaser's scene timers.
    this.clock += realDt;
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.clock);
      if (due.length) {
        this.timers = this.timers.filter((t) => t.at > this.clock);
        for (const t of due) t.fn();
      }
    }

    if ((this.state === "won" || this.state === "lost") && confirm && this.fx.timeScale > 0.9) {
      this.wantsRestart = true;
      return;
    }

    this.volleyAsked = acts.some((ac) => ac.volley) ? 0.3 : Math.max(0, this.volleyAsked - realDt);
    this.fx.update(realDt);
    if (this.bossWake >= 0) this.bossWake += realDt;
    if (this.fx.hitstop > 0) {
      this.fx.hitstop -= realDt;
      return;
    }
    const dt = realDt * this.fx.timeScale;
    if (this.state === "fight" || this.state === "between") this.elapsed += realDt;

    // Commands to the Yeti. In 2-player mode whoever calls it last is the one it stays with.
    this.players.forEach((p, i) => {
      const ac = acts[i];
      if (!ac || p.dead) return;
      if (ac.toss && this.cub.tryToss(this.aimDir(p), p)) this.leadIdx = i;
      if (ac.order) {
        this.cub.cycleOrder();
        this.leadIdx = i;
        sfx.ui();
      }
      if (ac.lock) this.cycleLock(p);
      if (this.volleyAsked > 0 && this.callVolley(p)) this.volleyAsked = 0;
    });

    this.players.forEach((p, i) => p.update(dt, acts[i] ?? IDLE));
    this.tether();
    this.updateRevives(dt);
    this.updateHeals(dt);
    this.cub.update(dt);
    for (const e of this.enemies) e.update(dt);
    this.updateShards(dt);
    this.updateIcicles(dt);
    this.bowmen.step(dt);
    this.separate();

    // Remove the dead.
    const before = this.enemies.length;
    this.enemies = this.enemies.filter((e) => !e.dead);
    this.kills += before - this.enemies.length;
    if (before !== this.enemies.length) this.checkWaveDone();
    for (const p of this.players) {
      if (p.lock && !this.lockable(p.lock)) {
        p.lock = null;
        p.lockSeen.clear();
      }
    }

    // Final stage: while a RIMEJAW stands, top the field back up now and then.
    if (this.bossStage && this.state === "fight" && this.bossesLeft > 0) {
      this.reinforceT -= dt;
      if (this.reinforceT <= 0) {
        this.reinforceT = FINAL.reinforceEvery;
        for (const kind of FINAL.reinforce) {
          if (this.minions >= FINAL.cap - 4) break;
          this.pending++;
          this.spawnAt(kind);
        }
      }
    }

    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;
    this.focusT -= realDt;
  }

  /** The last actions the sim saw (for the HUD and tests). */
  get lastActions() {
    return this.act;
  }

  /** Icicles per second right now: the icefall wave, lighter in the final stage, none between waves. */
  get iceRate(): number {
    if (this.state !== "fight" || this.quiet) return 0;
    if (this.bossStage) return this.bosses.some((b) => b.bs !== "intro") ? ICEFALL.bossRate : 0;
    return this.wave === this.iceWave ? ICEFALL.rate : 0;
  }

  /** Drop an icicle here now (tests, and the spawner). */
  dropIcicle(x: number, z: number) {
    this.icicles.push({ x: clamp(x, BOUNDS.minX, BOUNDS.maxX), z: clamp(z, BOUNDS.minZ, BOUNDS.maxZ), t: 0, dur: ICEFALL.warn });
  }

  private updateIcicles(dt: number) {
    const I = ICEFALL;
    // Spawn.
    const rate = this.iceRate;
    if (rate > 0 && this.icicles.length < I.max) {
      this.iceAcc += dt * rate;
      while (this.iceAcc >= 1) {
        this.iceAcc -= 1;
        const live = this.players.filter((p) => !p.dead);
        if (live.length && simRandom() < I.aimed) {
          // Aimed: where that Lofi is heading, give or take a step.
          const p = live[Math.floor(simRandom() * live.length)];
          this.dropIcicle(p.x + p.vx * I.warn * 0.5 + simRand(-m(40), m(40)), p.z + p.vz * I.warn * 0.5 + simRand(-m(40), m(40)));
        } else this.dropIcicle(simRand(BOUNDS.minX, BOUNDS.maxX), simRand(BOUNDS.minZ + m(60), BOUNDS.maxZ));
      }
    } else this.iceAcc = 0;

    // Land.
    if (!this.icicles.length) return;
    this.icicles = this.icicles.filter((ic) => {
      ic.t += dt;
      if (ic.t < ic.dur) return true;
      const R = I.radius;
      this.fx.ring(ic.x, ic.z, R * 1.3, COLOR.ice, 300, 8);
      this.fx.ice(ic.x, ic.z, 12, 0.3);
      this.fx.snow(ic.x, ic.z, 10);
      this.fx.shake(90, 0.004);
      sfx.shatter();
      for (const p of this.players) {
        if (!p.dead && !p.invulnerable && Math.hypot(p.x - ic.x, p.z - ic.z) <= R + p.r) this.hurtPlayer(p, I.dmg, ic, I.kb);
      }
      const c = this.cub;
      if (!c.down && Math.hypot(c.x - ic.x, c.z - ic.z) <= R + c.r) this.hurtCub(I.dmg, ic, I.kb);
      for (const e of this.enemies) {
        if (!e.targetable || e instanceof Boss || Math.hypot(e.x - ic.x, e.z - ic.z) > R + e.r) continue;
        e.onHit(I.dmg, norm(e.x - ic.x, e.z - ic.z), I.kb, "reflect");
        this.fx.number({ x: e.x, y: e.y + e.r * 2.6, z: e.z }, I.dmg, false, CSS.ice);
      }
      return false;
    });
  }

  private updateShards(dt: number) {
    const c = this.cub;
    const R = TUNE.shard.radius;
    this.shards = this.shards.filter((sh) => {
      sh.x += sh.vx * dt;
      sh.z += sh.vz * dt;
      sh.life -= dt;
      let gone = sh.life <= 0 || sh.x < 0 || sh.x > ARENA.w || sh.z < 0 || sh.z > ARENA.h;
      if (!gone && this.obstacles.some((o) => dist(sh, o) < o.r + R)) gone = true;
      if (!gone && sh.owner === "enemy") {
        const p = this.players.find((q) => !q.invulnerable && dist(sh, q) < q.r + R);
        if (p) {
          this.hurtPlayer(p, TUNE.enemy.archer.dmg, { x: sh.x - sh.vx, z: sh.z - sh.vz }, m(260));
          gone = true;
        } else if (!c.down && dist(sh, c) < c.r + R) {
          this.hurtCub(TUNE.enemy.archer.dmg, { x: sh.x - sh.vx, z: sh.z - sh.vz }, m(200));
          gone = true;
        }
      } else if (!gone) {
        for (const e of this.enemies) {
          if (e.targetable && dist(sh, e) < e.r + R + m(6)) {
            this.hitEnemy(e, TUNE.shard.reflectDmg, norm(sh.vx, sh.vz), m(420), "reflect");
            gone = true;
            break;
          }
        }
      }
      if (gone) {
        this.fx.ice(sh.x, sh.z, 5, SHARD_LIFT);
        return false;
      }
      return true;
    });
  }

  /** Push overlapping bodies apart and out of pillars. */
  private separate() {
    const bodies: Actor[] = [];
    for (const p of this.players) if (p.state !== "dodge" && p.state !== "tossed" && p.state !== "grabbed" && !p.dead) bodies.push(p);
    if (!this.cub.down && this.cub.state !== "throw") bodies.push(this.cub);
    for (const e of this.enemies) if (e.solid && e.targetable) bodies.push(e);

    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || m(0.01);
        const overlap = a.r + b.r - d;
        if (overlap <= 0) continue;
        const total = a.mass + b.mass;
        const nx = dx / d;
        const nz = dz / d;
        a.x -= nx * overlap * (b.mass / total);
        a.z -= nz * overlap * (b.mass / total);
        b.x += nx * overlap * (a.mass / total);
        b.z += nz * overlap * (a.mass / total);
      }
    }
    const all: Actor[] = [...this.players, this.cub, ...this.enemies];
    for (const a of all) {
      if (a.y > m(20)) continue;
      for (const o of this.obstacles) {
        const dx = a.x - o.x;
        const dz = a.z - o.z;
        const d = Math.hypot(dx, dz) || m(0.01);
        const overlap = a.r + o.r - d;
        if (overlap > 0) {
          a.x += (dx / d) * overlap;
          a.z += (dz / d) * overlap;
        }
      }
    }
  }
}

// Port of game/src/scenes/ArenaScene.ts: waves, the boss hand-off, strikes, shards, body separation,
// combo, win / lose. Simulation only: nothing here draws. One tick() = one fixed 60 Hz step.

import { AIM, ARENA, COLOR, CSS, m, SHARD_LIFT, STEP, TUNE } from "../config";
import { Fx } from "../core/Fx";
import type { Actions } from "../core/Input";
import { angleDiff, clamp, dist, norm, rand, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import type { Actor } from "../sim/Actor";
import { BOSS_NAME, BOSS_TITLE, Boss } from "../sim/Boss";
import { Cub } from "../sim/Cub";
import { Enemy, type EnemyKind } from "../sim/Enemy";
import { Player } from "../sim/Player";
import type { HitSource, Obstacle, Rumbler, Strike, World } from "../sim/World";
import { BOSS_SPAWN, BOUNDS, CUB_START, PILLARS, PLAYER_START } from "./layout";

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

export const WAVES: EnemyKind[][] = [
  ["imp", "imp", "imp", "imp"],
  ["imp", "archer", "imp", "imp", "archer"],
  ["brute", "imp", "archer", "imp", "imp", "archer"],
];

export type ArenaState = "fight" | "between" | "won" | "lost";

/** What the simulation needs to know about the camera. Implemented by the camera rig. */
export interface ViewLink {
  /** The camera's forward direction flattened onto the ground (unit). */
  forward(): Vec;
  /** True while the player looks through Lofi's eyes. */
  firstPerson(): boolean;
}

/** Scripted camera moment. While one with `locksInput` runs, Lofi does not take input. */
export interface Cine {
  kind: "boss" | "clear";
  /** Seconds since it began. */
  t: number;
  dur: number;
  locksInput: boolean;
}

export class Arena implements World {
  readonly fx = new Fx();
  player!: Player;
  cub!: Cub;
  enemies: Enemy[] = [];
  readonly obstacles: Obstacle[] = PILLARS;
  shards: Shard[] = [];
  private act: Actions | null = null;
  private pending = 0;

  state: ArenaState = "between";
  wave = 0;
  /** Waves before the boss. */
  readonly totalWaves = WAVES.length;
  boss: Boss | null = null;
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
  /** Lock-on target (3D). */
  lock: Enemy | null = null;
  /** Enemies already visited in the current lock-on cycle. */
  private lockSeen = new Set<Enemy>();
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
    this.reset();
  }

  get now() {
    return this.clock;
  }

  /** Fresh run: Lofi and the Cub at their start points, nothing scheduled. */
  reset() {
    this.enemies = [];
    this.shards = [];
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
    this.boss = null;
    this.focusT = 0;
    this.bossWake = -1;
    this.cine = null;
    this.lock = null;
    this.lockSeen.clear();
    this.wantsRestart = false;
    this.act = null;
    this.fx.reset();
    this.player = new Player(this, PLAYER_START.x, PLAYER_START.z);
    this.cub = new Cub(this, CUB_START.x, CUB_START.z);
  }

  /**
   * Start the run. Dev / demo shortcuts: ?boss jumps to the boss, ?wave=2 to a wave, and ?quiet
   * starts an empty arena with no waves (used to stage screenshots with spawnNow()).
   */
  begin() {
    const q = new URLSearchParams(location.search);
    this.quiet = q.has("quiet");
    if (this.quiet) return;
    const first = q.has("boss") ? WAVES.length : clamp(Number(q.get("wave") ?? 1) - 1 || 0, 0, WAVES.length);
    this.after(0.7, () => this.startWave(first));
  }

  get bossStage() {
    return this.wave >= WAVES.length;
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
    if (i >= WAVES.length) return this.startBoss();
    this.wave = i;
    this.state = "fight";
    this.banner(`WAVE ${i + 1}`, i === WAVES.length - 1 ? "The Brute wakes up" : "", false);
    sfx.wave();
    WAVES[i].forEach((kind, n) => this.after(0.25 + n * 0.26, () => this.spawnAt(kind)));
    this.pending = WAVES[i].length;
  }

  private startBoss() {
    this.wave = WAVES.length;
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
      this.boss = new Boss(this, x, z);
      this.enemies.push(this.boss);
      this.focusT = 2.4;
      this.banner(BOSS_NAME, BOSS_TITLE, false);
    });
    this.after(4.2, () => {
      if (this.state === "fight") this.cub.bark("boss", true);
    });
  }

  summon(kind: EnemyKind, x: number, z: number) {
    if (this.state === "lost" || this.state === "won") return;
    this.fx.ring(x, z, m(60), COLOR.ember, 600, 6);
    this.fx.puff(x, z, 10);
    this.after(0.45, () => {
      if (this.state === "lost" || this.state === "won") return;
      this.enemies.push(new Enemy(this, kind, x, z));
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

  private spawnPoint(): Vec {
    for (let tries = 0; tries < 40; tries++) {
      const p = { x: rand(BOUNDS.minX + m(60), BOUNDS.maxX - m(60)), z: rand(ARENA.margin + m(100), BOUNDS.maxZ - m(40)) };
      // Close enough to arrive on screen quickly, far enough to be fair.
      const d = dist(p, this.player);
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
      if (this.state === "lost") return;
      this.enemies.push(new Enemy(this, kind, p.x, p.z));
      this.pending--;
      this.fx.snow(p.x, p.z, 14);
    });
  }

  private checkWaveDone() {
    if (this.state !== "fight") return;
    if (this.bossStage) {
      if (!this.boss?.dead) return;
      // The curse breaks: everything it summoned shatters too.
      for (const e of this.enemies) {
        if (e.targetable) e.onHit(9999, { x: 0, z: -1 }, 0, "slam");
        else e.dead = true;
      }
      this.state = "won";
      this.focusT = 0;
      this.after(0.9, () => this.banner(`${BOSS_NAME} FALLS`, "The pass is open. Press A / Enter to go again", true));
      return;
    }
    if (this.pending > 0 || this.enemies.length > 0) return;
    this.state = "between";
    if (this.quiet) return;
    // The state guards fix a bug the 2D game has: Lofi can still be killed between waves by a
    // shard already in the air, and the timer would then flip the lost run back to "fight".
    if (this.wave + 1 < WAVES.length) {
      this.after(1.3, () => {
        if (this.state === "between") this.startWave(this.wave + 1);
      });
    } else {
      // Last wave down: a breath, then the ground starts shaking.
      this.fx.slowmo(0.2, 1.2);
      sfx.clear();
      this.banner("ROOM CLEAR", "Something big is waking up...", false);
      this.cine = { kind: "clear", t: 0, dur: 1.6, locksInput: false };
      this.bossTimer = this.after(2.4, () => {
        this.bossTimer = null;
        if (this.state === "between") this.startWave(WAVES.length);
      });
    }
  }

  // ---------------------------------------------------------------- World

  /**
   * Where Lofi's attacks go: at the lock-on target if there is one, else where the camera faces on
   * the ground, snapped to the nearest targetable enemy inside the assist cone (the 2D gamepad assist).
   */
  aimDir(): Vec {
    const p = this.player;
    if (this.lock && this.lock.targetable) {
      const d = norm(this.lock.x - p.x, this.lock.z - p.z);
      if (d.x || d.z) return d;
    }
    let dir = this.view.forward();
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

  faceDir(): Vec | null {
    if (this.view.firstPerson()) return this.view.forward();
    if (this.lock && this.lockable(this.lock)) {
      const d = norm(this.lock.x - this.player.x, this.lock.z - this.player.z);
      if (d.x || d.z) return d;
    }
    return null;
  }

  heelAhead() {
    return this.view.firstPerson();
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
  cycleLock() {
    const p = this.player;
    const list = this.enemies.filter((e) => this.lockable(e));
    if (!list.length) {
      this.lock = null;
      this.lockSeen.clear();
      return;
    }
    let next: Enemy | null = null;
    if (!this.lock || !list.includes(this.lock)) {
      this.lockSeen.clear();
      const f = this.view.forward();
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
        if (this.lockSeen.has(e)) continue;
        const d = dist(e, p);
        if (d < bd) {
          bd = d;
          next = e;
        }
      }
    }
    this.lock = next;
    if (next) this.lockSeen.add(next);
    else this.lockSeen.clear();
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

  hitEnemy(e: Enemy, dmg: number, dir: Vec, kb: number, source: HitSource) {
    const big = source === "heavy" || source === "slam" || source === "reflect";
    e.onHit(dmg, dir, kb, source);
    this.fx.number({ x: e.x, y: e.y + e.r * 2.6, z: e.z }, dmg, big, source === "slam" || source === "toss" ? CSS.gold : CSS.snow);
    this.fx.ice(e.x, e.z, big ? 8 : 4, e.y + e.r);
    sfx.hit(big);
    if (source !== "cub") {
      this.combo++;
      this.comboT = 2.2;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.comboTick++;
    }
  }

  hurtPlayer(dmg: number, from: Vec, kb: number) {
    if (this.state === "won" || !this.player.hurt(dmg, from, kb)) return;
    this.fx.shake(220, 0.012);
    this.fx.freeze(0.07);
    this.fx.number({ x: this.player.x, y: m(110), z: this.player.z }, dmg, false, CSS.danger);
    this.controls.rumble(220, 1, 0.6);
    sfx.hurt();
    this.combo = 0;
    this.hurtTick++;
    if (this.player.dead) this.onLose();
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
    this.banner("LOFI IS DOWN", "Press A / Enter to try again", true);
  }

  // ---------------------------------------------------------------- loop

  /** One fixed simulation step (STEP seconds of real time). */
  tick(a: Actions) {
    const realDt = STEP;
    this.ticks++;
    this.player.savePrev();
    this.cub.savePrev();
    for (const e of this.enemies) e.savePrev();
    for (const sh of this.shards) {
      sh.px = sh.x;
      sh.pz = sh.z;
    }

    // Camera-relative movement: the stick's forward is the camera's forward on the ground.
    const f = this.view.forward();
    a.move = { x: -f.z * a.stick.x + f.x * a.stick.y, z: f.x * a.stick.x + f.z * a.stick.y };
    if (this.cine) {
      this.cine.t += realDt;
      const locked = this.cine.locksInput;
      // "Skippable with confirm."
      if (this.cine.t >= this.cine.dur || (locked && a.confirm && this.cine.t > 0.3)) this.cine = null;
      if (locked) {
        // Lofi waits while the camera is away (this step too, so the skip press is not also a dodge).
        a.move = { x: 0, z: 0 };
        a.light = a.heavy = a.dodge = a.toss = a.order = a.lock = false;
      }
    }
    this.act = a;

    // "Skippable with confirm": the scripted slow moments (ROOM CLEAR, the boss breaking, its death,
    // defeat) end early on confirm, and ROOM CLEAR goes straight to the boss.
    if (a.confirm && this.fx.slowAge > 0.35 && (this.state === "fight" || this.state === "between")) {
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

    if ((this.state === "won" || this.state === "lost") && a.confirm && this.fx.timeScale > 0.9) {
      this.wantsRestart = true;
      return;
    }

    this.fx.update(realDt);
    if (this.bossWake >= 0) this.bossWake += realDt;
    if (this.fx.hitstop > 0) {
      this.fx.hitstop -= realDt;
      return;
    }
    const dt = realDt * this.fx.timeScale;
    if (this.state === "fight" || this.state === "between") this.elapsed += realDt;

    // Commands to the Yeti.
    if (!this.player.dead) {
      if (a.toss) this.cub.tryToss(this.aimDir());
      if (a.order) {
        this.cub.cycleOrder();
        sfx.ui();
      }
      if (a.lock) this.cycleLock();
    }

    this.player.update(dt, a);
    this.cub.update(dt);
    for (const e of this.enemies) e.update(dt);
    this.updateShards(dt);
    this.separate();

    // Remove the dead.
    const before = this.enemies.length;
    this.enemies = this.enemies.filter((e) => !e.dead);
    this.kills += before - this.enemies.length;
    if (before !== this.enemies.length) this.checkWaveDone();
    if (this.lock && !this.lockable(this.lock)) {
      this.lock = null;
      this.lockSeen.clear();
    }

    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;
    this.focusT -= realDt;
  }

  /** The last actions the sim saw (for the HUD and tests). */
  get lastActions() {
    return this.act;
  }

  private updateShards(dt: number) {
    const p = this.player;
    const c = this.cub;
    const R = TUNE.shard.radius;
    this.shards = this.shards.filter((sh) => {
      sh.x += sh.vx * dt;
      sh.z += sh.vz * dt;
      sh.life -= dt;
      let gone = sh.life <= 0 || sh.x < 0 || sh.x > ARENA.w || sh.z < 0 || sh.z > ARENA.h;
      if (!gone && this.obstacles.some((o) => dist(sh, o) < o.r + R)) gone = true;
      if (!gone && sh.owner === "enemy") {
        if (!p.invulnerable && dist(sh, p) < p.r + R) {
          this.hurtPlayer(TUNE.enemy.archer.dmg, { x: sh.x - sh.vx, z: sh.z - sh.vz }, m(260));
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
    const p = this.player;
    const bodies: Actor[] = [];
    if (p.state !== "dodge" && p.state !== "tossed" && p.state !== "grabbed" && !p.dead) bodies.push(p);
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
    const all: Actor[] = [p, this.cub, ...this.enemies];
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

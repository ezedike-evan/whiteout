import Phaser from "phaser";
import { ARENA, COLOR, CSS, TUNE, ZOOMS } from "../config";
import { Fx } from "../core/Fx";
import type { Actions, Input } from "../core/Input";
import { angleDiff, dist, norm, rand, type Vec } from "../core/math";
import { sfx } from "../core/Sfx";
import type { Actor, HitSource, Obstacle, Strike, World } from "../entities/Actor";
import { BOSS_NAME, BOSS_TITLE, Boss } from "../entities/Boss";
import { Cub } from "../entities/Cub";
import { Enemy, type EnemyKind } from "../entities/Enemy";
import { Player } from "../entities/Player";
import { controls } from "./BootScene";

interface Shard {
  x: number;
  y: number; // ground position; sprite is drawn higher
  vx: number;
  vy: number;
  life: number;
  owner: "enemy" | "lofi";
  sprite: Phaser.GameObjects.Image;
}

const WAVES: EnemyKind[][] = [
  ["imp", "imp", "imp", "imp"],
  ["imp", "archer", "imp", "imp", "archer"],
  ["brute", "imp", "archer", "imp", "imp", "archer"],
];

const SHARD_LIFT = 40;

export type ArenaState = "fight" | "between" | "won" | "lost" | "paused";

export class ArenaScene extends Phaser.Scene implements World {
  fx!: Fx;
  controls!: Input;
  player!: Player;
  cub!: Cub;
  enemies: Enemy[] = [];
  obstacles: Obstacle[] = [];
  private shards: Shard[] = [];
  private camTarget!: Phaser.GameObjects.Zone;
  private snowfall!: Phaser.GameObjects.Particles.ParticleEmitter;
  private act: Actions | null = null;
  private pending = 0;

  state: ArenaState = "between";
  private resumeState: ArenaState = "fight";
  wave = 0;
  /** Waves before the boss. */
  readonly totalWaves = WAVES.length;
  boss: Boss | null = null;
  /** Camera looks here instead of at Lofi while > 0 (boss intro). */
  private focusT = 0;
  /** Index into ZOOMS. Remembered across restarts. */
  private zoomI = loadZoom();
  combo = 0;
  bestCombo = 0;
  private comboT = 0;
  kills = 0;
  elapsed = 0;
  /** Bumped on every hit Lofi takes, so the HUD can flash. */
  hurtTick = 0;
  comboTick = 0;

  constructor() {
    super("arena");
  }

  get stage(): Phaser.Scene {
    return this;
  }

  create() {
    this.enemies = [];
    this.shards = [];
    this.state = "between";
    this.wave = 0;
    this.combo = this.bestCombo = this.kills = 0;
    this.elapsed = 0;
    this.pending = 0;
    this.boss = null;
    this.focusT = 0;

    this.controls = controls(this.game);
    this.add.image(0, 0, "floor").setOrigin(0).setDepth(-10000);
    this.fx = new Fx(this);

    // Ice pillars as cover, placed relative to the arena so it can be resized freely.
    const W = ARENA.w;
    const H = ARENA.h;
    this.obstacles = [
      [0.27, 0.3], [0.73, 0.3], [0.27, 0.74], [0.73, 0.74],
      [0.1, 0.52], [0.9, 0.52], [0.5, 0.16], [0.5, 0.9],
    ].map(([fx, fy]) => ({ x: Math.round(W * fx), y: Math.round(H * fy), r: 44 }));
    for (const o of this.obstacles) {
      this.add.ellipse(o.x, o.y + 12, o.r * 2.6, o.r * 1, COLOR.night, 0.4).setDepth(-5000);
      this.add.image(o.x, o.y + 20, "pillar").setOrigin(0.5, 0.92).setScale(0.85).setDepth(o.y + 20);
    }

    this.player = new Player(this, ARENA.w / 2, ARENA.h / 2 + 80);
    this.cub = new Cub(this, ARENA.w / 2 - 70, ARENA.h / 2 + 120);

    this.camTarget = this.add.zone(this.player.x, this.player.y, 1, 1);
    const cam = this.cameras.main;
    cam.setBounds(0, 0, ARENA.w, ARENA.h);
    cam.startFollow(this.camTarget, false, 0.1, 0.1);
    cam.setZoom(ZOOMS[this.zoomI]);
    cam.setBackgroundColor(COLOR.night);

    this.snowfall = this.add.particles(0, 0, "flake", {
      emitZone: { type: "random", source: new Phaser.Geom.Rectangle(0, -40, ARENA.w, ARENA.h) } as unknown as Phaser.Types.GameObjects.Particles.EmitZoneData,
      frequency: 40,
      quantity: 2,
      speedY: { min: 30, max: 80 },
      speedX: { min: -30, max: 10 },
      scale: { min: 0.3, max: 0.9 },
      alpha: { start: 0.75, end: 0 },
      lifespan: 3600,
    });
    this.snowfall.setDepth(8000);

    this.scene.launch("hud");
    // Dev / demo shortcuts: ?boss jumps to the boss, ?wave=2 to a wave.
    const q = new URLSearchParams(location.search);
    const first = q.has("boss") ? WAVES.length : Phaser.Math.Clamp(Number(q.get("wave") ?? 1) - 1 || 0, 0, WAVES.length);
    this.time.delayedCall(700, () => this.startWave(first));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());
  }

  private cleanup() {
    this.enemies.forEach((e) => e.destroy());
    this.shards.forEach((s) => s.sprite.destroy());
    this.enemies = [];
    this.shards = [];
    this.boss = null;
  }

  get bossStage() {
    return this.wave >= WAVES.length;
  }

  // ---------------------------------------------------------------- waves

  private startWave(i: number) {
    if (i >= WAVES.length) return this.startBoss();
    this.wave = i;
    this.state = "fight";
    this.events.emit("banner", `WAVE ${i + 1}`, i === WAVES.length - 1 ? "The Brute wakes up" : "", false);
    sfx.wave();
    WAVES[i].forEach((kind, n) => this.time.delayedCall(250 + n * 260, () => this.spawnAt(kind)));
    this.pending = WAVES[i].length;
  }

  private startBoss() {
    this.wave = WAVES.length;
    this.state = "fight";
    this.pending = 0;
    const x = ARENA.w / 2;
    const y = Math.round(ARENA.h * 0.28);
    this.fx.ring(x, y, 260, COLOR.ember, 900, 10);
    this.fx.shake(1200, 0.004);
    sfx.telegraph();
    this.time.delayedCall(500, () => {
      if (this.state === "lost" || !this.scene.isActive()) return;
      this.boss = new Boss(this, x, y);
      this.enemies.push(this.boss);
      this.focusT = 2.4;
      this.events.emit("banner", BOSS_NAME, BOSS_TITLE, false);
      this.events.emit("boss");
    });
    this.time.delayedCall(4200, () => {
      if (this.state === "fight") this.cub.bark("boss", true);
    });
  }

  summon(kind: EnemyKind, x: number, y: number) {
    if (this.state === "lost" || this.state === "won") return;
    this.fx.ring(x, y, 60, COLOR.ember, 600, 6);
    this.fx.puff(x, y, 10);
    this.time.delayedCall(450, () => {
      if (this.state === "lost" || this.state === "won" || !this.scene.isActive()) return;
      this.enemies.push(new Enemy(this, kind, x, y));
      this.fx.snow(x, y, 14);
    });
  }

  private spawnPoint(): Vec {
    for (let tries = 0; tries < 40; tries++) {
      const p = { x: rand(ARENA.margin + 60, ARENA.w - ARENA.margin - 60), y: rand(ARENA.margin + 100, ARENA.h - ARENA.margin - 40) };
      // Close enough to arrive on screen quickly, far enough to be fair.
      const d = dist(p, this.player);
      if (d < 360 || (d > 950 && tries < 30)) continue;
      if (this.obstacles.some((o) => dist(p, o) < o.r + 80)) continue;
      return p;
    }
    return { x: ARENA.margin + 100, y: ARENA.margin + 140 };
  }

  private spawnAt(kind: EnemyKind) {
    if (this.state === "lost") return;
    const p = this.spawnPoint();
    // Telegraph the spawn so it is never unfair.
    this.fx.ring(p.x, p.y, kind === "brute" ? 120 : 60, COLOR.ember, 600, 6);
    this.fx.puff(p.x, p.y, 10);
    this.time.delayedCall(450, () => {
      if (this.state === "lost" || !this.scene.isActive()) return;
      this.enemies.push(new Enemy(this, kind, p.x, p.y));
      this.pending--;
      this.fx.snow(p.x, p.y, 14);
    });
  }

  private checkWaveDone() {
    if (this.state !== "fight") return;
    if (this.bossStage) {
      if (!this.boss?.dead) return;
      // The curse breaks: everything it summoned shatters too.
      for (const e of this.enemies) {
        if (e.targetable) e.onHit(9999, { x: 0, y: -1 }, 0, "slam");
        else e.dead = true;
      }
      this.state = "won";
      this.focusT = 0;
      this.time.delayedCall(900, () => this.events.emit("banner", `${BOSS_NAME} FALLS`, "The pass is open. Press A / Enter to go again", true));
      return;
    }
    if (this.pending > 0 || this.enemies.length > 0) return;
    this.state = "between";
    if (this.wave + 1 < WAVES.length) {
      this.time.delayedCall(1300, () => this.startWave(this.wave + 1));
    } else {
      // Last wave down: a breath, then the ground starts shaking.
      this.fx.slowmo(0.2, 1.2);
      sfx.clear();
      this.events.emit("banner", "ROOM CLEAR", "Something big is waking up...", false);
      this.time.delayedCall(2400, () => this.startWave(WAVES.length));
    }
  }

  // ---------------------------------------------------------------- World

  aimDir(): Vec {
    const p = this.player;
    const a = this.act;
    if (!a) return { x: p.facing, y: 0 };
    // Mouse aims only while it is really in use, so keyboard-only play (or a laptop touchpad that
    // switches off while typing) still aims at enemies.
    if (this.controls.device === "kbm" && a.mouseAiming) {
      const wp = this.cameras.main.getWorldPoint(a.mouse.x, a.mouse.y);
      const d = norm(wp.x - p.x, wp.y - (p.y - 24));
      if (d.x || d.y) return d;
    }
    let dir: Vec = a.stickAim ?? (Math.hypot(a.move.x, a.move.y) > 0.2 ? norm(a.move.x, a.move.y) : p.lastMove);
    // Gamepad aim assist: snap to the closest enemy inside a cone.
    let best: Enemy | null = null;
    let bestScore = Infinity;
    const base = Math.atan2(dir.y, dir.x);
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const d = dist(e, p);
      if (d > 460) continue;
      const off = Math.abs(angleDiff(base, Math.atan2(e.y - p.y, e.x - p.x)));
      if (off > 0.7) continue;
      const score = d * (1 + off * 1.5);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) dir = norm(best.x - p.x, best.y - p.y);
    return dir;
  }

  /** Camera zoom. */
  private handleExtras(a: Actions) {
    if (a.camera) {
      this.zoomI = (this.zoomI + 1) % ZOOMS.length;
      this.cameras.main.zoomTo(ZOOMS[this.zoomI], 280, "Sine.easeInOut");
      saveZoom(this.zoomI);
      this.events.emit("toast", ["CAMERA: NORMAL", "CAMERA: WIDE", "CAMERA: CLOSE"][this.zoomI] ?? "CAMERA");
      sfx.ui();
    }
  }

  strike(s: Strike): number {
    let n = 0;
    const dirAng = s.dir ? Math.atan2(s.dir.y, s.dir.x) : 0;
    const inCone = (x: number, y: number, r: number) => {
      const dx = x - s.x;
      const dy = y - s.y;
      const d = Math.hypot(dx, dy);
      if (d > s.reach + r) return false;
      if (s.dir && s.arc && d > r) {
        if (Math.abs(angleDiff(dirAng, Math.atan2(dy, dx))) > s.arc / 2) return false;
      }
      return true;
    };
    for (const e of this.enemies) {
      if (!e.targetable || s.hitSet?.has(e)) continue;
      if (!inCone(e.x, e.y, e.r)) continue;
      s.hitSet?.add(e);
      const d = Math.hypot(e.x - s.x, e.y - s.y) > 1 ? norm(e.x - s.x, e.y - s.y) : (s.dir ?? { x: 1, y: 0 });
      this.hitEnemy(e, s.dmg, d, s.kb, s.source);
      n++;
    }
    if (s.reflect) {
      for (const sh of this.shards) {
        if (sh.owner !== "enemy" || !inCone(sh.x, sh.y, TUNE.shard.radius + 10)) continue;
        this.reflectShard(sh);
      }
    }
    return n;
  }

  hitEnemy(e: Enemy, dmg: number, dir: Vec, kb: number, source: HitSource) {
    const big = source === "heavy" || source === "slam" || source === "reflect";
    e.onHit(dmg, dir, kb, source);
    this.fx.number(e.x, e.y - e.r * 2.6, dmg, big, source === "slam" || source === "toss" ? CSS.gold : CSS.snow);
    this.fx.ice(e.x, e.y - e.r, big ? 8 : 4);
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
    this.fx.number(this.player.x, this.player.y - 110, dmg, false, CSS.danger);
    this.controls.rumble(220, 1, 0.6);
    sfx.hurt();
    this.combo = 0;
    this.hurtTick++;
    if (this.player.dead) this.onLose();
  }

  hurtCub(dmg: number, from: Vec, kb: number) {
    if (!this.cub.hurt(dmg, from, kb)) return;
    this.fx.number(this.cub.x, this.cub.y - 80, dmg, false, CSS.ice);
    sfx.hurt();
  }

  fireShard(x: number, y: number, dir: Vec) {
    const sp = TUNE.enemy.archer.shardSpeed;
    const sprite = this.add.image(x, y, "shard").setRotation(Math.atan2(dir.y, dir.x));
    this.shards.push({ x, y: y + SHARD_LIFT, vx: dir.x * sp, vy: dir.y * sp, life: 2.4, owner: "enemy", sprite });
    sfx.shardFire();
  }

  private reflectShard(sh: Shard) {
    sh.owner = "lofi";
    sh.sprite.setTexture("shard_ice");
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
    const dir = target ? norm(target.x - sh.x, target.y - sh.y) : norm(-sh.vx, -sh.vy);
    sh.vx = dir.x * TUNE.shard.reflectSpeed;
    sh.vy = dir.y * TUNE.shard.reflectSpeed;
    this.fx.say(sh.x, sh.y - 60, "PARRY!", CSS.ice, 500);
    this.fx.freeze(0.06);
    sfx.reflect();
  }

  private onLose() {
    this.state = "lost";
    this.fx.slowmo(0.25, 1.4);
    this.events.emit("banner", "LOFI IS DOWN", "Press A / Enter to try again", true);
  }

  // ---------------------------------------------------------------- loop

  update(_time: number, deltaMs: number) {
    const realDt = Math.min(deltaMs / 1000, 1 / 20);
    const a = this.controls.poll();
    this.act = a;
    if (a.any) sfx.unlock();

    if (a.pause && (this.state === "fight" || this.state === "between" || this.state === "paused")) {
      if (this.state === "paused") {
        this.state = this.resumeState;
        this.time.paused = false;
        this.tweens.resumeAll();
      } else {
        this.resumeState = this.state;
        this.state = "paused";
        this.time.paused = true;
        this.tweens.pauseAll();
      }
      sfx.ui();
    }
    if (this.state === "paused") return;
    this.handleExtras(a);

    if ((this.state === "won" || this.state === "lost") && a.confirm && this.fx.timeScale > 0.9) {
      this.scene.stop("hud");
      this.scene.restart();
      return;
    }

    this.fx.update(realDt);
    if (this.fx.hitstop > 0) {
      this.fx.hitstop -= realDt;
      this.drawAll();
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
    }

    this.player.update(dt, a);
    this.cub.update(dt);
    for (const e of this.enemies) e.update(dt);
    this.updateShards(dt);
    this.separate();

    // Remove the dead.
    const before = this.enemies.length;
    this.enemies = this.enemies.filter((e) => {
      if (e.dead) {

        e.destroy();
        return false;
      }
      return true;
    });
    this.kills += before - this.enemies.length;
    if (before !== this.enemies.length) this.checkWaveDone();

    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;

    // Camera looks a little ahead of where Lofi aims.
    const aim = this.aimDir();
    const look = this.controls.device === "kbm" ? 70 : 110;
    this.focusT -= realDt;
    if (this.focusT > 0 && this.boss) {
      this.camTarget.setPosition(this.boss.x, this.boss.y - 80);
    } else {
      this.camTarget.setPosition(this.player.x + aim.x * look, this.player.y - 40 + aim.y * look * 0.7);
    }

    this.drawAll();
  }

  private updateShards(dt: number) {
    const p = this.player;
    const c = this.cub;
    const R = TUNE.shard.radius;
    this.shards = this.shards.filter((sh) => {
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.life -= dt;
      let gone = sh.life <= 0 || sh.x < 0 || sh.x > ARENA.w || sh.y < 0 || sh.y > ARENA.h;
      if (!gone && this.obstacles.some((o) => dist(sh, o) < o.r + R)) gone = true;
      if (!gone && sh.owner === "enemy") {
        if (!p.invulnerable && dist(sh, p) < p.r + R) {
          this.hurtPlayer(TUNE.enemy.archer.dmg, { x: sh.x - sh.vx, y: sh.y - sh.vy }, 260);
          gone = true;
        } else if (!c.down && dist(sh, c) < c.r + R) {
          this.hurtCub(TUNE.enemy.archer.dmg, { x: sh.x - sh.vx, y: sh.y - sh.vy }, 200);
          gone = true;
        }
      } else if (!gone) {
        for (const e of this.enemies) {
          if (e.targetable && dist(sh, e) < e.r + R + 6) {
            this.hitEnemy(e, TUNE.shard.reflectDmg, norm(sh.vx, sh.vy), 420, "reflect");
            gone = true;
            break;
          }
        }
      }
      if (gone) {
        this.fx.ice(sh.x, sh.y - SHARD_LIFT, 5);
        sh.sprite.destroy();
        return false;
      }
      sh.sprite.setPosition(sh.x, sh.y - SHARD_LIFT).setDepth(sh.y + 1);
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
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const overlap = a.r + b.r - d;
        if (overlap <= 0) continue;
        const total = a.mass + b.mass;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * overlap * (b.mass / total);
        a.y -= ny * overlap * (b.mass / total);
        b.x += nx * overlap * (a.mass / total);
        b.y += ny * overlap * (a.mass / total);
      }
    }
    const all: Actor[] = [p, this.cub, ...this.enemies];
    for (const a of all) {
      if (a.z > 20) continue;
      for (const o of this.obstacles) {
        const dx = a.x - o.x;
        const dy = a.y - o.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const overlap = a.r + o.r - d;
        if (overlap > 0) {
          a.x += (dx / d) * overlap;
          a.y += (dy / d) * overlap;
        }
      }
    }
  }

  private drawAll() {
    this.player.draw();
    this.cub.draw();
    for (const e of this.enemies) e.draw();
  }
}

const ZOOM_KEY = "whiteout.zoom";
function loadZoom(): number {
  try {
    const i = Number(localStorage.getItem(ZOOM_KEY));
    return Number.isInteger(i) && i >= 0 && i < ZOOMS.length ? i : 0;
  } catch {
    return 0;
  }
}
function saveZoom(i: number) {
  try {
    localStorage.setItem(ZOOM_KEY, String(i));
  } catch {
    /* ignore */
  }
}

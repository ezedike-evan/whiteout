# WHITEOUT 3D: Build Spec (locked 2026-11-17)

Build the **full Chapter 1 of WHITEOUT in 3D** to this spec, in one shot. Every decision below was made by the
owner. Do not re-ask them. Where this spec is silent, decide yourself in the spirit of the spec and write the
decision down in the "Decisions made during build" section at the bottom of this file.
Ask the owner only about true blockers (e.g. `npm install` blocked).

Context: entry for CLAY Hackathon III (Lofi the Yeti on Sui), deadline 2026-12-31. Read `docs/GAME_DESIGN.md` first.
A working 2D version exists in `game/` (Phaser). It is the **source of truth for gameplay**: port it, don't redesign it.

## Owner decisions (locked)
| Area | Decision |
|---|---|
| Scope | **Full Chapter 1**: title, 3 waves (imp / archer / brute), RIMEJAW boss with all moves, phases, break meter, win/lose, HUD. |
| Engine | **Three.js**, TypeScript, Vite. Runs in the browser (judges click a link). |
| Folder | New **`game3d/`** beside `game/`. **Never modify `game/`**: it is the read-only reference and the playable backup. |
| Art | **All models built in code** from primitives (no downloaded models/textures), animated procedurally in code. |
| Look | **Toon + thick dark outlines**: flat cel shading, bold ink outlines, the 2D Lofi art turned 3D. |
| Camera | **Third-person (default) + first-person, toggle.** |
| Mouse | **Mouse turns the camera** (pointer lock). Lofi attacks where the camera faces (with soft aim assist). |
| Setting | **Outdoor frozen mountain pass only** (the whole chapter happens on it). |
| Voice/speech | **None.** Speech was tried and removed. The Yeti talks in text bubbles only. |

Out of scope: Sui/wallet/sign-in, skins/costumes, 2v2, music, speech, mobile/touch.

## Hardware target (hard requirement)
The owner's machine: a laptop with **Intel HD Graphics 520** (Skylake-U, 2015), Fedora, Chrome, a touchpad, and sometimes
a gamepad. **It must hold 60 fps at 1280x720 on that GPU.**
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 1))` by default; add a `?hd` param for 1.5.
- No realtime shadow maps. Use **blob shadows** (dark transparent discs on the ground) for every actor.
- `MeshToonMaterial` with a shared 3-step gradient map. Outlines are **inverted hull** (a back-face, slightly
  scaled copy in ink `#14182b`), not post-process.
- Budget: under ~150 draw calls and ~150k triangles on screen. Use InstancedMesh for snow, rocks, particles and
  shards. Merge static scenery geometry.
- Fog hides distance. Low-segment geometry (spheres 12–16 segments).
- `?fps` shows an fps + draw-call counter overlay.

## Units and porting rule
- **1 meter = 64 px of the 2D game.** 2D `(x, y)` maps to 3D ground `(x, z)`, and 2D lift `z` (px) maps to 3D `y`.
  Seconds stay seconds. Radians stay radians.
- Port `game/src/config.ts` `TUNE` into `game3d/src/config.ts` with **every distance/speed divided by 64** (keep
  the same structure and names, add a comment `// meters (2D px / 64)`). Damage, HP, times and meters like break
  gain are unchanged.
- Arena = 2880 x 1800 px → **45 x 28.125 m** playable, margin 96 px → 1.5 m.
- Simulation stays **2D on the XZ plane** (circle collision, separation, knockback, cones and arcs exactly as in 2D),
  plus a vertical `y` for lift (toss, leap, hops). **No physics engine.** Fixed 60 Hz simulation step, with the render
  interpolated.
- Gameplay code ports nearly 1:1 from these files. Read them fully before you write anything:
  `game/src/config.ts`, `core/{Input,Fx,Sfx,math}.ts`, `entities/{Actor,Player,Cub,Enemy,Boss}.ts`,
  `scenes/{ArenaScene,HudScene,TitleScene}.ts`.
- **Keep simulation and rendering separate**: entities hold sim state, and model classes read it each frame
  and animate. This keeps the port faithful and testable.
- Copy `Sfx.ts` verbatim (procedural WebAudio). No audio files.

## Project setup
- `game3d/` = its own Vite + TypeScript project mirroring `game/package.json` (vite ^8, typescript ^7, scripts:
  dev / build = `tsc --noEmit && vite build` / typecheck / preview). Dependencies: `three`, `@types/three`,
  `@fontsource/lilita-one`.
- The sandbox may block npm (network). If `npm install` fails, ask the owner to run
  `! cd game3d && npm install` (from the repo root) once, then continue.
- Dev server: **port 5200** (5199 is the 2D game). Use `--strictPort`.
- Expose `window.game` (sim state: player, cub, enemies, boss, state, wave, camera mode, and functions used by
  tests) for headless testing, as the 2D game does.
- Suggested layout: `src/main.ts`, `config.ts`, `core/` (Input, Sfx, Fx, math, loop), `render/` (toon materials,
  outline helper, `models/*.ts` one per character), `entities/`, `world/` (level, arena flow), `cam/`
  (rig, third-person, first-person, cinematic), `ui/` (HUD + title + pause as an HTML/CSS overlay).

## Look
- Palette = `COLOR` in `game/src/config.ts` (ink `#14182b`, night `#0d1124`, snow `#f4f8ff`, ice `#bfe6ff`,
  iceDeep `#5aa9e6`, lofiBlue `#4f8fd6`, gold `#ffd166`, ember `#ff7a3d`, danger `#ff4d5e`, curse `#232338`).
- Characters must read as the 2D art turned 3D. Study `game/src/art/svgs.ts` for shapes and colors:
  - **Lofi**: chunky white fluffy yeti-suit body (spiky fur silhouette via a few cone tufts), big round head with a
    **blue face mask** (lofiBlue), white eyes with half-lid blue eyelids (sleepy "lofi" look), dark-blue mouth,
    blue hands and feet. About 1.5 m tall, big head (chibi proportions).
  - **Yeti Cub**: a smaller (~0.9 m) version with a **gold scarf**.
  - **Imp**: spiky dark curse blob (curse/curseHi), ember eyes and an ember zigzag mouth, floats slightly.
  - **Archer**: like the imp but taller, with an ice shard forming above it when aiming.
  - **Brute**: a big heavy curse beast (~2.6 m), mass and slow.
  - **RIMEJAW**: a huge horned curse beast (**~4.5 m tall**, read as a boss from across the arena), ember eyes, ice
    teeth, ice claws, ember cracks that glow brighter per phase. See the `boss` svg.
  - Ice pillars: tall faceted ice crystals with snow caps (`pillar` svg).
- Hit flash = emissive white for 0.08 s. Broken boss = gold rim/emissive. Telegraphs use ember with glow.
- Text (HUD, bubbles, damage numbers) uses **Lilita One**, snow fill with an ink stroke, as in 2D.

## Level: the frozen mountain pass
- The playable floor is a 45 x 28 m snowfield with an irregular edge, bounded by **cliff walls / ice boulders**
  (collision = the same clamp as 2D: margin 1.5 m, top margin +40 px equivalent).
- **8 ice pillars** at the 2D fractions `(0.27,0.30) (0.73,0.30) (0.27,0.74) (0.73,0.74) (0.10,0.52) (0.90,0.52)
  (0.50,0.16) (0.50,0.90)` of the arena (fx → X, fy → Z), radius 44 px (0.69 m) collision. They block bodies and
  shards, as in 2D.
- North end (small Z): a **frozen gate/arch in the cliff** where RIMEJAW bursts out of the ice. The boss spawns at
  `(w/2, 0.28h)`.
- Beyond the walls: distant snowy peaks (low-poly cones with snow caps), a dusk-to-night sky gradient (night/floor
  palette), fog, falling snow (instanced or Points), drifting snow puffs. Cheap and atmospheric.
- Ground: snow with subtle sheen patches and cracks (vertex colors or a canvas texture made in code).

## Characters and animation (procedural, code-only)
Build each model as a hierarchy of Groups ("bones": hips, torso, head, arms, hands, legs, feet). Animate with
code: sine cycles, easing, **squash & stretch, anticipation, follow-through**, all driven by sim state and timers
(the same state machines as 2D). Each must be readable at a glance.
- **Lofi**: idle (breathing, sleepy blink); run (camera-relative, leg/arm swing, bob, lean into motion); **dodge
  roll** (full forward somersault, tucked); **light combo 1/2/3** (left swipe, right swipe, big two-arm finisher
  scaled 1.35); **heavy** (crouch windup, overhead two-fist ground slam, shockwave ring); hurt flinch;
  knockdown/death; **grabbed** (dangling from the Cub); **tossed** (balled-up cannonball spin along the arc);
  **slam landing** (impact squash + ring).
- **Cub**: idle, run (follow at heel position as in 2D), hop attack, grab + throw Lofi, down (lying with a revive
  timer ring), revive pop, order-change bark.
- **Imp**: float bob, chase, crouch windup with ember glow, lunge, stagger, death (ember + ice burst).
- **Archer**: kite at keepMin/keepMax, aim windup (a shard grows above it), fire.
- **Brute**: heavy stomping walk, slam windup (arms raised), slam with shockwave, poise (doesn't stagger).
- **RIMEJAW** (every move from `Boss.ts`, same timings): intro rise from the ice; idle breathing; claw **swipe**
  (phase 3 double); shard **fan**; **leap** (crouch, launch out of view, its shadow hunts Lofi, the marker locks,
  crash with AoE, stuck in the recover window); **spikes** (stomp; ice spikes erupt along lines, 3 lines in phase 3);
  **ring** (charge glow, 16 shards with gaps); **roar** (shove, summon imps, phase banner); **broken** (collapses
  stunned, dizzy stars, gold glow, 1.5x damage); **death** (slowmo, cracks, shatter explosion).

## Telegraphs (non-negotiable: always readable, always dodgeable)
- Every attack shows on the ground first, exactly like the 2D game: swipe cone, fan lines, leap circle and hunting
  shadow, spike circles, ring, imp lunge line, brute slam circle, archer aim line, spawn rings.
- Draw them as flat ground decals (emissive ember, transparent, `depthWrite:false`, polygonOffset, a pulse).
- They must read in **first-person** too. Add **edge-of-screen threat arrows** (ember chevrons at the screen edge
  pointing at off-screen attackers that are winding up), and make telegraphs tall enough (a faint vertical glow
  wall at the edge) to see at a shallow angle.

## Cameras
- **Third-person (default)**: over-the-shoulder orbit, about 4.5 m behind, 1.8 m up, shoulder offset 0.6 m right,
  FOV 60.
  - Mouse moves it via **pointer lock** (click the canvas to lock; Esc unlocks + pauses). The right stick moves it
    on a pad. **Arrow keys turn the camera** (touchpad fallback).
  - Pitch is clamped. It pulls in against cliffs and pillars (raycast against simple colliders). It follows
    smoothly.
- **First-person**: eye at Lofi's head height. Lofi's blue-gloved **fists/arms visible** in view, animated for
  light/heavy attacks and the dodge. The Yeti is visible beside you. Dodge = quick dash with an FOV kick (no
  camera spin).
  - **Yeti Toss automatically switches to third-person** for the throw and slam, then returns.
  - Death also shows third-person.
- **Toggle**: `C` / gamepad **L3**. Remember the choice in localStorage (try/catch).
- **Lock-on**: `Tab` or middle mouse / gamepad **R3** locks the nearest targetable enemy (cycle on press, release
  when it dies). The camera keeps Lofi and the target framed. Attacks aim at the target.
- **Aim**: attacks go where the camera faces, flattened to the ground. Soft aim assist snaps to the nearest
  targetable enemy within a 35° cone and 7 m (like the 2D gamepad assist).
- **Cinematic**: boss intro (camera swings to the gate, holds on RIMEJAW for 2.4 s while the name card shows),
  ROOM CLEAR slowmo, boss death slowmo. Skippable with confirm.
- Screen shake = camera offset noise (port the Fx.shake semantics). Rumble on pad (port `Input.rumble`).

## Controls (gamepad first)
| Action | Gamepad (standard mapping) | Keyboard / mouse |
|---|---|---|
| Move (camera-relative) | Left stick / D-pad | WASD |
| Camera | Right stick | Mouse (pointer lock); arrow keys turn |
| Light attack (3-hit combo) | X | Left click / J |
| Heavy | Y | Right click / K |
| Dodge roll | A or B | Space / Shift |
| Yeti Toss | RB / RT | E / L |
| Cycle Yeti order (attack/guard/follow) | LB / LT | Q |
| Camera mode | L3 | C |
| Lock-on | R3 | Tab / middle click |
| Pause | START | Esc / P |
| Confirm (title, restart) | A / START | Enter / Space |

The pause menu has mouse sensitivity, invert Y, camera mode, a controls list and resume. Settings persist
(try/catch localStorage). The HUD hint line switches between pad and kbm wording by last device used, as in 2D.

## Game flow (same as 2D)
1. **Title**: WHITEOUT logo, a slow orbit of the pass with Lofi and the Cub idling, "Press A / Enter".
2. **Waves**: `WAVES` from `ArenaScene.ts` (wave 1: 4 imps; wave 2: imp, archer, imp, imp, archer; wave 3: brute,
   imp, archer, imp, imp, archer).
   - Spawns are telegraphed (ember ring, 0.45 s), 360 px–950 px from Lofi (converted to meters).
   - Banners: "WAVE n" ("The Brute wakes up" on wave 3). The HUD shows `WAVE n/3` and "N left".
3. After wave 3: slowmo, "ROOM CLEAR" / "Something big is waking up...", shake, then the **RIMEJAW intro** and
   the name card "RIMEJAW / Keeper of the Frozen Pass".
4. **Boss fight**:
   - Phases at 60% / 25% HP: roar, shove, summon imps, banners "IT'S ANGRY / Watch the ground." and "IT'S
     FURIOUS / Faster attacks. Stay moving."
   - Break meter with the exact gains/decay from TUNE. "BROKEN!" pop, the Cub barks "NOW, LOFI! HIT IT!".
5. **Win**: "RIMEJAW FALLS / The pass is open. Press A / Enter to go again" + "Boss beaten in Xs, best N hits".
   Leftover imps die.
   **Lose**: "LOFI IS DOWN / Press A / Enter to try again".
6. URL shortcuts: `?boss` (straight to the boss) and `?wave=N`, as in 2D.
- Port all juice from `Fx.ts`: hitstop, slowmo, shake, particles (snow puffs, ember and ice bursts as instanced
  quads/billboards), damage numbers (gold for the broken bonus), Cub speech bubbles (all `LINES` from `Cub.ts`;
  billboards or DOM labels projected to screen), parry/reflect of shards with a swing, Cub revive, combo counter,
  low-HP red pulse, hurt flash.

## HUD (HTML/CSS overlay on the canvas, Lilita One)
Port `HudScene.ts` 1:1 in layout and behaviour:
- Lofi panel (head icon, name, HP bar with damage trail, number).
- Cub panel (name, order label or DOWN, HP bar, toss cooldown key badge).
- Wave text / BOSS. "N left" / "+N imps".
- Combo counter (right side).
- Center banners (persistent flag).
- Boss panel: name, 600 px HP bar with phase notches and a trail, gold when broken, BREAK meter. Slides in when
  the boss is revealed.
- Controls hint (fades after 14 s and while the boss bar shows).
- Pause layer.
- Camera mode toast.
- First-person adds a small center crosshair dot and a lock-on reticle.
- Use the head icons as small inline SVGs taken from `svgs.ts`.

## Verification (definition of done)
1. `npm run build` passes (tsc + vite) with zero type errors. No runtime errors or warnings in the console during
   a full run, apart from expected headless renderer notes.
2. **Headless proof via Chrome DevTools Protocol.** There is a working no-npm driver at
   `tools/cdp-example.mjs` (Node 24 built-in WebSocket/fetch, `--headless=new`).
   - Headless WebGL is software (swiftshader) and slow. **Wait on game state, not wall-clock time**, and pause the
     sim from a hook to catch exact frames.
   - Capture screenshots into `docs/media/3d/`: title; third-person run; first-person view with fists; each enemy
     attack telegraph; a light combo hit; heavy slam; Yeti Toss mid-air and slam; boss intro card; every boss move
     telegraph (swipe, fan, leap marker, spikes, ring); BROKEN stun; phase roar with imps; boss death; win screen;
     lose screen; a threat arrow in first-person.
   - **Look at every screenshot** and fix what looks wrong. Readability of telegraphs and characters is the bar.
3. A scripted **full playthrough** in headless (god mode allowed) from wave 1 through the boss to the win state
   proves the flow has no dead ends. Also test the wave 3 → boss handoff (the 2D version once ended the game
   there by mistake).
4. Performance cannot be measured on the owner's GPU from headless. Keep to the budget above, report draw calls and
   triangles from `renderer.info` in your final report, and ask the owner to open `http://localhost:5200/?fps`
   and tell you the fps.
5. Append a "3D build" section to `docs/GAME_DESIGN.md` (how to run it, controls, tuning location, shortcuts).

## Don'ts
- Don't modify anything in `game/`. Don't delete files outside `game3d/` (except adding `docs/media/3d/` and the
  docs updates above).
- No downloaded assets, CDNs or external fonts at runtime (bundle the font via @fontsource).
- No speech/voice, no wallet code.
- No git co-author trailers for Claude/Anthropic in any commit (there is no git repo at the moment anyway).
- Don't post anything anywhere.

## Report back
When done, send a message to session **yeti-78** and give the owner a short plain-language summary that covers:
what works, the screenshot paths, the known gaps, and the fps ask. Be honest about anything not verified.

## Decisions made during build
Every judgment call made where the spec was silent, grouped. "2D" means the Phaser game in `game/`.

**Setup**
1. `npm install` worked from the sandbox, so the owner was not asked. Versions: three 0.187.0, @types/three 0.187.0,
   vite 8.3.8, typescript 7.0.2, @fontsource/lilita-one 5.3.0 (the last three are the 2D project's versions).
2. `vite.config.ts` uses `base: "./"` so the built game runs from any folder of a static host. `NO_HMR=1 npm run dev`
   turns hot reload off (used for headless runs).
3. Dev-only pages that are not part of the build: `viewer.html` (look at any model, pose or the level alone) and
   `ui-demo.html` (the overlay with mock data).

**Units, axes, naming**
4. The sim uses 3D names: ground `x` / `z`, height `y` (2D ground `x` / `y`, lift `z`). Ground vectors are `{x, z}`.
5. Every px literal ported from 2D is written `m(px)` (= px / 64) instead of a pre-divided number, in `config.ts`
   and in the entity code, so each original 2D value can be read and diffed. The comment
   `// meters (2D px / 64)` is on each `TUNE` group.
6. 2D `facing` (left / right) became `heading` (a ground angle). Lofi turns to face where they run, snaps to the
   swing direction on an attack, faces the camera's forward in first-person and the lock-on target when locked.
   A dodge with no direction held goes along the heading (2D: along `facing`). Enemies turn smoothly toward targets.
7. 2D presentation fields kept in the sim as animation hints: `sx` / `sy` (squash and stretch) and `bob`. 2D `rot`
   (sprite rotation) was dropped: models pose rolls, spins and falls from the state and its timer.

**Ground shapes (2D drew the ground squashed to 0.6 in screen-y)**
8. 2D tested the brute slam and the boss leap against those squashed ellipses. In 3D they are true circles with
   the same area: radius x sqrt(0.6) (`ELLIPSE_TO_CIRCLE`). Brute slam 2.5 m -> 1.94 m; leap 3.28 m -> 2.54 m. With
   the full 2D radius a roll from the center of the leap circle could not get out in time; with this one it can,
   which is what the design doc promises ("roll out of the circle").
9. The 0.85 y-squash on the boss's spike lines was dropped: a line now runs straight through where Lofi stood.
10. Fan and ring shards spawn on a circle around the boss (50 px and 60 px) instead of 2D's squashed ovals. The
    roar's imp summon offsets keep the 2D 280 x 200 px. The archer's 20 px aim fudge (for the 2D sprite height) is gone.
11. Rings, discs and cones are drawn at the radius the sim really damages, so the telegraph and the hit agree.

**Simulation**
12. Fixed 60 Hz steps; the render interpolates positions and headings between the last two steps. Input "pressed"
    edges are consumed once per step, so a press is never lost or doubled at any frame rate.
13. Delayed calls (2D `time.delayedCall`: spawns, the toss grab, banners) run on an un-slowed step clock: they keep
    running in hit-stop and slow-mo and stop while paused, as Phaser's scene timers did. Particles, rings and slashes
    animate in real time (as 2D tweens and emitters did); character animation uses slowed game time.
14. Bug fix: a brute staggered during its wind-up has its lift reset (2D left it floating, which also let it walk
    through pillars).
15. A broken boss that is burst down below 25% before it gets back to idle dies without its phase-3 roar. This is
    the 2D behaviour and was kept.
16. Effect heights and the claw slash for RIMEJAW are scaled by 4.5 / 3.3 because the 3D boss is 4.5 m tall (the
    2D sprite was 3.3 m). Its collision radius is unchanged.
17. Extra death debris ("chunks") was added to enemy and boss deaths so a 4.5 m body breaking apart reads in 3D.
    Counts of the 2D snow / ice / ember bursts are unchanged.

**Aim, lock-on, camera**
18. Aim assist cone: "35 degrees" is the half-angle (2D used 0.7 rad = 40 degrees, also a half-angle). Range 7 m
    is measured to the enemy's edge. A lock-on target overrides the assist.
19. Lock-on: the first press locks the enemy the camera looks at; each further press moves to the nearest enemy
    not yet visited in that cycle; once every enemy has had its turn, the next press releases. It also releases
    when the target dies. While locked, Lofi faces the target and the camera turns to keep both framed (wider for
    the boss).
20. Arrow keys turn the camera, so they no longer move Lofi (2D used them for movement too).
21. Pointer lock: the first click on the game only captures the mouse (it does not also punch). Esc releases the
    mouse (browser rule) and that pauses the game; P and START pause as well. Pausing frees the mouse for the menu;
    resuming captures it again. If the browser refuses pointer lock, clicks simply attack and the arrow keys or
    stick turn the camera.
22. The camera boom is cut short by a box 2.5 m outside the playable area and by the 8 pillar circles, and cannot
    sink below the snow or below the rim outside the playable area. It snaps in at once and eases back out. When it
    is pressed closer than 0.95 m, Lofi's body is hidden so the camera is not inside it.
23. Screen shake is a small camera rotation of `intensity x field of view`, which moves the picture by the same
    fraction of the screen as Phaser's `camera.shake(ms, intensity)` did.
24. First-person is forced to third-person during the Yeti Toss (until 0.45 s after the slam), on defeat, and
    during the boss intro. The dodge in first-person is a dash with a 9 degree FOV kick (3 degrees in third-person).
25. The Cub heels on Lofi's LEFT in third-person (2D: right), because the camera looks over the right shoulder and
    the Cub stood in the middle of the view. In first-person it heels beside and ahead on the right so it is visible.
26. Boss intro: the camera swings to the gate during the 0.5 s rumble and holds on RIMEJAW for the 2D 2.4 s. Lofi
    takes no input during it (movement is camera-relative, so steering while the camera is away would be blind);
    confirm skips it. RIMEJAW cannot attack before it ends. ROOM CLEAR adds a slow push-in; the boss's death turns
    the camera to it; defeat is a slow orbit.
27. RIMEJAW rises out of the ice at its 2D spawn point `(w/2, 0.28h)`, in front of the frozen gate, while the ice
    in the gate bursts behind it (the gate is 9 m north of that point, with a pillar between). Its leap is drawn
    1.6x higher than simulated so it really leaves the view.
28. Title: a slow orbit around Lofi and the Cub with them right of center, logo on the left. Restart after a win or
    a defeat goes straight into a new run, as 2D does.

**Rendering**
29. The drawing buffer is fixed at 1280x720 (`setPixelRatio(min(devicePixelRatio, 1))`, 1.5 with `?hd`) and the
    canvas is scaled with CSS to the largest 16:9 box that fits the window. This keeps the cost at the 720p the
    hardware target names, whatever the window size. 4x MSAA is on (`?noaa` turns it off).
30. Safety net: if frames average under 51 fps for about 4.5 s, the render resolution drops one notch (15%, never
    below 60%). `?noauto` turns this off; the `?fps` overlay shows the current buffer size so the number is honest.
31. A character is one skinned mesh: all its primitives are merged and each is bound rigidly to one bone, so a
    character costs 2 draw calls (fill + ink hull; 3 with an unlit glow layer for eyes and ember cracks) however
    many parts it has. Colors are vertex colors; there are no character textures.
32. The outline hull is thickened with distance (clamped) so the ink line stays readable far away without
    swallowing distant shapes. Hull normals are averaged per position so hard edges and cone tips stay closed.
33. The cel ramp is 3 steps on a 16-texel map: flat lit color on the side facing the key light, a thin mid band,
    flat shadow. The ambient and key lights add up to white, so lit surfaces show the exact palette colors.
34. Hit flash and telegraph flicker fill the body with a flat color in the shader, like 2D's FILL tint. For white
    that is the same picture as full white emissive, and it also works for the ember and gold flickers, which
    emissive barely shows on white fur. The flash lasts the spec's 0.08 s for everyone (`HIT_FLASH`; 2D used 0.09 s
    for enemies and 0.1 s for Lofi and the Cub).
35. All flat effects are one instanced draw call: blob shadows, telegraphs, shockwave rings, slash crescents and
    after-images, with the shape drawn in the fragment shader. Vertical glow walls are 2 more. Bursts are 2
    instanced billboard batches, spikes 2, shards 2.
36. Telegraph line widths are about 3x the 2D pixel widths so they survive perspective. The imp's lunge warning
    (new in 3D, asked for by the spec) is an arrow as long as the lunge. Enemies keep 2D's ember glow underneath.
37. The dodge and toss after-images are soft colored orbs (2D copied the sprite). Slash crescents are sized to the
    attack's reach.
38. Damage numbers, barks, PARRY! and BROKEN! are HTML labels projected from world points each frame.
39. The playfield is mid-tone dusk snow, not white, so white Lofi, near-black cursed things and ember telegraphs
    all stand out on it.

**Testing**
40. Headless Chrome is pointed at the real GPU (`--use-angle=gl-egl`), which works on the owner's HD 520. Checks
    are fast, and frame cost can be measured on the real GPU after all (`tools/perf.mjs`); the spec assumed
    software rendering only.
41. Test hooks on `window.game`: `debug.speed` (several steps per frame), `debug.freeze` + `step(n)`, `debug.god`,
    `input.inject(action)`, `input.virtualStick`, `arena.spawnNow(kind, x, z)`, and the URL shortcut `?quiet`
    (an empty arena with no waves) used to stage screenshots. `?stub` runs on a bare floor with no HUD.
42. Sound is baked (added 2026-11-18): every recipe in `core/Sfx.ts` is rendered once into an AudioBuffer with an
    OfflineAudioContext when audio unlocks, and a play is one buffer source (small pitch jitter). Live synthesis
    built ~390 WebAudio nodes a second in a busy fight. Same-name sounds within 50 ms merge (120 ms for
    telegraph/shard/spike/bark), and at most 16 play at once (roar, break, slam, stings and menu always play).
43. Measuring note: headless Chrome's muted audio device costs a lot of CPU per playing sound even for bare
    buffer sources, so the audio-thread time in headless runs is not what a real browser spends. Frame-rate
    numbers from `tools/perf.mjs` are only trustworthy with the machine idle (load average under ~2).

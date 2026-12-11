# WHITEOUT — Game Design (locked 2026-11-17)

Entry for **CLAY Hackathon III** (Lofi the Yeti × Sui). Deadline: **2026-12-31**.
Working title: **WHITEOUT**.

> **Update 2026-12-11:** the build plan moved on. See [FULL_SCOPE.md](FULL_SCOPE.md) for the current scope
> (overworld patrol, outposts, troops, Jarvis tactics, Sui plan). Where the two disagree, FULL_SCOPE.md wins.

## Pitch
A curse froze the mountain. You are **Lofi**: the hero. At your side is your **Yeti**: an AI partner that is
half the hero. Think Tony Stark and JARVIS: you fight, it sees, plans, talks, saves you, and grows with you.

## Locked decisions
| Area | Decision |
|---|---|
| Look | **2D hand-drawn**, thick outlines (Lofi art style). Top-down / slight angle. More realism later. |
| Player | Lofi (hero character, not "an NFT"). |
| Companion | AI Yeti. Free basic Cub; owning a **real Mystic Yeti** unlocks full AI + trait powers. |
| Skins | Yeti sold **piece by piece** (head, arms, legs, torso, back...). Funds held in on-chain escrow. Full set → escrow buys a real Mystic Yeti for the player. Piece prices track the Yeti floor price. |
| Costumes | Our own costume layer (helmet, chain, armor...) that the Yeti wears on top. |
| Marketplace | Our own costume marketplace (Sui Kiosk + our transfer policy: royalty, our items only). |
| Online | **2v2 arena** (2 players + 2 Yetis per side, ~3 min). Later: co-op raid, mini battle royale. |
| Story | Campaign is ours. Hackathon ships **Chapter 1** (one world, one boss, ~20 min). |
| Input | **Gamepad first** (Xbox / PlayStation / Switch via browser Gamepad API), plus keyboard/mouse. |
| Money | **Real money**: Mystic Yetis exist on Sui mainnet only (no testnet collection). |
| Fiat | **Daya** (Lagos; Sui settlement partner) for Naira on/off-ramp, pending API access. Global card fallback: a provider listed in Sui docs (Coinbase / Onramper / Banxa / Stripe). |
| Sign-in | Google sign-in (Sui zkLogin), no wallet needed. Gas sponsored. |
| Words | Players see "Yetis", "skins", "costumes". Never "NFT" in the game UI. |

## Core loop
1. Enter a run of Chapter 1 → rooms of enemies → elite rooms → boss at the peak.
2. Earn score, coins, costume drops (cosmetic only).
3. Between runs: talk to your Yeti, equip skins/costumes, buy pieces, trade costumes, queue 2v2.

## Combat feel (non-negotiable)
- Dodge-roll with invincibility frames, light/heavy attacks, short combos.
- Hit-stop on heavy hits, screen shake, knockback, snow/ice particles, crunchy sound.
- Telegraphed enemy and boss attacks: always readable, always dodgeable.
- Tag-team moves with the Yeti (button + companion):
  - **Yeti Toss**: Yeti throws Lofi like a cannonball into a crowd.
  - **Ground Slam**: Lofi drops from the toss into an area-of-effect slam.
  - **Grab & Finish**: Yeti pins an enemy, Lofi finishes it.
- Set piece: **avalanche chase** (outrun the wall of snow).

## Boss 1: RIMEJAW, Keeper of the Frozen Pass (built 2026-11-17)
Comes after wave 3. Rises from the ice, roars, camera holds on it. Every attack shows on the ground first.
| Move | Read | Answer |
|---|---|---|
| Claw swipe | Ember cone in front | Roll out of the cone or behind it. Phase 3: two swipes. |
| Shard fan | 5 lines on the ground | Dodge between, or swing to **parry** shards back (big break damage). |
| Leap slam | It jumps away, its shadow hunts you, circle locks | Roll out of the circle. It is stuck after landing: free hits. |
| Spike line (phase 2+) | Circles erupt along the ground toward you | Step sideways. Phase 3: three lines. |
| Shard ring (phase 3) | Glow + growing ring | Slip through the gaps or roll. |
| Roar (60% and 25%) | Shove back, calls in imps | Clear the imps or ignore and focus it. |

**Break meter**: heavy hits, Yeti Toss slams and parried shards fill it. Full = RIMEJAW falls over stunned
(~3.4s, takes 1.5x damage, the Yeti shouts "NOW, LOFI!"). This is the skill reward and the demo-video moment.
Tuning lives in `game/src/config.ts` (`TUNE.boss`). Dev shortcut: open the game with `?boss`.

## Camera
**C** / **L3** cycles NORMAL / WIDE / CLOSE (remembered). The arena is 2880x1800 with 8 ice pillars.
Keyboard players who stop using the mouse for 2s get controller-style auto aim (fixes laptop touchpads that switch off while typing).

## The Yeti (JARVIS role)
| Role | Basic Cub (free) | Mystic Yeti (owned) |
|---|---|---|
| Fight | Follows, basic attacks | Smart tactics, target priority, saves you at low HP |
| Scout | none | Marks enemies, warns of ambushes, finds secrets |
| Orders | 3 fixed (attack / guard / follow) | Plain words: "guard me", "take the archer", "pull them into the trap" |
| Powers | none | Trait powers derived from on-chain traits (e.g. halo → heal, fire → burn) |
| Voice | none | Own personality, combat banter, remembers past runs |

Real-time combat AI runs locally (behavior tree, no lag). The language model handles orders → behavior
changes, banter, and memory between moments, never frame-by-frame control.

## Skins: build-your-Yeti (escrow)
- A full Mystic Yeti is split into N pieces. Piece price = (current floor + fees buffer) / N, updated as floor moves.
- Each piece bought: owned immediately, shows on the Yeti in-game, funds locked in the player's on-chain escrow.
- Set complete: one transaction takes the escrowed funds, buys a listed Mystic Yeti from a Kiosk, and must
  deliver it to the player in the same transaction (Move "hot potato" receipt enforces this; no one, including us,
  can take the funds elsewhere). Shortfall → player tops up or waits; surplus → refunded.
- Open: policy for players who stop halfway (refund? keep pieces as cosmetics?).
- Direct purchases only. **No random paid loot boxes.**

## Hackathon scope (ships by Dec 31)
- Chapter 1: 1 biome, ~15 room layouts, 4 enemy types + elites, 2 bosses, avalanche chase.
- Yeti companion: Cub + Mystic Yeti mode, 5–6 trait powers, plain-language orders, memory.
- 2v2 arena: 1 map, matchmaking, ~3 min matches.
- Skins escrow + costume shop + costume marketplace; skins/costumes render as layers on the Yeti.
- Gamepad + keyboard; Google sign-in; sponsored gas; Mystic Yeti ownership check.
- Landing site, logo, 3–5 min demo video, README.

## Roadmap (after hackathon)
Full campaign · co-op raids · mini battle royale · mobile · more realistic art · more Yeti abilities.

## 3D build (built 2026-11-17)
Chapter 1 also exists in full 3D in `game3d/` (Three.js + TypeScript + Vite), built to `docs/3D_SPEC.md`. The 2D
game in `game/` stays as the reference and the playable backup; the 3D build ports its rules 1:1 (1 meter = 64 px).
Same run: title, 3 waves (imp / archer / brute), RIMEJAW with every move, phases and the break meter, win / lose.

**Run it**
```
cd game3d
npm install        # once
npm run dev        # http://localhost:5200  (the 2D game is on 5199)
npm run build      # type-check + production build into game3d/dist
```

**Look**: cel shading with thick ink outlines, every model built and animated in code (no downloaded assets). One
level: the frozen mountain pass, with the 8 ice pillars and RIMEJAW's frozen gate at the north end.

**Cameras**: third-person over the shoulder by default; **C** / **L3** switches to first-person (remembered).
The mouse turns the camera once you click the game (pointer lock); the right stick or the arrow keys do the same.
Attacks go where the camera faces, with a soft snap to the nearest enemy. **Tab** / middle click / **R3** locks on.
The Yeti Toss and a defeat always show in third-person.

| Action | Gamepad | Keyboard / mouse |
|---|---|---|
| Move | Left stick / D-pad | WASD |
| Look | Right stick | Mouse, or arrow keys |
| Light attack (3-hit combo) | X | Left click / J |
| Heavy | Y | Right click / K |
| Dodge roll | A or B | Space / Shift |
| Yeti Toss | RB / RT | E / L |
| Yeti order (attack / guard / follow) | LB / LT | Q |
| Camera mode | L3 | C |
| Lock-on | R3 | Tab / middle click |
| Pause (sensitivity, invert Y, camera, controls) | START | Esc / P |
| Confirm (title, restart, skip the boss intro) | A / START | Enter / Space |

**Tuning** lives in `game3d/src/config.ts`: `TUNE` is the 2D table with every distance and speed written as
`m(px)` (px / 64), so the original 2D numbers stay visible. Camera numbers are in `CAM`, aim assist in `AIM`.

**Shortcuts** (add to the URL): `?boss` straight to RIMEJAW, `?wave=2` or `?wave=3` to a wave, `?fps` shows fps,
frame time, draw calls and triangles, `?hd` renders at 1.5x, `?noauto` turns off the automatic resolution drop,
`?quiet` gives an empty arena (used for screenshots).

**Checks** (headless Chrome, no extra packages; the dev server must be running):
```
node tools/playthrough.mjs   # title -> waves -> boss -> win -> restart, wave 3 hand-off, lose -> retry
node tools/capture.mjs       # stages every key moment and saves screenshots to docs/media/3d/
node tools/perf.mjs          # frame cost on this machine's GPU
```
`window.game` exposes the live state for tests (`player`, `cub`, `enemies`, `boss`, `state`, `wave`, `camMode`).

## Risks / flags
- **Lofi IP**: fine for their hackathon; selling skins/costumes for real money later needs a deal with the Lofi team.
- **Real money**: on mainnet, test with small amounts; the user signs every real-money transaction.
- **Daya**: B2B, API access likely needs business onboarding. Contact early; keep card fallback.
- **Floor price moves** between first piece and full set: handled by dynamic pricing + top-up/refund.

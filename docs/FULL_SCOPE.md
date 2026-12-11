# WHITEOUT: Full scope and build plan (set 2026-12-11)

> The build plan and roadmap now live in [BUILD_BRIEFING.md](BUILD_BRIEFING.md). zkLogin, Commanders and the
> language-model Jarvis are postponed until the game itself runs.

This is the full vision for the game and the order we build it in. It builds on the snowy world and the
combat already in `game3d/`, and it replaces the parts of `GAME_DESIGN.md` that conflict with it (the 2v2
arena, the Kiosk costume marketplace and the on-chain escrow). Deadline for the hackathon slice:
**2026-12-31**. Everything marked *later* is the roadmap, shown in the demo video but not built before then.

## Why this shape

A game with an ending gets played once. We want something people return to: always a timer filling,
a stronger troop to train, a harder outpost to take. Two references:

- **Mafia City**: a persistent base, resources that gather while you are away, commanders, troops, events.
- **Free Fire**: skill-based action, collections, ranks, something to chase.

WHITEOUT joins them. The base and the map give a reason to come back. The action fight gives the skill and
the thrill. Free players can always progress by playing; paid Commanders add breadth and speed, not a win button.

## The core loop

1. **Mansion.** Your base. You pick how many soldiers to take on patrol (10 per truck, as many trucks as you
   want, so more soldiers is never blocked by a cap).
2. **Patrol.** You leave in a snow truck at the head of a convoy. The map is huge and endless. You can drive
   yourself, zoomed in (third-person, first-person and the other cameras we have), with a few small enemies on the way.
3. **Zoom out and pick a destination.** Tap an outpost on the map. From then on the convoy drives itself. Jarvis
   coordinates the trip. You watch from above or ride along, but you are no longer steering.
4. **Outposts (caves).** Locations pop up at random places on the map. Each has a difficulty tier: harder means
   more resources and tougher enemies. A location that is already being fought over cannot be entered, so you
   look for a free one. **No player-vs-player.**
5. **The fight.** Enter the cave. Your archers surround the fight and fire. **Lofi (you) fights on the ground by hand.**
   **Jarvis commands the troops** (see below).
6. **Loot and sink.** When everyone in the cave is beaten, the troops take all the resources and leave. The
   outpost sinks into the ground and a new one rises somewhere else, at a different difficulty.
7. **Grow.** Spend the resources: level up troops, build more buildings, upgrade Lofi and Jarvis. Harder
   outposts then become possible. Troops die in hard outposts, so you keep training.

## Troops

- **First slice: archers only.** Each archer fires one arrow about every 10 seconds (tunable). In a cave they spread
  around the fight and shoot whoever Jarvis marks.
- **Later:** more types so no single type can do everything (melee guards with snow clubs, shield troops, healers,
  scouts, and eventually drones, artillery and bombers). Enemies get more types too: archers on ledges, club
  fighters, brutes, and cave bosses.
- **Cave entrance:** a short cinematic at the mouth of the cave to show the enemy set before the fight.

## Jarvis: the troop commander

Jarvis, not the player, decides what the troops do. Every moment he scores each enemy and tells every archer
what to shoot. Factors, in rough order:

- Finish enemies that are almost dead (focus fire).
- Hit whoever is doing the most damage to Lofi or the troops.
- Protect Lofi: priority on anything attacking him.
- Spread targets so arrows are not wasted on an already-dead enemy.
- Pull troops back when they are about to be overrun.

This runs locally as plain code (instant, no lag, no AI cost). The language model sits on top of that: plain-language
orders ("guard me", "take the archer"), banter, and memory between runs, always through a server function.

## Base buildings (grows over time)

First slice: **Mansion** (start), **Vault** (stores and gathers resources while you are away), **Barracks**
(trains and levels troops), **Arena gate** (daily event). *Later:* workshop, garage (trucks), clinic, watchtower.

## Daily events

A daily event with a prize pool, a timer and a leaderboard, so there is a reason to open the game every day.
First slice: one event type.

## Balance rules (free vs paid)

- A paid Commander brings buffs, different starting abilities and speed, with diminishing returns and a cap per tier.
  Spending a lot shows, but one Commander is not hopeless against a long free grind.
- Skill matters: dodge, positioning and the hand-fought part of every fight beat raw stats at similar levels.
- Free players earn natural buffs from outposts and events, and can earn a free-tier Commander by playing.
- Soldiers gather resources even if you own no Commander.
- Real, finite Mystic Yetis (5,555) are the premium Commander tier. A second tier of in-game-only Commanders has no
  NFT behind it, so new players can always join after the real ones sell out.
- Fixed in-game prices, reviewed against the floor now and then. Never show floor-price swings to players.
- No random paid loot boxes.

## Sui layer

Lofi and Jarvis are owned objects, not just entries in a save file.

- **Sign-in:** Google (zkLogin), no wallet UI. A small salt service (HMAC of a server secret and the Google `sub`)
  so the same login always gives the same address. Testnet for the build.
- **Characters:** Lofi, Jarvis and each Commander are Sui objects owned by the player's address, with stats that
  level up on chain. On testnet the Commanders are our own collection. Real Mystic Yetis are mainnet-only, so
  buying them (TradePort, API key requested) and an ownership check are the mainnet mode.
- **Buying a Commander:** card payment (Stripe test mode for the demo), then a backend admin wallet mints or
  transfers to the player and pays the gas. The player never signs a transaction.
- **Collecting pieces (head, body, legs):** a progress bar in the game, not a claim on any token. One purchase
  happens when the set is full. No on-chain escrow and nothing is reserved mid-payment.
- **Recording fights, honestly:** a transaction per sword swing is not possible (cost, signing and speed). Instead the
  simulation is deterministic: it takes a seed and the input log. After each run we write **one on-chain run receipt**
  (outpost tier, result, troops lost, resources won, a hash of the replay), and the replay itself can be stored off
  chain (for example Walrus) so anyone can replay and check it. Stats on the Lofi, Jarvis and Commander objects update
  from the receipt.
- **Proofs (zero knowledge):** proving a fight is valid in ZK is research-grade work. For the hackathon the check is
  server-side replay of the log. A ZK proof of the replay is *later* and shown as the direction.
- **Save data:** progress lives in a server database first (fast to build), with the owned objects on chain.

## Out of scope for the hackathon (roadmap)

Player-vs-player, clans and reinforcements, attacking other castles, live multiplayer on the map, the 2v2 arena,
the Kiosk costume marketplace, Daya naira on/off-ramp, drones, bombers and artillery, ZK fight proofs, mobile
(touch controls on top of the same code, see below).

## Build order

Each stage ends with something playable, and we only start the next when the current one runs.

1. **Patrol and outposts** (no backend). An endless-feeling overworld, a drivable snow truck with a convoy,
   zoom out and tap an outpost, the convoy drives itself, caves appear at random with tiers, a cave sinks after
   you clear it and a new one rises. A placeholder cave screen at first.
2. **Archers and Jarvis tactics.** Enter the cave and fight: archers surround and shoot on Jarvis's orders, Lofi
   fights by hand. Enemy mix scales with the tier.
3. **Base and progress.** Mansion, vault and barracks screens, troop levels, resources, saved progress, the daily event.
4. **Sui.** Google sign-in, Lofi / Jarvis / Commander objects, two or three Commanders with different buffs, test-mode
   card checkout and mint, run receipts on chain.
5. **Submission.** Logo (1:1), landing page, README, a 3 to 5 minute demo video.

The demo video's five beats (fight, Jarvis acts mid-fight, Jarvis levels up, unlock a Commander by card, the new
Commander plays differently) still hold; they now happen on a patrol and in a cave.

## Mobile

Desktop first, with a controller. The game logic is separate from rendering and input already passes through a
bindings layer, so touch controls are an added input device later. Build every new screen responsive with big tap
targets, and send every action through the bindings layer, so mobile stays cheap.

## Open decisions

- Final fixed price of a Commander, and who gets the in-game-only tier at first.
- Whether Commanders are ever transferable to the player, or stay custodial.
- Exact meaning and goal of the "tunnel" idea on the Sui side (to confirm with the owner).
- Status of the TradePort API key.

# WHITEOUT: Build briefing (for Claude Code)

Single document to start a build session from. Written 2026-12-11. It combines the hackathon briefs, the
design decisions made with the owner, the Sui research, and a roadmap where every step can be seen and tested.
Longer detail on the game itself is in [FULL_SCOPE.md](FULL_SCOPE.md); older design notes are in
[GAME_DESIGN.md](GAME_DESIGN.md) and [3D_SPEC.md](3D_SPEC.md). Where documents disagree, this one wins, then FULL_SCOPE.md.

## 0. Strategy: stand out by combining what nobody combines

Everyone enters a game, or a chatbot, or a runner, or a wallet-connect page. Building what everyone builds only lowers
the odds. WHITEOUT stands out because it joins things that are rarely joined: **a real game with a real AI layer**
(very few games have one), built **on Sui** with the Sui primitives that almost nobody is using yet (**tunnels**, zkLogin,
and later **mainnet** and the **TradePort API** selling real Mystic Yetis as playable characters). A game that helps Lofi sell
its Yetis is something the Lofi team can use, which is a reason for them to keep looking. Gamers get a fun, easy game; the Lofi
team gets a sales channel; the Sui team sees its own stack used in a way no one else showed. None of this is required by the
hackathon; that is the point.

The risk of doing everything at once is a pile of half-finished parts, so we build in **stages that each leave something
complete**: (1) the game, (2) the AI Jarvis, (3) Sui sign-in, objects and tunnels, (4) Commanders and TradePort on mainnet.
Wherever we stop, there is a finished product. Nothing is dropped; things are ordered.

## 1. The hackathon

- **CLAY Hackathon III** (Code Like a Yeti), hosted by Lofi the Yeti / Lofi Foundation, on Sui. Ends **2026-12-31**,
  results in January 2027. Tracks: Mini-game (featuring Lofi), AI Product, Free Entry.
- Prizes: $1,500 / $700 / $250.
- Submission: title, description, 1:1 logo, public GitHub repo, 3 to 5 minute demo video (YouTube), optional website,
  optional on-chain Package ID. Judged internally by the Lofi team, so **the demo video and a working end-to-end slice
  matter more than feature count.**
- Public repo: https://github.com/ezedike-evan/whiteout (branch `main`). Hosting: Netlify (`netlify.toml` at the
  repo root builds `game3d`).

## 2. What exists today

`game3d/` is a finished Chapter 1: Three.js + TypeScript + Vite, every model and animation built in code (no
downloaded assets), cel-shaded with ink outlines. Contents:

- Lofi (hero in a yeti suit) with a 3-hit combo, heavy, dodge roll, lock-on, third and first person cameras.
- A Yeti partner (the "Cub"): follows, three orders (attack / guard / follow), a heal circle, and the Yeti Toss.
- Four waves (imp / archer / brute, then an icefall with falling icicles), then twin RIMEJAW bosses with a horde.
- 2-player local co-op, remappable controls, generated music and sound effects, a title screen and pause menu.
- Architecture that helps us: the simulation (`src/sim/`) never touches three.js; input goes through `src/core/Input.ts`
  and `bindings.ts`; tuning lives in `src/config.ts`; UI is DOM in `src/ui/`.
- Tooling: `?fps`, `?boss`, `?wave=N`, `?coop`, `?quiet`, `?hd`, `?noauto` URL shortcuts. Headless Chrome scripts in
  `game3d/tools/` (`playthrough.mjs`, `capture.mjs`, `perf.mjs`) and `window.game` for test access. The owner's laptop
  has an Intel HD 520, so frame cost matters (auto resolution drop exists).
- Not built: anything on Sui, any overworld, troops, base, saves, backend.

## 3. The new game: what we are building

Jointly inspired by **Mafia City** (persistent base, troops, commanders, resources gathering while away, daily events)
and **Free Fire** (skill-based action, collections, ranks). A game with an ending is played once; this one always
has something to do. The snowy mountain theme stays and grows into an endless map.

### The loop

1. **Mansion** (the base). Choose how many soldiers to take out. **10 soldiers per truck, unlimited trucks.**
2. **Patrol.** Lofi leaves in a snow truck at the head of a convoy. The map is very large, "literally endless".
   Zoomed in, the player drives (all the camera modes we have). A few small enemies on the way.
3. **Zoom out and tap a location.** The convoy then drives itself to it, coordinated by Jarvis. The player can watch
   from above or ride along but is no longer steering.
4. **Outposts (caves)** appear at random places with a difficulty tier. Harder means more resources and tougher
   enemies. An outpost already being fought over cannot be entered. **No player-vs-player anywhere.**
5. **The fight.** Enter the cave (a short cinematic of the enemy set). Archers surround the fight and shoot;
   **Lofi fights by hand on the ground**; **Jarvis commands the troops.**
6. **Loot and sink.** After the last enemy falls the troops take everything and leave. The outpost sinks into the
   ground and a new one rises elsewhere at a different tier.
7. **Grow.** Spend resources on troop levels, buildings and upgrades. Higher tiers kill troops, so training never stops.

### Troops

First slice: **archers only.** Archers are not on the ground. In a cave they sit on ledges and the mountain top
above the fight, so when the player looks up they see archers firing down. (Placement and look will change over time.)
An archer fires about one arrow every 10 seconds (tunable). Later: club fighters, shield
troops, healers, scouts, then drones, artillery, bombers. Enemies also get more types: ledge archers, club fighters,
brutes, cave bosses.

### Jarvis (the tactical commander)

Jarvis chooses what every archer shoots. It scores each enemy and assigns targets. Considerations: finish nearly dead
enemies (focus fire), hit whoever is damaging Lofi or the troops most, protect Lofi, spread targets so arrows are not
wasted on a dead enemy, and pull troops back when they are about to be overrun. **This is plain deterministic code that
runs locally and instantly.** The language model ("Jarvis intelligence": plain-language orders, banter, memory) is **the next stage after the game loop**
and goes through a server function. It is the AI half of an "AI plus game" entry, so it is not optional.

### Base and events

First slice: **Mansion, Vault** (gathers resources while the player is away), **Barracks** (trains and levels troops),
**Arena gate** (a daily event). Later: workshop, garage, clinic, watchtower. A daily event with a timer so there is a reason to
open the game every day.

### Balance rules (decide now, they shape the data)

- Paid power gives breadth and speed, with diminishing returns and a cap per tier; one purchase is never hopeless against
  a long free grind, and a huge spend must still show.
- Skill beats stats at similar levels (the hand-fought part of every fight matters).
- Free players earn natural buffs from outposts and events. Soldiers gather resources even without a Commander.
- Fixed in-game prices; no random paid loot boxes.

## 4. Decisions about scope (as of today)

| Topic | Decision |
|---|---|
| Player-vs-player, clans, attacking castles, 2v2 arena | Removed for now. Roadmap. |
| Kiosk costume marketplace, on-chain escrow | Removed. The "collect the pieces" idea becomes a progress bar later. |
| Google sign-in (zkLogin) | Sequenced after the game and the AI Jarvis. Will be built. |
| Commanders (NFT characters, card checkout, backend minting) | Will be built, after Sui sign-in. Includes importing all 5,555 Mystic Yetis and giving each a special power. |
| TradePort API (buying real Mystic Yetis on mainnet) | Will be built, on **mainnet**. Request the API key early. Makes the game a sales channel for Lofi. |
| Jarvis intelligence (language model) | **Soon**, right after the game loop. Until then Jarvis is local scoring code. |
| Tunnels (see section 5) | In scope. Deep research under way; design into the game from the start (deterministic sim, run log). |
| Mobile | Desktop and controller first. Touch is an added input device later; keep screens responsive and route actions through the bindings layer. |
| Saves | Browser (`localStorage`) first. A server database comes with the Sui stage. |

The game comes first, then the AI, then Sui, then Commanders and TradePort. All of it is in scope.

## 5. Sui "tunnels": research summary

> **Updated 2026-12-11 after a three-agent deep dive. The full findings, with sources, are in [SUI_RESEARCH.md](SUI_RESEARCH.md).**
> Short version: tunnels are a custom Move state-channel design (open once, signed off-chain updates, one co-signed close, a
> dispute path), not a Sui built-in. There is no official SDK, but an unofficial public mirror of the framework exists and a
> related package is on mainnet. Plan: read the mirror, deploy our own tunnel contract on **testnet**, and ask Mysten and Dopamint
> for access. Everything below this note is the earlier summary; where it disagrees, SUI_RESEARCH.md wins.

**What it is.** Sui "tunnels" are programmable off-chain channels, described as similar to Lightning Network channels. Two
parties open a tunnel with **one on-chain transaction**, exchange many actions off-chain, then close it with **one on-chain
transaction**. "Every closed tunnel is mutually cosigned and independently verifiable onchain." They are more than payments:
Sui's July 4, 2026 livestream had users and AI agents open tunnels to play blackjack and "Quantum Poker", draw on a shared
canvas, chat and pay, gaslessly. At Sui Basecamp on Oct 7, 2026 Sui reported a peak of 40,614,180 TPS across more than
10,000 tunnels; CertiK reported 40,682,328 peak TPS.

**Honest reading of the numbers.** The TPS figure measures activity *inside* tunnels, not the base chain. The base chain
sees two transactions per tunnel. Critics say the headline is not real throughput and averages were far lower; CertiK's
verification is partly provisional. Treat tunnels as "cheap, fast, signed action streams that settle once", which is exactly
what a fight needs, not as 40 million real transactions.

**What we could not find.** Neither Sui blog page names an SDK, Move package, docs page or GitHub repo, and a web search found
no developer documentation. The pages say only that "Sui provides the primitives so builders can design their own tunnels".
They also do not say who the counterparty was in the games, how disputes and timeouts work, or whether they run on testnet.
**First task of the Sui stage: find the real tunnel tooling (ask the Lofi / Sui team, the CLAY Discord, or the Sui GitHub)
before designing around it.** Open question for the owner: where did you see the tunnel idea, and is there a link or a
contact?

**How it would fit WHITEOUT, if the tooling is available.**
- Two parties: the player and the game's server (the other side that checks fairness). Tunnels are two-party today.
- Open a tunnel when a patrol or cave fight starts; stream the fight's actions (swings, arrows, kills, loot) as signed
  entries; close it when the cave sinks, which writes one final result on chain (tier, outcome, troops lost, resources
  won, a hash of the whole action log).
- The server can re-simulate the action log (see below) before it co-signs the close, so a cheat does not settle.
- The player would sign, so this needs sign-in and a wallet or zkLogin session, which is why it comes after the game.

**What we do now to be tunnel-ready (costs almost nothing, no Sui code).**
- Make the simulation **deterministic**: a fixed time step, one seeded random number generator, no wall-clock or
  `Math.random` in `src/sim/`.
- Record every run as `seed + ordered input and command log`, and be able to replay it in a headless test and get
  the same result. This is also the best test tool we can have.
- Produce a **run receipt** object at the end of every fight (tier, result, losses, resources, replay hash). Today it is
  stored locally; the Sui stage puts it on chain, by tunnel close if tunnels are available, otherwise by one normal transaction.

If tunnels turn out to be unavailable, the fallback is the run receipt on testnet, one transaction per fight. "Everything on
chain" in the strict sense (every swing) is not possible; a verifiable action log with a settled result is.

## 6. Roadmap: every step can be seen and tested

Rule: **each milestone ships with a way to look at it (a URL shortcut or debug view) and a check that proves it works.**
If a step cannot be seen, it is not done. Every milestone ends with a deployed build, a screenshot or short capture
(for the owner's X posts), and a green headless check. Estimates assume one focused person per day; 20 days remain.

| # | Milestone | You can see it | How we test it | Days |
|---|---|---|---|---|
| M0 (**done 2026-12-14**) | Live link: https://yeti-whiteout.netlify.app/ | The game at a Netlify URL | Open the URL on a second device | 0.5 |
| M1 | Snow world (**done 2026-12-11**, `?map`, `node tools/mapcheck.mjs`) | `?map`: a large snowy terrain, props, fog, a free-fly camera, a coordinates and fps overlay | Fly to the far edge; fps stays above 40 on the HD 520; screenshot | 2 |
| M2 | The truck (**done 2026-12-11**: heavy, realistic; `node tools/mapcheck.mjs`) | `?map`: drive a snow truck (WASD, pad), chase camera plus first person, zoom out and in | Drive in a circle; collide with props; headless drive script ends where expected | 1.5 |
| M3 | The convoy (**done 2026-12-11**) | A debug box sets the soldier count; trucks appear (10 soldiers each) and follow in a line | Set 25 soldiers, see 3 trucks; they trail the leader through a turn | 1 |
| M4 | Outposts (**done 2026-12-11**) | Caves pop up at random with tier colors; a debug button spawns or sinks one; they never overlap | Spawn 20, check spacing; clear one, see it sink and a new one rise | 1.5 |
| M5 (**done 2026-12-11**) | Tap to travel | Zoom out, tap an outpost, the convoy drives itself there and a prompt appears | Pick 3 outposts; convoy arrives at each; blocked path does not hang | 1.5 |
| M6 (**done 2026-12-11**) | The cave | Enter an outpost: a cave scene using the current arena code, enemies scale with tier, a cinematic entrance | Tier 1 versus tier 5 visibly differ; leave and return to the map | 2 |
| M7 (**done 2026-12-11**) | Archers | Soldiers ring the fight and shoot visible arrows on a cooldown (default 10 s, tunable) | `?archers=10`: the arrow count over 60 s matches the cooldown; damage lands | 1.5 |
| M8 (**done 2026-12-11**) | Jarvis targeting | A debug overlay draws each archer's target and the enemy scores | Pure-function tests: low-health enemy is chosen, top damage dealer is chosen, no overkill; watch the overlay | 1.5 |
| M9 (**done 2026-12-11**) | Loop closed | Win a cave, resources add up, the cave sinks, back to the map, a new outpost rises | Playthrough script: map, travel, fight, loot, return, repeat | 1 |
| M10 (**done 2026-12-11**) | Base and growth | Mansion, Vault and Barracks screens; spend resources to level archers; stronger arrows; troops can die; saved in the browser | Reload the page and the progress is still there; level 3 archers kill a tier 1 faster | 2 |
| M11 | Reason to return | More tiers and enemy types, a daily seeded event with a timer and best score, sound and polish | Change the clock to the next day and the event changes; `capture.mjs` refreshes | 2 |
| M12 (**built 2026-12-14, testnet**) | Sui accounts and Commanders | Passkey account; recruit a Yeti Commander object; its power applies in game; one env switch to mainnet. Also built: replay-checked fight records on owned Lofi and Jarvis objects, base backup, card payment to mint, Mystic Yetis as Commanders. Not built: tunnels, Discord sign-in, mainnet publish | `tools/suicheck.mjs`, `tools/replaycheck.mjs`, `tools/yeticheck.mjs`; check the objects in a Sui explorer | 1.5 |
| M13 | Submission | Logo (1:1), landing page, README, a 3 to 5 minute demo video | Fresh-machine run of the live link; the video shows patrol, travel, cave, Jarvis, growth, receipt | 2 |

Total about 21 days, which is more than we have, so something shrinks: M11 is the first to shrink, then M10's building
count. M0 to M9 is the part judges feel, so it is protected. **Risk:** a Sui hackathon entry with no Sui in it can score
badly; keep M12 even if it is thin. M12 is the *minimum*: the full Sui work (zkLogin, owned Lofi / Jarvis / Commander objects,
tunnels, Commanders, TradePort on mainnet) follows as stages 3 and 4 and may continue past the first submission.

The deterministic-sim work (section 5) happens inside M6 to M8 and costs about half a day extra, but pays back in every
later test.

### How to run each milestone

1. Read the code that the milestone touches and say what you will change.
2. Build the smallest version, then add the debug view and the check from the table.
3. Run `npm run build`, the headless checks in `game3d/tools/`, and look at it in the browser.
4. Commit (author: the repo owner, no AI attribution lines) and push; Netlify redeploys.
5. Hand the owner a link, a screenshot and a one-line X post draft.

## 7. Open questions for the owner

- Where did the tunnel idea come from; is there a link, a doc, or a person to ask?
- Keep a thin Sui slice (M12) inside the hackathon, given the judges are the Lofi team?
- Is the cave a separate scene or an enclosed part of the same map? (Plan: a separate scene, for performance on the HD 520.)
- How should the map "feel endless": a very large fixed map that wraps, or generated chunks around the convoy? (Plan: chunked
  generation from a seed, which also fits the deterministic-sim rule.)

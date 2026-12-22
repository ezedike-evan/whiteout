# WHITEOUT: Territory Wars, full scope map (2026-12-21)

Deadline: **2026-12-31** (10 days). Source: `Whiteout Territory Wars - Build Spec.md`. Where this file and
`FULL_SCOPE.md` / `BUILD_BRIEFING.md` disagree, Territory Wars wins: clans and player-versus-player, removed
there, are back.

## 0. Status, 2026-12-22

T0 to T5, Jarvis clan intel (S1, rules and browser memory) and the world (116 places, workers apart from warriors, machinery levels) are done and checked on testnet; the logo and X post drafts (`docs/X_POSTS.md`) are made. T0 to T5: contract (`move/territory/`), server routes, three places on the map, attack and
defend with the existing fight, clans with troop send. Left: T6 (logo, video, X posts), and the extras (S1 Jarvis intel,
S1b Seal, S2 region picker, S3 Discord, S4 Black Train). Known gaps: the cave convoy is still a browser army, separate from the
on-chain troops; new bases start with free troops (a fake-account farm risk before mainnet); the garrison is public on chain
(hiding it is in `docs/POST_MVP.md`). Details of the build order below are the plan as written.

## 1. Built

Checked on 2026-12-21: TypeScript compiles, Move tests pass (11 whiteout, 7 names). The browser checks in
`game3d/tools/` were **not** re-run.

### Committed and pushed (`main`, what the live site runs)

| Area | What works |
|---|---|
| Combat | Chapter 1: waves, ICEFALL, twin RIMEJAWs, Yeti partner, 2-player co-op, remappable controls, music |
| World | Snow overworld, drivable truck, convoy, tap-to-travel autopilot |
| Caves | 14 random outposts, tiers 1-5, sink and respawn, Cinders and per-cave twists |
| Army | Archers on ledges, called volley, Jarvis target scoring |
| Economy | Loot, recruit, archer levels, casualties (browser storage) |
| Sui (testnet) | Passkey sign-in, sponsored fees, Commander NFT, replay-checked fight records on Lofi and Jarvis objects, base backup, Mystic Yetis as Commanders, card-to-mint (needs Stripe keys) |

### Built but uncommitted (on this machine only)

| Area | What |
|---|---|
| Base city (`map/base/`) | Surface village and underground hold: timed training, vault banks (gold, cash, gems), truck factory, tavern supplies, record chamber, Commander hall. Replaces the old lodge menu |
| Scouting (`sim/Scouting.ts`) | Rule-based Jarvis sends troops on tier 1-2 trips; a `Planner` interface for a language model |
| Landing page (`src/landing/`) | Sideways living world with the account card |
| Player names (`move/names/`) | Published on testnet, change once per 30 days |

The README still describes the old lodge.

## 2. Territory Wars: what is new

| Spec item | Today | Gap |
|---|---|---|
| Named resource locations | Random caves that sink | New fixed, shared `Location` objects and their map models |
| Capture and hold | Clear a cave, take loot | Ownership, garrison, takeover |
| Workers ("cleaners") and generation | None | Accrual by on-chain clock, claimed on demand |
| `TroopStack` split / join | A number in the browser | New Move module |
| `Base` on chain | Browser profile plus a backup blob | New Move object |
| Clans and shipping | None | New Move object and screens |
| Region label | None | Picker; store the label only, never coordinates |
| Discord dispatch | None | Bot and delegated signing |
| MemWal clan intel | None | All new |
| Seal on clan intel | None | `seal_approve` checking live `Clan` membership; encrypt and decrypt in app |
| Black Train, ports, tunnels | None | Vision only, except one scripted train as stretch |

Caves stay. They are the PvE source of loot; locations are the PvP layer on top.

## 3. Decisions (user, 2026-12-21)

- **On chain by default.** Everything that can be on chain is. The browser holds looks and input only.
- **Training is a mint.** `start_training` spends on-chain resources and records the clock time; `collect` mints
  the `TroopStack` into the player's `Base` once the time is up.
- **Locations are verified on-chain objects**, made only by the admin. Troops occupy one by defeating whoever is there.
- **Attacking a held location:** the attacker plays; the game plays the defender's troops. Their count and stats
  make the fight hard. The server replays and signs the result. The defender need not be online.
- **Troops die**, and there is **more than one troop type**.
- **Resources:** keep gold, cash and gems; add the location resources (water, lumber, sand); more later.
- **Discord** comes after clan troop transfer works, using an allowance the player approves and can revoke
  (which troops, how many, until when).

### Design that follows

- `TroopStack` carries a `kind`; `join` needs the same kind. Stats per kind live in one table.
- Resources in `Base` are keyed by kind, so new ones need no new object layout.
- Defender types reuse the three enemy behaviours already in the sim (melee, archer, brute). A new *attacking*
  type is new work: only archers on ledges exist today.
- A big garrison is shown as a capped number of enemies, each standing for a squad.
- Defender losses are the squads killed in the replay. Attacker archers cannot be hit today, so attacker losses
  stay a formula until that changes.
- One attack per location at a time, with a timeout, so the garrison cannot change mid-fight.
- The server reads army size and stats from chain, never from the browser.
- Clans are optional: a solo player can hold a location (assumed, not yet confirmed).
- Stacks at a location are keyed by player address. No `store`, so troops cannot be traded outside the game.
- Shipping needs a shared `Base` or a resource object the receiver deposits.

## 4. Build order

Each step ends with something visible and a check.

| # | Step | Done when |
|---|---|---|
| T0 | Commit and push the uncommitted work | Live site shows base, landing, names |
| T1 | `move/territory/`: `TroopStack` (kind, split, join), `Base`, timed training, `Location`, attack lock, capture, losses, accrual; tests | `sui move test` passes, published to testnet |
| T2 | Server routes: create base, credit resources from a checked win, train, garrison, attack and capture | A script captures a location on testnet |
| T3 | Three locations on the map (waterfall, mine, forest) with holder name and garrison shown | Screenshot with a real chain owner |
| T4 | Attack and defend using the existing fight | Account B takes the waterfall from account A |
| T5 | `Clan` and a clanmate troop send (split and transfer in one transaction) | 500 troops arrive on the other account |
| T6 | Submission: logo, demo video, README, X posts | Submitted |
| S1 | Jarvis clan intel (MemWal), in game first | A warning based on past attacks. **Built in game** (rules, memory in the browser); MemWal and a language model are the next step |
| S1b | Seal on that intel | A member reads it; after leaving the clan they cannot read new reports |
| S2 | Region picker | Label on the `Base` |
| S3 | Discord bot with allowance (after T5) | An alert appears, and a send order moves troops |
| S4 | One scripted Black Train | Stretch |

T1-T6 are the demo. S1 comes first among the extras because it is the AI half of the entry.

**Cut for now:** shipping of resources, ports, further base features (upkeep, trade, bombers), mainnet, tunnels,
the full regional map, the live-ops calendar.

## 5. Pitch only

Every region, a monthly event calendar, Black Train as a recurring world event, ports that cut shipping cost,
tunnel-style settlement, Nautilus.

**Open:** the spec drops DeepBook, but its addendum still lists a World Market on a DeepBook pool and a clan
`Offer` trade board as should-have. Assumed: DeepBook is out; the `Offer` board waits until T5 works.

## 6. Setup still pending

- `SUI_SPONSOR_KEY` in Netlify environment variables.
- `VITE_SUI_NETWORK=mainnet` only at the mainnet switch.
- Final domain before real players create passkeys.

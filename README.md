<p align="center"><img src="docs/media/brand/logo.png" alt="WHITEOUT: Territory Wars" width="560"></p>

# WHITEOUT

A curse froze the mountain. You are **Lofi**, and at your side is your **Yeti**, a partner that fights with you,
throws you into the fight, and shouts when the boss is wide open.

An action game for **CLAY Hackathon III** (Lofi the Yeti × Sui). Chapter 1: four waves on a frozen mountain pass
(the fourth is the **ICEFALL**: icicles rain down, watch the shadows), then **two RIMEJAWs**, Keepers of the
Frozen Pass, with a horde behind them and icicles still falling.

![RIMEJAW broken and stunned](docs/media/3d/16-boss-broken-stun.png)

## Play it

Live: https://yeti-whiteout.netlify.app/ (the overworld is at `/?map`).

To run it yourself you need Node 22+ and a browser with graphics acceleration on (Chrome or Edge recommended).

```
cd game3d
npm install
npm run dev
```

Open http://localhost:5200. Click the game so the mouse can turn the camera.

| Action | Gamepad | Keyboard / mouse |
|---|---|---|
| Move | Left stick | WASD |
| Look | Right stick | Mouse (or arrow keys) |
| Attack (3-hit combo) | X | Left click / J |
| Heavy | Y | Right click / K |
| Dodge roll | A | Space |
| Yeti throws you | RB | E |
| Yeti order (attack / guard / follow) | LB | Q |
| Call the archers' volley (when the meter is full) | LT | F |
| First / third person | L3 | C |
| Lock on | R3 | Tab |
| Pause | START | Esc |

### 2 players

Pick **2 PLAYERS** on the title screen (up / down, then Enter or A). Then each player presses a button on
their own controller, or on their half of the keyboard, to join: the first one in is P1, the second P2. Each
player controls only the device they joined with. Esc goes back.

Two Lofis share one screen: the second one wears pink, and the camera follows both and zooms out as they
spread apart. Either player can call the Yeti. If one of you goes down, stand next to them for two seconds
to get them back up (a heal circle also does it, slowly, and everyone gets back up when a wave is cleared).
The run ends only when both are down.

| Action | P1 | P2 |
|---|---|---|
| Move | WASD | Arrow keys |
| Attack | F (or left click) | J (or Numpad 1) |
| Heavy | G (or right click) | K (or Numpad 2) |
| Dodge roll | Space / Left Shift | L / Right Shift (or Numpad 0) |
| Yeti throws you | E | I (or Numpad 3) |
| Yeti order | Q | U |
| Archers' volley | T | M |
| Lock on | R | O |

Controllers use the 1-player button layout. Esc or START pauses for both.

In 1-player mode the controller that starts the game owns Lofi; other controllers are ignored.

### Changing the controls

Pause → **CONTROLS**: pick an action and press the new key or button. There are pages for the 1-player
keyboard, each half of the shared keyboard, and controllers. A key that is already used swaps with the old
one. Changes are saved in the browser. Pause → **EXIT TO TITLE** leaves the run.

### The overworld (work in progress)

`?map` opens the new mountain country on its own: a big, closed-in snow land of dunes, ridges, frozen lakes and pine forests,
ringed by high peaks, with a flat plateau in the middle for the mansion. You drive a heavy snow truck on it.

| Action | Keyboard | Gamepad |
|---|---|---|
| Gas / brake and reverse | W / S | RT / LT |
| Steer | A / D | Left stick |
| Handbrake (slide) | Space | A |
| Camera: chase / cab / overview | C | Y |
| Zoom, look around | Mouse wheel; click, then move the mouse | |
| Open the base (mansion, vault, barracks) | B | the BASE button |
| Test setups only (`?noprofile` or `?soldiers=N`): more / fewer soldiers | = / - | |
| Lock the nearest cave and let the autopilot drive there / leave it | O / X | tap a cave on the minimap or on the zoomed-out map |
| Go into the cave once the convoy has arrived | Enter | tap the prompt |
| Clear the nearest cave (debug) | K | |
| Put the truck back on the plateau | R | |
| Free-fly camera instead (`?fly` starts in it) | V | |
| Jump to a lake, peak, forest, the rim | 1-5 | |
| Developer panel (fps, position, all keys) | P, or `?debug` | |

The truck is built to feel heavy: it takes about 9 seconds to reach 60 km/h, tops out near 75, steers slowly and understeers
at speed, slides sideways (a lot on the ice of the frozen lakes, or with the handbrake), is pulled by hills, and stops dead
against trees and boulders.

The convoy: one truck for every ten soldiers (30 soldiers = 3 trucks to start with, up to 30 trucks; `?soldiers=N` sets it for a test and leaves the saved base alone). The trucks behind yours are real
trucks with the same weight and grip, driven by an autopilot that follows your exact path and keeps its distance. If you drive
flat out through tight bends the line stretches instead of cutting corners. `?seed=N` makes a different land, `?clean` leaves only the loot count and messages, for screenshots.
Check it all with `node tools/mapcheck.mjs` (the dev server must be running).

![Chase camera](docs/media/map/04-truck-chase.png)
![A convoy of five trucks from above](docs/media/map/06-convoy.png)

The caves: 14 outposts stand on the map at any time, each with a difficulty tier from 1 to 5 shown by colour (green, yellow,
orange, red, violet), by a tall light beacon you can steer toward from far away, by torches at the mouth and by one crystal
on the arch for each tier. Easy ones sit near home and the deadly ones far out. Only one patrol can be in a cave at a time.
When a cave is cleared it sinks into the ground and a new one rises somewhere else a few seconds later. Caves are solid:
the truck cannot drive into the rock. They show on the minimap as dots in their tier colour. `?outposts=N` sets how many stand at once; for now `K` clears the nearest cave so the whole cycle can be watched.

**The autopilot.** Press `O` (or tap a cave on the minimap, or on the map from the overview camera) and the convoy locks on to
that cave: it is claimed for your patrol so nobody else can take it, a route is planned around trees, boulders, cave rock and
ground too steep for the truck, and the lead truck drives it by itself with the whole convoy following. The route shows as
dashes on the ground and as a line on the minimap. It slows for bends, waits if the line gets stretched, backs out and
re-plans if it gets stuck, and stops in front of the cave mouth. Touch the pedals or the wheel to take over (the cave is
freed); `X` leaves a cave you have arrived at. This is the seat the Jarvis agent will take later: it only has to say
"go to that cave".

![The autopilot driving a convoy toward a cave](docs/media/map/10-autopilot-route.png)

**Inside the cave.** When the convoy arrives a prompt says `ENTER`. Going in loads the fight (`?cave=1` to `?cave=5` opens one
directly): the camera glides in from the mouth, then the waves come. The tier sets everything: tier 1 is one wave of four imps,
each tier above adds a wave and tougher, harder-hitting enemies (up to x1.8 health and x1.35 damage). Each cave past the first
has something of its own: ice falls from the roof in Cold Hollow; Ember Pit brings **Cinders**, which run at Lofi, light a fuse
and burst, hurting everyone near (strike one down and it still goes off a moment later, where the blow sent it, so it can be
bowled into its own side); Red Maw and The Deep have both (`node tools/cindercheck.mjs`), the light turns to the tier's
colour, tier 5 ends with the two bosses, and the better caves pay more loot (40, 80, 140, 220, 400). Win and you go back to the map
with the convoy where you left it, the cave sinks, a new one rises and the loot is counted. Lose or retreat (Esc, exit) and the cave
stands. This reuses the existing arena fight.

**The archers.** The soldiers the convoy brought stand on rock ledges in the cliff walls above the fight, and they hold
their fire until Lofi calls them. Lofi's own hits fill the volley meter (a heavy, a toss or a reflected shard fills more than a
light swing); when it is full a gold ring shows where the arrows will land: on the locked enemy, else on the thickest crowd
ahead. Press `F` (or `LT`) and every archer looses two arrows into it, piling onto everyone inside. So the army is what good fighting earns, and it cannot
win a cave for a player who stands still. The convoy's soldiers are carried into the cave automatically; `?archers=10` brings
ten to any cave you open directly. The ledges hold 33 archers. With more soldiers than that, each archer stands for a squad and
its arrows hit harder (100 soldiers: about three times as hard). RIMEJAW's hide blunts arrows a little. Checks:
`node tools/archercheck.mjs`, and `node tools/balance.mjs` measures how hard each cave is.

**Jarvis picks the targets.** Each archer asks Jarvis (`src/sim/Jarvis.ts`, a pure scoring function) who to shoot. It scores every
enemy: can this arrow finish it (KILL), how hurt is it (WEAK), how hard does it hit, brutes before imps (THREAT), and is it
close to Lofi (CLOSE). In a called volley it shares the arrows over everyone in the ring, up to a share each, so a bigger army
puts more into every one of them. In
a test fight of ten enemies and twenty archers it clears the field in 11.5 s with 48 arrows, where "shoot whatever is closest
to Lofi" takes 15.5 s and 74 arrows. Press `F3` (or open with `?jarvis`) to see each archer's line to its target, coloured by
the reason, and a list of enemies with the damage already on its way. `?targeting=nearest` swaps in the plain chooser to compare.
The language-model agent will take this same seat later, with these scores as its fallback.

![Jarvis choosing targets](docs/media/map/18-jarvis-overlay.png)

**The base.** Press `B` on the map (or the BASE button) for Lofi's lodge, four rooms (the fourth is below). The **vault** shows the loot and the last five
fights. The **barracks** recruits ten soldiers for 60 loot (a new truck joins the convoy at once; up to 200 soldiers). The **mansion**
trains the archers: five levels for 100, 200, 400 and 800 loot, each hitting 30% harder and filling the volley
meter faster (level 5: 23 damage an arrow, a meter that fills 32% faster). Fights cost soldiers: a win loses 0, 3, 5, 8 or 12% of the convoy by tier, a lost fight 25%, a retreat none, and the
convoy never drops below 10. Soldiers come back only by recruiting. All of it is saved in the browser, so a reload keeps the base;
`?noprofile` starts fresh and saves nothing. Checks: `node tools/basecheck.mjs`.

![The mansion: archer training](docs/media/map/19-base-mansion.png)
![The vault: loot and the last fights](docs/media/map/20-base-vault.png)

**Territory Wars.** The map is the world: **116 real places** at their real longitude and latitude, in 14 kinds: waterfalls, lakes
and deltas, oceans and seas, oil fields, gold and metal mines, gems and rare earths, coal and iron, forests, farmland, cocoa,
coffee and tea, deserts, glaciers, power stations, ports, and clean-up zones (the Niger Delta spill, the Pacific garbage patch).
15 are in Nigeria. Press `M` or the WORLD button for the world map, pick a pin and travel there; the truck lands at its gate.

A **base on chain** (30 archers, 100 gold to start, and the region of the world it stands in) holds resources and troops. **Warriors** (13 kinds: archer, shieldbearer, brute,
crossbowman, sled rider, medic, siege engineer, harpooner, sapper, ranger, standard bearer, scout, yeti guard) march and fight:
against a place's wild guards if nobody holds it, or against the holder's garrison if someone does. The server replays the fight and
signs who won and who died; the chain moves the troops, burns the dead, and the winner garrisons the place. **Workers never fight**:
each kind of place takes its own (purifier, pump operator and engineer at water; miner, blaster and assayer at a mine; lumberjack,
sawyer and planter in a forest; and so on, 42 in all). Two gather, the third raises the place's quality. The **machine** has
levels 1 to 5 (more output, room for more workers, a bigger model on the map) and an upgrade costs gold plus a resource from another
kind of place. Taking a place breaks its machine one level and sends its workers home. Only the holder's clan sees the garrison;
everyone else reads "troops unknown". **Jarvis watches your clan's places.** Open the clan card and he reports what happened since you last looked: places marched on, thin walls, places that fell and to whom, and how many warriors to send from home (`src/sim/Intel.ts`, rule-based, with a seat for a language model; `node tools/intelcheck.mjs`). The **CLAN** button founds a clan, invites by player name, joins with a code and sends
troops to a clanmate. Contracts: `move/territory/` (`sui move test`, 22 tests); the list of places is one data file,
`game3d/src/world/catalogue.ts`. Checks on real testnet: `territorycheck.mjs` (the contract through the server),
`placecheck.mjs` (the world map, travel, take a place, train workers), `warcheck.mjs` (one player takes a place from another)
and `clancheck.mjs` (two browsers, two passkeys).

![A held place: palisade, towers, workers](docs/media/territory/held.png)
![The card at a place's gate](docs/media/territory/card.png)
![The clan card](docs/media/territory/clan.png)

Two armies, for now: the convoy that fights caves is still the browser's (lodge barracks), while troops for places live on chain. In the fight itself every warrior plays as ranged, melee or heavy, at its own strength; their own moves are not built yet.

**Sui.** An account is a face, fingerprint or security key (a passkey): no password, seed phrase or wallet app, and the fee is
paid for the player. Sign in or make an account from the panel on the first screen and on the map, or play as a guest.
Everything runs on testnet today. Contracts: `move/whiteout/` (tests: `sui move test`).

- **Yeti Commanders** (the lodge's Commander room). An object the player owns, numbered out of at most 5,555, with one of four
  powers picked by the chain's randomness: Marksman (arrows hit 25% harder), Quickdraw (the volley fills 25% faster), Quartermaster
  (25% more loot) or Medic (half the losses). One free per account on testnet; a card payment can mint one too.
- **Mystic Yetis.** A holder of the existing mainnet collection can have their own Yeti lead instead: the wallet signs a
  message (nothing moves), and the Yeti's number decides its power.
- **Fights on record** (the Record room). The fight's simulation is deterministic, so the browser keeps the seed and every
  input, and the server plays the whole fight again before it signs the result. The chain accepts that signature once and
  adds it to the player's own **Lofi** and **Jarvis** objects: fights, caves cleared, snowbeasts, Jarvis's rank. Neither can
  be traded.
- **Base backup.** The base (loot, soldiers, archer level) can be kept on the player's Lofi and restored on another device.

![The Commander room](docs/media/map/21-commander.png)
![The Record room](docs/media/map/22-record.png)

What the check does not cover: the server replays the fight, but takes the size of the army from the player's browser (held
within the game's limits), and it does not stop a bot, or someone picking a lucky seed, from farming easy caves.

- **One switch for the network:** `VITE_SUI_NETWORK` is `testnet` (the default) or `mainnet`. Contract addresses per network are
  in `game3d/src/chain/deployments.json`; mainnet is not published yet. Free recruiting starts closed there.
- **Server:** `game3d/server/api.ts`, run by a Netlify function and by the dev server, under `/api`. It builds every
  transaction itself and never signs one a browser sends. It needs `SUI_SPONSOR_KEY` in the site's environment variables.
  Without it, free recruiting still works with the player paying the fee in test coins, but records, backups and card payments
  are off. Card payments also need the three `STRIPE_*` variables in `game3d/.env.example`.
- **A passkey belongs to its web address.** Accounts made on one domain do not work on another, so the final domain has to be
  chosen before real players sign up on mainnet.
- **Publishing:** `node tools/sui-faucet.mjs` then `node tools/sui-publish.mjs` (in `game3d/`).
- **Checks:** `node tools/replaycheck.mjs` (fights replay exactly), `node tools/suicheck.mjs` (testnet: account, mint, records,
  restore, card mint), `node tools/yeticheck.mjs` (Mystic Yetis).

**The whole loop.** `node tools/loop.mjs` plays it through with no shortcuts: from a fresh map the convoy drives itself to a cave, goes
in, Lofi (a bot) and the archers win the fight, back on the map the cave has sunk, the loot is counted and a new cave rises; three
times in a row, then a lost fight, which leaves the cave standing and the loot alone (33 checks, about 6 minutes).

![Archers on the ledges](docs/media/map/16-archers-ledges.png)
![A called volley coming down on the gold ring](docs/media/map/17-archers-volley.png)

![Tier 1 cave](docs/media/map/11-cave-tier1.png)
![Tier 5 cave](docs/media/map/15-cave-tier5.png)

![A tier 4 cave](docs/media/map/07-cave.png)
![Beacons across the snow](docs/media/map/08-beacons.png)
![Ridges and a frozen lake](docs/media/map/03-ridges.png)

Shortcuts: `?boss` jumps to the RIMEJAWs, `?wave=4` starts at the icefall wave, `?coop` opens on 2 players, `?fps` shows the frame rate.

## What's in here

| Folder | What |
|---|---|
| `game3d/` | The game: 3D, Three.js + TypeScript + Vite. Every model and animation is built in code. |
| `game/` | The original 2D version (Phaser), kept as the gameplay reference. `npm run dev` → http://localhost:5199 |
| `move/` | The Sui contracts: Commanders, the Lofi and Jarvis records, player names, and territory (bases, troops, places, clans). |
| `docs/` | Game design, the 3D build spec, screenshots. |
| `tools/` | Small headless-browser helper used for testing. |

More detail: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) and [docs/3D_SPEC.md](docs/3D_SPEC.md).

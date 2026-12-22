# The world, its places, workers and warriors (proposal, 2026-12-22)

Direction from the user, after trying the first three places:

1. The map is the **world**: every important place in the real world appears where it really is, with the resource it is known for. Many resources, more over time.
2. **Warriors take a place; workers run it.** Warriors fight and guard. Workers never fight. "Cleaners" was a placeholder name.
3. Each place needs its own **kind of worker** (miners in a mine, lumberjacks in a forest, water purifiers and pump operators at a waterfall), and the **machinery can be upgraded** to gather more.
4. Many **more warrior and worker types**, and more places. Everything below is a proposal to pick from, not fixed.

## Decisions, 2026-12-22

- The world map sample was approved: 116 real places in 14 kinds (fresh water, ocean and sea, oil, metals, gems, coal and iron,
  forest, farmland, plantations, desert, glacier ice, power, ports, clean-up zones), 15 of them in Nigeria.
- The list lives in `game3d/src/world/catalogue.ts`. Adding a place is one line. The look sample is `game3d/tmp/world/` (not committed).
- More places and more fighters than the first slice below, as asked. Warriors: 13 types listed in the catalogue, 3 fight today.

## Built, 2026-12-22

All 116 places are live on testnet: contract (22 tests), server, 14 place looks with machinery that grows by level, the in-game
world map with travel, and the card (train warriors and workers, send workers, upgrade, march). Checked end to end with
two browsers. Not built yet: each warrior's own moves in the fight (all 13 fight as ranged, melee or heavy at a set strength);
place models are simple (one per kind); the land is still one snowy island, with one stage that shows the place you travelled to.

## 1. The world map

The one snowy map becomes a stylised world, laid out like a world map: Americas to the west, Europe and Africa in the middle,
Asia and Oceania to the east, ice at both ends. A place is put at its real longitude and latitude (equirectangular, so west is
west). Snow and trees stay the look; only the places are specific. Later the land itself can take the shape of the continents.

| Resource | Places (real anchors) | What the player sees |
|---|---|---|
| Water | Victoria Falls (Zambia), Angel Falls (Venezuela), Lake Baikal (Russia), Iguazu | falls, a frozen lake with pumps |
| Gold | Witwatersrand (South Africa), Kalgoorlie (Australia), Klondike (Canada) | shaft mine, open pit |
| Lumber | Amazon (Brazil), Siberian taiga, Congo basin, Pacific Northwest | old forest, sawmill |
| Sand and glass | Sahara (Libya), Gobi, Namib | dunes, glass kiln |
| Oil | Niger Delta (Nigeria), Persian Gulf, Permian Basin (Texas), North Sea | pumpjacks, a rig |
| Copper | Atacama (Chile), Copperbelt (Zambia) | terraced open pit |
| Lithium | Salar de Uyuni (Bolivia) | salt flats with pools |
| Coal and iron | Ruhr (Germany), Pilbara (Australia) | where the Black Train starts |
| Diamonds | Jwaneng (Botswana), Mirny (Siberia) | a deep pit |
| Grain | Ukraine, US Midwest, Punjab | fields, silos |
| Fish | Grand Banks, Peru coast | harbour, nets |
| Cocoa, coffee, spice | Ghana, Ethiopia, Colombia, Kerala | plantations |
| Clean ice | Greenland, Himalaya, Antarctica | glacier, cutting rigs |
| Ports (cut shipping cost) | Singapore, Rotterdam, Panama, Suez | docks, cranes |

Fits Lofi's mission: some places are polluted (Niger Delta spills, the Pacific garbage patch). A **cleaner** there is literal: their
work lifts the place's quality, and a clean place gathers more.

## 2. Workers (never fight, run the place)

Each place says which workers it takes. Output = sum of each worker's rate, times the machinery level, times the place's quality.

| Place | Workers |
|---|---|
| Waterfall, lake | **Purifier** (raises quality, clean water pays more), **Pump operator** (runs the machine), **Engineer** (upgrades) |
| Gold, copper, diamonds | **Miner**, **Blaster** (opens new seams), **Assayer** (turns ore into pure metal) |
| Forest | **Lumberjack** (the saw), **Sawyer** (the mill), **Planter** (replants, so the forest does not run down) |
| Desert | **Digger**, **Glassmaker** |
| Oil | **Roughneck**, **Refiner**, **Spill cleaner** |
| Farm | **Farmer**, **Harvester** |
| Harbour | **Docker**, **Harbour master** (cheaper shipping for the clan) |
| Anywhere | **Hauler** (moves goods to a clanmate), **Engineer** |

## 3. Machinery, upgradable

Each place has a machine with levels 1 to 5 (pump, drill, saw frame, rig). A level multiplies output, and the model on the map
grows with it. An upgrade costs resources from *other* places (a mine needs lumber for props, a forest needs iron for saws), so
places and clans depend on each other and shipping matters. Only the holder upgrades. Taking a place breaks its machine one level.

## 4. Warriors (fight, guard, hold the place)

| Type | Role | Exists in the fight today |
|---|---|---|
| **Archer** | ranged, watches from towers | yes |
| **Shieldbearer** | holds the gate, draws fire | as the melee enemy |
| **Brute** | heavy hitter, slow | yes |
| **Crossbowman** | long range, high damage, slow reload | new |
| **Sled rider** | fast raider, goes round the wall | new |
| **Medic** | heals the garrison during the fight | new |
| **Siege engineer** | breaks the palisade (attack only) | new |
| **Scout / spy** | reveals a garrison (after the MVP, see `POST_MVP.md`) | later |
| **Yeti guard** | rare, from Mystic Yeti holders | later |

Workers and warriors are different troop families on chain. A place can hold warriors and workers together; only warriors can
march, and only warriors defend.

## 5. What it takes (honest scope)

- **Contract:** troop kinds become a table (family, stats, cost, training time) rather than four fixed numbers; each place
  gets a list of workers it accepts, a machine level and a quality; new `upgrade` and `clean`. A republish (new place ids).
- **Server and client:** read places and kinds from that table; place card shows the workers it accepts and the upgrade.
- **Art:** one model per kind of place, with machinery that grows. This is the big cost.
- **Map:** positions from real coordinates; the three current places move.
- **New warriors in the fight:** each is new sim and new art.

## 6. Proposed slice for the 9 days left

1. Rename and split: **workers** and **warriors** are separate families; per-place worker types (data-driven).
2. **Machinery levels 1 to 3** with upgrade costs from other places.
3. **Six places on real coordinates**: Victoria Falls (water), Witwatersrand (gold), Amazon (lumber), Sahara (sand),
   Niger Delta (oil, with a spill to clean), Atacama (copper). The catalogue is data, so more are added without new code.
4. **Three warriors**: archer, shieldbearer, brute (they already fight). The rest are listed, not built.
5. Everything else here (the other 20-odd places, ports, more warriors, Black Train) is the roadmap, shown in the pitch.

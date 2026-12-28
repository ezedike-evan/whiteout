# After the MVP

Ideas agreed but not to be built until the Territory Wars MVP is finished.

## Hidden troop intel, spies and power-ups (2026-12-21)

- **Rule:** only a place's clan should know its troop details. Outsiders see who holds it, not what is inside.
- **Spy troops:** a troop type sent to find out what a place holds.
- **Clan power-ups, bought:** one hides the intel from spies, another feeds spies false intel.

**What has to change on chain.** `move/territory` stores garrisons in the open, so anyone can read them from an
explorer. Hiding them in the game's screens is only cosmetic. Real secrecy needs the garrison kept as a commitment
or encrypted (Seal, with `seal_approve` checking live `Clan` membership), and the server told the real numbers when
it replays a fight. False intel depends on this: there is nothing to fake while the truth is public.

## More realistic places (2026-12-21)

The waterfall, mine and forest ship as simple toon models for the MVP. Afterwards, give them a more realistic look.

## Jarvis memory on MemWal (todo, 2026-12-22)

Jarvis's clan intel remembers what he saw in the browser (`game3d/src/chain/intelMemory.ts`). To move it to MemWal
(`@mysten-incubation/memwal`, testnet relayer `https://relayer.dev.memwal.ai`):
- the player or admin creates a MemWal account; `MEMWAL_ACCOUNT_ID` and `MEMWAL_PRIVATE_KEY` go in the Netlify environment (never in the page);
- a server route holds the key and reads and writes one namespace per clan, and checks a player signature on every save so nobody can write fake reports;
- confirm whether the client is safe in a browser before any browser path;
- then Seal on top: a member who leaves the clan cannot read new reports.

## Open todos (2026-12-22, parked)

Gameplay
1. Warrior moves: all 13 fight as ranged, melee or heavy at a set strength. Give crossbowman, medic and siege engineer their own behaviour first.
2. Two armies: cave fights use the browser convoy, places use on-chain troops. Merge them (big rework, skipped for the deadline).
3. Place art: one model per kind, one stage on the map. Per-place art, a real land shape and several places at once.

Before mainnet
4. Starter troops: each new base gets free troops, so fake accounts can farm and funnel them through a clan. Add a cooldown, a cost or an identity tie in the contract.
5. Troop counts are public on chain although the UI hides them. Real hiding needs Seal or committed garrisons.

Extras
6. MemWal and Seal for Jarvis memory (see above; needs account credentials in Netlify).
7. The Black Train (coal and iron).
8. Language-model Jarvis with MemWal, the chat, acting under standing orders and the Discord commands are built (2026-12-27; see "Talk to Jarvis" in the README). Left: a Discord app and server of our own to connect, and a place to run `server/listen.mjs`.

Checks and submission
9. ~~Rerun `node tools/mapcheck.mjs` on an idle machine~~ Done 2026-12-27: 89 of 89.
10. Demo video is made (3:19, see `docs/SUBMISSION.md`); it still has to go on YouTube.
11. Netlify: `SUI_SPONSOR_KEY` set; fee wallet holds about 1 testnet SUI, top it up before inviting testers. `VITE_SUI_NETWORK=mainnet` only at the mainnet switch.

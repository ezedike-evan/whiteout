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

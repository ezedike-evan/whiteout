# Sui research for WHITEOUT (2026-12-11)

Findings from three independent research passes on Sui tunnels, the Sui building blocks, and TradePort / the Mystic Yeti
collection. "Verified" means the researcher fetched the page or queried the chain and saw it; "inferred" means a guess. Nothing
here has been built or tested by us yet. Re-check anything before relying on it, especially package IDs and APIs, which move.

## 1. Tunnels

### What they are

Programmable off-chain state and payment channels, "similar to Lightning". Open with one on-chain transaction, exchange signed
state updates off-chain, close with one co-signed transaction. Announced by Sui with two events:

- **2026-07-04 livestream:** peak 6,086,766 TPS (target was 1M). Users and AI agents played blackjack and "Quantum Poker",
  drew on a shared canvas, chatted and paid. Gas was sponsored; sign-in used zkLogin; a test token (MTPS) was used.
- **2026-10-07 Sui Basecamp, Singapore:** peak 40,614,180 TPS by Sui's live counter; CertiK's report says 40,682,328.

### Reading the numbers honestly

- CertiK's own words: tunnel TPS "is not a measurement of Sui on-chain transaction capacity". The base chain saw 1,920
  transactions (960 shared opens and 960 shared closes, 8 tunnels each) for 7,680 tunnels and 15.24 billion off-chain transitions.
- The Sui team supplied the data and ran every scenario, on 128-vCPU AWS machines, with a coordinator (an "authority" / "referee")
  as the counterparty. About 79% of the transactions were simple payments.
- Peak 1-second window 40.68M; best 60-second average 40.3M; worst 60-second average 1.2M. Whole-campaign average roughly 22.7M
  (our arithmetic from the report's inputs).
- CertiK recomputed counts from the ledger and checked every tunnel showed "VERIFIED". It did **not** re-execute signatures, and it
  did not establish final balances, latency percentiles or failure rates. Critics (CoinGeek, DailyCoin, AltcoinBuzz) point out live
  Sui runs near 100 tx/s and that the figure is off-chain activity. The report is dated 2026-10-14 (final v1).

### Is there public tooling? Partly.

1. **No official Mysten SDK, docs page, SIP or npm package** was found. The blog says only that Sui "provides the primitives so
   builders can design their own tunnels". The Sui docs index has no tunnel page.
2. **A public GitHub mirror of the framework exists:** `github.com/ioannischtz/dopamint-arena` (a personal account, Apache-2.0
   per the GitHub API, created 2026-06-27, last pushed 2026-06-30, default branch `dev-raid`). Its own notes say the `sui_tunnel/`
   (Move) and `sui-tunnel-ts/` (TypeScript SDK) folders are "upstream MystenLabs code"; the README links
   `MystenLabs/sui-tunnel`, which returns 404 (private or absent). It also has a Rust relay server, the arena game front end, about 25
   example contracts and a guide, `docs/guide/adding-a-tunnel-game.md`. **It may be public by accident. Treat it as unofficial,
   confirm the licence with Mysten before depending on it, and never run its code with real keys or funds.**
3. **A mainnet package from the Basecamp run:** `arena_tunnel` at
   `0x9498606724aa4c03dd0e50ce508b3f5555c4915d3f8d0d4525c0f98dd1737eb1` (published 2026-10-02, publish tx
   `4cw8ufs5Cgvb849NnQpUbFpqm3GPXBqBV8qusaEQy8yB`), plus the `mtps` token package
   `0xcb913929a95bc74d47c7d943730113bc19be32210374bc863729e4929b3eedcd`. Both are version 1, on mainnet chain
   `4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S`. **No source is public** for it; it is a newer design than the mirror.
   Whether it is safe or meant to be called by third parties is unknown.
4. Related but different: `MystenLabs/sui-move-bootcamp` module R7 (a toy co-signed state channel), and
   `MystenLabs/confidential-transfers` `apps/payment-channel` (a one-way payment channel). Neither is the tunnel product.
5. The builder looks like **Dopamint / CommandOSS Labs** (ticket prefix `DOP-`, an explorer at `tps.dopamint.fun`, strings in
   the package). That is an inference, not a statement from any source.

### How the framework works (from the mirror's `tunnel.move`; the mainnet version differs)

- `Tunnel<T>` shared object, any coin type. Two parties, each with address, public key and signature scheme (ed25519, secp256k1 or
  BLS). State commitment is a 32-byte hash, a nonce, and each side's balance.
- **Open:** `create_and_fund` (both sides in one transaction) or `create` plus `deposit`. A `timeout_ms` (the challenge window)
  and a `penalty_amount` are chosen at creation.
- **Off-chain:** each update is signed by both parties over the hash and a strictly increasing nonce.
- **Close:** `close_cooperative` (both signatures), `close_cooperative_with_root` (also anchors a Merkle root of the transcript).
  Anyone can submit the cooperative close, so a backend can.
- **Dispute:** `raise_dispute`, the other side `resolve_dispute` with a newer co-signed state, otherwise
  `force_close_after_timeout`. Latest co-signed nonce wins, with a penalty for the non-responder. A referee key option exists
  (`set_referee`, `resolve_dispute_external`).
- The mainnet `arena_tunnel` adds: more than two seats, a referee that can settle or void, a recovery path, and Nitro-enclave
  attestation evidence. Its default dispute window constant looks like 3 hours (inferred from the bytecode).
- The Arena demo deliberately does not make the game server a party: both seats are the same user's ephemeral keys, and the server
  only registers, relays and settles.

### Verdict for WHITEOUT

- A single-player-versus-AI fight has no hidden or hostile counterparty state. A channel is **not required for it to be
  verifiable**: record seed plus inputs, re-simulate on the server, write one receipt. A tunnel adds real value only for
  PvP, wagers, escrowed rewards, or streaming small rewards during play.
- We can still honestly use tunnels as the **session and settlement layer**: open a session per patrol (player key plus the game's
  server key, both signing each batch of results), stream signed fight batches, close cooperatively with a Merkle root of the
  action log, and keep the dispute path for cheating or a vanished party. That is a real tunnel, on Sui, used in a game.
- Realistic route in order: (1) read the mirror and its guide; (2) deploy `sui_tunnel` ourselves on **testnet** (never reuse the
  mainnet `arena_tunnel` blindly); (3) use the TypeScript SDK or our own thin client; (4) ask Mysten and Dopamint for access, the
  licence, and the official docs. A first tunnel-backed fight on testnet is a few days of work, but the contract's dispute logic
  is the risky part and needs review before it ever holds real money.
- Claim carefully. We **can** say "built on Sui tunnels" once it genuinely runs (cite the testnet transactions). We cannot say
  anything about 40 million TPS. Don't copy the Dopamint contract into a money-holding game unaudited; CertiK audited
  throughput, not contract security.
- People to ask: Mysten Labs developer relations (Sui Discord developer channels, X), the quoted Mysten staff (Kostas Chalkias,
  Adeniyi Abiodun), and the Dopamint / CommandOSS team.

## 2. Other Sui building blocks (all verified from docs unless marked)

### Recommended architecture that works with or without tunnels

1. The client plays the fight and records `seed`, a fixed-tick input/command log, and the result. The simulation must be
   integer or fixed-point with a seeded random generator and no wall-clock input. **Floating-point determinism across browsers
   and Node is the main risk** (our sim is currently floating-point TypeScript).
2. At fight end the client sends the log to a Node server, which re-simulates headless with the same TypeScript sim and rejects any
   log whose result differs from the claim, or that is not legal (rate-limited inputs, valid tick count, valid loadout).
3. The server signs the result with a long-lived Ed25519 key. A Move `GameConfig` registers the key. Stronger: run the same
   re-simulator inside a Nautilus enclave.
4. The log is stored on Walrus; a Move call writes a `RunReceipt` object (player, seed, result, blob id, signature) after
   `verify_signature`. The server or a sponsor pays gas.
5. Identity by zkLogin or Enoki. A tunnel can replace steps 4 to 5 as the settlement layer.

### Pieces

- **Walrus** (storage for replay logs): `@mysten/walrus` 2.0.5 (published 2026-12-08), `writeBlob` and `readBlob`. Testnet has a
  free public publisher but can be wiped; **mainnet has no public publisher** (run an authenticated one or use the SDK or relay,
  paid in WAL plus SUI gas). Cost is about $0.023 per GB per month, with a roughly 64 MB billed floor per blob; batch small replays
  with "quilts". A receipt can hold the blob id as a `u256`; blob ids are content-addressed, so the receipt binds the log.
- **Nautilus** (verifiable off-chain compute in an AWS Nitro enclave): an enclave can re-simulate a fight and sign an attestation
  that a Move contract verifies (`enclave::verify_signature`). The server is Rust; our TypeScript sim needs a Rust port, the
  community `nautilus-ts`, or Marlin Oyster. Not feature complete, not audited; every restart makes a new key; **mainnet
  availability unconfirmed** (ask Mysten). Setup walkthroughs are testnet and need AWS.
- **Seal** (threshold encryption): not needed for a public replay log.
- **Sponsored transactions**: backend can sponsor a player's gas (Enoki, Shinami or the incubating `@mysten-incubation/sponsor`).
  The gasless stablecoin feature does not cover a receipt mint.
- **zkLogin**: a per-user salt plus the issuer decides the address (lose the salt, lose the address). Mysten's public prover is
  for testnet and devnet only; **production needs Enoki or a self-hosted prover**. Don't log the JWT; pass `iss` exactly as in the
  JWT. A backend counterparty does not itself need zkLogin.
- **Reading chain data:** the old JSON-RPC is deprecated and fails ("Method not found"). Use GraphQL
  (`https://graphql.mainnet.sui.io/graphql`) or gRPC.

## 3. TradePort and the Mystic Yetis

### TradePort

- **Data API:** GraphQL `https://api.indexer.xyz/graphql`, headers `x-api-key` and `x-api-user`.
- **Trading SDK:** `@tradeport/sui-trading-sdk` 0.7.8 (2026-08-25). Methods include `buyListings({listingIds, walletAddress})`,
  `listNfts`, `unlistListings`, bid and collection-bid functions, `transferNfts`, `claimNfts`. Buy flow: find a `listing.id`
  from the Data API, call `buyListings`, sign and execute the returned transaction. A server-held wallet works and it is a normal
  Sui transaction.
- **API key:** only through a request form (Asana) and the #support channel in TradePort's Discord. Approval time, rate limits and
  price are not stated. **Request it now; it gates the mainnet stage.**
- **"Pools":** only bid pools were found in the docs; the NFT AMM / liquid pool mentioned in the owner's research was not
  confirmed. Buying a listing directly is what the docs support.
- Floor and listing data for the collection was not checked.

### Mystic Yeti collection (queried live on mainnet)

- Package `0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee`; type
  `...::mystic_yeti::MysticYeti` with `name`, `number`, `image_url` and `attributes` (an on-chain map of traits).
- **Exactly 5,555 objects, numbered 1 to 5,555**, listed through GraphQL in about 90 seconds (112 pages of 50).
- Traits on chain: Accessories, Background, Background Accessory, Eyes, Face Pads, Fur, Head Gear, Mouth, plus a rarity tier:
  Tier 1 has 2,127; Tier 2 has 1,875; Tier 3 has 1,000; Tier 4 has 346.
- **207 objects have empty attributes** (likely unrevealed or special; the module has reveal data to check), and 54 have only a name
  plus tier (likely 1-of-1s such as "Bubble Yeti").
- All 5,555 sit inside kiosks, so the object owner is a kiosk. Finding a wallet's Yetis means resolving kiosk ownership, or
  using the TradePort Data API or the Kiosk SDK. Not tested yet.
- GraphQL keeps live object queries for only about an hour; snapshot the 5,555 traits once to a JSON file in the repo for the
  power-up table.

## 4. What blocks us, and who to ask

| Blocker | Ask |
|---|---|
| Official tunnel docs, licence and access to `sui-tunnel` | Mysten Labs dev relations (Sui Discord, X); the Dopamint / CommandOSS team |
| Whether Nautilus runs on mainnet | Sui Discord (Nautilus channel) |
| TradePort API key | The Asana request form; TradePort Discord #support |
| Walrus on mainnet needs a funded publisher | Plan WAL and SUI budget; use testnet while building |
| zkLogin in production | Enoki account or a self-hosted prover |
| Deterministic simulation across browser and Node | Our own tests: same seed and log must give the same state hash |

## 5. Sources

- CertiK analysis report: https://www.certik.com/assets/sui-performance-analysis-report.pdf
- Sui blog, Oct 7 2026: https://www.sui.io/blog/sui-sets-record-for-highest-verified-throughput-settled-to-a-blockchain
- Sui blog, Jul 4 2026: https://www.sui.io/blog/sui-processes-over-6-million-transactions-per-second-in-ai-agent-livestream-experiment
- HackerNoon: https://hackernoon.com/sui-hits-406-million-tps-live-in-singapore-with-certik-as-the-referee
- Criticism: https://coingeek.com/agents-dont-need-a-headline-they-need-a-ledger/ and https://dailycoin.com/suis-40m-tps-demo-comes-with-an-off-chain-caveat/ and https://www.altcoinbuzz.io/sui-s-40-6m-tps-record-meets-reality-as-live-throughput-sits-near-100
- Public tunnel mirror (unofficial): https://github.com/ioannischtz/dopamint-arena
- Toy channel: https://github.com/MystenLabs/sui-move-bootcamp (module R7)
- Walrus: https://docs.wal.app/llms.txt and https://sdk.mystenlabs.com/walrus
- Nautilus: https://docs.sui.io/sui-stack/nautilus/nautilus-design and https://github.com/MystenLabs/nautilus
- Sponsored transactions: https://docs.sui.io/develop/transaction-payment/sponsor-txn
- zkLogin: https://docs.sui.io/onchain-finance/asset-custody/wallets/zk-login-wallets
- TradePort docs: https://www.tradeport.xyz/docs
- Sui GraphQL (mainnet): https://graphql.mainnet.sui.io/graphql

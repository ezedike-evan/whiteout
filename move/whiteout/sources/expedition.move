/// The player's record. Lofi and Jarvis are objects the player owns, and their numbers only move when a fight has been
/// checked: a server replays the fight from the player's inputs (the game's sim is deterministic) and signs the result;
/// this module accepts it once. They cannot be traded, so a record cannot be bought.
///
/// Lofi also carries the player's save (their base), so it follows them to another device. The save is the player's own
/// data and is not checked.
module whiteout::expedition;

use sui::bcs;
use sui::ed25519;
use sui::event;
use sui::table::{Self, Table};

const MAX_SAVE: u64 = 2048;

const ENotVerified: u64 = 0;
const EAlreadyRecorded: u64 = 1;
const EAlreadyStarted: u64 = 2;
const ESaveTooBig: u64 = 3;

/// Who may sign results, and every run already counted.
public struct Records has key {
    id: UID,
    /// Ed25519 public key of the server that replays fights.
    verifier: vector<u8>,
    /// Starts every signed message, so a signature for one deployment is worth nothing on another.
    domain: vector<u8>,
    started: Table<address, bool>,
    runs: Table<vector<u8>, bool>,
}

public struct RecordsCap has key, store {
    id: UID,
}

public struct Lofi has key {
    id: UID,
    runs: u64,
    wins: u64,
    kills: u64,
    best_tier: u8,
    loot: u64,
    save: vector<u8>,
}

public struct Jarvis has key {
    id: UID,
    fights: u64,
    xp: u64,
    rank: u64,
}

public struct RunRecorded has copy, drop {
    player: address,
    run_hash: vector<u8>,
    tier: u8,
    won: bool,
    kills: u64,
    loot: u64,
    seconds: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Records {
        id: object::new(ctx),
        verifier: vector[],
        domain: vector[],
        started: table::new(ctx),
        runs: table::new(ctx),
    });
    transfer::public_transfer(RecordsCap { id: object::new(ctx) }, ctx.sender());
}

public fun set_verifier(_: &RecordsCap, records: &mut Records, key: vector<u8>, domain: vector<u8>) {
    records.verifier = key;
    records.domain = domain;
}

/// A player's first checked fight: creates their Lofi and Jarvis and counts the run.
entry fun record_first_run(
    records: &mut Records,
    run_hash: vector<u8>,
    tier: u8,
    won: bool,
    kills: u64,
    loot: u64,
    seconds: u64,
    signature: vector<u8>,
    save: vector<u8>,
    ctx: &mut TxContext,
) {
    let player = ctx.sender();
    assert!(!records.started.contains(player), EAlreadyStarted);
    records.started.add(player, true);
    let mut lofi = Lofi { id: object::new(ctx), runs: 0, wins: 0, kills: 0, best_tier: 0, loot: 0, save: vector[] };
    let mut jarvis = Jarvis { id: object::new(ctx), fights: 0, xp: 0, rank: 1 };
    record_run(records, &mut lofi, &mut jarvis, run_hash, tier, won, kills, loot, seconds, signature, save, ctx);
    transfer::transfer(lofi, player);
    transfer::transfer(jarvis, player);
}

/// Count a checked fight on the player's Lofi and Jarvis.
entry fun record_run(
    records: &mut Records,
    lofi: &mut Lofi,
    jarvis: &mut Jarvis,
    run_hash: vector<u8>,
    tier: u8,
    won: bool,
    kills: u64,
    loot: u64,
    seconds: u64,
    signature: vector<u8>,
    save: vector<u8>,
    ctx: &mut TxContext,
) {
    let player = ctx.sender();
    let mut message = bcs::to_bytes(&records.domain);
    message.append(bcs::to_bytes(&player));
    message.append(bcs::to_bytes(&run_hash));
    message.append(bcs::to_bytes(&tier));
    message.append(bcs::to_bytes(&won));
    message.append(bcs::to_bytes(&kills));
    message.append(bcs::to_bytes(&loot));
    message.append(bcs::to_bytes(&seconds));
    assert!(ed25519::ed25519_verify(&signature, &records.verifier, &message), ENotVerified);
    assert!(!records.runs.contains(run_hash), EAlreadyRecorded);
    records.runs.add(run_hash, true);

    lofi.runs = lofi.runs + 1;
    lofi.kills = lofi.kills + kills;
    lofi.loot = lofi.loot + loot;
    if (won) {
        lofi.wins = lofi.wins + 1;
        if (tier > lofi.best_tier) lofi.best_tier = tier;
    };
    jarvis.fights = jarvis.fights + 1;
    jarvis.xp = jarvis.xp + kills + if (won) (tier as u64) * 10 else 0;
    jarvis.rank = 1 + jarvis.xp / 100;
    set_save(lofi, save);
    event::emit(RunRecorded { player, run_hash, tier, won, kills, loot, seconds });
}

/// Back up the base without recording a fight.
public fun set_save(lofi: &mut Lofi, save: vector<u8>) {
    assert!(save.length() <= MAX_SAVE, ESaveTooBig);
    lofi.save = save;
}

public fun stats(l: &Lofi): (u64, u64, u64, u8, u64) { (l.runs, l.wins, l.kills, l.best_tier, l.loot) }

public fun jarvis_stats(j: &Jarvis): (u64, u64, u64) { (j.fights, j.xp, j.rank) }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(ctx);
}

/// Player names. A player is shown by name, never by address. One name per account, unique whatever
/// its capitals, and it can be changed once every 30 days (the chain's clock enforces the wait, so the
/// fee wallet cannot be made to pay for endless renames).
module whiteout_names::names;

use std::string::String;
use sui::clock::Clock;
use sui::table::{Self, Table};

const COOLDOWN_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const MIN_LEN: u64 = 3;
const MAX_LEN: u64 = 16;

const EBadName: u64 = 1;
const ETaken: u64 = 2;
const ETooSoon: u64 = 3;
const EHasName: u64 = 4;
const ENotNew: u64 = 5;

/// Who holds what. Shared, one per publication.
public struct Registry has key {
    id: UID,
    /// Lowercase name to its holder.
    taken: Table<String, address>,
    /// Accounts that already have their Profile.
    named: Table<address, bool>,
}

/// An account's name. No `store`: it cannot be given or sold.
public struct Profile has key {
    id: UID,
    name: String,
    changed_ms: u64,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Registry { id: object::new(ctx), taken: table::new(ctx), named: table::new(ctx) });
}

/// An account's first name.
public fun claim(reg: &mut Registry, name: vector<u8>, clock: &Clock, ctx: &mut TxContext) {
    let owner = ctx.sender();
    assert!(!reg.named.contains(owner), EHasName);
    let key = key_of(&name);
    assert!(!reg.taken.contains(key), ETaken);
    reg.taken.add(key, owner);
    reg.named.add(owner, true);
    transfer::transfer(Profile { id: object::new(ctx), name: name.to_string(), changed_ms: clock.timestamp_ms() }, owner);
}

/// A new name, 30 days or more after the last one. The old name is free again.
public fun rename(reg: &mut Registry, profile: &mut Profile, name: vector<u8>, clock: &Clock, ctx: &TxContext) {
    let now = clock.timestamp_ms();
    assert!(now >= profile.changed_ms + COOLDOWN_MS, ETooSoon);
    let key = key_of(&name);
    let text = name.to_string();
    assert!(text != profile.name, ENotNew);
    let old = key_of(profile.name.as_bytes());
    if (key != old) {
        assert!(!reg.taken.contains(key), ETaken);
        reg.taken.remove(old);
        reg.taken.add(key, ctx.sender());
    };
    profile.name = text;
    profile.changed_ms = now;
}

/// The name in lowercase, after checking it: 3 to 16 of a-z, A-Z, 0-9 and _, and not one of the game's own.
fun key_of(name: &vector<u8>): String {
    let n = name.length();
    assert!(n >= MIN_LEN && n <= MAX_LEN, EBadName);
    let mut low = vector<u8>[];
    let mut i = 0;
    while (i < n) {
        let c = name[i];
        let upper = c >= 65 && c <= 90;
        assert!(upper || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 95, EBadName);
        low.push_back(if (upper) c + 32 else c);
        i = i + 1;
    };
    let reserved = vector[b"lofi", b"rimejaw", b"jarvis", b"whiteout", b"admin"];
    assert!(!reserved.contains(&low), EBadName);
    low.to_string()
}

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }

#[test_only]
public fun name(p: &Profile): String { p.name }

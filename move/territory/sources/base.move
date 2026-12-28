/// The server's settings and each player's Base: resources, troops at home, timed training and the region label.
/// A Base is shared so that clanmates and returning troops can arrive while the owner is away; only its owner can
/// spend from it.
module whiteout_territory::base;

use std::string::String;
use sui::bcs;
use sui::clock::Clock;
use sui::ed25519;
use sui::event;
use sui::table::{Self, Table};
use sui::vec_map::{Self, VecMap};
use whiteout_territory::troops;

/// 0 gold, 1 cash, 2 gems, 3 water, 4 lumber, 5 sand, then 16 and up for the rest. A new resource only needs a new number.
const GOLD: u8 = 0;
const CASH: u8 = 1;
const MAX_BATCH: u64 = 1000;
const MAX_REGION: u64 = 64;

const EHasBase: u64 = 0;
const ENotOwner: u64 = 1;
const EBusy: u64 = 2;
const ENotTraining: u64 = 3;
const ENotReady: u64 = 4;
const EPoor: u64 = 5;
const EBadBatch: u64 = 6;
const ENotVerified: u64 = 7;
const EAlreadyCredited: u64 = 8;
const ERegionTooLong: u64 = 9;

/// What one unit of a kind costs.
public struct Unit has copy, drop, store {
    gold: u64,
    cash: u64,
    ms: u64,
}

public struct Config has key {
    id: UID,
    /// Ed25519 public key of the server that replays fights, and the prefix of everything it signs here.
    verifier: vector<u8>,
    domain: vector<u8>,
    units: vector<Unit>,
    start_archers: u64,
    start_gold: u64,
    bases: Table<address, ID>,
    runs: Table<vector<u8>, bool>,
}

public struct AdminCap has key, store {
    id: UID,
}

public struct Training has copy, drop, store {
    kind: u8,
    count: u64,
    ready_at: u64,
}

public struct Base has key {
    id: UID,
    owner: address,
    clan: Option<ID>,
    region: String,
    resources: VecMap<u8, u64>,
    training: Option<Training>,
}

public struct BaseCreated has copy, drop {
    base: ID,
    owner: address,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Config {
        id: object::new(ctx),
        verifier: vector[],
        domain: vector[],
        units: default_units(),
        start_archers: 30,
        start_gold: 100,
        bases: table::new(ctx),
        runs: table::new(ctx),
    });
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

/// Times are per unit: ten archers take three minutes. Warriors by kind; every worker kind costs the same until tuned.
fun default_units(): vector<Unit> {
    let warriors = vector[
        Unit { gold: 6, cash: 0, ms: 18_000 }, // archer
        Unit { gold: 8, cash: 0, ms: 24_000 }, // shieldbearer
        Unit { gold: 20, cash: 5, ms: 60_000 }, // brute
        Unit { gold: 14, cash: 0, ms: 40_000 }, // crossbowman
        Unit { gold: 12, cash: 2, ms: 36_000 }, // sled rider
        Unit { gold: 10, cash: 0, ms: 30_000 }, // medic
        Unit { gold: 18, cash: 4, ms: 50_000 }, // siege engineer
        Unit { gold: 9, cash: 0, ms: 28_000 }, // harpooner
        Unit { gold: 15, cash: 3, ms: 45_000 }, // sapper
        Unit { gold: 8, cash: 0, ms: 24_000 }, // ranger
        Unit { gold: 25, cash: 8, ms: 70_000 }, // standard bearer
        Unit { gold: 10, cash: 2, ms: 30_000 }, // scout
        Unit { gold: 50, cash: 20, ms: 120_000 }, // yeti guard
    ];
    vector::tabulate!(troops::worker_end() as u64, |k| {
        if (k < warriors.length()) warriors[k] else Unit { gold: 5, cash: 0, ms: 12_000 }
    })
}

public fun set_verifier(_: &AdminCap, config: &mut Config, key: vector<u8>, domain: vector<u8>) {
    config.verifier = key;
    config.domain = domain;
}

public fun set_unit(_: &AdminCap, config: &mut Config, kind: u8, gold: u64, cash: u64, ms: u64) {
    *&mut config.units[kind as u64] = Unit { gold, cash, ms };
}

public fun set_start(_: &AdminCap, config: &mut Config, archers: u64, gold: u64) {
    config.start_archers = archers;
    config.start_gold = gold;
}

/// One Base per address.
public fun create(config: &mut Config, region: String, ctx: &mut TxContext) {
    let owner = ctx.sender();
    assert!(!config.bases.contains(owner), EHasBase);
    assert!(region.length() <= MAX_REGION, ERegionTooLong);
    let mut base = Base { id: object::new(ctx), owner, clan: option::none(), region, resources: vec_map::empty(), training: option::none() };
    troops::add(&mut base.id, 0, config.start_archers, ctx);
    add_resource(&mut base, GOLD, config.start_gold);
    config.bases.add(owner, object::id(&base));
    event::emit(BaseCreated { base: object::id(&base), owner });
    transfer::share_object(base);
}

public fun set_region(base: &mut Base, region: String, ctx: &TxContext) {
    assert_owner(base, ctx);
    assert!(region.length() <= MAX_REGION, ERegionTooLong);
    base.region = region;
}

/// Pay now, collect when the clock says. One batch at a time.
public fun start_training(config: &Config, base: &mut Base, kind: u8, count: u64, clock: &Clock, ctx: &TxContext) {
    assert_owner(base, ctx);
    assert!(base.training.is_none(), EBusy);
    assert!(count > 0 && count <= MAX_BATCH && troops::is_valid(kind), EBadBatch);
    let unit = config.units[kind as u64];
    spend(base, GOLD, unit.gold * count);
    spend(base, CASH, unit.cash * count);
    base.training = option::some(Training { kind, count, ready_at: clock.timestamp_ms() + unit.ms * count });
}

/// The finished batch becomes troops.
public fun collect(base: &mut Base, clock: &Clock, ctx: &mut TxContext) {
    assert_owner(base, ctx);
    collect_for(base, clock, ctx);
}

/// The caller has checked who is asking.
public(package) fun collect_for(base: &mut Base, clock: &Clock, ctx: &mut TxContext) {
    assert!(base.training.is_some(), ENotTraining);
    let Training { kind, count, ready_at } = base.training.extract();
    assert!(clock.timestamp_ms() >= ready_at, ENotReady);
    troops::add(&mut base.id, kind, count, ctx);
}

/// Loot from a cave fight the server replayed. `amounts` is by resource number; each run counts once.
public fun credit(config: &mut Config, base: &mut Base, run_hash: vector<u8>, amounts: vector<u64>, signature: vector<u8>, ctx: &TxContext) {
    assert_owner(base, ctx);
    let mut message = bcs::to_bytes(&config.domain);
    message.append(bcs::to_bytes(&b"credit"));
    message.append(bcs::to_bytes(&base.owner));
    message.append(bcs::to_bytes(&run_hash));
    message.append(bcs::to_bytes(&amounts));
    verify(config, &message, &signature);
    assert!(!config.runs.contains(run_hash), EAlreadyCredited);
    config.runs.add(run_hash, true);
    amounts.length().do!(|i| add_resource(base, i as u8, amounts[i]));
}

public(package) fun verify(config: &Config, message: &vector<u8>, signature: &vector<u8>) {
    assert!(ed25519::ed25519_verify(signature, &config.verifier, message), ENotVerified);
}

public(package) fun domain(config: &Config): vector<u8> { config.domain }

public(package) fun spend_resource(base: &mut Base, kind: u8, amount: u64) { spend(base, kind, amount); }

public(package) fun add_resource(base: &mut Base, kind: u8, amount: u64) {
    if (amount == 0) return;
    if (base.resources.contains(&kind)) {
        let have = base.resources.get_mut(&kind);
        *have = *have + amount;
    } else base.resources.insert(kind, amount);
}

fun spend(base: &mut Base, kind: u8, amount: u64) {
    if (amount == 0) return;
    assert!(resource(base, kind) >= amount, EPoor);
    let have = base.resources.get_mut(&kind);
    *have = *have - amount;
}

public(package) fun uid_mut(base: &mut Base): &mut UID { &mut base.id }

public(package) fun set_clan(base: &mut Base, clan: Option<ID>) { base.clan = clan; }

public(package) fun assert_owner(base: &Base, ctx: &TxContext) {
    assert!(base.owner == ctx.sender(), ENotOwner);
}

/// The Base an address has, if any.
public fun base_of(config: &Config, who: address): Option<ID> {
    if (config.bases.contains(who)) option::some(config.bases[who]) else option::none()
}

public fun owner(base: &Base): address { base.owner }

public fun clan(base: &Base): Option<ID> { base.clan }

public fun resource(base: &Base, kind: u8): u64 {
    if (base.resources.contains(&kind)) *base.resources.get(&kind) else 0
}

public fun troops_home(base: &Base): vector<u64> { troops::all(&base.id) }

/// How many workers of a role are at home, for the place kind 0 (the first kind), tests only.
#[test_only]
public fun workers_home(base: &Base, role: u8): u64 { troops::count(&base.id, troops::worker(0, role)) }

#[test_only]
public fun credit_for_testing(base: &mut Base, kind: u8, amount: u64) { add_resource(base, kind, amount); }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx); }

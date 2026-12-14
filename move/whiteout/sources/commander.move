/// Yeti Commanders: the characters a WHITEOUT player owns. A Commander has a number and one of four powers that the
/// game applies to the player's archers, loot or soldiers. At most 5,555 will ever exist.
///
/// Two ways in:
///  - `recruit`: the player mints one for themselves. Only works while the admin has opened free recruiting (test
///    networks); it is closed when the package is published, so publishing to mainnet does not give any away.
///  - `recruit_paid`: the holder of the MinterCap (the checkout server) mints one to a buyer. Each payment has an order
///    id that can be used once, so a payment provider sending its notice twice cannot mint twice.
module whiteout::commander;

use sui::event;
use sui::package;
use sui::random::{Self, Random};
use sui::table::{Self, Table};

/// No more Commanders than this, ever.
const MAX_SUPPLY: u64 = 5555;
/// Marksman, Quickdraw, Quartermaster, Medic.
const POWERS: u8 = 4;

const ESoldOut: u64 = 0;
const EClosed: u64 = 1;
const EAlreadyRecruited: u64 = 2;
const EOrderUsed: u64 = 3;

public struct COMMANDER has drop {}

public struct Commander has key, store {
    id: UID,
    number: u64,
    power: u8,
}

/// The one shared record of how many exist and who has taken their free one.
public struct Collection has key {
    id: UID,
    minted: u64,
    free_recruiting: bool,
    recruited: Table<address, bool>,
    orders: Table<vector<u8>, bool>,
}

public struct AdminCap has key, store {
    id: UID,
}

/// Allows paid minting and nothing else.
public struct MinterCap has key, store {
    id: UID,
}

public struct Recruited has copy, drop {
    commander: ID,
    number: u64,
    power: u8,
    owner: address,
}

// How a Commander looks in wallets and explorers (its Display) is set by tools/sui-publish.mjs with the Publisher.
fun init(otw: COMMANDER, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    transfer::public_transfer(publisher, ctx.sender());
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    transfer::public_transfer(MinterCap { id: object::new(ctx) }, ctx.sender());
    transfer::share_object(Collection {
        id: object::new(ctx),
        minted: 0,
        free_recruiting: false,
        recruited: table::new(ctx),
        orders: table::new(ctx),
    });
}

/// Open or close free recruiting.
public fun set_free_recruiting(_: &AdminCap, collection: &mut Collection, open: bool) {
    collection.free_recruiting = open;
}

/// Mint one Commander for yourself, once per address, while free recruiting is open. Its power is random.
/// `entry` (not `public`) so another contract cannot look at the power and abort until it likes it.
entry fun recruit(collection: &mut Collection, r: &Random, ctx: &mut TxContext) {
    assert!(collection.free_recruiting, EClosed);
    let owner = ctx.sender();
    assert!(!collection.recruited.contains(owner), EAlreadyRecruited);
    collection.recruited.add(owner, true);
    mint(collection, owner, r, ctx);
}

/// Mint a Commander to someone who paid for it. No limit per address; one mint per order id.
entry fun recruit_paid(_: &MinterCap, collection: &mut Collection, order: vector<u8>, owner: address, r: &Random, ctx: &mut TxContext) {
    assert!(!collection.orders.contains(order), EOrderUsed);
    collection.orders.add(order, true);
    mint(collection, owner, r, ctx);
}

fun mint(collection: &mut Collection, owner: address, r: &Random, ctx: &mut TxContext) {
    assert!(collection.minted < MAX_SUPPLY, ESoldOut);
    collection.minted = collection.minted + 1;
    let mut generator = random::new_generator(r, ctx);
    let commander = Commander {
        id: object::new(ctx),
        number: collection.minted,
        power: generator.generate_u8_in_range(0, POWERS - 1),
    };
    event::emit(Recruited {
        commander: object::id(&commander),
        number: commander.number,
        power: commander.power,
        owner,
    });
    transfer::public_transfer(commander, owner);
}

public fun number(c: &Commander): u64 { c.number }

public fun power(c: &Commander): u8 { c.power }

public fun minted(c: &Collection): u64 { c.minted }

public fun max_supply(): u64 { MAX_SUPPLY }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(COMMANDER {}, ctx);
}

#[test_only]
public fun set_minted_for_testing(collection: &mut Collection, n: u64) {
    collection.minted = n;
}

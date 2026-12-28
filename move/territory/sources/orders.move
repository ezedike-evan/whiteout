/// Standing orders: what a player lets Jarvis do while they are away. The player sets them and can end them at any time;
/// they name one agent, a number of warriors, how many must stay at home, and a day they run out. Under them the agent
/// can do three things and no more: send warriors from the player's base to a place the player already holds, collect a
/// finished training batch, and bring in what a place has gathered. All three end up with the player. It can never
/// attack, call warriors away from a wall, spend, or touch anybody else's base.
module whiteout_territory::orders;

use sui::clock::Clock;
use sui::event;
use sui::table::{Self, Table};
use whiteout_territory::base::{Self, AdminCap, Base};
use whiteout_territory::location::{Self, Location};

/// Orders last a month at most, so forgotten ones end by themselves.
const MAX_MS: u64 = 2_592_000_000;
/// How many of the last things done are kept for the player to read.
const KEPT: u64 = 8;

const ENoOrders: u64 = 200;
const ENotAgent: u64 = 201;
const EOver: u64 = 202;
const ETooMany: u64 = 203;
const EHomeTooThin: u64 = 204;
const EBadTime: u64 = 205;

/// Everyone's orders, by player.
public struct Book has key {
    id: UID,
    orders: Table<address, Orders>,
}

public struct Orders has copy, drop, store {
    agent: address,
    /// Warriors the agent may still send.
    left: u64,
    /// Warriors that must stay at home.
    keep: u64,
    expires_at: u64,
    done: vector<Deed>,
}

/// Something the agent did: warriors sent to a place.
public struct Deed has copy, drop, store {
    place: ID,
    warriors: u64,
    at: u64,
}

public struct OrdersGiven has copy, drop {
    player: address,
    agent: address,
    warriors: u64,
    keep: u64,
    expires_at: u64,
}

public struct OrdersEnded has copy, drop {
    player: address,
}

public struct Sent has copy, drop {
    player: address,
    place: ID,
    warriors: u64,
}

/// Once, after the upgrade that brought this module.
public fun open_book(_: &AdminCap, ctx: &mut TxContext) {
    transfer::share_object(Book { id: object::new(ctx), orders: table::new(ctx) });
}

/// Give orders, or replace the ones there are.
public fun give(book: &mut Book, home: &Base, agent: address, warriors: u64, keep: u64, expires_at: u64, clock: &Clock, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    let now = clock.timestamp_ms();
    assert!(expires_at > now && expires_at <= now + MAX_MS, EBadTime);
    let player = base::owner(home);
    let done = if (book.orders.contains(player)) book.orders.remove(player).done else vector[];
    book.orders.add(player, Orders { agent, left: warriors, keep, expires_at, done });
    event::emit(OrdersGiven { player, agent, warriors, keep, expires_at });
}

public fun end(book: &mut Book, ctx: &TxContext) {
    let player = ctx.sender();
    assert!(book.orders.contains(player), ENoOrders);
    book.orders.remove(player);
    event::emit(OrdersEnded { player });
}

/// The agent sends warriors from the player's base to a place the player holds.
public fun send(book: &mut Book, place: &mut Location, home: &mut Base, force: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    let player = base::owner(home);
    let orders = under(book, player, clock, ctx);
    let warriors = force.fold!(0, |a, b| a + b);
    assert!(warriors > 0 && warriors <= orders.left, ETooMany);
    orders.left = orders.left - warriors;
    let keep = orders.keep;
    if (orders.done.length() == KEPT) { orders.done.remove(0); };
    orders.done.push_back(Deed { place: object::id(place), warriors, at: clock.timestamp_ms() });
    location::reinforce_for(place, home, force, clock, ctx);
    assert!(base::troops_home(home).fold!(0, |a, b| a + b) >= keep, EHomeTooThin);
    event::emit(Sent { player, place: object::id(place), warriors });
}

/// The agent collects a finished batch for the player.
public fun collect(book: &mut Book, home: &mut Base, clock: &Clock, ctx: &mut TxContext) {
    under(book, base::owner(home), clock, ctx);
    base::collect_for(home, clock, ctx);
}

/// The agent brings in what a place of the player's has gathered.
public fun claim(book: &mut Book, place: &mut Location, home: &mut Base, clock: &Clock, ctx: &TxContext) {
    under(book, base::owner(home), clock, ctx);
    location::claim_for(place, home, clock);
}

/// The player's orders, if they are still good and were given to whoever is asking.
fun under(book: &mut Book, player: address, clock: &Clock, ctx: &TxContext): &mut Orders {
    assert!(book.orders.contains(player), ENoOrders);
    let orders = &mut book.orders[player];
    assert!(orders.agent == ctx.sender(), ENotAgent);
    assert!(clock.timestamp_ms() < orders.expires_at, EOver);
    orders
}

public fun of(book: &Book, player: address): Option<Orders> {
    if (book.orders.contains(player)) option::some(book.orders[player]) else option::none()
}

public fun left(orders: &Orders): u64 { orders.left }

public fun deeds(orders: &Orders): u64 { orders.done.length() }

#[test_only]
public fun open_book_for_testing(ctx: &mut TxContext) {
    transfer::share_object(Book { id: object::new(ctx), orders: table::new(ctx) });
}

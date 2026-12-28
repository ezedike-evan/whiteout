#[test_only]
module whiteout_territory::orders_tests;

use sui::clock::{Self, Clock};
use sui::test_scenario::{Self as ts, Scenario};
use whiteout_territory::base::{Self, AdminCap, Base, Config};
use whiteout_territory::location::{Self, Location};
use whiteout_territory::orders::{Self, Book};

const ADMIN: address = @0xA;
const ANN: address = @0x1;
const BEN: address = @0x2;
const JARVIS: address = @0x7;
const HOUR: u64 = 3_600_000;

fun force(archers: u64): vector<u64> { vector[archers, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }

/// Ann holds the waterfall with 10 archers and has 20 at home.
fun world(): (Scenario, Clock) {
    let mut s = ts::begin(ADMIN);
    base::init_for_testing(s.ctx());
    orders::open_book_for_testing(s.ctx());
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<AdminCap>();
    location::create(&cap, b"East Waterfall".to_string(), 3, 0, 100, 4, 10, s.ctx());
    s.return_to_sender(cap);
    let clock = clock::create_for_testing(s.ctx());
    s.next_tx(ANN);
    let mut config = s.take_shared<Config>();
    base::create(&mut config, b"Lagos, Nigeria".to_string(), s.ctx());
    ts::return_shared(config);
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared<Base>();
    location::march(&mut place, &mut home, force(10), &clock, s.ctx());
    location::settle_unheld_for_testing(&mut place, &mut home, true, force(0), &clock, s.ctx());
    ts::return_shared(place);
    ts::return_shared(home);
    (s, clock)
}

fun give(s: &mut Scenario, clock: &Clock, warriors: u64, keep: u64) {
    s.next_tx(ANN);
    let mut book = s.take_shared<Book>();
    let home = s.take_shared<Base>();
    orders::give(&mut book, &home, JARVIS, warriors, keep, clock.timestamp_ms() + 24 * HOUR, clock, s.ctx());
    ts::return_shared(book);
    ts::return_shared(home);
}

fun send(s: &mut Scenario, clock: &Clock, who: address, warriors: u64) {
    s.next_tx(who);
    let mut book = s.take_shared<Book>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared<Base>();
    orders::send(&mut book, &mut place, &mut home, force(warriors), clock, s.ctx());
    ts::return_shared(book);
    ts::return_shared(place);
    ts::return_shared(home);
}

fun done(s: Scenario, clock: Clock) {
    clock.destroy_for_testing();
    s.end();
}

#[test]
fun the_agent_sends_help_within_its_orders() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 12, 5);
    send(&mut s, &clock, JARVIS, 8);
    s.next_tx(ANN);
    let book = s.take_shared<Book>();
    let place = s.take_shared<Location>();
    let home = s.take_shared<Base>();
    let mine = orders::of(&book, ANN).destroy_some();
    assert!(mine.left() == 4 && mine.deeds() == 1);
    assert!(location::garrison(&place) == force(18));
    assert!(base::troops_home(&home) == force(12));
    ts::return_shared(book);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::ENoOrders)]
fun without_orders_the_agent_can_do_nothing() {
    let (mut s, clock) = world();
    send(&mut s, &clock, JARVIS, 1);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::ENotAgent)]
fun a_stranger_cannot_use_the_orders() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 12, 0);
    send(&mut s, &clock, BEN, 1);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::ETooMany)]
fun the_agent_cannot_send_more_than_allowed() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 12, 0);
    send(&mut s, &clock, JARVIS, 8);
    send(&mut s, &clock, JARVIS, 5);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::EHomeTooThin)]
fun the_agent_must_leave_the_guard_at_home() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 20, 15);
    send(&mut s, &clock, JARVIS, 6);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::EOver)]
fun orders_run_out() {
    let (mut s, mut clock) = world();
    give(&mut s, &clock, 12, 0);
    clock.increment_for_testing(24 * HOUR);
    send(&mut s, &clock, JARVIS, 1);
    done(s, clock);
}

#[test, expected_failure(abort_code = orders::ENoOrders)]
fun the_player_can_end_them() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 12, 0);
    s.next_tx(ANN);
    let mut book = s.take_shared<Book>();
    orders::end(&mut book, s.ctx());
    ts::return_shared(book);
    send(&mut s, &clock, JARVIS, 1);
    done(s, clock);
}

#[test, expected_failure(abort_code = base::ENotOwner)]
fun only_the_owner_gives_orders_for_a_base() {
    let (mut s, clock) = world();
    s.next_tx(BEN);
    let mut book = s.take_shared<Book>();
    let home = s.take_shared<Base>();
    orders::give(&mut book, &home, BEN, 30, 0, HOUR, &clock, s.ctx());
    abort 0
}

#[test, expected_failure(abort_code = orders::EBadTime)]
fun orders_last_a_month_at_most() {
    let (mut s, clock) = world();
    s.next_tx(ANN);
    let mut book = s.take_shared<Book>();
    let home = s.take_shared<Base>();
    orders::give(&mut book, &home, JARVIS, 1, 0, 31 * 24 * HOUR, &clock, s.ctx());
    abort 0
}

#[test, expected_failure(abort_code = location::ENotHolder)]
fun the_agent_cannot_send_to_a_place_the_player_does_not_hold() {
    let (mut s, clock) = world();
    give(&mut s, &clock, 12, 0);
    // Ann takes her whole garrison home, which gives the place up.
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared<Base>();
    location::withdraw(&mut place, &mut home, force(10), &clock, s.ctx());
    ts::return_shared(place);
    ts::return_shared(home);
    send(&mut s, &clock, JARVIS, 1);
    done(s, clock);
}

#[test]
fun the_agent_collects_training_and_goods_for_the_player() {
    let (mut s, mut clock) = world();
    give(&mut s, &clock, 0, 0);
    s.next_tx(ANN);
    let config = s.take_shared<Config>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared<Base>();
    base::credit_for_testing(&mut home, 0, 200);
    base::start_training(&config, &mut home, 16, 10, &clock, s.ctx());
    clock.increment_for_testing(HOUR);
    base::collect(&mut home, &clock, s.ctx());
    location::assign(&mut place, &mut home, 0, 10, &clock, s.ctx());
    base::start_training(&config, &mut home, 0, 5, &clock, s.ctx());
    ts::return_shared(config);
    ts::return_shared(place);
    ts::return_shared(home);
    clock.increment_for_testing(HOUR);
    s.next_tx(JARVIS);
    let mut book = s.take_shared<Book>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared<Base>();
    let before = base::resource(&home, 3);
    orders::collect(&mut book, &mut home, &clock, s.ctx());
    orders::claim(&mut book, &mut place, &mut home, &clock, s.ctx());
    assert!(base::troops_home(&home) == force(25));
    assert!(base::resource(&home, 3) > before);
    ts::return_shared(book);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

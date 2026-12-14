#[test_only]
module whiteout::commander_tests;

use sui::random::{Self, Random};
use sui::test_scenario::{Self as ts, Scenario};
use whiteout::commander::{Self, AdminCap, MinterCap, Collection, Commander};

const ADMIN: address = @0xA;
const PLAYER: address = @0xB;
const OTHER: address = @0xC;

/// Publish, create the chain's randomness, and (if `open`) open free recruiting.
fun setup(open: bool): Scenario {
    let mut s = ts::begin(@0x0);
    random::create_for_testing(s.ctx());
    s.next_tx(@0x0);
    let mut r = s.take_shared<Random>();
    r.update_randomness_state_for_testing(0, x"1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F", s.ctx());
    ts::return_shared(r);
    s.next_tx(ADMIN);
    commander::init_for_testing(s.ctx());
    s.next_tx(ADMIN);
    if (open) {
        let cap = s.take_from_sender<AdminCap>();
        let mut c = s.take_shared<Collection>();
        commander::set_free_recruiting(&cap, &mut c, true);
        ts::return_shared(c);
        s.return_to_sender(cap);
    };
    s
}

fun recruit_as(s: &mut Scenario, who: address) {
    s.next_tx(who);
    let mut c = s.take_shared<Collection>();
    let r = s.take_shared<Random>();
    commander::recruit(&mut c, &r, s.ctx());
    ts::return_shared(r);
    ts::return_shared(c);
}

#[test]
fun a_player_recruits_a_numbered_commander_with_a_power() {
    let mut s = setup(true);
    recruit_as(&mut s, PLAYER);
    recruit_as(&mut s, OTHER);
    s.next_tx(PLAYER);
    let mine = s.take_from_sender<Commander>();
    assert!(mine.number() == 1);
    assert!(mine.power() < 4);
    s.return_to_sender(mine);
    let c = s.take_shared<Collection>();
    assert!(c.minted() == 2);
    ts::return_shared(c);
    s.end();
}

#[test, expected_failure(abort_code = 1, location = whiteout::commander)]
fun free_recruiting_is_closed_until_the_admin_opens_it() {
    let mut s = setup(false);
    recruit_as(&mut s, PLAYER);
    s.end();
}

#[test, expected_failure(abort_code = 2, location = whiteout::commander)]
fun one_free_commander_per_address() {
    let mut s = setup(true);
    recruit_as(&mut s, PLAYER);
    recruit_as(&mut s, PLAYER);
    s.end();
}

#[test, expected_failure(abort_code = 0, location = whiteout::commander)]
fun nothing_beyond_5555() {
    let mut s = setup(true);
    s.next_tx(ADMIN);
    let mut c = s.take_shared<Collection>();
    commander::set_minted_for_testing(&mut c, commander::max_supply());
    ts::return_shared(c);
    recruit_as(&mut s, PLAYER);
    s.end();
}

fun buy(s: &mut Scenario, order: vector<u8>) {
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<MinterCap>();
    let mut c = s.take_shared<Collection>();
    let r = s.take_shared<Random>();
    commander::recruit_paid(&cap, &mut c, order, PLAYER, &r, s.ctx());
    ts::return_shared(r);
    ts::return_shared(c);
    s.return_to_sender(cap);
}

#[test]
fun a_buyer_is_minted_to_while_recruiting_is_closed() {
    let mut s = setup(false);
    buy(&mut s, b"order-1");
    buy(&mut s, b"order-2");
    s.next_tx(PLAYER);
    let c = s.take_shared<Collection>();
    assert!(c.minted() == 2);
    ts::return_shared(c);
    let one = s.take_from_sender<Commander>();
    s.return_to_sender(one);
    s.end();
}

#[test, expected_failure(abort_code = 3, location = whiteout::commander)]
fun one_order_mints_once() {
    let mut s = setup(false);
    buy(&mut s, b"order-1");
    buy(&mut s, b"order-1");
    s.end();
}

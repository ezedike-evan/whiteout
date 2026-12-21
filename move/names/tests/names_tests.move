#[test_only]
module whiteout_names::names_tests;

use sui::clock::{Self, Clock};
use sui::test_scenario::{Self as ts, Scenario};
use whiteout_names::names::{Self, Registry, Profile};

const A: address = @0xA;
const B: address = @0xB;
const DAY: u64 = 24 * 60 * 60 * 1000;

fun start(): (Scenario, Clock) {
    let mut s = ts::begin(A);
    names::init_for_testing(s.ctx());
    let clock = clock::create_for_testing(s.ctx());
    s.next_tx(A);
    (s, clock)
}

fun claim(s: &mut Scenario, clock: &Clock, who: address, name: vector<u8>) {
    s.next_tx(who);
    let mut reg = s.take_shared<Registry>();
    names::claim(&mut reg, name, clock, s.ctx());
    ts::return_shared(reg);
    s.next_tx(who);
}

fun rename(s: &mut Scenario, clock: &Clock, who: address, name: vector<u8>) {
    s.next_tx(who);
    let mut reg = s.take_shared<Registry>();
    let mut p = s.take_from_sender<Profile>();
    names::rename(&mut reg, &mut p, name, clock, s.ctx());
    assert!(p.name() == name.to_string());
    s.return_to_sender(p);
    ts::return_shared(reg);
    s.next_tx(who);
}

fun done(s: Scenario, clock: Clock) {
    clock.destroy_for_testing();
    s.end();
}

#[test]
fun a_name_is_claimed_changed_after_thirty_days_and_the_old_one_freed() {
    let (mut s, mut clock) = start();
    claim(&mut s, &clock, A, b"Frosty");
    clock.increment_for_testing(30 * DAY);
    rename(&mut s, &clock, A, b"Blizzard");
    claim(&mut s, &clock, B, b"frosty");
    done(s, clock);
}

#[test]
fun only_the_capitals_may_change_too() {
    let (mut s, mut clock) = start();
    claim(&mut s, &clock, A, b"frosty");
    clock.increment_for_testing(30 * DAY);
    rename(&mut s, &clock, A, b"Frosty");
    done(s, clock);
}

#[test, expected_failure(abort_code = 3, location = whiteout_names::names)]
fun a_second_change_inside_thirty_days_is_refused() {
    let (mut s, mut clock) = start();
    claim(&mut s, &clock, A, b"Frosty");
    clock.increment_for_testing(30 * DAY - 1);
    rename(&mut s, &clock, A, b"Blizzard");
    done(s, clock);
}

#[test, expected_failure(abort_code = 2, location = whiteout_names::names)]
fun a_taken_name_is_refused_whatever_its_capitals() {
    let (mut s, clock) = start();
    claim(&mut s, &clock, A, b"Frosty");
    claim(&mut s, &clock, B, b"FROSTY");
    done(s, clock);
}

#[test, expected_failure(abort_code = 4, location = whiteout_names::names)]
fun one_account_cannot_claim_twice() {
    let (mut s, clock) = start();
    claim(&mut s, &clock, A, b"Frosty");
    claim(&mut s, &clock, A, b"Second");
    done(s, clock);
}

#[test, expected_failure(abort_code = 1, location = whiteout_names::names)]
fun spaces_are_refused() {
    let (mut s, clock) = start();
    claim(&mut s, &clock, A, b"two words");
    done(s, clock);
}

#[test, expected_failure(abort_code = 1, location = whiteout_names::names)]
fun nobody_can_be_lofi() {
    let (mut s, clock) = start();
    claim(&mut s, &clock, A, b"LoFi");
    done(s, clock);
}

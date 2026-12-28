#[test_only]
module whiteout_territory::territory_tests;

use sui::clock::{Self, Clock};
use sui::test_scenario::{Self as ts, Scenario};
use whiteout_territory::base::{Self, AdminCap, Base, Config};
use whiteout_territory::clan::{Self, Clan};
use whiteout_territory::location::{Self, Location};

const ADMIN: address = @0xA;
const ANN: address = @0x1;
const BEN: address = @0x2;
const HOUR: u64 = 3_600_000;

/// Admin, a waterfall, and a Base each for Ann and Ben. Returns the base ids.
fun world(): (Scenario, Clock, ID, ID) {
    let mut s = ts::begin(ADMIN);
    base::init_for_testing(s.ctx());
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<AdminCap>();
    location::create(&cap, b"East Waterfall".to_string(), 3, 0, 100, 4, 10, s.ctx());
    s.return_to_sender(cap);
    let ann = new_base(&mut s, ANN);
    let ben = new_base(&mut s, BEN);
    let clock = clock::create_for_testing(s.ctx());
    s.next_tx(ANN);
    (s, clock, ann, ben)
}

fun new_base(s: &mut Scenario, who: address): ID {
    s.next_tx(who);
    let mut config = s.take_shared<Config>();
    base::create(&mut config, b"Lagos, Nigeria".to_string(), s.ctx());
    ts::return_shared(config);
    s.next_tx(who);
    ts::most_recent_id_shared<Base>().destroy_some()
}

fun done(s: Scenario, clock: Clock) {
    clock.destroy_for_testing();
    s.end();
}

/// Ann takes the empty waterfall with 10 archers, losing 2.
fun ann_takes(s: &mut Scenario, clock: &Clock, ann: ID) {
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], clock, s.ctx());
    location::settle_unheld_for_testing(&mut place, &mut home, true, vector[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], clock, s.ctx());
    ts::return_shared(place);
    ts::return_shared(home);
}

#[test]
fun a_new_base_has_starting_troops_and_gold() {
    let (mut s, clock, ann, _) = world();
    let home = s.take_shared_by_id<Base>(ann);
    assert!(base::troops_home(&home) == vector[30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::resource(&home, 0) == 100);
    ts::return_shared(home);
    done(s, clock);
}

#[test, expected_failure(abort_code = base::EHasBase)]
fun one_base_each() {
    let (mut s, _clock, _, _) = world();
    new_base(&mut s, ANN);
    abort 99
}

#[test]
fun training_pays_now_and_delivers_after_the_time() {
    let (mut s, mut clock, ann, _) = world();
    let config = s.take_shared<Config>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 0, 10, &clock, s.ctx());
    assert!(base::resource(&home, 0) == 40);
    clock.increment_for_testing(180_000);
    base::collect(&mut home, &clock, s.ctx());
    assert!(base::troops_home(&home) == vector[40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(config);
    ts::return_shared(home);
    done(s, clock);
}

#[test, expected_failure(abort_code = base::ENotReady)]
fun training_cannot_be_collected_early() {
    let (mut s, mut clock, ann, _) = world();
    let config = s.take_shared<Config>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 0, 10, &clock, s.ctx());
    clock.increment_for_testing(179_999);
    base::collect(&mut home, &clock, s.ctx());
    abort 99
}

#[test, expected_failure(abort_code = base::EPoor)]
fun training_needs_the_gold() {
    let (mut s, clock, ann, _) = world();
    let config = s.take_shared<Config>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 0, 17, &clock, s.ctx());
    abort 99
}

#[test, expected_failure(abort_code = base::ENotOwner)]
fun nobody_else_spends_from_a_base() {
    let (mut s, clock, ann, _) = world();
    s.next_tx(BEN);
    let config = s.take_shared<Config>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 0, 1, &clock, s.ctx());
    abort 99
}

#[test, expected_failure(abort_code = base::ENotVerified)]
fun loot_needs_the_server_signature() {
    let (mut s, _clock, ann, _) = world();
    let mut config = s.take_shared<Config>();
    let cap_holder = ADMIN;
    s.next_tx(cap_holder);
    let cap = s.take_from_sender<AdminCap>();
    base::set_verifier(&cap, &mut config, x"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", b"t");
    s.return_to_sender(cap);
    s.next_tx(ANN);
    let mut home = s.take_shared_by_id<Base>(ann);
    base::credit(&mut config, &mut home, b"run", vector[999], vector::tabulate!(64, |_| 0), s.ctx());
    abort 99
}

#[test]
fun taking_an_empty_place_leaves_the_survivors_there() {
    let (mut s, clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(ANN);
    let place = s.take_shared<Location>();
    let home = s.take_shared_by_id<Base>(ann);
    assert!(location::holder(&place) == option::some(ANN));
    assert!(location::garrison(&place) == vector[8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::troops_home(&home) == vector[20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

#[test]
fun workers_gather_by_the_clock_and_stop_after_a_day() {
    let (mut s, mut clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(ANN);
    let config = s.take_shared<Config>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 16, 5, &clock, s.ctx());
    clock.increment_for_testing(60_000);
    base::collect(&mut home, &clock, s.ctx());
    location::assign(&mut place, &mut home, 0, 5, &clock, s.ctx());
    assert!(location::pending(&place, &clock) <= 1);
    location::claim(&mut place, &mut home, &clock, s.ctx());
    let before = base::resource(&home, 3);
    clock.increment_for_testing(2 * HOUR);
    location::claim(&mut place, &mut home, &clock, s.ctx());
    assert!(base::resource(&home, 3) - before == 100);
    clock.increment_for_testing(100 * HOUR);
    assert!(location::pending(&place, &clock) == 5 * 10 * 24);
    ts::return_shared(config);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

#[test]
fun winning_a_held_place_kills_defenders_and_sends_the_rest_home() {
    let (mut s, clock, ann, ben) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(BEN);
    let mut place = s.take_shared<Location>();
    let mut theirs = s.take_shared_by_id<Base>(ann);
    let mut home = s.take_shared_by_id<Base>(ben);
    location::march(&mut place, &mut home, vector[25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    location::settle_held_for_testing(&mut place, &mut home, &mut theirs, true, vector[5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], vector[6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    assert!(location::holder(&place) == option::some(BEN));
    assert!(location::garrison(&place) == vector[20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::troops_home(&theirs) == vector[22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::troops_home(&home) == vector[5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(place);
    ts::return_shared(theirs);
    ts::return_shared(home);
    done(s, clock);
}

#[test]
fun losing_sends_the_attackers_back_and_the_holder_stays() {
    let (mut s, clock, ann, ben) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(BEN);
    let mut place = s.take_shared<Location>();
    let mut theirs = s.take_shared_by_id<Base>(ann);
    let mut home = s.take_shared_by_id<Base>(ben);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    location::settle_held_for_testing(&mut place, &mut home, &mut theirs, false, vector[7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], vector[3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    assert!(location::holder(&place) == option::some(ANN));
    assert!(location::garrison(&place) == vector[5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::troops_home(&home) == vector[23, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(place);
    ts::return_shared(theirs);
    ts::return_shared(home);
    done(s, clock);
}

#[test, expected_failure(abort_code = location::ELocked)]
fun the_garrison_cannot_change_during_a_march() {
    let (mut s, clock, ann, ben) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(BEN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ben);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    s.next_tx(ANN);
    let mut holder = s.take_shared_by_id<Base>(ann);
    location::reinforce(&mut place, &mut holder, vector[1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    abort 99
}

#[test, expected_failure(abort_code = location::EBadLosses)]
fun more_cannot_die_than_marched() {
    let (mut s, clock, ann, _) = world();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    location::settle_unheld_for_testing(&mut place, &mut home, true, vector[11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    abort 99
}

#[test]
fun an_abandoned_march_frees_the_place_and_costs_half() {
    let (mut s, mut clock, ann, _) = world();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    clock.increment_for_testing(600_001);
    location::expire(&mut place, &mut home, &clock, s.ctx());
    assert!(!location::locked(&place));
    assert!(base::troops_home(&home) == vector[25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

/// The marcher may never come back: whoever plays next can end the march, and its survivors still go to the marcher's base.
#[test]
fun anyone_can_end_an_abandoned_march() {
    let (mut s, mut clock, ann, ben) = world();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    let mut other = s.take_shared_by_id<Base>(ben);
    location::march(&mut place, &mut home, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    clock.increment_for_testing(600_001);
    s.next_tx(BEN);
    location::expire(&mut place, &mut home, &clock, s.ctx());
    assert!(base::troops_home(&home) == vector[25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    location::march(&mut place, &mut other, vector[10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    assert!(location::locked(&place));
    ts::return_shared(place);
    ts::return_shared(home);
    ts::return_shared(other);
    done(s, clock);
}

#[test]
fun a_clanmate_receives_troops() {
    let (mut s, clock, ann, ben) = world();
    let mut home = s.take_shared_by_id<Base>(ann);
    clan::create(&mut home, b"Frostbreakers".to_string(), s.ctx());
    ts::return_shared(home);
    s.next_tx(ANN);
    let mut c = s.take_shared<Clan>();
    clan::invite(&mut c, BEN, s.ctx());
    s.next_tx(BEN);
    let mut bens = s.take_shared_by_id<Base>(ben);
    clan::join(&mut c, &mut bens, s.ctx());
    s.next_tx(ANN);
    let mut anns = s.take_shared_by_id<Base>(ann);
    clan::send_troops(&c, &mut anns, &mut bens, 0, 30, s.ctx());
    assert!(base::troops_home(&anns) == vector[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert!(base::troops_home(&bens) == vector[60, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    ts::return_shared(c);
    ts::return_shared(anns);
    ts::return_shared(bens);
    done(s, clock);
}

#[test, expected_failure(abort_code = clan::ENotMember)]
fun troops_do_not_leave_the_clan() {
    let (mut s, _clock, ann, ben) = world();
    let mut home = s.take_shared_by_id<Base>(ann);
    clan::create(&mut home, b"Frostbreakers".to_string(), s.ctx());
    ts::return_shared(home);
    s.next_tx(ANN);
    let c = s.take_shared<Clan>();
    let mut anns = s.take_shared_by_id<Base>(ann);
    let mut bens = s.take_shared_by_id<Base>(ben);
    clan::send_troops(&c, &mut anns, &mut bens, 0, 1, s.ctx());
    abort 99
}

#[test]
fun late_workers_are_not_paid_for_earlier_time() {
    let (mut s, mut clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(ANN);
    let config = s.take_shared<Config>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    base::start_training(&config, &mut home, 16, 5, &clock, s.ctx());
    clock.increment_for_testing(20 * HOUR);
    base::collect(&mut home, &clock, s.ctx());
    location::assign(&mut place, &mut home, 0, 5, &clock, s.ctx());
    assert!(location::pending(&place, &clock) == 0);
    // Claiming often loses nothing: the part of a unit is carried.
    let mut i = 0;
    while (i < 100) {
        clock.increment_for_testing(HOUR / 100);
        location::claim(&mut place, &mut home, &clock, s.ctx());
        i = i + 1;
    };
    assert!(base::resource(&home, 3) == 50);
    ts::return_shared(config);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}


fun staffed(s: &mut Scenario, clock: &mut Clock, ann: ID, gatherers: u64, specialists: u64) {
    s.next_tx(ANN);
    let mut config = s.take_shared<Config>();
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    // Gold for the workers and upgrades, signed loot is not needed: the test sets the units cheap instead.
    base::credit_for_testing(&mut home, 0, 5_000);
    base::credit_for_testing(&mut home, 4, 500);
    base::start_training(&config, &mut home, 16, gatherers, clock, s.ctx());
    clock.increment_for_testing(gatherers * 12_000);
    base::collect(&mut home, clock, s.ctx());
    if (specialists > 0) {
        base::start_training(&config, &mut home, 18, specialists, clock, s.ctx());
        clock.increment_for_testing(specialists * 12_000);
        base::collect(&mut home, clock, s.ctx());
        location::assign(&mut place, &mut home, 2, specialists, clock, s.ctx());
    };
    location::assign(&mut place, &mut home, 0, gatherers, clock, s.ctx());
    ts::return_shared(config);
    ts::return_shared(place);
    ts::return_shared(home);
}

#[test]
fun a_better_machine_and_specialists_make_more() {
    let (mut s, mut clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    staffed(&mut s, &mut clock, ann, 10, 25);
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    // Quality 100 + 25 specialists * 2 = 150. Level 1: 10 workers * rate 10 * 1 hour * 150% = 150.
    assert!(location::quality(&place) == 150);
    location::claim(&mut place, &mut home, &clock, s.ctx());
    let before = base::resource(&home, 3);
    clock.increment_for_testing(HOUR);
    location::claim(&mut place, &mut home, &clock, s.ctx());
    assert!(base::resource(&home, 3) - before == 150);
    // Level 3 pays 150% more: machine 200%.
    location::upgrade(&mut place, &mut home, &clock, s.ctx());
    location::upgrade(&mut place, &mut home, &clock, s.ctx());
    assert!(location::level(&place) == 3);
    let before = base::resource(&home, 3);
    clock.increment_for_testing(HOUR);
    location::claim(&mut place, &mut home, &clock, s.ctx());
    assert!(base::resource(&home, 3) - before == 300);
    ts::return_shared(place);
    ts::return_shared(home);
    done(s, clock);
}

#[test, expected_failure(abort_code = base::EPoor)]
fun an_upgrade_needs_its_resources() {
    let (mut s, clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    // Level 1 to 2 costs 50 gold (there are 100) and 10 of resource 4 (there is none).
    location::upgrade(&mut place, &mut home, &clock, s.ctx());
    abort 99
}

#[test, expected_failure(abort_code = location::EFull)]
fun a_place_only_holds_so_many_workers() {
    let (mut s, mut clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    staffed(&mut s, &mut clock, ann, 101, 0);
    abort 99
}

#[test]
fun taking_a_place_sends_its_workers_home_and_breaks_the_machine() {
    let (mut s, mut clock, ann, ben) = world();
    ann_takes(&mut s, &clock, ann);
    staffed(&mut s, &mut clock, ann, 10, 0);
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    location::upgrade(&mut place, &mut home, &clock, s.ctx());
    ts::return_shared(place);
    ts::return_shared(home);
    s.next_tx(BEN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ben);
    let mut theirs = s.take_shared_by_id<Base>(ann);
    location::march(&mut place, &mut home, vector[25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    location::settle_held_for_testing(&mut place, &mut home, &mut theirs, true, vector[5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], vector[8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], &clock, s.ctx());
    assert!(location::level(&place) == 1);
    assert!(location::staff(&place) == vector[0, 0, 0]);
    assert!(location::holder(&place) == option::some(BEN));
    ts::return_shared(place);
    ts::return_shared(home);
    ts::return_shared(theirs);
    s.next_tx(ANN);
    let theirs = s.take_shared_by_id<Base>(ann);
    assert!(theirs.workers_home(0) == 10);
    ts::return_shared(theirs);
    done(s, clock);
}

#[test, expected_failure(abort_code = location::ENotWorker)]
fun workers_have_three_roles() {
    let (mut s, mut clock, ann, _) = world();
    ann_takes(&mut s, &clock, ann);
    s.next_tx(ANN);
    let mut place = s.take_shared<Location>();
    let mut home = s.take_shared_by_id<Base>(ann);
    location::assign(&mut place, &mut home, 3, 1, &clock, s.ctx());
    abort 99
}

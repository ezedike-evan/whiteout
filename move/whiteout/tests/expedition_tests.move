#[test_only]
module whiteout::expedition_tests;

use sui::test_scenario::{Self as ts, Scenario};
use whiteout::expedition::{Self, Records, RecordsCap, Lofi, Jarvis};

const ADMIN: address = @0xA;
const PLAYER: address = @0xB;
// Made with @mysten/sui: the key whose 32-byte secret is all 0x07, signing (domain "test", PLAYER, run hash 010203,
// tier 3, won, 15 kills, 140 loot, 22 seconds) in BCS. This is also the check that the server's encoding matches ours.
const KEY: vector<u8> = x"ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c";
const SIG: vector<u8> = x"b4667aa74b14aaad374e3a24b9e2d09b5c6d8a76eea8e0fe5c2bf644fd8a6fcf15986baa27e6b5bbf31271701f5e103a4cc306b63c93e777bf2b149f9ece8d08";

fun setup(): Scenario {
    let mut s = ts::begin(ADMIN);
    expedition::init_for_testing(s.ctx());
    s.next_tx(ADMIN);
    let cap = s.take_from_sender<RecordsCap>();
    let mut r = s.take_shared<Records>();
    expedition::set_verifier(&cap, &mut r, KEY, b"test");
    ts::return_shared(r);
    s.return_to_sender(cap);
    s
}

fun first(s: &mut Scenario, who: address, kills: u64, save: vector<u8>) {
    s.next_tx(who);
    let mut r = s.take_shared<Records>();
    expedition::record_first_run(&mut r, x"010203", 3, true, kills, 140, 22, SIG, save, s.ctx());
    ts::return_shared(r);
}

fun again(s: &mut Scenario) {
    s.next_tx(PLAYER);
    let mut r = s.take_shared<Records>();
    let mut lofi = s.take_from_sender<Lofi>();
    let mut jarvis = s.take_from_sender<Jarvis>();
    expedition::record_run(&mut r, &mut lofi, &mut jarvis, x"010203", 3, true, 15, 140, 22, SIG, b"", s.ctx());
    s.return_to_sender(lofi);
    s.return_to_sender(jarvis);
    ts::return_shared(r);
}

#[test]
fun a_checked_fight_creates_lofi_and_jarvis_and_counts() {
    let mut s = setup();
    first(&mut s, PLAYER, 15, b"my base");
    s.next_tx(PLAYER);
    let lofi = s.take_from_sender<Lofi>();
    let jarvis = s.take_from_sender<Jarvis>();
    let (runs, wins, kills, best, loot) = lofi.stats();
    assert!(runs == 1 && wins == 1 && kills == 15 && best == 3 && loot == 140);
    let (fights, xp, rank) = jarvis.jarvis_stats();
    assert!(fights == 1 && xp == 45 && rank == 1);
    s.return_to_sender(lofi);
    s.return_to_sender(jarvis);
    s.end();
}

#[test, expected_failure(abort_code = 0, location = whiteout::expedition)]
fun a_changed_number_is_not_signed() {
    let mut s = setup();
    first(&mut s, PLAYER, 16, b"");
    s.end();
}

#[test, expected_failure(abort_code = 0, location = whiteout::expedition)]
fun another_player_cannot_use_the_signature() {
    let mut s = setup();
    first(&mut s, @0xC, 15, b"");
    s.end();
}

#[test, expected_failure(abort_code = 1, location = whiteout::expedition)]
fun a_run_counts_once() {
    let mut s = setup();
    first(&mut s, PLAYER, 15, b"");
    again(&mut s);
    s.end();
}

#[test, expected_failure(abort_code = 2, location = whiteout::expedition)]
fun one_lofi_per_player() {
    let mut s = setup();
    first(&mut s, PLAYER, 15, b"");
    first(&mut s, PLAYER, 15, b"");
    s.end();
}

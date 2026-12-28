/// The named places. Whoever holds one keeps a garrison there, and workers there gather its resource by the chain's
/// clock, faster with a better machine and a cleaner place. To take one, a player marches on it: the march locks the place, the player fights (the game plays the
/// garrison), and the server signs who won and who died. One march at a time, so a garrison cannot change mid-fight.
module whiteout_territory::location;

use std::string::String;
use sui::bcs;
use sui::clock::Clock;
use sui::event;
use whiteout_territory::base::{Self, AdminCap, Base, Config};
use whiteout_territory::troops;

const HOUR_MS: u64 = 3_600_000;
/// Yield stops piling up after a day unclaimed.
const MAX_ACCRUAL_MS: u64 = 86_400_000;
/// A march not reported in this time can be ended by anyone, and this share of it (percent) is lost.
const MARCH_MS: u64 = 600_000;
const ABANDON_LOSS: u64 = 50;
const MAX_LEVEL: u64 = 5;
/// Workers a place can hold, per machine level.
const WORKERS_PER_LEVEL: u64 = 100;
/// Quality is a percent. Each specialist (role 2) adds this many points, up to the cap.
const SPECIALIST_POINTS: u64 = 2;
const MAX_QUALITY: u64 = 200;

const ELocked: u64 = 0;
const ENotHolder: u64 = 1;
const EOwnPlace: u64 = 2;
const EBadForce: u64 = 3;
const ENoMarch: u64 = 4;
const ENotMarcher: u64 = 5;
const EMarchOver: u64 = 6;
const EMarchRunning: u64 = 7;
const EWrongBase: u64 = 8;
const EBadLosses: u64 = 9;
const ESameClan: u64 = 10;
const ENotWorker: u64 = 11;
const EFull: u64 = 12;
const EMaxLevel: u64 = 13;
const EBadKind: u64 = 14;

public struct Location has key {
    id: UID,
    name: String,
    resource: u8,
    /// What kind of place this is (0 to 13). It decides which workers it takes.
    kind: u8,
    /// The machine: 1 to 5. Output is 100% at level 1 and 50 points more at each level.
    level: u64,
    /// Quality in percent before specialists. A place that needs cleaning starts low.
    quality: u64,
    /// A second thing an upgrade costs, besides gold: usually something from another kind of place.
    upgrade_resource: u8,
    /// Gathered by each worker in an hour.
    rate: u64,
    holder: Option<address>,
    captured_at: u64,
    claimed_at: u64,
    /// Gathered but not yet a whole unit, in units times milliseconds per hour.
    stored: u64,
    march: Option<March>,
    /// Counts every march; part of the signed result, so a result cannot be used twice.
    marches: u64,
}

/// An attack under way. Its troops have left their Base and are counted here until the result comes.
public struct March has drop, store {
    attacker: address,
    force: vector<u64>,
    expires_at: u64,
}

public struct MarchStarted has copy, drop {
    location: ID,
    attacker: address,
    holder: Option<address>,
    number: u64,
    force: vector<u64>,
}

public struct Fought has copy, drop {
    location: ID,
    attacker: address,
    defender: Option<address>,
    won: bool,
    attacker_losses: vector<u64>,
    defender_losses: vector<u64>,
}

public fun create(
    _: &AdminCap,
    name: String,
    resource: u8,
    kind: u8,
    quality: u64,
    upgrade_resource: u8,
    rate: u64,
    ctx: &mut TxContext,
) {
    assert!(kind < troops::place_kinds(), EBadKind);
    transfer::share_object(Location {
        id: object::new(ctx),
        name,
        resource,
        kind,
        level: 1,
        quality,
        upgrade_resource,
        rate,
        holder: option::none(),
        captured_at: 0,
        claimed_at: 0,
        stored: 0,
        march: option::none(),
        marches: 0,
    });
}

/// Move more of your troops from home into a place you hold.
public fun reinforce(place: &mut Location, home: &mut Base, force: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    base::assert_owner(home, ctx);
    reinforce_for(place, home, force, clock, ctx);
}

/// The caller has checked who is asking.
public(package) fun reinforce_for(place: &mut Location, home: &mut Base, force: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    assert_held_by(place, home);
    claim_into(place, home, clock);
    move_in(place, home, &force, ctx);
}

/// Bring troops home from a place you hold. Taking everyone out gives the place up.
public fun withdraw(place: &mut Location, home: &mut Base, force: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    assert_holder(place, home, ctx);
    claim_into(place, home, clock);
    assert!(force.length() == troops::kinds() as u64, EBadForce);
    force.length().do!(|k| {
        troops::remove(&mut place.id, k as u8, force[k]);
        troops::add(base::uid_mut(home), k as u8, force[k], ctx);
    });
    release_if_empty(place, home, ctx);
}

/// Put workers to work at a place you hold. `role` is 0 to 2: the place's three kinds of worker.
public fun assign(place: &mut Location, home: &mut Base, role: u8, count: u64, clock: &Clock, ctx: &mut TxContext) {
    assert_holder(place, home, ctx);
    assert!(role < 3, ENotWorker);
    claim_into(place, home, clock);
    assert!(workers(place) + count <= capacity(place), EFull);
    let kind = troops::worker(place.kind, role);
    troops::remove(base::uid_mut(home), kind, count);
    troops::add(&mut place.id, kind, count, ctx);
}

/// Bring workers home from a place you hold.
public fun recall(place: &mut Location, home: &mut Base, role: u8, count: u64, clock: &Clock, ctx: &mut TxContext) {
    assert_holder(place, home, ctx);
    assert!(role < 3, ENotWorker);
    claim_into(place, home, clock);
    let kind = troops::worker(place.kind, role);
    troops::remove(&mut place.id, kind, count);
    troops::add(base::uid_mut(home), kind, count, ctx);
}

/// Better machine: more output and room for more workers. Costs gold and one other resource, more each level.
public fun upgrade(place: &mut Location, home: &mut Base, clock: &Clock, ctx: &TxContext) {
    assert_holder(place, home, ctx);
    assert!(place.level < MAX_LEVEL, EMaxLevel);
    claim_into(place, home, clock);
    base::spend_resource(home, 0, 50 * place.level * place.level);
    base::spend_resource(home, place.upgrade_resource, 10 * place.level * place.level);
    place.level = place.level + 1;
}

public fun claim(place: &mut Location, home: &mut Base, clock: &Clock, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    claim_for(place, home, clock);
}

/// The caller has checked who is asking.
public(package) fun claim_for(place: &mut Location, home: &mut Base, clock: &Clock) {
    assert!(place.holder.contains(&base::owner(home)), ENotHolder);
    claim_into(place, home, clock);
}

/// Send warriors at a place you do not hold. `force` has one count per warrior kind; workers never march.
public fun march(place: &mut Location, home: &mut Base, force: vector<u64>, clock: &Clock, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    let attacker = base::owner(home);
    assert!(place.march.is_none(), ELocked);
    assert!(!place.holder.contains(&attacker), EOwnPlace);
    assert!(force.length() == troops::kinds() as u64 && !force.all!(|n| *n == 0), EBadForce);
    force.length().do!(|k| troops::remove(base::uid_mut(home), k as u8, force[k]));
    place.marches = place.marches + 1;
    place.march = option::some(March { attacker, force, expires_at: clock.timestamp_ms() + MARCH_MS });
    event::emit(MarchStarted { location: object::id(place), attacker, holder: place.holder, number: place.marches, force });
}

/// The result of a march on a place nobody holds (the game's own guards defend it).
public fun settle_unheld(
    config: &Config,
    place: &mut Location,
    home: &mut Base,
    won: bool,
    attacker_losses: vector<u64>,
    signature: vector<u8>,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let none = vector::tabulate!(troops::kinds() as u64, |_| 0);
    verify(config, place, base::owner(home), won, &attacker_losses, &none, &signature);
    apply_unheld(place, home, won, attacker_losses, clock, ctx);
}

fun apply_unheld(place: &mut Location, home: &mut Base, won: bool, attacker_losses: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    assert!(place.holder.is_none(), EWrongBase);
    let none = vector::tabulate!(troops::kinds() as u64, |_| 0);
    let survivors = end_march(place, home, &attacker_losses, clock, ctx);
    if (won) occupy(place, home, &survivors, clock, ctx) else send_home(home, &survivors, ctx);
    event::emit(Fought { location: object::id(place), attacker: base::owner(home), defender: option::none(), won, attacker_losses, defender_losses: none });
}

/// The result of a march on a held place. Winning sends the garrison's survivors home with what they had gathered.
public fun settle_held(
    config: &Config,
    place: &mut Location,
    home: &mut Base,
    theirs: &mut Base,
    won: bool,
    attacker_losses: vector<u64>,
    defender_losses: vector<u64>,
    signature: vector<u8>,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    verify(config, place, base::owner(home), won, &attacker_losses, &defender_losses, &signature);
    apply_held(place, home, theirs, won, attacker_losses, defender_losses, clock, ctx);
}

fun apply_held(
    place: &mut Location,
    home: &mut Base,
    theirs: &mut Base,
    won: bool,
    attacker_losses: vector<u64>,
    defender_losses: vector<u64>,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let defender = base::owner(theirs);
    assert!(place.holder.contains(&defender), EWrongBase);
    assert!(base::clan(home).is_none() || base::clan(home) != base::clan(theirs), ESameClan);
    let survivors = end_march(place, home, &attacker_losses, clock, ctx);
    // What was gathered before this moment belongs to the defender, and is counted before anyone dies.
    claim_into(place, theirs, clock);
    assert!(defender_losses.length() == troops::kinds() as u64, EBadLosses);
    defender_losses.length().do!(|k| {
        assert!(defender_losses[k] <= troops::count(&place.id, k as u8), EBadLosses);
        troops::remove(&mut place.id, k as u8, defender_losses[k]);
    });
    if (won) {
        let left = troops::all(&place.id);
        left.length().do!(|k| troops::remove(&mut place.id, k as u8, left[k]));
        send_home(theirs, &left, ctx);
        evict_workers(place, theirs, ctx);
        place.level = if (place.level > 1) place.level - 1 else 1;
        occupy(place, home, &survivors, clock, ctx);
    } else {
        send_home(home, &survivors, ctx);
        release_if_empty(place, theirs, ctx);
    };
    event::emit(Fought { location: object::id(place), attacker: base::owner(home), defender: option::some(defender), won, attacker_losses, defender_losses });
}

/// End a march that was never reported, so the place is free again. The marcher gets back what is left of it.
public fun expire(place: &mut Location, home: &mut Base, clock: &Clock, ctx: &mut TxContext) {
    assert!(place.march.is_some(), ENoMarch);
    let March { attacker, force, expires_at } = place.march.extract();
    assert!(clock.timestamp_ms() > expires_at, EMarchRunning);
    assert!(base::owner(home) == attacker, ENotMarcher);
    let back = vector::tabulate!(force.length(), |k| force[k] - (force[k] * ABANDON_LOSS + 99) / 100);
    send_home(home, &back, ctx);
}

fun verify(
    config: &Config,
    place: &Location,
    attacker: address,
    won: bool,
    attacker_losses: &vector<u64>,
    defender_losses: &vector<u64>,
    signature: &vector<u8>,
) {
    let mut message = bcs::to_bytes(&base::domain(config));
    message.append(bcs::to_bytes(&b"fight"));
    message.append(bcs::to_bytes(&object::id(place)));
    message.append(bcs::to_bytes(&attacker));
    message.append(bcs::to_bytes(&place.marches));
    message.append(bcs::to_bytes(&won));
    message.append(bcs::to_bytes(attacker_losses));
    message.append(bcs::to_bytes(defender_losses));
    base::verify(config, &message, signature);
}

/// Close the march and return who is still standing.
fun end_march(place: &mut Location, home: &Base, losses: &vector<u64>, clock: &Clock, ctx: &TxContext): vector<u64> {
    base::assert_owner(home, ctx);
    assert!(place.march.is_some(), ENoMarch);
    let March { attacker, force, expires_at } = place.march.extract();
    assert!(attacker == base::owner(home), ENotMarcher);
    assert!(clock.timestamp_ms() <= expires_at, EMarchOver);
    assert!(losses.length() == force.length(), EBadLosses);
    vector::tabulate!(force.length(), |k| {
        assert!(losses[k] <= force[k], EBadLosses);
        force[k] - losses[k]
    })
}

/// The winners stay as the garrison. A win with nobody left standing leaves the place empty.
fun occupy(place: &mut Location, home: &Base, survivors: &vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    survivors.length().do!(|k| troops::add(&mut place.id, k as u8, survivors[k], ctx));
    place.holder = if (survivors.all!(|n| *n == 0)) option::none() else option::some(base::owner(home));
    place.captured_at = clock.timestamp_ms();
    place.claimed_at = clock.timestamp_ms();
    place.stored = 0;
}

/// Everyone at the place gives it up when no warrior is left to guard them: the workers walk home.
fun release_if_empty(place: &mut Location, holder_base: &mut Base, ctx: &mut TxContext) {
    if (troops::all(&place.id).all!(|n| *n == 0)) {
        evict_workers(place, holder_base, ctx);
        place.holder = option::none();
    };
}

fun evict_workers(place: &mut Location, home: &mut Base, ctx: &mut TxContext) {
    3u8.do!(|role| {
        let kind = troops::worker(place.kind, role);
        let n = troops::count(&place.id, kind);
        troops::remove(&mut place.id, kind, n);
        troops::add(base::uid_mut(home), kind, n, ctx);
    });
}

fun send_home(home: &mut Base, force: &vector<u64>, ctx: &mut TxContext) {
    force.length().do!(|k| troops::add(base::uid_mut(home), k as u8, force[k], ctx));
}

fun move_in(place: &mut Location, home: &mut Base, force: &vector<u64>, ctx: &mut TxContext) {
    assert!(force.length() == troops::kinds() as u64, EBadForce);
    force.length().do!(|k| {
        troops::remove(base::uid_mut(home), k as u8, force[k]);
        troops::add(&mut place.id, k as u8, force[k], ctx);
    });
}

fun assert_holder(place: &Location, home: &Base, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    assert_held_by(place, home);
}

fun assert_held_by(place: &Location, home: &Base) {
    assert!(place.holder.contains(&base::owner(home)), ENotHolder);
    assert!(place.march.is_none(), ELocked);
}

/// Pay the holder's base and restart the clock. The clock always restarts, so cleaners who arrive later are never
/// paid for time before they came.
fun claim_into(place: &mut Location, home: &mut Base, clock: &Clock) {
    let total = gathered(place, clock);
    base::add_resource(home, place.resource, total / HOUR_MS);
    place.stored = total % HOUR_MS;
    place.claimed_at = clock.timestamp_ms();
}

fun gathered(place: &Location, clock: &Clock): u64 {
    if (place.holder.is_none()) return 0;
    let elapsed = (clock.timestamp_ms() - place.claimed_at).min(MAX_ACCRUAL_MS);
    // Roles 0 and 1 gather; role 2 are specialists who raise the quality instead.
    let hands = troops::count(&place.id, troops::worker(place.kind, 0)) + troops::count(&place.id, troops::worker(place.kind, 1));
    let specialists = troops::count(&place.id, troops::worker(place.kind, 2));
    let quality = (place.quality + specialists * SPECIALIST_POINTS).min(MAX_QUALITY);
    let machine = 100 + 50 * (place.level - 1);
    let made = (place.rate as u128) * (hands as u128) * (elapsed as u128) * (machine as u128) * (quality as u128) / 10_000;
    place.stored + (made as u64)
}

fun workers(place: &Location): u64 {
    troops::count(&place.id, troops::worker(place.kind, 0)) + troops::count(&place.id, troops::worker(place.kind, 1)) + troops::count(&place.id, troops::worker(place.kind, 2))
}

fun capacity(place: &Location): u64 { WORKERS_PER_LEVEL * place.level }

/// Gathered and not yet claimed.
public fun pending(place: &Location, clock: &Clock): u64 { gathered(place, clock) / HOUR_MS }

public fun holder(place: &Location): Option<address> { place.holder }

public fun garrison(place: &Location): vector<u64> { troops::all(&place.id) }

public fun marches(place: &Location): u64 { place.marches }

public fun level(place: &Location): u64 { place.level }

public fun kind(place: &Location): u8 { place.kind }

/// Quality in percent, counting the specialists at work.
public fun quality(place: &Location): u64 {
    let specialists = troops::count(&place.id, troops::worker(place.kind, 2));
    (place.quality + specialists * SPECIALIST_POINTS).min(MAX_QUALITY)
}

/// Gatherers (roles 0 and 1) and specialists (role 2) at work.
public fun staff(place: &Location): vector<u64> {
    vector::tabulate!(3, |r| troops::count(&place.id, troops::worker(place.kind, r as u8)))
}

public fun locked(place: &Location): bool { place.march.is_some() }

#[test_only]
public fun settle_unheld_for_testing(place: &mut Location, home: &mut Base, won: bool, losses: vector<u64>, clock: &Clock, ctx: &mut TxContext) {
    apply_unheld(place, home, won, losses, clock, ctx);
}

#[test_only]
public fun settle_held_for_testing(
    place: &mut Location,
    home: &mut Base,
    theirs: &mut Base,
    won: bool,
    attacker_losses: vector<u64>,
    defender_losses: vector<u64>,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    apply_held(place, home, theirs, won, attacker_losses, defender_losses, clock, ctx);
}

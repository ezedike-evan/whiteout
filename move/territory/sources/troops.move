/// Armies. A TroopStack is one object holding a count of one kind of unit, split and joined like a coin, so training
/// 5,000 is one object and sending 500 is one call. Stacks live inside a Base, a Location or a march, and no function
/// ever hands one out to a caller, so troops cannot be traded outside the game.
module whiteout_territory::troops;

use sui::dynamic_object_field as dof;

/// Warriors are kinds 0 to 12: archer, shieldbearer, brute, crossbowman, sled rider, medic, siege engineer, harpooner,
/// sapper, ranger, standard bearer, scout, yeti guard. They fight and march. Workers are kinds 16 and up, three roles for
/// each of the 14 kinds of place (16 + place kind * 3 + role). They never fight and never march.
const WARRIORS: u8 = 13;
const WORKER_BASE: u8 = 16;
const PLACE_KINDS: u8 = 14;
const WORKER_END: u8 = 58;

const ENotEnough: u64 = 100;
const EWrongKind: u64 = 101;
const ENoSuchKind: u64 = 102;

public struct TroopStack has key, store {
    id: UID,
    kind: u8,
    count: u64,
}

/// How many warrior kinds there are: the length of every force vector.
public fun kinds(): u8 { WARRIORS }

public fun worker_base(): u8 { WORKER_BASE }

public fun place_kinds(): u8 { PLACE_KINDS }

public fun worker_end(): u8 { WORKER_END }

/// The kind number of a worker role at a kind of place.
public fun worker(place_kind: u8, role: u8): u8 { WORKER_BASE + place_kind * 3 + role }

public fun is_valid(kind: u8): bool { kind < WARRIORS || (kind >= WORKER_BASE && kind < WORKER_END) }

public(package) fun split(stack: &mut TroopStack, amount: u64, ctx: &mut TxContext): TroopStack {
    assert!(stack.count >= amount, ENotEnough);
    stack.count = stack.count - amount;
    TroopStack { id: object::new(ctx), kind: stack.kind, count: amount }
}

public(package) fun join(stack: &mut TroopStack, other: TroopStack) {
    let TroopStack { id, kind, count } = other;
    assert!(kind == stack.kind, EWrongKind);
    id.delete();
    stack.count = stack.count + count;
}

/// How many of a kind are held under `holder`.
public(package) fun count(holder: &UID, kind: u8): u64 {
    if (dof::exists_(holder, kind)) dof::borrow<u8, TroopStack>(holder, kind).count else 0
}

/// Add new or arriving units to `holder`, keeping one stack per kind.
public(package) fun add(holder: &mut UID, kind: u8, amount: u64, ctx: &mut TxContext) {
    assert!(is_valid(kind), ENoSuchKind);
    if (amount == 0) return;
    let arriving = TroopStack { id: object::new(ctx), kind, count: amount };
    if (dof::exists_(holder, kind)) join(dof::borrow_mut<u8, TroopStack>(holder, kind), arriving)
    else dof::add(holder, kind, arriving);
}

/// Take units out of `holder`: they die, or the caller adds them somewhere else in the same call.
public(package) fun remove(holder: &mut UID, kind: u8, amount: u64) {
    if (amount == 0) return;
    assert!(count(holder, kind) >= amount, ENotEnough);
    let stack = dof::borrow_mut<u8, TroopStack>(holder, kind);
    stack.count = stack.count - amount;
    if (stack.count == 0) {
        let TroopStack { id, kind: _, count: _ } = dof::remove<u8, TroopStack>(holder, kind);
        id.delete();
    };
}

/// Every warrior kind under `holder`, as a list of counts. Workers are read one kind at a time with `count`.
public(package) fun all(holder: &UID): vector<u64> {
    vector::tabulate!(WARRIORS as u64, |k| count(holder, k as u8))
}

/// Armies. A TroopStack is one object holding a count of one kind of unit, split and joined like a coin, so training
/// 5,000 is one object and sending 500 is one call. Stacks live inside a Base, a Location or a march, and no function
/// ever hands one out to a caller, so troops cannot be traded outside the game.
module whiteout_territory::troops;

use sui::dynamic_object_field as dof;

/// 0 archer, 1 melee, 2 brute, 3 cleaner (works a location, never fights).
const KINDS: u8 = 4;
const CLEANER: u8 = 3;

const ENotEnough: u64 = 100;
const EWrongKind: u64 = 101;
const ENoSuchKind: u64 = 102;

public struct TroopStack has key, store {
    id: UID,
    kind: u8,
    count: u64,
}

public fun kinds(): u8 { KINDS }

public fun cleaner(): u8 { CLEANER }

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
    assert!(kind < KINDS, ENoSuchKind);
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

/// Every kind under `holder`, as a list of counts.
public(package) fun all(holder: &UID): vector<u64> {
    vector::tabulate!(KINDS as u64, |k| count(holder, k as u8))
}

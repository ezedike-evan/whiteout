/// Clans: the leader invites, players join, and members send each other troops.
module whiteout_territory::clan;

use std::string::String;
use sui::event;
use sui::vec_set::{Self, VecSet};
use whiteout_territory::base::{Self, Base};
use whiteout_territory::troops;

const MAX_MEMBERS: u64 = 50;
const MAX_NAME: u64 = 32;

const EInClan: u64 = 0;
const ENotLeader: u64 = 1;
const ENotInvited: u64 = 2;
const EFull: u64 = 3;
const ENotMember: u64 = 4;
const EBadName: u64 = 5;

public struct Clan has key {
    id: UID,
    name: String,
    leader: address,
    members: VecSet<address>,
    invited: VecSet<address>,
}

public struct TroopsSent has copy, drop {
    clan: ID,
    from: address,
    to: address,
    kind: u8,
    count: u64,
}

public fun create(home: &mut Base, name: String, ctx: &mut TxContext) {
    base::assert_owner(home, ctx);
    assert!(base::clan(home).is_none(), EInClan);
    assert!(!name.is_empty() && name.length() <= MAX_NAME, EBadName);
    let leader = base::owner(home);
    let clan = Clan { id: object::new(ctx), name, leader, members: vec_set::singleton(leader), invited: vec_set::empty() };
    base::set_clan(home, option::some(object::id(&clan)));
    transfer::share_object(clan);
}

public fun invite(clan: &mut Clan, who: address, ctx: &TxContext) {
    assert!(ctx.sender() == clan.leader, ENotLeader);
    if (!clan.invited.contains(&who)) clan.invited.insert(who);
}

public fun join(clan: &mut Clan, home: &mut Base, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    let who = base::owner(home);
    assert!(base::clan(home).is_none(), EInClan);
    assert!(clan.invited.contains(&who), ENotInvited);
    assert!(clan.members.length() < MAX_MEMBERS, EFull);
    clan.invited.remove(&who);
    clan.members.insert(who);
    base::set_clan(home, option::some(object::id(clan)));
}

/// Leaving also works for the leader; the next member then leads.
public fun leave(clan: &mut Clan, home: &mut Base, ctx: &TxContext) {
    base::assert_owner(home, ctx);
    let who = base::owner(home);
    assert!(clan.members.contains(&who), ENotMember);
    clan.members.remove(&who);
    base::set_clan(home, option::none());
    if (clan.leader == who && !clan.members.is_empty()) clan.leader = clan.members.keys()[0];
}

public fun send_troops(clan: &Clan, home: &mut Base, to: &mut Base, kind: u8, count: u64, ctx: &mut TxContext) {
    base::assert_owner(home, ctx);
    assert!(clan.members.contains(&base::owner(home)) && clan.members.contains(&base::owner(to)), ENotMember);
    troops::remove(base::uid_mut(home), kind, count);
    troops::add(base::uid_mut(to), kind, count, ctx);
    event::emit(TroopsSent { clan: object::id(clan), from: base::owner(home), to: base::owner(to), kind, count });
}

public fun is_member(clan: &Clan, who: address): bool { clan.members.contains(&who) }

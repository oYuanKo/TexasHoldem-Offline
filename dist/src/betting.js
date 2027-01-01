function canAct(seat) {
    return !seat.folded && !seat.allIn && seat.stack > 0;
}
// T17: a short BB cannot lower the nominal blind while two players can bet.
// Once one player is left, only live opponents' actual chips can demand a call.
function price(seats, round) {
    let actors = 0;
    let highestAllIn = 0;
    for (const seat of seats) {
        if (seat.folded)
            continue;
        if (canAct(seat))
            actors++;
        else
            highestAllIn = Math.max(highestAllIn, seat.streetPaid);
    }
    return { opponents: actors > 1, target: actors > 1 ? round.target : highestAllIn };
}
function pending(seat, target, opponents) {
    return canAct(seat) && (seat.streetPaid < target || (opponents && seat.lastActedTo === null));
}
/** Start after the BB preflop, the button postflop, or the most recent actor. */
export function nextActor(seats, round, after) {
    const { opponents, target } = price(seats, round);
    for (let step = 1; step <= seats.length; step++) {
        const id = (after + step) % seats.length;
        if (pending(seats[id], target, opponents))
            return id;
    }
    return null;
}
/** The hand controller binds the current prompt and actor before calling. */
export function quote(seats, round, seat) {
    const player = seats[seat];
    const { opponents, target } = price(seats, round);
    const types = [];
    const eligible = pending(player, target, opponents);
    const owed = eligible ? Math.max(0, target - player.streetPaid) : 0;
    const callAmount = Math.min(owed, player.stack);
    // T18: every call moves this player's baseline. A short raise can create a
    // new obligation for a player without reopening that player's raise rights.
    const reopened = player.lastActedTo === null || target - player.lastActedTo >= round.increment;
    const canRaise = eligible && opponents && reopened && player.stack > owed;
    const maxTo = player.streetPaid + (canRaise ? player.stack : callAmount);
    // Compare by subtraction first so no impossible minimum exceeds MAX_SAFE_INTEGER.
    const minTo = canRaise && maxTo - target >= round.increment ? target + round.increment : null;
    if (eligible) {
        types.push('fold', owed > 0 ? 'call' : 'check');
        if (minTo !== null)
            types.push(target === 0 ? 'bet' : 'raise');
        if (canRaise || player.stack <= owed)
            types.push('allIn');
    }
    return {
        types, target, owed, callAmount, minTo, maxTo, canRaise,
        shortAllIn: canRaise && minTo === null,
        foldNeedsConfirmation: eligible && owed === 0,
    };
}
/** Validate before touching the transaction draft. A short raise uses allIn. */
export function applyBet(seats, round, seat, action, human) {
    const player = seats[seat];
    if (!player)
        return 'WRONG_ACTOR';
    const q = quote(seats, round, seat);
    if (!q.types.length)
        return 'WRONG_ACTOR';
    if (!q.types.includes(action.type)) {
        if (action.type === 'allIn')
            return 'RAISE_CLOSED';
        if (action.type === (q.target === 0 ? 'bet' : 'raise')) {
            return q.canRaise ? 'INVALID_TARGET' : 'RAISE_CLOSED';
        }
        return 'INVALID_ACTION';
    }
    let to = player.streetPaid;
    switch (action.type) {
        case 'fold':
            if (human && q.foldNeedsConfirmation && action.confirmed !== true)
                return 'CONFIRM_REQUIRED';
            player.folded = true;
            return null;
        case 'check':
            break;
        case 'call':
            to += q.callAmount;
            break;
        case 'allIn':
            to += player.stack;
            break;
        case 'bet':
        case 'raise':
            to = action.type === 'bet' ? action.betTo : action.raiseTo;
            if (!Number.isSafeInteger(to) || q.minTo === null || to < q.minTo || to > q.maxTo) {
                return 'INVALID_TARGET';
            }
            break;
    }
    const amount = to - player.streetPaid;
    if (!Number.isSafeInteger(to) || !Number.isSafeInteger(player.grossPaid + amount)) {
        return 'INVALID_TARGET';
    }
    if (to > q.target) {
        const increase = to - q.target;
        if (increase >= round.increment)
            round.increment = increase;
        round.target = to;
        round.lastAggressor = seat;
    }
    player.stack -= amount;
    player.grossPaid += amount;
    player.streetPaid = to;
    player.lastActedTo = to;
    player.allIn = player.stack === 0;
    return null;
}

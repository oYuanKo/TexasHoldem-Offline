function check(ok, reason) {
    if (!ok)
        throw new Error('INVARIANT_' + reason);
}
/** The deck is validated once and is never exposed by reference. Check its
 * consumed prefix against physical card locations on every commit. */
export function verify(s) {
    let cursor = 0;
    if (s.phase === 'straddle')
        check(s.seats.every(p => !p.hole.length), 'STRADDLE');
    for (let round = 0; s.phase !== 'straddle' && round < 2; round++) {
        for (let step = 1; step <= s.seats.length; step++) {
            check(s.seats[(s.button + step) % s.seats.length].hole[round] === s.deck[cursor++], 'DEAL');
        }
    }
    let burnt = 0;
    for (let i = 0; i < s.board.length; i++) {
        if (i === 0 || i >= 3)
            check(s.burns[burnt++] === s.deck[cursor++], 'BURN');
        check(s.deck[cursor++] === s.board[i], 'BOARD');
    }
    if (s.board2) {
        const shared = s.shared;
        check([0, 3, 4].includes(shared) && s.board.length === 5 && s.board2.length >= shared, 'SHARED');
        for (let i = 0; i < s.board2.length; i++) {
            if (i < shared)
                check(s.board2[i] === s.board[i], 'SHARED_CARD');
            else {
                if (i === 0 || i >= 3)
                    check(s.burns[burnt++] === s.deck[cursor++], 'BURN_B');
                check(s.board2[i] === s.deck[cursor++], 'BOARD_B');
            }
        }
    }
    check(cursor === s.cursor && burnt === s.burns.length, 'CURSOR');
    check(s.board.length === ({ preflop: 0, flop: 3, turn: 4, river: 5 })[s.street], 'STREET');
    check((s.actor === null) === (s.phase === 'completed' || s.phase === 'runout') && !!s.result === (s.phase === 'completed'), 'PHASE');
    if (s.actor !== null) {
        const p = s.seats[s.actor];
        check(!!p && !p.folded && !p.mucked && !(p.allIn && s.phase === 'betting'), 'ACTOR');
    }
    let net = 0, committed = 0;
    for (let i = 0; i < s.seats.length; i++) {
        const p = s.seats[i];
        const start = s.config.players[i].stack;
        const contribution = p.grossPaid - p.returned;
        check(Number.isSafeInteger(p.stack) && p.stack >= 0 && Number.isSafeInteger(contribution) &&
            p.grossPaid <= start && p.returned >= 0 && contribution >= p.streetPaid && p.streetPaid >= 0, 'AMOUNT');
        const won = s.result?.seats[i].won ?? 0;
        check((!p.folded || !won) && p.stack === start - contribution + won, 'BALANCE');
        net += p.stack - start;
        committed += contribution;
    }
    if (s.phase !== 'betting' && s.phase !== 'straddle')
        check(committed === s.pots.reduce((n, p) => n + p.amount, 0), 'POTS');
    if (s.policy)
        check(!s.board2 && s.policy.premium <= (s.config.players[s.policy.seat].reserve ?? 0), 'RESERVE');
    if (!s.result)
        return;
    check(net === 0 && s.events.at(-1)?.type === 'HandCompleted', 'FINAL');
    check(s.result.pots.reduce((n, p) => n + p.amount, 0) === committed, 'PAYMENT');
    for (const pot of s.result.pots) {
        check(pot.awards.reduce((x, y) => x + y) === pot.amount, 'SHARES');
        check(pot.awards.every((n, i) => Number.isSafeInteger(n) && n >= 0 && (!n || pot.eligible.includes(i))), 'WINNER');
    }
}

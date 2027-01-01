import { nextActor, applyBet, quote } from './betting.js';
import { assertDeck } from './cards.js';
import { buildPots, awardPots, muck } from './pots.js';
import { compareRanks, rankSeven } from './rank.js';
import { enumerate, premiums } from './special.js';
import { assertSeat, at, validate, } from './model.js';
function emit(s, event) {
    s.events.push({ ...event, revision: s.revision, eventSeq: s.events.length + 1 });
}
export function deal(config, button, deck) {
    validate(config);
    assertSeat(button, config.players.length);
    assertDeck(deck);
    const bb = config.bigBlind;
    const seats = config.players.map(({ stack }) => ({
        stack, grossPaid: 0, streetPaid: 0, returned: 0, lastActedTo: null,
        folded: false, allIn: false, mucked: false, hole: [], shown: [null, null],
    }));
    const s = {
        config, button, deck, cursor: 0, board: [], burns: [], seats,
        round: { target: bb, increment: bb, lastAggressor: null },
        phase: 'betting', street: 'preflop', actor: null, pots: [], queue: [],
        revision: 0, events: [], result: null,
    };
    for (const offset of [1, 2]) {
        const seat = at(button, offset, seats.length);
        const p = seats[seat];
        const paid = Math.min(p.stack, offset === 1 ? config.smallBlind : bb);
        p.stack -= paid;
        p.grossPaid = p.streetPaid = paid;
        p.allIn = !p.stack;
        emit(s, { type: 'Blind', seat, paid });
    }
    const utg = at(button, 3, seats.length);
    if (config.special && seats[utg].stack >= 2 * bb) {
        s.actor = utg;
        s.phase = 'straddle';
    }
    else
        dealHole(s, false);
    return s;
}
function dealHole(s, straddle) {
    const count = s.seats.length;
    if (straddle) {
        const seat = at(s.button, 3, count);
        const p = s.seats[seat];
        const paid = s.config.bigBlind * 2;
        p.grossPaid = p.streetPaid = paid;
        p.stack -= paid;
        p.allIn = !p.stack;
        s.round.target = s.round.increment = paid;
        emit(s, { type: 'Straddle', seat, paid });
    }
    s.phase = 'betting';
    for (let i = 1; i <= 2 * count; i++)
        s.seats[at(s.button, i, count)].hole.push(s.deck[s.cursor++]);
    emit(s, { type: 'Dealt' });
    advance(s, at(s.button, straddle ? 3 : 2, count));
}
function street(s, board = s.board) {
    s.burns.push(s.deck[s.cursor++]);
    s.street = board.length === 0 ? 'flop' : board.length === 3 ? 'turn' : 'river';
    const count = s.street === 'flop' ? 3 : 1;
    for (let i = 0; i < count; i++) {
        const card = s.deck[s.cursor++];
        board.push(card);
        emit(s, { type: 'Board', street: s.street, card, ...(board === s.board ? {} : { runIndex: 1 }) });
    }
    for (const p of s.seats) {
        p.streetPaid = 0;
        p.lastActedTo = null;
    }
    s.round = { target: 0, increment: s.config.bigBlind, lastAggressor: null };
}
function reveal(s, seat, mask, forced = false) {
    const p = s.seats[seat];
    p.shown = [
        mask === 'left' || mask === 'both' ? p.hole[0] : null,
        mask === 'right' || mask === 'both' ? p.hole[1] : null,
    ];
    emit(s, { type: 'Reveal', seat, cards: [...p.shown], forced });
}
function awardRun(s, board, runIndex) {
    const ranks = new Map();
    const parts = s.pots.map(({ eligible, amount }, potId) => {
        if (eligible.length > 1) {
            for (const seat of eligible) {
                if (!ranks.has(seat))
                    ranks.set(seat, rankSeven([...s.seats[seat].hole, ...board]));
            }
            if (s.board2)
                amount = runIndex ? Math.floor(amount / 2) : Math.ceil(amount / 2);
        }
        else if (runIndex)
            amount = 0;
        return { amount, eligible, potId, runIndex };
    }).filter(p => p.amount);
    const awards = awardPots(parts, ranks, s.button, s.seats.length);
    return parts.map((p, index) => {
        awards[index].forEach((amount, seat) => {
            if (!amount)
                return;
            s.seats[seat].stack += amount;
            emit(s, { type: 'Award', potId: p.potId, seat, amount, ...(runIndex ? { runIndex } : {}) });
        });
        return { ...p, awards: awards[index] };
    });
}
function settle(s) {
    const pots = awardRun(s, s.board, 0);
    if (s.board2)
        pots.push(...awardRun(s, s.board2, 1));
    const seats = s.seats.map((p, i) => {
        const start = s.config.players[i].stack;
        const won = pots.reduce((n, pot) => n + pot.awards[i], 0);
        const net = p.stack - start;
        const ev = s.lock ? s.lock.expected[i] + p.returned - p.grossPaid : net;
        return { start, grossPaid: p.grossPaid, returned: p.returned, won, net, end: p.stack,
            ...(s.config.special || s.config.trackEV ? { allInEV: ev } : {}) };
    });
    s.result = { seats, pots };
    if (s.policy) {
        const { seat, cover, tie, premium } = s.policy;
        const opponent = s.pots[0].eligible.find(i => i !== seat);
        const rank = (i) => rankSeven([...s.seats[i].hole, ...s.board]);
        const cmp = compareRanks(rank(seat), rank(opponent));
        const payout = cmp < 0 ? cover : cmp === 0 ? tie : 0;
        s.result.insurance = { ...s.policy, payout, net: payout - premium };
    }
    s.actor = null;
    s.phase = 'completed';
    emit(s, { type: 'HandCompleted' });
}
// A transaction boundary immediately after a premium is reserved or board A
// is finished allows a restart to continue without another vote or premium.
export function runout(s) {
    const board = s.board2 ?? s.board;
    while (board.length < 5)
        street(s, board);
    settle(s);
}
function chooseRuns(s, twice, legacyPricing = false) {
    const { board, pots, button } = s;
    const shown = s.seats.map(p => p.shown);
    const lock = s.lock = enumerate({ board, shown, pots, button }, twice);
    if (s.rit) {
        delete s.rit;
        emit(s, { type: 'Runs', count: twice ? 2 : 1 });
    }
    if (twice) {
        s.shared = board.length;
        s.board2 = board.slice();
        while (board.length < 5)
            street(s);
        s.phase = 'runout';
        s.actor = null;
        return;
    }
    if (s.config.special && lock.leader && pots[0].eligible.length === 2) {
        const { seat, odds } = lock.leader;
        const balance = s.config.players[seat].reserve ?? 0;
        // In a heads-up lock, only the amount matched by both live players
        // is insurable. The dead money and any uncontested upper layer stay out.
        const invested = Math.min(...pots[0].eligible.map(i => s.seats[i].grossPaid - s.seats[i].returned));
        const options = premiums(invested, odds, balance, legacyPricing);
        if (options.length) {
            s.offer = { seat, invested, balance, options, ...odds };
            s.phase = 'insurance';
            s.actor = seat;
            return;
        }
    }
    runout(s);
}
function nextReveal(s) {
    while (s.queue.length) {
        const seat = s.queue.shift();
        if (s.pots.some(p => p.eligible.length > 1 && p.eligible.includes(seat))) {
            s.actor = seat;
            return;
        }
    }
    settle(s);
}
// Priority matters. A live stack facing an all-in still gets the final call/fold.
function advance(s, after) {
    const live = s.seats.flatMap((p, i) => p.folded ? [] : [i]);
    if (live.length > 1) {
        s.actor = nextActor(s.seats, s.round, after);
        if (s.actor !== null)
            return;
        if (s.street !== 'river' && live.filter(i => !s.seats[i].allIn).length >= 2) {
            street(s);
            s.actor = nextActor(s.seats, s.round, s.button);
            return;
        }
    }
    const { pots, refunds } = buildPots(s.seats);
    s.pots = pots;
    refunds.forEach((amount, seat) => {
        if (!amount)
            return;
        const p = s.seats[seat];
        p.stack += amount;
        p.returned = amount;
        p.streetPaid -= amount;
        emit(s, { type: 'Refund', seat, amount });
    });
    if (live.length === 1) {
        s.phase = 'uncontested';
        s.actor = live[0];
    }
    else if (live.some(i => s.seats[i].allIn)) {
        for (const i of live)
            reveal(s, i, 'both', true);
        if ((s.config.special || s.config.trackEV) && s.board.length < 5) {
            if (s.config.special && live.length === 2) {
                s.phase = 'rit';
                s.rit = { revision: s.revision, seats: live, answers: {} };
                s.actor = live.find(i => i !== s.config.humanSeat);
            }
            else
                chooseRuns(s, false);
        }
        else
            runout(s);
    }
    else {
        s.phase = 'showdown';
        const first = s.round.lastAggressor ?? at(s.button, 1, s.seats.length);
        s.queue = s.seats.map((_, i) => at(first, i, s.seats.length));
        nextReveal(s);
    }
}
// D07: both recipients receive stable independent prompts. Committing one
// answer changes neither the other seat's version nor the public action log.
export const visibleRevision = (s) => s.rit?.revision ?? s.revision;
export function prompt(s, seat = s.actor) {
    return JSON.stringify([s.config.saveId, s.config.mode, s.config.handId, visibleRevision(s), seat]);
}
export function legal(s, seat = s.actor) {
    const token = { promptId: prompt(s, seat), expectedRevision: visibleRevision(s) };
    if (s.phase === 'rit') {
        if (seat === null || !s.rit.seats.includes(seat) || Object.hasOwn(s.rit.answers, seat))
            return null;
        return { ...token, kind: 'rit', types: ['rit'] };
    }
    if (s.actor !== seat)
        return null;
    if (s.phase === 'runout')
        return { ...token, kind: 'runout', types: ['runout'] };
    if (seat === null)
        return null;
    switch (s.phase) {
        case 'betting': {
            const q = quote(s.seats, s.round, seat);
            return { ...token, kind: 'betting', ...q, foldNeedsConfirmation: q.foldNeedsConfirmation && seat === s.config.humanSeat };
        }
        case 'straddle': return { ...token, kind: 'straddle', types: ['straddle'], amount: 2 * s.config.bigBlind };
        case 'insurance': return { ...token, kind: 'insurance', types: ['insurance'], ...structuredClone(s.offer) };
        case 'showdown': return { ...token, kind: 'showdown', types: ['show', 'muck'], muckNeedsConfirmation: seat === s.config.humanSeat };
        case 'uncontested': return { ...token, kind: 'uncontested', types: ['reveal'], masks: ['none', 'left', 'right', 'both'] };
        case 'completed': return null;
    }
}
export function act(s, seat, action, legacyPricing = false) {
    const human = s.config.humanSeat === seat;
    if (action.type === 'straddle') {
        if (s.phase !== 'straddle')
            return 'INVALID_ACTION';
        dealHole(s, action.accept);
    }
    else if (action.type === 'rit') {
        if (!s.rit)
            return 'INVALID_ACTION';
        const { seats, answers } = s.rit;
        s.rit = { ...s.rit, answers: { ...answers, [seat]: action.accept } };
        const other = seats.find(i => i !== seat);
        if (!Object.hasOwn(answers, other))
            s.actor = other;
        else
            chooseRuns(s, action.accept && answers[other], legacyPricing);
    }
    else if (action.type === 'insurance') {
        if (s.phase !== 'insurance' || !s.offer)
            return 'INVALID_ACTION';
        if (action.cover) {
            const option = s.offer.options.find(o => o.cover === action.cover);
            if (!option?.available || option.premium > (s.config.players[seat].reserve ?? 0))
                return 'INVALID_COVER';
            const { cover, tie, premium } = option;
            s.policy = { seat, cover, tie, premium };
            s.actor = null;
            s.phase = 'runout';
        }
        else
            runout(s);
        delete s.offer;
    }
    else if (s.phase === 'uncontested' && action.type === 'reveal') {
        reveal(s, seat, action.mask);
        settle(s);
    }
    else if (s.phase === 'showdown' && (action.type === 'show' || action.type === 'muck')) {
        if (action.type === 'muck') {
            if (human && !action.confirmed)
                return 'CONFIRM_REQUIRED';
            muck(s.pots, seat);
            s.seats[seat].mucked = true;
            emit(s, { type: 'Muck', seat });
        }
        else {
            reveal(s, seat, 'both');
        }
        nextReveal(s);
    }
    else if (s.phase === 'betting' && action.type !== 'reveal' && action.type !== 'show' && action.type !== 'muck' && action.type !== 'runout') {
        const p = s.seats[seat];
        const before = p.stack;
        const error = applyBet(s.seats, s.round, seat, action, human);
        if (error)
            return error;
        emit(s, { type: 'Action', seat, move: action.type, paid: before - p.stack, to: p.streetPaid, street: s.street });
        advance(s, seat);
    }
    else
        return 'INVALID_ACTION';
    return null;
}

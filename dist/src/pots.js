import { compareRanks } from './rank.js';
/** Call once betting is locked. Pass gross contributions, before any returns. */
export function buildPots(seats) {
    if (seats.length > 12)
        throw new RangeError('Too many seats');
    let total = 0;
    const gross = seats.map(({ grossPaid }) => {
        total += grossPaid;
        if (grossPaid < 0 || !Number.isSafeInteger(grossPaid) || !Number.isSafeInteger(total)) {
            throw new RangeError('Invalid contribution or chip total');
        }
        return grossPaid;
    });
    // Folded money still matches an opponent's bet. Tied leaders get no return.
    const cap = [...gross].sort((a, b) => b - a)[1] ?? 0;
    const refunds = gross.map(value => Math.max(0, value - cap));
    const net = gross.map((value, seat) => value - refunds[seat]);
    const limits = [...new Set(net)].filter(value => value > 0).sort((a, b) => a - b);
    const pots = [];
    let lower = 0;
    for (const upper of limits) {
        let amount = 0;
        const eligible = [];
        net.forEach((paid, seat) => {
            if (paid < upper)
                return;
            amount += upper - lower;
            if (!seats[seat].folded)
                eligible.push(seat);
        });
        if (!eligible.length)
            throw new Error('Pot has no eligible seat');
        const previous = pots.at(-1);
        // Eligibility is nested as the cap rises. Equal counts imply identical seats.
        if (previous && previous.eligible.length === eligible.length)
            previous.amount += amount;
        else
            pots.push({ amount, eligible });
        lower = upper;
    }
    return { pots, refunds };
}
/** The caller handles confirmation, reveal order and compulsory all-in showdown. */
export function muck(pots, seat) {
    for (const pot of pots) {
        if (pot.eligible.length > 1)
            pot.eligible = pot.eligible.filter(id => id !== seat);
    }
}
/** One runout. Index the result by pot, then by physical seat. */
export function awardPots(pots, ranks, button, seatsPerTable = 9) {
    if (seatsPerTable !== 9 && seatsPerTable !== 12)
        throw new RangeError('TABLE_SIZE');
    const validSeat = (seat) => Number.isInteger(seat) && seat >= 0 && seat < seatsPerTable;
    if (!validSeat(button))
        throw new RangeError('Invalid button');
    let total = 0;
    return pots.map(({ amount, eligible }) => {
        total += amount;
        if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(total)) {
            throw new RangeError('Invalid pot amount or chip total');
        }
        if (!eligible.length || !eligible.every(validSeat) || new Set(eligible).size !== eligible.length) {
            throw new Error('Invalid pot eligibility');
        }
        const awards = Array(seatsPerTable).fill(0);
        if (eligible.length === 1) {
            awards[eligible[0]] = amount;
            return awards;
        }
        const winners = [];
        let best;
        for (const seat of eligible) {
            const rank = ranks.get(seat);
            if (!rank?.length)
                throw new Error('Missing rank for contested pot');
            const comparison = best ? compareRanks(rank, best) : 1;
            if (comparison > 0) {
                best = rank;
                winners.length = 0;
            }
            if (comparison >= 0)
                winners.push(seat);
        }
        const share = Math.floor(amount / winners.length);
        const remainder = amount % winners.length;
        const fromLeft = (seat) => (seat - button - 1 + seatsPerTable) % seatsPerTable;
        winners.sort((a, b) => fromLeft(a) - fromLeft(b));
        winners.forEach((seat, index) => {
            awards[seat] = share + (index < remainder ? 1 : 0);
        });
        return awards;
    });
}

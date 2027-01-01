export const LEGACY_RULES = 'gdd-1.3/ordinary-1';
export const RULES = 'gdd-1.3/ordinary-2';
export const SCHEMA = 1;
const positions = {
    9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'],
    12: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'MP+2', 'LJ', 'HJ', 'CO'],
};
export function positionsFor(count) {
    if (count !== 9 && count !== 12)
        throw new RangeError('TABLE_SIZE');
    return positions[count];
}
export function scope(c) {
    return { saveId: c.saveId, mode: c.mode, handId: c.handId };
}
export function sameScope(a, b) {
    return a.saveId === b.saveId && a.mode === b.mode && a.handId === b.handId;
}
export function at(seat, delta, count) {
    return (seat + delta + count) % count;
}
export function assertSeat(n, count) {
    if (!Number.isInteger(n) || n < 0 || n >= count)
        throw new RangeError('INVALID_SEAT');
}
export const id = (s) => typeof s === 'string' && !!s.trim();
export function validate(c) {
    if (![c.saveId, c.handId, c.sessionId].every(id) || !['career', 'free'].includes(c.mode) ||
        (c.gameDay !== undefined && (!Number.isSafeInteger(c.gameDay) || c.gameDay < 0))) {
        throw new RangeError('INVALID_SCOPE');
    }
    if (!Array.isArray(c.players))
        throw new RangeError('TABLE_SIZE');
    const seats = positionsFor(c.players.length);
    assertSeat(c.humanSeat, seats.length);
    if (c.special !== undefined && typeof c.special !== 'boolean')
        throw new RangeError('INVALID_SPECIAL');
    if (c.trackEV !== undefined && typeof c.trackEV !== 'boolean')
        throw new RangeError('INVALID_TRACK_EV');
    if (![c.smallBlind, c.bigBlind].every(n => Number.isSafeInteger(n) && n > 0) || c.smallBlind > c.bigBlind) {
        throw new RangeError('INVALID_BLINDS');
    }
    const players = new Set();
    let total = 0;
    for (const p of c.players) {
        if (!p || !id(p.playerId) || players.has(p.playerId))
            throw new RangeError('INVALID_PLAYER');
        if (p.reserve !== undefined && (!Number.isSafeInteger(p.reserve) || p.reserve < 0))
            throw new RangeError('INVALID_RESERVE');
        players.add(p.playerId);
        total += p.stack;
        if (!Number.isSafeInteger(p.stack) || p.stack < 1 || !Number.isSafeInteger(total))
            throw new RangeError('INVALID_STACK');
    }
}

import { at, id, positionsFor, RULES, sameScope, scope } from './model.js';
import { legal, visibleRevision } from './table.js';
/** Only the trusted application may resolve a local player to a seat. */
export function authorized(s, who) {
    return !!who && sameScope(s.config, who) && Number.isInteger(who.seat) &&
        who.seat >= 0 && who.seat < s.seats.length && s.config.players[who.seat].playerId === who.playerId;
}
function exact(value, keys) {
    return Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}
function actionShape(a) {
    if (!a || typeof a !== 'object')
        return false;
    switch (a.type) {
        case 'straddle':
        case 'rit': return exact(a, ['type', 'accept']) && typeof a.accept === 'boolean';
        case 'insurance': return exact(a, ['type', 'cover']) && Number.isSafeInteger(a.cover) && a.cover >= 0;
        case 'check':
        case 'call':
        case 'show':
        case 'allIn': return exact(a, ['type']);
        case 'raise': return exact(a, ['type', 'raiseTo']) && typeof a.raiseTo === 'number';
        case 'bet': return exact(a, ['type', 'betTo']) && typeof a.betTo === 'number';
        case 'fold':
        case 'muck': return exact(a, ['type']) || (exact(a, ['type', 'confirmed']) && typeof a.confirmed === 'boolean');
        case 'reveal': return exact(a, ['type', 'mask']) && ['none', 'left', 'right', 'both'].includes(a.mask);
        default: return false;
    }
}
export function validRequest(c) {
    return exact(c, ['saveId', 'mode', 'handId', 'seat', 'commandId', 'promptId', 'expectedRevision', 'action']) &&
        id(c.commandId) && id(c.promptId) && Number.isSafeInteger(c.expectedRevision) && actionShape(c.action);
}
export function sameRequest(a, b) {
    // Scope, actor and command ID were matched before looking up the receipt.
    const x = a.action, y = b.action;
    return a.expectedRevision === b.expectedRevision && a.promptId === b.promptId &&
        x.type === y.type && Object.keys(x).length === Object.keys(y).length &&
        Object.entries(x).every(([k, v]) => Object.hasOwn(y, k) && Reflect.get(y, k) === v);
}
/** Every field is selected here. Public events contain no private payloads. */
export function project(s, who, rulesVersion = RULES) {
    if (!authorized(s, who))
        throw new Error('UNAUTHORIZED');
    const paid = s.seats.map(p => p.grossPaid - p.returned);
    const [high, second] = [...paid].sort((a, b) => b - a);
    const choice = legal(s, who.seat);
    const result = structuredClone(s.result);
    if (result && (s.config.special || s.config.trackEV)) {
        for (const p of result.seats)
            delete p.allInEV;
        if (result.insurance?.seat !== who.seat)
            delete result.insurance;
    }
    const privateQuote = s.phase === 'insurance' && !choice;
    const positions = positionsFor(s.seats.length);
    return {
        ...scope(s.config), rulesVersion, revision: visibleRevision(s),
        button: s.button, smallBlind: s.config.smallBlind, bigBlind: s.config.bigBlind,
        phase: privateQuote ? 'runout' : s.phase, street: s.street,
        actor: s.phase === 'rit' ? (choice ? who.seat : null) : privateQuote ? null : s.actor,
        board: [...s.board], ...(s.board2 ? { board2: [...s.board2], shared: s.shared } : {}),
        pot: paid.reduce((a, b) => a + b, 0), unmatched: high - second,
        hole: [...s.seats[who.seat].hole],
        seats: s.seats.map((p, seat) => ({
            seat, playerId: s.config.players[seat].playerId, position: positions[at(seat, -s.button, s.seats.length)],
            stack: p.stack, streetPaid: p.streetPaid, grossPaid: p.grossPaid, returned: p.returned,
            folded: p.folded, allIn: p.allIn, mucked: p.mucked, shown: [...p.shown],
        })),
        legal: choice,
        events: structuredClone(s.events), result,
    };
}

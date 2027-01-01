import { randomIndex, shuffle, standardDeck } from './cards.js';
import { act, deal, legal, prompt, runout, visibleRevision } from './table.js';
import { authorized, project, sameRequest, validRequest } from './gateway.js';
import { verify } from './invariants.js';
import { RULES, LEGACY_RULES, SCHEMA, at, assertSeat, sameScope, scope, validate, } from './model.js';
const failure = (error) => ({ ok: false, error });
/** Copy only mutable fields. Old events, cards and the configuration are immutable.
 * Pots can only change during ordinary showdown. */
function draft(s) {
    return {
        ...s, revision: s.revision + 1, round: { ...s.round },
        seats: s.seats.map(p => s.phase === 'straddle' ? { ...p, hole: [] } : { ...p }),
        ...(s.board2 ? { board2: [...s.board2] } : {}),
        pots: s.pots.map(p => ({ ...p, eligible: [...p.eligible] })), queue: [...s.queue],
        burns: [...s.burns], board: [...s.board], events: [...s.events],
    };
}
/** Trusted coordinator. Never pass this object to an NPC or UI component. */
class MemoryHand {
    #state;
    #rules;
    #commands = [];
    #receipts = new Map();
    #before;
    #submitting = false;
    constructor(config, button, deck, probe, rules = RULES) {
        this.#rules = rules;
        this.#state = deal(structuredClone(config), button, [...deck]);
        verify(this.#state);
        this.#before = probe;
    }
    get current() { return legal(this.#state); }
    get actor() { return this.#state.actor; }
    get result() { return structuredClone(this.#state.result); }
    view(who) { return project(this.#state, who, this.#rules); }
    // Only the coordinator binds a seat. Neither the engine object nor an
    // arbitrary identity selector is handed to the UI or a decision model.
    bind(who) {
        if (!authorized(this.#state, who))
            throw new Error('UNAUTHORIZED');
        const bound = { ...scope(who), seat: who.seat, playerId: who.playerId };
        return Object.freeze({
            view: () => this.view(bound),
            submit: (cmd) => this.submit(bound, cmd),
        });
    }
    snapshot() {
        const { config, button, deck } = this.#state;
        // Independent copy of the original deal catches accidental state-only
        // corruption even when the changed card has not yet been drawn.
        return {
            rulesVersion: this.#rules, schemaVersion: SCHEMA,
            opening: structuredClone({ config, button, deck }),
            state: structuredClone(this.#state), commands: structuredClone(this.#commands),
        };
    }
    submit(who, cmd) {
        if (this.#submitting)
            return failure('BUSY');
        const s = this.#state;
        if (!who || !authorized(s, who))
            return failure('UNAUTHORIZED');
        if (!cmd || !sameScope(cmd, s.config) || cmd.seat !== who.seat)
            return failure('WRONG_SCOPE');
        if (!validRequest(cmd))
            return failure('INVALID_REQUEST');
        const key = cmd.seat + '/' + cmd.commandId;
        const rev = this.#receipts.get(key);
        if (rev !== undefined) {
            return sameRequest(cmd, this.#commands[rev - 1])
                ? { ok: true, revision: rev, duplicate: true } : failure('COMMAND_CONFLICT');
        }
        if (s.phase === 'completed')
            return failure('COMPLETED');
        if (visibleRevision(s) !== cmd.expectedRevision)
            return failure('STALE_REVISION');
        if (s.rit ? !legal(s, who.seat) : s.actor !== who.seat)
            return failure('WRONG_ACTOR');
        if (cmd.promptId !== prompt(s, who.seat))
            return failure('CHOICE_EXPIRED');
        const copy = { ...cmd, action: { ...cmd.action } };
        const next = draft(s);
        const error = act(next, who.seat, copy.action, this.#rules === LEGACY_RULES);
        if (error)
            return failure(error);
        return this.#commit(next, copy, key);
    }
    // Trusted automatic transition. There is no seat API for this operation.
    runout() {
        if (this.#submitting)
            return failure('BUSY');
        const s = this.#state;
        if (s.phase !== 'runout')
            return failure('INVALID_PHASE');
        const next = draft(s);
        runout(next);
        const cmd = { ...scope(s.config), seat: -1, commandId: 'runout',
            expectedRevision: s.revision, promptId: prompt(s), action: { type: 'runout' } };
        return this.#commit(next, cmd, '-1/runout');
    }
    #commit(next, copy, key) {
        verify(next);
        // No observer receives a successful receipt until the whole change is committed.
        this.#submitting = true;
        try {
            this.#before?.(next.revision);
        }
        catch {
            return failure('COMMIT_FAILED');
        }
        finally {
            this.#submitting = false;
        }
        this.#receipts.set(key, next.revision);
        this.#commands.push(copy);
        this.#state = next;
        return { ok: true, revision: next.revision, duplicate: false };
    }
}
/** Called by the session coordinator. Never accept an arbitrary test deck here. */
export function startHand(config, previousButton) {
    validate(config);
    const count = config.players.length;
    if (previousButton !== undefined)
        assertSeat(previousButton, count);
    const button = previousButton === undefined ? randomIndex(count) : at(previousButton, 1, count);
    return new MemoryHand(config, button, shuffle(standardDeck()));
}
/** Test host only. Not exported from the package entry point. */
export function testHand(config, button, deck, probe) {
    return new MemoryHand(config, button, deck, probe);
}
// JSON snapshots may have been re-encoded with a different property order.
function equal(a, b) {
    if (a === b)
        return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
        return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
        keys.every(k => Object.hasOwn(b, k) && equal(Reflect.get(a, k), Reflect.get(b, k)));
}
/** Validate by deterministic replay into a fresh isolated instance. No external
 * effects or new randomness. A failed import never mutates the caller's data. */
export function restore(snapshot) {
    if (snapshot?.schemaVersion !== SCHEMA || (snapshot.rulesVersion !== RULES && snapshot.rulesVersion !== LEGACY_RULES))
        throw new Error('UNSUPPORTED_VERSION');
    try {
        const { config, button, deck } = snapshot.opening;
        // Finish a saved hand under its original terms, including any reserved premium.
        const hand = new MemoryHand(config, button, deck, undefined, snapshot.rulesVersion);
        if (!Array.isArray(snapshot.commands) || snapshot.commands.length !== snapshot.state.revision)
            throw new Error();
        for (const cmd of snapshot.commands) {
            if (cmd.seat === -1) {
                if (!hand.runout().ok)
                    throw Error();
                continue;
            }
            const who = { ...scope(config), seat: cmd.seat, playerId: config.players[cmd.seat].playerId };
            const receipt = hand.submit(who, cmd);
            if (!receipt.ok || receipt.duplicate)
                throw new Error();
        }
        if (equal(hand.snapshot(), snapshot))
            return hand;
    }
    catch {
        // Only the private recovery layer sees the snapshot, never include it in errors.
    }
    throw new Error('INVALID_SNAPSHOT');
}

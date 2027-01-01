import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyBet, nextActor, quote, type BetAction, type Bettor, type Round } from '#engine/betting'

function player(total = 1_000, posted = 0): Bettor {
  return {
    stack: total - posted, streetPaid: posted, grossPaid: posted,
    folded: false, allIn: total === posted, lastActedTo: null,
  }
}

function preflop(big = 100): Round {
  return { target: big, increment: big, lastAggressor: null }
}

function flop(): Round {
  return { target: 0, increment: 100, lastAggressor: null }
}

function act(seats: Bettor[], round: Round, id: number, action: BetAction, human = false) {
  assert.equal(applyBet(seats, round, id, action, human), null)
}

function reject(
  seats: Bettor[], round: Round, id: number, action: BetAction, reason: string,
) {
  const before = structuredClone({ seats, round })
  assert.equal(applyBet(seats, round, id, action, true), reason)
  assert.deepEqual({ seats, round }, before)
}

test('B01–B02 · full raise sizes use the last increase, not the entire price', () => {
  for (const raiseTo of [199, 200, 201]) {
    const seats = [player(), player()]
    const r = preflop()
    if (raiseTo === 199) reject(seats, r, 0, { type: 'raise', raiseTo }, 'INVALID_TARGET')
    else act(seats, r, 0, { type: 'raise', raiseTo })
  }
  const seats = [player(2_000), player(2_000)]
  const r = preflop()
  act(seats, r, 0, { type: 'raise', raiseTo: 300 })
  assert.equal(r.increment, 200)
  act(seats, r, 1, { type: 'raise', raiseTo: 700 })
  assert.deepEqual(r, { target: 700, increment: 400, lastAggressor: 1 })
  assert.equal(quote(seats, r, 0).minTo, 1_100)
})

test('B03–B04 · subtract prior chips and cap a call at the remaining stack', () => {
  const seats = [player(900, 100), player(180, 100)]
  const r = preflop()
  act(seats, r, 0, { type: 'raise', raiseTo: 500 })
  assert.equal(seats[0].stack, 400)
  assert.equal(seats[0].grossPaid, 500)
  const q = quote(seats, r, 1)
  assert.deepEqual([q.owed, q.callAmount, q.maxTo], [400, 80, 180])
  act(seats, r, 1, { type: 'call' })
  assert.equal(seats[1].allIn, true)
  assert.equal(seats[1].streetPaid, 180)
  assert.equal(r.lastAggressor, 0)
  assert.equal(nextActor(seats, r, 1), null)
})

for (const finalPrice of [400, 499, 500, 501]) {
  test(`B05–B07 · successive short raises to ${finalPrice} reopen individually`, () => {
    const seats = [
      player(), player(1_000, 50), player(1_000, 100),
      player(), player(), player(400), player(), player(finalPrice), player(),
    ]
    const r = preflop()
    act(seats, r, 3, { type: 'raise', raiseTo: 300 })
    act(seats, r, 4, { type: 'call' })
    act(seats, r, 5, { type: 'allIn' })
    assert.equal(quote(seats, r, 6).minTo, 600)
    act(seats, r, 6, { type: 'call' })
    act(seats, r, 7, finalPrice === 400 ? { type: 'fold' } : { type: 'allIn' })
    for (const id of [8, 0, 1, 2]) act(seats, r, id, { type: 'fold' })
    assert.equal(nextActor(seats, r, 2), 3)
    const q = quote(seats, r, 3)
    assert.equal(q.owed, finalPrice - 300)
    assert.equal(q.minTo, finalPrice < 500 ? null : finalPrice + 200)
    assert.equal(q.canRaise, finalPrice >= 500)
    if (finalPrice < 500) reject(seats, r, 3, { type: 'allIn' }, 'RAISE_CLOSED')
    act(seats, r, 3, { type: 'call' })
    act(seats, r, 4, { type: 'call' })
    if (finalPrice > 400) {
      assert.equal(nextActor(seats, r, 4), 6)
      assert.equal(quote(seats, r, 6).owed, finalPrice - 400)
      reject(seats, r, 6, { type: 'allIn' }, 'RAISE_CLOSED')
      act(seats, r, 6, { type: 'call' })
    }
    assert.equal(nextActor(seats, r, 6), null)
  })
}

test('B08 · a short opening bet does not reopen for the checker', () => {
  const seats = [player(), player(60), player()]
  const r = flop()
  act(seats, r, 0, { type: 'check' })
  assert.equal(quote(seats, r, 1).shortAllIn, true)
  act(seats, r, 1, { type: 'allIn' })
  assert.deepEqual(r, { target: 60, increment: 100, lastAggressor: 1 })
  for (const raiseTo of [100, 159]) {
    reject(seats, r, 2, { type: 'raise', raiseTo }, 'INVALID_TARGET')
  }
  act(structuredClone(seats), { ...r }, 2, { type: 'raise', raiseTo: 160 })
  act(seats, r, 2, { type: 'call' })
  assert.deepEqual(quote(seats, r, 0).types, ['fold', 'call'])
})

test('B08 · a short opening uses the explicit all-in option; quotes are read-only', () => {
  const seats = [player(60), player(), player()]
  const r = flop()
  const before = structuredClone({ seats, r })
  const q = quote(seats, r, 0)
  assert.deepEqual(q.types, ['fold', 'check', 'allIn'])
  assert.equal(q.minTo, null)
  assert.equal(q.maxTo, 60)
  q.types.length = 0
  assert.deepEqual(quote(seats, r, 0).types, ['fold', 'check', 'allIn'])
  assert.deepEqual({ seats, r }, before)
  reject(seats, r, 0, { type: 'bet', betTo: 60 }, 'INVALID_TARGET')
  reject(seats, r, 0, { type: 'call' }, 'INVALID_ACTION')
  act(seats, r, 0, { type: 'allIn' })
  assert.equal(r.increment, 100)
})

test('B09 · a sole player faces the live all-in, ignoring larger folded chips', () => {
  const seats = [player(300), player(), player(1_000, 500)]
  seats[2].folded = true
  const r = preflop()
  act(seats, r, 0, { type: 'allIn' })
  assert.equal(nextActor(seats, r, 0), 1)
  const q = quote(seats, r, 1)
  assert.deepEqual([q.target, q.maxTo, q.canRaise], [300, 300, false])
  reject(seats, r, 1, { type: 'raise', raiseTo: 500 }, 'RAISE_CLOSED')
  reject(seats, r, 1, { type: 'allIn' }, 'RAISE_CLOSED')
  act(seats, r, 1, { type: 'call' })
  assert.equal(nextActor(seats, r, 1), null)
  assert.deepEqual(quote(seats, r, 1).types, [])
})

test('B10 · two remaining stacks can bet on the next street', () => {
  const seats = [player(200), player(), player()]
  const r = preflop()
  act(seats, r, 0, { type: 'allIn' })
  act(seats, r, 1, { type: 'call' })
  act(seats, r, 2, { type: 'call' })
  assert.equal(nextActor(seats, r, 2), null)
  for (const seat of seats) {
    seat.streetPaid = 0
    seat.lastActedTo = null
  }
  const f = flop()
  assert.equal(nextActor(seats, f, 2), 1)
  assert.equal(quote(seats, f, 1).minTo, 100)
  act(seats, f, 1, { type: 'bet', betTo: 150 })
  assert.equal(quote(seats, f, 2).minTo, 300)
  assert.equal(seats[1].grossPaid, 350)
})

test('B11 · bad amounts and unavailable actions leave the draft intact', () => {
  const seats = [player(), player(), player(100, 100)]
  const r = preflop()
  for (const raiseTo of [-1, 0, 200.01, 1_001, 2 ** 53, Infinity, NaN]) {
    reject(seats, r, 0, { type: 'raise', raiseTo }, 'INVALID_TARGET')
  }
  reject(seats, r, 0, { type: 'check' }, 'INVALID_ACTION')
  reject(seats, r, 0, { type: 'bet', betTo: 200 }, 'INVALID_ACTION')
  reject(seats, r, 2, { type: 'fold' }, 'WRONG_ACTOR')
  reject(seats, r, 9, { type: 'fold' }, 'WRONG_ACTOR')
})

test('B11 · a full raise beyond the integer range is never quoted', () => {
  const high = 2 ** 52
  const seats = [player(high + 1), player(200)]
  const q = quote(seats, preflop(high), 0)
  assert.equal(q.minTo, null)
  assert.equal(q.callAmount, high)
  assert.equal(q.maxTo, high + 1)
  assert.equal(q.shortAllIn, true)
})

test('B14 · two live stacks still face a nominal 100 when a blind is short', () => {
  for (const bb of [60, 100]) {
    const seats = [player(), player(30, 30), player(bb, bb), player()]
    const r = preflop()
    assert.equal(nextActor(seats, r, 2), 3)
    const q = quote(seats, r, 3)
    assert.deepEqual([q.callAmount, q.minTo], [100, 200])
  }
})

test('B15 · no empty action for a sole SB ahead of an all-in blind', () => {
  const seats = [player(1_000, 50), player(40, 40)]
  assert.equal(nextActor(seats, preflop(), 1), null)
  assert.deepEqual(quote(seats, preflop(), 0).types, [])
})

test('B16 · preserve the BB option and require confirmation only from a human', () => {
  const seats = [player(1_000, 50), player(1_000, 100)]
  const r = preflop()
  act(seats, r, 0, { type: 'call' })
  assert.equal(nextActor(seats, r, 0), 1)
  assert.deepEqual(quote(seats, r, 1).types, ['fold', 'check', 'raise', 'allIn'])
  reject(seats, r, 1, { type: 'fold' }, 'CONFIRM_REQUIRED')
  reject(seats, r, 1, { type: 'fold', confirmed: false }, 'CONFIRM_REQUIRED')
  act(structuredClone(seats), { ...r }, 1, { type: 'fold' })
  act(seats, r, 1, { type: 'fold', confirmed: true }, true)
  assert.equal(nextActor(seats, r, 1), null)
  reject(seats, r, 1, { type: 'fold', confirmed: true }, 'WRONG_ACTOR')
})

test('B17 · cumulative 99 vs 100 after a check', () => {
  for (const total of [99, 100]) {
    const seats = [player(), player(60), player(total), player()]
    const r = flop()
    act(seats, r, 0, { type: 'check' })
    act(seats, r, 1, { type: 'allIn' })
    act(seats, r, 2, { type: 'allIn' })
    act(seats, r, 3, { type: 'call' })
    assert.equal(nextActor(seats, r, 3), 0)
    assert.equal(quote(seats, r, 0).minTo, total === 99 ? null : 200)
  }
})

for (const left of [30, 10, 5]) {
  test(`B15/B19 · sole SB with ${left} left and a 60 short BB`, () => {
    const seats = [player(50 + left, 50), player(60, 60)]
    const r = preflop()
    assert.equal(nextActor(seats, r, 1), 0)
    const q = quote(seats, r, 0)
    assert.equal(q.owed, 10)
    assert.equal(q.callAmount, Math.min(left, 10))
    assert.equal(q.canRaise, false)
    assert.equal(q.types.includes('allIn'), left <= 10)
    if (left > 10) reject(seats, r, 0, { type: 'allIn' }, 'RAISE_CLOSED')
    else act(structuredClone(seats), { ...r }, 0, { type: 'allIn' })
    act(structuredClone(seats), { ...r }, 0, { type: 'fold' }, true)
    act(seats, r, 0, { type: 'call' })
    assert.equal(seats[0].grossPaid, 50 + Math.min(left, 10))
    assert.equal(nextActor(seats, r, 0), null)
  })
}

// §8.1: independently enumerate every integer raise near the boundary for
// 224 blind/depth configurations. All values here are test fixtures.
for (const big of [2, 4, 6]) {
  for (let posted = 1; posted <= big; posted++) {
    for (let stack = 1; stack <= 4 * big; stack++) {
      test(`B01/B14 · blind ${big}, BB posts ${posted}, UTG has ${stack}`, () => {
        const seats = Array.from({ length: 9 }, () => player())
        seats[1] = player(100, big / 2)
        seats[2] = player(posted, posted)
        seats[3] = player(stack)
        const r = preflop(big)
        const q = quote(seats, r, 3)
        assert.equal(q.owed, big)
        assert.equal(q.callAmount, Math.min(big, stack))
        assert.equal(q.minTo, stack >= 2 * big ? 2 * big : null)
        assert.equal(q.maxTo, stack)
        assert.equal(q.shortAllIn, stack > big && stack < 2 * big)
        assert.equal(q.types.includes('raise'), stack >= 2 * big)
        for (let raiseTo = 1; raiseTo <= stack + 1; raiseTo++) {
          const copy = seats.map(seat => ({ ...seat }))
          const round = { ...r }
          const result = applyBet(copy, round, 3, { type: 'raise', raiseTo }, true)
          assert.equal(result === null, raiseTo >= 2 * big && raiseTo <= stack)
          if (result !== null) {
            assert.deepEqual(copy[3], seats[3])
            assert.deepEqual(round, r)
          }
        }
        act(seats, r, 3, { type: 'allIn' })
        assert.equal(seats[3].stack, 0)
        assert.equal(seats[3].grossPaid, stack)
        assert.equal(r.target, Math.max(big, stack))
        assert.equal(r.increment, Math.max(big, stack - big))
        assert.equal(r.lastAggressor, stack > big ? 3 : null)
      })
    }
  }
}

import assert from 'node:assert/strict'
import { awardPots, buildPots, muck, type Pot } from '#engine/pots'
import { test } from 'node:test'

function seats(gross: number[], folded: number[] = []) {
  return gross.map((grossPaid, i) => ({ grossPaid, folded: folded.includes(i) }))
}

function row(...values: number[]) {
  return values.concat(Array<number>(9 - values.length).fill(0))
}

const deep = [100, 300, 500, 800, 1000]
const draw = new Map([[0, [4, 9]], [1, [4, 9]], [2, [4, 9]]])

test('PT01: cap at the second contribution, retaining four pots', () => {
  const input = seats(deep)
  const result = buildPots(input)
  assert.deepEqual(input, seats(deep))
  assert.deepEqual(result, {
    refunds: [0, 0, 0, 0, 200],
    pots: [
      { amount: 500, eligible: [0, 1, 2, 3, 4] },
      { amount: 800, eligible: [1, 2, 3, 4] },
      { amount: 600, eligible: [2, 3, 4] },
      { amount: 600, eligible: [3, 4] },
    ],
  })
})

test('PT02: folded 800 still matches the 1000 leader, refund separate from award', () => {
  const { refunds, pots } = buildPots(seats(deep, [3]))
  const ranks = new Map([[0, [5, 11]], [1, [4, 11]], [2, [4, 9]], [4, [3, 13]]])
  const paid = awardPots(pots, ranks, 0)
  assert.deepEqual(refunds, [0, 0, 0, 0, 200])
  assert.deepEqual(paid, [row(500), row(0, 800), row(0, 0, 600), row(0, 0, 0, 0, 600)])
  const net = deep.map((value, i) => paid.reduce((sum, part) => sum + part[i], refunds[i] - value))
  assert.deepEqual(net, [400, 500, 100, -800, -200])
})

test('PT03: dead money with identical eligibility is merged before splitting', () => {
  const { pots } = buildPots(seats([100, 100, 40], [2]))
  assert.deepEqual(pots, [{ amount: 240, eligible: [0, 1] }])
  assert.deepEqual(awardPots(pots, draw, 8), [row(120, 120)])
})

test('PT04: tied main pot and a sole side pot winner by kicker', () => {
  const { pots } = buildPots(seats([100, 200, 200]))
  const ranks = new Map([[0, [1, 7, 14, 9, 8]], [1, [1, 7, 14, 9, 6]], [2, [1, 7, 14, 9, 8]]])
  assert.deepEqual(awardPots(pots, ranks, 1), [row(150, 0, 150), row(0, 0, 200)])
})

test('PT05: two odd chips clockwise from button left, including wraparound', () => {
  const { pots } = buildPots(seats([100, 100, 100, 2], [3]))
  assert.deepEqual(awardPots(pots, draw, 8), [row(101, 101, 100)])
  assert.deepEqual(awardPots(pots, draw, 0), [row(100, 101, 101)])
  assert.deepEqual(awardPots(pots, draw, 1), [row(101, 100, 101)])
})

test('PT06: confirmed heads-up muck locks the survivor without requiring a rank', () => {
  const { pots } = buildPots(seats([10, 10]))
  muck(pots, 1)
  muck(pots, 0)
  assert.deepEqual(awardPots(pots, new Map(), 2), [row(20)])
})

test('PT07: matched bets stay in full, a folded response returns only the excess', () => {
  assert.deepEqual(buildPots(seats([80, 80])).refunds, [0, 0])
  assert.deepEqual(buildPots(seats([80, 50], [1])), {
    pots: [{ amount: 100, eligible: [0] }], refunds: [30, 0],
  })
})

test('PT08: nine-handed maximum of eight tiers', () => {
  const { pots } = buildPots(seats([1, 2, 3, 4, 5, 6, 7, 8, 8]))
  assert.deepEqual(pots.map(pot => pot.amount), [9, 8, 7, 6, 5, 4, 3, 2])
  assert.deepEqual(pots[7].eligible, [7, 8])
})

test('PT09: four height bands form one pot, avoiding a spurious 104/102 split', () => {
  const { pots } = buildPots(seats([100, 100, 1, 2, 3], [2, 3, 4]))
  assert.deepEqual(pots, [{ amount: 206, eligible: [0, 1] }])
  assert.deepEqual(awardPots(pots, draw, 8), [row(103, 103)])
})

test('PT10: a muck removes every contested claim but preserves a locked side pot', () => {
  const { pots } = buildPots(seats([50, 100, 150, 150], [3]))
  muck(pots, 2)
  muck(pots, 2)
  assert.deepEqual(pots.map(pot => pot.eligible), [[0, 1], [1], [2]])
  assert.deepEqual(awardPots(pots, draw, 0), [row(100, 100), row(0, 150), row(0, 0, 100)])
})

test('PT11: short all-in caller caps the matched amount at 600 each', () => {
  assert.deepEqual(buildPots(seats([1000, 600])), {
    pots: [{ amount: 1200, eligible: [0, 1] }], refunds: [400, 0],
  })
})

test('stop settlement on missing eligibility, invalid chips or missing ranks', () => {
  for (const amount of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => buildPots(seats([amount, 1])))
  }
  assert.throws(() => buildPots(seats([10, 20, 20], [1, 2])))
  assert.throws(() => awardPots([{ amount: 1, eligible: [] }], draw, 8))
  assert.throws(() => awardPots([{ amount: 2, eligible: [0, 0] }], draw, 8))
  assert.throws(() => awardPots([{ amount: 2, eligible: [0, 3] }], draw, 8))
})

test('independent per-chip oracle over all 4096 four-seat ledgers at depths 0–3', () => {
  for (let code = 0; code < 4096; code++) {
    // Three bits per seat: two for the contribution, one for folded status.
    const input = [0, 3, 6, 9].map(shift => ({
      grossPaid: (code >> shift) & 3, folded: Boolean((code >> shift) & 4),
    }))
    const refunds = [0, 0, 0, 0]
    const groups = new Map<string, Pot>()
    for (let chip = 1; chip <= 3; chip++) {
      const contributors = [0, 1, 2, 3].filter(i => input[i].grossPaid >= chip)
      if (contributors.length === 0) break
      if (contributors.length === 1) {
        refunds[contributors[0]]++
        continue
      }
      const eligible = contributors.filter(i => !input[i].folded)
      const key = eligible.join(',')
      const pot = groups.get(key) ?? { amount: 0, eligible }
      pot.amount += contributors.length
      groups.set(key, pot)
    }
    if (groups.has('')) assert.throws(() => buildPots(input), /no eligible seat/)
    else assert.deepEqual(buildPots(input), { refunds, pots: [...groups.values()] })
  }
})

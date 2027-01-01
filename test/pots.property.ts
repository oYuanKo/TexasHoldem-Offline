import assert from 'node:assert/strict'
import fc from 'fast-check'
import { test } from 'node:test'
import { awardPots, buildPots } from '#engine/pots'

const seat = fc.record({
  grossPaid: fc.integer({ min: 0, max: 1000 }),
  folded: fc.boolean(),
  strength: fc.integer({ min: 1, max: 4 }),
})
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

for (const size of [9,12]) test(size+' seats | rotating players and button together preserves every payout, including odd chips', () => {
  const table = fc.array(seat, { minLength: size, maxLength: size })
  const button = fc.integer({ min: 0, max: size-1 })
  fc.assert(fc.property(table, button, button, (input, btn, rotation) => {
    const largest = Math.max(...input.map(person => person.grossPaid))
    // Keep at least one live player in each layer. Zero-contribution seats are allowed.
    const players = input.map(p => ({ ...p, folded: p.grossPaid < largest && p.folded }))
    const { pots, refunds } = buildPots(players)
    const ranks = new Map<number, number[]>(players.map((p, i) => [i, [p.strength]]))
    const awards = awardPots(pots, ranks, btn, size)
    assert.equal(sum(refunds) + sum(awards.flat()), sum(players.map(p => p.grossPaid)))
    pots.forEach(({ amount, eligible }, index) => {
      const paid = awards[index]
      const best = Math.max(...eligible.map(i => players[i].strength))
      const winners = eligible.filter(i => players[i].strength === best)
      assert.equal(sum(paid), amount)
      paid.forEach((value, i) => {
        if (!winners.includes(i)) assert.equal(value, 0)
        else assert.ok([Math.floor(amount / winners.length), Math.ceil(amount / winners.length)].includes(value))
      })
    })

    const rotate = <T>(values: T[]) => values.slice(rotation).concat(values.slice(0, rotation))
    const rotated = buildPots(rotate(players))
    const rotatedRanks = new Map<number, number[]>(rotate(players).map((p, i) => [i, [p.strength]]))
    assert.deepEqual(rotated.refunds, rotate(refunds))
    assert.deepEqual(awardPots(rotated.pots, rotatedRanks, (btn - rotation + size) % size, size), awards.map(rotate))
  }), { numRuns: 1000, seed: 20261226 })
})

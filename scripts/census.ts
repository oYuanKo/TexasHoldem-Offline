import assert from 'node:assert/strict'
import { standardDeck } from '#engine/cards'
import { categories, rankFive } from '#engine/rank'

// Test Spec §3. For each category, every distinct comparison vector should
// occur in exactly the indicated number of physical suit assignments.
const expected = [1_302_540, 1_098_240, 123_552, 54_912, 10_200, 5_108, 3_744, 624, 40]
const perVector = [4 ** 5 - 4, 6 * 4 ** 3, 6 * 6 * 4, 4 * 4 ** 2, 4 ** 5 - 4, 4, 4 * 6, 4, 4]
const counts = expected.map(() => 0)
const vectors = expected.map(() => new Map<string, number>())
const deck = standardDeck()
const started = performance.now()
for (let a = 0; a < 48; a++) {
  for (let b = a + 1; b < 49; b++) {
    for (let c = b + 1; c < 50; c++) {
      for (let d = c + 1; d < 51; d++) {
        for (let e = d + 1; e < 52; e++) {
          const rank = rankFive([deck[a], deck[b], deck[c], deck[d], deck[e]])
          const byRank = vectors[rank[0]]
          const key = rank.join(',')
          counts[rank[0]]++
          byRank.set(key, (byRank.get(key) ?? 0) + 1)
        }
      }
    }
  }
}

console.table(categories.map((category, i) => ({
  category, expected: expected[i], actual: counts[i], distinct: vectors[i].size,
})))
assert.deepEqual(counts, expected)
vectors.forEach((ranks, i) => {
  for (const [key, count] of ranks) assert.equal(count, perVector[i], 'Incorrect multiplicity for ' + key)
})
const total = counts.reduce((sum, n) => sum + n, 0)
const strengths = vectors.reduce((sum, m) => sum + m.size, 0)
assert.equal(total, 2_598_960)
assert.equal(strengths, 7_462)
console.log({ total, strengths, elapsedMs: Math.round(performance.now() - started) })

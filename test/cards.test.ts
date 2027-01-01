import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertDeck, randomIndex, shuffle, standardDeck } from '#engine/cards'
import { compareRanks, rankFive, rankSeven } from '#engine/rank'

const five = (text: string) => rankFive(text.split(' '))
const seven = (text: string) => rankSeven(text.split(' '))

test('K01 | exactly 52 different physical cards', () => {
  const deck = standardDeck()
  assertDeck(deck)
  assert.equal(deck.length, 52)
  assert.equal(new Set(deck).size, 52)
  for (const id of deck) assert.match(id, /^[2-9TJQKA][shdc]$/)
  const tail = deck.slice(1)
  assert.throws(() => assertDeck(tail), /CARD_COUNT/)
  assert.throws(() => assertDeck([...deck, 'As']), /CARD_COUNT/)
  assert.throws(() => assertDeck([tail[0], ...tail]), /DUPLICATE_CARD/)
  for (const id of ['1s', '10h', 'AR', 'ah', 'As ', 'As\n', '']) {
    assert.throws(() => assertDeck([id, ...tail]), /INVALID_CARD/)
  }
  delete deck[1]
  assert.throws(() => assertDeck(deck), /INVALID_CARD/)
  assertDeck(standardDeck())
})

test('K02 | all 24 draw paths yield distinct four-card permutations', () => {
  const cards = Object.freeze([1, 2, 3, 4])
  const results = new Set<string>()
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 2; k++) {
        const bounds: number[] = []
        const draws = [i, j, k]
        const output = shuffle(cards, bound => {
          bounds.push(bound)
          return draws.shift()!
        })
        assert.deepEqual(bounds, [4, 3, 2])
        results.add(output.join(''))
        assert.deepEqual(output.sort(), cards)
      }
    }
  }
  assert.equal(results.size, 24)
  for (const n of [-1, 0.5, 4, NaN, Infinity]) {
    assert.throws(() => shuffle(cards, () => n), /INVALID_INDEX/)
  }
  assert.deepEqual(shuffle([], () => { throw new Error('unexpected draw') }), [])
})

test('K02 | rejection sampling discards only the incomplete interval', () => {
  for (const bound of [-1, 0, 0.5, NaN, Infinity, 2 ** 32 + 1]) {
    assert.throws(() => randomIndex(bound), /INVALID_BOUND/)
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!
  const words = [0xffff_ffff, 0xffff_fffe, 0, 0xffff_ffff, 0xffff_ffff]
  const mock = {
    getRandomValues(out: Uint32Array) {
      assert.ok(words.length > 0)
      out[0] = words.shift()!
      return out
    },
  }
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: mock })
  try {
    assert.equal(randomIndex(3), 2)
    assert.equal(words.length, 3)
    assert.equal(randomIndex(3), 0)
    assert.equal(randomIndex(2 ** 32), 0xffff_ffff)
    assert.equal(randomIndex(1), 0)
    assert.equal(words.length, 0)
  } finally {
    Object.defineProperty(globalThis, 'crypto', previous)
  }
  assertDeck(shuffle(standardDeck()))
})

test('K03 | unrelated draws cannot change the injected deck stream', () => {
  const deal = () => shuffle(standardDeck(), bound => Math.floor(bound / 2))
  const before = deal()
  for (let i = 0; i < 30; i++) randomIndex(9)
  assert.deepEqual(deal(), before)
})

test('K07 | low ace, no wraparound, suits do not break ties', () => {
  const wheel = five('As 2d 3c 4h 5c')
  assert.deepEqual(wheel, [4, 5])
  assert.equal(compareRanks(wheel, five('2d 3h 4s 5h 6d')), -1)
  assert.deepEqual(five('Qh Kc As 2d 3s'), [0, 14, 13, 12, 3, 2])
  assert.deepEqual(five('As 2s 3s 4s 5s'), [8, 5])
  assert.equal(compareRanks(wheel, five('5s 3h 2c 4s Ad')), 0)
})

test('K08 | two trips and three pairs', () => {
  assert.deepEqual(seven('As Ah Ad Kc Kd Kh 2s'), [6, 14, 13])
  assert.deepEqual(seven('As Ah Kc Kd Qc Qs 2s'), [2, 14, 13, 12])
})

test('K09 | board plays, royal flush is an ace-high straight flush', () => {
  const board = 'Ts Js Qs Ks As'
  const a = seven(board + ' 2c 3d')
  assert.deepEqual(a, [8, 14])
  assert.equal(compareRanks(a, seven(board + ' Ah Ad')), 0)
})

test('K10 | board quads, kicker and input permutation', () => {
  const a = seven('9c 9d 9h 9s 2s Ac 3c')
  assert.deepEqual(a, [7, 9, 14])
  assert.equal(compareRanks(a, seven('9c 9d 9h 9s 2s Kc Qd')), 1)
  assert.deepEqual(a, seven('3c 9s Ac 9d 9c 2s 9h'))
})

test('K11 | fifth flush card and third kicker count', () => {
  assert.equal(compareRanks(five('Ah Kh 9h 7h 4h'), five('As Ks 9s 7s 3s')), 1)
  assert.equal(compareRanks(five('6s 6h Ac Kd 2s'), five('6c 6d Ah Ks 3s')), -1)
})

test('K13 | all nine category vectors and the 36 pairings in both directions', () => {
  const examples: [string, number[]][] = [
    ['9s Ts Js Qs Ks', [8, 13]],
    ['2s 2c 2h 2d 3s', [7, 2, 3]],
    ['3s 3d 3h 4c 4s', [6, 3, 4]],
    ['2h 4h 7h 9h Qh', [5, 12, 9, 7, 4, 2]],
    ['Tc Jd Qh Ks Ac', [4, 14]],
    ['5c 5h 5d As Kc', [3, 5, 14, 13]],
    ['6h 6c 9d 9s Ah', [2, 9, 6, 14]],
    ['7d 7c As Kc Qh', [1, 7, 14, 13, 12]],
    ['As Kd Qc Jh 9s', [0, 14, 13, 12, 11, 9]],
  ]
  const ranks = examples.map(([cards, vector]) => {
    const actual = five(cards)
    assert.deepEqual(actual, vector)
    return actual
  })
  for (const [i, a] of ranks.entries()) {
    for (const [j, b] of ranks.entries()) assert.equal(compareRanks(a, b), Math.sign(j - i))
  }
})

test('invalid comparison inputs cannot reach a payout', () => {
  assert.throws(() => five('As Ah 3c 4d'), /CARD_COUNT/)
  assert.throws(() => seven('9s Js 9s Ks Ad 4h 3c'), /DUPLICATE_CARD/)
  assert.throws(() => seven('9s Js Ts Ks Ad 4h 3x'), /INVALID_CARD/)
})

// Independent oracle: evaluate all seven ranks and suit histograms directly.
// No five-card subsets, ordered adjacency tests, or production comparison helpers.
function fromCounts(cards: string[]): number[] {
  const ranks = (ids: string[]) => ids.map(id => '--23456789TJQKA'.indexOf(id[0]))
  const values = ranks(cards)
  const distinct = [...new Set(values)].sort((a, b) => b - a)
  const groups = (size: number) => distinct.filter(n => values.filter(x => x === n).length >= size)
  const others = (...used: number[]) => distinct.filter(n => !used.includes(n))
  const straight = (ns: number[]) => {
    const seen = new Set(ns)
    if (seen.has(14)) seen.add(1)
    for (let top = 14; top >= 5; top--) {
      if ([0, 1, 2, 3, 4].every(step => seen.has(top - step))) return top
    }
    return 0
  }
  const flush = [...'cdhs'].map(s => ranks(cards.filter(id => id[1] === s)))
    .find(ns => ns.length >= 5)
  const [quad] = groups(4)
  const [trips] = groups(3)
  const pairs = groups(2)
  const boatPair = pairs.find(n => n !== trips)
  if (flush && straight(flush)) return [8, straight(flush)]
  if (quad) return [7, quad, others(quad)[0]]
  if (trips && boatPair) return [6, trips, boatPair]
  if (flush) return [5, ...flush.sort((a, b) => b - a).slice(0, 5)]
  if (straight(values)) return [4, straight(values)]
  if (trips) return [3, trips, ...others(trips).slice(0, 2)]
  if (pairs.length > 1) return [2, pairs[0], pairs[1], others(pairs[0], pairs[1])[0]]
  if (pairs.length) return [1, pairs[0], ...others(pairs[0]).slice(0, 3)]
  return [0, ...distinct.slice(0, 5)]
}

test('M07 | 10,000 seven-card hands agree with a direct seven-card oracle', () => {
  // Test-only deterministic fixture stream. Also guarantee rare classes occur.
  const fixtures = [
    '2c 3c 4c 5c 6c 7c 8c', 'As Ah Ad Ac 2d 2h 2c',
    'Kh Jh 8h 7h 5h 3h 2h', 'Qd Qc Qh 3d 3c 3h As',
  ]
  const deck = standardDeck()
  let word = 0x20261226
  const draw = (bound: number) => {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0
    return Math.floor(word * bound / 2 ** 32)
  }
  const seen = new Set<number>()
  for (let i = 0; i < 10_000; i++) {
    const cards = fixtures[i]?.split(' ') ?? shuffle(deck, draw).slice(0, 7)
    const expected = fromCounts(cards)
    seen.add(expected[0])
    assert.deepEqual(rankSeven(cards), expected, cards.join(' '))
    const permuted = cards.map(id => id[0] + 'hdcs'['shdc'.indexOf(id[1])])
    assert.deepEqual(rankSeven(permuted.reverse()), expected, cards.join(' '))
  }
  assert.equal(seen.size, 9)
})

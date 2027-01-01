import { assertCards, RANKS, type Card } from './cards.js'

/** M07. Larger category first, then larger tie breakers. Suits never break ties. */
export const categories = [
  'highCard', 'onePair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush',
] as const

export function compareRanks(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return Math.sign(a[i] - b[i])
  }
  return Math.sign(a.length - b.length)
}

type Face = { value: number; suit: string }

function sorted(cards: readonly Card[], size: number): Face[] {
  assertCards(cards, size)
  return cards
    .map(id => ({ value: RANKS.indexOf(id[0]) + 2, suit: id[1] }))
    .sort((a, b) => b.value - a.value)
}

// A subset of a sorted hand is already sorted. Duplicate ranks must be adjacent,
// so the kicker positions are determined by the location of each group.
function evaluate(a: Face, b: Face, c: Face, d: Face, e: Face): number[] {
  const x = a.value, y = b.value, z = c.value, u = d.value, v = e.value
  const flush = a.suit === b.suit && a.suit === c.suit && a.suit === d.suit && a.suit === e.suit
  if (x > y && y > z && z > u && u > v) {
    const wheel = x === 14 && y === 5 && v === 2
    if (wheel || x - v === 4) return [flush ? 8 : 4, wheel ? 5 : x]
    return [flush ? 5 : 0, x, y, z, u, v]
  }

  if (x === u) return [7, x, v]
  if (y === v) return [7, y, x]
  if (x === z) return u === v ? [6, x, u] : [3, x, u, v]
  if (z === v) return x === y ? [6, z, x] : [3, z, x, y]
  if (y === u) return [3, y, x, v]

  if (x === y) {
    if (z === u) return [2, x, z, v]
    if (u === v) return [2, x, u, z]
    return [1, x, z, u, v]
  }
  if (y === z) return u === v ? [2, y, u, x] : [1, y, x, u, v]
  if (z === u) return [1, z, x, y, v]
  return [1, u, x, y, z]
}

export function rankFive(cards: readonly Card[]): number[] {
  const [a, b, c, d, e] = sorted(cards, 5)
  return evaluate(a, b, c, d, e)
}

// Precompute all C(7,5) subsets, including the five community cards alone.
const subsets: number[][] = []
for (let i = 0; i < 6; i++) {
  for (let j = i + 1; j < 7; j++) {
    subsets.push([0, 1, 2, 3, 4, 5, 6].filter(n => n !== i && n !== j))
  }
}

export function rankSeven(cards: readonly Card[]): number[] {
  const hand = sorted(cards, 7)
  let best: number[] = []
  for (const [a, b, c, d, e] of subsets) {
    const rank = evaluate(hand[a], hand[b], hand[c], hand[d], hand[e])
    if (compareRanks(rank, best) > 0) best = rank
  }
  return best
}

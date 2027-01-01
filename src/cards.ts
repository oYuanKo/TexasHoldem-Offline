/** M01. Exactly two characters, e.g. "As", "Td". */
export type Card = string
export const RANKS = '23456789TJQKA'
const deck = [...RANKS].flatMap(rank => [...'shdc'].map(suit => rank + suit))
const valid = new Set(deck)

export function standardDeck(): Card[] {
  return deck.slice()
}

/** Validate physical identity as well as syntax, including sparse arrays. */
export function assertCards(cards: readonly Card[], count: number): void {
  if (!Array.isArray(cards) || cards.length !== count) throw new RangeError('CARD_COUNT')
  const seen = new Set<Card>()
  for (const card of cards) {
    if (!valid.has(card)) throw new RangeError('INVALID_CARD')
    if (seen.has(card)) throw new RangeError('DUPLICATE_CARD')
    seen.add(card)
  }
}

export function assertDeck(cards: readonly Card[]): void {
  assertCards(cards, deck.length)
}

const RANGE = 2 ** 32

/** Uniform in [0, bound). Discard the incomplete final block before taking %. */
export function randomIndex(bound: number): number {
  if (!Number.isInteger(bound) || bound < 1 || bound > RANGE) throw new RangeError('INVALID_BOUND')
  const limit = RANGE - RANGE % bound
  const word = new Uint32Array(1)
  do {
    globalThis.crypto.getRandomValues(word)
  } while (word[0] >= limit)
  return word[0] % bound
}

/** Fisher–Yates. Only the test host supplies a custom draw function. */
export function shuffle<T>(cards: readonly T[], pick: (bound: number) => number = randomIndex): T[] {
  const result = cards.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = pick(i + 1)
    if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError('INVALID_INDEX')
    const last = result[i]
    result[i] = result[j]
    result[j] = last
  }
  return result
}

import { RANKS, standardDeck, assertCards, type Card } from './cards.js'
import { awardPots, type Pot } from './pots.js'

export type Odds = { wins: number; ties: number; losses: number; total: number }
export type Offer = { cover: number; premium: number; tie: number; available: boolean }
export type Quote = Odds & { seat: number; invested: number; balance: number; options: Offer[] }
export type Policy = Pick<Offer, 'cover' | 'premium' | 'tie'> & { seat: number }
export type Lock = {
  expected: number[]
  leader?: { seat: number; odds: Odds }
}

// One premium for the final board. Round up only after averaging actual payouts.
export function premiums(invested: number, odds: Odds, balance: number, legacyPricing = false): Offer[] {
  const { wins, ties, losses, total } = odds
  if (![wins, ties, losses, total, invested, balance].every(n => Number.isSafeInteger(n) && n >= 0)
      || wins + ties + losses !== total || !total) throw Error('INVALID_ODDS')
  if (wins <= losses || !losses) return []
  const options: Offer[] = []
  const divisor = BigInt(total) * (legacyPricing ? 19n : 1n)
  for (let i = 1; i <= 4; i++) {
    const cover = Number(BigInt(invested) * BigInt(i) / 4n)
    if (!cover || cover === options.at(-1)?.cover) continue
    const tie = Math.floor(cover / 2)
    const payout = BigInt(losses) * BigInt(cover) + BigInt(ties) * BigInt(tie)
    const cost = legacyPricing ? payout * 20n : payout
    const premium = Number((cost + divisor - 1n) / divisor)
    if (premium < cover) options.push({ cover, premium, tie, available: premium <= balance })
  }
  return options
}

// Exact seven-card score for the enumeration loop. Each suit is a 13-bit rank
// mask. Pack category then kickers, four bits each. Settlement uses rankSeven
// independently, so the two evaluators can be compared in tests.
const high = (mask: number) => 31 - Math.clz32(mask)
const drop = (mask: number) => mask ^ (1 << high(mask))
const five = new Int32Array(8192)
const straight = new Uint8Array(8192)
for (let mask = 1; mask < 8192; mask++) {
  let score = 0, rest = mask
  for (let i = 0; i < 5 && rest; i++) {
    score = score * 16 + high(rest)
    rest = drop(rest)
    if (i === 4) five[mask] = score
  }
  const run = mask & (mask << 1) & (mask << 2) & (mask << 3) & (mask << 4)
  straight[mask] = run ? high(run) : (mask & 0x100f) === 0x100f ? 3 : 0
}
const category = 1 << 20
export function score(a: number, b: number, c: number, d: number) {
  const flush = five[a] ? a : five[b] ? b : five[c] ? c : five[d] ? d : 0
  if (flush) return straight[flush] ? 8 * category + straight[flush] : 5 * category + five[flush]
  const ranks = a | b | c | d
  const quads = a & b & c & d
  if (quads) return 7 * category + 16 * high(quads) + high(ranks ^ quads)
  const triples = ((a & b) & (c | d)) | ((c & d) & (a | b))
  const pairs = (a & b) | (c & d) | ((a | b) & (c | d))
  if (triples) {
    const top = high(triples)
    const other = pairs ^ (1 << top)
    if (other) return 6 * category + 16 * top + high(other)
    if (straight[ranks]) return 4 * category + straight[ranks]
    const rest = ranks ^ pairs
    return 3 * category + top * 256 + high(rest) * 16 + high(drop(rest))
  }
  if (straight[ranks]) return 4 * category + straight[ranks]
  if (!pairs) return five[ranks]
  const next = drop(pairs)
  if (next) {
    const low = high(next)
    return 2 * category + high(pairs) * 256 + low * 16 + high(ranks ^ (1 << high(pairs)) ^ (1 << low))
  }
  const other = ranks ^ pairs
  return category + high(pairs) * 4096 + high(other) * 256 + high(drop(other)) * 16 + high(drop(drop(other)))
}

const rankBit = (c: Card) => 1 << RANKS.indexOf(c[0])
const suit = (c: Card) => 'shdc'.indexOf(c[1])
function masks(cards: Card[]) {
  const bits = [0, 0, 0, 0]
  for (const c of cards) bits[suit(c)] |= rankBit(c)
  return bits
}

export type PublicLock = {
  board: Card[]
  shown: (Card | null)[][]
  pots: Pot[]
  button: number
}

// The only cards used here are the exposed ones. Burn cards, folded hands and
// the real deck are not parameters. D07 gives both boards the same marginal
// distribution, but their odd-chip allocations must be evaluated separately.
export function enumerate({ board, shown, pots, button }: PublicLock, twice = false): Lock {
  const live = [...new Set(pots.flatMap(p => p.eligible))]
  const exposed = shown.flat().filter((c): c is Card => c !== null)
  const known = board.concat(exposed)
  assertCards(known, known.length)
  if (![0, 3, 4].includes(board.length) || live.length < 2 ||
      live.some(i => shown[i]?.length !== 2 || !shown[i].every(Boolean))) throw Error('INCOMPLETE_PUBLIC_LOCK')
  const remaining = standardDeck().filter(c => !known.includes(c))
  const suits = remaining.map(suit), bits = remaining.map(rankBit)
  const shared = masks(board)
  const hole = live.map(i => masks(shown[i] as Card[]))
  // Each winning-seat subset has its own mask, including ties on the extra seats.
  const seatCount = shown.length > 9 ? 12 : 9
  const ranks = new Int32Array(seatCount)
  const counts = pots.map(() => new Uint32Array(1 << seatCount))
  let total = 0
  function enumerateFrom(start: number, need: number) {
    if (need) {
      for (let i = start; i <= remaining.length - need; i++) {
        shared[suits[i]] |= bits[i]
        enumerateFrom(i + 1, need - 1)
        shared[suits[i]] ^= bits[i]
      }
      return
    }
    total++
    for (let j = 0; j < live.length; j++) {
      const h = hole[j]
      ranks[live[j]] = score(shared[0] | h[0], shared[1] | h[1], shared[2] | h[2], shared[3] | h[3])
    }
    for (let j = 0; j < pots.length; j++) {
      let best = -1, winning = 0
      for (const seat of pots[j].eligible) {
        if (ranks[seat] > best) {
          best = ranks[seat]
          winning = 1 << seat
        } else if (ranks[seat] === best) winning |= 1 << seat
      }
      counts[j][winning]++
    }
  }
  enumerateFrom(0, 5 - board.length)
  const result: Lock = { expected: Array(seatCount).fill(0) }
  pots.forEach(({amount,eligible}, i) => {
    const runs = twice && eligible.length > 1 ? [Math.ceil(amount/2), Math.floor(amount/2)] : [amount]
    counts[i].forEach((count, mask) => {
      if (!count) return
      const tied = eligible.filter(n => mask & (1 << n))
      const equal = new Map(tied.map(n => [n, [1]]))
      for (const awards of awardPots(runs.map(amount => ({amount, eligible:tied})), equal, button, seatCount)) {
        for (const seat of tied) result.expected[seat] += awards[seat] * (count / total)
      }
    })
    if (live.length === 2 && eligible.length === 2) {
      const [a,b] = live
      const first = counts[i][1 << a], second = counts[i][1 << b]
      const wins = Math.max(first, second), losses = Math.min(first, second)
      if (wins > losses && losses > 0)
        result.leader = { seat: first > second ? a : b, odds: { wins, ties: total - wins - losses, losses, total } }
    }
  })
  return result
}

/** Ordinary 9- or 12-seat stress harness. Test-only prices, depths and action mix. */
import assert from 'node:assert/strict'
import { shuffle, standardDeck } from '#engine/cards'
import { restore, testHand, type Hand } from '#engine/engine'
import { scope, type Action, type Command, type Legal, type Result, type Setup } from '#engine/model'

const hands = Number(process.argv[2] ?? 1_000)
const seed = Number(process.argv[3] ?? 20261226)
const tableSize = Number(process.argv[4] ?? 9)
if (![9,12].includes(tableSize) || ![hands, seed].every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff) || !hands) {
  throw new Error('Usage: npm run simulate -- [positive uint32 hands] [uint32 seed] [9|12]')
}

// Mulberry32. Deck, setup and decisions use distinct streams confined to this host.
function stream(initial: number) {
  let state = initial
  return (bound: number) => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return Math.floor(((t ^ (t >>> 14)) >>> 0) * bound / 4294967296)
  }
}

const cases = {
  guidedShortRaisePrefix: 0, shortBlind: 0, anyAllIn: 0, uncontested: 0,
  ordinaryShowdown: 0, forcedShowdown: 0, refund: 0, sidePots: 0, splitPot: 0,
  oddChip: 0, muck: 0, restoredAndCompared: 0,
}
const actions = {
  total: 0, explicitAllIn: 0, shortAllInRaises: 0, shortCalls: 0,
  reopenedOffers: 0, reopenedByShortRaises: 0, raisesAfterReopen: 0, muck: 0,
}
const buttons = Array<number>(tableSize).fill(0)
const pack = standardDeck()
const cardIds = new Map(pack.map((card, i) => [card, i]))
const frequencies = pack.map(() => new Uint32Array(52))
let longest = 0

function choose(q: Legal, pick: (n: number) => number, big: number): Action {
  if (q.kind === 'uncontested') return { type: 'reveal', mask: q.masks[pick(q.masks.length)] }
  if (q.kind === 'showdown') return pick(5) ? { type: 'show' } : { type: 'muck', confirmed: true }
  assert.equal(q.kind, 'betting')
  const roll = pick(100)
  if (roll < (q.owed ? 52 : 1)) return { type: 'fold', confirmed: true }
  if (q.types.includes('allIn') && (roll >= 99 || (q.shortAllIn && roll >= 75))) {
    return { type: 'allIn' }
  }
  if (q.minTo !== null && roll >= (q.owed ? 87 : 78)) {
    const to = q.minTo + pick(1 + Math.min(q.maxTo - q.minTo, 3 * big))
    return q.target ? { type: 'raise', raiseTo: to } : { type: 'bet', betTo: to }
  }
  return q.owed ? { type: 'call' } : { type: 'check' }
}

function reconcile(result: Result, config: Setup) {
  const awards = Array<number>(tableSize).fill(0)
  let pots = 0, paid = 0, net = 0, split = false, odd = false
  for (const pot of result.pots) {
    let total = 0, winners = 0
    assert.equal(pot.awards.length, tableSize)
    for (let i = 0; i < tableSize; i++) {
      const amount = pot.awards[i]
      assert.ok(Number.isSafeInteger(amount) && amount >= 0)
      if (amount) {
        assert.ok(pot.eligible.includes(i))
        winners++
      }
      awards[i] += amount
      total += amount
    }
    assert.ok(winners > 0)
    assert.equal(total, pot.amount)
    pots += total
    if (winners > 1) split = true
    if (total % winners) odd = true
  }
  assert.equal(result.seats.length, tableSize)
  result.seats.forEach((s, i) => {
    assert.equal(s.start, config.players[i].stack)
    assert.equal(s.won, awards[i])
    assert.ok(Number.isSafeInteger(s.end) && s.end >= 0)
    assert.ok(s.returned >= 0 && s.returned <= s.grossPaid && s.grossPaid <= s.start)
    assert.equal(s.net, s.won + s.returned - s.grossPaid)
    assert.equal(s.end, s.start + s.net)
    net += s.net
    paid += s.grossPaid - s.returned
  })
  assert.equal(net, 0)
  assert.equal(pots, paid)
  if (result.seats.some(s => s.start === s.grossPaid)) cases.anyAllIn++
  if (result.seats.some(s => s.returned > 0)) cases.refund++
  if (result.pots.length > 1) cases.sidePots++
  if (split) cases.splitPot++
  if (odd) cases.oddChip++
}

function play(trial: number, sample: boolean) {
  const setup = stream(trial), pick = stream(trial ^ 0x86d51631)
  const deck = shuffle(pack, stream(trial ^ 0x4b186ad9))
  for (let i = 0; i < deck.length; i++) frequencies[cardIds.get(deck[i])!][i]++
  const button = setup(tableSize), big = [2, 10, 20, 100][setup(4)]
  buttons[button]++
  const profile = setup(100)
  const config: Setup = {
    saveId: 'stress', mode: 'free', sessionId: 'trial', handId: String(trial),
    humanSeat: setup(tableSize), smallBlind: big / 2, bigBlind: big,
    players: Array.from({ length: tableSize }, (_, i) => ({
      playerId: 'p' + i,
      stack: profile > 0 && profile < 45 && setup(100) < (profile < 9 ? 75 : 25)
        ? 1 + setup(7 * big) : 20 * big + setup(160 * big),
    })),
  }
  // In the guided scenario, short all-ins cumulatively reopen the action.
  // Fold all remaining seats before testing the opener's new raise rights.
  const prefix: Action[] = []
  if (profile === 0) {
    cases.guidedShortRaisePrefix++
    config.players[(button + 5) % tableSize].stack = 4 * big
    config.players[(button + 7) % tableSize].stack = 5 * big
    prefix.push({ type: 'raise', raiseTo: 3 * big }, { type: 'call' }, { type: 'allIn' },
      { type: 'call' }, { type: 'allIn' })
    while (prefix.length < tableSize) prefix.push({ type: 'fold' })
  }
  if (config.players[(button + 1) % tableSize].stack < big / 2 || config.players[(button + 2) % tableSize].stack < big) {
    cases.shortBlind++
  }
  const ids = config.players.map(({ playerId }, seat) => ({ ...scope(config), seat, playerId }))
  const hand = testHand(config, button, deck)
  // Even if both blinds are all-in before the deal, the other seats still act.
  const cutoff = (trial >>> 12) % (tableSize - 2)
  let copy: Hand | undefined
  let last: Command | undefined
  let step = 0, showdown = false, uncontested = false, mucked = false
  // Track when each player last acted relative to the last full increment.
  // A new street starts at zero, including consecutive all-check streets.
  const baseline = Array<number>(tableSize).fill(-1)
  let fullTo = big, previousPrice = big
  while (hand.actor !== null) {
    if (step >= 512) throw new Error('DECISION_WATCHDOG')
    const seat = hand.actor, q = hand.current
    assert.ok(q && q.types.length)
    assert.equal(q.expectedRevision, step)
    if (sample && step === cutoff) {
      copy = restore(JSON.parse(JSON.stringify(hand.snapshot())))
      assert.deepEqual(copy.view(ids[seat]), hand.view(ids[seat]))
    }
    if (profile === 0 && step === tableSize) {
      assert.ok(q.kind === 'betting' && q.canRaise && q.minTo === 7 * big)
    }
    const action = prefix[step] ?? choose(q, pick, big)
    last = {
      ...scope(config), seat, commandId: String(step), action,
      expectedRevision: step, promptId: q.promptId,
    }
    const receipt = hand.submit(ids[seat], last)
    if (!receipt.ok) throw new Error(`Decision ${step} ${JSON.stringify(last)}: ${receipt.error}`)
    assert.ok(!receipt.duplicate && receipt.revision === step + 1)
    if (copy) assert.deepEqual(copy.submit(ids[seat], last), receipt)
    if (q.kind === 'betting') {
      if (!q.target && (previousPrice > 0 || baseline[seat] !== -1)) {
        baseline.fill(-1)
        fullTo = 0
      }
      const to = action.type === 'bet' ? action.betTo : action.type === 'raise' ? action.raiseTo
        : action.type === 'allIn' ? q.maxTo : q.target
      if (q.canRaise && baseline[seat] >= 0 && baseline[seat] < q.target) {
        actions.reopenedOffers++
        if (baseline[seat] >= fullTo) actions.reopenedByShortRaises++
        if (to > q.target) actions.raisesAfterReopen++
      }
      if (action.type === 'allIn') actions.explicitAllIn++
      if (action.type !== 'fold' && q.callAmount < q.owed) actions.shortCalls++
      if (to > q.target) {
        if (q.shortAllIn) actions.shortAllInRaises++
        else fullTo = to
      }
      previousPrice = baseline[seat] = to
    } else if (q.kind === 'uncontested') uncontested = true
    else {
      showdown = true
      if (action.type === 'muck') { actions.muck++; mucked = true }
    }
    step++
  }
  assert.ok(last && !hand.current)
  const retry = hand.submit(ids[last.seat], last)
  assert.ok(retry.ok && retry.duplicate && retry.revision === step)
  const result = hand.result
  assert.ok(result)
  reconcile(result, config)
  if (sample) {
    assert.ok(copy)
    const snapshot = hand.snapshot()
    assert.deepEqual(copy.snapshot(), snapshot)
    assert.equal(snapshot.state.events.filter(e => e.type === 'HandCompleted').length, 1)
    cases.restoredAndCompared++
  }
  if (uncontested) cases.uncontested++
  else if (showdown) cases.ordinaryShowdown++
  else cases.forcedShowdown++
  if (mucked) cases.muck++
  actions.total += step
  longest = Math.max(longest, step)
}

const start = performance.now()
for (let i = 0; i < hands; i++) {
  const trial = (seed + Math.imul(i, 0x9e3779b9)) >>> 0
  try {
    play(trial, i % 250 === 0)
  } catch (error) {
    console.error({ seed, hand: i + 1, trial, replay: 'npm run simulate -- 1 ' + trial + ' ' + tableSize })
    throw error
  }
}
const elapsed = performance.now() - start
const counts = frequencies.flatMap(row => [...row])
console.log(JSON.stringify({
  hands, seed, tableSize, cases, actions, longest, duplicateFinalCommands: hands,
  distribution: {
    buttons, samplesPerDeckPosition: hands, minCell: Math.min(...counts), maxCell: Math.max(...counts),
    // Optional 52 × 52 rows in standardDeck order, columns from first card to last.
    ...(process.env.SIM_FREQUENCIES === '1' ? { pack, rows: frequencies.map(row => [...row]) } : {}),
  },
  runtime: {
    node: process.version, elapsedMs: Math.round(elapsed), handsPerSecond: Math.round(hands * 1000 / elapsed),
    peakRssKiB: process.resourceUsage().maxRSS,
  },
}, null, 2))

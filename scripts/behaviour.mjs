// Offline, all-AI tables at 100 BB. Rotate the button, keep reads for ten
// orbits, then draw a fresh line-up so a single personality cannot dominate.
import { testHand } from '#engine/engine'
import { scope } from '#engine/model'
import { shuffle, standardDeck } from '#engine/cards'
import { createMind, seedHistory, decide, observe } from '../web/npc.js'
import { features } from '../web/npc-cards.js'

const [hands = 1000, size = 9, seed = 20261230] = process.argv.slice(2).map(Number)
if (![9, 12].includes(size) || !hands ||
    ![hands, seed].every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)) {
  throw Error('Usage: node scripts/behaviour.mjs [hands] [9|12] [uint32 seed]')
}

// Decisions and chat never change subsequent cards or player profiles.
function stream(n) {
  return () => {
    let x = n = (n + 0x6d2b79f5) >>> 0
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32
  }
}
const profiles = stream(seed), cards = stream(seed ^ 0x4b186ad9)
const players = Array.from({ length: size }, (_, i) => ({ playerId: 'p' + (i + 1), stack: 10000 }))
const counts = () => ({
  dealt: 0, vpip: 0, pfr: 0, three: 0, threeChances: 0, cbet: 0, cbetChances: 0,
  chances: 0, attacks: 0, unmadeChances: 0, unmade: 0, pure: 0, semi: 0, unknown: 0,
})
const groups = {}, river = {}
let minds
for (let i = 0; i < hands; i++) {
  if (i % (size * 10) === 0) {
    minds = players.map((_, seat) => createMind(profiles, seat < 7))
    seedHistory(Object.fromEntries(players.map((p, seat) => [p.playerId, minds[seat]])), profiles)
  }
  const rows = minds.map(m => groups[m.archetype] ??= counts())
  for (const row of rows) row.dealt++
  const config = { saveId: 'sample', mode: 'free', handId: String(i + 1), sessionId: 'table',
    humanSeat: 0, smallBlind: 50, bigBlind: 100, players }
  const h = testHand(config, i % size, shuffle(standardDeck(), b => Math.floor(cards() * b)))
  const ports = players.map(({ playerId }, seat) => h.bind({ ...scope(config), seat, playerId }))
  const random = stream((seed + i) ^ 0xf91a5248), chat = stream((seed + i) ^ 0x86d51631)
  const entered = new Set(), raised = new Set(), cues = [], plans = []
  let raises = 0, lastRaiser
  while (h.actor !== null) {
    const seat = h.actor, port = ports[seat], v = port.view(), q = v.legal
    const { action, trace, expression } = decide(v, minds[seat], random, cues, chat, { previous: plans[seat] })
    if (!seat && action.type === 'muck') action.confirmed = true
    const result = port.submit({ ...scope(v), seat, action, commandId: String(v.revision),
      promptId: q.promptId, expectedRevision: q.expectedRevision })
    if (!result.ok) throw Error(`Hand ${i + 1}: ${result.error}`)
    // Seat zero is also a bot here, so its cue follows the accepted action.
    if (expression) cues.push({ ...expression, seat, revision: result.revision, actionRevision: result.revision })
    if (q.kind !== 'betting') continue
    const plan = trace.private.plan
    plans[seat] = plan
    const row = rows[seat]
    const to = action.betTo ?? action.raiseTo ?? (action.type === 'allIn' ? q.maxTo : 0)
    const attack = to > q.target
    if (v.street === 'preflop') {
      if (q.canRaise && raises === 1) {
        row.threeChances++
        if (attack) row.three++
      }
      if (attack || action.type === 'call' || action.type === 'allIn') entered.add(seat)
      if (attack) {
        raised.add(seat)
        raises++
        lastRaiser = seat
      }
      continue
    }
    if (!q.canRaise) continue
    row.chances++
    // Includes draws. This comparison does not require a recorded intent.
    const hand = features(v)
    if (!hand.made && !hand.shared) {
      row.unmadeChances++
      if (attack) row.unmade++
    }
    if (v.street === 'flop' && seat === lastRaiser && !q.target) {
      row.cbetChances++
      if (attack) row.cbet++
    }
    if (!attack) continue
    row.attacks++
    const kind = plan?.kind
    const intent = plan?.bluff ?? ({ bluff: 'pure', semiBluff: 'semi' }[kind] ?? kind ?? 'unknown')
    if (['pure', 'semi', 'unknown'].includes(intent)) row[intent]++
    if (v.street === 'river' && to - q.target >= .75 * (v.pot + q.callAmount))
      river[intent] = (river[intent] ?? 0) + 1
  }
  for (const seat of entered) rows[seat].vpip++
  for (const seat of raised) rows[seat].pfr++
  ports.forEach((port, seat) => observe(port.view(), minds[seat], seat, cues))
}

const all = counts()
for (const row of Object.values(groups)) for (const key in all) all[key] += row[key]
const rate = (n, d) => d ? `${n}/${d} (${(Math.round(1000 * n / d) / 10).toFixed(1)}%)` : '–'
console.log(`${hands} hands · ${size} seats · seed ${seed} · actions/opportunities, bluffs/labelled postflop attacks`)
const report = {}
for (const [style, row] of Object.entries({ all, ...groups })) {
  const labelled = row.attacks - row.unknown
  const metrics = {
    VPIP: rate(row.vpip, row.dealt), PFR: rate(row.pfr, row.dealt),
    '3-bet': rate(row.three, row.threeChances), 'flop c-bet': rate(row.cbet, row.cbetChances),
    'postflop bet/raise': rate(row.attacks, row.chances),
    'unmade bet/raise': rate(row.unmade, row.unmadeChances),
    'pure bluff': rate(row.pure, labelled), 'semi-bluff': rate(row.semi, labelled), unlabelled: row.unknown,
  }
  for (const key in metrics) (report[key] ??= {})[style] = metrics[key]
}
console.table(report)
console.log('River bets/raises ≥75% of pot after calling', river)

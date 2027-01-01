import test from 'node:test'
import assert from 'node:assert/strict'
import { features } from '../web/npc-cards.js'
import { readOpponent, foldRead } from '../web/personality.js'
import { scope } from '../dist/src/index.js'
import { testHand } from '../dist/src/engine.js'
import { standardDeck, shuffle } from '../dist/src/cards.js'
import { createMind, observe, validMind, decide } from '../web/npc.js'

const config = {
  saveId: 'test', mode: 'free', handId: '1', sessionId: 'a', humanSeat: 0,
  smallBlind: 50, bigBlind: 100,
  players: Array.from({ length: 9 }, (_, i) => ({ playerId: 'p' + i, stack: 10000 })),
}
const port = (h, seat) => h.bind({ ...scope(config), seat, playerId: 'p' + seat })
const view = h => port(h, 1).view()
const mid = () => .5
function seed(n) {
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 2 ** 32
}
function play(h, action) {
  const p = port(h, h.actor)
  const { promptId, expectedRevision } = h.current
  const result = p.submit({ ...scope(config), commandId: String(expectedRevision),
    seat: h.actor, action, expectedRevision, promptId })
  assert.equal(result.ok, true, result.error)
}

// Button on 6. Player 0 opens, player 1 holds the requested cards.
function deal(cards = ['Kd', 'Th'], hidden = false, board = [], players = config.players) {
  const deck = standardDeck()
  const swap = (a, b) => { [deck[a], deck[b]] = [deck[b], deck[a]] }
  cards.forEach((card, i) => swap(3 + 9 * i, deck.indexOf(card)))
  board.forEach((card, i) => swap([19, 20, 21, 23, 25][i], deck.indexOf(card)))
  if (hidden) { swap(2, 45); swap(11, 46); swap(23, 47); swap(25, 48) }
  return testHand({ ...config, players }, 6, deck)
}

test('unseen opponent cards and runouts cannot influence decisions or memory', () => {
  function sample(hidden) {
    const h = deal(undefined, hidden)
    const mind = createMind(mid, true)
    play(h, { type: 'call' })
    play(h, { type: 'call' })
    while (h.actor !== 8) play(h, { type: 'fold' })
    play(h, { type: 'check' })
    play(h, { type: 'check' })
    play(h, { type: 'bet', betTo: 200 })
    const before = view(h)
    const actions = Array.from({ length: 10 }, (_, i) => decide(before, mind, seed(i)))
    play(h, { type: 'fold' })
    play(h, { type: 'fold' })
    play(h, { type: 'reveal', mask: 'none' })
    observe(view(h), mind, 1)
    return { before, actions, mind }
  }
  assert.deepEqual(sample(true), sample(false))
})

test('style, observed aggression, and correlated public signals change a marginal defense', () => {
  const cue = [{ revision: 0, mood: 'wow', phrase: 3, target: 1 }]
  const h = deal()
  play(h, { type: 'raise', raiseTo: 300 })
  const decision = view(h)
  const mind = createMind(mid, true)
  const actionType = (m, cues) => decide(decision, m, mid, cues).action.type
  assert.equal(actionType(mind), 'fold')
  assert.equal(actionType({ ...mind, loose: 1 }), 'call')
  while (h.actor !== 0) play(h, { type: 'fold' })
  play(h, { type: 'reveal', mask: 'none' })
  for (let i = 0; i < 3; i++) observe({...view(h), handId:String(i+1)}, mind, 1, cue)
  assert.equal(actionType(mind), 'fold')
  assert.equal(actionType(mind, cue), 'call')
  for (let i = 0; i < 6; i++) observe({...view(h), handId:String(i+4)}, mind, 1)
  assert.equal(actionType(JSON.parse(JSON.stringify(mind))), 'call')
  assert.equal(mind.memory.p0.hands, 9)
  assert.equal(mind.memory.p1, undefined)
})

test('only adaptive opponents can invert their sizing after a lost confrontation', () => {
  const h = deal(['As', 'Ad'])
  play(h, { type: 'call' })
  const before = view(h)
  play(h, { type: 'raise', raiseTo: 350 })
  while (h.actor !== 0) play(h, { type: 'fold' })
  play(h, { type: 'call' })
  while (h.current.kind === 'betting') play(h, { type: 'check' })
  play(h, { type: 'show' })
  play(h, { type: 'muck' })
  for (const deep of [false, true]) {
    const mind = { ...createMind(mid, deep), show: .95 }
    const first = decide(before, mind, mid).action
    observe(view(h), mind, 1)
    const next = decide(before, mind, mid).action
    assert.equal(first.type, 'raise')
    assert.equal(next.type, 'raise')
    assert.equal(first.raiseTo !== next.raiseTo, deep)
  }
})

test('400 seeded deals with short stacks and changing positions always settle', () => {
  const random = seed(222)
  const minds = config.players.map((_, i) => createMind(random, i % 2 === 1))
  const actions = new Set()
  for (let n = 0; n < 400; n++) {
    const players = config.players.map(p => ({ ...p, stack: 1 + Math.floor(random() * (n % 3 ? 10000 : 250)) }))
    const h = testHand({ ...config, players }, n % 9, shuffle(standardDeck(), b => Math.floor(random() * b)))
    while (h.actor !== null) {
      const v = port(h, h.actor).view()
      assert.ok(v.revision < 500)
      const action = decide(v, minds[h.actor], random).action
      actions.add(action.type)
      if (h.actor === 0 && action.type === 'muck') action.confirmed = true
      play(h, action)
    }
    assert.equal(h.result.seats.reduce((a, s) => a + s.net, 0), 0)
    minds.forEach((m, i) => observe({...port(h, i).view(),handId:String(n+1)}, m, i))
  }
  assert.ok(minds.every(validMind))
  assert.equal(validMind({ ...minds[0], size: -1 }), false)
  assert.deepEqual(actions, new Set(['fold', 'check', 'call', 'bet', 'raise', 'allIn', 'show', 'muck', 'reveal']))
})

test('a royal flush on the board is always called, even against a river shove', () => {
  const deck = standardDeck()
  const board = ['As', 'Ks', 'Qs', 'Js', 'Ts']
  board.forEach((card, i) => {
    const index = deck.indexOf(card)
    const slot = [19, 20, 21, 23, 25][i]
    ;[deck[slot], deck[index]] = [deck[index], deck[slot]]
  })
  const h = testHand(config, 6, deck)
  play(h, { type: 'call' })
  play(h, { type: 'call' })
  while (h.actor !== 8) play(h, { type: 'fold' })
  play(h, { type: 'check' })
  while (view(h).street !== 'river' || h.actor !== 0) play(h, { type: 'check' })
  play(h, { type: 'allIn' })
  const decision = view(h)
  assert.deepEqual(decision.board, board)
  assert.equal(decide(decision, createMind(() => 0), seed(1)).action.type, 'call')
})

// Seat 0 limps, seat 1 raises and everyone else folds back to the limper.
function headsUp(hidden, cards = ['2c', '3s'], board) {
  const h = deal(cards, hidden, board)
  play(h, { type: 'call' })
  play(h, { type: 'raise', raiseTo: 350 })
  while (h.actor !== 0) play(h, { type: 'fold' })
  return h
}

test('a fold ends equity calculations but leaves a remembered rival to show cards to', () => {
  const mind = createMind(mid, true)
  const prior = deal()
  play(prior, { type: 'raise', raiseTo: 300 })
  while (prior.current.kind === 'betting') play(prior, { type: 'fold' })
  play(prior, { type: 'reveal', mask: 'both' })
  observe(view(prior), mind, 1)

  function sample(hidden) {
    const h = headsUp(hidden)
    play(h, { type: 'fold' })
    return decide({ ...view(h), handId: '2' }, mind, seed(77))
  }
  const decision = sample(false)
  assert.deepEqual(sample(true), decision)
  assert.equal(decision.trace.private.target, 'p0')
  assert.deepEqual(decision.trace.range.players, [])
  assert.ok(decision.trace.sources.some(s => s.playerId === 'p0' && s.handId === '1'))
})

test('a walk to the big blind is not a bluff against the last folder', () => {
  const h = deal()
  while (h.current.kind === 'betting') play(h, { type: 'fold' })
  const { trace } = decide(port(h, 8).view(), createMind(mid), mid)
  assert.equal(trace.private.target, undefined)
})

test('a free fold after the flop is neither a steal nor a blind walk', () => {
  const h = headsUp(false, ['7h', '2d'], ['As', 'Ks', 'Jd'])
  play(h, { type: 'call' })
  play(h, { type: 'fold', confirmed: true })
  const { trace, expression } = decide(view(h), createMind(mid), () => .99, [], () => 0)
  assert.equal(trace.private.target, undefined)
  assert.doesNotMatch(trace.impact.en, /blind|bluff/)
  assert.equal(expression, null)
})

test('only a publicly beaten hand may muck, even when every simulated opponent wins', () => {
  function showdown(hidden, bet = false) {
    const h = headsUp(hidden)
    play(h, { type: 'call' })
    while (view(h).street !== 'river') play(h, { type: 'check' })
    play(h, { type: 'check' })
    if (bet) {
      play(h, { type: 'bet', betTo: 400 })
      play(h, { type: 'call' })
    } else {
      play(h, { type: 'check' })
      play(h, { type: 'show' })
    }
    return decide(view(h), createMind(mid), mid).trace
  }
  const muck = trace => trace.candidates.find(c => c.action.type === 'muck').probability
  const unknown = showdown(false, true)
  assert.equal(unknown.range.equity, 0)
  assert.equal(muck(unknown), 0)
  const split = showdown(false)
  assert.equal(split.range.equity, .5)
  assert.equal(muck(split), 0)
  const beaten = showdown(true)
  assert.equal(beaten.range.equity, 0)
  assert.ok(muck(beaten) > 0)
  assert.equal(beaten.private.target, 'p0')
})

function steal(cards, board = []) {
  const h = headsUp(false, cards, board)
  if (board.length) {
    play(h, { type: 'call' })
    while (view(h).board.length < board.length) play(h, { type: 'check' })
    play(h, { type: 'check' })
    play(h, { type: 'bet', betTo: 500 })
  }
  play(h, { type: 'fold' })
  return h
}

function odds(h, mind = createMind(mid)) {
  const { candidates } = decide(view(h), mind, mid).trace
  const total = candidates.reduce((sum, c) => sum + c.probability, 0)
  assert.ok(candidates.every(c => c.probability >= 0) && Math.abs(total - 1) < 1e-10)
  return Object.fromEntries(candidates.map(c => [c.action.mask, c.probability]))
}

test('the actual cards determine what to flash, including one-card and two-card trophies', () => {
  const board = ['7s', '7c', '7h', '2d']
  const left = odds(steal(['7d', 'Kc'], board))
  const right = odds(steal(['Kc', '7d'], board))
  assert.ok(left.left > left.right && left.left === right.right)
  const straightFlush = odds(steal(['As', 'Ks'], ['Qs', 'Js', 'Ts']))
  assert.ok(straightFlush.both > .6)
  const shared = odds(steal(['Ac', 'Kd'], [...board, '7d']))
  assert.ok(shared.none > left.none)
  const bluff = odds(steal(['7h', '2d']))
  assert.ok(bluff.right > bluff.left && bluff.both > bluff.right)
})

test('mood, restraint and the specific rival change a reveal without resampling memories', () => {
  const h = steal(['Kd', 'Th'])
  const mind = { ...createMind(mid), show: .6, control: .1, aggression: .9 }
  assert.ok(odds(h, { ...mind, emotion: .9 }).none < odds(h, mind).none)
  const calm = { ...mind, control: 1 }
  assert.deepEqual(odds(h, calm), odds(h, { ...calm, emotion: .9 }))
  const rival = { contacts: 8, bond: .9, recent: .22, hands: 8, played: 4, raised: 2, exposed: 0 }
  assert.deepEqual(odds(h, mind), odds(h, { ...mind, memory: { p2: rival } }))
  mind.memory.p0 = rival
  const old = structuredClone(mind)
  const tease = odds(h, mind)
  assert.ok(tease.left + tease.right > tease.both)
  assert.ok(tease.none < odds(h, { ...mind, memory: { p0: { ...rival, bond: -.9 } } }).none)
  assert.deepEqual(mind, old)
})

test('repeated losses are personal, survive reload and reset when the rival folds', () => {
  const mind = createMind(mid)
  for (const handId of ['1', '2']) {
    const h = headsUp()
    play(h, { type: 'raise', raiseTo: 800 })
    play(h, { type: 'fold' })
    play(h, { type: 'reveal', mask: 'none' })
    observe({ ...view(h), handId }, mind, 1)
  }
  const saved = JSON.parse(JSON.stringify(mind))
  assert.ok(validMind(saved))
  assert.equal(saved.memory.p0.losses, 2)
  assert.ok(!saved.memory.p2.losses)
  const h = steal(['Kd', 'Th'])
  const win = { ...view(h), handId: '3' }
  const d = decide(win, saved, () => .99, [], () => 0)
  assert.match(d.trace.impact.en, /repeated losses/)
  assert.equal(d.expression.target, 0)
  play(h, d.action)
  observe({ ...view(h), handId: '3' }, saved, 1)
  assert.equal(saved.memory.p0.losses, 0)
})

test('only a public pair of cards builds a betting image and changes subsequent reads', () => {
  function seen(cards, mask) {
    const h = steal(cards)
    play(h, { type: 'reveal', mask })
    const audience = createMind(mid, true), actor = createMind(mid, true)
    observe(port(h, 0).view(), audience, 0)
    observe(view(h), actor, 1)
    assert.equal(audience.memory.p1.image, actor.memory.p0.projected)
    return { image: audience.memory.p1.image, read: readOpponent(audience, { playerId: 'p1' }).read }
  }
  const weak = ['7h', '2d'], strong = ['As', 'Ad']
  assert.equal(seen(weak, 'none').image, undefined)
  assert.deepEqual(seen(weak, 'left'), seen(['7h', 'Ah'], 'left'))
  assert.ok(seen(weak, 'both').read > seen(weak, 'left').read)
  assert.ok(seen(strong, 'both').read < seen(strong, 'none').read)
  const mind = { ...createMind(mid, true), skill: .95, control: .95, bluff: .1, show: .12 }
  const h = steal(weak)
  mind.memory.p0 = { contacts: 4, bond: 0, projected: -.7 }
  const first = odds(h, mind)
  assert.match(decide(view(h), mind, mid).trace.impact.en, /invite more calls/)
  mind.memory.p0.projected = .95
  assert.ok(first.both > odds(h, mind).both)
})

test('blind prices, live straddles and free checks do not count as pressure', () => {
  const h = testHand({ ...config, special: true }, 6, standardDeck())
  play(h, { type: 'straddle', accept: true })
  play(h, { type: 'call' })
  while (h.actor !== 0) play(h, { type: 'fold' })
  play(h, { type: 'check' })
  play(h, { type: 'check' })
  play(h, { type: 'bet', betTo: 300 })
  play(h, { type: 'fold' })
  play(h, { type: 'reveal', mask: 'none' })
  const mind = createMind(mid)
  observe(view(h), mind, 1)
  assert.ok(Object.values(mind.memory).every(m => !m.preflop))
  assert.deepEqual(mind.memory.p0.postflop, { faced: 1, folds: 1 })
  assert.equal(mind.memory.p2.postflop, undefined)
})

test('fold reads separate calls before the flop from folds after it and account for table image', () => {
  const mind = createMind(mid)
  const h = steal(['7h', '2d'], ['As', 'Ks', 'Jd'])
  play(h, { type: 'reveal', mask: 'none' })
  const v = view(h)
  const read = (street, skill = 1) => foldRead({ ...mind, skill }, 'p0', street)
  assert.equal(read('river'), 0)
  observe(v, mind, 1)
  observe(v, mind, 1)
  const m = mind.memory.p0
  assert.deepEqual(m.preflop, { faced: 1, folds: 0 })
  assert.deepEqual(m.postflop, { faced: 1, folds: 1 })
  const first = read('flop')
  for (let i = 2; i <= 16; i++) observe({ ...v, handId: String(i) }, mind, 1)
  assert.ok(read('preflop') < 0 && first > 0 && read('river') > first)
  const neutral = read('turn')
  assert.ok(neutral > read('turn', .1))
  m.projected = 1
  assert.ok(read('turn') < neutral)
  m.projected = -1
  assert.ok(read('turn') > neutral && read('turn') <= .22)
  assert.ok(validMind(JSON.parse(JSON.stringify(mind))))
  m.postflop.folds++
  assert.equal(validMind(mind), false)
  delete m.preflop
  delete m.postflop
  delete m.projected
  assert.ok(validMind(mind))
  assert.equal(read('turn'), 0)
})

const fighter = { ...createMind(mid, true), aggression: .8, skill: .85, risk: .8, bluff: .8 }
const rock = { ...fighter, bluff: .02, aggression: .12, risk: .1 }
const previous = { street: 'turn', kind: 'semiBluff', bluff: 'semi', follow: 'press' }
function versus(folds) {
  return { ...fighter, memory: { p0: { bond: 0, recent: .22, hands: 100, played: 30, raised: 22,
    exposed: 0, signals: {}, postflop: { faced: 100, folds } } } }
}

function toStreet(cards, board, facing = 0, barrels = true) {
  const h = headsUp(false, cards, board)
  play(h, { type: 'call' })
  while (view(h).board.length < board.length) {
    play(h, { type: 'check' })
    play(h, barrels ? { type: 'bet', betTo: 400 } : { type: 'check' })
    if (barrels) play(h, { type: 'call' })
  }
  play(h, facing ? { type: 'bet', betTo: facing } : { type: 'check' })
  return view(h)
}

// Average the actual decision distributions, not just a few lucky actions.
function sampleLine(v, mind, state = {}) {
  const traces = Array.from({ length: 32 }, (_, i) => decide(v, mind, seed(i), [], mid, state).trace)
  for (const t of traces) {
    const sum = t.candidates.reduce((n, c) => n + c.probability, 0)
    assert.ok(t.candidates.every(c => c.probability >= 0) && Math.abs(sum - 1) < 1e-10)
    assert.ok(t.strategy.reason.en && t.strategy.intent.zh)
  }
  const rate = traces.reduce((n, t) => n + t.candidates.slice(2).reduce((a,c) => a + c.probability, 0), 0)
  return { rate: rate / traces.length, traces }
}

test('light three-bets depend on position, playability, blockers and personality', () => {
  function button(cards) {
    const deck = standardDeck()
    cards.forEach((card, i) => {
      const slot = 8 + 9 * i, j = deck.indexOf(card)
      ;[deck[slot], deck[j]] = [deck[j], deck[slot]]
    })
    const h = testHand(config, 6, deck)
    while (h.actor !== 5) play(h, { type: 'fold' })
    play(h, { type: 'raise', raiseTo: 250 })
    return port(h, 6).view()
  }
  const wheel = button(['As','5s'])
  const light = sampleLine(wheel, fighter)
  assert.ok(light.rate > sampleLine(wheel, rock).rate + .15)
  assert.ok(light.traces.some(t => t.action.type === 'raise' && t.private.plan.kind === 'bluff'))
  assert.equal(sampleLine(button(['7c','2h']), fighter).rate, 0)
  const aces = sampleLine(button(['Ac','Ad']), fighter)
  assert.ok(aces.rate > light.rate && aces.traces.every(t => !t.private.plan.bluff))
  const early = deal(['As','5s'])
  play(early, { type: 'raise', raiseTo: 250 })
  assert.equal(sampleLine(view(early), fighter).rate, 0)
})

test('a missed draw shuts down on a blank and can barrel a scare card against a folder', () => {
  const hole = ['As','5s'], board = ['Ks','8s','3d','2c']
  const turn = sampleLine(toStreet(hole, board), fighter)
  const line = turn.traces.find(t => t.private.plan.kind === 'semiBluff')
  assert.deepEqual(line.private.plan, previous)
  const state = { previous: structuredClone(line.private.plan) }
  const blank = sampleLine(toStreet(hole, [...board,'6h']), fighter, state)
  assert.equal(blank.rate, 0)
  assert.ok(blank.traces.every(t => t.private.plan.kind === 'giveUp' && !t.strategy.pressure.taken))
  const scare = toStreet(hole, [...board,'Qh'])
  const attack = sampleLine(scare, versus(90), state)
  assert.ok(attack.rate > sampleLine(scare, versus(5), state).rate + .25)
  assert.ok(attack.traces.some(t => t.action.betTo > scare.pot && t.private.plan.bluff === 'pure'))
  assert.deepEqual(attack.traces[0].strategy.previous, line.strategy.intent)
  assert.deepEqual(state.previous, previous)
})

test('a river bluff raise needs leverage and uses the incremental price of raising', () => {
  const board = ['Ks','8s','3d','2c','Qs']
  const v = toStreet(['As','5h'], board, 200, false)
  const { rate, traces } = sampleLine(v, versus(90))
  assert.ok(rate > sampleLine(v, versus(5)).rate + .15)
  assert.equal(sampleLine(toStreet(['Ah','5h'], board, 200, false), versus(90)).rate, 0)
  const t = traces.find(t => t.action.type === 'raise')
  assert.equal(t.private.plan.bluff, 'pure')
  const risk = t.action.raiseTo - v.seats[v.actor].streetPaid
  assert.equal(t.strategy.pressure.breakEven, risk / (risk + v.pot))
  assert.equal(t.strategy.pressure.taken, true)
})

test('real draws, shared hands, dry traps and funding pressure are distinct', () => {
  assert.ok(features({ hole:['As','5s'], board:['Ks','8s','3d','2c'] }).strongDraw)
  assert.ok(features({ hole:['2d','3c'], board:['Ah','4s','8s'] }).draw)
  assert.ok(!features({ hole:['Kh','Qc'], board:['2d','3h','4c','5s'] }).draw)
  assert.ok(!features({ hole:['4s','5s'], board:['Kc','Ks','Kh','Kd','3s'] }).monster)
  assert.ok(!features({ hole:['3h','3d'], board:['Ac','Ad','5s','5h','2s'] }).made)
  const combo = toStreet(['As','3s'], ['Ks','8s','3d'])
  assert.ok(sampleLine(combo, fighter).traces.some(t => t.private.plan.bluff === 'semi'))
  const set = toStreet(['Kd','Kc'], ['Ks','8h','3d'])
  assert.ok(sampleLine(set, fighter).traces.some(t => t.private.plan.kind === 'trap' && t.action.type === 'check'))
  const probe = toStreet(['7h','6d'], ['Ks','8s','3d','2c','Qs'], 0, false)
  const timid = {...fighter, risk:.1}
  const pressure = reserve => sampleLine(probe, timid, {reserve}).rate
  assert.ok(pressure(0) < pressure(10000))
})

test('an all-in opponent prevents winning the main pot by bluffing', () => {
  const players = config.players.map((p, i) => i === 2 ? {...p,stack:350} : p)
  const h = deal(['As','5s'], false, ['Ks','8s','3d'], players)
  play(h, { type: 'call' })
  play(h, { type: 'raise', raiseTo: 350 })
  play(h, { type: 'allIn' })
  while (h.actor !== 0) play(h, { type: 'fold' })
  play(h, { type: 'call' })
  play(h, { type: 'check' })
  const {rate,traces} = sampleLine(view(h), fighter)
  assert.equal(rate, 0)
  assert.ok(traces.every(t => t.strategy.pressure.foldRate === 0 && t.strategy.pressure.breakEven === null))
})

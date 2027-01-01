import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restore, startHand, testHand } from '#engine/engine'
import { command, fixture, fold, h01Deck, identity, passive, play, table } from './fixture.ts'
import { scope, type Action } from '#engine/model'

test('H01 | all nine players see the river, 36 bets/checks, JJJ wins 900, each decision is recoverable', () => {
  const h = table()
  const view = () => h.view(identity(0))
  assert.equal(view().pot, 150)
  assert.equal(view().seats.reduce((t,p) => t + p.stack, 0), 17850)
  assert.deepEqual(view().hole, ['As','Ah'])
  assert.equal(view().legal, null)
  const dealerOrder = [1,2,3,4,5,6,7,8,0]
  const order = [3,4,5,6,7,8,0,1,2,...dealerOrder,...dealerOrder,...dealerOrder,...dealerOrder]
  for (let i = 0; i < order.length; i++) {
    const seat = order[i]
    const restored = restore(JSON.parse(JSON.stringify(h.snapshot())))
    assert.deepEqual(restored.view(identity(seat)), h.view(identity(seat)))
    if (i === 8) {
      const q = h.current
      assert.ok(q?.kind === 'betting' && q.types.includes('check') && q.minTo === 200)
      assert.deepEqual(view().board, [])
      assert.equal(view().pot, 900)
    }
    if (i === 9 || i === 18 || i === 27) {
      assert.deepEqual(view().board, ['2d','4h','7c','9d','Jc'].slice(0, i / 9 + 2))
      assert.ok(view().seats.every(p => p.streetPaid === 0 && p.stack === 1900))
    }
    const c = play(h, passive(h), seat)
    play(restored, c.action, seat)
    assert.deepEqual(h.snapshot(), restored.snapshot())
    const before = h.snapshot()
    assert.deepEqual(h.submit(identity(seat), c), {ok:true,revision:i+1,duplicate:true})
    assert.deepEqual(h.snapshot(), before)
  }
  assert.equal(h.actor,null)
  assert.equal(view().events.filter(e => e.type === 'Action').length, 36)
  assert.equal(view().events.filter(e => e.type === 'HandCompleted').length, 1)
  assert.deepEqual(h.result?.seats.map(p => p.end), [1900,1900,1900,2800,1900,1900,1900,1900,1900])
  assert.deepEqual(h.snapshot().state.burns, ['2c','3c','4c'])
  assert.equal(h.snapshot().state.cursor,26)
})

for (const mask of ['none','left','right','both'] as const) {
  test('H02 / F02 | BB wins unopposed, expose ' + mask, () => {
    const h = table({}, 3)
    fold(h, 8)
    assert.equal(h.current?.kind,'uncontested')
    assert.equal(h.view(identity(3)).pot,100)
    assert.equal(h.view(identity(3)).seats[2].returned,50)
    const recovered = restore(h.snapshot())
    play(h,{type:'reveal',mask},2)
    play(recovered,{type:'reveal',mask},2)
    assert.deepEqual(h.snapshot(), recovered.snapshot())
    const v = h.view(identity(3))
    assert.equal(v.board.length,0)
    assert.deepEqual(v.result?.seats.map(p => p.net), [0,-50,50,0,0,0,0,0,0])
    const left = mask === 'left' || mask === 'both'
    const right = mask === 'right' || mask === 'both'
    assert.deepEqual(v.seats[2].shown,[left?'Qs':null,right?'Qh':null])
    assert.equal(JSON.stringify(v).includes('Qs'),left)
    assert.equal(JSON.stringify(v).includes('Qh'),right)
  })
}

test('K05 / K12 | all buttons, clockwise rotation, proper blinds, deal twice starting at SB', () => {
  for (let i = 0; i < 9; i++) {
    const h = testHand(fixture(),i,h01Deck())
    const sb = (i+1)%9
    assert.equal(h.actor,(i+3)%9)
    assert.deepEqual(h.view(identity(sb)).hole,['Ks','Kh'])
    assert.deepEqual(h.view(identity(i)).hole,['As','Ah'])
    for (let j = 0; j < 9; j++) play(h,passive(h),(i+j+3)%9)
    assert.equal(h.actor,sb)
    const next = startHand(fixture(),i)
    assert.equal(next.view(identity(0)).button, sb)
  }
  assert.equal(startHand(fixture()).snapshot().state.cursor,18)
})

function twelveSeats(special = false) {
  const players = Array.from({ length: 12 }, (_, i) => ({ playerId: 'player-' + i, stack: 2000, reserve: 500 }))
  const cfg = fixture({ players, humanSeat: 11, special })
  const deck = h01Deck()
  // Button 9 puts both blinds in the new seats. AA versus KK on a dry turn.
  const fixed = { 0:'As', 1:'Ks', 12:'Ah', 13:'Kh', 25:'2c', 26:'3d', 27:'7h', 29:'9s' }
  for (const [index, card] of Object.entries(fixed)) {
    const other = deck.indexOf(card)
    ;[deck[+index], deck[other]] = [card, deck[+index]]
  }
  const h = testHand(cfg, 9, deck)
  function act(action: Action) {
    const cmd = command(h, action, cfg)
    assert.ok(h.submit(identity(cmd.seat, cfg), cmd).ok)
  }
  return { h, cfg, act }
}

test('12 seats: deal, positions, full showdown, wraparound and recovery', () => {
  const { h, cfg, act } = twelveSeats()
  const view = h.view(identity(11, cfg))
  assert.deepEqual(view.hole, ['Ks', 'Kh'])
  assert.deepEqual(view.seats.map(p => p.position),
    ['UTG','UTG+1','UTG+2','MP','MP+1','MP+2','LJ','HJ','CO','BTN','SB','BB'])
  assert.equal(startHand(cfg, 11).view(identity(0,cfg)).button, 0)
  assert.throws(() => startHand(cfg, 12), /INVALID_SEAT/)
  for (let i = 0; i < 60; i++) {
    assert.equal(h.actor, i < 12 ? i : (i + 10) % 12)
    act(passive(h))
  }
  assert.equal(h.result?.pots[0].awards.length, 12)
  assert.equal(h.snapshot().state.cursor, 32)
  assert.deepEqual(restore(h.snapshot()).snapshot(), h.snapshot())
})

test('12 seats: high-seat all-in EV, insurance and both runouts survive replay', () => {
  for (const twice of [true, false]) {
    const { h, act } = twelveSeats(true)
    act({type:'straddle', accept:false})
    for (let i = 0; i < 10; i++) act({type:'fold'})
    for (let i = 0; i < 4; i++) act(passive(h))
    act({type:'allIn'})
    act({type:'call'})
    act({type:'rit', accept:twice})
    act({type:'rit', accept:twice})
    if (!twice) {
      const q = h.current
      assert.ok(q?.kind === 'insurance')
      assert.equal(q.seat, 10)
      assert.equal(q.losses, 2)
      act({type:'insurance', cover:q.options[0].cover})
    }
    assert.ok(h.runout().ok)
    assert.equal(h.result?.pots.length, twice ? 2 : 1)
    const result = h.result!
    assert.ok(result.seats[10].allInEV! > 0)
    assert.ok(Math.abs(result.seats.reduce((sum,p) => sum + p.allInEV!, 0)) < 1e-8)
    assert.deepEqual(restore(h.snapshot()).snapshot(), h.snapshot())
  }
})

test('K01 / K06 / INV-03 | reject invalid setup before play', () => {
  for (const n of [8,10,11,13]) {
    const cfg = fixture()
    cfg.players.length = n
    assert.throws(() => startHand(cfg),/TABLE_SIZE/)
  }
  const cfg = fixture()
  cfg.players[8].playerId = cfg.players[0].playerId
  assert.throws(() => startHand(cfg),/INVALID_PLAYER/)
  for (const n of [0,-1,0.5,NaN,Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => table({4:n}),/INVALID_STACK/)
  }
  const deck = h01Deck()
  deck[50] = deck[49]
  assert.throws(() => testHand(fixture(),0,deck),/DUPLICATE_CARD/)
})

test('B05–07 | two short all-ins reopen 300 but do not reopen 400', () => {
  const h = table({5:400,7:500})
  play(h,{type:'raise',raiseTo:300},3)
  play(h,{type:'call'},4)
  play(h,{type:'allIn'},5)
  play(h,{type:'call'},6)
  play(h,{type:'allIn'},7)
  fold(h,4)
  const q = h.current
  assert.ok(q?.kind === 'betting' && q.minTo === 700)
  play(h,{type:'call'},3)
  play(h,{type:'call'},4)
  const restored = restore(h.snapshot())
  const later = restored.current
  assert.ok(later?.kind === 'betting' && !later.canRaise && later.owed === 100)
  assert.deepEqual(restored.submit(identity(6),command(restored,{type:'allIn'})),{ok:false,error:'RAISE_CLOSED'})
  play(restored,{type:'call'},6)
  assert.equal(restored.view(identity(6)).street,'flop')
})

test('B09 / PT11 | no premature refund, then 400 returned and forced reveal before runout', () => {
  const h = table({1:1000,2:600})
  fold(h,7)
  play(h,{type:'allIn'},1)
  const v = h.view(identity(2))
  assert.equal(v.pot,1100)
  assert.equal(v.unmatched,900)
  assert.ok(v.legal?.kind === 'betting' && v.legal.callAmount === 500 && !v.legal.canRaise)
  assert.equal(v.events.some(e => e.type === 'Refund' || e.type === 'Reveal'),false)
  const last = play(h,{type:'call'},2)
  const end = h.view(identity(2))
  assert.equal(end.pot,1200)
  assert.equal(end.result?.seats[1].returned,400)
  assert.deepEqual(end.events.filter(e => e.type === 'Reveal' || e.type === 'Board').map(e => e.type),
    ['Reveal','Reveal','Board','Board','Board','Board','Board'])
  const recovered = restore(h.snapshot())
  assert.equal(recovered.submit(identity(2),last).ok,true)
  assert.deepEqual(recovered.snapshot(), h.snapshot())
})

test('B10 | two live stacks still bet with a third all-in, main and side pots are paid independently', () => {
  const h = table({3:300})
  play(h,{type:'allIn'},3)
  for (const seat of [4,5]) play(h,{type:'call'},seat)
  fold(h,6)
  assert.equal(h.view(identity(4)).events.some(e => e.type === 'Reveal'),false)
  play(h,{type:'bet',betTo:200},4)
  play(h,{type:'call'},5)
  for (let i = 0; i < 4; i++) play(h,{type:'check'})
  assert.deepEqual(h.result?.pots.map(p => p.amount),[1050,400])
  assert.equal(h.result?.seats[3].won,1050)
  assert.equal(h.result?.seats[5].won,400)
  assert.equal(h.view(identity(4)).events.filter(e=>e.type==='Reveal').length,3)
})

for (const [sb,bb,refund,pot] of [[80,60,0,120],[60,60,0,120],[55,60,5,110],[80,40,10,80]]) {
  test('B15 / B19 | short blind SB ' + sb + ' BB ' + bb, () => {
    const h = table({1:sb,2:bb})
    fold(h,7)
    if (bb > 50) {
      const q = h.current
      assert.ok(q?.kind === 'betting' && q.owed === 10 && !q.canRaise)
      const branch = restore(h.snapshot())
      play(branch,{type:'fold'})
      play(branch,{type:'reveal',mask:'none'})
      assert.equal(branch.result?.seats[2].returned,10)
      assert.equal(branch.result?.seats[2].won,100)
      if (sb === 80) assert.equal(h.submit(identity(1), command(h,{type:'allIn'})).ok,false)
      play(h,sb > 60 ? {type:'call'} : {type:'allIn'},1)
    }
    assert.equal(h.result?.pots[0].amount,pot)
    assert.equal(h.result?.seats.reduce((t,p)=>t+p.returned,0),refund)
  })
}

test('PT06 / PT10 | last river raiser acts first, Muck confirmation, sole winner stays hidden', () => {
  const h = table({},6)
  fold(h,2)
  play(h,{type:'call'},5)
  play(h,{type:'call'},6)
  fold(h,5)
  for (let i=0;i<4;i++) play(h,{type:'check'})
  play(h,{type:'bet',betTo:100},5)
  play(h,{type:'raise',raiseTo:300},6)
  play(h,{type:'call'},5)
  assert.equal(h.actor,6)
  const snap = h.snapshot()
  assert.deepEqual(h.submit(identity(6),command(h,{type:'muck'})),{ok:false,error:'CONFIRM_REQUIRED'})
  assert.deepEqual(h.snapshot(),snap)
  play(h,{type:'muck',confirmed:true})
  assert.equal(h.result?.seats[5].won,950)
  assert.ok(h.view(identity(3)).seats.every(p=>p.shown.every(c=>c===null)))
})

test('B11 / B12 / F01 / F04 | scoped commands, clean projections and atomic rejection', () => {
  const deck = h01Deck()
  const h = table()
  const who = identity(3)
  const other = [...deck]
  ;[other[0],other[40]] = [other[40],other[0]]
  ;[other[18],other[30]] = [other[30],other[18]]
  const variant = testHand(fixture(),0,other)
  assert.deepEqual(variant.view(who),h.view(who))
  const v = h.view(who)
  v.board.push('As')
  v.seats[0].stack = 0
  v.events.length = 0
  assert.deepEqual(variant.view(who),h.view(who))
  const before = h.snapshot()
  const c = command(h,{type:'call'})
  for (const changed of [{mode:'career' as const},{handId:'other'},{saveId:'test-2'},{playerId:'other'}]) {
    const bad = {...who,...changed}
    assert.throws(()=>h.view(bad),/UNAUTHORIZED/)
    assert.equal(h.submit(bad,c).ok,false)
  }
  for (const amount of [199,-1,2.1,Infinity,NaN,Number.MAX_SAFE_INTEGER + 1]) {
    const bad = command(h,{type:'raise',raiseTo:amount})
    assert.deepEqual(h.submit(who,bad),variant.submit(who,bad))
    assert.equal(h.submit(who,bad).ok,false)
  }
  for (const bad of [{...c,expectedRevision:1},{...c,promptId:'stale'},{...c,seat:4},{...c,handId:'old'},
    {...c,stack:9999},{...c,action:{type:'call',amount:1} as Action}]) assert.equal(h.submit(who,bad).ok,false)
  assert.deepEqual(h.snapshot(),before)
  play(h,c.action)
  assert.deepEqual(h.submit(who,{...c,action:{type:'fold'}}),{ok:false,error:'COMMAND_CONFLICT'})
  const career = fixture({mode:'career',gameDay:1})
  const second = testHand(career,0,deck)
  assert.equal(second.submit({...who,...scope(career)},c).ok,false)
})

test('B16 / F08 | confirmation is bound to one prompt even if price repeats', () => {
  const h = table({},2)
  for (let i=0;i<8;i++) play(h,{type:'call'})
  const c = command(h,{type:'fold'})
  const who = identity(2)
  const before = h.snapshot()
  assert.deepEqual(h.submit(who,c),{ok:false,error:'CONFIRM_REQUIRED'})
  assert.deepEqual(h.snapshot(),before)
  play(h,{type:'check'})
  play(h,{type:'check'})
  const fresh = command(h,{type:'fold',confirmed:true})
  assert.deepEqual(h.submit(who,{...fresh,promptId:c.promptId}),{ok:false,error:'CHOICE_EXPIRED'})
  play(h,fresh.action)
  assert.deepEqual(h.submit(who,fresh),{ok:true,revision:11,duplicate:true})
})

test('RST01 / RST04 / RST06 | fault before final commit, retry, lost ack, corruption and versions', () => {
  let fail = true
  const h = testHand(fixture(),0,h01Deck(),revision=>{
    if (revision === 9 && fail) throw new Error('simulated failure')
  })
  fold(h,8)
  const snap = h.snapshot()
  const c = command(h,{type:'reveal',mask:'left'})
  assert.deepEqual(h.submit(identity(2),c),{ok:false,error:'COMMIT_FAILED'})
  assert.deepEqual(h.snapshot(),snap)
  fail = false
  play(h,c.action)
  const ok = restore(h.snapshot())
  assert.deepEqual(ok.submit(identity(2),c),{ok:true,revision:9,duplicate:true})
  assert.deepEqual(ok.snapshot(),h.snapshot())
  for (const corrupt of [
    (s:typeof snap) => {s.state.cursor++},
    (s:typeof snap) => {s.state.config.players[1].playerId = 'other'},
    (s:typeof snap) => {const d = s.state.deck; [d[50],d[51]] = [d[51],d[50]]},
    (s:typeof snap) => {s.state.events.splice(1,1)},
    (s:typeof snap) => {s.state.seats[0].stack++},
    (s:typeof snap) => {s.commands.pop()},
    (s:typeof snap) => {s.state.seats[0].hole[0] = '6h'},
  ]) {
    const copy = h.snapshot()
    corrupt(copy)
    const saved = JSON.stringify(copy)
    assert.throws(()=>restore(copy),/INVALID_SNAPSHOT/)
    assert.equal(JSON.stringify(copy),saved)
  }
  assert.throws(()=>restore({...snap,schemaVersion:99} as unknown as typeof snap),/UNSUPPORTED_VERSION/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSession, slotInfo, key, greeting } from '../web/session.js'
import { labels, publicText } from '../web/table.js'
import { panel } from '../web/panels.js'
import { controls, callPrice, chipInput } from '../web/controls.js'

function memory() {
  const entries = new Map()
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  }
}

const slots=store=>[1,2,3].map(n=>slotInfo(store.getItem(key(n)),key(n),'free'))

test('old and new table talk shows only the publicly quoted cards, together',()=>{
  const line={zh:'第 5 手你亮过 Th Ad。',en:'You showed Th Ad in #5.'}
  for (const en of [false,true]) {
    const {t}=labels({en})
    assert.equal(publicText(line,t),t(line.zh,line.en).replace('Th Ad','<span class="shown-cards">10♥ A♦</span>'))
    assert.equal(publicText('Ks <i>',t),'<span class="shown-cards">K♠</span> &lt;i&gt;')
    assert.equal(publicText('Check',t),'Check')
  }
})

test('viewing a cleared slot stays empty until a real change, including after invalid setup',()=>{
  const store=memory()
  for (const mode of ['free','career']) {
    const id=key(2,mode)
    const game=openSession(store,2,mode,{lobby:true})
    assert.throws(()=>game.enter({bb:-1}),/Invalid stakes/)
    assert.equal(store.getItem(id),null)
    assert.equal(game.read().number,0)
    game.note(mode==='free'?'p1':'c1','hello')
    assert.equal(slotInfo(store.getItem(id),id,mode).lobby,true)
    assert.deepEqual(openSession(store,2,mode,{lobby:true}).read().notes,game.read().notes)
  }
})

test('save panel offers deletion for populated and damaged slots only, with explicit confirmation',()=>{
  const ctx={state:{},lang:labels({}),mode:'career',slot:2,saves:[null,{lobby:true},{error:true}]}
  const list=panel('save','',ctx)
  assert.deepEqual([...list.matchAll(/data-do="deleteSlot" data-value="(\d)"/g)].map(m=>m[1]),['2','3'])
  const confirm=panel('deleteSlot','2',ctx)
  assert.match(confirm,/删除生涯模式存档 2？/)
  assert.match(confirm,/当前存档/)
  assert.match(confirm,/取消/)
  assert.match(confirm,/永久删除/)
  assert.doesNotMatch(panel('deleteSlot','3',ctx),/当前存档/)
})

function complete(game) {
  let state = game.read()
  while (!state.view.result) {
    if (state.view.actor) state = game.step()
    else {
      const q = state.view.legal
      const action = q.kind === 'uncontested' ? { type: 'reveal', mask: 'none' }
        : q.kind === 'showdown' ? { type: 'show' } : { type: q.callAmount ? 'call' : 'check' }
      state = game.act(action, q.promptId)
    }
  }
  return state
}

test('save slots isolate active hands, private notes, public actions and per-prompt expressions', t => {
  t.mock.method(crypto, 'getRandomValues', a => a.fill(6)) // hero acts first
  const store = memory()
  assert.deepEqual(slots(store), [null, null, null])
  const game = openSession(store)
  const { view } = game.read()
  const token = view.legal.promptId
  assert.throws(() => game.step())
  assert.throws(() => game.next())
  assert.throws(() => game.skip())
  assert.throws(() => game.act({ type: 'call' }, token + 'stale'))
  assert.throws(() => game.act({ type: 'raise', raiseTo: 101 }, token))
  assert.throws(() => game.express({ phrase: 8 }, token))
  assert.throws(() => game.express({ mood: 'smile', target: 9 }, token))
  assert.throws(() => game.express({}, token))
  game.express({ phrase: 0, target: 1 }, token)
  assert.throws(() => game.express({ mood: 'wow' }, token))
  const marked = view.seats[1].playerId
  const state = game.note(marked, '  test  ')
  assert.equal(state.notes[marked], 'test')
  assert.deepEqual(state.view, view)
  assert.deepEqual(openSession(store).read(), state)
  assert.deepEqual(openSession(store, 2).read().notes, {})
  const folded = game.act({ type: 'fold' }, token)
  assert.deepEqual(openSession(store).read(), folded)
  assert.throws(() => game.act({ type: 'fold' }, token))
  const end = game.skip()
  assert.equal(end.net, 0)
  assert.deepEqual(end.history, [{ number: 1, round: 1, view: end.view }])
  assert.equal(end.view.seats.some(p => 'hole' in p), false)
  const sent = game.express({ mood: 'cool' }, 'end1')
  assert.equal(sent.expressions.length, 2)
  assert.throws(() => game.express({ phrase: 2 }, 'end1'))
  assert.deepEqual(openSession(store).read(), sent)
  assert.deepEqual(slots(store).map(s => s?.completed), [true, false, undefined])
  sent.history[0].view.hole = []
  assert.equal(game.read().history[0].view.hole.length, 2)
  assert.deepEqual(game.next().expressions, [])
})

test('chip carry, manual rebuy, dealer rotation and public result survive restart', t => {
  t.mock.method(crypto, 'getRandomValues', a => a.fill(8)) // small blind
  const store = memory()
  const game = openSession(store, 3)
  let state = game.read()
  while (state.view.actor) state = game.step()
  game.act({ type: 'fold', confirmed: true }, state.view.legal.promptId)
  const end = game.skip()
  assert.equal(end.net, -50)
  assert.throws(() => game.next({ topUp: 9950 }))
  const limit = Math.max(...end.view.result.seats.slice(1).map(s => s.end))
  assert.ok(limit > 10000)
  assert.throws(() => game.next({ topUp: limit+1 }))
  const next = game.next({ topUp: limit })
  assert.equal(next.view.button, 0)
  assert.equal(next.net, -50)
  assert.equal(next.view.seats[0].stack, limit)
  for (const p of next.view.seats.slice(1)) {
    assert.equal(p.stack + p.grossPaid, end.view.result.seats[p.seat].end || 10000)
  }
  assert.deepEqual(openSession(store, 3).read(), next)
})

// The hero folds first and keeps a full buy-in as the opponents play on.
function deepTable(t,mode,prefs={},bb=10) {
  const career=mode==='career'
  t.mock.method(Math,'random',()=>career ? .99 : .5)
  // Use a contested career deal so the winner gets deep enough to test the cash cap.
  t.mock.method(crypto,'getRandomValues',a=>a.fill(career?78:6))
  const store=memory()
  const open=()=>openSession(store,1,mode,{lobby:true,preferences:()=>prefs})
  const game=open()
  const {view}=game.enter(career?{bb,buy:150*bb}:{})
  assert.throws(()=>game.topUp(1))
  game.act({type:'fold'},view.legal.promptId)
  return {game,open,end:game.skip()}
}

for (const mode of ['free','career']) test(mode+': match the deepest stack, pay only the difference and preserve the receipt',t=>{
  const {game,open,end}=deepTable(t,mode)
  const base=end.settings.cap, limit=Math.max(...end.view.result.seats.slice(1).map(s=>s.end))
  assert.equal(end.view.seats[0].stack,base)
  assert.ok(limit>base+1)
  const lang=labels({},end.settings.bb)
  const button=state=>controls(state,lang,{},{}).match(/<button [^>]*data-do="topup"[^>]*>/)[0]
  assert.doesNotMatch(button(end),/disabled/)
  assert.match(panel('topup','',{state:end,lang}),/补到最深/)
  assert.throws(()=>game.topUp(limit+1))
  assert.throws(()=>game.topUp(base+0.5))
  game.topUp(base+1)
  const filled=open().topUp(limit)
  assert.match(button(filled),/disabled/)
  assert.equal(filled.settings.cap,base)
  assert.equal(filled.view.seats[0].stack,limit)
  assert.equal(filled.available,end.available-(limit-base))
  assert.equal(filled.total,end.total)
  assert.deepEqual(filled.history,end.history)
  if (mode==='career') assert.equal(filled.book.account.balance,end.book.account.balance)
  else assert.equal(filled.freeLedger.topUps,limit-base)
  const next=open().next()
  assert.equal(next.available,filled.available)
  assert.equal(next.view.seats[0].stack+next.view.seats[0].grossPaid,limit)
  assert.equal(next.changes.find(c=>c.seat===0).amount,limit-base)
})

test('career caps both ways of topping up at the available balance',t=>{
  const {game,end}=deepTable(t,'career',{},50)
  assert.ok(end.topUp.limit>10000)
  assert.equal(end.topUp.max,10000)
  assert.throws(()=>game.next({topUp:10001}))
  assert.throws(()=>game.topUp(10001))
  const full=game.topUp(10000)
  assert.equal(full.available,0)
  assert.equal(full.refilled,2500)
  assert.equal(full.book.account.balance,10000)
  assert.throws(()=>game.topUp(10001))
})

test('automatic top-ups follow the requested target, even on a deeper table',t=>{
  const {game,end}=deepTable(t,'career',{refill:true,below:160,target:170})
  assert.ok(end.topUp.limit>1700)
  assert.equal(end.view.seats[0].stack,1700)
  assert.equal(end.refilled,200)
  assert.equal(end.available,8300)
  assert.equal(game.automaticTarget(),0)
})

test('an all-in can resume and skip; only the committed result changes session net', t => {
  t.mock.method(crypto, 'getRandomValues', a => a.fill(6))
  const store = memory()
  const game = openSession(store)
  const pending = game.act({ type: 'allIn' }, game.read().view.legal.promptId)
  assert.equal(pending.net, 0)
  assert.equal(pending.view.seats[0].allIn, true)
  const reopened = openSession(store)
  assert.deepEqual(reopened.read(), pending)
  const end = completeAfterSkip(reopened)
  assert.equal(end.net, end.view.result.seats[0].net)
  const next = reopened.next()
  const hero = next.view.seats[0]
  assert.equal(hero.stack + hero.grossPaid, end.view.result.seats[0].end || 10000)

  function completeAfterSkip(session) {
    const state = session.skip()
    if (state.view.result) return state
    assert.equal(state.view.legal.kind, 'uncontested')
    return session.act({ type: 'reveal', mask: 'none' }, state.view.legal.promptId)
  }
})

test('a stale window or failed write cannot commit later actions or expose unpersisted chips', t => {
  t.mock.method(crypto, 'getRandomValues', a => a.fill(6))
  const store = memory()
  const game = openSession(store)
  const stale = openSession(store)
  const before = game.note('p2', 'private')
  const call = session => session.act({ type: 'call' }, before.view.legal.promptId)
  assert.throws(() => call(stale))
  assert.deepEqual(openSession(store).read(), before)
  const fail = t.mock.method(store, 'setItem', () => { throw Error('quota') })
  assert.throws(() => call(game))
  fail.mock.restore()
  assert.deepEqual(game.read(), before)
  assert.throws(() => call(game))
  assert.deepEqual(openSession(store).read(), before)
})

test('unreadable, version-mismatched and tampered snapshots are retained', () => {
  const store = memory()
  const key = openSession(store).read().view.saveId
  const save = JSON.parse(store.getItem(key))
  const newer = { ...save, version: 2 }
  save.snapshot.state.seats[0].stack++
  for (const raw of ['{', JSON.stringify(newer), JSON.stringify(save)]) {
    store.setItem(key, raw)
    assert.deepEqual(slots(store)[0], { error: true })
    assert.throws(() => openSession(store))
    assert.equal(store.getItem(key), raw)
  }
})

test('repeated matches retain 3–4 familiar opponents, directed encounters and bounded history', () => {
  const store = memory()
  const game = openSession(store)
  let net = 0
  for (let number = 1; number <= 32; number++) {
    const end = complete(game)
    net += end.view.result.seats[0].net
    assert.equal(end.number, number)
    assert.equal(end.net, net)
    assert.equal(end.history.length, Math.min(number, 30))
    assert.equal(end.history.at(-1).number, Math.max(1, number - 29))
    if (number % 3) {
      game.next()
      continue
    }
    const prior = end.view.seats.slice(1).map(p => p.playerId)
    const opponent = number % 2 ? prior[0] : Array.from({ length: 15 }, (_, i) => 'p' + (i + 1)).find(id => !prior.includes(id))
    game.note(opponent, 'seen')
    const next = game.next({ rematch: true, opponent })
    const ids = next.view.seats.slice(1).map(p => p.playerId)
    assert.ok(ids.includes(opponent))
    assert.ok([3, 4].includes(ids.filter(id => prior.includes(id)).length))
    assert.equal(next.round, end.round + 1)
    net = 0
    assert.equal(next.net, net)
    assert.equal(next.notes[opponent], 'seen')
    const { minds } = JSON.parse(store.getItem(next.view.saveId))
    assert.equal(ids.filter(id => minds[id].deep).length, 4)
    assert.ok(prior.every(id => minds[id].memory.p0.hands > 0))
    assert.deepEqual(openSession(store).read(), next)
  }
})

test('decimal BB inputs must convert exactly to whole chips',()=>{
  for (const bb of [2,10,20,50,100,200,500]) {
    for (const chips of [1,3,29,100,551,10000,bb*1000-1])
      assert.equal(chipInput(String(chips/bb),bb),String(chips))
    assert.equal(chipInput('1.000001',bb),'')
  }
  assert.equal(chipInput('2.90',100),'290')
  assert.equal(chipInput('2.9',1),'')
  assert.equal(chipInput('290',1),'290')
  for (const bad of ['','-1','1e2','0xA','2,5','1.2.3','999999999999999999']) assert.equal(chipInput(bad,100),'')
})

test('short blinds and an all-in call never create a one-click pre-call',t=>{
  t.mock.method(crypto,'getRandomValues',a=>a.fill(8))
  const state=openSession(memory()).read(),v=state.view
  assert.ok(v.actor>0)
  v.seats[0].stack=50
  v.seats.forEach(p=>p.streetPaid=Math.min(60,p.streetPaid))
  assert.equal(callPrice(v),50)
  const html=controls(state,labels({en:true}),{},{})
  assert.doesNotMatch(html,/data-value="call:/)
  assert.match(html,/Confirm on turn/)
  v.seats[0].stack=51
  assert.match(controls(state,labels({}),{},{}),/data-value="call:50"/)
  v.street='flop'
  assert.equal(callPrice(v),10)
})

test('favourites persist separately per save and leave the active prompt intact',t=>{
  const {game,open,end}=deepTable(t,'free')
  assert.throws(()=>game.favourite(0))
  const next=game.next()
  assert.throws(()=>game.favourite(next.number))
  const marked=game.favourite(end.number)
  assert.deepEqual(marked.view,next.view)
  assert.deepEqual(open().read().favourites,[end.number])
  assert.deepEqual(game.favourite(end.number).favourites,[])
  assert.deepEqual(open().read().favourites,[])
})

test('returning greetings reference only a familiar player’s public memory',()=>{
  const ids=['p0','p1','p2'],minds={p1:{memory:{}},p2:{memory:{},show:.9,emotion:.2}}
  assert.equal(greeting(ids,minds,()=>0),undefined)
  const story={handId:'22',cards:['Ah']}
  minds.p2.memory.p0={hands:4,bond:.2,anchor:story}
  assert.equal(greeting(ids,minds,()=>1),undefined)
  const line=greeting(ids,minds,()=>0)
  assert.equal(line.seat,2)
  assert.equal(line.target,0)
  assert.equal(line.sourceHand,'22')
  assert.match(line.zh,/Ah/)
  story.cards=[]
  assert.doesNotMatch(greeting(ids,minds,()=>0).en,/Ah|#22/)
})

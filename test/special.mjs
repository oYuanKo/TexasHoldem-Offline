import test from 'node:test'
import assert from 'node:assert/strict'
import { standardDeck, shuffle, RANKS } from '../dist/src/cards.js'
import { rankSeven } from '../dist/src/rank.js'
import { enumerate, premiums, score } from '../dist/src/special.js'
import { testHand, restore } from '../dist/src/engine.js'
import { scope } from '../dist/src/model.js'
import { runoutSteps } from '../web/motion.js'

const base = { saveId:'gdd', mode:'free', handId:'x', sessionId:'s', humanSeat:1,
  smallBlind:50, bigBlind:100, special:true }
const who = seat => ({ ...scope(base), seat, playerId:'p'+seat })
const view = (h,seat) => h.view(who(seat))
const action = (type, fields={}) => ({ type,...fields })
const vote = accept => action('rit',{accept})
const post = accept => action('straddle',{accept})
const insure = cover => action('insurance',{cover})
const submit = (h,cmd) => h.submit(who(cmd.seat), cmd)
function send(h,a,seat=h.actor) {
  const q = view(h,seat).legal
  const cmd = { ...scope(base), seat, action:typeof a==='string'?action(a):a,
    commandId:'n'+q.expectedRevision, expectedRevision:q.expectedRevision, promptId:q.promptId }
  const receipt = submit(h,cmd)
  assert.equal(receipt.ok,true,JSON.stringify({receipt,cmd}))
  return cmd
}
function unchanged(h) {
  const copy = restore(JSON.parse(JSON.stringify(h.snapshot())))
  assert.deepEqual(copy.snapshot(),h.snapshot())
  return copy
}
function deck(cards={}) {
  const unused = standardDeck().filter(c=>!Object.values(cards).includes(c))
  return Array.from({length:52},(_,i)=>cards[i]??unused.shift())
}
function table(stacks={},reserve=500,pack=standardDeck(),extra={},probe) {
  return testHand({...base,...extra,players:Array.from({length:9},(_,i)=>({
    playerId:'p'+i,stack:stacks[i]??1500,reserve,
  }))},0,pack,probe)
}
const checks = (h,n) => { for(let i=0;i<n;i++) send(h,'check') }
const folds = (h,n) => { for(let i=0;i<n;i++) send(h,'fold') }
const suited = {0:'As',9:'Ah',1:'Ks',10:'Kh',19:'2c',20:'3c',21:'7c',23:'9c',25:'4c'}
function heads(street=4,pack=deck(suited),reserve=500,stacks={1:121,2:101},extra={}) {
  const h = table(stacks,reserve,pack,extra)
  if (h.current.kind==='straddle') send(h,post(false))
  folds(h,7)
  if (street) {
    send(h,'call')
    checks(h,1+(street-3)*2)
  }
  send(h,'allIn')
  assert.ok(!view(h,1).seats[2].shown[0])
  send(h,'call')
  return h
}
const settle = h => {
  if (h.current?.kind==='runout') assert.ok(h.runout().ok)
  assert.ok(h.result)
  assert.equal(h.result.seats.reduce((a,p)=>a+p.net,0),0)
  assert.ok(Math.abs(h.result.seats.reduce((a,p)=>a+p.allInEV,0)) < 1e-8)
  assert.equal(view(h,0).events.filter(e=>e.type==='HandCompleted').length,1)
  assert.equal(view(h,1).result.seats[1].allInEV,undefined)
}

test('B13/B18/B20 | UTG acts before anyone sees cards, 2 BB threshold, option and short raise',()=>{
  for (const stack of [199,200,201]) {
    const h=table({3:stack})
    if(stack<200) {assert.equal(h.current.kind,'betting');continue}
    assert.equal(h.current.kind,'straddle')
    assert.equal(h.current.amount,200)
    assert.equal(h.actor,3)
    for(let i=0;i<9;i++) assert.deepEqual(view(h,i).hole,[])
    const cmd=send(h,post(true))
    assert.equal(h.actor,4)
    assert.equal(h.current.minTo,400)
    assert.equal(view(h,3).seats[3].stack,stack-200)
    assert.equal(view(h,3).seats[3].allIn,stack===200)
    assert.deepEqual(view(h,3).hole,[standardDeck()[2],standardDeck()[11]])
    assert.ok(submit(h,cmd).duplicate)
    unchanged(h)
  }
  const h=table()
  send(h,post(true))
  for(let i=0;i<8;i++) send(h,'call')
  assert.equal(h.actor,3)
  assert.equal(h.current.minTo,400)
  send(h,'check')
  assert.equal(h.current.minTo,100)
  const short=table({4:250})
  send(short,post(true));send(short,'allIn');send(short,'call');folds(short,6)
  assert.equal(short.actor,3)
  assert.equal(short.current.owed,50)
  assert.equal(short.current.minTo,450)
  const snap=short.snapshot()
  assert.throws(()=>send(short,action('raise',{raiseTo:449})),/INVALID_TARGET/)
  assert.deepEqual(short.snapshot(),snap)
  send(short,action('raise',{raiseTo:450}))
  const fail=table({},0,standardDeck(),{},()=>{throw Error()})
  assert.throws(()=>send(fail,post(true)),/COMMIT_FAILED/)
  assert.equal(fail.snapshot().state.cursor,0)
  unchanged(fail)
})

test('X01/X02/X06 | both votes required, no visible change before the second private answer',()=>{
  for (const first of [1,2]) for (const yes of [true,false]) for (const agree of [true,false]) {
    let h=heads()
    const other=first===1?2:1
    const before=view(h,other), spectator=view(h,4)
    assert.equal(before.legal.kind,'rit')
    assert.equal(before.events.filter(e=>e.type==='Reveal' && e.forced).length,2)
    assert.equal(before.events.filter(e=>e.type==='Refund').length,1)
    assert.equal(before.pot,202)
    const cmd=send(h,vote(yes),first)
    h=unchanged(h)
    assert.equal(view(h,first).legal,null)
    assert.deepEqual(view(h,other),before)
    assert.deepEqual(view(h,4),spectator)
    assert.ok(submit(h,cmd).duplicate)
    send(h,vote(agree),other)
    assert.equal(view(h,other).events.find(e=>e.type==='Runs').count,yes&&agree?2:1)
    if(yes&&agree) {
      assert.equal(h.current.kind,'runout')
      assert.equal(h.snapshot().state.offer,undefined)
    } else {
      assert.equal(h.current.kind,'insurance')
      assert.equal(view(h,2).legal,null)
      assert.equal(view(h,2).actor,null)
      assert.equal(view(h,2).phase,'runout')
      send(h,insure(0))
    }
    settle(h)
    assert.equal(h.result.insurance,undefined)
  }
})

test('X12/RST03 | same-deck two-board continuity before flop, after flop, on turn',()=>{
  for (const [prefix,consumed] of [[0,16],[3,8],[4,4]]) {
    const h=heads(prefix)
    const start=h.snapshot().state.cursor
    send(h,vote(true));send(h,vote(true))
    assert.equal(h.snapshot().state.cursor,start+consumed/2)
    assert.equal(h.result,null)
    const resumed=unchanged(h)
    settle(resumed)
    const s=resumed.snapshot().state
    assert.equal(s.cursor,start+consumed)
    assert.equal(s.board2.length,5)
    assert.deepEqual(s.board2.slice(0,prefix),s.board.slice(0,prefix))
    assert.equal(new Set([...s.board,...s.board2]).size,10-prefix)
    assert.equal(s.events.filter(e=>e.type==='Board'&&e.runIndex===1).length,5-prefix)
    assert.equal(resumed.runout().ok,false)
    unchanged(resumed)
  }
})

test('X05 | 301 splits into 151 + 150, A wins first, second ties',()=>{
  const pack=deck({1:'As',10:'Ah',2:'Ks',11:'Kh',19:'2c',20:'3c',21:'7c',23:'9d',25:'4h',27:'9c',29:'4c'})
  const h=table({2:150,3:150},500,pack,{smallBlind:1,bigBlind:2})
  send(h,post(false));send(h,'call');folds(h,7);send(h,'check')
  send(h,'allIn');send(h,'call');send(h,vote(true));send(h,vote(true));settle(h)
  assert.deepEqual(h.result.pots.map(p=>[p.potId,p.runIndex,p.amount]),[[0,0,151],[0,1,150]])
  assert.deepEqual(h.result.seats.slice(1,4).map(p=>p.won),[0,226,75])
})

test('X03/X04/X11 | no double run or insurance on multi-way, river, uncontested',()=>{
  const h=table({1:800,2:700,3:600})
  send(h,post(false));send(h,'call');folds(h,6);send(h,'call');send(h,'check')
  send(h,'allIn');send(h,'call');send(h,'call');settle(h)
  assert.equal(h.result.pots.length,2)
  assert.equal(view(h,0).events.some(e=>e.type==='Runs'),false)
  assert.equal(view(h,0).events.filter(e=>e.type==='Reveal'&&e.forced).length,3)
  const river=heads(5)
  settle(river)
  assert.equal(view(river,0).events.some(e=>e.type==='Runs'),false)
  assert.equal(view(river,0).events.filter(e=>e.type==='Reveal'&&e.forced).length,2)
  const last=table()
  send(last,post(false));send(last,'allIn');folds(last,8)
  assert.equal(last.current.kind,'uncontested')
  send(last,action('reveal',{mask:'left'}));settle(last)
  assert.equal(view(last,1).seats[3].shown[1],null)
})

test('X07/X10/X13 | exact exposed-card pricing, hidden dead cards irrelevant, prompts bound to hand',()=>{
  const fixed={...suited,20:'3d',21:'7h',23:'9s'}
  const a=heads(4,deck({...fixed,8:'Kc'}),500,{1:440,2:440})
  const b=heads(4,deck({...fixed,18:'Kc',25:'Kd'}),500,{1:440,2:440})
  for(const h of [a,b]) {
    send(h,vote(false));send(h,vote(true))
    const q=h.current
    assert.deepEqual([q.wins,q.ties,q.losses,q.total],[42,0,2,44])
    assert.equal(q.options.at(-1).premium,20)
  }
  assert.deepEqual(a.current,b.current)
  const cmd=send(a,insure(440))
  assert.equal(submit(b,{...cmd,handId:'wrong'}).error,'WRONG_SCOPE')
  send(b,insure(440));settle(a);settle(b)
  assert.equal(a.result.insurance.payout,0)
  assert.equal(b.result.insurance.payout,440)
  assert.equal(a.result.seats[1].allInEV,b.result.seats[1].allInEV)
  for(const [street,total,premium] of [[0,1712304,18],[3,990,10],[4,44,13]]) {
    const h=heads(street)
    send(h,vote(false));send(h,vote(false))
    assert.equal(h.current.total,total)
    assert.equal(h.current.options.at(-1).premium,premium)
    send(h,insure(101))
    assert.equal(h.current.kind,'runout')
    settle(h)
    assert.equal(h.snapshot().state.board.length,5)
    assert.equal(h.result.insurance.premium,premium)
    assert.equal(h.runout().ok,false)
  }
  const single=heads(4,deck(fixed),0,{1:440,2:440},{special:false,trackEV:true})
  settle(single)
  assert.equal(single.result.seats[1].allInEV,a.result.seats[1].allInEV)
})

test('X08 | missing public cards, ties and unbeatable exposed hands do not produce offers',()=>{
  const query={pots:[{eligible:[0,1],amount:200}],button:0,board:['Ts','Js','Qs','Ks']}
  assert.throws(()=>enumerate({...query,shown:[['As','Ah'],[null,null]]}),/INCOMPLETE_PUBLIC_LOCK/)
  assert.equal(enumerate({...query,shown:[['As','Ah'],['3c','4c']]}).leader,undefined)
  const h=heads(4,deck({...suited,0:'As',9:'Kh',1:'Ah',10:'Ks',19:'2c',20:'3d',21:'7h',23:'9s'}))
  send(h,vote(true));send(h,vote(false));settle(h)
  assert.equal(h.result.insurance,undefined)
})

test('X09/X14/X15 | a 101 policy costs 13, pays 50 on a tie, never debits twice',()=>{
  for (const balance of [12,13]) {
    let h=heads(4,deck(suited),balance)
    send(h,vote(false));send(h,vote(true));h=unchanged(h)
    const q=h.current
    assert.deepEqual([q.wins,q.ties,q.losses,q.total,q.invested],[34,9,1,44,101])
    assert.deepEqual(q.options.map(o=>o.cover),[25,50,75,101])
    assert.deepEqual(q.options.at(-1),{cover:101,tie:50,premium:13,available:balance>=13})
    if (balance<13) {
      assert.throws(()=>send(h,insure(101)),/INVALID_COVER/)
      assert.deepEqual(h.current,q)
      continue
    }
    const cmd=send(h,insure(101))
    assert.equal(h.current.kind,'runout')
    assert.equal(h.result,null)
    h=unchanged(h)
    assert.equal(h.snapshot().state.policy.premium,13)
    assert.equal(submit(h,cmd).duplicate,true)
    settle(h)
    const policy={seat:1,cover:101,premium:13,tie:50,payout:50,net:37}
    assert.deepEqual(h.result.insurance,policy)
    assert.deepEqual(view(h,1).result.insurance,policy)
    assert.equal(view(h,2).result.insurance,undefined)
    assert.equal(view(h,3).result.insurance,undefined)
    assert.equal(h.result.seats[1].net,0)
    assert.equal(submit(h,cmd).duplicate,true)
    unchanged(h)
  }
})

test('Saved hands keep their original quote, policy and settlement across upgrades',()=>{
  const saved=heads(4).snapshot()
  saved.rulesVersion='gdd-1.3/ordinary-1'
  let h=restore(saved)
  assert.equal(view(h,1).rulesVersion,saved.rulesVersion)
  send(h,vote(false));send(h,vote(false))
  h=unchanged(h)
  assert.equal(h.current.options.at(-1).premium,14)
  send(h,insure(101))
  h=unchanged(h)
  settle(h)
  assert.equal(unchanged(h).result.insurance.net,36)
  const tampered=h.snapshot()
  tampered.state.policy.premium=13
  assert.throws(()=>restore(tampered),/INVALID_SNAPSHOT/)
})

test('X16 | deduplication, exact integer ceil and arithmetic near the safe limit',()=>{
  const fair={wins:42,ties:0,losses:2,total:44}
  assert.deepEqual(premiums(2,fair,10).map(x=>x.cover),[2])
  assert.deepEqual(premiums(3,fair,10).map(x=>x.cover),[2,3])
  const cost=losses=>premiums(300,{losses,wins:30000-losses,ties:0,total:30000},101).at(-1).premium
  assert.equal(cost(10000),100)
  assert.equal(cost(10001),101)
  const huge=Number.MAX_SAFE_INTEGER
  assert.equal(premiums(huge,fair,huge).at(-1).premium,Number((BigInt(huge)*2n+43n)/44n))
})

test('Enumeration rank is equivalent to independent 21-subset evaluation',()=>{
  let state=15
  const pick=bound=>((state=(Math.imul(1664525,state)+1013904223)>>>0)%bound)
  for(let i=0;i<20000;i++) {
    const cards=shuffle(standardDeck(),pick).slice(0,7)
    const masks=[0,0,0,0]
    for(const c of cards) masks['shdc'.indexOf(c[1])] |= 1<<RANKS.indexOf(c[0])
    const [category,...kickers]=rankSeven(cards)
    const packed=category*2**20+kickers.reduce((n,k)=>16*n+k-2,0)
    assert.equal(score(...masks),packed,cards.join(' '))
  }
})

test('live showdown shows only the current public street, including both runs',()=>{
  for (const twice of [true,false]) {
    const h=heads(3),before=view(h,1)
    send(h,vote(twice));send(h,vote(twice))
    if (h.current.kind==='insurance') send(h,insure(0))
    settle(h)
    const final=view(h,1)
    const steps=runoutSteps(before,final)
    assert.deepEqual(steps.filter(s=>s.view.events.at(-1).type==='Board')
      .map(({view:v})=>[v.board.length,v.board2?.length??0]),
      twice?[[4,3],[5,3],[5,4],[5,5]]:[[4,0],[5,0]])
    for (const {view:v} of steps) {
      assert.equal(v.result,null)
      assert.equal(v.legal,null)
      assert.equal(v.actor,null)
      assert.ok(v.events.every(e=>!['Award','HandCompleted'].includes(e.type)))
      assert.deepEqual(v.seats.map(p=>p.stack),before.seats.map(p=>p.stack))
      assert.deepEqual(v.board,final.board.slice(0,v.board.length))
      if (twice) assert.deepEqual(v.board2,final.board2.slice(0,v.board2.length))
    }
    assert.ok(final.result)
    assert.deepEqual(runoutSteps(final,final),[])
  }
})

test('live runout includes the last call before a forced reveal and waits to award',()=>{
  const h=table({1:800,2:700,3:600})
  send(h,post(false));send(h,'call');folds(h,6);send(h,'call');send(h,'check')
  send(h,'allIn');send(h,'call')
  const before=view(h,1)
  send(h,'call');settle(h)
  const steps=runoutSteps(before,view(h,1))
  assert.deepEqual(steps.map(s=>s.view.board.length),[3,4,5])
  const lock=steps[0].view
  assert.equal(lock.seats[3].stack,0)
  assert.equal(lock.seats[1].stack,100)
  assert.equal(lock.pot,2000)
  assert.ok(lock.seats.slice(1,4).every(p=>p.shown.every(Boolean)))
  assert.equal(before.seats[3].stack,500)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMind } from '../web/npc.js'
import { openSession, key } from '../web/session.js'
import {
  careerPool, checkBook, closeDay, prepareCareer, fundHero, economy, floor, hero, leaveTable,
  careerSeats, qualified, refillTarget, relief, replenish, settle, spending, tuning,
} from '../web/economy.js'

const roster=[hero,...careerPool.slice(0,8)]
const minds=()=>Object.fromEntries(careerPool.map(id=>[id,createMind(()=>.5,true)]))
const sum=(b,f)=>Object.values(b.accounts).reduce((n,a)=>n+f(a),0)
function audit(b) {
  assert.equal(sum(b,a=>a.balance),510000+sum(b,a=>a.injected+a.payouts-a.premiums))
  assert.equal(sum(b,a=>a.poker),0)
  checkBook(b)
}

// Synthetic opening balances isolate settlement from the rules engine.
function table(b,amount,ids=roster) {
  b.sitting=Object.fromEntries(ids.map(id=>[id,Math.min(amount,b.accounts[id].balance)]))
  return ids
}
function showdown(b,loser,winner,amount,insurance,ids=roster) {
  const seats=ids.map((id,i)=>{
    const start=b.sitting[id],grossPaid=i===loser||i===winner?amount:0
    const won=i===winner?2*amount:0,net=won-grossPaid
    return {start,grossPaid,returned:0,won,net,end:start+net}
  })
  const pots=[{eligible:[loser,winner],amount:amount*2,awards:seats.map(s=>s.won),runIndex:0}]
  return {seats,pots,insurance}
}
function play(b,m,from,to,amount,insurance,ids=roster) {
  settle(b,ids,showdown(b,from,to,amount,insurance,ids),m,b.lastSettled+1)
  audit(b)
}
function reduceFunds(b,id,amount,back) {
  const loss=b.accounts[id].balance-amount
  for (const [name,value] of [[id,-loss],[hero,loss]]) {
    b.accounts[name].balance+=value
    b.accounts[name].poker+=value
  }
  if (back) Object.assign(b.accounts[id],{returnDay:b.day+back,lastBust:b.day,busts:1,pressure:1})
}

test('C11 / C30: insurance, split boards, uncalled refund and duplicate settlement',()=>{
  for(const [won,payout,assets,available] of [[4000,0,11800,7800],[2000,500,10300,8300],[0,1000,8800,8800]]) {
    const b=economy()
    table(b,2000)
    const r=showdown(b,0,1,2000,{seat:0,cover:1000,premium:200,payout})
    for(const [i,n] of [won,4000-won].entries()) {
      Object.assign(r.seats[i],{won:n,net:n-2000,end:n})
      r.pots[0].awards[i]=n
    }
    settle(b,roster,r,{},1)
    assert.equal(b.sitting[hero],won)
    assert.equal(spending(b,hero),available)
    const snapshot=structuredClone(b)
    assert.throws(()=>settle(b,roster,r,{},1))
    assert.deepEqual(b,snapshot)
    leaveTable(b)
    assert.equal(spending(b,hero),assets)
    assert.equal(b.accounts[hero].poker,won-2000)
    assert.equal(b.entries.filter(e=>e.type==='premium').length,1)
    audit(b)
  }
  const b=economy()
  table(b,1000)
  const r=showdown(b,0,1,600)
  const shares=r.pots[0].awards.map((_,i)=>i<2?600:0)
  for(const s of r.seats.slice(0,2)) Object.assign(s,{won:600,net:0,end:1000})
  Object.assign(r.seats[0],{grossPaid:900,returned:300})
  r.pots=[0,1].map(runIndex=>({runIndex,eligible:[0,1],amount:600,awards:shares.map((n,i)=>i===runIndex?n:0)}))
  const before=structuredClone(b)
  assert.throws(()=>settle(b,roster,{...r,insurance:{seat:0,premium:20,payout:0}}, {},1))
  assert.throws(()=>settle(b,roster,{...r,pots:[],insurance:{seat:0,premium:9001,payout:0}}, {},1))
  assert.deepEqual(b,before)
  settle(b,roster,r,{},1)
  assert.equal(b.accounts.p0.balance,10000)
  assert.equal(b.entries.filter(e=>e.type==='poker').length,9)
  audit(b)
})

test('C04 / C06–07 / C15–17 / C36: strict floor, immediate exit and one voluntary grant per day',()=>{
  const m=minds()
  for(const left of [floor+1,floor,floor-1]) {
    const b=economy(),a=b.accounts.p0
    table(b,10000)
    play(b,m,0,1,10000-left)
    assert.equal(a.balance,left)
    assert.equal(qualified(a,tuning.levels[0]),left>=floor)
    if (left>=floor) {
      assert.equal(a.busts,0)
      assert.throws(()=>relief(b))
      continue
    }
    assert.deepEqual(b.sitting,{})
    assert.equal(a.busts,1)
    assert.equal(a.injected,0)
    relief(b)
    assert.equal(a.balance,10000+left)
    assert.equal(prepareCareer(b,m,roster,100),null)
    table(b,10000)
    play(b,m,0,1,10000)
    assert.equal(a.busts,2)
    assert.throws(()=>relief(b))
    closeDay(b,m)
    assert.equal(b.day,2)
    assert.throws(()=>closeDay(b,m))
    relief(b)
    assert.equal(a.balance,10000+left)
    assert.equal(a.injected,20000)
    audit(b)
  }
})

test('C52: assets change live while both earnings boards and their order stay frozen',()=>{
  const m=minds(),b=economy()
  assert.equal(b.closed,null)
  table(b,2000)
  play(b,m,2,3,1000)
  closeDay(b,m)
  const frozen=structuredClone(b.closed)
  const boards=['poker','adjusted']
  for (const k of boards) assert.ok(frozen.values.p0[k]>frozen.values.c2[k])
  const left=floor-1
  table(b,10000-left)
  play(b,m,0,1,10000-left)
  assert.equal(b.accounts.p0.balance,left)
  relief(b)
  assert.equal(b.accounts.p0.balance,10000+left)
  table(b,2000)
  play(b,m,1,0,900-left,{seat:0,premium:20,payout:0,cover:100})
  assert.equal(b.accounts.p0.balance,10880)
  assert.deepEqual(b.closed,frozen)
  closeDay(b,m)
  assert.deepEqual(b.closed.values.p0,{poker:-9100,adjusted:-9120})
  for (const k of boards) {
    assert.equal(b.closed.values.c2[k],-1000)
    assert.ok(b.closed.values.p0[k]<b.closed.values.c2[k])
  }
  assert.equal(b.closed.day,2)
  audit(b)
})

test('C05 / C19 / C21: recall only the global shortage, break ties and never fund twice',t=>{
  const selected=new Set()
  for (const draw of [0,1,2,3]) {
    t.mock.method(crypto,'getRandomValues',a=>a.fill(draw))
    const b=economy(),m=minds()
    careerPool.slice(6).forEach((id,i)=>reduceFunds(b,id,99,[1,3,3][i]??5))
    reduceFunds(b,'c1',floor)
    replenish(b)
    const recalls=b.entries.filter(e=>e.type==='recall').map(e=>e.id)
    assert.equal(recalls.length,2)
    assert.equal(recalls[0],'c7')
    assert.ok(['c8','c9'].includes(recalls[1]))
    selected.add(recalls[1])
    assert.equal(sum(b,a=>a.injected),20000)
    assert.throws(()=>careerSeats(b,m,200,8000))
    assert.throws(()=>careerSeats(b,m,10,floor,'c10'))
    assert.throws(()=>careerSeats(b,m,200,8000,'c1'))
    assert.equal(sum(b,a=>a.injected),20000)
    assert.deepEqual(b.sitting,{})
    const ids=careerSeats(b,m,10,floor,'c1')
    assert.equal(new Set(ids).size,9)
    for(let i=0;i<3;i++) {
      if (i) table(b,1000,ids)
      play(b,m,0,ids.indexOf('c7'),1,undefined,ids)
      closeDay(b,m)
    }
    assert.equal(sum(b,a=>a.injected),30000)
    for(const id of ['c7','c8','c9']) assert.equal(b.accounts[id].injected,10000)
    assert.equal(b.accounts.c7.balance,10102)
    audit(b)
    t.mock.restoreAll()
  }
  assert.equal(selected.size,2)
})

test('C18 / C20 / C51: frequency affects rest, individual shock decays independently',()=>{
  function crash(gap,control,previous=0) {
    const b=economy(),a=b.accounts.c1,m=minds()
    m.c1.control=control
    const {skill,risk,aggression}=m.c1
    a.pressure=previous
    table(b,10000)
    play(b,m,1,0,10000)
    const due=a.returnDay,shock=m.c1.shock
    assert.equal(a.balance,0)
    assert.equal(b.sitting.c1,undefined)
    const others=[hero,...careerPool.slice(1,9)]
    while(b.day<due+gap) {
      if (!b.done) play(b,m,0,1,1,undefined,table(b,1000,others))
      closeDay(b,m)
      assert.equal(a.returnDay,b.day<due?due:null)
    }
    assert.equal(a.balance,10000)
    assert.ok(m.c1.shock<shock)
    assert.deepEqual([m.c1.skill,m.c1.risk,m.c1.aggression,m.c1.control],[skill,risk,aggression,control])
    table(b,10000)
    play(b,m,1,0,10000)
    const rest=a.returnDay-b.day
    assert.equal(rest,Math.min(tuning.cap,Math.ceil(tuning.base+tuning.slope*a.pressure)))
    return {rest,due,shock,weight:a.pressure}
  }
  const frequent=crash(0,.1),sparse=crash(20,.1),calm=crash(0,.9)
  assert.ok(frequent.weight>sparse.weight && frequent.rest>sparse.rest)
  assert.equal(frequent.due,calm.due)
  assert.ok(frequent.shock>calm.shock)
  assert.equal(crash(0,.9,100).due,1+tuning.cap)
})

test('C22–25 / C46: uniform limits, dynamic stakes, natural weighting and required opponents',t=>{
  const m=minds(), b=economy()
  for(const bb of tuning.levels) {
    const min=tuning.min*bb,max=tuning.max*bb
    for(const n of [min-1,max+1,10001]) assert.throws(()=>careerSeats(b,m,bb,n))
    for(const n of [min,Math.min(max,10000)]) {
      const ids=careerSeats(b,m,bb,n,'c13')
      assert.ok(ids.includes('c13'))
      assert.equal(new Set(ids).size,9)
      assert.equal(b.sitting.p0,n)
      assert.ok(ids.every(id=>b.sitting[id]>=min && b.sitting[id]<=max && spending(b,id)>=0))
      leaveTable(b)
      audit(b)
    }
  }
  t.mock.method(Math,'random',()=>.02)
  m.c1.impressions.p0={bias:-.95}
  assert.ok(!careerSeats(b,m,10,500).includes('c1'))
  assert.ok(careerSeats(b,m,10,500,'c1').includes('c1'))
  const buy=b.sitting.c1
  m.c1.impressions.p0.bias=.95
  assert.ok(careerSeats(b,m,10,500).includes('c1'))
  m.c1.shock=1
  careerSeats(b,m,10,500,'c1')
  assert.ok(b.sitting.c1<buy)
  leaveTable(b)
  reduceFunds(b,'c1',floor)
  assert.throws(()=>careerSeats(b,m,20,1000,'c1'))
  assert.ok(careerSeats(b,m,10,500,'c1').includes('c1'))
  audit(b)
})

test('T10–12: trigger is strict, cap and bankroll bind, departure and refill are exclusive',()=>{
  const b=economy(),m=minds()
  assert.equal(refillTarget(500,500,1200,1000,300),500)
  assert.equal(refillTarget(499,500,1200,1000,300),799)
  assert.equal(refillTarget(499,500,1200,1000,900),1000)
  assert.equal(refillTarget(499,500,300,1000,300),499)
  table(b,499)
  const draws=[0,.9,0]
  const ids=prepareCareer(b,m,roster,10,()=>draws.shift()??.99)
  fundHero(b,10,799)
  assert.equal(new Set(ids).size,9)
  assert.ok(!roster.includes(ids[1]))
  assert.deepEqual(b.entries.filter(e=>e.id==='c1').map(e=>e.type),['leave'])
  assert.deepEqual(b.entries.filter(e=>e.id==='c2').map(e=>e.type),['topUp'])
  assert.equal(b.sitting.p0,799)
  assert.equal(spending(b,hero),9201)
  assert.throws(()=>fundHero(b,10,1501))
  play(b,m,0,1,799,undefined,ids)
  assert.throws(()=>fundHero(b,10,floor-1))
  assert.ok(prepareCareer(b,m,ids,10,()=>.99))
  fundHero(b,10,floor)
  assert.equal(b.sitting.p0,floor)
  audit(b)
})

test('C26: keep a full table with a valid recall, close if short at this level',()=>{
  for(const recall of [true,false]) {
    const b=economy(),m=minds()
    for(const id of careerPool.slice(8)) reduceFunds(b,id,recall?0:floor,recall?5:0)
    const n=recall?10000:8000
    table(b,n)
    play(b,m,1,0,n)
    const next=prepareCareer(b,m,roster,200,()=>.99)
    if (next) fundHero(b,200,0)
    if (recall) {
      assert.deepEqual(next,roster)
      assert.equal(b.accounts.c1.injected,10000)
      assert.equal(b.sitting.c1,10000)
    } else {
      assert.equal(next,null)
      assert.deepEqual(b.sitting,{})
      assert.equal(sum(b,a=>a.injected),0)
    }
    assert.equal(b.done,1)
    assert.equal(b.day,1)
    audit(b)
  }
})

function memoryStorage(t) {
  t.mock.method(Math,'random',()=>.5)
  t.mock.method(crypto,'getRandomValues',a=>a.fill(6)) // hero UTG
  const db=new Map(),hands=new Map()
  return {
    getItem:k=>db.get(k)??null,
    setItem(k,v) {
      if(this.failCommit) throw Error('interrupted')
      db.set(k,v)
    },
    stage(r) {
      if(this.failStage) throw Error('interrupted')
      hands.set(r.number,structuredClone(r))
    },
    record:n=>hands.get(n),
  }
}

test('C08 / C13 / C33 / C35: three independent careers, no fictional money, hands or meetings',t=>{
  const store=memoryStorage(t)
  for (const slot of [1,2,3]) {
    const game=openSession(store,slot,'career')
    const {book,number,history,view,notes}=game.read()
    assert.equal(number,0)
    assert.equal(view,null)
    assert.deepEqual(history,[])
    assert.deepEqual(notes,{})
    assert.equal(book.players.length,51)
    assert.ok(book.players.every(p=>p.assets===10000&&!p.meetings))
    assert.deepEqual(book.entries,[])
    assert.throws(()=>game.advanceDay())
    game.note('c4',String(slot))
    const free=openSession(store,slot,'free')
    assert.equal(free.read().book,null)
    assert.deepEqual(free.read().notes,{})
    assert.throws(()=>free.note('c4','foreign'))
    assert.throws(()=>free.relief())
  }
  for(const slot of [1,2,3]) assert.equal(openSession(store,slot,'career').read().notes.c4,String(slot))
  assert.throws(()=>key(4))
  const raw=store.getItem(key(1,'career'))
  const bad=JSON.parse(raw)
  bad.book.sitting.p0=-1
  const damaged=JSON.stringify(bad)
  store.setItem(key(1,'career'),damaged)
  assert.throws(()=>openSession(store,1,'career'))
  assert.equal(store.getItem(key(1,'career')),damaged)
})

test('C01–03 / C14 / C37 / C53: in-hand restore, interrupted settlement, frozen access and day change',async t=>{
  const store=memoryStorage(t)
  const reopen=()=>openSession(store,1,'career')
  let game=reopen()
  const first=game.enter({bb:10,buy:floor,opponent:'c1'})
  assert.equal(first.view.actor,0)
  assert.ok(first.view.seats.some(s=>s.playerId==='c1'))
  const pending=game.act({type:'allIn'},first.view.legal.promptId)
  assert.equal(pending.view.seats[0].stack,0)
  assert.equal(pending.book.account.balance,10000)
  assert.equal(pending.book.available,10000-floor)
  assert.equal(pending.book.done,0)
  assert.equal(pending.book.bankrupt,false)
  const snapshot=game.debug().snapshot
  game=reopen()
  assert.deepEqual(game.debug().snapshot,snapshot)
  assert.throws(()=>game.advanceDay())
  assert.throws(()=>game.leave())
  assert.throws(()=>game.relief())
  function finish() {
    const state=game.read()
    if(state.view.result) return state
    const {view}=game.skip()
    if(view.result) return game.read()
    assert.equal(view.legal.kind,'uncontested')
    return game.act({type:'reveal',mask:'none'},view.legal.promptId)
  }
  store.failStage=true
  assert.throws(finish,/interrupted/)
  assert.equal(game.read().book.done,0)
  store.failStage=false
  game=reopen()
  const end=finish()
  assert.equal(end.book.done,1)
  assert.equal(end.total,end.view.result.seats[0].net)
  assert.equal(end.book.account.balance,10000+end.total)
  assert.equal(end.book.entries.filter(e=>e.type==='poker').length,1)
  assert.equal(end.book.players.filter(p=>p.meetings===1).length,9)
  game=reopen()
  assert.deepEqual(game.read(),end)
  game.leave()
  const locked=await game.review(1)
  assert.equal(locked.unlocked,false)
  assert.equal(locked.holes,undefined)
  assert.deepEqual(locked.traces,[])
  assert.ok((await game.review(1,true)).private)
  assert.deepEqual(await game.review(1),locked)
  assert.equal(game.read().book.available,10000+end.total)
  assert.equal(game.read().book.day,1)
  store.failCommit=true
  assert.throws(()=>game.advanceDay(),/interrupted/)
  store.failCommit=false
  game=reopen()
  assert.deepEqual(await game.review(1),locked)
  assert.equal(game.read().book.closed,null)
  game.advanceDay()
  game=reopen()
  assert.equal(game.read().book.closed.values.p0.poker,end.total)
  assert.equal(game.read().book.day,2)
  assert.equal(game.read().book.done,0)
  assert.throws(()=>game.advanceDay())
  const open=await game.review(1)
  assert.equal(open.holes.length,9)
  assert.ok(open.traces.length>=8)
  assert.doesNotMatch(JSON.stringify(open),/"(private|profiles|affinity|tells|archetype|impressions|control|deep|shock)"/)
  await assert.rejects(openSession(store,2,'career').review(1))
  await assert.rejects(openSession(store,1,'free').review(1))
})

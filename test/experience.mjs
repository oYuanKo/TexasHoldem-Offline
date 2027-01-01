import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSession } from '../web/session.js'

// A controlled test host. Nothing in the player build exposes a seed.
function fixture(t) {
  let seed=14768
  const draw=()=>seed=(Math.imul(1664525,seed)+1013904223)>>>0
  t.mock.method(Math,'random',()=>draw()/2**32)
  t.mock.method(crypto,'getRandomValues',array=>array.fill(draw()))
  return store()
}

function store(value=null) {
  const ledger=new Map()
  return {
    getItem:()=>value,
    setItem:(_,next)=>{value=next},
    stage:r=>ledger.set(r.number,structuredClone(r)),
    record:n=>ledger.get(n),
    index:()=>[...ledger.keys()],
    clone:()=>store(value),
    saved:()=>JSON.parse(value),
  }
}
const ids=({view})=>view.seats.slice(1).map(p=>p.playerId)
const combo={mood:'smile',phrase:3,target:2}

function playOut(game) {
  let state=game.read()
  while (!state.view.result) {
    const v=state.view,q=v.legal
    if (v.actor) state=game.step()
    else if (q.kind==='showdown') state=game.act({type:'show'},q.promptId)
    else if (q.kind==='uncontested') state=game.act({type:'reveal',mask:'both'},q.promptId)
    else {
      assert.equal(q.kind,'betting')
      const raise=state.number%4===0 && q.minTo && q.target<=v.bigBlind
      const action=raise ? q.target ? {type:'raise',raiseTo:q.minTo} : {type:'bet',betTo:q.minTo}
        : {type:q.owed?'call':'check'}
      state=game.act(action,q.promptId,state.number%3===0 ? combo : null)
    }
  }
  return state
}

test('C45 / C50: two 50-hand sessions reach the unaided recall prompt; human recall remains untested', async t=>{
  const storage=fixture(t)
  let game=openSession(storage)
  const original=ids(game.read())
  const first=storage.saved().minds
  const adaptive=original.filter(id=>first[id].deep)
  assert.equal(new Set(original).size,8)
  assert.equal(adaptive.length,4)
  assert.equal(new Set(original.map(id=>first[id].loose)).size,8)
  assert.ok(Object.values(first).every(m=>!Object.keys(m.memory).length))
  assert.ok(Object.values(first).some(m=>Object.values(m.impressions).some(p=>p.story)))
  let net=0, run=0, meetings=0, messages=0, sources=0
  for(let n=1;n<=100;n++) {
    if(n===51) {
      const end=storage.saved().minds
      assert.ok(adaptive.some(id=>end[id].emotion!==0))
      game.leave()
      game=openSession(storage)
      const next=game.enter({trial:true})
      const current=storage.saved().minds
      const newIds=ids(next).filter(id=>!original.includes(id))
      assert.equal(newIds.length,4)
      assert.equal(next.round,2)
      assert.equal(next.net,0)
      assert.ok(adaptive.every(id=>ids(next).includes(id)))
      for (const id of adaptive) {
        assert.deepEqual(current[id],end[id])
        assert.equal(current[id].memory.p0.hands,50)
      }
      for(const id of newIds) assert.equal(current[id].memory.p0,undefined)
      assert.equal(/"deep"|"memory"|"impressions"|"traces"/.test(JSON.stringify(next)),false)
      run=0
    } else if(n!==1) game.next()
    if(n%17===0) game=openSession(storage)
    const state=playOut(game)
    const {number,round,view}=state
    assert.equal(number,n)
    assert.equal(round,n<=50?1:2)
    assert.equal(state.recall,n===100)
    assert.equal(view.seats.length,9)
    assert.equal(view.result.seats.reduce((sum,r)=>sum+r.net,0),0)
    net+=view.result.seats[0].net
    run+=view.result.seats[0].net
    assert.equal(state.net,run)
    assert.equal(state.total,net)
    const record=storage.record(n)
    assert.equal(record.number,n)
    assert.equal(record.view.handId,String(n))
    assert.ok(record.expressions.every(e=>e.seat>=0 && e.seat<9))
    messages+=state.messages.length
    for (const e of state.expressions) {
      const saved=record.expressions.find(x=>!x.seat && x.promptId===e.promptId)
      assert.equal(saved?.target,2)
      assert.equal(saved?.mood,'smile')
    }
    const plans=new Map()
    for (const tr of record.traces) {
      if (tr.strategy) {
        assert.deepEqual(tr.strategy.previous,plans.get(tr.seat))
        plans.set(tr.seat,tr.strategy.intent)
      }
      const id=view.seats[tr.seat].playerId
      assert.equal(tr.handId,String(n))
      assert.ok(view.events.some(e=>e.seat===tr.seat && e.revision===tr.revision))
      if (n>50 && adaptive.includes(id) && tr.sources.some(s=>s.playerId==='p0' && +s.handId<=50)) meetings++
      for(const evidence of tr.sources) {
        sources++
        const from=storage.record(Number(evidence.handId))
        assert.ok(from && from.number<n)
        assert.ok(from.view.seats.some(p=>p.playerId===id))
        assert.ok(from.view.seats.some(p=>p.playerId===evidence.playerId))
        assert.ok(from.view.events.some(e=>e.seat!=null &&
          from.view.seats[e.seat].playerId===evidence.playerId && e.revision===evidence.revision))
      }
    }
  }
  assert.ok(meetings>0 && sources>0 && messages>0)
  assert.equal(storage.index().length,100)
  assert.equal(storage.saved().recall,'pending')
  game=openSession(storage)
  assert.equal(game.read().recall,true)
  const hand1=await game.review(1)
  assert.equal(hand1.number,1)
  assert.equal(hand1.unlocked,true)
  assert.equal(Object.hasOwn(hand1,'private'),false)
  for (const id of adaptive) assert.equal(storage.saved().minds[id].memory.p0.hands,100)
  t.diagnostic(`100 completed, 4 returning, ${meetings} cross-session decisions with prior hero evidence, ${messages} NPC messages; P16 requires an independent human response.`)
})

test('C49: per-prompt expression is atomic, directed but public; post-settlement does not count twice', t=>{
  const storage=fixture(t)
  let game=openSession(storage)
  while(game.read().view.actor) game.step()
  const v=game.read().view
  const token=v.legal.promptId
  assert.equal(v.legal.kind,'betting')
  assert.throws(()=>game.act({type:'raise',raiseTo:0},token,combo))
  assert.deepEqual(game.read().expressions,[])
  const before=game.express(combo,token)
  game=openSession(storage)
  assert.deepEqual(game.read(),before)
  const action={type:'fold',confirmed:true}
  assert.throws(()=>game.act(action,token,combo))
  assert.deepEqual(game.read(),before)
  game.act(action,token)
  const end=game.skip()
  assert.ok(end.view.result)
  const cue='end'+v.handId
  const after=game.express(combo,cue)
  assert.throws(()=>game.express(combo,cue))
  assert.equal(after.net,end.net)
  assert.equal(after.total,end.total)
  assert.equal(storage.index().length,1)
  assert.equal(storage.record(1).expressions.filter(c=>!c.seat && c.target===2).length,2)
  const next=game.next()
  assert.deepEqual(next.expressions,[])
})

test('C54: spectating, skipping and reloading a folded hand preserve decisions, speech, memory and settlement',t=>{
  const storage=fixture(t)
  const game=openSession(storage)
  let state=game.read()
  while(state.view.actor) state=game.step()
  const folded=game.act({type:'fold',confirmed:true},state.view.legal.promptId,combo)
  assert.equal(folded.view.result,null)
  const b=storage.clone(),c=storage.clone()
  const observed=playOut(game)
  const skipped=openSession(b).skip()
  let stepped=openSession(c)
  while(!stepped.read().view.result) { stepped.step(); stepped=openSession(c) }
  assert.deepEqual(observed,skipped)
  assert.deepEqual(stepped.read(),observed)
  for (const variant of [b,c]) {
    assert.deepEqual(variant.saved(),storage.saved())
    assert.equal(variant.index().length,1)
  }
})

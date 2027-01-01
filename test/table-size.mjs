import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSession } from '../web/session.js'

function store(t) {
  t.mock.method(Math,'random',()=>.49)
  t.mock.method(crypto,'getRandomValues',a=>a.fill(33)) // Me is UTG at both sizes
  const records=new Map()
  return {
    raw:null, getItem(){return this.raw}, setItem(_,value){this.raw=value},
    stage:r=>records.set(r.number,r), record:n=>records.get(n),
    index:()=>[...records.keys()].map(number=>({number})),
  }
}

for (const mode of ['free','career']) test(mode+': switch a legacy nine-seat save to twelve and replay both hands',async t=>{
  const storage=store(t)
  const open=()=>openSession(storage,1,mode,{lobby:true})
  let game=open()
  assert.throws(()=>game.enter({tableSize:10}),/Invalid table size/)
  const first=game.enter({bb:10,buy:1000})
  game.act({type:'fold'},first.view.legal.promptId)
  game.skip()
  const legacy=JSON.parse(storage.raw)
  delete legacy.settings.tableSize
  for (const entry of legacy.book?.entries??[]) delete entry.tableSize
  storage.raw=JSON.stringify(legacy)
  game=open()
  assert.equal(game.read().settings.tableSize,9)
  game.leave()
  const {view}=game.enter({tableSize:12})
  assert.equal(new Set(view.seats.map(p=>p.playerId)).size,12)
  assert.throws(()=>game.express({mood:'wow',target:12},view.legal.promptId))
  const folded=game.act({type:'fold'},view.legal.promptId,{mood:'smile',target:11})
  game=open()
  assert.deepEqual(game.read(),folded)
  const done=game.skip()
  assert.equal(done.view.result.seats.length,12)
  assert.equal(done.view.result.seats.reduce((sum,p)=>sum+p.net,0),0)
  assert.ok(game.debug().minds[view.seats[11].playerId].memory.p0.hands>=1)
  game=open()
  assert.equal((await game.review(1,true)).holes.length,9)
  assert.equal((await game.review(2,true)).holes.length,12)
  const stats=await game.profile()
  assert.equal(stats[9].hands,1)
  assert.equal(stats[12].hands,1)
  assert.equal(stats.all.vpip,0)
  const next=game.next()
  assert.equal(next.view.seats.length,12)
  assert.equal(next.view.button,10)
  assert.deepEqual(await open().profile(),stats)
  assert.deepEqual(open().read(),next)
})

test('paired twelve-seat practice retains seven opponents and introduces four',t=>{
  const game=openSession(store(t),1,'free',{tableSize:12,rotation:true})
  const {view}=game.read()
  const first=view.seats.slice(1).map(p=>p.playerId)
  game.act({type:'fold'},view.legal.promptId)
  game.skip()
  const second=game.next({rematch:true}).view.seats.slice(1).map(p=>p.playerId)
  assert.equal(new Set(second).size,11)
  assert.equal(second.filter(id=>first.includes(id)).length,7)
})

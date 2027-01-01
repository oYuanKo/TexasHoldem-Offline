import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encounters } from '../web/encounters.js'
import { bank, careerBuyIn, lobby, opponents } from '../web/lobby.js'
import { labels } from '../web/table.js'

const t = (_,en) => en
const hand = (number,me,other,folded=false) => ({
  number,round:1,day:3,board:['As','7d','3h','2s','9c'],hole:['Kh','Qh'],
  publicSeats:[
    {id:'p0',net:me,shown:['Js',null],folded:false},
    {id:'c1',net:other,shown:folded?[]:['Tc','Ts'],folded},
    {id:'c2',net:-me-other,shown:['Kd','Ad'],folded:false},
  ],
})

test('setup offers each table size once and separates buy-in presets in both languages',ctx=>{
  globalThis.document={fullscreenElement:null}
  ctx.after(()=>{delete globalThis.document})
  for (const en of [true,false]) for (const tableSize of [9,12]) {
    const state={mode:'free',number:0,round:0,total:0,settings:{tableSize,trial:true}}
    const html=lobby(state,labels({en}),{en,manual:true})
    const setup=html.slice(html.indexOf('<form id="setup"'))
    for (const n of [9,12]) assert.equal(setup.split(n+(en?' seats':' 人桌')).length-1,1)
    assert.equal(setup.match(/name="tableSize"/g).length,2)
    assert.ok(setup.includes(`name="tableSize" value="${tableSize}" checked`))
    const presets=setup.match(/<div class="buy-presets"[^>]*>(.*?)<\/div>/s)[1]
    assert.deepEqual([...presets.matchAll(/>(\d+) BB<\/button>/g)].map(m=>+m[1]),[100,150])
  }
})

test('lower blinds replace a capped 21.25 BB buy-in with a playable stack',()=>{
  const depth=2125/100
  assert.equal(careerBuyIn(100,2125,depth),null)
  assert.equal(careerBuyIn(50,2125,depth),2000)
  assert.equal(careerBuyIn(20,2125,depth),2000)
  assert.equal(careerBuyIn(10,2125,depth),1000)
  assert.equal(careerBuyIn(10,2125,72.5),725)
  assert.equal(careerBuyIn(10,1000),1000)
  assert.equal(careerBuyIn(10,999),400)
  assert.equal(careerBuyIn(10,400),400)
  assert.equal(careerBuyIn(10,399),null)
})

test('career distinguishes an unaffordable stake from bankruptcy and a spent grant',ctx=>{
  globalThis.document={fullscreenElement:null}
  ctx.after(()=>{delete globalThis.document})
  for (const en of [true,false]) for (const tableSize of [9,12]) {
    const lang=labels({en})
    const account={balance:2125,poker:-7875,premiums:0,payouts:0,injected:0,busts:0}
    const book={account,day:2,done:0,available:2125,players:[],entries:[]}
    const state={mode:'career',number:7,round:2,settings:{tableSize,bb:100,buy:10000},book}
    const home=()=>lobby(state,lang,{en,manual:true})
    assert.match(home(),/data-value="lower"[^>]*>[^<]*5 \/ 10[^<]*1,000/)
    assert.match(home(),/data-do="day"[^>]+disabled/)
    assert.match(home(),/>40 BB<\/button>/)
    assert.match(bank(state,lang),/400[^<]*10,000/)
    assert.doesNotMatch(home()+bank(state,lang),/data-do="aid"/)
    account.balance=book.available=399
    book.bankrupt=true
    for (const html of [home(),bank(state,lang)]) {
      assert.match(html,/data-do="aid"[^>]*>[^<]*10,000/)
      assert.match(html,/10,399/)
      assert.doesNotMatch(html,/data-value="lower"/)
    }
    book.done=1
    book.relief=true
    for (const html of [home(),bank(state,lang)]) {
      assert.match(html,/data-do="aid"[^>]+disabled/)
      assert.doesNotMatch(html,/data-do="day"[^>]+disabled/)
    }
  }
})

test('opponent highlight uses both results and public reveals across the full archive',()=>{
  const items=[hand(9,5000,-2000,true),hand(8,3000,-1),hand(7,90,90),
    hand(6,0,0),hand(5,0,0),hand(4,0,0),hand(3,-100,170)]
  const html=encounters(items,'c1',{t})
  assert.match(html,/Hand highlight · Both showed/)
  assert.deepEqual([...html.matchAll(/data-value="(\d+)"/g)].map(m=>+m[1]),[3,9,8,7,6,5])
  assert.doesNotMatch(html,/suit-h">[KQ]|suit-d">[AK]/)
  assert.match(html,/suit-s">J/)
  assert.match(html,/suit-c">10/)
})

test('legacy entries stay replayable without implying private cards or a confrontation',()=>{
  const entry={number:1,ids:['p0','c1'],round:1,hole:['Kh','Qh'],delta:40}
  const html=encounters([entry],'c1',{t})
  assert.match(html,/data-value="1"/)
  assert.doesNotMatch(html,/Hand highlight|suit-/)
  const recent=encounters([hand(2,70,-70),entry],'c1',{t})
  assert.equal(recent.match(/data-value="2"/g).length,1)
})

test('career opponent options reflect stake, rest, recall and the exact minimum',()=>{
  const book={players:[{id:'p0',assets:9000},{id:'c1',assets:400},
    {id:'c2',assets:399},{id:'c3',assets:9000,resting:true}]}
  assert.match(opponents({book},t,10),/value="c1"\s*>Aya</)
  assert.match(opponents({book},t,10),/disabled>Kit · Short</)
  assert.match(opponents({book},t,10),/disabled>Onyx · Resting</)
  assert.match(opponents({book},t,20),/disabled>Aya · Short</)
  assert.doesNotMatch(opponents({book},t,10),/p0/)
  assert.doesNotMatch(opponents({book,recall:true},t,10),/Aya/)
})

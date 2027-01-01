import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preflop, profileStats } from '../web/preflop.js'
import { panel } from '../web/panels.js'
import { labels } from '../web/table.js'

const action=(seat,move,to,paid=to)=>({type:'Action',seat,move,to,paid,street:'preflop'})
const hand=(size,...events)=>({bigBlind:100,seats:Array(size),result:{},events:[{type:'Dealt'},...events]})

test('Me counts voluntary chips and raises once per hand, and each decision facing a raise',()=>{
  const v=hand(12,action(4,'raise',300),action(0,'call',300),action(2,'raise',900,800),
    action(0,'raise',2200,1900),action(2,'allIn',4000,3100),action(0,'fold',2200,0))
  assert.deepEqual(preflop(v),{size:12,vpip:1,pfr:1,faced:3,folds:1})
  assert.equal(preflop(hand(9,action(4,'raise',500),action(0,'allIn',400))).pfr,0)
  assert.equal(preflop(hand(9,action(0,'allIn',500))).pfr,1)
  assert.deepEqual(preflop(hand(9,action(0,'fold',0))),{size:9,vpip:0,pfr:0,faced:0,folds:0})
})

test('blinds, live straddles, checks and later streets do not create preflop actions',()=>{
  const v=hand(9,action(2,'call',200),action(0,'check',200,0),
    {...action(0,'bet',600),street:'flop'})
  v.events.unshift({type:'Blind',seat:1,paid:100},{type:'Straddle',seat:0,paid:200})
  assert.deepEqual(preflop(v),{size:9,vpip:0,pfr:0,faced:0,folds:0})
  assert.equal(preflop({...v,result:null}),null)
})

test('profile combines indexed and legacy hands and shows separate totals for each table',async()=>{
  const legacy=new Map()
  const items=[{number:2,preflop:preflop(hand(12,action(11,'raise',300),action(0,'fold',0)))},{number:1}]
  const stats=await profileStats(items,async n=>{
    assert.equal(n,1)
    return {view:hand(9,action(0,'raise',450))}
  },legacy)
  assert.deepEqual(await profileStats(items,assert.fail,legacy),stats)
  assert.deepEqual(stats.all,{hands:2,vpip:1,pfr:1,faced:1,folds:1})
  assert.equal(stats[9].faced,0)
  assert.equal(stats[12].folds,1)
  const html=panel('profile','',{items:stats,state:{},slot:1,mode:'free',lang:labels({})})
  assert.match(html,/VPIP.*50\.0%/)
  assert.match(html,/PFR.*50\.0%/)
  assert.match(html,/面对加注时弃牌率.*100\.0%.*—/)
})

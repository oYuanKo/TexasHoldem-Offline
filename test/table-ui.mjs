import test from 'node:test'
import assert from 'node:assert/strict'
import { labels, renderTable, potBreakdown, winners, eventLog } from '../web/table.js'
import { avatar } from '../web/art.js'

const lang=labels({en:true})
const draw=view=>renderTable({view,notes:{},messages:[],expressions:[]},lang).table
const award=(awards,runIndex=0,potId=0,eligible=[0,1,2])=>
  ({potId,runIndex,eligible,awards,amount:awards.reduce((a,b)=>a+b)})

function hand(...pots) {
  const seats=[['Ad','3d'],['Th','Jc'],['5s','5d']].map((shown,seat)=>({
    seat,playerId:'p'+seat,shown,stack:500,streetPaid:0,position:['BTN','SB','BB'][seat],
  }))
  const result={pots,seats:seats.map(({seat})=>{
    const won=pots.reduce((sum,p)=>sum+p.awards[seat],0)
    return {won,net:won-100}
  })}
  return {seats,result,button:0,phase:'completed',street:'river',events:[],pot:300,
    board:['6h','6d','9d','Kd','Tc'],hole:seats[0].shown}
}

test('public winners mark five exact cards on each run and react to net results',()=>{
  const v=hand(award([150,0,0]),award([0,150,0],1))
  v.shared=3
  v.board2=['6h','6d','9d','7h','Ts']
  const table=draw(v)
  assert.match(table,/class="board" data-best="1 2 3" aria-label="A"/)
  assert.match(table,/class="board" data-best="0 1 4" aria-label="B"/)
  assert.match(table,/Me · Flush A♦ 3♦ 6♦ 9♦ K♦/)
  assert.match(table,/Felix · Two pair 10♥ J♣ 6♥ 6♦ 10♠/)
  assert.ok(table.includes(avatar('p0','smile')))
  assert.ok(table.includes(avatar('p2','frown')))
})

test('a shared straight flush plays the board and a different side-pot win is itemised',()=>{
  const split=hand(award([150,150,0],0,0,[0,1]))
  split.board=['2h','3h','4h','5h','6h']
  const table=draw(split)
  assert.match(table,/Me · Felix<\/b>Split · Straight flush/)
  assert.match(table,/class="board" data-best="0 1 2 3 4"/)
  assert.doesNotMatch(table,/class="pocket" data-best="\d/)
  const side=hand(award([180,0,0]),award([0,120,0],0,1,[1,2]))
  const detail=potBreakdown(side,lang)
  assert.match(detail,/Main.*Me \+180.*Flush/s)
  assert.match(detail,/Side 1.*Felix \+120.*Two pair/s)
})

test('uncontested pots and incomplete reveals never infer a winning hand from private cards',()=>{
  const v=hand(award([300,0,0],0,0,[0]))
  for (const shown of [v.hole,[null,null],['Ad',null]]) {
    v.seats[0].shown=shown
    assert.doesNotMatch(draw(v),/board-winners/)
    assert.equal(winners(v,lang),'Me won 300')
    assert.doesNotMatch(potBreakdown(v,lang),/combination/)
    v.result.pots[0].eligible=[0,1]
  }
})

test('replay reserves both rows before the flop and never shows a later action',()=>{
  const v=hand()
  Object.assign(v,{result:null,actor:null,phase:'runout',street:'preflop',board:[],board2:[],
    eventCount:1,events:[{type:'Runs',count:2},{type:'Action',move:'raise',seat:1,to:800,street:'preflop'}]})
  const table=draw(v)
  assert.equal(table.match(/class="card empty"/g).length,10)
  assert.doesNotMatch(table,/Raise to|In hand/)
  assert.doesNotMatch(eventLog(v,lang),/Raise to/)
})

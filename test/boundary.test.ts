import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as api from '#engine/index'
import { testHand } from '#engine/engine'
import { command, fixture, h01Deck, identity, table } from './fixture.ts'
import { awardPots } from '#engine/pots'

test('F01 / F04 | seat-bound handles have no private channels or identity switch', () => {
  assert.ok(!('testHand' in api))
  const h = table()
  assert.throws(()=>h.bind(null as unknown as api.Identity),/UNAUTHORIZED/)
  const who = identity(3)
  const mine = h.bind(who)
  const other = h.bind(identity(4))
  const before = mine.view()
  assert.deepEqual(Object.keys(mine).sort(),['submit','view'])
  assert.ok(Object.isFrozen(mine))
  Object.assign(who,identity(4))
  assert.deepEqual(mine.view(),before)
  assert.deepEqual(other.submit(command(h,{type:'call'})),{ok:false,error:'WRONG_SCOPE'})
  assert.throws(()=>h.bind({...who,mode:'career'}),/UNAUTHORIZED/)
  assert.equal(other.view().legal,null)
  assert.deepEqual(mine.view().hole,['Js','Jh'])
  assert.equal(mine.submit(command(h,{type:'call'})).ok,true)
  assert.ok(other.view().legal)
  assert.equal(mine.view().legal,null)
})

test('K06 | invalid context, blinds and button are rejected', () => {
  for (const bad of [{saveId:' '},{gameDay:-1},{handId:''},{gameDay:1.2}]) {
    assert.throws(()=>api.startHand(fixture(bad)),/INVALID_SCOPE/)
  }
  for (const bad of [{bigBlind:10},{smallBlind:0},{smallBlind:-1},{bigBlind:101.2}]) {
    assert.throws(()=>api.startHand(fixture(bad)),/INVALID_BLINDS/)
  }
  assert.throws(()=>api.startHand(fixture(),9),/INVALID_SEAT/)
  assert.throws(()=>api.startHand(fixture({humanSeat:1.5})),/INVALID_SEAT/)
  assert.throws(()=>awardPots([{amount:-1,eligible:[2]}],new Map(),1),/Invalid pot amount/)
})

test('B11 | wrong phase, wrong actor and invalid mask produce no write', () => {
  const h = table()
  const before = h.snapshot()
  const wrong = command(h,{type:'call'})
  wrong.seat = 1
  assert.deepEqual(h.submit(identity(1),wrong),{ok:false,error:'WRONG_ACTOR'})
  for (const action of [{type:'reveal',mask:'both'},{type:'show'},{type:'muck'}] as const) {
    assert.deepEqual(h.submit(identity(3),command(h,action)),{ok:false,error:'INVALID_ACTION'})
  }
  const invalid = command(h,{type:'reveal',mask:'none'})
  Object.assign(invalid.action,{mask:'all'})
  assert.deepEqual(h.submit(identity(3),invalid),{ok:false,error:'INVALID_REQUEST'})
  assert.deepEqual(h.snapshot(),before)
})

test('INV-10 | exactly one commit even if the callback tries to submit twice',()=>{
  const h: api.Hand = testHand(fixture(),0,h01Deck(),() => {
    const denied = h.submit(identity(3),command(h,{type:'call'}))
    assert.deepEqual(denied,{ok:false,error:'BUSY'})
  })
  const cmd = command(h,{type:'call'})
  assert.deepEqual(h.submit(identity(3),cmd),{ok:true,revision:1,duplicate:false})
  cmd.action = {type:'fold'}
  assert.equal(h.snapshot().commands[0].action.type,'call')
  assert.equal(h.snapshot().state.revision,1)
})

test('K03 / F03 | extra profile fields cannot change cards or appear in views',()=>{
  const cfg = fixture()
  const plain = testHand(cfg,0,h01Deck())
  Object.assign(cfg.players[7],{rank:8, note:'not public', isSpecial:true})
  const decorated = testHand(cfg,0,h01Deck())
  assert.deepEqual(plain.view(identity(2)),decorated.view(identity(2)))
})

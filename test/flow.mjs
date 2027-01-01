import test from 'node:test'
import assert from 'node:assert/strict'
import { tableClock } from '../web/flow.js'

test('refreshing the table keeps the original deal deadline and fires once',t=>{
  const time=t.mock.timers
  time.enable({apis:['setTimeout','Date']})
  const clock=tableClock(),ticks=[]
  let deals=0
  clock.start(5000,()=>deals++,seconds=>ticks.push(seconds))
  time.tick(2450)
  clock.refresh()
  assert.equal(ticks.at(-1),3)
  time.tick(2549)
  clock.refresh()
  assert.equal(ticks.at(-1),1)
  assert.equal(deals,0)
  time.tick(1)
  clock.refresh()
  time.tick(6000)
  assert.equal(deals,1)
})

test('cancelling or replacing a pending action prevents stale moves after returning',t=>{
  const time=t.mock.timers
  time.enable({apis:['setTimeout','Date']})
  const clock=tableClock(),events=[]
  clock.start(1500,()=>events.push('deal'))
  time.tick(1200)
  clock.cancel()
  clock.refresh()
  time.tick(2500)
  assert.deepEqual(events,[])
  clock.start(900,()=>events.push('old'))
  clock.start(400,()=>events.push('current'))
  time.tick(399)
  assert.deepEqual(events,[])
  time.tick(1)
  time.tick(1000)
  assert.deepEqual(events,['current'])
})

test('an overdue timer resumes asynchronously without replaying missed turns',t=>{
  const time=t.mock.timers
  time.enable({apis:['setTimeout','Date']})
  const clock=tableClock()
  let turns=0
  clock.start(800,()=>turns++)
  time.setTime(12000)
  clock.refresh()
  clock.refresh()
  assert.equal(turns,0)
  time.tick(1)
  assert.equal(turns,1)
})

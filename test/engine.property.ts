import { test } from 'node:test'
import fc from 'fast-check'
import assert from 'node:assert/strict'
import { fixture, identity, passive, play } from './fixture.ts'
import { standardDeck } from '#engine/cards'
import { restore, testHand } from '#engine/engine'

for (const size of [9,12]) test(size+' seats | any completion after a passive prefix survives a suit rotation and restore', () => {
  const deck = fc.shuffledSubarray(standardDeck(), {minLength:52,maxLength:52})
  const stacks = fc.array(fc.integer({min:1,max:600}),{minLength:size,maxLength:size})
  fc.assert(fc.property(deck, stacks, fc.integer({min:0,max:size-1}), fc.nat(40), (cards, chips, btn, cut) => {
    const cfg = fixture({players:chips.map((stack,i)=>({playerId:'player-'+i,stack}))})
    const shifted = cards.map(card => card[0] + 'hdcs'['shdc'.indexOf(card[1])])
    let h = testHand(cfg,btn,cards)
    const other = testHand(cfg,btn,shifted)
    for (let step=0; h.actor !== null; step++) {
      if (step === cut) h = restore(h.snapshot())
      assert.equal(h.actor,other.actor)
      assert.deepEqual(h.current,other.current)
      const action = passive(h)
      play(h,action,h.actor,cfg)
      play(other,action,other.actor,cfg)
    }
    assert.deepEqual(h.result,other.result)
    assert.deepEqual(h.view(identity(0)).result,h.result)
  }), {numRuns:250,seed:20261226})
})

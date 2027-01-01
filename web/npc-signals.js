// An opportunity is an accepted betting action. Rebuild the public betting
// state to distinguish callers who could raise from those whose rights closed.
import { applyBet, quote } from '../dist/src/betting.js'

export const speaker = cue => cue.seat ?? 0
const linked = (cue,e) => e.seat===speaker(cue) &&
  e.revision===(cue.actionRevision ?? cue.revision+(speaker(cue) ? 0 : 1))

function channels(event,q,pot,prior,cue,messages,bb) {
  const tags=[]
  if (event.to>q.target) {
    const size=(event.to-q.target)/Math.max(1,pot+q.callAmount)
    tags.push('size:'+(size<.4?'small':size<.8?'medium':size<=1?'large':'over'))
    tags.push('end:'+(event.to%bb===0?'round':event.to%10))
  }
  if (prior && prior!==event.street) tags.push(event.to>q.target?'barrel':'stop')
  tags.push(!cue?'silent':messages>1?'repeated':'spoke')
  if (!cue) return tags
  if (cue.mood) tags.push('face:'+cue.mood)
  // Normalize references so a quoted hand number or card is never a new habit.
  if (cue.phrase!=null) tags.push('phrase:'+cue.phrase)
  if (cue.zh) {
    const words=cue.zh.replace(/[!！…?？。]+$/u,'')
    tags.push(cue.sourceHand?'recall':'words:'+words)
    if (words!==cue.zh) tags.push('tail:'+cue.zh.slice(-1))
  }
  return tags
}

export function publicActions(view,cues) {
  const bb=view.bigBlind
  const players=view.seats.map((p,i)=>({
    stack:view.result?.seats[i].start ?? p.stack+p.grossPaid-p.returned,
    streetPaid:0,grossPaid:0,lastActedTo:null,folded:false,allIn:false,
  }))
  const round={target:bb,increment:bb,lastAggressor:null}
  const actions=[],prior=[],messages=Array(players.length).fill(0)
  let pot=0,street='preflop'
  for (const e of view.events) {
    const p=players[e.seat]
    if (e.type==='Blind'||e.type==='Straddle') {
      p.stack-=e.paid
      p.allIn=!p.stack
      p.streetPaid=p.grossPaid=e.paid
      if (e.type==='Straddle') round.target=round.increment=e.paid
      pot+=e.paid
    }
    if (e.type!=='Action') continue
    if (street!==e.street) {
      for (const seat of players) {seat.streetPaid=0;seat.lastActedTo=null}
      round.target=0
      round.increment=bb
      round.lastAggressor=null
      street=e.street
    }
    const q=quote(players,round,e.seat)
    const cue=cues.find(c=>linked(c,e))
    if (cue) messages[e.seat]++
    const tags=channels(e,q,pot,prior[e.seat],cue,messages[e.seat],bb)
    const raised=e.to>q.target
    // Blinds and straddles set a price without an aggressor. Short raises
    // can require a response even when the right to raise has closed.
    const facingBet=q.owed>0 && round.lastAggressor!==null
    actions.push({...e,canRaise:q.canRaise,facingBet,raised,tags})
    if (raised) prior[e.seat]=street
    applyBet(players,round,e.seat,{type:e.move,raiseTo:e.to,betTo:e.to},false)
    pot+=e.paid
  }
  return actions
}

// A walk has a last fold but no bet that made the other player fold.
export function foldWin(actions) {
  const last=actions.at(-1)
  if (last?.move!=='fold') return
  const bet=actions.findLast(e=>e.raised && e.street===last.street)
  if (bet) return {winner:bet.seat,folder:last.seat}
}

// A combination can supply several features but only one observation.
// An unshown bet trains a speech / pressure association, never a hand label.
export function learn(m,actions,visibleStrength) {
  for (const e of actions) {
    const known=visibleStrength[e.street]
    const direction=known ?? (e.raised ? 1 : -1)
    let changed=false
    for (const tag of e.tags) {
      if (known==null && !/^(phrase|words|face|tail):/.test(tag)) continue
      const key=known==null?'action:'+tag:tag
      const before=m.signals[key] || 0
      if (known!=null && tag!=='silent' && Math.abs(before)>=2 && before*direction<0) {
        changed=true
        m.signals['conflict:'+tag]=1
      }
      m.signals[key]=Math.max(-9,Math.min(9,Math.trunc(before*.96+direction+Math.sign(before)*.12)))
    }
    if (changed) m.reversals++
  }
}

export function signalRead(m,event,skill) {
  if (!event) return {adjustment:0}
  // Correlated facial, wording and size evidence must not be counted three times.
  let best=0
  for (const tag of event.tags) {
    const n=m.signals[tag] ?? m.signals['action:'+tag] ?? 0
    if (Math.abs(n)>Math.abs(best)) best=n
  }
  const suspect=m.reversals>1 && event.tags.some(tag=>m.signals['conflict:'+tag])
  const trust=suspect ? 1-1.7*skill : 1
  return {adjustment:.065*Math.tanh(best/3)*trust,suspect}
}

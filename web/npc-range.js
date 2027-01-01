import { standardDeck } from '../dist/src/cards.js'
import { compareRanks, rankSeven } from '../dist/src/rank.js'
import { buildPots, awardPots, muck } from '../dist/src/pots.js'
import { madeRank } from './npc-cards.js'
import { opening, bestRank } from './personality.js'

const decimal = n => Math.round(n*1000)/1000
const known = p => p.shown.filter(Boolean)
const live = p => !p.folded && !p.mucked

// Current-street heuristic, never evaluated using a card that has not yet
// appeared at this decision. Only the showdown below uses sampled runouts.
function strength(hole, board) {
  const start = Math.min(1,opening(hole))
  if (!board.length) return start
  const cards=[...hole,...board]
  const category=madeRank(hole,board,bestRank(cards))
  if (category>=3) return .98
  const draw=board.length<5 && hole.some(c=>cards.filter(b=>b[1]===c[1]).length===4)
  return Math.min(.96,.32*start+(category ? (category===2?.58:.43) : .12)+(draw?.18:0))
}

// Weighted proposal: a tight range favours stronger holdings. Shuffle the
// remaining prefix only; rejected pairs go back into the same unknown pool.
function dealSample(view, players, unknown, random) {
  const pool = unknown.slice()
  function draw() {
    const j = Math.floor(random()*pool.length)
    const card = pool[j]
    pool[j] = pool[pool.length-1]
    pool.pop()
    return card
  }
  const hole = [], weight = []
  for (const {seat,strength:pressure} of players) {
    const visible = known(view.seats[seat])
    for (let proposal = 0; ; proposal++) {
      const cards = visible.slice()
      while (cards.length<2) cards.push(draw())
      const power = strength(cards,view.board)
      if (proposal===3 || visible.length===2 || random() <= 1-pressure*(1-power**2)) {
        hole[seat] = cards
        weight[seat] = power
        break
      }
      pool.push(...cards.slice(visible.length))
    }
  }
  const board = view.board.slice()
  while (board.length<5) board.push(draw())
  const mine = rankSeven([...view.hole,...board])
  const ranks = new Map([[view.actor,mine]])
  let beaten = false, ties = 1
  for (const {seat} of players) {
    const rank = rankSeven([...hole[seat],...board])
    ranks.set(seat,rank)
    const cmp = compareRanks(mine,rank)
    if (cmp < 0) beaten = true
    if (cmp === 0) ties++
  }
  return { ranks, weight, equity:beaten ? 0 : 1/ties }
}

// Uncalled chips come back. The risk includes the call but excludes
// money already committed. A locked main pot cannot be won by bluffing.
function pressure(view,players,action) {
  if (!['bet','raise','allIn'].includes(action.type)) return
  const to=action.raiseTo??action.betTo??view.legal.maxTo
  const cover=Math.max(...players.map(({seat})=>view.seats[seat].streetPaid+view.seats[seat].stack))
  const risk=Math.min(to,cover)-view.seats[view.actor].streetPaid
  const locked=players.some(({seat})=>view.seats[seat].allIn)
  return {foldRate:0,breakEven:locked ? null : risk/(risk+view.pot)}
}

function settlement(view, players, ranks, candidate, weight, responses) {
  const {action,pressure}=candidate
  if (action.type === 'fold') return 0
  const q = view.legal, seat = view.actor, me = view.seats[seat]
  const add = action.type==='allIn' ? me.stack :
    action.type==='call' ? q.callAmount :
      action.type==='raise' ? action.raiseTo - me.streetPaid :
        action.type==='bet' ? action.betTo - me.streetPaid : 0
  const target = Math.max(q.target || 0,me.streetPaid+add)
  const contenders = view.seats.map(p=>({folded:p.folded, grossPaid:p.grossPaid-p.returned}))
  contenders[seat].grossPaid += add
  // A single fold/call response to the candidate, then check down. Reuse
  // one uniform draw per opponent across candidates. No later action is read.
  let allFold=1
  if (q.kind === 'betting') for (const {seat:i,foldBias=0} of players) {
    const p = view.seats[i]
    const owed = Math.min(p.stack,target-p.streetPaid)
    if (owed <= 0) { allFold=0; continue }
    const odds=owed/(view.pot+Math.min(add,p.streetPaid+owed-me.streetPaid)+owed)
    const invested=p.streetPaid>(view.street==='preflop'?view.bigBlind:0)
    const line=view.street==='preflop' ? .64+.24*odds-(invested?.11:0)
      : .40+.55*odds-(invested?.10:0)
    const call=1/(1+Math.exp((line-weight[i])*12+foldBias*7))
    allFold*=1-call
    if (responses[i]>=call) contenders[i].folded=true
    else contenders[i].grossPaid += owed
  }
  if (pressure) pressure.foldRate+=allFold
  const {pots,refunds} = buildPots(contenders)
  // Ordinary showdown can include a muck that ceded only contested layers.
  if (q.kind==='showdown') {
    for (const e of view.events) if (e.type==='Muck') muck(pots,e.seat)
    if (action.type==='muck') muck(pots,seat)
  }
  return awardPots(pots,ranks,view.button,view.seats.length).reduce((sum,awards)=>sum+awards[seat],refunds[seat]-add)
}

export function estimate(view, players, actions, random, trials = 32) {
  const candidates = actions.map(action=>({action,probability:0,ev:0,error:0}))
  if (view.legal.kind==='uncontested') {
    for (const c of candidates) c.ev = view.pot
    return {candidates,range:{players:[],equity:1,samples:1},model:'uncontested'}
  }
  for (const c of candidates) {
    const cost=pressure(view,players,c.action)
    if (cost) c.pressure=cost
  }
  const flagged = new Set([...view.board,...view.hole,...view.seats.flatMap(known)])
  const unknown = standardDeck().filter(c=>!flagged.has(c))
  const samples = view.board.length===5 && players.every(({seat})=>known(view.seats[seat]).length===2) ? 1 : trials
  let equity=0, unbeaten=true
  for (let n=1;n<=samples;n++) {
    const sample = dealSample(view,players,unknown,random)
    const responses = view.seats.map(()=>random())
    equity+=sample.equity
    if (!sample.equity) unbeaten=false
    for (const c of candidates) {
      const chips = settlement(view,players,sample.ranks,c,sample.weight,responses)
      const diff = chips-c.ev
      c.ev += diff/n
      c.error += diff*(chips-c.ev)
    }
  }
  for (const c of candidates) {
    if (c.pressure) c.pressure.foldRate=decimal(c.pressure.foldRate/samples)
    c.ev = decimal(c.ev)
    c.error = samples===1 ? 0 : decimal(Math.sqrt(c.error/(samples*(samples-1))))
  }
  const ranges=players.map(({seat,strength})=>({seat,strength}))
  return { candidates,range:{players:ranges,equity:decimal(equity/samples),samples},
    model:view.legal.kind==='showdown'?'show-or-muck-v1':'call-or-fold-checkdown-v2',unbeaten }
}

export function activeOpponents(view) {
  return view.seats.filter(p => p.seat!==view.actor && live(p))
}

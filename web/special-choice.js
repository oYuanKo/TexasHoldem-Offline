import { standardDeck, shuffle } from '../dist/src/cards.js'
import { awardPots, buildPots } from '../dist/src/pots.js'
import { rankSeven } from '../dist/src/rank.js'
import { enumerate } from '../dist/src/special.js'
import { opening } from './personality.js'

const clamp = n => Math.max(0, Math.min(1, n))

// Incremental insurance EV only. Use the engine's rounded premium and tie
// payout, keeping the numerator integral even for large chip denominations.
function policyEV(q, {cover, tie, premium}) {
  const payout = BigInt(q.losses) * BigInt(cover) + BigInt(q.ties) * BigInt(tie)
  return Number(payout - BigInt(q.total) * BigInt(premium)) / q.total
}

function insurance(q, risk) {
  const offers = q.options.filter(o => o.available && o.premium <= q.balance)
  const choices = [{action:{type:'insurance', cover:0}, probability:1, ev:0, error:0}]
  const caution = 1 - risk
  for (const offer of offers) {
    const {cover, premium} = offer
    const ev = policyEV(q, offer)
    // Prefer protection near the desired share of the investment. Expensive
    // rounding and consuming a large share of outside funds discourage buying.
    const distance = cover / q.invested - caution
    const utility = 3*(caution - .5) + 1.5*(q.losses / q.total - .2)
      - 4*distance**2 - premium / q.balance + 4*ev / premium
    choices.push({action:{type:'insurance', cover}, probability:Math.exp(utility) / offers.length, ev, error:0})
  }
  const total = choices.reduce((sum, c) => sum + c.probability, 0)
  for (const c of choices) c.probability /= total
  return choices
}

function binary(type, yes) {
  return [true, false].map(accept => ({
    action:{type, accept}, probability:accept ? yes : 1-yes, ev:null, error:null,
  }))
}

// Before the deal there are no private cards to sample around. Use the
// same 64 hypothetical deals for both actions. The model permits one
// preflop call or fold per seat, followed by a checkdown. Its simulation
// stream never consumes a card or a random draw from the actual table.
function blindEstimate(view,candidates) {
  let seed=0x6a09e667
  const pick=bound=>Math.floor((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32*bound)
  const seat=view.actor, count=view.seats.length, deck=standardDeck(), samples=64
  for (const c of candidates) c.ev=c.error=0
  for (let n=1;n<=samples;n++) {
    const deal=shuffle(deck,pick), board=deal.slice(2*count,2*count+5)
    const hands=view.seats.map((_,i)=>[deal[i],deal[i+count]])
    const ranks=new Map()
    for (const c of candidates) {
      const target=c.action.accept?view.legal.amount:view.bigBlind
      const bets=view.seats.map((p,i)=>{
        const posted=c.action.accept && i===seat ? target : p.grossPaid
        const total=Math.min(target,p.stack+p.grossPaid)
        const price=(total-posted)/target
        const folded=price>0 && opening(hands[i]) < .5+.17*price+.035*Number(c.action.accept)
        if (!folded && !ranks.has(i)) ranks.set(i,rankSeven([...hands[i],...board]))
        return {grossPaid:folded?posted:total,folded}
      })
      const {pots,refunds}=buildPots(bets)
      const net=awardPots(pots,ranks,view.button,count).reduce((sum,p)=>sum+p[seat],
        refunds[seat]-bets[seat].grossPaid)
      const diff=net-c.ev
      c.ev+=diff/n
      c.error+=diff*(net-c.ev)
    }
  }
  for (const c of candidates) c.error=Math.sqrt(c.error/(samples*(samples-1)))
}

// Conditional on the other seat agreeing. Marginal runouts are uniform;
// enumerate each split separately to account for the odd chip.
function runEstimate(view,candidates) {
  const {pots}=buildPots(view.seats)
  const lock={board:view.board,shown:view.seats.map(p=>p.shown),pots,button:view.button}
  for (const c of candidates) {
    c.ev=enumerate(lock,c.action.accept).expected[view.actor]
    c.error=0
  }
}

// Exactly one random draw per prompt. No expressions, memory writes or
// inference about the other player's independent RIT answer.
export function specialChoice(view, mind, random = Math.random) {
  const {legal:q, actor:seat, handId, revision} = view
  const me = view.seats[seat]
  const {risk, emotion, shock, aggression, control} = mind
  const attitude=({revenge:.25,fear:-.36,respect:-.12,avoid:-.2}[mind.attribution]||0)
  const appetite=clamp(risk+(1-control)*(.22*emotion+.24*shock*(2*aggression-1))+attitude*shock)
  let candidates, impact
  if (q.kind === 'straddle') {
    const price = q.amount / me.stack
    candidates=binary(q.kind,(.02+.26*appetite+.08*aggression)*(1-.9*price)*(1-.45*mind.skill))
    blindEstimate(view,candidates)
    impact = {zh:'发牌前按筹码深度和风险偏好选择。EV 基于 64 组假想发牌，翻前只跟或弃，之后过牌到底。',
      en:'Considered stack depth and risk tolerance. EV uses 64 simulated deals with one call-or-fold round and a checkdown.'}
  } else if (q.kind === 'rit') {
    const paid = me.grossPaid - me.returned
    const exposure = paid / (paid + me.stack)
    candidates = binary(q.kind, .14 + .64*(1-appetite) + .16*exposure)
    runEstimate(view,candidates)
    impact = {zh:'根据已投入的筹码占比，独立决定是否分两次发牌以降低波动。EV 假设另一方同意，按已亮牌和剩余公共牌组合精确计算。',
      en:'Considered the share of chips committed and whether to reduce variance. EV assumes the other seat agrees and enumerates runouts from public cards.'}
  } else if (q.kind === 'insurance') {
    candidates = insurance(q, appetite)
    impact = {zh:'按公开胜平负概率比较可负担的保费与赔付，保险期望单独计算。',
      en:'Compared affordable policies using public outcome counts. Insurance EV excludes poker winnings.'}
  } else throw Error('Unsupported special decision')

  const mood=emotion*(1-control)
  if (Math.abs(mood)>.08) {
    impact.zh+=mood>0?'情绪高涨，愿意多承担风险。':'近期受挫，更倾向降低风险。'
    impact.en+=mood>0?' Confidence increased risk tolerance.':' Setbacks reduced risk tolerance.'
  }
  let draw = random()
  const {action} = candidates.find(c => (draw -= c.probability) < 0) ?? candidates.at(-1)
  const {memory,impressions,...profile}=mind
  return {action, trace:{seat, handId, revision, observedRevision:revision, action, candidates, impact, sources:[],
    model:q.kind+'-v1', private:{...profile,appetite}}}
}

import { situation, betting, describePlan } from './npc-betting.js'
import { opening, foldRead, readOpponent, affinity, recall, source } from './personality.js'
import { foldWin, publicActions } from './npc-signals.js'
import { beatenBy, revealPlan, revealImpact, revealChat } from './npc-reveal.js'
import { activeOpponents, estimate } from './npc-range.js'
export { createMind, upgradeMind, validMind, seedHistory, observe, observeAfter, affinity, bankrupt, ageMind } from './personality.js'

const bounded = n => Math.min(1,Math.max(0,n))
const decimal = n => Math.round(n*1000)/1000
const words = (zh,en) => ({zh,en})

function context(view,mind,cues) {
  const me = view.seats[view.actor]
  const opponents = activeOpponents(view)
  const actions = publicActions(view,cues)
  const bets = actions.filter(a=>a.raised)
  // The last folder is still an audience, never a live equity opponent.
  const audience = view.legal.kind==='uncontested' ? view.seats[foldWin(actions)?.folder] : null
  const beater = view.legal.kind==='showdown' ? beatenBy(view,me) : null
  const focus = audience ?? beater ?? view.seats[bets.findLast(b => opponents.some(p=>p.seat===b.seat))?.seat]
    ?? opponents.find(p=>(mind.memory[p.playerId]?.reaction?.weight??0)>.14)
    ?? opponents.find(p=>(mind.memory[p.playerId]?.alert??0)>.3)
    ?? opponents.find(p=>mind.memory[p.playerId]?.anchor)
    ?? opponents[0]
  const reads = opponents.map(p=>{
    const last = bets.findLast(b=>b.seat===p.seat)
    const {read,suspect} = readOpponent(mind,p,last)
    const early = /^(UTG|MP)/.test(p.position)
    const pressure = last ? Math.min(.4,Math.log2(1+last.to/view.bigBlind)*.12) : 0
    const depth = p.stack / view.bigBlind
    // Repeated postflop calls narrow the range even when the caller
    // checks to the aggressor on the next street.
    const calls=actions.filter(e=>e.seat===p.seat && e.street!=='preflop' && e.move==='call').length
    const resistance=Math.min(2,calls)*(.06+.06*mind.skill)
    const strength=decimal(bounded((early?.29:.16)+pressure+resistance-1.6*read+(depth<10?-.05:0)))
    const move=actions.findLast(e=>e.street===view.street && e.seat===p.seat)
    const weakness=view.board.length && (move?.move==='check' || move?.tags.includes('size:small'))
    const foldBias=foldRead(mind,p.playerId,view.street)+(weakness ? .03+.06*mind.skill : 0)-.30*resistance
    return {seat:p.seat,strength,read,suspect,foldBias}
  })
  const prior = reads.find(r=>r.seat===focus?.seat)
  const history = (prior?.read ?? 0)*(.62+.76*mind.skill)
  const target = focus?.playerId
  const recent=bets.findLast(e=>e.seat===focus?.seat)
  const episode=recall(mind.memory[target],recent)
  return {me,actions,bets,focus,beater,history,episode,suspect:prior?.suspect,bond:affinity(mind,target),memory:mind.memory[target],
    players:reads.map(({seat,strength,foldBias})=>({seat,strength,foldBias}))}
}

function cuesFor(view,mind,ctx,random) {
  const {memory,me} = ctx
  const load = view.pot / Math.max(1,view.pot+me.stack)
  const stressed = Math.abs(mind.emotion)*(1-mind.control) + mind.shock
  const alert=memory?.alert ?? (memory?.countered ? .55 : 0)
  const exposed=alert>.1 || ctx.suspect
  const react=mind.deep && exposed && random()<.12+.43*mind.skill+.17*mind.control+.37*alert
  const feint = !!react && !!ctx.suspect && mind.skill>.55
  const reverse = !!react && (feint || random() < .26+.57*mind.bluff)
  const trigger = bounded(.67-mind.control*.28+stressed*.3+load*.24)
  let active=random()<trigger ? mind.tells : 0
  const noticed=memory?.noticed || mind.tells
  if (react && !reverse) active&=~noticed
  const pressure = view.street==='preflop' ? opening(view.hole) :
    .1+.65*Number(view.hole.some(c=>view.board.some(b=>b[0]===c[0])))
  const tilt = (mind.show-.5)*(pressure>.58 ? 1:-1)
  // Channel directions differ by personality, even at the same hand strength.
  const invert = (mind.loose<.35?1:0) | (mind.risk>.6?2:0) | (mind.bluff>.5?4:0) |
    (mind.aggression<.35?8:0) | (mind.size>.6?16:0) | (mind.control>.7?32:0) | (mind.risk<.5?64:0)
  const flipped=invert ^ (reverse?noticed:0)
  const signal = flag => active & flag ? tilt * (flipped & flag ? -1 : 1) : 0
  return {active,reverse,feint,corrected:!!react&&!reverse,signal}
}

// Only legal representative totals are proposed. Merge caps and short calls
// before assigning weights so the displayed probabilities are those sampled.
function choices(view,mind,signals,fraction) {
  const q=view.legal
  if (q.kind==='uncontested') return q.masks.map(mask=>({type:'reveal',mask}))
  if (q.kind==='showdown') return [{type:'show'},{type:'muck'}]
  if (q.kind!=='betting') throw Error('Unsupported decision phase')
  const actions = [{type:'fold'},{type:q.owed?'call':'check'}]
  if (!q.canRaise) return actions
  if (q.minTo !== null) {
    const step = signals.signal(2) > .13 ? 1 : Math.max(1,Math.round(view.bigBlind/(mind.size>.7?2:4)))
    const units = Math.round((view.pot+q.callAmount)*fraction/step)
    // A desired pot fraction near the stack should not erase the option
    // to make a legal smaller raise, especially after a three-bet.
    const reserve=Math.max(1,Math.floor(.24*(q.maxTo-q.target)))
    const proposed=q.target+units*step+(step===1?1+Math.floor(8*mind.risk):0)
    const target=Math.max(q.minTo,Math.min(q.maxTo-reserve,proposed))
    if (target < q.maxTo) actions.push(q.target ? {type:'raise',raiseTo:target}:{type:'bet',betTo:target})
  }
  actions.push({type:'allIn'})
  return actions
}

function chat(view,mind,ctx,cues,action,signals,random) {
  const {focus,bond,memory}=ctx
  const recent = cues.filter(e=>e.seat===view.actor)
  const directed = cues.findLast(c=>c.target===view.actor)
  const pressure = action.type==='allIn' || action.type==='raise'
  const rate = .028+.14*mind.show+Math.abs(mind.emotion)*.13+.08*Math.abs(bond)
    +.18*signals.signal(8)+(pressure?.1:0)+(directed?.15:0)
  if (recent.length>=2 || random()>=rate/(1+recent.length*2)) return null
  const mood = signals.signal(16)>.1 ? 'cool' : signals.signal(16)<-.1 ? 'wow' :
    mind.emotion<-.28?'frown':random()<.55?'smile':'cool'
  const e = ctx.episode
  if (e && focus && random()<(signals.feint?.65:.34)) {
    // Only the actually visible cards in that seat's source, no inferred hand.
    const shown = e.cards.join(' ')
    const line = shown ? words(`第 ${e.handId} 手你亮过 ${shown}。`,`You showed ${shown} in #${e.handId}.`) :
      words(`还记得第 ${e.handId} 手吗？`,`Remember hand #${e.handId}?`)
    return {...line,mood,target:focus.seat,sourceHand:Number(e.handId)}
  }
  const past=memory?.lastChat
  if (!directed && past?.directed && past.handId!==view.handId && random()<.24) {
    const line=past.phrase!=null || past.zh ? words('上次的话我可记得','I remember what you said') :
      words('还记得你上次的表情','I remember that look')
    return {...line,mood,target:focus.seat,sourceHand:Number(past.handId)}
  }
  const target = directed ? (directed.seat ?? 0) : focus && Math.abs(bond)>.18 ? focus.seat : null
  const line = directed?.mood==='frown' ? words('别急，还有下一手','Easy, there’s another hand') :
    directed?.mood==='wow' ? words('没想到吧','Didn’t see that coming?') :
    directed ? (mind.show>.55 ? words('我看到啦','I see you') : words('收到','Noted')) :
    signals.feint ? words('这次我信你','I believe you this time') :
    action.type==='fold' ? words('这把让你','I’ll sit this one out') :
    action.type==='allIn' ? words('都在这儿了','That’s everything') :
    signals.signal(4)<-.08 ? words('再想想','Think it over') :
    signals.signal(4)>.08 ? words('有意思','Interesting') :
    bond>.18 ? words('又碰上了','Here we go again') :
    mind.archetype==='rock' ? words('慢慢来','Easy now') :
    action.type==='call' ? words('看一眼','I’ll take a look') :
    pressure ? words('加点分量','A little more') : words('轮到你了','Over to you')
  const tail = signals.signal(64)>.12?'…':mind.aggression>.72?'!':''
  return {mood,target,zh:line.zh+tail,en:line.en+tail}
}

// Explanations below are safe after career unlock. Describe how each
// tendency changed the odds, not a deterministic motive for a random choice.
function explain(view,mind,ctx,action,policy) {
  const q=view.legal
  const pressure=['raise','bet','allIn'].includes(action.type) || !q.owed
  let style
  if (pressure) style=mind.aggression>.56 ? words('偏爱主动施压，提高了下注意愿。','An assertive style encouraged aggression.') :
    mind.aggression<.44 ? words('出手谨慎，减少了主动加压的机会。','A cautious style reduced aggression.') :
    words('出手较均衡，主要按牌力和底池大小决定是否加压。','A balanced style left the decision to hand strength and pot size.')
  else style=mind.loose>.56 ? words('入池较宽，更愿意跟注。','A loose style encouraged calling.') :
    mind.loose<.44 ? words('选牌偏紧，跟注门槛更高。','A tight style raised the threshold for calling.') :
    words('选牌适中，主要权衡牌力与跟注成本。','A balanced style put hand strength and price first.')
  const feeling=policy.caution>.16 ? words('桌外资金有限，投入更克制。','Limited reserves encouraged caution.') :
    policy.ego>.23 ? words('近期交锋或输牌后的情绪让这次对抗更激烈。','Rivalry or frustration encouraged more resistance.') :
    policy.ego<-.20 ? words('对手带来的压力让这次决策更谨慎。','Pressure from this opponent encouraged caution.') :
    policy.rush>.05 ? words('近期顺手，更愿意投入筹码。','Recent success encouraged commitment.') :
    words('','')
  const read=ctx.history>.02 ? words('过往交锋让这次防守更积极。','Prior encounters encouraged a wider defense.') :
    ctx.history<-.01 ? words('过往交锋让这次防守更谨慎。','Prior encounters encouraged a tighter defense.') : words('','')
  const text=feeling.zh ? [style,feeling] : [style]
  const bias=ctx.focus && foldRead(mind,ctx.focus.playerId,view.street)
  if (q.canRaise && Math.abs(bias)>.05) text.push(bias>0 ?
    words('根据过去的弃牌和亮牌记录，这位对手更可能让出底池。','Prior folds and public displays suggested this opponent might give way.') :
    words('过去的弃牌和亮牌记录降低了对这位对手诈唬的吸引力。','Past folds and public displays made a bluff less attractive against this opponent.'))
  if (q.owed) {
    const me=ctx.me
    const contest=view.seats.reduce((n,p)=>n+Math.min(p.grossPaid-p.returned,me.grossPaid+q.callAmount),q.callAmount)
    const price=Math.round(100*q.callAmount/Math.max(1,contest))
    text.unshift(words(`跟注需 ${q.callAmount}，占跟注后可争夺底池的 ${price}%。`,
      `Calling costs ${q.callAmount}, ${price}% of the resulting eligible pot.`))
  } else if (action.type==='check') {
    text.unshift(words('可以免费过牌，保留筹码。','Checking was free and preserved the stack.'))
  }
  if (q.owed && read.zh) text.push(read)
  return words(text.map(s=>s.zh).join(''),text.map(s=>s.en).join(' '))
}

// Cues have no timestamps, private IDs or previews of future cards.
// The coordinator persists outputs only after the engine accepts the action.
export function decide(view,mind,random=Math.random,cues=[],chatRandom=random,state={}) {
  const ctx=context(view,mind,cues)
  const signals=cuesFor(view,mind,ctx,random)
  const spot=view.legal.kind==='betting' ? situation(view,mind,ctx,signals,state) : null
  const options=choices(view,mind,signals,spot?.fraction)
  const evaluation=estimate(view,ctx.players,options,random)
  const {candidates,range,model}=evaluation
  const policy=spot ? betting(view,mind,ctx,evaluation,signals,spot) : revealPlan(view,mind,ctx,evaluation)
  const {weights}=policy
  let draw=random()
  let action
  for (const [i,c] of candidates.entries()) {
    c.probability=weights[i]
    if (!action && draw<weights[i]) {
      action=c.action
      if (spot) {
        policy.bluff=draw<(policy.bluffs[i]??0)
        policy.trap=i===1 && draw<policy.slow
      }
    }
    draw-=weights[i]
  }
  if (!action) throw Error('Invalid decision distribution')
  const observers = view.legal.kind==='uncontested' && ctx.focus ? [ctx.focus] : ctx.players
  const sources = observers.map(({seat})=>source(mind,view.seats[seat].playerId,
    ctx.bets.findLast(e=>e.seat===seat))).filter(Boolean)
    .sort((a,b)=>Number(b.playerId===ctx.focus?.playerId)-Number(a.playerId===ctx.focus?.playerId))
  const impact=spot ? explain(view,mind,ctx,action,policy) : revealImpact(policy,action)
  const {active,reverse,corrected,feint}=signals
  const {archetype,level,skill,loose,aggression,bluff,show,size,risk,control,special,tells,emotion,shock,deep}=mind
  const relation = ctx.bond>.15 ? 'rival' : ctx.bond<-.15 ? 'avoid' : 'neutral'
  const trace={observedRevision:view.revision,revision:view.revision,seat:view.actor,handId:view.handId,action,range,candidates,model,impact,sources,
    private:{archetype,level,skill,ability:mind.ability??decimal(3*skill-level+1),loose,aggression,bluff,show,size,risk,control,special,tells,emotion,shock,deep,
      attribution:mind.attribution??null,adaptation:ctx.memory?.alert??0,noticed:ctx.memory?.noticed??0,
      active,reverse,corrected,feint,suspect:!!ctx.suspect,relationship:relation,affinity:decimal(ctx.bond),target:ctx.focus?.playerId}}
  if (spot) {
    const {strategy,plan}=describePlan(view,ctx,spot,policy,evaluation,action)
    trace.strategy=strategy
    trace.private.plan=plan
  }
  const expression=!spot ? revealChat(policy,action,view,mind,ctx,cues,chatRandom)
    : chat(view,mind,ctx,cues,action,signals,chatRandom)
  return {action,expression,trace}
}

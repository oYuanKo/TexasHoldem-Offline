import { opening } from './personality.js'
import { features } from './npc-cards.js'

const logistic=n=>1/(1+Math.exp(-n))
const unit=n=>Math.min(1,Math.max(0,n))
const words=(zh,en)=>({zh,en})

// Labels describe a mix of traits. They never select a strategy or set a quota.
export function styleName(m) {
  if (m.aggression>.75 && m.risk>.65 && m.bluff>.55) return words('狂攻型','Maniac')
  if (m.loose>.60 && m.aggression<.42) return words('跟注站','Calling station')
  if (m.loose<.28 && m.bluff<.45) return words('极紧型','Nit')
  if (m.skill>.72 && m.control>.6 && m.deep) return words('适应型常客','Adaptive regular')
  if (m.bluff>.65 && m.control>.48) return words('善设陷阱','Tricky')
  if (m.aggression>.50) return m.loose>.50 ? words('松凶','LAG') : words('紧凶','TAG')
  if (m.bluff>.52 && m.risk>.4) return words('机会型','Opportunist')
  return m.loose>.50 ? words('松被动','Loose passive') : words('紧被动','Tight passive')
}

// A previous plan is the last accepted decision by this seat in this hand.
// Re-evaluate the actual board and public response before following through.
export function situation(view,mind,ctx,signals,{previous,reserve}) {
  const {street,actor,legal:q,board}=view
  const {me,bets,actions,players}=ctx
  const pre=!board.length, river=street==='river'
  const hand=features(view)
  const current=bets.filter(b=>b.street===street)
  const priorStreet=({flop:'preflop',turn:'flop',river:'turn'})[street]
  const lead=bets.findLast(b=>b.street===priorStreet)
  const later=previous && previous.street!==street
  const initiative=lead?.seat===actor && !current.length
  const barrel=later && previous.follow==='press' && initiative
  const missed=later && (previous.bluff==='semi' || previous.follow==='draw') && !hand.draw && !hand.made
  const checked=actions.some(e=>e.street===street && e.seat!==actor && e.move==='check')
  const late=['BTN','CO','HJ','SB','BB'].includes(me.position)
  const order=i=>(i-view.button+view.seats.length-1)%view.seats.length
  const last=players.every(p=>view.seats[p.seat].allIn || order(p.seat)<order(actor))
  const small=current.length===1 && current[0].tags.includes('size:small')
  const headsUp=players.length===1
  const checkedThrough=!pre && street!=='flop' && !lead
  const unraised=street==='flop' && !lead
  const delayed=!current.length && !initiative && ((checked && last) || checkedThrough)
  // On low flops the caller can represent more low pairs and suited
  // connectors. Prefer hands with overcards or a backdoor route if called.
  const leadOut=street==='flop' && !last && !initiative && !q.owed && !hand.highBoard &&
    (hand.overcards || hand.backdoor) && headsUp
  const stab=leadOut || (unraised && !q.owed && !hand.wet && players.length<=2)
  const counter=small && headsUp && (street==='flop' && (hand.backdoor || hand.overcards)
    || hand.scare && ctx.history>.03)
  const trap=previous?.follow==='trap'
  const clean=hand.highBoard && !hand.wet
  const polar=river && !q.owed && headsUp && barrel && (hand.monster || (!hand.made && (hand.blocker || hand.scare)))
  const block=river && !q.owed && !last && hand.made && !hand.monster && !hand.topPair
  const modest=block || stab || (delayed && (!hand.wet || !headsUp)) || (initiative && street==='flop' && (clean || !headsUp))
  // Use overlapping sizes for value and bluffs so the size is not a hand label.
  const base=pre ? .56+.42*mind.size : polar ? .90+.58*mind.size :
    modest ? .24+.23*mind.size :
    (hand.wet || barrel || q.owed ? .55:.35)+.42*mind.size
  const fraction=base+.32*signals.signal(1)
  const atRisk=reserve==null ? 0 : unit(1-reserve/(me.stack+me.grossPaid))
  return {hand,pre,river,current,initiative,barrel,missed,delayed,stab,leadOut,counter,trap,headsUp,small,late,last,block,
    fraction,previous,atRisk}
}

// Compare the specific price of this bet with the chance everyone releases.
// Draws and playable preflop hands retain equity when called. A naked river
// bluff needs a credible line and substantially more folds.
function bluffChance(view,mind,ctx,s,c,drive,{range,candidates}) {
  if (c.pressure.breakEven==null) return 0
  const {foldRate,breakEven}=c.pressure
  const share=range.equity
  const {pre,river,hand,current,initiative,barrel,delayed,small,headsUp,last}=s
  const q=view.legal
  if (foldRate<.08 || ctx.players.length>4 || hand.shared) return 0
  let quality,credit
  if (pre) {
    if (!s.late || current.length>1 || q.target>5*view.bigBlind || ctx.me.stack<14*view.bigBlind) return 0
    const power=opening(view.hole)
    // A premium ace is a value hand, even though it blocks strong calls.
    if (power>=(current.length ? .84 : .76)) return 0
    if (current.length) {
      if (!hand.playable && !(hand.blocker && power>.59)) return 0
      quality=hand.wheel ? .94 : hand.blocker ? .68 : .38
    } else {
      if (power<.46 && !hand.playable) return 0
      quality=hand.playable || hand.blocker ? .65 : .32
    }
    credit=.12+.16*Number(hand.playable)+.06*Number(hand.blocker)
  } else {
    if (current.length>1 || (hand.made && (!hand.draw || hand.topPair || hand.monster))) return 0
    const canRaiseLight=hand.strongDraw || (small && hand.draw) || s.counter || (hand.blocker && (small || hand.scare))
    if (q.owed && (!headsUp || !canRaiseLight)) return 0
    if (!headsUp && !hand.strongDraw && !(initiative || delayed || s.stab)) return 0
    const credible=initiative || delayed || s.stab || s.counter || hand.blocker || (hand.scare && last)
    if (!hand.draw && !credible) return 0
    if (river && !hand.blocker && !delayed && !s.counter && !(barrel && hand.scare)) return 0
    if (river && share>.39 && !q.owed) return 0
    quality=hand.strongDraw ? 1 : hand.draw ? .78 : hand.blocker ? .85 :
      barrel && hand.scare ? .90 : delayed ? .81 : .75
    if (initiative && (hand.highBoard || hand.scare)) quality+=.19
    if (hand.backdoor && !hand.draw) quality+=.12
    if (s.missed) quality*=hand.blocker || hand.scare ? .82 : .30
    if (barrel && view.street==='turn' && !hand.scare && !hand.draw && !hand.blocker) quality*=.46
    if (!last && !initiative && !hand.draw) quality*=.68
    if (q.owed) quality*=small ? .84 : .52
    // Even profitable-looking estimates deserve less trust against a
    // known caller. Strong draws can still bet for their own equity.
    if (!hand.strongDraw && headsUp) quality*=unit(1+2.6*ctx.players[0].foldBias)
    credit=river ? 0 : hand.draw ? Math.min(.31,share*.66) : hand.overcards ? .08 : hand.backdoor ? .06 : .025
  }
  const margin=foldRate-breakEven+credit
  if (margin<-(river?.025:.12)) return 0
  const edge=logistic((margin+.018)*13)
  const contest=Math.max(1,view.pot+q.callAmount)
  const match=candidates[1]
  const alternative=Math.max(0,match.ev-match.error)
  const cost=unit((alternative-c.ev-c.error)/contest)
  const incentive=unit(1-cost*(1+2*mind.skill))
  return Math.min(.9,quality*drive*edge*incentive)
}

export function betting(view,mind,ctx,evaluation,signals,s) {
  const {candidates,range,unbeaten}=evaluation
  const {me,players,history,bond}=ctx
  const {hand,pre,river,late,headsUp,current}=s
  const q=view.legal, field=players.length+1
  const pot=view.seats.reduce((n,p)=>n+Math.min(p.grossPaid-p.returned,me.grossPaid+q.callAmount),q.callAmount)
  const price=q.callAmount/Math.max(1,pot)
  const share=range.equity, match=candidates[1]
  const short=candidates.length===3
  const committed=q.callAmount/Math.max(1,me.stack)
  const depth=me.stack/view.bigBlind
  const novice=unit((.48-mind.skill)*2.6), advanced=unit((mind.skill-.52)*2.4)
  const error=.008+.043*(1-mind.skill)

  // Recent losses and rivalries affect re-raises. Risk-averse opponents
  // also give extra weight to their remaining career funds.
  const reaction=ctx.memory?.reaction
  const targeted=reaction ? ({revenge:.5,avoid:-.3,respect:-.24,fear:-.5}[reaction.kind]||0)*reaction.weight : 0
  const stress=unit(mind.shock-mind.emotion)*(1-mind.control)
  const rush=Math.max(0,mind.emotion)*(1-mind.control)
  const tilt=(mind.aggression-.5)*stress+targeted
  const ego=tilt+.55*bond
  const caution=s.atRisk*(1-mind.risk)*(.35+.65*unit((view.pot+q.callAmount)/me.stack))
  const chase=novice*(1-mind.control)*me.grossPaid/(me.stack+me.grossPaid)
  const loose=.18*(mind.loose-.5)+history+.04*rush+.07*tilt+.12*chase-.10*caution
  const attack=.16*(mind.aggression-.5)+.10*ego+.055*rush-.09*caution+(signals.feint?.045:0)
  const flair=mind.bluff*(.52+.48*mind.control)
  const drive=unit((.08+.85*mind.bluff)*(.39+1.16*mind.aggression)*(.74+.52*mind.risk)
    *(1+.62*ego+.38*rush-.8*caution+(mind.special?.25:0))+(s.barrel?.23*signals.signal(32):0))
  let defend,value
  if (pre) {
    const power=opening(view.hole)
    const pressure=Math.log2(1+q.callAmount/view.bigBlind)
    const position=(late?-.045:.025)*(1+.45*advanced)
    const line=.61+position+.062*pressure+.2*(price-.3)
    const speculative=novice*.072*(1-.65*committed)
    const discount=depth<14 && !current.length ? .065 : 0
    defend=power>=.99 || price<.06 ? 1 : logistic((power+loose+speculative+discount-Math.min(.96,line))/error)
    const threshold=current.length ? .82+.035*pressure : late?.72:.78
    const selective=advanced*(late&&!current.length?.04:-.018*pressure)
    value=power<(current.length?.80:.68) ? 0 : logistic((power+attack+selective+discount-threshold)/error)
    if (current.length && depth>20) value*=.87+.1*mind.aggression
  } else {
    const edge=(match.ev-Math.sign(match.ev)*Math.min(Math.abs(match.ev),match.error))/Math.max(1,pot)
    const correction=advanced*.14*Math.tanh(3*edge)
    const threshold=price*(1.20-.20*advanced)+.055+.052*current.length
    const catchBluff=river && headsUp && hand.made && history>.02 ? .07*mind.risk : 0
    defend=unbeaten || share>.93 ? 1 :
      logistic((share+loose+correction+catchBluff+.066*novice-threshold)/(error+.026))
    const protect=!river && hand.wet && hand.topPair ? .065 : 0
    const line=.37+.57/field+.51*price+.095*current.length
    const sticky=players.find(p=>p.seat===ctx.focus?.seat)?.foldBias??0
    value=hand.made ? logistic((share+attack+protect-.29*sticky+(s.trap?.13:0)-line)/(error+.025)) : 0
  }
  const trap=q.canRaise && !s.trap && headsUp && !q.owed && hand.monster &&
    (!river || !s.last) && !hand.wet && share>.72
  const slow=trap ? unit(.05+.40*flair+.12*(1-mind.aggression)+.14*Math.max(0,history)) : 0
  const stackToPot=(me.stack-q.callAmount)/Math.max(1,pot)
  const aggression=unit(.16+.22*mind.risk+.22*value+.18*mind.aggression+.07*rush)
  const jam=short ? 1 : aggression*unit((1.52-stackToPot)/1.38)**2
  const restraint=(short ? .50+.45*value : 1)*(q.owed && committed>.4 && value<.84 ? .55 : 1)
  // Split each size into non-overlapping bluff and value intervals. A
  // marginal made hand plus a draw may qualify for either, at different prices.
  const weights=[0,0], bluffs=[]
  for (const [i,c] of candidates.entries()) {
    if (!c.pressure) continue
    const size=(c.action.type==='allIn' ? jam : 1-jam)*restraint
    bluffs[i]=size ? size*(1-value)*bluffChance(view,mind,ctx,s,c,drive,evaluation) : 0
    weights[i]=size*value*(1-slow)+bluffs[i]
  }
  const passive=unit(1-weights.reduce((n,w)=>n+w,0))
  weights[0]=q.owed ? passive*(1-defend) : 0
  weights[1]=passive-weights[0]
  return {weights,bluffs,slow:slow*value*restraint,ego,caution,rush}
}

const intents={
  steal:words('偷盲或隔离','Steal or isolate'),bluff:words('诈唬','Bluff'),
  semiBluff:words('半诈唬','Semi-bluff'),probe:words('试探下注','Probe'),
  value:words('价值下注','Value'),thinValue:words('薄价值','Thin value'),
  protection:words('保护成牌','Protection'),block:words('阻断下注','Block bet'),
  trap:words('慢打设伏','Slow play'),heroCall:words('抓诈唬','Bluff catch'),
  call:words('跟注','Call'),check:words('过牌','Check'),fold:words('弃牌','Fold'),
  giveUp:words('停止施压','Give up'),
}

function intention(action,s,policy,ctx,share) {
  const {hand,river,pre,previous}=s
  const {type}=action
  if (type==='call') return river && s.headsUp && hand.made && share<.55 && ctx.history>.02 ? 'heroCall' : 'call'
  if (type==='check' && policy.trap) return 'trap'
  if (type==='check' || type==='fold') return previous?.bluff ? 'giveUp' : type
  if (policy.bluff) {
    if (pre) return s.current.length ? 'bluff' : 'steal'
    return hand.draw ? 'semiBluff' : s.delayed || s.stab ? 'probe' : 'bluff'
  }
  if (s.block && type==='bet') return 'block'
  if (!pre && !river && hand.wet && hand.topPair && !hand.monster) return 'protection'
  if (!pre && share<.68 && !hand.monster) return 'thinValue'
  return 'value'
}

// The reason describes the chosen branch. A stochastic check is not proof
// that betting was unprofitable, and an unplayed price stays hypothetical.
function rationale(kind,s,ctx,pressure) {
  const {hand,river}=s
  switch (kind) {
    case 'steal': return words('后位还有抢下底池的空间，被跟注后再看翻牌。','Late position left room to take the pot now or reassess on the flop.')
    case 'semiBluff': return words('有机会直接拿池，被跟注还可以听成顺子或同花。','The bet can win now, with a straight or flush draw to fall back on.')
    case 'probe':
      if (s.leadOut) return words('翻牌点数偏低，跟注者容易击中，手里还有高张或后门听牌。','A low flop can favour the caller, with overcards or backdoor potential if called.')
      return s.stab ? words('翻前无人加注，干燥的翻牌适合小注试探。','An unraised pot and dry flop favour a small stab.') :
        words('对手过牌后，试探能否直接拿下底池。','After a check, test whether a bet can win outright.')
    case 'bluff':
      if (s.pre) return hand.blocker ? words('底牌挡住部分强牌组合，尝试用 3-bet 拿下底池。','A high card blocks premium hands, making a light three-bet attractive.') :
        words('同花底牌保留了翻后潜力，尝试 3-bet 直接拿池。','Suited cards retain playability if the light three-bet gets called.')
      if (s.counter && !hand.blocker) return words('对手的小注给了反加施压的机会。','A small bet opened the door to a bluff raise.')
      if (hand.blocker) return words('底牌挡住部分顺子或同花组合，降低对手持有强牌的机会。','A blocker removes some strong straight or flush combinations.')
      return hand.scare ? words('新牌让前面的进攻更有说服力，继续施压。','The new card made continued pressure more credible.') :
        words('延续前一轮的主动进攻，争取让更好的牌弃掉。','Keep the initiative and try to fold out better hands.')
    case 'trap': return words('牌力强、牌面较干，留给对手主动下注的机会。','A strong hand on a dry board leaves room to induce a bet.')
    case 'block': return words('先下小注争取跟注，减少面对大注的机会。','A small lead seeks a call and can discourage a larger bet.')
    case 'protection': return words('让有听牌的对手付出代价。','Charge draws to see the next card.')
    case 'thinValue': return words('牌力优势有限，仍有较弱的牌可能跟注。','A small edge may still earn a call from worse.')
    case 'value': return s.trap ? words('慢打之后重新加压，争取更多筹码。','Build the pot after slow-playing.') :
      words('希望较弱的牌继续投入筹码。','Seek more chips from weaker hands.')
    case 'heroCall': return words('过往交锋让这次下注看起来更可能是诈唬。','Prior encounters made a bluff look more plausible.')
    case 'call': return hand.draw ? words('用当前价格继续追听牌。','Take the offered price to draw.') :
      words('按当前价格继续，不再加大底池。','Continue at this price without raising.')
    case 'giveUp':
      if (pressure?.breakEven!=null && pressure.foldRate<pressure.breakEven && !hand.made) return words('预计对手弃牌不足，继续空手施压代价偏高。','Too few folds were expected to justify a pure bluff.')
      if (river && s.missed) return words('听牌落空，这次选择停手。','The draw missed and the player backed off.')
      return words('重新评估对手的回应后，结束这轮进攻。','The player backed off after reassessing the response.')
    case 'check': return hand.made ? words('有摊牌价值，控制底池。','Keep the pot small with showdown value.') :
      words('保留筹码，暂不施压。','Keep the chips behind and pass on betting.')
    case 'fold': return ctx.players.length>2 ? words('仍有多人在局，这手牌不值得继续投入。','With several opponents still live, continuing looked unattractive.') :
      words('牌力和当前价格不够匹配。','The holding looked too weak for this price.')
  }
}

export function describePlan(view,ctx,s,policy,evaluation,action) {
  const {candidates,range}=evaluation
  const played=candidates.find(c=>c.action===action)
  const choice=played.pressure ? played : candidates[2]
  const kind=intention(action,s,policy,ctx,range.equity)
  const plan={street:view.street,kind}
  if (played.pressure && policy.bluff) plan.bluff=kind==='semiBluff' ? 'semi' : 'pure'
  if (kind==='trap') plan.follow='trap'
  else if (s.hand.draw && !played.pressure && action.type!=='fold') plan.follow='draw'
  if (played.pressure && !s.river) plan.follow='press'
  const strategy={intent:intents[kind],reason:rationale(kind,s,ctx,choice?.pressure)}
  if (s.previous) strategy.previous=intents[s.previous.kind]
  if (choice) strategy.pressure={action:choice.action,...choice.pressure,taken:choice===played}
  return {strategy,plan}
}

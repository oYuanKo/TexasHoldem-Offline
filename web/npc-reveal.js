import { RANKS } from '../dist/src/cards.js'
import { compareRanks, rankSeven } from '../dist/src/rank.js'
import { bestRank, displayStrength } from './personality.js'

const clamp = n => Math.max(0,Math.min(1,n))

// A cold sample is not proof of defeat. A public hand must strictly beat
// ours and cover every layer we contest before a muck is even considered.
export function beatenBy(view,me) {
  const mine=rankSeven([...view.hole,...view.board])
  return view.seats.find(p=>p.seat!==me.seat && !p.folded && !p.mucked &&
    p.grossPaid-p.returned>=me.grossPaid-me.returned && p.shown.length===2 && p.shown.every(Boolean) &&
    compareRanks(rankSeven([...p.shown,...view.board]),mine)>0)
}

// Prefer the revealing card, independent of deal order. If a monster needs
// both cards for proof, a single card should be the exception.
function spotlight({hole,board},strength) {
  const ranks=hole.map(c=>RANKS.indexOf(c[0]))
  const matched=hole.map(c=>board.some(b=>b[0]===c[0]))
  if (strength>0 && board.length) {
    const [category,high]=bestRank([...hole,...board])
    const proof=hole.map((c,i)=>{
      if (category===7 || category===3) return ranks[i]+2===high && ranks[1-i]!==ranks[i]
      if (board.length<4) return false
      const single=bestRank([...board,c])
      return single[0]===category && single[1]===high
    })
    if (!proof.some(Boolean)) return {both:true,left:.5}
    if (proof[0]!==proof[1]) return {left:proof[0] ? .97 : .03}
  }
  const delta=matched[0]!==matched[1] ? (matched[0]?1:-1) :
    Math.sign(ranks[0]-ranks[1])*(strength<0?-1:1)
  return {left:.5+.34*delta}
}

const reasons={
  protect:['仍可能赢池或平分，必须保留权益。','Showing protects a possible win or split.'],
  walk:['没有主动下注就拿到盲注，缺少展示的理由。','No bet was needed to win the blinds, so there was little reason to show.'],
  privacy:['保留信息的倾向占上风。','The player favoured keeping information private.'],
  social:['喜欢与同桌互动，更愿意展示底牌。','An expressive style encouraged a voluntary reveal.'],
  bluff:['用弱牌施压成功，更想让对手看到这手牌。','Winning with a weak hand made showing the bluff more appealing.'],
  trophy:['自己的底牌组成了四条或同花顺，值得展示。','The hole cards made quads or a straight flush worth showing.'],
  value:['拿到强牌，更愿意让对手看一眼。','A strong holding encouraged a glimpse.'],
  comeback:['对同一位对手连续失利后扳回一手，亮牌意愿上升。','Winning back a pot after repeated losses to this opponent encouraged a reveal.'],
  rival:['和这位对手有过交锋，倾向于只亮一张，留点悬念。','Their history encouraged a one-card tease.'],
  invite:['亮出这次弱牌，可能让熟悉的对手以后更愿意跟注。','Showing weakness could invite more calls from a familiar opponent.'],
  credit:['展示强牌，可能让熟悉的对手以后更相信自己的下注。','Showing strength could earn future bets more credit with a familiar opponent.'],
  familiar:['输给熟悉的对手，更愿意让对方看看输掉的牌。','Losing to a familiar opponent made a courtesy show more appealing.'],
  loss:['已被公开的牌击败，亮牌不会改变分池。','A better hand is already face up. Showing cannot change the payout.'],
}

export function revealPlan(view,mind,ctx,{candidates}) {
  const showdown=view.legal.kind==='showdown'
  if (showdown && (candidates[0].ev!==candidates[1].ev || !ctx.beater))
    return {weights:[1,0],reason:'protect'}

  const {show,skill,control,aggression,bluff,emotion,shock}=mind
  const {focus,memory:m,bond}=ctx
  const strength=displayStrength(view.hole,view.board)
  const tilt=emotion*(1-control)
  const frustration=clamp(shock-emotion)*(1-control)
  const reaction=m?.reaction
  const avoidance=clamp(-bond+(['fear','avoid','respect'].includes(reaction?.kind)?reaction.weight:0))
  const rivalry=clamp(bond+(reaction?.kind==='revenge'?reaction.weight:0))
  const familiar=clamp((m?.contacts??0)/5)
  const flair=(.14+.86*show)*(1-.35*control)
  const base=flair*(.5-.24*skill)
  const walk=!showdown && !focus && !view.board.length
  const urges={social:base}
  if (walk) {
    urges.social*=.25
  } else {
    if (strength===2) urges.trophy=.46+.43*flair
    else if (strength===1) urges.value=flair*(showdown ? .48 : .34)
    if (showdown) {
      if (familiar && strength>=0) urges.familiar=familiar*(.16+.28*rivalry+.3*frustration)*(.45+.55*flair)
    } else {
      if (focus && strength<0) urges.bluff=flair*(.25+.36*bluff+.2*aggression)
      if (m?.losses>=2) urges.comeback=(.35+.65*flair)*(.34+.24*aggression+.22*frustration+.13*rivalry)
      if (familiar) urges.rival=familiar*(.18+.52*rivalry+.15*Number(!!m.lastChat?.directed))*(.38+.62*flair)

      // Adaptive players sometimes exchange information for future calls
      // or fold equity. Repeating the same message has diminishing value.
      if (mind.deep && skill>=.55 && m?.contacts>=2 && strength) {
        const prior=m.projected??0
        const need=strength<0 ? (1-bluff)*(1-.6*(m.alert??0)) : .6*bluff+.4*(m.alert??0)
        const leverage=clamp(.22+.56*need+.45*Math.sign(strength)*prior)
        urges[strength<0?'invite':'credit']=skill*(.5+.5*control)*leverage
      }
    }
  }
  // The strongest motive governs which cards to show. Other motives add
  // a smaller contribution to the decision to show anything at all.
  const [intent,peak]=Object.entries(urges).reduce((a,b)=>a[1]>=b[1]?a:b)
  const impulse=tilt>0 ? tilt*.24 : frustration*(aggression-.55)*.48
  const urge=peak+.28*(Object.values(urges).reduce((a,b)=>a+b,0)-peak)
  const chance=clamp(urge*(1+impulse-.6*avoidance)*(showdown && strength<1 ? .58 : 1))
  const fallback=showdown ? 'loss' : chance<.23 ? 'privacy' : 'social'
  const reason=walk ? 'walk' : intent==='social' ? fallback : intent
  if (showdown) return {weights:[chance,1-chance],reason,impulse}

  const card=spotlight(view,strength)
  const both=({invite:.96,credit:.95,trophy:card.both ? .98 : .48,bluff:.73,comeback:.56,rival:.14})[intent]
    ?? (card.both ? .86 : .25+.28*show)
  const single=chance*(1-both)
  const masks={none:1-chance,both:chance*both,left:single*card.left,right:single*(1-card.left)}
  return {weights:candidates.map(c=>masks[c.action.mask]),reason,impulse}
}

export function revealImpact({reason,impulse},action) {
  const [zh,en]=reasons[reason]
  const mood=impulse>.06 ? ['情绪让展示意愿更强。','Mood encouraged showing.'] :
    impulse<-.06 ? ['情绪让这位对手更谨慎。','Mood encouraged discretion.'] : ['','']
  const choice=action.type==='muck' ? ['盖牌','mucked'] : action.mask==='none' ? ['不亮','kept both cards hidden'] :
    ['left','right'].includes(action.mask) ? ['亮一张','showed one'] : ['亮两张','showed both']
  return {zh:zh+mood[0]+'最终'+choice[0]+'。',en:[en,mood[1],'The player '+choice[1]+'.'].filter(Boolean).join(' ')}
}

// Live chat may acknowledge visible cards, never the hidden card or plan.
export function revealChat({reason},action,view,mind,ctx,cues,random) {
  if (action.type!=='reveal' || action.mask==='none' || !ctx.focus) return null
  if (cues.some(c=>c.seat===view.actor) || random()>.08+.28*mind.show+.13*Math.max(0,ctx.bond)) return null
  const line=action.mask!=='both' ? ['就给你看一张。','Just one for you.'] :
    reason==='comeback' ? ['总算轮到我了。','My turn at last.'] :
    reason==='trophy' ? ['这手得晒一下。','Had to show this one.'] :
    ['猜到了吗？','Did you put me on that?']
  return {target:ctx.focus.seat,mood:mind.aggression>.6?'cool':'smile',zh:line[0],en:line[1]}
}

// N01–N18. All observations come from a committed seat projection, never from
// a replay or the other seat's decision. IDs belong to the owning save/mode.
import { RANKS } from '../dist/src/cards.js'
import { foldWin, learn, publicActions, signalRead, speaker } from './npc-signals.js'
import { rankFive, rankSeven, compareRanks } from '../dist/src/rank.js'

const traits = ['loose', 'aggression', 'bluff', 'size', 'show', 'risk', 'control', 'skill']
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1
const signed = n => Number.isFinite(n) && Math.abs(n) <= 1
const clamp = n => Math.max(-1, Math.min(1, n))
const count = n => Number.isSafeInteger(n) && n >= 0
const validResponses = r => r===undefined || (count(r?.faced) && count(r.folds) && r.folds<=r.faced)
const round = n => Math.round(n * 10000) / 10000

function profile(traits, level, ability, control, risk, special, random) {
  const skill = (level - 1 + ability) / 3
  const archetype = traits.loose > .5 ? (traits.aggression > .5 ? 'pressure' : 'caller')
    : (traits.aggression > .5 ? 'raider' : 'rock')
  // Sizing, last digits, lines, frequency, mood, follow-through, punctuation.
  const chance = .88 - .36*skill - .3*control + .1*(traits.show-.5)
  let tells = 0
  for (let i = 0; i < 7; i++) if (random() < chance) tells |= 1 << i
  return { ...traits, level, ability, skill, risk, control, archetype, special, tells,
    emotion:0, shock:0, impressions:{}, memory:{} }
}

export function createMind(random = Math.random, deep = false, level, ability) {
  const base = Object.fromEntries(traits.slice(0,5).map(key => [key, random()]))
  const rank = level ?? 1 + Math.floor(random() * 3)
  if (![1,2,3].includes(rank)) throw Error('Invalid opponent level')
  if (ability!==undefined && !unit(ability)) throw Error('Invalid opponent ability')
  return profile({...base,deep}, rank, ability??random(), random(), random(), random() < .045, random)
}

export function seedHistory(minds, random = Math.random) {
  const ids = Object.keys(minds).filter(id => id !== 'p0')
  for (const [i,id] of ids.entries()) {
    const mind = minds[id]
    if (Object.keys(mind.impressions).length || mind.lastId) continue
    // Fiction has no hand number and cannot enter the factual event index.
    for (let k = 1; k <= Math.min(4,ids.length-1); k++) {
      const other = ids[(i + k) % ids.length]
      const bias=round((random()-.5)*.42)
      const story=k===1 && (i===0 || random()<.25) ? (random()<.5 ? 'rivalry' : 'respect') : null
      const incident=story==='rivalry' ? 'repeatedReraises' : story==='respect' ? 'riverRead' : null
      mind.impressions[other]={bias,story,incident,origin:'fiction'}
    }
  }
  return minds
}

const blank = () => ({hands:0, played:0, raised:0, exposed:0, recent:.22, countered:0,
  signals:{}, bond:0, contacts:0, reversals:0, refs:[]})

// Migrate without changing any prior action, sample, or consuming randomness.
export function upgradeMind(mind) {
  if (mind.level === undefined) {
    const {memory, ...old} = mind
    Object.assign(mind, profile(old, 2, old.size, 1-old.bluff, old.loose, false, ()=>old.show))
    for (const [id,m] of Object.entries(memory)) mind.memory[id] = {...blank(),...m}
  }
  return mind
}

export function validMind(mind) {
  return traits.every(key => unit(mind?.[key])) && typeof mind.deep === 'boolean' &&
    [1,2,3].includes(mind.level) && ['rock','raider','pressure','caller'].includes(mind.archetype) &&
    (mind.ability===undefined || unit(mind.ability)) && signed(mind.emotion) && unit(mind.shock) && typeof mind.special === 'boolean' &&
    count(mind.tells) && mind.tells < 128 && !!mind.impressions &&
    Object.values(mind.impressions).every(p => signed(p?.bias) && [null,'rivalry','respect'].includes(p.story)) &&
    !!mind.memory && typeof mind.memory === 'object' && !Array.isArray(mind.memory) &&
    Object.values(mind.memory).every(m => unit(m?.recent) && count(m.hands) && m.hands>0 &&
      signed(m.bond) && count(m.contacts) && count(m.reversals) && Array.isArray(m.refs) &&
      count(m.losses??0) && signed(m.image??0) && signed(m.projected??0) &&
      validResponses(m.preflop) && validResponses(m.postflop) &&
      m.signals && typeof m.signals === 'object' && !Array.isArray(m.signals) &&
      Object.values(m.signals).every(Number.isSafeInteger) &&
      ['played', 'raised', 'exposed', 'countered'].every(k => count(m[k]) && m[k] <= m.hands))
}

export function affinity(mind, id) {
  const past = mind.impressions[id]
  const m = mind.memory[id]
  const bias = (past?.bias || 0) + (past?.story==='rivalry' ? .08 : past?.story==='respect' ? -.08 : 0) * (past?.weight ?? 1)
  return clamp((m?.bond || 0) + bias / (1+(m?.hands || 0)/8))
}

export function ageMind(mind, days = 1) {
  if (!count(days)) throw Error('Invalid number of days')
  mind.emotion *= (.68-.3*mind.control) ** days
  mind.shock *= (.83-.25*mind.control) ** days
  for (const m of Object.values(mind.memory)) {
    m.bond *= (.86-.15*mind.control+.11*(m.salience||0)) ** days
    m.salience = (m.salience||0)*.92**days
    if (m.alert) m.alert*=.85**days
    if (m.image) m.image*=.8**days
    if (m.projected) m.projected*=.8**days
    if (m.reaction) m.reaction.weight*=(.92-.2*mind.control)**days
  }
  for (const p of Object.values(mind.impressions)) {
    p.bias *= .93 ** days
    p.weight = (p.weight ?? 1)*.93**days
  }
}

// E12. The caller identifies only a public winner from a direct confrontation.
export function bankrupt(mind, opponentId, handId) {
  mind.shock = .95 - .65*mind.control
  mind.emotion = clamp(mind.emotion - mind.shock)
  const m = mind.memory[opponentId]
  mind.attribution='unassigned'
  if (!m) return
  const event=m.last?.handId===String(handId) ? m.last : null
  // An interpretation belongs to this observer alone. The event remains
  // factual even after the emotional response subsides.
  const kind=mind.control>.84 ? 'composed' :
    event?.overtaken && mind.skill+mind.control>.56 ? 'variance' :
    mind.aggression>.64 || (event?.weak && mind.risk>.45) ? 'revenge' :
    mind.control<.28 && mind.risk<.48 ? 'fear' :
    mind.skill>.52 && event?.cards.length===2 ? 'respect' : 'avoid'
  const effect={composed:0,variance:-.04,revenge:.67,fear:-.79,respect:-.25,avoid:-.57}[kind]
  m.reaction={kind,weight:mind.shock}
  mind.attribution=kind
  if (kind==='composed' || kind==='variance') {
    mind.emotion=clamp(mind.emotion+.62*mind.shock)
    mind.shock*=.38
  }
  m.bond=clamp(m.bond+effect*mind.shock)
  if (event) retain(m,'bust',event)
  m.salience=1
  if (handId != null) {
    m.bust = String(handId)
    remember(m,m.bust)
  }
}

export function opening([a,b]) {
  const [hi,lo] = [RANKS.indexOf(a[0]), RANKS.indexOf(b[0])].sort((x,y)=>y-x)
  if (hi === lo) return .615 + hi * .038
  const gap = hi-lo
  const suited = a[1] === b[1] ? .07 + Math.max(0,9-hi)*Math.max(0,3-gap)*.02 : 0
  return .048*hi + .023*lo + suited + Math.max(0,4-gap)*.012
}

// Only cards available on this street, including a possible six-card turn.
export function bestRank(cards) {
  if (cards.length===5) return rankFive(cards)
  if (cards.length===7) return rankSeven(cards)
  return cards.map((_,i)=>rankFive(cards.filter((_,j)=>j!==i)))
    .reduce((a,b)=>compareRanks(a,b)>0?a:b)
}

// Evidence from two cards: weak, neutral, strong or exceptional. A kicker
// on community quads is not a personal trophy.
export function displayStrength(cards,board) {
  if (cards.length!==2) return 0
  if (!board.length) {
    const power=opening(cards)
    return power<.50 ? -1 : power>=.94 ? 1 : 0
  }
  const rank=bestRank([...cards,...board])
  if (board.length===5 && !compareRanks(rank,rankFive(board))) return 0
  const shared=board.filter(c=>RANKS.indexOf(c[0])+2===rank[1]).length
  if ((rank[0]===7 && shared===4) || (rank[0]===3 && shared===3)) return 0
  return rank[0]>=7 ? 2 : rank[0]>=3 ? 1 : rank[0]===0 ? -1 : 0
}

const identity = v => [v.saveId,v.mode,v.handId].join('/')
function remember(m,handId) {
  if (m.refs.at(-1)!==handId) m.refs.push(handId)
}

// Keep the first salient observation per circumstance, independent of the
// rolling profile. No hand logs, private snapshots or replay lookups.
function retain(m,kind,event) {
  m.moments??={}
  m.moments[kind]??=event
  remember(m,event.handId)
}

export function recall(m,event) {
  if (!m?.moments) return m?.anchor
  const records=m.moments
  const scale=event?.tags?.find(tag=>tag.startsWith('size:'))
  return (m.reaction?.weight>.15 ? records.bust : null) ??
    (event && records['weak:'+event.street]) ?? (scale && records[scale]) ??
    m.anchor ?? records.large ?? records.single
}

// Only attribute a reversal to a runout when both hands were already public
// and the first run can be compared to an actual flop or turn at lock.
function caughtOnRunout(view,seat,other) {
  if (view.board2 || view.board.length!==5) return false
  const opponent=view.seats[other].shown
  if (!opponent.every(Boolean)) return false
  const first=view.events.find(e=>e.type==='Reveal' && e.forced && e.seat===seat)
  if (!first) return false
  const prefix=view.events.filter(e=>e.type==='Board' && e.eventSeq<first.eventSeq).map(e=>e.card)
  if (prefix.length!==3 && prefix.length!==4) return false
  const atLock=hole=>bestRank([...hole,...prefix])
  return compareRanks(atLock(view.hole),atLock(opponent))>0 &&
    compareRanks(rankSeven([...view.hole,...view.board]),rankSeven([...opponent,...view.board]))<0
}

function visibleStrength(shown,board) {
  if (shown.length!==2) return {}
  const result={preflop:opening(shown)<.62?3:-3}
  if (board.length>=3) result.flop=rankFive([...shown,...board.slice(0,3)])[0]===0?2:-2
  if (board.length===5) {
    const rank=rankSeven([...shown,...board])
    // Playing the board does not establish a strong holding.
    if (rank[0]===0) result.river=3
    else if (compareRanks(rank,rankFive(board))>0) result.river=-3
  }
  return result
}

function interact(mind,m,seat,cue,handId) {
  const directed=cue.target===seat
  const salience=directed ? .48 : .12
  const mood=cue.mood==='smile' ? .02 : cue.mood==='frown' ? -.025 : 0
  m.bond=round(clamp(m.bond+salience*(.17*(mind.show-.4)+mood)))
  if (directed || mind.deep) {
    remember(m,handId)
    m.lastChat={handId,directed,revision:cue.revision,target:cue.target,mood:cue.mood,phrase:cue.phrase,zh:cue.zh}
  }
}

// The optional after-hand message is sent to the *old* roster exactly once.
// It updates only social memory, never the prior pot, statistics or tells.
export function observeAfter(view,mind,seat,cue) {
  if (!view.result || mind.lastId!==identity(view) || mind.afterId===mind.lastId) return
  const other=view.seats[speaker(cue)]
  if (!other || other.seat===seat) return
  const m=mind.memory[other.playerId]
  if (!m) return
  interact(mind,m,seat,cue,view.handId)
  mind.afterId=mind.lastId
}

export function observe(view, mind, seat, cues = []) {
  if (!view.result || mind.lastId===identity(view)) return
  mind.lastId=identity(view)
  const handId=view.handId
  const history=publicActions(view,cues)
  const live=view.seats.filter(p=>!p.folded)
  const duel=live.length===1 ? foldWin(history) : null
  // Everyone sees a voluntary display, but only two public cards can
  // establish a weak (+) or strong (-) betting image. Never read view.hole here.
  const face=duel ? view.seats[duel.winner].shown.filter(Boolean) : []
  const image=-Math.sign(displayStrength(face,view.board))
  const shownBy=image ? duel.winner : null
  const mine=history.filter(e=>e.seat===seat)
  const actor=view.result.seats[seat]
  const swing=Math.tanh(actor.net/(10*view.bigBlind))
  mind.emotion=round(clamp(.89*mind.emotion+swing*(.68-.45*mind.control)))
  mind.shock=round(mind.shock*(.94-.08*mind.control))
  for (const p of view.seats) {
    if (p.seat===seat) continue
    const m=mind.memory[p.playerId] ?? blank()
    const actions=history.filter(e=>e.seat===p.seat)
    const bets=actions.filter(e=>e.raised)
    const shown=p.shown.filter(Boolean)
    const strength=visibleStrength(shown,view.board)
    const weakBet=bets.findLast(e=>strength[e.street]===3)
    const exposed=!!weakBet
    const resisted=mine.some(b=>b.raised && actions.some(e=>
      e.street===b.street && e.revision>b.revision && e.paid>0))
    const faced=bets.some(b=>mine.some(e=>e.street===b.street && e.revision>b.revision))
    const contested=view.result.pots.filter(pot=>pot.eligible.includes(seat)&&pot.eligible.includes(p.seat))
    const finalPair=duel && ((duel.winner===seat && duel.folder===p.seat) ||
      (duel.folder===seat && duel.winner===p.seat))
    const headsUp=live.length===2 && !p.folded && !view.seats[seat].folded
    const direct=resisted || faced || contested.length>0 || headsUp || Boolean(finalPair)
    const messages=cues.filter(c=>speaker(c)===p.seat)
    const r=view.result.seats[p.seat]
    m.hands++
    m.played+=Number(actions.some(e=>e.street==='preflop' && e.paid>0))
    m.raised+=Number(bets.length>0)
    m.exposed+=Number(exposed)
    for (const e of actions) if (e.facingBet) {
      const responses=m[e.street==='preflop'?'preflop':'postflop']??={faced:0,folds:0}
      responses.faced++
      if (e.move==='fold') responses.folds++
    }
    const opportunities=actions.filter(e=>e.canRaise)
    m.chances=(m.chances||0)+opportunities.length
    m.raises=(m.raises||0)+opportunities.filter(e=>e.raised).length
    if (opportunities.length) m.recent=round(.8*m.recent+.2*Number(bets.length>0))
    m.contacts+=Number(direct)
    if (direct && actor.net<0 && r.net>0) m.losses=Math.min(5,(m.losses??0)+1)
    if (direct && actor.net>0 && r.net<0) m.losses=0
    if (m.image || p.seat===shownBy)
      m.image=round(clamp(.92*(m.image??0)+(p.seat===shownBy ? image : 0)))
    if (m.projected || seat===shownBy)
      m.projected=round(clamp(.92*(m.projected??0)+(seat===shownBy ? image : 0)))
    if (resisted && r.net>0) m.countered++
    if (mind.deep) {
      learn(m,actions,strength)
      // A caller or re-raiser may have noticed one of my public habits.
      // Estimate this per opponent without access to their actual inference.
      const challenged=mine.findLast(b=>b.raised && actions.some(e=>
        e.street===b.street && e.revision>b.revision && e.paid>0))
      const prior=(m.alert??0)*.93
      if (challenged) {
        const issues=challenged.tags.reduce((mask,tag)=>mask|({
          size:1,end:2,words:4,phrase:4,spoke:8,repeated:8,face:16,barrel:32,tail:64,
        }[tag.split(':')[0]]||0),0)
        m.noticed=issues & mind.tells
        m.alert=round(Math.min(1,prior+(r.net>0?.58:.13)))
      } else m.alert=round(prior)
    }
    if (m.reaction) m.reaction.weight*=direct ? (actor.net>0 ? .64 : .88) : .96

    // Pot size, sustained pressure and catching a visible weak hand have
    // different effects on a timid observer and an aggressive one.
    const size=contested.reduce((n,pot)=>n+pot.amount,0)
    const stakes=Math.tanh(size/(40*view.bigBlind))
    const result=direct ? Math.sign(r.net-actor.net) : 0
    m.pressure=round(clamp(.88*(m.pressure||0)+.12*result))
    const caught=exposed && faced && actor.won>0 && !r.won
    const importance=Math.min(1,(direct?.28:0)+.36*stakes+.18*shown.length+(exposed?.42:0))
    m.salience=round(Math.max(importance,.94*(m.salience||0)))
    const gain=direct ? .05+.11*swing+(.19*result+.16*m.pressure)*(mind.aggression-.5)*(1+stakes) : .004
    m.bond=round(clamp(m.bond*(.93+.045*m.salience-.02*mind.control)+gain+
      (exposed?.07:0)*(mind.risk-.45)+(caught?.08:0)+(shown.length===1?.025:0)*(mind.loose-.4)))
    for (const cue of messages) interact(mind,m,seat,cue,handId)

    const important=direct || shown.length || (mind.deep && bets.length)
    if (important) remember(m,handId)
    const reveal=view.events.findLast(e=>e.seat===p.seat && (e.type==='Reveal'||e.type==='Muck'))
    const move=weakBet ?? bets.at(-1) ?? actions.at(-1)
    if (reveal || move) {
      m.last={handId,revision:(reveal||move).revision,cards:shown,to:move?.raised||move?.move==='allIn'?move.to:undefined,
        move:move?.move,street:move?.street,weak:exposed,importance:round(importance),mucked:p.mucked}
      if (direct && r.net>0 && actor.net<0 && caughtOnRunout(view,seat,p.seat)) m.last.overtaken=true
      if (exposed) retain(m,'weak:'+move.street,m.last)
      if (shown.length===1) retain(m,'single',m.last)
      if (direct && size>=30*view.bigBlind) retain(m,'large',m.last)
      if (mind.deep && direct && move?.raised && (shown.length || resisted)) {
        const scale=move.tags.find(tag=>tag.startsWith('size:'))
        if (scale) retain(m,scale,m.last)
      }
      if (important && (!m.anchor || exposed || (!m.anchor.weak && importance>=(m.anchor.importance||0))))
        m.anchor=m.last
    }
    mind.memory[p.playerId]=m
  }
}

// Ten neutral observations temper small samples. An opponent who saw us
// show a weak hand may now call more often, even before the next sample.
export function foldRead(mind,playerId,street) {
  const m=mind.memory[playerId]
  if (!m) return 0
  const pre=street==='preflop'
  const r=pre ? m.preflop : m.postflop
  const deviation=r ? (r.folds-(pre?.60:.45)*r.faced)/(r.faced+10) : 0
  const adjustment=.48*deviation-.065*(m.projected??0)
  return (.4+.6*mind.skill)*Math.max(-.22,Math.min(.22,adjustment))
}

// A player may have several raise opportunities in one hand, or none at all.
export function readOpponent(mind,p,event) {
  const m=mind.memory[p.playerId]
  if (!m) return {read:0}
  const learned=mind.deep ? signalRead(m,event,mind.skill) : {adjustment:0}
  const pressure=((m.raises??m.raised)-.22*(m.chances??m.hands))/((m.chances??m.hands)+8)
  const tendencies=(.04*(m.played-.3*m.hands)+.15*m.exposed)/(m.hands+8)
  const recency=.06*(m.recent-.22)
  const response=m.reaction
  const caution=response ? ({revenge:.08,fear:-.09,avoid:-.045,respect:-.035}[response.kind]||0)*response.weight : 0
  const remembered=recall(m,event)
  const repeat=event && remembered?.weak && remembered.street===event.street
  const read=.105*pressure+tendencies+recency+learned.adjustment+caution+(repeat?.017:0)+.045*(m.image??0)
  return {read,suspect:!!learned.suspect}
}

function observation({cards,move,to,mucked}) {
  const amount=to?' '+to:''
  const action=({fold:'弃牌',check:'过牌',call:'跟注',raise:'加注到',bet:'下注',allIn:'全下至'})[move]
  const zh=cards.length?'公开 '+cards.join(' '):mucked?'盖牌':'未亮牌'
  const en=cards.length?'showed '+cards.join(' '):mucked?'mucked':'no cards shown'
  return {zh:action?action+amount+'，'+zh:zh,en:move?move+amount+', '+en:en}
}

export function source(mind,playerId,event) {
  const m=mind.memory[playerId]
  const e=recall(m,event) ?? m?.last
  if (!e) return
  const inference=e.weak ? {zh:'可能用弱牌施压',en:'May apply pressure with a weak hand'} :
    m.recent>.3 ? {zh:'近期主动加压较多',en:'More frequent recent aggression'} :
      {zh:'近期主动加压较少',en:'Less frequent recent aggression'}
  const out={handId:e.handId,playerId,revision:e.revision,fact:observation(e),inference}
  if (m.last && m.last.handId!==e.handId) {
    out.laterHandId=m.last.handId
    out.laterRevision=m.last.revision
    out.laterFact=observation(m.last)
  }
  return out
}

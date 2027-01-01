import { name, avatar, mark, icon, card, chip, pip, plain } from './art.js'
import { rankFive, compareRanks } from '../dist/src/rank.js'
import { buildPots, muck } from '../dist/src/pots.js'
import { order, lastMove, visibleEvents } from './flow.js'

export const format = n => n.toLocaleString('en-US')
export const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const phrases = [
  ['祝好运！','Good luck!'], ['好牌','Nice hand'], ['跟了','I call'], ['你认真的？','Really?'],
  ['别吓我','Go easy on me'], ['再来','One more'], ['漂亮！','Well played!'], ['下把见','See you next hand'],
]
export const moodNames = { smile:['微笑','Smile'], wow:['惊讶','Wow'], cool:['墨镜','Cool'], frown:['皱眉','Frown'] }
export function labels(prefs,bb=100) {
  const t = (zh, en) => prefs.en ? en : zh
  const money = n => prefs.bb ? ((n*1000)%bb?'≈':'')+format(n / bb) + ' BB' : format(n)
  const net = n => (n > 0 ? '+' : '') + money(n)
  const streets = { preflop:t('翻牌前','Preflop'), flop:t('翻牌','Flop'), turn:t('转牌','Turn'), river:t('河牌','River') }
  const moves = { check:t('过牌','Check'), call:t('跟注','Call'), bet:t('下注','Bet'), raise:t('加注','Raise'), allIn:t('全下','All-in'), fold:t('弃牌','Fold') }
  const potName = i => i ? t('边池 ','Side ') + i : t('主池','Main')
  return { t, money, net, streets, moves, potName }
}

// Format stored card codes at display time, including earlier hands and replays.
export function publicText(value,t) {
  const line=value?.zh ? t(value.zh,value.en ?? value.zh) : value ?? ''
  return escape(line).replace(/\b[2-9TJQKA][cdhs](?: [2-9TJQKA][cdhs])?\b/g,
    cards=>`<span class="shown-cards">${cards.split(' ').map(plain).join(' ')}</span>`)
}

// Public expressions are committed by the session, including NPC tells.
function messages({expressions,messages}, t) {
  return [
    ...expressions.map(e=>({...e,seat:0,text:e.phrase===null?'':t(...phrases[e.phrase])})),
    ...messages.map(e=>({...e,text:publicText(e,t)})),
  ].sort((a,b)=>a.revision-b.revision || b.seat-a.seat)
}

// Seat amounts agree with the street total. When a call completes a blind
// or an earlier bet, the action log also shows the incremental payment.
function seatAction(v,p,event,isLast,lang) {
  const {t,moves}=lang
  const won=v.result?.seats[p.seat].won
  if (won) return [t('获配','Won'),won,'payout']
  if (p.folded) return [moves.fold,null,'fold']
  if (p.mucked) return [t('盖牌','Muck'),null,'fold']
  if (v.result) return [p.shown.some(Boolean)?t('亮牌','Shown'):t('结算','Settled')]
  const paid=p.streetPaid
  if (p.allIn && event) return [moves.allIn,paid||event.to,'allIn']
  const prior=event && event.street!==v.street
  if (event && (!prior || isLast)) {
    const {move,to}=event
    const label=move==='raise'?t('加注至','Raise to'):
      move==='call'&&event.paid!==to?t('跟至','Call to'):moves[move]
    return [label,move==='check'?null:prior?to:paid,move,prior]
  }
  if (paid || p.allIn) {
    const blind=p.position==='SB'?t('小盲','SB'):p.position==='BB'?t('大盲','BB'):t('活盲','Straddle')
    return p.allIn?[blind+' · '+moves.allIn,paid||p.grossPaid-p.returned,'allIn']:[blind,paid,'blind']
  }
  if (p.shown.some(Boolean)) return [t('亮牌','Shown')]
  return ['',null,'waiting']
}

// Evaluate only contested awards with both cards publicly shown. Omitting
// the pocket first keeps the board intact when it already plays for everyone.
function publicHands(v,t) {
  const ranks=t(['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'],
    ['High card','One pair','Two pair','Trips','Straight','Flush','Full house','Quads','Straight flush'])
  const hands=[new Map(),new Map()]
  for (const pot of v.result?.pots ?? []) {
    const run=pot.runIndex ?? 0
    const board=run?v.board2:v.board
    if (pot.eligible.length<2 || board?.length!==5) continue
    pot.awards.forEach((won,seat)=>{
      const {shown,playerId}=v.seats[seat]
      if (!won || hands[run].has(seat) || shown.length!==2 || !shown.every(Boolean)) return
      const seven=[...shown,...board]
      let best=[],cards
      for (let i=0;i<6;i++) {
        for (let j=i+1;j<7;j++) {
          const five=seven.filter((_,n)=>n!==i && n!==j)
          const rank=rankFive(five)
          if (compareRanks(rank,best)>0) { best=rank; cards=five }
        }
      }
      hands[run].set(seat,{name:name(playerId),cards,label:ranks[best[0]],potId:pot.potId})
    })
  }
  return hands
}

function combination(hand) {
  return `<span class="combination">${hand.label} ${hand.cards.map(pip).join('')}</span>`
}

export function renderTable(state, lang) {
  const { t, money, streets } = lang
  const { view:v, notes } = state
  const talk = messages(state,t)
  const events = visibleEvents(v)
  const hands = publicHands(v,t)
  const { seat, queue, last } = order(v)
  const betting = v.phase === 'betting'
  const seats = v.seats.map(p => {
    const i = p.seat, hero = !i, id = p.playerId
    const spoken = talk.findLast(e => e.seat === i)
    const result = v.result?.seats[i]
    const winner = result?.won
    const active = seat === i && !v.result
    const upcoming = betting && queue[1] === i
    const e = events.findLast(e => e.type === 'Action' && e.seat === i)
    const mood = result ? result.net>0?'smile':result.net<0?'frown':'calm' : spoken?.mood ?? 'calm'
    const dealer=i===v.button
    const pos=dealer?'':`<em class="pos ${p.position}">${p.position}</em>`
    const latest=last?.seat===i && !v.result && ['Blind','Straddle','Action'].includes(last.type)
    const tags=['seat','s'+i,active&&'active',upcoming&&'upcoming',(p.folded||p.mucked)&&'folded',winner&&'winner',latest&&'recent'].filter(Boolean).join(' ')
    const hole = v.hole.length ? (hero ? v.hole : p.shown) : []
    const picks = hole.flatMap((c,n)=>hands.some(run=>run.get(i)?.cards.includes(c))?[n]:[]).join(' ')
    const [action,amount,kind='',prior]=seatAction(v,p,e,e===last,lang)
    const turn=active?(hero?t('轮到你','Your turn'):t('行动中','Acting')):upcoming?t('下一位','Next'):''
    const idle=kind==='waiting'
    const value=amount==null?'':money(amount)
    const stack=money(p.stack)
    const detail=e?.move==='call' && e.to!==e.paid && kind==='call'?t('本次跟注 ','Called ')+money(e.paid):''
    const bubble = spoken && spoken === talk.at(-1) && v.revision - spoken.revision <= 1
    const quote = !bubble ? '' : (spoken.target!=null?'@'+name(v.seats[spoken.target].playerId)+' ':'')+
      (spoken.text || t(...moodNames[spoken.mood]))
    const title=[name(id),dealer?t('庄家','Dealer'):p.position,turn,detail,t('后手 ','Stack ')+money(p.stack),
      result?t('净额 ','Net ')+lang.net(result.net):'',hero?t('本场数据','Session'):t('私人备注','Private notes')].filter(Boolean).join(' · ')
    return `<button class="${tags}" data-do="${hero ? 'stats' : 'note'}" data-value="${id}" title="${title}">
      ${dealer?`<span class="dealer" role="img" aria-label="${t('庄家','Dealer')}">D</span>`:''}
      <span class="plaque">
        <span class="seat-head">
          ${avatar(id,mood)}
          <span class="identity"><span class="name">${name(id)}${notes[id]?icon('pen'):''}${pos}</span>
            <span class="stack${stack.length>8?' wide':''}"><span>${t('后手','Stack')}</span> <b>${stack}</b></span>
          </span>
          <span class="pocket" data-best="${picks}">${hole.map(card).join('')}</span>
        </span>
        <span class="contribution ${kind}${prior?' previous-street':''}${value.length>8?' wide':''}">
          <span class="status">${prior?`<small>${t('上轮','Prev')}</small>`:''}${idle?turn:action}</span>
          ${value?`<b>${value}</b>`:''}
        </span>
      </span>
      ${turn&&!idle?`<span class="turn-flag">${turn}</span>`:''}
      ${bubble ? `<span class="bubble" data-message="${talk.length-1}" title="${quote.replace(/<[^>]+>/g,'')}"><span>${quote}</span>${icon('chat')}</span>` : ''}
    </button>`
  }).join('')
  const branches = Array.isArray(v.board2) && (v.board2.length>0 || v.phase==='runout')
  const cut = branches && v.shared ? t('共用前 '+v.shared+' 张','First '+v.shared+' shared') : ''
  const board = (row,run) => {
    // Mark one exact combination on the felt, including when a side pot
    // has a different winner. The pot inspector lists every awarded hand.
    const winners=[...hands[run].values()]
    const first=winners[0]
    const picks=first?.cards ?? []
    const slots=Array.from({length:5}, (_,i) => row[i] ? card(row[i]) : `<i class="card empty">${mark}</i>`).join('')
    const code=run?'B':'A'
    const group=winners.filter(hand=>hand.potId===first.potId)
    const who=group.map(hand=>hand.name).join(' · ')
    const extra=winners.length>group.length?' · +'+(winners.length-group.length):''
    const title=winners.map(hand=>hand.name+' · '+hand.label+' '+hand.cards.map(plain).join(' ')).join(' / ')
    return `<div class="run">
      <div class="board" data-best="${row.flatMap((c,i)=>picks.includes(c)?[i]:[]).join(' ')}"${branches?` aria-label="${code}"`:''}>
        ${branches?`<span class="board-id">${code}</span>`:''}${slots}
      </div>
      ${first?`<div class="board-winners" title="${title}"><b>${who}</b>${group.length>1?t('平分','Split')+' · '+first.label:combination(first)}${extra}</div>`:''}
    </div>`
  }
  const streetIndex = Object.keys(streets).indexOf(v.street)
  const steps = Object.values(streets).map((label,i) => {
    const phase = i === streetIndex ? 'current' : i < streetIndex ? 'done' : 'future'
    return `<span role="listitem" class="step ${phase}"${i === streetIndex ? ' aria-current="step"' : ''}><b class="step-no">${i+1}</b> ${label}</span>`
  }).join('<i aria-hidden="true"></i>')
  const stage = `<section class="center ${branches ? 'dual' : ''}">
    <div class="pot-strip"><button class="pot" data-do="pots" title="${t('底池明细','Pot details')} · ${format(v.pot)}">${chip}<span>${t('底池','Pot')}</span><b>${money(v.pot)}</b>${icon('chevron')}</button>
      ${cut?`<small class="shared">${cut}</small>`:''}</div>
    ${board(v.board,0)}${branches?board(v.board2,1):''}
    ${branches || hands[0].size?'':`<div class="streets" role="list" aria-label="${t('牌局进度','Hand progress')}">${steps}</div>`}</section>`
  const chat = talk.map(e => {
    const player = v.seats[e.seat].playerId
    return `<div class="message">${avatar(player,e.mood || 'calm')}<div><b>${name(player)}</b><p>${e.target!=null ? '@'+name(v.seats[e.target].playerId)+' ' : ''}${e.text || t(...moodNames[e.mood])}</p></div></div>`
  }).join('') || `<div class="quiet">${icon('chat')}${t('本手还没有人发言','No messages this hand')}</div>`
  return { table: stage+seats, chat }
}

// Only the current seat projection is available to the pot inspector.
export function potBreakdown(v,{t,money,potName},onlyMine=false) {
  const names=ids=>ids.map(i=>name(v.seats[i].playerId)).join(' · ')
  const settled=v.result?.pots
  const hands=publicHands(v,t)
  const pots=settled??buildPots(v.seats).pots
  if (!settled) for (const e of visibleEvents(v)) if (e.type==='Muck') muck(pots,e.seat)
  return pots.map((p,i)=>{
    if (onlyMine && (!p.eligible.includes(0)||p.eligible.length===1)) return ''
    const board=v.board2?.length && p.eligible.length>1 ? (p.runIndex?'B · ':'A · ') : ''
    const paid=p.awards?.flatMap((n,j)=>{
      if (!n) return []
      const hand=p.eligible.length>1 && hands[p.runIndex??0].get(j)
      return [`<span class="paid-hand">${name(v.seats[j].playerId)} +${money(n)}${hand?combination(hand):''}</span>`]
    })??[]
    return `<div class="pot-part"><div class="setting"><span>${board}${potName(p.potId??i)}</span><b>${money(p.amount)}</b></div>
      <small>${names(p.eligible)}</small>${paid.length?`<p class="win">${paid.join('')}</p>`:''}</div>`
  }).join('')+(!settled && v.unmatched && !onlyMine ?
    `<div class="setting"><span>${t('尚未匹配','Unmatched')}</span><b>${money(v.unmatched)}</b></div>`:'')
}

function openingChanges(v,changes,{t,money}) {
  if (!changes?.length) return ''
  const rows=changes.map(({seat,type,amount,before,after,from})=>{
    const replaced=type==='replace'
    const label=replaced?t('入座','Buy-in'):type==='rebuy'?t('重新买入','Rebuy'):t('补码','Top up')
    const detail=replaced?name(from)+t(' 离桌',' left the table'):money(before)+' → '+money(after)
    return `<div class="opening-entry">
      <div class="line"><span>${name(v.seats[seat].playerId)}</span><span>${label}</span><b>+${money(amount)}</b></div>
      <small>${detail}</small></div>`
  })
  return `<section class="opening-changes"><div class="street-label">${t('盲注前 · 筹码变动','Stacks before blinds')}</div>${rows.join('')}</section>`
}

export function eventLog(v, lang, changes) {
  const { t, money, streets, moves, potName } = lang
  const events = visibleEvents(v)
  const latest = lastMove(events)
  const head = (title, cards='') => `<div class="street-label">${title} ${cards}</div>`
  let html = openingChanges(v,changes,lang)+head(streets.preflop)
  const stages = new Set()
  let twice=false
  for (const e of events) {
    const p = v.seats[e.seat]
    if (e.type === 'Board') {
      const group = e.street + (e.runIndex||0)
      if (!stages.has(group)) {
        const cards = events.filter(x => x.type === 'Board' && x.street === e.street && (x.runIndex||0)===(e.runIndex||0))
        html += head((e.runIndex?'B · ':twice?'A · ':'')+streets[e.street],cards.map(x => pip(x.card)).join(''))
        stages.add(group)
      }
      continue
    }
    if (e.type==='Runs') {
      twice=e.count===2
      html+=head(twice?t('发两次','Run twice'):t('发一次','Run once'))
    }
    if (!p) continue
    let label, amount = '', tone = '', detail = ''
    switch (e.type) {
      case 'Straddle': label=t('活盲','Straddle');amount=money(e.paid);break
      case 'Blind':
        label = p.position === 'SB' ? t('小盲','Small blind') : t('大盲','Big blind')
        amount = money(e.paid)
        break
      case 'Action':
        label = moves[e.move]
        tone = e.move
        if (e.paid) {
          amount = money(e.move === 'call' ? e.paid : e.to)
          if (e.move === 'raise') label = t('加注至','Raise to')
          detail = t('新增 ','Paid ') + format(e.paid) + t(' · 本轮 ',' · Total ') + format(e.to)
        }
        break
      case 'Reveal': label = e.cards.some(Boolean) ? t('亮牌','Show') : t('不亮','Hide'); amount = e.cards.map(pip).join(''); break
      case 'Muck': label = t('盖牌','Muck'); break
      case 'Refund': label = t('退回','Refund'); amount = money(e.amount); break
      case 'Award':
        if (!stages.has('result')) { html += head(t('结算','Payout')); stages.add('result') }
        label = (v.board2?.length ? (e.runIndex?'B · ':'A · ') : '')+potName(e.potId); tone = 'award'; amount = '+' + money(e.amount)
        break
      default: continue
    }
    const tags = ['line', tone, !p.seat && 'mine', e === latest && 'latest'].filter(Boolean).join(' ')
    html += `<div class="${tags}"${e === latest ? ' aria-current="true"' : ''} title="${detail}"><span>${name(p.playerId)}</span><span>${label}</span><b>${amount}</b></div>`
  }
  return html
}

export function winners(v, {t,money}) {
  const hands=publicHands(v,t)
  return v.result.seats.flatMap(({won},i) => {
    if (!won) return []
    const p=v.seats[i], hand=!v.board2?.length && hands[0].get(i)
    const rank=hand?' · '+hand.label:''
    return [name(p.playerId)+t(' 赢得 ',' won ')+money(won)+rank]
  }).join('  /  ')
}

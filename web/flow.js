export const adaptive = -1
const duration = {fold:400, check:600, call:900, bet:1600, raise:1600, allIn:2400}

// One deadline per public action. Visibility changes and delayed browser
// timers can refresh the display without granting another full interval.
export function tableClock() {
  let timer,pending
  function cancel() {
    clearTimeout(timer)
    pending=null
  }
  function refresh() {
    if (!pending) return
    clearTimeout(timer)
    const {due,run,tick}=pending
    const left=Math.max(0,due-Date.now())
    const seconds=Math.ceil(left/1000)
    tick?.(seconds)
    const delay=tick && left ? left-(seconds-1)*1000 : left
    timer=setTimeout(()=>{
      if (Date.now()<due) return refresh()
      pending=null
      run()
    },delay)
  }
  function start(delay,run,tick) {
    pending={due:Date.now()+delay,run,tick}
    refresh()
  }
  return {cancel,start,refresh}
}

// Use the last public action, never the next player's pending decision.
export function actionDelay(view, interval, newStreet) {
  if (interval !== adaptive) return interval && interval + (newStreet ? 700 : 0)
  const last=lastMove(visibleEvents(view))
  const move=last?.type==='Action' && view.seats[last.seat].allIn?'allIn':last?.move
  return (duration[move] ?? 800) + (newStreet ? 450 : 0)
}

export function paceGuide(t) {
  const labels=t(['弃牌','过牌','跟注','下注或加注','全下'],['Fold','Check','Call','Bet or raise','All-in'])
  return ['fold','check','call','raise','allIn'].map((key,i)=>
    `<div class="setting"><span>${labels[i]}</span><b>${duration[key]/1000}${t(' 秒',' s')}</b></div>`).join('')
}

const visibleMoves = new Set(['Action', 'Blind', 'Straddle', 'Muck', 'Reveal'])

export const visibleEvents = view => view.eventCount == null ? view.events : view.events.slice(0, view.eventCount)
export const lastMove = events => events.findLast(e => visibleMoves.has(e.type)) ?? null

// The actor comes from this seat's public view, including during a private vote.
// A replay frame may carry the whole log plus its visible prefix length.
export function order(view) {
  const events = visibleEvents(view)
  const last = lastMove(events)
  const seat = view.actor ?? null
  const queue = seat === null ? [] : [seat]
  if (seat === null || view.phase !== 'betting') return {seat, last, queue}

  // Only voluntary actions use up the option to check. A short raise can
  // require another response even if the right to re-raise is still closed.
  const {seats, street} = view
  const acted = new Set(events.filter(e => e.type === 'Action' && e.street === street).map(e => e.seat))
  const target = Math.max(street === 'preflop' ? view.bigBlind : 0, ...seats.map(p => p.streetPaid))
  for (let step = 1; step < seats.length; step++) {
    const i = (seat + step) % seats.length
    const p = seats[i]
    if (p.folded || p.allIn || p.stack <= 0) continue
    if (!acted.has(i) || p.streetPaid < target) queue.push(i)
  }
  return {seat, last, queue}
}

export function actionText(event, {t, money, moves}) {
  if (!event) return ''
  const amount = (label, value) => label + ' ' + money(value)
  switch (event.type) {
    case 'Blind': {
      // The engine posts the small blind first, even when it is short.
      const blind = event.eventSeq === 1 ? t('小盲','Small blind')
        : event.eventSeq === 2 ? t('大盲','Big blind') : t('盲注','Blind')
      return amount(blind, event.paid)
    }
    case 'Straddle': return amount(t('活盲','Straddle'), event.paid)
    case 'Action':
      if (event.move === 'raise') return amount(t('加注至','Raise to'), event.to)
      if (event.move === 'allIn') return amount(t('全下至','All-in to'), event.to)
      if (event.move === 'call') return amount(moves.call, event.paid)
      if (event.move === 'bet') return amount(moves.bet, event.to)
      return moves[event.move] ?? ''
    case 'Muck': return t('盖牌','Muck')
    case 'Reveal': {
      const shown = event.cards.filter(Boolean).length
      if (!shown) return t('不亮牌','Hide cards')
      return shown === 1 ? t('亮一张','Show one') : t('亮两张','Show both')
    }
    default: return ''
  }
}

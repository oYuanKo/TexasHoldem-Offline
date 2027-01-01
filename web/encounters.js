import { icon, name, pip } from './art.js'
import { btn } from './controls.js'
import { escape, format } from './table.js'

// Stakes can differ across sessions. Keep all historical results in chips.
function net(value) {
  if (!Number.isSafeInteger(value)) return '—'
  const tone = value < 0 ? 'loss' : value > 0 ? 'win' : ''
  return `<b class="${tone}">${value > 0 ? '+' : ''}${format(value)}</b>`
}

// Prefer a shared showdown, then compare the smaller of the two swings.
// In multiway pots the full winner's net may have come from other seats.
function highlight(hands,id) {
  let best
  for (const hand of hands) {
    const me=hand.publicSeats?.[0],other=hand.publicSeats?.find(p=>p.id===id)
    if (!me || !other || !(me.net*other.net<0)) continue
    const showdown=me.folded===false && other.folded===false
    const shown=me.shown?.some(Boolean) && other.shown?.some(Boolean)
    if (!showdown && !hand.board?.length) continue
    const rank=showdown?(shown?2:1):0
    const swing=Math.min(Math.abs(me.net),Math.abs(other.net))
    if (!best || rank>best.rank || (rank===best.rank && swing>best.swing))
      best={hand,rank,swing}
  }
  return best
}

export function encounters(items, id, {t}) {
  const hands = items.filter(h => h.publicSeats
    ? h.publicSeats.some(p => p.id === id) : h.ids?.includes(id))
  if (!hands.length) return `<p>${t('暂时没有已结算的同桌手牌。','No completed hands together yet.')}</p>`

  const session = h => {
    const round = escape(h.round)
    const when = h.day == null ? escape(h.date ?? '') : t('第 '+escape(h.day)+' 天','Day '+escape(h.day))
    return [t('第 '+round+' 场','Session '+round), when].filter(Boolean).join(' · ')
  }
  const board = (label, cards) => `<div class="hand-info"><small>${label}</small>
    <span>${cards?.length ? cards.map(pip).join('') : t('未发牌','No board')}</span></div>`

  function result(label, player, fallback) {
    // Older indexes lack reveal masks. Never substitute the private hole field.
    const shown = player?.shown?.filter(Boolean)
    const reveal = !shown ? '—' : shown.length ? shown.map(pip).join('')
      : player.folded ? t('弃牌','Folded') : t('未亮牌','Not shown')
    return `<div class="setting"><span>${label} · ${net(player?.net ?? fallback)}</span>
      <span>${reveal}</span></div>`
  }

  function detail(h) {
    const n = escape(h.number)
    const title = `<b>#${n}</b><small>${session(h)} · ${t('回放','Replay')}</small>${icon('chevron')}`
    const boards = h.board2?.length ? board('A', h.board) + board('B', h.board2)
      : board(t('公共牌','Board'), h.board)
    return btn('review', title, 'row', n)
      + result(t('你','You'), h.publicSeats?.[0], h.delta)
      + result(escape(name(id) ?? id), h.publicSeats?.find(p => p.id === id))
      + boards
  }

  const focus=highlight(hands,id)
  const reason=focus?.rank===2?t('双方亮牌','Both showed'):focus?.rank===1?t('摊牌','Showdown'):t('一赢一输','Opposite results')
  const recent=hands.filter(h=>h!==focus?.hand).slice(0,5).map(detail).join('')
  return `<div class="setting"><span>${t('同桌手数','Hands together')}</span><b>${format(hands.length)}</b></div>
    <div class="setting"><span>${t('最近同桌','Last together')}</span><b>${session(hands[0])}</b></div>
    ${focus?`<section class="encounter-highlight">
      <h3>${t('代表一手','Hand highlight')} · ${reason}</h3>${detail(focus.hand)}
    </section>`:''}
    ${recent?`<small>${t('最近同桌记录 · 净输赢（筹码）与公开亮牌','Recent hands · Net chips and publicly shown cards')}</small>${recent}`:''}`
}

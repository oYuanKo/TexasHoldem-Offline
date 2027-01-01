// Only public betting events are needed. Blinds and straddles set the price.
export function preflop(view) {
  if (!view?.result || !view.events?.some(e=>e.type==='Dealt')) return null
  let target=view.bigBlind,raiser=null
  const hand={size:view.seats.length,vpip:0,pfr:0,faced:0,folds:0}
  for (const e of view.events) {
    if (e.type==='Straddle') target=e.paid
    if (e.type!=='Action') continue
    if (e.street!=='preflop') break
    const raise=e.to>target
    if (e.seat===0) {
      if (raiser!==null && raiser!==0) {
        hand.faced++
        if (e.move==='fold') hand.folds++
      }
      if (e.paid>0) hand.vpip=1
      if (raise) hand.pfr=1
    }
    if (raise) {
      target=e.to
      raiser=e.seat
    }
  }
  return hand
}

// Each completed hand has one index entry, even after a reload or a chat edit.
// Read pre-upgrade archives only once per open save.
export async function profileStats(items,review,legacy) {
  const counts=()=>({hands:0,vpip:0,pfr:0,faced:0,folds:0})
  const stats={all:counts(),9:counts(),12:counts()}
  for (const {number,preflop:summary} of items) {
    if (summary===undefined && !legacy.has(number)) {
      legacy.set(number,preflop((await review(number)).view))
    }
    const hand=summary===undefined?legacy.get(number):summary
    if (!hand) continue
    for (const row of [stats.all,stats[hand.size]]) {
      row.hands++
      row.vpip+=hand.vpip
      row.pfr+=hand.pfr
      row.faced+=hand.faced
      row.folds+=hand.folds
    }
  }
  return stats
}

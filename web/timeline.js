// The engine can expose several forced cards in a single atomic command.
// Split that command into public milestones for scrubbing, without reading the
// restored deck, the payout or a player's private decisions.
export function appendFrames(frames,view,chatCount) {
  const {seats,events,revision,actor,street,phase,pot,board,board2,hole}=view
  const frame={seats,eventCount:events.length,revision,actor,street,phase,pot,board,board2,hole,chatCount}
  const prev=frames.at(-1)
  const start=prev?.eventCount??0
  const added=events.slice(start)
  if (prev && added.some(e=>e.type==='Board'||e.type==='Reveal'&&e.forced)) {
    const f=structuredClone(prev)
    f.actor=null
    f.revision=revision
    f.chatCount=chatCount
    for (let i=start;i<events.length;i++) {
      const e=events[i],p=f.seats[e.seat]
      if (e.type==='Action') {
        p.grossPaid+=e.paid
        p.streetPaid+=e.paid
        p.stack-=e.paid
        f.pot+=e.paid
        p.allIn=p.stack===0
        p.folded=e.move==='fold'
      } else if (e.type==='Refund') {
        p.stack+=e.amount
        p.streetPaid-=e.amount
        p.returned=e.amount
        f.pot-=e.amount
      } else if (e.type==='Reveal') {
        p.shown=[...e.cards]
        f.phase='showdown'
      } else if (e.type==='Runs' && e.count===2) {
        f.board2=[...f.board]
        f.phase='runout'
      } else if (e.type==='Board') {
        f.phase='runout'
        f.street=e.street
        for (const player of f.seats) player.streetPaid=0
        const cards=e.runIndex?f.board2:f.board
        cards.push(e.card)
        if (cards.length<3) continue
      } else continue
      if (i+1===events.length) break
      const next=events[i+1]
      if (next.type==='Board'||next.type==='Reveal'||next.type==='Runs'||
          (next.type==='Award'&&e.type==='Board')) {
        f.eventCount=i+1
        frames.push(structuredClone(f))
      }
    }
  }
  frames.push(frame)
}

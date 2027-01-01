import { mark } from './art.js'
import { appendFrames } from './timeline.js'
import { sound } from './sound.js'

// Work in unscaled table coordinates. Each seat is centered on its CSS left/top.
const x=seat=>seat.offsetLeft-seat.offsetWidth/2
const y=seat=>seat.offsetTop-seat.offsetHeight/2

export async function dealMotion(table,opening,previous) {
  const marker=table.querySelector('.dealer')
  if (!marker?.animate) return
  const seats=[...table.querySelectorAll('.seat')]
  const seat=marker.parentElement,button=seats.indexOf(seat),from=seats[previous]
  const timing={fill:'backwards',easing:'cubic-bezier(.22,.72,.32,1)'}
  const jobs=[]
  const animate=(el,frames,options)=>jobs.push(el.animate(frames,options))
  if (seat!==from) {
    const start=from?{transform:`translate(${x(from)-x(seat)}px,${y(from)-y(seat)}px)`}:
      {transform:'translateY(-.9em) scale(1.2)',opacity:0}
    animate(marker,[start,{transform:'none',opacity:1}],{...timing,duration:from?340:300})
  }

  const covers=[]
  const hand=seat===from?700:1000
  if (opening && table.querySelector('.s0 .card')) {
    // Two clockwise passes, starting left of the button. Only the two
    // face-up cards need temporary covers. Existing card rotations stay intact.
    const originX=table.clientWidth/2,originY=table.clientHeight/2
    const starts=seats.map(s=>`${(originX-s.offsetLeft)*.14}px ${(originY-s.offsetTop)*.14}px`)
    seats.forEach((s,i)=>{
      const first=(i-button-1+seats.length)%seats.length
      s.querySelectorAll('.pocket .card').forEach((card,round)=>{
        const delay=hand-660+(first+round*seats.length)*20
        animate(card,[{translate:starts[i],opacity:0},{translate:'none',opacity:1}],{...timing,delay,duration:140})
        if (i!==0) return
        card.insertAdjacentHTML('beforeend',`<span class="back deal-cover">${mark}</span>`)
        const cover=card.lastElementChild
        covers.push(cover)
        animate(cover,[{opacity:1},{opacity:0}],{duration:hand-90,easing:'steps(1,end)',fill:'backwards'})
        animate(card,[{scale:'1 1'},{scale:'.01 1'},{scale:'1 1'}],
          {delay:hand-180,duration:180,easing:'ease-in-out'})
      })
    })
  }
  // Hidden documents can stop advancing the animation timeline.
  const skip=()=>{if (document.hidden) for (const job of jobs) job.cancel()}
  document.addEventListener('visibilitychange',skip)
  try {
    await Promise.allSettled(jobs.map(job=>job.finished))
  } finally {
    document.removeEventListener('visibilitychange',skip)
    for (const cover of covers) cover.remove()
  }
}

// Rebuild only the public prefix of a forced showdown. The completed hand
// has already been saved, but award events and final stacks wait for settlement.
export function runoutSteps(previous,view) {
  if (!view.result || previous?.handId!==view.handId || previous.result ||
      !view.events.some(e=>e.type==='Reveal' && e.forced) ||
      !view.events.slice(previous.events.length).some(e=>e.type==='Board')) return []
  const frames=[]
  appendFrames(frames,previous,0)
  appendFrames(frames,view,0)
  const steps=[]
  for (const f of frames.slice(1,-1)) {
    const last=view.events[f.eventCount-1],next=view.events[f.eventCount]
    if (last.type!=='Board' && next.type!=='Board') continue
    const events=view.events.slice(0,f.eventCount)
    const face={...previous,...f,events,actor:null,phase:'runout',legal:null,shared:view.shared}
    const run=last.runIndex||0
    steps.push({view:face,run,delay:last.type!=='Board'?550:last.street==='turn'?840:620})
  }
  return steps
}

export function reduced(prefs) {
  return prefs.reduced || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches
}

function travel(table,from,to,amount,delay=0) {
  if (!from || !to) return
  const root=table.getBoundingClientRect(),a=from.getBoundingClientRect(),b=to.getBoundingClientRect()
  const x=a.left+a.width/2,y=a.top+a.height/2
  const dx=b.left+b.width/2-x,dy=b.top+b.height/2-y
  const token=document.createElement('i')
  token.className='chip travelling'
  token.setAttribute('aria-hidden','true')
  token.style.left=x-root.left+'px'
  token.style.top=y-root.top+'px'
  if (amount) token.dataset.amount=amount
  table.append(token)
  token.animate([{translate:'0 0',opacity:0},{opacity:1,offset:.18},
      {translate:dx*.6+'px '+(dy*.6-9)+'px',opacity:1,offset:.61},
      {translate:dx+'px '+dy+'px',opacity:0}],
    {duration:280,delay,fill:'backwards',easing:'ease-out'}).onfinish=()=>token.remove()
}

export function actionMotion(table,before,v,prefs,money) {
  if (v.handId!==before?.handId || v.events.length<=before.events.length) return
  const events=v.events.slice(before.events.length)
  const action=events.find(e=>e.type==='Action'||e.type==='Straddle')
  const board=events.some(e=>e.type==='Board')
  const payout=events.some(e=>e.type==='Award')
  if (payout) sound('payout',prefs.volume)
  else if (board) sound('deal',prefs.volume)
  else if (action?.paid) sound('chips',prefs.volume)
  else if (action?.move==='check') sound('check',prefs.volume)
  if (v.legal && !v.result) sound('turn',prefs.volume)
  if (reduced(prefs) || !table.animate) return
  const find=(i,part)=>table.querySelector('.s'+i+' '+part)
  const pot=table.querySelector('.pot')
  const pulse=el=>el?.animate([{scale:'1.09',opacity:.72},{scale:'1',opacity:1}],{duration:240,easing:'ease-out'})
  const flip=(card,i)=>card.animate([{scale:'.06 1',opacity:.2},{scale:'1 1',opacity:1}],
    {duration:220,delay:i*42,fill:'backwards',easing:'ease-out'})
  if (action?.move==='fold') {
    const pocket=find(action.seat,'.pocket')
    pocket?.classList.add('tucking')
  }
  if (action?.paid) {
    const target=find(action.seat,'.contribution')
    travel(table,find(action.seat,'.stack'),target,money(action.paid))
    pulse(target)
    pulse(find(action.seat,'.stack b'))
  }
  if (v.pot!==before.pot) pulse(pot?.querySelector('b'))
  if (board) {
    const rows=table.querySelectorAll('.board')
    for (const [i,row] of rows.entries()) {
      const count=i?before.board2?.length??v.shared??0:before.board.length
      Array.from(row.querySelectorAll('.card:not(.empty)')).slice(count).forEach(flip)
    }
    for (const p of before.seats) {
      if (p.streetPaid || (p.seat===action?.seat && action.paid))
        travel(table,find(p.seat,'.contribution'),pot,'',action?.paid?110:0)
    }
  }
  for (const e of events) if (e.type==='Reveal' && e.seat) {
    const pocket=find(e.seat,'.pocket')
    pocket?.querySelectorAll('.card:not(.back)').forEach(flip)
  }
  if (payout) for (const [i,p] of v.result.seats.entries()) if (p.won) {
    travel(table,pot,find(i,'.stack'),money(p.won))
    pulse(find(i,'.plaque'))
  }
}

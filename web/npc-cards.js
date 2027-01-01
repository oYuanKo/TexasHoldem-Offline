import { RANKS } from '../dist/src/cards.js'
import { compareRanks, rankFive } from '../dist/src/rank.js'
import { bestRank } from './personality.js'

const value=c=>RANKS.indexOf(c[0])+2
const runs=Array.from({length:10},(_,i)=>[i===0?14:i+1,i+2,i+3,i+4,i+5])

// Community trips/quads with a better kicker are not a personal monster.
// For two pair, a pocket pair below both board pairs may also play as a kicker.
export function madeRank(hole,board,best) {
  const [category,high,low]=best
  if (!category) return 0
  if (category===4 || category===5 || category===8)
    return board.length===5 && !compareRanks(best,rankFive(board)) ? 0 : category
  const owns=r=>hole.some(c=>value(c)===r)
  if (owns(high)) return category
  if (category===2 && owns(low)) return 1
  if (category===6 && owns(low)) return 6
  return 0
}

// Only a hole card that contributes to the run can make it a personal draw.
// Count distinct completing ranks, so a double gutshot has two ways to hit.
export function features({hole,board}) {
  const [high,low]=hole.map(value).sort((a,b)=>b-a)
  const suited=hole[0][1]===hole[1][1]
  if (!board.length) return {
    blocker:high===14 || (high===13 && suited),
    playable:suited && (high>=12 || (high-low<=2 && high>=7)),
    wheel:suited && high===14 && low<=5,
  }
  const ranks=board.map(value)
  const top=Math.max(...ranks)
  const best=bestRank([...hole,...board])
  const river=board.length===5
  const shared=river && compareRanks(best,rankFive(board))===0
  const category=madeRank(hole,board,best)
  const made=category>0
  const suits=board.map(c=>board.filter(b=>b[1]===c[1]).length)
  let flush=false,blocker=false,wet=!river && Math.max(...suits)>=2
  for (const [i,c] of board.entries()) {
    if (suits[i]>=3) wet=true
    const mine=hole.filter(h=>h[1]===c[1])
    if (!mine.length) continue
    if (suits[i]+mine.length===4) flush=true
    if (suits[i]>=3) {
      const nut=[...RANKS].reverse().find(r=>!board.includes(r+c[1]))
      if (mine.some(h=>h[0]===nut)) blocker=true
    }
  }
  const outs=new Set()
  for (const run of runs) {
    const gaps=run.filter(r=>!ranks.includes(r))
    if (gaps.length<=2) wet=true
    const missing=gaps.filter(r=>r!==high && r!==low)
    if (gaps.length===2 && missing.length===1 && (high===run[4] || low===run[4])) blocker=true
    if (gaps.length>=2 && missing.length===1) outs.add(missing[0])
  }
  const backdoor=board.length===3 && hole.some(c=>[...board,...hole].filter(b=>c[1]===b[1]).length===3)
  const draw=!river && best[0]<4 && (flush || outs.size>0)
  const strongDraw=draw && (flush || outs.size>1)
  const last=ranks.at(-1), before=ranks.slice(0,-1)
  const scare=board.length>3 && (suits.at(-1)===3 ||
    (!before.includes(last) && (last>=12 || last>Math.max(...before))))
  const topPair=made && (high===low ? high>=top : high===top || low===top)
  return {made,shared,draw,strongDraw,backdoor,blocker,wet,scare,topPair,
    monster:category>=3,overcards:low>top,highBoard:top>=12}
}

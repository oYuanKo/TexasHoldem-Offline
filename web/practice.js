import { hero, practicePool, pickOpponent, tablePlan, contenders, topUpLimit } from './economy.js'

// Free-play balances last for one session. No career injections, days or rest.
export function practiceBank(settings) {
  const bank=settings?.cap*100
  if (!Number.isSafeInteger(bank) || bank<=0) throw Error('缺少自由桌配置 / Invalid practice settings')
  return Object.fromEntries([hero,...practicePool].map(id=>[id,bank]))
}

function depth(d,plan,available,random) {
  const {buy,bb,cap,trial,depth}=d.settings
  if (d.paired || depth==='fixed' || (!depth && trial)) return Math.min(available,buy)
  const fraction=.28+.64*plan.depth+.16*random()
  return Math.min(cap,available,Math.max(bb,Math.round(fraction*cap/bb)*bb))
}

function planFor(d,id,roster,bank,form) {
  const {bb,cap}=d.settings
  return tablePlan(d.minds[id],bank,bb,roster.filter(p=>p && p!==id),form,cap)
}

export function openPractice(d,roster,random=Math.random) {
  d.wallet=practiceBank(d.settings)
  d.freeLedger={premiums:0,payouts:0,topUps:0}
  d.freeForm={}
  return roster.map((id,i)=>{
    const bank=d.wallet[id]
    const amount=i ? depth(d,planFor(d,id,roster,bank),bank,random) : d.settings.buy
    d.wallet[id]-=amount
    return amount
  })
}

export function continuePractice(d,ids,result,topUp,random=Math.random) {
  const {bb,buy,cap}=d.settings
  const roster=[...ids],stacks=result.seats.map(p=>p.end)
  const rejected=new Set(),wallet={...d.wallet},form={...d.freeForm}
  const minimum=Math.min(bb,buy)
  const move=(i,target)=>{
    const id=roster[i],delta=target-stacks[i]
    const limit=i===0?topUpLimit(cap,result):cap
    if (!Number.isSafeInteger(target)||target<0||target>limit||delta>wallet[id]||(target && delta<0))
      throw Error('本场可用余额不足，请重新开桌 / Insufficient session funds')
    wallet[id]-=delta
    stacks[i]=target
  }
  if (topUp) move(0,topUp)
  else if (!stacks[0]) move(0,Math.min(buy,wallet[hero]))
  if (!stacks[0]) return null
  for (let i=1;i<roster.length;i++) {
    const id=ids[i],bank=stacks[i]+wallet[id],last=result.seats[i].net
    form[id]={hands:(form[id]?.hands??0)+1,net:(form[id]?.net??0)+last,last,
      rivals:contenders(ids,result.pots??[],i)}
    const plan=planFor(d,id,ids,bank,form[id])
    if ((!d.paired && random()<plan.leave)||(!stacks[i] && bank<minimum)) {
      rejected.add(id)
      move(i,0)
      roster[i]=null
    } else if (!stacks[i] || (!d.paired && wallet[id]>0 && stacks[i]<cap*plan.threshold && random()<plan.refill)) {
      const target=depth(d,plan,bank,random)
      if (target>stacks[i]) move(i,target)
    }
  }
  for (let i=1;i<roster.length;i++) if (roster[i]===null) {
    const pool=practicePool.filter(id=>!roster.includes(id)&&!rejected.has(id)&&wallet[id]>=minimum)
    const id=pickOpponent(pool,d.minds,roster.filter(Boolean),null,bb,random)
    if (!id) return null
    roster[i]=id
    const plan=planFor(d,id,roster,wallet[id],form[id])
    move(i,depth(d,plan,wallet[id],random))
  }
  // Publish only a full table. A failed replacement cannot consume a top-up.
  d.freeLedger.topUps+=stacks[0]-result.seats[0].end
  d.wallet=wallet
  d.freeForm=form
  return {roster,stacks}
}

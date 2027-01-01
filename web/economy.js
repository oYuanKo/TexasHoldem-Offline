import { shuffle } from '../dist/src/cards.js'
import { affinity, ageMind, bankrupt } from './npc.js'

// Playtest values. The level and rest parameters are configurable.
export const tuning = Object.freeze({
  levels:[10,20,50,100,200], min:40, max:150,
  decay:.74, base:1, slope:1.5, cap:12,
})
export const floor = tuning.levels[0] * tuning.min
export const tableSizes = Object.freeze([9,12])
export const hero = 'p0'
export const cash = 10000
export const careerPool = Array.from({length:50},(_,i)=>'c'+(i+1))
export const practicePool = Array.from({length:15},(_,i)=>'p'+(i+1))
export function economy() {
  const accounts = Object.fromEntries([hero,...careerPool].map(id=>[id,{
    balance:cash, poker:0, injected:0, premiums:0, payouts:0, busts:0,
    injections:0, pressure:0, lastBust:0, returnDay:null, meetings:0,
  }]))
  return {day:1,done:0,relief:0,accounts,closed:null,entries:[],round:0,form:{},sitting:{},hands:0,lastSettled:0}
}
export const qualified = (a,bb) => !a.returnDay && a.balance >= bb*tuning.min
export const spending = (book,id) => book.accounts[id].balance - (book.sitting[id]||0)
const chips = x => Number.isSafeInteger(x) && x>=0

// Old books keep the exact same stakes and transfers. Added counters are
// derived from the already recorded fixed-size grants when absent.
export function checkBook(b,full=true) {
  let net=0, assets=0, expected=cash*(careerPool.length+1)
  if (![b.day,b.done,b.hands,b.relief,b.lastSettled].every(chips) || !b.day ||
      b.relief>b.day || b.hands>b.done || b.done>b.lastSettled || !Array.isArray(b.entries))
    throw Error('账本日期无效 / Invalid accounting period')
  for (const id of [hero,...careerPool]) {
    const a=b.accounts[id]
    const adjusted = a.poker+a.payouts-a.premiums
    if (![a.balance,a.premiums,a.payouts,a.injected,a.meetings,a.busts].every(chips) ||
      !Number.isSafeInteger(a.poker) || spending(b,id)<0 || a.injected%cash ||
      (a.injections!==undefined && a.injections*cash!==a.injected) ||
      !Number.isFinite(a.pressure) || a.pressure<0 || !chips(a.lastBust) || a.lastBust>b.day ||
      (a.returnDay!==null && (!chips(a.returnDay)||a.returnDay<=b.day||id===hero)) ||
      a.balance-cash-a.injected !== adjusted) throw Error('余额核对失败 / Ledger mismatch')
    net += a.poker
    assets += a.balance
    expected += a.injected+a.payouts-a.premiums
  }
  if (net !== 0 || assets!==expected || !Number.isSafeInteger(assets) || Object.keys(b.accounts).length!==51 ||
      Object.entries(b.sitting).some(([id,value])=>!Object.hasOwn(b.accounts,id)||!chips(value)))
    throw Error('账目不平 / Transfers do not balance')
  if (!full) return
  // Full journal reconciliation on load/day close. Do not walk a growing
  // history on every completed hand.
  const totals=Object.fromEntries(Object.keys(b.accounts).map(id=>[id,
    {meetings:0,injected:0,premiums:0,payouts:0}]))
  const grants=new Set(), running={}
  let number=0, sum=0, tableSize=9, seats=new Set(), insured=null, paid=false
  const invalid=()=>{throw Error('账本记录不一致 / Journal mismatch')}
  for (const e of b.entries) {
    const {day,id,type,amount}=e, a=totals[id]
    if (!Object.hasOwn(totals,id) || !chips(day) || !day || day>b.day || !Number.isSafeInteger(amount)) invalid()
    if (type==='poker') {
      if (e.number!==number) {
        if ((number && (seats.size!==tableSize || sum!==0 || (insured&&!paid))) || e.number!==number+1) invalid()
        insured=null
        paid=false
        number=e.number
        tableSize=e.tableSize??9
        if (!tableSizes.includes(tableSize)) invalid()
        seats=new Set()
      }
      if (seats.has(id)) invalid()
      seats.add(id)
      if (e.start!==undefined && (![e.start,e.end,e.grossPaid,e.returned,e.won].every(chips) ||
          e.end-e.start!==amount || e.won+e.returned-e.grossPaid!==amount)) invalid()
      running[id]=(running[id]??e.priorPoker??0)+amount
      sum+=amount
      a.meetings++
    } else if (type==='premium') {
      if (insured || amount>=0 || !seats.has(id) || e.number!==number) invalid()
      insured=id
      a.premiums-=amount
    } else if (type==='payout') {
      if (paid || insured!==id || amount<0 || e.number!==number) invalid()
      paid=true
      a.payouts+=amount
    } else if (['relief','return','recall'].includes(type)) {
      const key=id+'/'+(id===hero?day:e.bust)
      if ((id===hero)!==(type==='relief') || amount!==cash || grants.has(key)) invalid()
      grants.add(key)
      a.injected+=amount
    } else if (!['buy','topUp','leave','bust'].includes(type)) invalid()
  }
  if (number!==b.lastSettled || sum!==0 || (number && seats.size!==tableSize) || (insured&&!paid)) invalid()
  for (const [id,n] of Object.entries(running)) if (n!==b.accounts[id].poker) invalid()
  for (const [id,total] of Object.entries(totals))
    if (Object.keys(total).some(key=>total[key]!==b.accounts[id][key])) invalid()
}

function log(b,id,type,amount,extra={}) {
  b.entries.push({day:b.day,round:b.round??0,number:b.lastSettled,id,type,amount,...extra})
}
function move(b,id,amount) {
  if (!chips(amount) || amount>b.accounts[id].balance) throw Error('无效转账 / Invalid transfer')
  const diff=amount-(b.sitting[id]||0)
  if (diff) log(b,id,amount ? (b.sitting[id]?'topUp':'buy') : 'leave',diff)
  if (amount) b.sitting[id]=amount
  else delete b.sitting[id]
}
export function leaveTable(b) {
  for (const id of Object.keys(b.sitting)) move(b,id,0)
  b.hands=0
  b.form={}
}

function inject(b,id,type) {
  const a=b.accounts[id]
  a.balance+=cash
  a.injected+=cash
  a.injections=a.injected/cash
  log(b,id,type,cash,{number:b.lastSettled,balance:a.balance,scheduled:a.returnDay,bust:a.busts})
  a.returnDay=null
}
export function relief(b) {
  if (b.accounts[hero].balance>=floor || b.relief===b.day) throw Error('今天无法领取 / Relief unavailable')
  b.relief=b.day
  inject(b,hero,'relief')
}

export function replenish(b,tableSize=9) {
  const due = careerPool.filter(id=>b.accounts[id].returnDay)
  for (const id of due) if (b.accounts[id].returnDay<=b.day) inject(b,id,'return')
  const eligible=careerPool.filter(id=>qualified(b.accounts[id],tuning.levels[0])).length
  if (eligible>=tableSize-1) return
  const resting=shuffle(due.filter(id=>b.accounts[id].returnDay))
  resting.sort((x,y)=>b.accounts[x].returnDay-b.accounts[y].returnDay)
  for (const id of resting.slice(0,tableSize-1-eligible)) inject(b,id,'recall')
}

export function closeDay(b,minds,tableSize=9) {
  if (!b.done) throw Error('今天还未完成一手 / No completed hand today')
  leaveTable(b)
  b.closed={day:b.day,values:Object.fromEntries(Object.entries(b.accounts).map(([id,a])=>[id,
    {poker:a.poker,adjusted:a.balance-cash-a.injected}]))}
  b.day++
  b.done=0
  for (const m of Object.values(minds)) ageMind(m,1)
  replenish(b,tableSize)
  checkBook(b)
}

function bust(b,id,opponent,number,mind) {
  const a=b.accounts[id]
  a.busts++
  if (id!==hero) {
    a.pressure=a.pressure*tuning.decay**(b.day-a.lastBust)+1
    a.returnDay=b.day+Math.min(tuning.cap,Math.ceil(tuning.base+tuning.slope*a.pressure))
    bankrupt(mind,opponent,number)
  }
  a.lastBust=b.day
  log(b,id,'bust',0,{number,scheduled:a.returnDay,bust:a.busts})
}

export function settle(b,ids,result,minds,number) {
  const {insurance:policy,seats,pots=[]}=result
  if (!Number.isSafeInteger(number) || number!==b.lastSettled+1 ||
    !tableSizes.includes(ids.length) || ids[0]!==hero || new Set(ids).size!==ids.length || seats.length!==ids.length ||
    seats.reduce((sum,s)=>sum+s.net,0)!==0 || seats.some((s,i)=>s.start!==b.sitting[ids[i]] ||
    ![s.start,s.end,s.grossPaid,s.won,s.returned].every(chips) || !s.start || s.grossPaid>s.start || s.returned>s.grossPaid ||
    s.end!==s.start+s.net || s.net!==s.won+s.returned-s.grossPaid)) throw Error('结算不一致 / Invalid settlement')
  const winnings=Array(ids.length).fill(0)
  for (const p of pots) {
    if (!chips(p.amount) || p.awards.length!==ids.length || p.awards.some((n,i)=>!chips(n)||(n&&!p.eligible.includes(i))) ||
        p.awards.reduce((sum,x)=>sum+x,0)!==p.amount) throw Error('分池不一致 / Invalid pot')
    p.awards.forEach((amount,i)=>{winnings[i]+=amount})
  }
  if (seats.some((s,i)=>s.won!==winnings[i])) throw Error('获配不一致 / Invalid awards')
  if (policy && (!chips(policy.seat) || !seats[policy.seat] || !chips(policy.premium) || !chips(policy.payout) ||
      !chips(policy.cover) || !policy.premium || policy.premium>=policy.cover ||
      ![0,Math.floor(policy.cover/2),policy.cover].includes(policy.payout) ||
      policy.premium>spending(b,ids[policy.seat]) || pots.some(p=>p.runIndex===1)))
    throw Error('保费余额不足或保单无效 / Invalid policy')
  b.form??={}
  ids.forEach((id,i)=>{
    const a=b.accounts[id], s=seats[i]
    const form=b.form[id]??={hands:0,net:0}
    form.hands++
    form.net+=s.net
    form.last=s.net
    form.rivals=contenders(ids,pots,i)
    a.poker+=s.net
    a.balance+=s.net
    b.sitting[id]=s.end
    a.meetings++
    log(b,id,'poker',s.net,{number,...(i===0?{tableSize:ids.length}:{}),...(a.meetings===1?{priorPoker:a.poker-s.net}:{}),
      start:s.start,end:s.end,grossPaid:s.grossPaid,returned:s.returned,won:s.won})
    if (policy?.seat===i) {
      a.premiums+=policy.premium
      a.payouts+=policy.payout
      a.balance+=policy.payout-policy.premium
      log(b,id,'premium',-policy.premium,{number,cover:policy.cover})
      log(b,id,'payout',policy.payout,{number})
    }
    if (a.balance<floor) {
      move(b,id,0)
      // A side pot for which this seat was ineligible cannot supply its rival.
      const rivals=form.rivals.filter(other=>pots.some(p=>p.eligible.includes(i)&&p.awards[ids.indexOf(other)]>0))
      bust(b,id,rivals.length===1?rivals[0]:undefined,number,minds[id])
    }
  })
  b.lastSettled=number
  b.hands++
  b.done++
  if (b.accounts[hero].balance<floor) leaveTable(b)
  replenish(b,ids.length)
  checkBook(b,false)
}

export function contenders(ids,pots,i) {
  return ids.filter((_,j)=>i!==j && pots.some(p=>p.eligible.includes(i)&&p.eligible.includes(j)))
}

function weight(id,minds,others,b,bb) {
  const m=minds[id]
  const ties=others.reduce((n,who)=>n+affinity(m,who),0)/others.length
  const links=1+.6*affinity(m,hero)+.3*ties
  if (!b) return links
  const depth=b.accounts[id].balance/bb
  const desired=235-80*m.loose-50*m.risk+100*m.shock*(1-.5*m.aggression)
  return links*(.15+1/(1+Math.abs(Math.log2(depth/desired))))*(1+m.aggression*.25+.15*m.risk-.1*m.shock)
}
export function pickOpponent(pool,minds,others,b,bb,random=Math.random) {
  if (!pool.length) return null
  const weights=pool.map(id=>weight(id,minds,others,b,bb))
  let r=random()*weights.reduce((a,x)=>a+x,0)
  return pool.find((_,i)=>(r-=weights[i])<=0) || pool.at(-1)
}

// First two experience sessions have a crossover cohort (C45). The 15-person
// pool leaves four new opponents when two 12-seat tables are paired.
export function practiceSeats(minds,previous=[],opponent,trial=true,tableSize=9) {
  if (opponent && !practicePool.includes(opponent)) throw Error('无效对手 / Unknown player')
  const count=tableSize-1, deepLimit=Math.floor(count/2)
  const chosen=opponent?[opponent]:[]
  const pool=practicePool.filter(id=>id!==opponent && (!trial || !previous.includes(id)))
  const deep=id=>minds[id].deep
  if (trial && previous.length) {
    const familiar=shuffle(previous.filter(id=>id!==opponent))
    const keep=Math.max(4,count-pool.length)
    // Prefer familiar adaptive opponents while reserving room for those
    // who must join from the new cohort to make a full table.
    const incoming=Math.max(0,count-keep-pool.filter(id=>!deep(id)).length)
    const limit=Math.max(0,deepLimit-chosen.filter(deep).length-incoming)
    const adaptive=familiar.filter(deep)
    const order=[...adaptive.slice(0,limit),...familiar.filter(id=>!deep(id)),...adaptive.slice(limit)]
    chosen.push(...order.slice(0,keep-chosen.length))
  }
  while (chosen.length<count) {
    const n=chosen.filter(deep).length
    const left=pool.filter(id=>!chosen.includes(id))
    const balanced=trial?left.filter(id=>deep(id)?n<deepLimit:chosen.length-n<count-deepLimit):left
    const id=pickOpponent(balanced.length?balanced:left,minds,[hero,...chosen])
    if (!id) throw Error('无法匹配 / No full table')
    chosen.push(id)
  }
  return shuffle(chosen)
}

const unit=x=>Math.max(0,Math.min(1,x))

// T10–11. Inputs are the player's own funds and observations. A direct
// opponent counts more than the rest of the lineup; folded cards never enter.
export function tablePlan(m,bank,bb,others,form={},cap=tuning.max*bb) {
  const ties=list=>list.reduce((sum,id)=>sum+affinity(m,id),0)/Math.max(1,list.length)
  const rapport=.4*ties(others)+.6*ties(form.rivals??[])
  const pressure=1-unit(bank/(cap*2))
  const swing=Math.tanh((form.net??0)/cap)
  const last=Math.tanh((form.last??0)/(20*bb))
  const fatigue=unit((form.hands??0)/65)
  const tilt=(1-m.control)*(m.emotion+.45*last)
  const caution=m.shock*(1-.45*m.aggression)
  const drive=.15*m.aggression+.13*m.loose+.25*m.risk+.13*m.skill+
    .16*(1-pressure)+.07*swing+.1*tilt+.08*rapport-.24*caution
  return {
    depth:unit(drive),
    refill:unit(.13+.72*drive-.14*pressure-.1*fatigue),
    threshold:.32+.18*unit(drive),
    leave:Math.max(.001,.002+.003*m.loose+.009*caution+.006*pressure+.01*fatigue+
      .006*Math.abs(tilt)+.006*Math.abs(swing)+.004*Math.abs(last)-.006*rapport),
  }
}

function buyIn(b,id,bb,plan,random=Math.random) {
  const ratio=unit(plan.depth+.2*random())
  return Math.min(b.accounts[id].balance,bb*Math.round(tuning.min+(tuning.max-tuning.min)*ratio))
}

export function careerSeats(b,minds,bb,amount,opponent,tableSize=9) {
  if (!tuning.levels.includes(bb) || !Number.isSafeInteger(amount) || amount<bb*tuning.min ||
      amount>bb*tuning.max || amount>b.accounts[hero].balance) throw Error('买入超出范围 / Buy-in out of range')
  replenish(b,tableSize)
  const pool=careerPool.filter(id=>qualified(b.accounts[id],bb))
  if (opponent && !pool.includes(opponent)) throw Error('对手未满足入桌条件 / Opponent unavailable')
  if (pool.length<tableSize-1) throw Error('该级别对手不足，请选其他级别或桌型 / Not enough opponents at this level')
  const picked=opponent?[opponent]:[]
  while (picked.length<tableSize-1) picked.push(pickOpponent(pool.filter(id=>!picked.includes(id)),minds,[hero,...picked],b,bb))
  leaveTable(b)
  const ids=[hero,...shuffle(picked)]
  b.round=(b.round??0)+1
  move(b,hero,amount)
  for (const id of ids.slice(1)) {
    const plan=tablePlan(minds[id],b.accounts[id].balance,bb,ids.filter(other=>other!==id))
    move(b,id,buyIn(b,id,bb,plan))
  }
  return ids
}

// Both modes use the public settlement, before departures or replacements.
// The opening buy-in limit still controls new seats and practice bankrolls.
export function topUpLimit(base,result) {
  return result ? Math.max(base,...result.seats.slice(1).map(p=>p.end)) : base
}

export function refillTarget(stack,threshold,target,cap,available) {
  if (stack>=threshold) return stack
  return Math.max(stack,Math.min(stack+available,target,cap))
}

export function fundHero(b,bb,topUp,result) {
  const stack=b.sitting[hero]
  if (stack===undefined) throw Error('已离桌 / Not seated')
  if (topUp && (!Number.isSafeInteger(topUp) || topUp<=stack || topUp>topUpLimit(tuning.max*bb,result) ||
     (!stack && topUp<tuning.min*bb) || topUp>b.accounts[hero].balance))
    throw Error('补码超出范围 / Invalid top-up')
  const target=topUp || stack || Math.min(bb*100,b.accounts[hero].balance)
  if (!stack && target<bb*tuning.min) throw Error('无法续桌 / Insufficient buy-in')
  move(b,hero,target)
}

// Freeze departures and replacements with the completed hand, ahead of the
// next deal. A manual top-up cannot change who has already chosen to leave.
export function prepareCareer(b,minds,ids,bb,random=Math.random) {
  const stack=b.sitting[hero]
  if (stack===undefined || b.accounts[hero].balance<floor || (!stack&&!qualified(b.accounts[hero],bb))) {
    leaveTable(b)
    return null
  }
  const outgoing=[]
  ids.slice(1).forEach(id=>{
    if (!Object.hasOwn(b.sitting,id)) return // Forced departure. Recalled players can re-enter via matching.
    const a=b.accounts[id],m=minds[id],chips=b.sitting[id]||0
    const plan=tablePlan(m,a.balance,bb,ids.filter(other=>other!==id),b.form?.[id])
    if (a.returnDay || (!chips && !qualified(a,bb)) || random()<plan.leave) {
      move(b,id,0)
      outgoing.push(id)
    } else if (!chips || (chips<tuning.max*bb*plan.threshold && spending(b,id)>0 && random()<plan.refill)) {
      move(b,id,Math.max(chips,buyIn(b,id,bb,plan,random)))
    }
  })
  replenish(b,ids.length)
  const next=ids.map(id=>Object.hasOwn(b.sitting,id)?id:null)
  for (let i=1;i<next.length;i++) if (!next[i]) {
    const pool=careerPool.filter(id=>!next.includes(id)&&!outgoing.includes(id)&&qualified(b.accounts[id],bb))
    const pick=pickOpponent(pool,minds,next.filter(Boolean),b,bb,random)
    if (!pick) {leaveTable(b);return null}
    next[i]=pick
    const plan=tablePlan(minds[pick],b.accounts[pick].balance,bb,next.filter(id=>id && id!==pick),b.form?.[pick])
    move(b,pick,buyIn(b,pick,bb,plan,random))
  }
  return next
}

import { startHand, restore, scope } from '../dist/src/index.js'
import { shuffle, randomIndex } from '../dist/src/cards.js'
import { appendFrames } from './timeline.js'
import { specialChoice } from './special-choice.js'
import { practiceBank, openPractice, continuePractice } from './practice.js'
import { profileStats } from './preflop.js'
import { createMind, validMind, decide, observe, observeAfter, seedHistory, upgradeMind } from './npc.js'
import {
  careerPool, practicePool, economy, practiceSeats, careerSeats, prepareCareer, fundHero, leaveTable,
  settle, spending, relief, closeDay, checkBook, tuning, tableSizes, hero, floor, refillTarget, topUpLimit,
} from './economy.js'

export const practice = {tableSize:9,bb:100,buy:10000,cap:10000,trial:true,special:false,level:0}
export function key(slot,mode='free') {
  if (![1,2,3].includes(slot) || !['free','career'].includes(mode)) throw Error('无效存档 / Invalid slot')
  return 'texas:'+mode+':'+slot
}
function fresh(mode,level=0,ability) {
  const career=mode==='career'
  const pool=shuffle(career?careerPool:practicePool)
  const minds=Object.fromEntries(pool.map((id,i)=>[id,createMind(Math.random,career||i<7,level||undefined,ability)]))
  seedHistory(minds)
  return {version:3,mode,number:0,round:0,net:0,total:0,ev:0,history:[],notes:{},expressions:[],messages:[],
    traces:[],confidential:[],frames:[],minds,handsHere:0,trialRounds:0,trialHands:0,book:career?economy():null,settings:{...practice,level},last:[],recall:null}
}

function unpack(raw,saveId,mode) {
  try {
    const {snapshot,...d}=JSON.parse(raw)
    const pool=mode==='free'?practicePool:careerPool
    if (d.version===1 && mode==='free' && snapshot) {
      const old=d
      Object.assign(d,{version:3,mode,settings:{...practice},last:[],messages:[],frames:[],traces:[],book:null,
        total:old.history.reduce((n,h)=>n+h.view.result.seats[0].net,0),ev:null,recall:null,legacy:old.number})
      for (const m of Object.values(d.minds)) upgradeMind(m)
    }
    if (d.settings.tableSize===undefined) d.settings.tableSize=9
    if (d.version!==3 || d.mode!==mode || !tableSizes.includes(d.settings.tableSize) || ![d.number,d.round].every(n=>Number.isSafeInteger(n)&&n>=0)
       || d.round>d.number || !Number.isSafeInteger(d.net) || !Number.isSafeInteger(d.total) ||
       !pool.every(id=>validMind(d.minds[id])) || Object.keys(d.minds).length!==pool.length ||
       !d.expressions.every(e=>validExpression(e,d.settings.tableSize)) ||
       !d.history.every(h=>h.view.saveId===saveId && tableSizes.includes(h.view.result?.seats.length) &&
         h.view.seats.length===h.view.result.seats.length) ||
       !Object.entries(d.notes).every(([id,s])=>pool.includes(id)&&typeof s==='string') ||
       !!d.book!==(mode==='career')) throw Error()
    if (d.book) {
      checkBook(d.book)
      const playing=snapshot && snapshot.state.phase!=='completed'
      if (d.book.lastSettled!==d.number-(playing?1:0) || d.book.accounts[hero].poker!==d.total ||
          (snapshot && snapshot.opening.config.gameDay!==d.book.day) ||
          (playing && snapshot.opening.config.players.some(p=>p.stack!==d.book.sitting[p.playerId])))
        throw Error()
    }
    d.confidential??=[]
    if (d.favourites && !d.favourites.every(n=>Number.isSafeInteger(n)&&n>0&&n<=d.number)) throw Error()
    d.trialRounds??=d.settings.trial ? d.round : 0
    d.trialHands??=d.settings.trial ? d.number-(snapshot&&snapshot.state.phase!=='completed'?1:0) : 0
    d.handsHere??=0
    if (!d.book && snapshot) {
      d.wallet={...practiceBank(d.settings),...d.wallet}
      if (Object.values(d.wallet).some(n=>!Number.isSafeInteger(n)||n<0)) throw Error()
      d.freeLedger??={premiums:0,payouts:0,topUps:0}
    }
    if (d.refilled!==undefined && (!Number.isSafeInteger(d.refilled)||d.refilled<0)) throw Error()
    if (!snapshot) return {d,hand:null}
    const c=snapshot.opening.config
    if (c.saveId!==saveId || c.mode!==mode || c.handId!==String(d.number) || c.sessionId!==String(d.round) ||
        c.humanSeat!==0 || c.players.length!==d.settings.tableSize || c.players[0].playerId!==hero || !c.players.slice(1).every(p=>pool.includes(p.playerId)) ||
        c.bigBlind!==d.settings.bb || c.smallBlind!==c.bigBlind/2) throw Error()
    return {d,hand:restore(snapshot)}
  } catch {
    throw Error('存档校验失败，已保留原档。请切换存档。 / Invalid or incompatible save. Original retained.')
  }
}

function validExpression({phrase,mood,target},tableSize) {
  return (phrase!==null || mood!==null) && (phrase===null || (Number.isInteger(phrase)&&phrase>=0&&phrase<=7))
    && [null,'smile','wow','cool','frown'].includes(mood) && (target===null || (Number.isInteger(target)&&target>=1&&target<tableSize))
}

export function slotInfo(raw,id,mode) {
  if (raw===null) return null
  try {
    const {d,hand}=unpack(raw,id,mode)
    return {number:d.number,round:d.round,lobby:!hand,completed:!!hand?.result}
  } catch {return {error:true}}
}

// One returning opponent can greet the player. Their memory contains only
// cards already shown to the table. No cards from the new deal are consulted.
export function greeting(ids,minds,random) {
  let best=0,line
  for (const [seat,id] of ids.entries()) {
    if (!seat) continue
    const mind=minds[id],m=mind.memory[hero]
    if (!m?.hands) continue
    const score=.14*mind.show+.11*Math.abs(m.bond)+.1*(m.salience||0)-random()
    if (score<=best) continue
    best=score
    const e=m.anchor
    const cards=e?.cards?.join(' ')
    const friendly=m.bond>=0 && mind.emotion>-.3
    const [zh,en]=cards ?
      [`#${e.handId} 你亮的 ${cards}，我还记得。`,`I remember that ${cards} you showed in #${e.handId}.`] :
      e?.overtaken ? [`#${e.handId} 你反超那把，我可没忘。`,`I still remember your comeback in #${e.handId}.`] :
      friendly ? ['又同桌了，祝你好运！','Back at the same table. Good luck!'] :
        ['又见面了，再过两招？','You again. Another round?']
    line={seat,target:0,greeting:true,mood:friendly?'smile':'cool',zh,en,
      sourceHand:cards||e?.overtaken?e.handId:undefined}
  }
  return line
}

function summary(d) {
  const b=d.book
  if (!b) return null
  const me=b.accounts[hero]
  return {
    day:b.day,done:b.done,closed:b.closed,relief:b.relief===b.day,bankrupt:me.balance<floor,
    account:me,available:spending(b,hero),entries:b.entries.filter(e=>e.id===hero),
    players:Object.entries(b.accounts).map(([id,a])=>({id,assets:a.balance,meetings:a.meetings,resting:!!a.returnDay})),
  }
}

// Compare settlement to the next opening, before blinds and straddles. This
// also covers manual and automatic top-ups made between the two snapshots.
function seatChanges(previous,opening) {
  if (!previous || !opening) return []
  return opening.flatMap(({playerId,stack:after},seat)=>{
    const from=previous.seats[seat].playerId
    const before=previous.result.seats[seat].end
    if (from!==playerId) return [{seat,type:'replace',from,before,after,amount:after}]
    if (after<=before) return []
    return [{seat,type:before?'topUp':'rebuy',before,after,amount:after-before}]
  })
}

export function openSession(storage,slot=1,mode='free',options) {
  const saveId=key(slot,mode), career=mode==='career'
  let saved=storage.getItem(saveId)
  const load=()=>saved===null ? {d:fresh(mode,options?.level),hand:null} : unpack(saved,saveId,mode)
  let {d,hand}=load()
  let blocked,changes
  function bind() {
    const c=hand?.snapshot().opening.config
    const previous=d.history.find(h=>h.round===d.round && h.number===d.number-1)
    changes=seatChanges(previous?.view,c?.players)
    return c?.players.map(({playerId},seat)=>({playerId,...hand.bind({...scope(c),seat,playerId})})) ?? []
  }
  let players=bind()
  const ids=()=>players.map(p=>p.playerId)
  const talk=()=>[...d.expressions.map(e=>({...e,seat:0})),...d.messages].sort((a,b)=>a.revision-b.revision||b.seat-a.seat)
  const cues=()=>talk().filter(e=>!e.greeting)
  const available=()=>career?spending(d.book,hero):d.wallet?.[hero]
  function topUpRange() {
    if (!hand?.result || (career&&!Object.hasOwn(d.book.sitting,hero)) ||
        (d.settings.rotation && d.trialRounds===1 && d.trialHands===50)) return null
    const stack=hand.result.seats[0].end+(d.refilled||0)
    const limit=topUpLimit(d.settings.cap,hand.result)
    const min=career&&!stack ? tuning.min*d.settings.bb : stack+1
    return {stack,min,limit,max:Math.min(limit,stack+available())}
  }
  function automaticTarget() {
    const prefs=options?.preferences?.()
    const range=prefs?.refill && topUpRange()
    if (!range) return 0
    const bb=d.settings.bb
    const amount=refillTarget(range.stack,prefs.below*bb,prefs.target*bb,range.limit,available())
    return amount>=range.min ? amount : 0
  }
  function read() {
    const {number,round,net,total,history,notes,expressions,messages,recall}=d
    const {level,...settings}=d.settings
    const view=players[0]?.view()??null
    // The receipt and archived frame always show the settlement. A later
    // top-up changes only the live stack between hands.
    const refilled=view?.result ? d.refilled??0 : 0
    if (refilled) view.seats[0].stack+=refilled
    return {view,mode,refilled,favourites:[...(d.favourites??[])],topUp:topUpRange(),...structuredClone({number,round,net,total,changes,history,notes,expressions,messages,settings,
      book:summary(d),available:available(),
      freeLedger:d.freeLedger,handsHere:d.handsHere,trialRounds:d.trialRounds,trialHands:d.trialHands,
      recall:recall==='pending',closed:career&&!!view?.result&&!Object.keys(d.book.sitting).length})}
  }
  function archive() {
    const view=players[0].view()
    return {view,number:d.number,round:d.round,day:d.book?.day,date:d.date,changes,frames:d.frames,
      expressions:talk(),traces:d.traces,net:d.total,assets:d.lastAssets??d.book?.accounts[hero].balance,ev:d.ev,
      private:{snapshot:hand.snapshot(),confidential:d.confidential,minds:Object.fromEntries(ids().slice(1).map(id=>[id,d.minds[id]]))}}
  }
  function commit(saveRecord=false) {
    try {
      const raw=JSON.stringify({...d,snapshot:hand?.snapshot()??null})
      if (storage.getItem(saveId)!==saved) throw Error('其他窗口已更新存档 / Save changed in another window')
      if (saveRecord && hand?.result) storage.stage?.(archive())
      storage.setItem(saveId,raw)
      saved=raw
    } catch (err) {
      blocked=Error('进度未确认，请重载 / Save failed. Reload. '+err.message)
      throw blocked
    }
  }
  function capture() {
    appendFrames(d.frames,players[0].view(),talk().length)
  }
  function start(roster,amounts,previousButton) {
    delete d.roster
    d.refilled=0
    d.number++
    d.expressions=[]; d.messages=[]; d.traces=[]; d.confidential=[]; d.frames=[]
    d.date=new Date().toLocaleDateString('sv-SE')
    // Presentation speed and intervening reloads must never resample a decision.
    d.stream=randomIndex(2**32);d.chatStream=randomIndex(2**32)
    const {bb,special}=d.settings
    hand=startHand({
      saveId,mode,handId:String(d.number),sessionId:String(d.round),gameDay:d.book?.day,
      humanSeat:0,smallBlind:bb/2,bigBlind:bb,trackEV:true,...(special?{special:true}:{}),
      players:roster.map((playerId,i)=>({playerId,stack:amounts[i],
        ...(special?{reserve:career?spending(d.book,playerId):d.wallet[playerId]}:{})})),
    },previousButton)
    players=bind()
    if (!d.handsHere) {
      // Keep both decision and in-hand chat cursors intact.
      const cursor={seed:d.chatStream}
      const hello=greeting(roster,d.minds,()=>draw('seed',cursor))
      if (hello) d.messages.push({...hello,revision:players[0].view().revision})
    }
    capture()
    commit()
  }
  function enter(opts={}) {
    if (hand && !hand.result) throw Error('请先完成本手 / Finish this hand first')
    if (!d.number && opts.level) {
      const ability=opts.ability
      if (ability!==undefined && !(Number.isFinite(ability)&&ability>=0&&ability<=1))
        throw Error('对手能力值无效 / Invalid skill selection')
      if (ability!==undefined || opts.level!==d.settings.level)
        d={...fresh(mode,opts.level,ability),notes:d.notes}
    }
    const previous=hand?ids().slice(1):d.last
    const {bb,buy,opponent,trial,special}=opts
    const s={...d.settings}
    if (opts.tableSize!==undefined) s.tableSize=opts.tableSize
    if (!tableSizes.includes(s.tableSize)) throw Error('无效桌型 / Invalid table size')
    if (bb!==undefined) s.bb=bb
    if (buy!==undefined) s.buy=buy
    s.trial=!career && (trial??s.trial)
    s.special=!s.trial && (special??s.special)
    s.rotation=s.trial && (opts.rotation??s.rotation??false)
    s.depth=s.trial?'fixed':opts.depth==='fixed'&&!career?'fixed':'dynamic'
    s.cap=career ? tuning.max*s.bb : Math.max(s.buy,s.bb*100)
    if (!Number.isSafeInteger(s.bb) || s.bb%2 || s.bb<2 || s.bb>10000 ||
        !Number.isSafeInteger(s.buy)||s.buy<1||s.buy>1000*s.bb) throw Error('请检查盲注与带入 / Invalid stakes')
    let seats,stacks
    d.settings=s
    if (career) {
      seats=careerSeats(d.book,d.minds,s.bb,s.buy,opponent,s.tableSize)
      stacks=seats.map(id=>d.book.sitting[id])
    } else {
      const paired=s.trial && (d.trialRounds<2 || opts.rematch===true)
      d.paired=paired
      const prior=opts.rematch ? previous : paired&&d.trialRounds===1 ? d.firstTable??previous : []
      seats=[hero,...practiceSeats(d.minds,prior,opponent,paired,s.tableSize)]
      if (s.trial) {
        if (!d.trialRounds) d.firstTable=seats.slice(1)
        d.trialRounds++
      }
      stacks=openPractice(d,seats)
    }
    d.handsHere=0
    d.round++
    d.net=0
    start(seats,stacks)
  }
  function finish() {
    const view=players[0].view(),result=hand.result
    for (let i=1;i<players.length;i++) observe(players[i].view(),d.minds[players[i].playerId],i,cues())
    if (career) {
      settle(d.book,ids(),result,d.minds,d.number)
      d.roster=prepareCareer(d.book,d.minds,ids(),d.settings.bb,random)
      d.lastAssets=d.book.accounts[hero].balance
    }
    else if (result.insurance) {
      const x=result.insurance
      d.wallet[ids()[x.seat]]+=x.payout-x.premium
      if (!x.seat) {
        d.freeLedger.premiums+=x.premium
        d.freeLedger.payouts+=x.payout
      }
    }
    const mine=result.seats[0]
    d.net+=mine.net
    d.total+=mine.net
    if (d.ev!==null) {
      const forced=view.events.some(e=>e.type==='Reveal'&&e.forced)
      if (forced && mine.allInEV==null) d.ev=null
      else d.ev+=mine.allInEV??mine.net
    }
    d.history.unshift({number:d.number,round:d.round,view})
    if (d.history.length>30) d.history.pop()
    d.handsHere++
    if (d.settings.trial) d.trialHands++
    const goal=automaticTarget()
    if (goal) addChips(goal)
    if (d.settings.trial && d.trialHands===100 && d.trialRounds>=2 && d.recall===null) d.recall='pending'
  }
  function prepareCue(input,token) {
    const v=players[0].view()
    const expected=v.result?'end'+v.handId:v.legal?.kind==='betting'&&v.legal.promptId
    const {phrase=null,mood=null,target=null}=input
    const e={promptId:token,revision:v.revision,phrase,mood,target}
    if (!expected||token!==expected||!validExpression(e,players.length)||d.expressions.some(x=>x.promptId===token))
      throw Error('发言机会不可用 / Expression unavailable')
    return e
  }
  function play(seat,v,action,promptId,combo,decision) {
    const cue=combo?prepareCue(combo,promptId):null
    const cmd={...scope(v),seat,promptId,expectedRevision:v.legal?.expectedRevision,
      commandId:String(hand.snapshot().commands.length),action}
    const receipt=players[seat].submit(cmd)
    if (!receipt.ok || receipt.duplicate) throw Error('操作无效或已过期 / Invalid or expired action')
    if (cue) d.expressions.push(cue)
    const revision=players[0].view().revision
    if (decision?.expression) d.messages.push({...decision.expression,revision,seat})
    if (decision?.trace) {
      const log=action.type==='rit'||action.type==='insurance'?d.confidential:d.traces
      log.push({...decision.trace,seat,revision})
    }
    if (hand.result) finish()
    // Persist the first private vote without creating a duplicate replay frame.
    if (action.type!=='rit' || revision!==v.revision) capture()
    commit(true)
  }
  function draw(key,source=d) {
    let x=source[key]=(source[key]+0x6D2B79F5)>>>0
    x=Math.imul(x^(x>>>15),x|1)
    x^=x+Math.imul(x^(x>>>7),x|61)
    return ((x^(x>>>14))>>>0)/4294967296
  }
  const random=()=>draw('stream')
  // Prepare a seat's decision immediately. A separate cursor makes inspecting
  // a menu, pausing or rescheduling harmless until the decision is committed.
  let pending
  function prepare() {
    const seat=hand?.actor
    if (!seat || hand.result) return
    const v=players[seat].view(),q=v.legal
    if (pending?.id===q.promptId) return
    const cursor={stream:d.stream,chatStream:d.chatStream}
    const next=()=>draw('stream',cursor),chat=()=>draw('chatStream',cursor)
    const id=players[seat].playerId, m=d.minds[id]
    // Only this seat's own accepted plan and off-table funds are available.
    const previous=d.traces.findLast(t=>t.seat===seat && t.private?.plan)?.private.plan
    const reserve=career ? spending(d.book,id) : undefined
    const decision=['straddle','rit','insurance'].includes(q.kind)?
      specialChoice(v,m,next):decide(v,m,next,cues(),chat,{previous,reserve})
    pending={id:q.promptId,cursor,decision,seat,v}
  }
  function bot() {
    if (!hand?.actor) throw Error('当前没有待行动的对手 / No pending opponent')
    prepare()
    const {cursor,decision,seat,v,id}=pending
    pending=undefined
    Object.assign(d,cursor)
    play(seat,v,decision.action,id,null,decision)
  }
  // The browser acknowledges each command separately. In particular, the
  // first private vote and a reserved premium survive interruption of a runout.
  function automatic(skip=false) {
    if (blocked) throw blocked
    if (!hand || hand.result) return false
    const phase=hand.current?.kind
    if (skip) {
      const hero=players[0].view().seats[0]
      if (!hero.folded && !hero.allIn) throw Error('仍有待决操作 / Active player cannot skip')
    }
    if (phase==='runout') {
      if (!hand.runout().ok) throw Error('发牌中断 / Runout interrupted')
      if (hand.result) finish()
      capture()
      commit(true)
    } else if (hand.actor && (skip||phase==='rit'||phase==='insurance')) bot()
    else return false
    return true
  }
  function immediate() {
    if (!storage.durableSteps) while (automatic()) { /* synchronous host */ }
  }

  function leave() {
    if (!hand?.result) throw Error('手牌尚未结算 / Finish the hand first')
    d.last=ids().slice(1)
    if (career) leaveTable(d.book)
    delete d.roster
    hand=null
    players=bind()
    d.frames=[]; d.traces=[]; d.expressions=[]; d.messages=[]
  }
  function addChips(amount) {
    const range=topUpRange()
    if (!range || !Number.isSafeInteger(amount) || amount<range.min || amount>range.max)
      throw Error('补码超出范围 / Top-up unavailable')
    const {stack}=range
    if (career) fundHero(d.book,d.settings.bb,amount,hand.result)
    else {
      d.wallet[hero]-=amount-stack
      d.freeLedger.topUps+=amount-stack
    }
    d.refilled=(d.refilled||0)+amount-stack
  }
  function next({rematch=false,opponent,topUp=0,...opts}={}) {
    if (!hand?.result) throw Error('手牌尚未结算 / Finish the hand first')
    if (rematch || (d.settings.rotation && d.trialRounds===1 && d.trialHands===50))
      return enter({...opts,opponent,rematch:true})
    const {button,result}=players[0].view(),s=d.settings
    result.seats[0].end+=d.refilled||0
    if (topUp!==0 && (!Number.isSafeInteger(topUp)||topUp<=result.seats[0].end))
      throw Error('补码金额超出范围 / Invalid top-up')
    let roster=ids(),stacks
    if (career) {
      roster=d.roster===undefined?prepareCareer(d.book,d.minds,roster,s.bb,random):d.roster
      if (!roster) {leave();commit();return}
      fundHero(d.book,s.bb,topUp,result)
      stacks=roster.map(id=>d.book.sitting[id])
    } else {
      const next=continuePractice(d,roster,result,topUp,random)
      if (!next) {leave();commit();return}
      roster=next.roster
      stacks=next.stacks
    }
    start(roster,stacks,button)
  }
  function note(id,text) {
    if (!Object.hasOwn(d.minds,id)||typeof text!=='string'||text.length>1000) throw Error('无效备注 / Invalid note')
    if (text.trim()) d.notes[id]=text.trim()
    else delete d.notes[id]
    commit()
  }
  function restoreSaved() {
    pending=undefined
    ;({d,hand}=load())
    players=bind()
  }
  function update(fn) {
    return (...args)=>{
      if (blocked) throw blocked
      try {
        fn(...args)
        immediate()
        return read()
      } catch (err) {
        restoreSaved()
        throw err
      }
    }
  }
  if (saved===null) {
    // Viewing an empty dashboard must not recreate a deleted save.
    if (career&&!options) commit()
    else if (!options?.lobby) enter(options)
  } else if (JSON.parse(saved).version===1) {
    for (const h of d.history) storage.stage?.({...h,frames:[],expressions:[],traces:[]})
    d.stream=randomIndex(2**32);d.chatStream=randomIndex(2**32)
    if (hand && !hand.result) capture()
    commit(true)
  }
  immediate()
  async function review(number,developer=false) {
    const unavailable=()=>Error('牌谱不可访问 / Hand unavailable')
    if (!Number.isSafeInteger(number) || number<1 || number>d.number || typeof developer!=='boolean')
      throw unavailable()
    const record=await storage.record(number)
    const view=record?.view
    if (!view?.result || record.number!==number || view.handId!==String(number) ||
        view.saveId!==saveId || view.mode!==mode || view.phase!=='completed' ||
        (number===d.number&&hand&&!hand.result)) throw unavailable()
    const {private:internal,traces,...visible}=record
    // Migrated public-only records have no snapshot and remain locked.
    if (internal) {
      const snap=internal.snapshot
      const matches=c=>c?.saveId===saveId && c.mode===mode && c.handId===view.handId &&
        c.sessionId===String(record.round) && c.gameDay===record.day && c.humanSeat===0 &&
        tableSizes.includes(view.seats.length) && c.players?.length===view.seats.length &&
        c.players.every((p,i)=>p.playerId===view.seats[i]?.playerId)
      if (!matches(snap?.opening?.config) || !matches(snap?.state?.config) ||
          snap.state.phase!=='completed') throw unavailable()
    }
    const unlocked=!!internal && (developer||!career||record.day<d.book.day)
    const out={...visible,unlocked,developer,traces:[]}
    if (!unlocked) delete out.ev
    if (unlocked) {
      out.handEV=internal.snapshot.state.result?.seats[0].allInEV??null
      out.holes=internal.snapshot.state.seats.map(p=>p.hole)
      out.traces=traces.map(trace=>{
        if (!career||developer) return trace
        const {private:details,...safe}=trace
        return safe
      })
      if (developer) out.private=internal
      else if (!career) out.profiles=Object.fromEntries(Object.entries(internal.minds).map(([id,m])=>{
        const {memory,...profile}=m
        return [id,profile]
      }))
    }
    return structuredClone(out)
  }
  const legacyStats=new Map()
  return {
    profile:async()=>profileStats(await storage.index(),review,legacyStats),
    read,review,automatic,automaticTarget,prepare,index:async(developer=false)=>{
      const items=await storage.index()
      if (!career || developer===true) return items
      return items.map(item=>item.day<d.book.day?item:{...item,ev:null})
    },debug:()=>structuredClone({...d,snapshot:hand?.snapshot()}),
    next:update(next), enter:update(enter), note:update(note), step:update(bot),
    favourite:update(number=>{
      if (!Number.isSafeInteger(number)||number<1||number>d.number||
          (number===d.number&&hand&&!hand.result)) throw Error('手牌尚不可用 / Hand unavailable')
      const list=d.favourites??=[]
      if (list.includes(number)) d.favourites=list.filter(n=>n!==number)
      else list.push(number)
      commit()
    }),
    topUp:update(amount=>{addChips(amount);commit()}),
    leave:update(()=>{leave();commit()}),
    advanceDay:update(()=>{
      if (!career || (hand&&!hand.result)) throw Error('无法推进 / Cannot advance today')
      if (hand) leave()
      closeDay(d.book,d.minds,d.settings.tableSize)
      commit()
    }),
    relief:update(()=>{if (!career || (hand&&!hand.result)) throw Error('无法领取 / Unavailable');relief(d.book);commit()}),
    express:update((expression,token)=>{
      const e=prepareCue(expression,token)
      d.expressions.push(e)
      if (hand.result) for (let i=1;i<players.length;i++)
        observeAfter(players[i].view(),d.minds[players[i].playerId],i,{...e,seat:0})
      capture()
      commit(true)
    }),
    act:update((action,promptId,combo)=>play(0,players[0].view(),action,promptId,combo)),
    recall:update(text=>{
      if (d.recall!=='pending' || typeof text!=='string'||text.length>2000) throw Error('Invalid response')
      d.recall={text,number:d.number}
      commit()
    }),
    skip:update(()=>{
      const p=players[0].view().seats[0]
      if (!p.folded&&!p.allIn) throw Error('仅弃牌或全下后可跳过 / Cannot skip an active choice')
      while (automatic(true)) { /* stop at a human decision */ }
    }),
  }
}

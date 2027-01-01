import { dealMotion, actionMotion, reduced, runoutSteps } from './motion.js'
import { unlockSound, sound } from './sound.js'
import { actionDelay, tableClock } from './flow.js'
import { preferences } from './preferences.js'
import { openSession, key } from './session.js'
import { browserStore, loadSlots, deleteSlot } from './storage.js'
import { icon, name } from './art.js'
import { labels, renderTable, eventLog, escape } from './table.js'
import { nav, header, controls, flow, showAmount, chipInput, callPrice, presetValue, cue, tool, btn } from './controls.js'
import { lobby, updateSetup, applySetup } from './lobby.js'
import { panel } from './panels.js'
import { replay, archiveList } from './replay.js'

const $ = id=>document.getElementById(id)
const dialog=$('dialog')
const ui={paused:false,pre:null,raw:null,street:null,combo:null,draft:null}
let prefs=preferences(null), lang=labels(prefs), slot=1, mode='free'
const clock=tableClock()
let state,session,store,busy=false,developer=false,failed=false

function updatePrefs(patch) {
  prefs={...prefs,...patch}
  localStorage.setItem('texa:prefs',JSON.stringify(prefs))
}

async function openSlot(n,kind=mode) {
  const io=await browserStore(key(n,kind))
  let next
  try {
    next=openSession(io,n,kind,{lobby:true,preferences:()=>prefs})
    await io.flush()
  } catch (err) { io.close(); throw err }
  store?.close()
  store=io;session=next;slot=n;mode=kind
  localStorage.setItem('texa:slot',String(n))
  localStorage.setItem('texa:mode',mode)
  failed=false
  ui.noteDraft=null
  developer=false
  state=session.read()
  const paused=!prefs.manual && prefs.fold==='ask' && state.view?.seats[0].folded && !state.view.result
  Object.assign(ui,{paused,suspended:!!state.view&&!state.closed,freshStreet:false,pre:null,raw:null,street:null,combo:null,draft:null,priceChanged:false})
  close()
}

// Only a table action or an explicit resume can advance pending private
// decisions and runouts. Opening a save or editing notes just flushes writes.
async function publish(next,{advance=false,skip=false}={}) {
  try {
    await store.flush()
    let changed=false
    while (advance && session.automatic(skip)) {
      await store.flush()
      changed=true
    }
    state=changed?session.read():next
  } catch (e) {failed=true; throw e}
}
function unread(id,n) {
  const title=$(id+'-title')
  title.querySelector('[data-do=latest]')?.remove()
  if (n) title.insertAdjacentHTML('beforeend',btn('latest','↓ '+n,'unread',id))
  $(id).dataset.unread=n
}

function scroll(id,html,force) {
  const el=$(id)
  const pos=el.scrollTop
  const follow=force || el.scrollHeight-pos-el.clientHeight<8
  const count=el.querySelectorAll('.line,.message').length
  el.innerHTML=html
  el.scrollTop=follow ? el.scrollHeight : pos
  unread(id,follow?0:Number(el.dataset.unread||0)+Math.max(0,el.querySelectorAll('.line,.message').length-count))
}

for (const id of ['log','chat']) $(id).addEventListener('scroll',()=>{
  const el=$(id)
  if (el.scrollHeight-el.scrollTop-el.clientHeight<8) unread(id,0)
})

function refreshNav() {
  const sidebar=$('nav')
  const home=$('screen').classList.contains('home')
  const selected=ui.panel || (home?'lobby':'table')
  const signature=[mode,slot,prefs.en,developer,!!state.view&&!state.closed,state.recall].join(':')
  if (sidebar.dataset.key!==signature) {
    // A panel can refresh the sidebar before the first table render.
    const language=labels(prefs)
    sidebar.innerHTML=nav(language,state,slot,developer)
    sidebar.dataset.key=signature
    sidebar.setAttribute('aria-label',language.t('导航','Navigation'))
  }
  const number=sidebar.querySelector('[data-do=table] small')
  if (number) number.textContent='#'+state.number
  for (const el of sidebar.querySelectorAll('button')) {
    const on=el.dataset.do===selected
    if (on) el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  }
}

function render(status='',keepTimer=false) {
  if (!keepTimer) clock.cancel()
  if (!state) return
  const v=state.view
  lang=labels(prefs,v?.bigBlind??state.settings.bb)
  const {t}=lang
  document.documentElement.lang=prefs.en?'en':'zh-CN'
  $('table').setAttribute('aria-label',t('牌桌','Table'))
  if (!v||state.closed) ui.suspended=false
  $('screen').classList.toggle('opaque',prefs.opaque)
  $('screen').classList.toggle('reduced',prefs.reduced)
  $('screen').classList.toggle('home',!v||state.closed||ui.suspended)
  refreshNav()
  if (state.recall&&!ui.suspended) return promptRecall()
  if (!v || state.closed || ui.suspended) {
    for (const id of ['table','dock','head','flow','chat','log','chat-title','log-title']) $(id).replaceChildren()
    if (state.closed) status=state.book.bankrupt?
      t('本场已结束，余额低于最低买入。','Session closed. Balance below the minimum.'):
      t('本桌无法继续，已退回桌筹。请重新选择级别。','Table closed. Stacks returned. Choose a different level.')
    $('lobby').innerHTML=lobby(state,lang,prefs,status,ui.suspended)
    if (ui.suspended) return
    const fields=$('setup').elements
    const draft=ui.draft
    if (draft) {
      if (fields.trial) fields.trial.value=draft.trial
      fields.tableSize.value=draft.tableSize
      fields.bb.value=draft.bb
      updateSetup(state,lang,true)
      if (fields.level) {fields.level.value=draft.level;fields.ability.value=draft.ability}
      if (fields.depth) fields.depth.value=draft.depth
      fields.buy.value=draft.buy
      Object.assign($('setup').dataset,{buy:draft.buy,depth:draft.buyDepth})
      fields.opponent.value=draft.opponent
      $('advanced').open=draft.advanced
      $('rivalSearch').value=draft.search
      fields.special.checked=draft.special
    }
    updateSetup(state,lang)
    return
  }
  ui.draft=null
  $('lobby').replaceChildren()
  const changed=$('table').dataset.hand!==v.saveId+':'+v.handId
  $('table').dataset.hand=v.saveId+':'+v.handId
  $('head').innerHTML=header(state,lang,prefs)
  $('flow').setAttribute('aria-label',t('行动顺序','Action order'))
  $('flow').innerHTML=flow(v,lang,prefs,ui,willAutoDeal())
  $('autoNext').checked=prefs.auto
  $('autoLabel').innerHTML=t('自动下一手','Auto-deal')+(prefs.manual?'<small>'+t('逐步时暂停','Paused in step mode')+'</small>':'')
  const {table,chat}=renderTable(state,lang)
  $('table').innerHTML=table
  const count=state.changes?.length
  const changes=count?btn('changes',icon('chips')+count,'changes-link','',
    `title="${t('查看盲注前的筹码变动','Opening stack changes')}" aria-label="${t('筹码变动 ','Stack changes ')+count}"`):''
  $('log-title').innerHTML=icon('log')+t('行动记录','Action log')+'<div class="spacer"></div>'+changes+tool('stats','history',t('本手详情','Hand details'))
  $('chat-title').innerHTML=icon('chat')+t('牌桌聊天','Table talk')+'<div class="spacer"></div><span class="saved">'+icon('check')+t('已保存','Saved')+'</span>'
  const last=state.history[0]
  const summary=last && !v.result && last.round===state.round ?
    btn('review',t('上手回放','Previous')+' #'+last.number+' · '+lang.net(last.view.result.seats[0].net),'last-hand',last.number):''
  scroll('log',summary+eventLog(v,lang,state.changes),changed)
  scroll('chat',chat,changed)
  $('dock').innerHTML=controls(state,lang,prefs,ui)
  if ($('amount')) {
    const q=v.legal
    size(ui.raw??Math.min(q.maxTo,Math.max(q.minTo,v.street==='preflop'?3*v.bigBlind:presetValue(v,50))))
  }
  if (keepTimer) clock.refresh()
  else schedule()
}

function willAutoDeal() {
  const v=state.view
  return !!(v.result && prefs.auto && !prefs.manual && (rotateTable() || v.seats[0].stack || session.automaticTarget()))
}

function canRun() {
  return state?.view && !state.closed && !state.recall && !dialog.open && !failed &&
    !ui.dealing && !ui.suspended && !ui.paused && !prefs.manual
}
function schedule() {
  clock.cancel()
  if (!canRun()) return
  const game=session,v=state.view,hero=v.seats[0]
  const later=(fn,delay,tick)=>clock.start(delay,()=>{
    if (session===game && state.view===v && canRun()) safe(fn)
  },tick)
  if (v.result) {
    if (willAutoDeal()) later(()=>deal(),prefs.delay,seconds=>{
      const label=$('dealTimer')
      if (label) label.textContent=lang.t(seconds+' 秒后发牌','Dealing in '+seconds+'s')
    })
  } else if (v.actor>0) {
    const pace=hero.folded||hero.allIn?prefs.watch:prefs.pace
    game.prepare()
    later(()=>advance(game.step()),actionDelay(v,pace,ui.freshStreet))
  }
}

// The engine has already saved the hand. Keep the first action and its timer
// behind the deal, including a straddle that defers hole cards until later.
async function showDeal(previous,v) {
  if (v.hole.length) sound('deal',prefs.volume)
  if (reduced(prefs)) {
    render()
    if (v.legal) sound('turn',prefs.volume)
    return
  }
  const screen=$('screen')
  const first=state.handsHere===0
  const moving=previous && (!first||previous.handId===v.handId)
  ui.dealing=true
  screen.inert=true
  screen.classList.add('dealing')
  $('dock').dataset.deal=!first?lang.t('移交庄位…','Moving the button…'):
    v.hole.length?lang.t('正在发牌…','Dealing…'):lang.t('确定庄位…','Placing the button…')
  try {
    render()
    await dealMotion($('table'),first,moving?previous.button:null)
  } finally {
    screen.classList.remove('dealing')
    screen.inert=false
    ui.dealing=false
    $('flow').innerHTML=flow(v,lang,prefs,ui)
  }
  if (v.legal) sound('turn',prefs.volume)
  schedule()
}

async function showRunout(previous,steps) {
  const {t,streets}=lang
  const blocked=[$('nav'),$('head'),$('flow'),$('table'),document.querySelector('aside')]
  for (const el of blocked) el.inert=true
  const stop=new AbortController()
  const finish=()=>stop.abort()
  $('dock').innerHTML=`<div class="summary"><div class="decision"><b>${t('全下摊牌','All-in showdown')}</b><span id="runStage"></span></div>
    <div class="spacer"></div>${btn('finishRun',t('直接看结果','Show result')+icon('next'),'secondary')}</div>`
  const skip=$('dock').querySelector('[data-do=finishRun]')
  skip.addEventListener('click',event=>{event.stopPropagation();finish()},{once:true})
  const hidden=()=>{if (document.hidden) finish()}
  document.addEventListener('visibilitychange',hidden)
  try {
    for (const {view,run,delay} of steps) {
      if (stop.signal.aborted || reduced(prefs)) break
      const line=(view.board2?(run?'B · ':'A · '):'')+streets[view.street]
      $('runStage').textContent=line
      $('head').innerHTML=header({ ...state,view },lang,prefs)
      $('flow').innerHTML=`<div class="sequence acting"><small>${t('自动发牌','Running out')}</small><b>${line}</b></div>`
      const {table,chat}=renderTable({...state,view},lang)
      $('table').innerHTML=table
      scroll('log',eventLog(view,lang,state.changes))
      scroll('chat',chat)
      actionMotion($('table'),previous,view,prefs,lang.money)
      previous=view
      await new Promise(resolve=>{
        const wait=setTimeout(resolve,delay)
        stop.signal.onabort=()=>{clearTimeout(wait);resolve()}
      })
    }
    return stop.signal.aborted?null:previous
  } finally {
    document.removeEventListener('visibilitychange',hidden)
    for (const el of blocked) el.inert=false
  }
}

async function advance(next,skip=false) {
  const wasBroke=state?.book?.bankrupt
  const previous=state?.view
  await publish(next,{advance:true,skip})
  if (state.view!==previous) ui.raw=null
  const v=state.view
  if (!v) return render(lang.t('本桌已结束，剩余桌筹已退回。请重新选择级别。','Session closed. Stacks returned. Choose a new table.'))
  ui.freshStreet=previous?.handId===v.handId && previous.street!==v.street
  if (v.result || ui.street!==v.street || v.phase!=='betting') {ui.pre=null;ui.priceChanged=false}
  if (ui.pre && ui.pre!=='fold') {
    const price=callPrice(v)
    if (ui.pre!==(price?'call:'+price:'check')) {
      ui.pre=null
      ui.priceChanged=true
    }
  }
  if (v.legal && ui.pre) {
    const pre=ui.pre,q=v.legal
    ui.pre=null
    if (pre==='check'&&!q.owed) return play({type:'check'})
    if (pre==='fold'&&q.owed) return play({type:'fold'})
    if (pre==='call:'+q.callAmount&&q.callAmount&&q.callAmount<v.seats[0].stack) return play({type:'call'})
  }
  if (!v.result && (previous?.handId!==v.handId || (state.handsHere===0 && !previous.hole.length && v.hole.length))) {
    return showDeal(previous,v)
  }
  const instant=!prefs.manual && (v.seats[0].folded||v.seats[0].allIn?prefs.watch:prefs.pace)===0
  const steps=skip||instant||reduced(prefs)?[]:runoutSteps(previous,v)
  const before=steps.length?await showRunout(previous,steps):previous
  render()
  if (before && !skip && !state.closed && !state.recall) actionMotion($('table'),before,v,prefs,lang.money)
  if (!wasBroke && state.book?.bankrupt) pop(state.book.relief?'bank':'aid')
}
async function play(action) {
  const next=session.act(action,state.view.legal.promptId,ui.combo)
  ui.combo=null
  ui.pre=null
  ui.priceChanged=false
  if (!prefs.manual && action.type==='fold' && !next.view.result) {
    if (prefs.fold==='skip') return advance(next,true)
    ui.paused ||= prefs.fold==='ask'
  }
  return advance(next)
}

function rotateTable() {
  return state.settings.rotation && state.trialRounds===1 && state.trialHands===50
}
function deal(params={}) {
  if (rotateTable()) params={rematch:true,trial:true}
  if (!params.rematch && !params.topUp) {
    const topUp=session.automaticTarget()
    if (!state.view.seats[0].stack && !topUp) return pop('topup')
    params.topUp=topUp
  }
  ui.paused=false
  return advance(session.next(params))
}

const panes=new Set(['save','history','bank','group','note','settings','help','inspect','stats','tempo','pots','profile'])
function docked() {
  return dialog.parentElement===$('screen')
}
function setPane(kind='') {
  ui.panel=kind==='note'?'group':kind==='tempo'?'settings':kind
  $('shade').hidden=!kind
  for (const el of document.querySelectorAll('main,aside,#lobby')) el.inert=!!kind
  if (state) refreshNav()
}
function mount(kind,html,cls='') {
  clock.cancel()
  const pane=panes.has(kind)
  if (pane!==docked()) {
    dialog.close()
    const host=pane?$('screen'):document.body
    host.append(dialog)
  }
  setPane(pane?kind:'')
  dialog.className=cls
  dialog.innerHTML=html
  dialog.setAttribute('aria-label',dialog.querySelector('h2')?.textContent||lang.t('牌谱','History'))
  if (!dialog.open) {
    if (pane) dialog.show()
    else dialog.showModal()
  }
  dialog.scrollTop=0
}
function dismiss() {
  dialog.close()
  dialog.replaceChildren()
  dialog.className=''
  setPane()
}
async function showSaves(status='') {
  clock.cancel()
  ui.saves=await loadSlots(mode)
  pop('save',status)
}
function pop(kind,value='',items=[]) {
  mount(kind,panel(kind,value,{state,lang,prefs:{...prefs,developer},slot,mode,saves:ui.saves,items}))
  if (kind==='note' && ui.noteDraft?.id===value) {
    $('panel').elements.note.value=ui.noteDraft.text
    dialog.querySelector('.content').scrollTop=ui.noteDraft.scroll
    ui.noteDraft=null
  }
  if (kind==='topup') updateTopUp($('panel').elements.amount)
  if (kind==='say') {
    dialog.querySelector('[type=submit]').disabled=true
    const queue=dialog.querySelector('[data-do=queue]')
    if (queue) queue.disabled=true
    if (ui.combo) {
      const {mood,phrase,target}=ui.combo
      $('panel').elements.target.value=target??''
      for (const [key,value] of Object.entries({mood,phrase}))
        if (value!=null) dialog.querySelector(`[data-do="${key}"][data-value="${value}"]`)?.classList.add('chosen')
      for (const el of dialog.querySelectorAll('[type=submit],[data-do=queue]')) el.disabled=false
    }
    if (ui.combo) dialog.querySelector('footer').prepend(document.createRange().createContextualFragment(btn('unqueue',lang.t('取消预选','Clear queued'),'minor')))
  }
}
function hidePane() {
  dismiss()
  schedule()
}
function close() {
  dismiss()
  render()
}
function promptRecall() {
  const {t}=lang
  mount('recall',`<form id="panel" data-kind="recall"><div class="content"><h2>${t('你最想再跟谁同桌？还记得你们打过的哪一手？','Who would you most like to play again? Which hand do you remember?')}</h2>
    <p>${t('可以回答没有。回答仅保存在本机。','“Nobody” is fine. Your response stays on this device.')}</p>
    <textarea autocomplete="off" spellcheck="false" aria-label="${t('练习回答','Practice response')}" name="answer" rows="5" maxlength="2000"></textarea></div>
    <footer>${btn('declineRecall',t('跳过','Skip'),'secondary')}<button type="submit" class="primary">${t('保存回答','Save response')}</button></footer></form>`,'recall')
}

async function history(number,listState={},origin=null) {
  const source=$('panel')
  if (source?.dataset.kind==='note') {
    const id=source.dataset.value
    ui.noteDraft={id,text:source.elements.note.value,scroll:source.querySelector('.content').scrollTop}
    if (number) origin=id
  }
  mount('history','','review')
  const current=session,privileged=developer
  const recheck=async n=>{
    if (current!==session || !dialog.open || dialog.className!=='review') throw Error('Expired review')
    const result=await current.review(Number(n),privileged)
    if (current!==session || !dialog.open || dialog.className!=='review' || privileged!==developer) throw Error('Expired review')
    return result
  }
  const favourites=new Set(state.favourites)
  const toggleFavourite=async n=>{
    if (current!==session || !dialog.open || busy) return
    await safe(async()=>{
      await publish(current.favourite(Number(n)))
      if (state.favourites.includes(n)) favourites.add(n)
      else favourites.delete(n)
    })
  }
  const helpers={lang,mode,close:hidePane,recheck,developer,listState,favourites,toggleFavourite,
    open:n=>safe(()=>history(n,listState)),backLabel:origin?name(origin):undefined,
    back:()=>safe(async()=>origin?pop('note',origin,await current.index()):history(null,listState))}
  if (number) return replay(dialog,{...helpers,record:await recheck(number)})
  const funding=state.book?.entries.filter(e=>e.type==='relief')??[]
  return archiveList(dialog,{...helpers,items:await session.index(developer),funding,day:state.book?.day})
}
function inspect() {
  if (!developer) return
  const {t}=lang
  mount('inspect',`<div class="bar"><h2>${t('开发者视图','Developer')}</h2>${tool('close','close',t('关闭','Close'))}</div>
    <div class="content">${btn('dump',t('导出当前内部状态','Export snapshot'),'secondary')}<pre>${escape(JSON.stringify(session.debug(),null,2))}</pre></div>`)
}
function dump() {
  if (!developer) return
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(session.debug())],{type:'application/json'}))
  link.download=`texa-${slot}-${mode}-${state.number}.private.json`
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}

async function safe(fn) {
  if (busy) return
  busy=true
  try {await fn()} catch (err) {
    console.error(err)
    ui.paused=true
    pop('error',err.message)
  } finally {busy=false}
}
function size(raw,preset,editing=false) {
  for (const btn of $('dock').querySelectorAll('.quick button'))
    btn.setAttribute('aria-pressed',btn===preset)
  ui.raw=String(raw)
  showAmount(state.view,ui.raw,lang,prefs.bb,editing)
}
function expression(form) {
  const pick=k=>form.querySelector(`[data-do="${k}"].chosen`)?.dataset.value
  return {mood:pick('mood')||null,phrase:pick('phrase')==null?null:Number(pick('phrase')),target:Number(form.elements.target.value)||null}
}

async function click(key,val,button) {
  if (button.closest('#nav') && dialog.open && docked()) {
    if (ui.panel===key && !['tempo','note'].includes($('panel')?.dataset.kind)) return hidePane()
    if (key==='lobby'||key==='table') dismiss()
  }
  if (key==='reload') return location.reload()
  if (key==='slot') return openSlot(Number(val))
  if (key==='mode') return val===mode&&!dialog.open?undefined:openSlot(slot,val)
  if (key==='save') return showSaves()
  if (key==='deleteSlot') return pop('deleteSlot',val)
  if (key==='maxTopUp') {
    const input=$('panel').elements.amount
    input.value=input.max
    return updateTopUp(input)
  }
  if (key==='close') {
    if ($('panel')?.dataset.kind==='deleteSlot') return showSaves()
    if (!state || failed) return location.reload()
    if ($('panel')?.dataset.kind==='note') ui.noteDraft=null
    return docked()?hidePane():close()
  }
  if (!state || failed) return
  const v=state.view,q=v?.legal
  switch(key) {
    case 'lobby':
      if (ui.suspended||!v||state.closed) return
      ui.suspended=true
      ui.pre=null
      return render()
    case 'table':case 'resume':
      if (ui.suspended) {
        ui.suspended=false
        return advance(state)
      }
      return button.closest('#nav')?schedule():pop('stats')
    case 'profile':
      clock.cancel()
      return pop('profile','',await session.profile())
    case 'note':
      clock.cancel()
      return pop('note',val,await session.index())
    case 'tablePreset':case 'pickOpponent':
      applySetup(state,lang,key,val)
      return saveDraft()
    case 'invite': {
      if (v&&!state.closed) return
      const note=$('panel').elements.note.value
      await publish(session.note(val,note))
      ui.noteDraft=null
      close()
      applySetup(state,lang,'pickOpponent',val)
      return saveDraft()
    }
    case 'inspect': return inspect()
    case 'dump': return developer && pop('dump')
    case 'history': return history()
    case 'review': return history(val)
    case 'lang': updatePrefs({en:!prefs.en});return render()
    case 'bb':case 'chips':
      updatePrefs({bb:key==='bb'})
      return render('',true)
    case 'fullscreen': return document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
    case 'speed': {
      const manual=val==='manual'
      updatePrefs(manual?{manual}:{manual,pace:Number(val),watch:Number(val)})
      ui.pre=null
      return close()
    }
    case 'one':
      if (!(v.actor>0)||v.result) return
      ui.pre=null
      ui.paused=!prefs.manual
      return advance(session.step())
    case 'pause':
      ui.pre=null
      ui.paused=!ui.paused
      return render()
    case 'skip': {
      ui.paused=false
      return advance(state,true)
    }
    case 'queue': ui.combo=expression($('panel'));return close()
    case 'unqueue': ui.combo=null;return close()
    case 'declineRecall': await publish(session.recall(''));return close()
    case 'straddle':case 'rit': return play({type:key,accept:val==='1'})
    case 'decline':case 'cover': dialog.close();return play({type:'insurance',cover:Number(val)})
    case 'changes': $('log').scrollTop=0;return $('log').focus({preventScroll:true})
    case 'latest':$(val).scrollTop=$(val).scrollHeight;return unread(val,0)
    case 'pre':
      ui.priceChanged=false
      ui.street=v.street
      ui.pre=ui.pre===val?null:val
      $('dock').innerHTML=controls(state,lang,prefs,ui)
      return
    case 'fold':return q.foldNeedsConfirmation?pop('fold'):play({type:'fold'})
    case 'call':
      if (!q.owed) return play({type:'check'})
      return q.callAmount===v.seats[0].stack?pop('allin'):play({type:'call'})
    case 'raise': {
      const n=Number(ui.raw)
      if (n===q.maxTo) return pop('allin')
      return play(q.target?{type:'raise',raiseTo:n}:{type:'bet',betTo:n})
    }
    case 'show': return play({type:'show'})
    case 'reveal': return play({type:'reveal',mask:val})
    case 'size': return size(val==='-1'?q.maxTo:presetValue(v,Number(val)),button)
    case 'min': return size(q.minTo,button)
    case 'less':case 'more': {
      const n=Number(ui.raw)||q.minTo
      return size(Math.min(q.maxTo,Math.max(q.minTo,n+(key==='less'?-1:1)*v.smallBlind)))
    }
    case 'next': return deal()
    case 'phrase':case 'mood':
      for (const other of dialog.querySelectorAll(`[data-do="${key}"]`)) other.classList.toggle('chosen',button===other&&!button.classList.contains('chosen'))
      for (const submit of dialog.querySelectorAll('[type=submit],[data-do=queue]')) submit.disabled=!dialog.querySelector('.chosen')
      return
    default:return pop(key,val)
  }
}

async function submit(form) {
  const {kind,value}=form.dataset
  if (kind==='deleteSlot') {
    const n=Number(value)
    await deleteSlot(n,mode,ui.saves[n-1].generation)
    if (n===slot) {
      failed=true
      await openSlot(n)
    }
    return showSaves(lang.t('存档 '+n+' 已删除。','Slot '+n+' deleted.'))
  }
  const data=new FormData(form)
  const num=k=>Number(data.get(k))
  const enabled=k=>data.has(k)
  if (form.id==='setup') {
    ui.paused=false
    return advance(session.enter({bb:num('bb'),buy:num('buy'),level:num('level'),trial:['pair','rotation'].includes(data.get('trial')),
      tableSize:num('tableSize'),rotation:data.get('trial')==='rotation',
      ability:enabled('ability')?num('ability')/100:undefined,depth:data.get('depth'),
      opponent:data.get('opponent')||undefined,special:enabled('special')}))
  }
  if (kind==='settings') {
    if (num('target')<num('below')) {
      const input=form.elements.target
      input.setCustomValidity(lang.t('补码目标应不低于触发值','Target must be at least the trigger'))
      return input.reportValidity()
    }
    developer=enabled('developer')
    if (enabled('manual')!==prefs.manual) ui.pre=null
    updatePrefs({en:data.get('lang')==='en',manual:enabled('manual'),pace:num('pace'),watch:num('watch'),fold:data.get('fold'),
      volume:num('volume'),reduced:enabled('reduced'),opaque:enabled('opaque'),keys:enabled('keys'),auto:enabled('auto'),delay:num('delay'),presets:prefs.presets.map((_,i)=>num('p'+i)),
      refill:enabled('refill'),below:num('below'),target:num('target')})
    return close()
  }
  dialog.close()
  switch (kind) {
    case 'dump':dump();return inspect()
    case 'note':await publish(session.note(value,data.get('note')));ui.noteDraft=null;break
    case 'say':await publish(session.express(expression(form),cue(state.view)));ui.combo=null;break
    case 'day':ui.draft=null;await publish(session.advanceDay());break
    case 'aid':ui.draft=null;await publish(session.relief());break
    case 'rematch':return deal({rematch:true,trial:true,special:false})
    case 'leave':await publish(session.leave());break
    case 'recall':await publish(session.recall(data.get('answer')));break
    case 'topup':await publish(session.topUp(num('amount')));break
    case 'fold':case 'muck':return play({type:kind,confirmed:true})
    case 'allin':return play({type:'allIn'})
  }
  close()
}

$('shade').addEventListener('click',()=>safe(hidePane))
document.addEventListener('pointerdown',()=>unlockSound(prefs.volume),{passive:true})
document.addEventListener('click',e=>{
  const bubble=e.target.closest('[data-message]')
  if (bubble) {
    e.preventDefault()
    $('chat').querySelectorAll('.message')[Number(bubble.dataset.message)]?.scrollIntoView({block:'nearest'})
    return
  }
  const button=e.target.closest('[data-do]')
  if (!button || button.disabled || (dialog.open&&!dialog.contains(button)&&!(docked()&&button.closest('#nav')))) return
  e.preventDefault()
  safe(()=>click(button.dataset.do,button.dataset.value,button))
})
document.addEventListener('submit',e=>{
  if (!['panel','setup'].includes(e.target.id)) return
  e.preventDefault()
  safe(()=>submit(e.target))
})
dialog.addEventListener('cancel',e=>{
  e.preventDefault()
  if ($('panel')?.dataset.kind==='deleteSlot') return safe(()=>showSaves())
  if (state&&!busy&&!failed&&!state.recall) close()
})
function updateTopUp(input) {
  const valid=input.validity.valid
  const delta=input.valueAsNumber-state.topUp.stack
  $('topupDelta').textContent=valid?'+'+lang.money(delta):'—'
  input.form.querySelector('[type=submit]').disabled=!valid
}
dialog.addEventListener('input',({target})=>{
  if (target.name==='volume') {
    target.nextElementSibling.value=target.value+'%'
    target.style.setProperty('--fill',target.value+'%')
    unlockSound(target.valueAsNumber)
  } else if (target.form?.dataset.kind==='topup') updateTopUp(target)
  else target.form?.elements.target?.setCustomValidity?.('')
})
dialog.addEventListener('change',({target})=>{
  if (target.name==='volume') sound('chips',target.valueAsNumber)
})
function saveDraft() {
  const f=$('setup').elements
  ui.draft={tableSize:f.tableSize.value,bb:f.bb.value,trial:f.trial?.value,buy:f.buy.value,special:f.special.checked,
    depth:f.depth?.value,ability:f.ability?.value,buyDepth:$('setup').dataset.depth,
    opponent:f.opponent.value,level:f.level?.value,advanced:$('advanced').open,search:$('rivalSearch').value}
}
$('lobby').addEventListener('toggle',e=>{
  if (e.target.id==='advanced' && e.target.isConnected) {
    saveDraft()
    if (e.target.open) e.target.scrollIntoView({block:'nearest'})
  }
},true)
$('lobby').addEventListener('input',e=>{
  updateSetup(state,lang,['bb','trial'].includes(e.target.id))
  saveDraft()
})
$('dock').addEventListener('input',({target})=>{
  if (target.id==='amount-range') size(target.value)
  if (target.id==='amount') size(chipInput(target.value,prefs.bb?state.view.bigBlind:1),null,true)
})
// Keyboard shortcuts always use the current visible button and the same
// confirmation path as pointer input. Never carry a keystroke across prompts.
document.addEventListener('keydown',e=>{
  unlockSound(prefs.volume)
  if (e.target.closest('option')) return
  if (e.target.id==='rivalSearch' && e.key==='Enter' && !e.isComposing) {
    e.preventDefault()
    return $('rivalResults').querySelector('button:enabled')?.click()
  }
  if (e.key==='Escape' && $('runStage')) {
    e.preventDefault()
    return $('dock').querySelector('[data-do=finishRun]').click()
  }
  if (e.key==='Escape' && dialog.open && docked() && !busy) {
    e.preventDefault()
    return safe(hidePane)
  }
  if (!prefs.keys||dialog.open||busy||ui.suspended||failed||!state?.view||state.closed||
      e.repeat||e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||
      e.target.closest('input,select,textarea,[contenteditable]')) return
  const action=({KeyF:'fold',KeyC:'call',KeyR:'raise',KeyN:'next',KeyS:'skip',KeyT:'say'})[e.code]
  if (!action) return
  const target=$('dock').querySelector(`button[data-do="${action}"]:enabled`)
  if (target) {e.preventDefault();target.click()}
})
// This switch stays mounted across opponent actions. Changing it during a
// hand never rebuilds the bet editor or restarts the opponent's timer.
$('autoNext').addEventListener('change',({target})=>{
  updatePrefs({auto:target.checked})
  if (!busy && state.view?.result && !ui.suspended && !dialog.open) render()
})
document.addEventListener('visibilitychange',()=>{if (!document.hidden) clock.refresh()})
document.addEventListener('fullscreenchange',()=>{
  if ($('runStage')) return
  if (state?.view&&!state.closed&&!ui.suspended) $('head').innerHTML=header(state,lang,prefs)
  else if (state) render()
})
safe(async()=>{
  const raw=localStorage.getItem('texa:prefs')
  if (raw) updatePrefs(preferences(raw))
  mode=localStorage.getItem('texa:mode')==='career'?'career':'free'
  const savedSlot=Number(localStorage.getItem('texa:slot'))
  slot=[1,2,3].includes(savedSlot)?savedSlot:1
  await openSlot(slot,mode)
})

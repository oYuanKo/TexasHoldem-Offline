import { name, avatar, icon } from './art.js'
import { btn, tool, disabled, speedLabel } from './controls.js'
import { format, escape } from './table.js'
import { adaptive } from './flow.js'
import { cash, floor, tuning, practicePool, tableSizes } from './economy.js'

const option=(v,label,active,off=false)=>`<option value="${v}" ${v===active?'selected':''} ${disabled(off)}>${label}</option>`
const buyInDepths=career=>career?[tuning.min,100,150]:[100,150]
const lowest=tuning.levels[0]
const blinds=bb=>format(bb/2)+' / '+format(bb)

// A balance capped below the previous minimum is not a chosen stack depth.
export function careerBuyIn(bb,balance,depth=100) {
  if (balance<bb*tuning.min) return null
  const buy=Math.round(bb*depth)
  if (buy>=bb*tuning.min && buy<=Math.min(balance,bb*tuning.max)) return buy
  return bb*(balance>=100*bb?100:tuning.min)
}

function reliefInfo(b,t) {
  const amount=format(cash)
  if (b.relief) return t('今天已领取 '+amount+' 救济金，下个游戏日恢复额度。',
    'You claimed '+amount+' today. Relief resets next game day.')
  if (b.bankrupt) return t('保留现有筹码，领取后总资产为 '+format(b.account.balance+cash)+'。每游戏日限一次。',
    'Keep your chips for a new balance of '+format(b.account.balance+cash)+'. Once per game day.')
  return t('总资产低于 '+format(floor)+' 可领 '+amount+' 救济金，每游戏日一次。',
    'Below '+format(floor)+' in total assets, you can claim '+amount+' once per game day.')
}

function endDay(b,t,inHand=false) {
  const label=inHand?t('结束今天 · 需先完成本手','End day · Finish this hand'):
    b.done?t('结束今天','End day'):t('结束今天 · 需先完成一手','End day · Play a hand first')
  return btn('day',label,'secondary','',disabled(!b.done||inHand))
}

function claim(b,t) {
  return btn('aid',b.relief?t('今日已领取','Claimed today'):t('领取救济金','Claim relief')+' · '+format(cash),'primary','',disabled(b.relief))
}

function rivals(state,bb) {
  if (state.recall) return []
  const pool=state.book?state.book.players.filter(p=>p.id!=='p0'):practicePool.map(id=>({id}))
  return pool.map(p=>({...p,off:!!p.resting || p.assets<bb*tuning.min}))
    .sort((a,b)=>Number(a.off)-Number(b.off)||name(a.id).localeCompare(name(b.id),'en'))
}

function options(pool,t) {
  return option('',t('自然匹配','Random draw'))+pool.map(p=>{
    const reason=p.resting?t(' · 休息',' · Resting'):p.off?t(' · 资金不足',' · Short'):''
    return option(p.id,name(p.id)+reason,null,p.off)
  }).join('')
}

export function opponents(state,t,bb) {
  return options(rivals(state,bb),t)
}

function careerRecap({book,handsHere,number,round,net,recall},t) {
  if (!book || !handsHere || recall) return ''
  const familiar=book.players.filter(p=>p.id!=='p0'&&p.meetings)
    .sort((a,b)=>b.meetings-a.meetings).slice(0,3)
  const faces=familiar.map(({id,meetings})=>{
    const label=name(id)+t(' · 同桌 '+meetings+' 手',' · '+meetings+' hands together')
    return btn('note',avatar(id),'',id,`title="${label}" aria-label="${label}"`)
  }).join('')
  const score=`<b class="${net>0?'win':net<0?'loss':''}">${net>0?'+':''}${format(net)}</b>`
  return `<div class="career-recap">
    ${btn('review',icon('history')+t('最近一场 · 第 '+round+' 场','Last session · #'+round)+
      `<span>${format(handsHere)} ${t('手','hands')}</span>`+score+icon('chevron'),'',number,
      `title="${t('回放最后一手','Replay last hand')} #${number}"`)}
    ${faces?`<div>${t('熟悉的对手','Familiar faces')}${faces}</div>`:''}
  </div>`
}

// Static layered paper, independent of the live deck and unrevealed hole cards.
const heroCards=`<svg class="home-art" viewBox="0 0 510 430" aria-hidden="true">
  <defs>
    <linearGradient id="home-silver" x1="0" y1="0" x2=".75" y2="1">
      <stop stop-color="#f0f2f6"/><stop offset=".4" stop-color="#ced8e3"/><stop offset="1" stop-color="#97a7bb"/>
    </linearGradient>
    <linearGradient id="home-rose" x1="0" y1="0" x2=".68" y2="1">
      <stop stop-color="#f8efeb"/><stop offset=".47" stop-color="#e3d4d2"/><stop offset="1" stop-color="#baa3a6"/>
    </linearGradient>
    <linearGradient id="home-ink" x2=".45" y2="1">
      <stop stop-color="#a7b8ca"/><stop offset=".42" stop-color="#73869d"/><stop offset="1" stop-color="#45546a"/>
    </linearGradient>
    <linearGradient id="home-wine" x2=".45" y2="1">
      <stop stop-color="#c1929b"/><stop offset=".45" stop-color="#af7e8a"/><stop offset="1" stop-color="#835766"/>
    </linearGradient>
    <linearGradient id="home-gloss" x1=".12" y1="0" x2=".66" y2="1">
      <stop stop-color="#fff" stop-opacity=".75"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/>
      <stop offset=".81" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/>
    </linearGradient>
    <filter id="home-depth" x="-50%" y="-45%" width="220%" height="230%">
      <feDropShadow dx="6" dy="25" stdDeviation="15" flood-color="#08080b" flood-opacity=".42"/>
      <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#08080b" flood-opacity=".25"/>
    </filter>
    <path id="home-spade" d="M50 0C42 15 6 36 6 59 6 82 31 88 46 71 45 82 40 91 33 97H67C60 91 55 82 54 71 69 88 94 82 94 59 94 36 58 15 50 0Z"/>
    <path id="home-heart" d="M50 94C40 79 3 56 3 31 3 5 33 -5 50 20 67 -5 97 5 97 31 97 56 60 79 50 94Z"/>
    <rect id="home-paper" width="200" height="284" rx="17"/>
    <g id="home-edge">
      <use href="#home-paper" fill="url(#home-gloss)" stroke="white" stroke-opacity=".76" stroke-width="1.6"/>
      <rect x="7" y="7" width="186" height="270" rx="12" fill="none" stroke="currentColor" stroke-opacity=".22"/>
    </g>
    <g id="home-ace"><path fill-rule="evenodd" d="M13 42 23 16H28L38 42H33L31 36H20L18 42ZM21.5 32H29.5L25.5 21Z"/><use href="#home-spade" transform="translate(15 46) scale(.21)"/></g>
    <g id="home-king"><path d="M16 16H21V28L31 16H37L26 29 38 42H31L21 31V42H16Z"/><use href="#home-heart" transform="translate(15 46) scale(.21)"/></g>
  </defs>
  <g transform="translate(69 52) rotate(-13 100 142)" color="#435267" fill="currentColor">
    <use href="#home-paper" y="5" fill="#758395" filter="url(#home-depth)"/>
    <use href="#home-paper" fill="url(#home-silver)"/><use href="#home-edge"/>
    <use href="#home-ace"/><use href="#home-ace" transform="rotate(180 100 142)"/>
    <use href="#home-spade" transform="translate(37 82) scale(1.26)" fill="#f5f9ff" opacity=".55"/>
    <use href="#home-spade" transform="translate(37 80) scale(1.26)" fill="url(#home-ink)"/>
  </g>
  <g transform="translate(227 82) rotate(12 100 142)" color="#905d6a" fill="currentColor">
    <use href="#home-paper" y="5" fill="#997f85" filter="url(#home-depth)"/>
    <use href="#home-paper" fill="url(#home-rose)"/><use href="#home-edge"/>
    <use href="#home-king"/><use href="#home-king" transform="rotate(180 100 142)"/>
    <use href="#home-heart" transform="translate(37 85) scale(1.26)" fill="#fff5f1" opacity=".6"/>
    <use href="#home-heart" transform="translate(37 83) scale(1.26)" fill="url(#home-wine)"/>
  </g>
</svg>`

export function speedPicker(prefs,t) {
  const current=prefs.manual?'manual':prefs.pace===prefs.watch?String(prefs.pace):''
  const title=t('对战节奏','Game pace')
  const choices=[String(adaptive),'1000','2000','3000','manual'].map(value=>{
    const label=value==='manual'?t('逐步','Step'):speedLabel({pace:Number(value)},t)
    return btn('speed',label,current===value?'selected':'',value,`aria-pressed="${current===value}"`)
  })
  return `<div class="tabs speed-picker" role="group" aria-label="${title}">${choices.join('')}</div>`
}

function resumePanel(state,{t,streets}) {
  const {view:v,number,round,handsHere,net}=state
  const row=(label,value)=>`<div class="setting"><span>${label}</span><b>${value}</b></div>`
  const phase=v.result?t('手牌已结算','Settled'):v.phase==='straddle'?t('发牌前','Before the deal'):streets[v.street]
  const status=v.result?t('本手净额','Hand net'):t('底池','Pot')
  const mine=v.seats[0],q=v.legal
  const turn=v.actor>0 && !state.recall?name(v.seats[v.actor].playerId):''
  const note=v.result?t('本手已结算，可继续发牌或结束本场。','Hand settled. Continue or end the session.'):
    q?.kind==='betting'?t('轮到你行动','Your turn')+' · '+(q.owed?t('跟注 ','Call ')+format(q.callAmount):t('可以过牌','Check available')):
    q?t('轮到你行动，已保留原来的选项。','Your turn. Your choices are unchanged.'):
    turn?t('返回后轮到 '+turn+' 行动。',turn+' acts next when you resume.'):
    t('你的座位和本手进度已保留。','Your seat and hand have been saved.')
  return `<section class="resume-panel">
    <div class="setup-title"><h2>${t('第 '+round+' 场','Session '+round)} · #${number}</h2>
    <small>${icon('check')}${t('已保存','Saved')}</small></div>
    ${state.recall?'':`<div class="resume-faces">${v.seats.slice(1).map(({playerId:id})=>
      btn('note',avatar(id),'',id,`title="${name(id)}" aria-label="${name(id)}"`)).join('')}</div>`}
    ${row(t(v.seats.length+' 人桌 · 盲注',v.seats.length+' seats · Blinds'),v.smallBlind+' / '+v.bigBlind)}
    ${row(t('当前阶段','Stage'),phase)}
    ${row(t('剩余桌筹','Stack'),format(mine.stack))}
    ${row(status,format(v.result?.seats[0].net??v.pot))}
    ${row(t('本场已完成','Hands played'),handsHere)}
    ${row(t('本场净额','Session net'),format(net))}
    <div class="spacer"></div>
    <div class="pause-note">${icon('pause')}<div>
      <b>${t('已暂停，牌局不会自动推进','Paused until you resume')}</b>
      <p>${note}</p></div></div>
    ${btn('resume',t('返回牌桌','Resume table')+icon('right'),'primary')}
    ${v.result?btn('leave',t('结束本场','End session'),'secondary'):''}
  </section>`
}

export function lobby(state,lang,prefs,status,paused=false) {
  const {t}=lang
  const {book,settings:s,number,round,view,closed}=state
  const career=!!book,bb=number?s.bb:career?lowest:100
  const limit=career?Math.min(book.account.balance,tuning.max*bb):1000*bb
  const amount=Math.min(limit,number?s.buy:bb*100)
  const rotationAllowed=!career && !state.trialRounds && !number
  const rotation=rotationAllowed ? option('rotation',t('双场练习 · 2 × 50 手','Practice · 2 × 50 hands')):''
  const setting=(title,field)=>`<label>${title}${field}</label>`
  const menu=(id,opts)=>`<select id="${id}" name="${id}">${opts}</select>`
  const tabs=[['free',t('自由模式','Free play')],['career',t('生涯模式','Career')]]
    .map(([mode,label])=>btn('mode',label,state.mode===mode?'selected':'',mode,`aria-pressed="${state.mode===mode}"`)).join('')
  const line=career?t('第 '+book.day+' 天','Day '+book.day):t('无限注德州扑克','No-limit Hold’em')
  const banner=career?t('生涯模式','Career'):t('自由模式','Free play')
  const modeInfo=career?t('独立资金与排名，手动推进游戏日。','Build your bankroll and advance each day at your own pace.'):
    t('9 人或 12 人现金桌，随时开始或继续对局。','Start or resume a 9- or 12-seat cash game.')
  const active=career?rivals(state,bb).filter(p=>!p.off).length:practicePool.length
  const stats=career?[
    [t('当前资产','Bankroll'),format(book.account.balance)],
    [t('今日手数','Hands today'),book.done],[t('本级可用对手','Eligible rivals'),'<span id="eligibleCount">'+active+'</span>'],
  ]:[[t('已完成手数','Hands played'),number-(view&&!view.result?1:0)],[t('累计净额','Net winnings'),(state.total>0?'+':'')+format(state.total)],[t('场次','Sessions'),round]]
  const full=document.fullscreenElement
  const speed=prefs.manual?t('对手行动由你逐步推进。','Advance each opponent action manually.'):
    prefs.pace===adaptive && prefs.watch===adaptive?t('弃牌快过，加注和全下多停留。','Quick folds, longer pauses on raises and all-ins.'):
    prefs.watch===prefs.pace?t('对手每次行动间隔 ','Opponent actions every ')+speedLabel(prefs,t):
    t('对手行动 ','Play ')+speedLabel(prefs,t)+t(' · 旁观 ',' · Watch ')+speedLabel({...prefs,pace:prefs.watch},t)
  return `<div class="home-bar"><h1>${t('概览','Dashboard')}</h1>
      <div class="spacer"></div>
      <div class="tabs" role="group" aria-label="${t('模式','Mode')}">${tabs}</div>
      ${btn('lang',prefs.en?'简中':'EN','tool')}${tool('fullscreen',full?'exit':'full',full?t('退出全屏','Exit full screen'):t('全屏','Full screen'))}</div>
    <div class="home-grid">
      <section class="room">
        <div class="intro">${heroCards}
          <div class="eyebrow">${line}</div><h2>${banner}</h2>
          <p>${modeInfo}</p>
        </div>
        ${paused?'':careerRecap(state,t)}
        <div class="home-stats">${stats.map(([k,n])=>`<div><small>${k}</small><b>${n}</b></div>`).join('')}</div>
        <div class="pace-panel">
          <div><h3>${icon('tempo')}${t('对战节奏','Game pace')}</h3><small>${speed}</small></div>
          ${speedPicker(prefs,t)}
        </div>
        <section class="shortcuts">
          ${btn('history',icon('history')+t('牌谱与曲线','History & graphs')+icon('chevron'),'','',disabled(state.recall))}
          ${career?btn('bank',icon('bank')+t('资金与排行','Bank & ranks')+icon('chevron'),'','',disabled(state.recall)):btn('group',icon('group')+t('对手与备注','Opponents')+icon('chevron'),'','',disabled(state.recall))}
        </section>
      </section>
      ${paused?resumePanel(state,lang):`<form id="setup" data-bb="${bb}">
        <div class="setup-title"><h2>${t('开桌设置','Table setup')}</h2><small>${t('无抽水','No rake')}</small></div>
        <div class="setup-fields">
        <div class="setup-choice">
          <span id="sizeLabel">${t('桌型','Table size')}</span>
          <div id="tableSize" role="radiogroup" aria-labelledby="sizeLabel">
            ${tableSizes.map(n=>`<label><input type="radio" name="tableSize" value="${n}" ${n===s.tableSize?'checked':''}><span>${t(n+' 人桌',n+' seats')}</span></label>`).join('')}
          </div>
        </div>
        ${career?'':setting(t('牌局类型','Game'),menu('trial',option('pair',t('普通桌','Standard'),s.trial?'pair':'custom')+rotation+option('custom',t('自选桌','Custom'),s.trial?'pair':'custom')))}
        ${setting(t('盲注','Blinds'),menu('bb',(career?tuning.levels:[2,10,20,50,100,200,500]).map(x=>option(x,blinds(x),bb)).join('')))}
        <div class="setup-choice">
          <span id="buyLabel">${t('快捷买入','Buy-in presets')}</span>
          <div class="buy-presets" role="group" aria-labelledby="buyLabel">
            ${buyInDepths(career).map(depth=>btn('tablePreset',depth+' BB','',depth)).join('')}
          </div>
        </div>
        ${setting(t('买入筹码','Buy-in'),`<input required id="buy" name="buy" type="number" value="${amount}" min="${career?bb*tuning.min:bb}" max="${limit}" aria-describedby="rangeHint">`)}
        <p id="rangeHint" role="status"></p>
        <details id="advanced">
          <summary>${icon('settings')}<b>${t('对手与特殊规则','Opponents & rules')}</b><span id="setupSummary"></span>${icon('chevron')}</summary>
          <div class="advanced-fields">
            ${number?'':setting(t('初始对手水平','Initial skill'),menu('level',t(['混合','入门','进阶','高手'],['Mixed','Beginner','Intermediate','Expert']).map((s,i)=>option(i,s)).join('')))}
            ${number?'':`<div id="skillBox" hidden>${setting(t('等级内能力','Skill within tier'),`<span class="ability"><input aria-label="${t('等级内能力','Skill within tier')}" type="range" name="ability" min="0" max="100" value="50"><output id="skillValue"></output></span>`)}</div>`}
            ${career?'':`<div id="depthBox">${setting(t('对手买入','Rival stacks'),menu('depth',option('dynamic',t('动态深度','Variable'),s.trial?'dynamic':s.depth)+option('fixed',t('与我相同','Match mine'),!s.trial?s.depth:'')))}</div>`}
            <div id="targetBox">
              ${setting(t('指定对手','One opponent'),menu('opponent',opponents(state,t,bb)))}
              <input type="search" id="rivalSearch" maxlength="80" autocomplete="off" aria-label="${t('查找对手','Find player')}" placeholder="${t('搜索名字或私人备注','Search names or private notes')}" aria-controls="rivalResults">
              <div id="rivalResults"></div>
            </div>
            <div id="rulesBox">${setting(t('活盲、双板与保险','Straddle, RIT & insurance'),`<input name="special" type="checkbox" ${s.special||(!number&&career)?'checked':''}>`)}</div>
            ${career?'':`<div id="chooseCustom"><p>${t('自选桌可指定对手、调整买入深度或开启特殊规则。','Choose opponents, edit rival stacks or enable special rules at a custom table.')}</p>
              ${btn('tablePreset',t('切换自选桌','Use custom table')+icon('right'),'minor','custom')}</div>`}
          </div>
        </details>
        <div class="rule-line" id="conditions"></div>
        ${career?`<p id="remaining">${t('买入后桌外可用','Available after buy-in')}<b></b></p>
          <p id="reliefNote" hidden>${reliefInfo(book,t)}</p>`:''}
        <p class="notice" id="setupHint">${state.recall?'':escape(status||'')}</p>
        ${closed&&!state.recall?`<div class="last-session">${btn('review',t('上手回放','Replay')+' #'+number,'minor',number)}
          ${state.expressions.some(e=>e.promptId==='end'+view.handId)?'':btn('say',t('手后发言','Table talk'),'minor')}</div>`:''}
        </div>
        <div id="deal-guide" hidden>
          <h3>${t('顺时针行动','Clockwise action')}</h3>
          <p>${t('翻牌前，从大盲左侧开始。翻牌、转牌和河牌发出后，从庄家左侧第一位能行动的玩家开始。','Preflop action starts left of the big blind. On the flop, turn and river, the first eligible player left of the dealer acts first.')}</p>
        </div>
        <p id="opponentHint" role="status"></p>
        <div class="setup-actions">
        ${career && !book.bankrupt ? btn('tablePreset',t('切换至 ','Switch to ')+blinds(lowest)+
          t(' · 买入 ',' · Buy-in ')+format(careerBuyIn(lowest,book.account.balance))+icon('right'),'primary','lower','hidden'):''}
        ${book?.bankrupt ? claim(book,t):
          `<button class="primary" type="submit">${t('入座发牌','Sit & deal')}${icon('right')}</button>`}
        ${career?endDay(book,t):''}
        </div>
      </form>`}
    </div>`
}

function showMatches(f,state,t,pool) {
  const input=f.querySelector('#rivalSearch'),query=input.value.trim().toLowerCase()
  const results=f.querySelector('#rivalResults')
  const current=f.elements.opponent.value
  const key=JSON.stringify([query,current,f.elements.bb.value])
  if (key===results.dataset.key) return
  results.dataset.key=key
  const exact=pool.find(p=>name(p.id).toLowerCase()===query)
  const hits=exact?[exact]:pool.filter(p=>query?(name(p.id)+' '+(state.notes[p.id]||'')).toLowerCase().includes(query)
    :!p.off && (p.meetings || state.notes[p.id]))
  if (!query) hits.sort((a,b)=>(b.meetings||0)-(a.meetings||0))
  const top=hits.slice(0,query?6:3)
  const more=query && top.length<hits.length
  results.innerHTML=top.map(({id,off,resting,meetings})=>{
    const hint=resting?t('休息','Resting'):off?t('资金不足','Short'):state.notes[id]||
      (meetings?t('同桌 '+meetings+' 手',meetings+' hands'):t('指定','Choose'))
    return btn('pickOpponent',avatar(id)+`<span>${name(id)}<small>${escape(hint)}</small></span>`,'',id,
      `aria-pressed="${current===id}" ${disabled(off)}`)
  }).join('')+(more?`<p>${t('找到 '+hits.length+' 人，输入更多字缩小范围。',hits.length+' matches. Type more to narrow the list.')}</p>`:
    query&&!hits.length?`<p>${t('没找到匹配的对手。','No matching players.')}</p>`:'')
  if (query && document.activeElement===input) results.scrollIntoView({block:'nearest'})
}

export function applySetup(state,lang,key,value) {
  const f=document.getElementById('setup'),el=f.elements
  const pick=key==='pickOpponent'
  if (pick || value==='custom') {
    if (el.trial && (!pick || state.trialRounds<2)) el.trial.value='custom'
    if (pick) el.opponent.value=value
    f.querySelector('#advanced').open=true
    f.querySelector('#rivalSearch').value=''
  } else if (value==='lower') {
    el.bb.value=lowest
    f.dataset.depth=100
    updateSetup(state,lang,true)
    return el.buy.focus()
  } else if (value==='limit') {
    el.buy.value=el.buy.valueAsNumber>Number(el.buy.max)?el.buy.max:el.buy.min
  } else {
    f.dataset.depth=value
    el.buy.value=Number(value)*Number(el.bb.value)
  }
  updateSetup(state,lang)
  if (pick || value==='custom') el.opponent.focus()
  if (value==='limit') el.buy.focus()
}

export function updateSetup(state,{t},reset=false) {
  const f=document.getElementById('setup'),el=f.elements,bb=Number(el.bb.value)
  const trial=['pair','rotation'].includes(el.trial?.value),b=state.book
  const lo=b?bb*tuning.min:bb,hi=b?Math.min(b.account.balance,tuning.max*bb):1000*bb
  const pool=rivals(state,bb),available=pool.filter(p=>!p.off).length
  el.buy.min=lo;el.buy.max=hi
  // Keep the selected depth across blind changes, including temporary rounding to whole chips.
  if (reset && Number(f.dataset.bb)!==bb) {
    const previous=Number(f.dataset.bb)
    const depth=Number(f.dataset.depth)||el.buy.valueAsNumber/previous
    if (b && b.account.balance<previous*tuning.min && hi>=lo) {
      el.buy.value=careerBuyIn(bb,b.account.balance,depth)
      f.dataset.depth=el.buy.valueAsNumber/bb
    } else if (Number.isSafeInteger(el.buy.valueAsNumber)) {
      el.buy.value=Math.round(bb*depth)
      f.dataset.depth=depth
    }
    const chosen=el.opponent.value
    el.opponent.innerHTML=options(pool,t)
    el.opponent.value=chosen
  } else if (el.buy.value!==f.dataset.buy) f.dataset.depth=el.buy.valueAsNumber/bb
  f.dataset.buy=el.buy.value
  f.dataset.bb=bb
  if (b) document.getElementById('eligibleCount').textContent=available
  const depth=Number(f.dataset.depth)
  for (const button of f.querySelectorAll('.buy-presets button')) {
    const target=Number(button.dataset.value)
    button.disabled=target*bb>hi || target*bb<lo
    button.setAttribute('aria-pressed',!button.disabled && target===depth)
  }
  if (el.level) {
    const fixed=Number(el.level.value)>0
    f.querySelector('#skillBox').hidden=!fixed
    el.ability.disabled=!fixed
    f.querySelector('#skillValue').textContent=el.ability.value+'%'
  }
  if (el.depth) {
    f.querySelector('#depthBox').hidden=trial
    f.querySelector('#chooseCustom').hidden=!trial
    el.depth.disabled=trial
  }
  const manual=!trial || state.trialRounds>1
  f.querySelector('#deal-guide').hidden=!trial
  f.querySelector('#rulesBox').hidden=trial
  f.querySelector('#targetBox').hidden=!manual
  el.opponent.disabled=!manual
  el.special.disabled=trial
  const target=pool.find(p=>p.id===el.opponent.value)
  const blocked=manual && target?.off
  if (manual) showMatches(f,state,t,pool)
  const notice=f.querySelector('#opponentHint')
  notice.classList.toggle('invalid',!!blocked)
  notice.innerHTML=blocked?
    name(target.id)+t(' 无法在本级入座。换盲注或',' is ineligible. Change stakes or ')+btn('pickOpponent',t('改为自然匹配','use random draw'),'minor'):
    target&&!manual?t('本桌自动匹配。切回自选桌可继续指定 ','Automatic draw. Switch to Custom to keep ')+name(target.id)+t('。','.'):''
  f.querySelector('#setupSummary').textContent=[
    el.level?.selectedOptions[0]?.text,manual&&target?name(target.id):'',
    !trial&&el.special.checked?t('特殊规则已开','Extras on'):''
  ].filter(Boolean).join(' · ') || t('自然匹配','Random draw')
  const message=el.trial?.value==='rotation'?
    t('第 50 手结算后，继续时按相同盲注和买入另开一桌。','After hand 50, the next deal starts a new table at the same stakes.'):trial?t('标准单板 · 固定买入','Single board · Fixed buy-in'):el.special.checked?
    t('UTG 可付 2 BB 活盲。双人全下后可协商发两次或按条件投保。','UTG may post 2 BB. Heads-up all-ins can run twice or qualify for insurance.'):
    t('标准单板 · 无活盲和保险','Single board · No straddle or insurance')
  f.querySelector('#conditions').textContent=message
  const needed=Number(el.tableSize.value)-1
  const short=b&&available<needed
  const invalid=!el.buy.validity.valid
  const submit=f.querySelector('[type=submit]')
  if (b) {
    f.querySelector('#remaining').hidden=hi<lo
    f.querySelector('#remaining b').textContent=invalid?'—':format(b.account.balance-el.buy.valueAsNumber)
    f.querySelector('#reliefNote').hidden=hi>=lo
    if (submit) {
      const lower=f.querySelector('[data-value="lower"]')
      const eligible=hi<lo?pool.filter(p=>!p.resting && p.assets>=floor):[]
      submit.hidden=eligible.length>=needed && (!target || eligible.includes(target))
      lower.hidden=!submit.hidden
    }
  }
  if (submit) submit.disabled=invalid || hi<lo || short || blocked
  if (reset) f.querySelector('#setupHint').textContent=''
  const hint=f.querySelector('#rangeHint')
  hint.classList.toggle('invalid',!!(invalid||short||hi<lo))
  el.buy.setAttribute('aria-invalid',invalid)
  const range=format(lo)+' – '+format(hi)
  if (b?.bankrupt) {
    hint.textContent=b.relief?t('今日救济已领取，请先结束今天。','Relief claimed. End the day first.'):
      t('总资产低于最低买入 '+format(floor)+'，可领取救济金。','Below the '+format(floor)+' minimum. Claim relief to play.')
  } else if (hi<lo) {
    hint.textContent=t('本桌最低买入 '+format(lo)+'，还差 '+format(lo-hi)+'。','Minimum buy-in '+format(lo)+'. You are '+format(lo-hi)+' short.')+
      (short && !submit.hidden?t(' 请降低盲注或调整桌型。',' Try lower blinds or fewer seats.'):'')
  } else if (short) {
    hint.textContent=t('本级可用对手 '+available+' / '+needed+' 人，请调整盲注或桌型。',
      available+' of '+needed+' eligible rivals. Change the blinds or table size.')
  } else if (invalid) {
    const action=el.buy.valueAsNumber>hi?t('买入上限','Use max'):t('最低买入','Use min')
    hint.innerHTML=t('买入范围（整数）','Buy-in range ')+range+' '+btn('tablePreset',action,'minor','limit')
  } else {
    const custom=buyInDepths(b).includes(depth)?'':'  ·  '+format(el.buy.valueAsNumber/bb)+' BB'
    hint.textContent=t('可带入 ','Range ')+range+custom
  }
}

export function bank(state,{t}) {
  if (state.recall) return ''
  const b=state.book,a=b.account
  const lines=t({buy:'买入',leave:'退桌',topUp:'补码',poker:'扑克净额',premium:'保费',payout:'保险赔付',relief:'救济',bust:'破产'},
    {buy:'Buy-in',leave:'Cash out',topUp:'Top-up',poker:'Poker',premium:'Premium',payout:'Insurance',relief:'Relief',bust:'Bankrupt'})
  const ranks=(field,title)=>{
    if (field!=='assets'&&!b.closed) return `<details><summary>${title}</summary><p>${t('暂无已结束的游戏日','No closed days yet')}</p></details>`
    const values=b.players.map(p=>({id:p.id,n:field==='assets'?p.assets:b.closed.values[p.id][field]})).sort((x,y)=>y.n-x.n)
    return `<details><summary>${title} <small>${field==='assets'?t('实时','Live'):t('截至第 ','As of day ')+b.closed.day+t(' 天','')}</small></summary>
     ${values.map(({id,n},i)=>`<div class="rank ${id==='p0'?'mine':''}"><span>${values.findIndex(x=>x.n===n)+1}</span>${name(id)}<b>${format(n)}</b></div>`).join('')}</details>`
  }
  const info=[
    [t('桌外可用','Available'),b.available],[t('扑克净额','Poker net'),a.poker],
    [t('保险支出','Premiums'),a.premiums],[t('保险赔付','Payouts'),a.payouts],
    [t('累计救济','Relief'),a.injected],[t('领取次数','Claims'),a.injected/cash],
    [t('破产次数','Bankruptcies'),a.busts],[t('综合收益','Adjusted'),a.balance-cash-a.injected],
  ]
  return `<div class="bank-summary"><small>${t('总资产','Assets')}</small><h2>${format(a.balance)}</h2>
    ${info.map(([k,n])=>`<span>${k}<b>${format(n)}</b></span>`).join('')}</div>
    <p>${reliefInfo(b,t)}</p>
    <div class="bank-actions">${b.bankrupt?claim(b,t):''}${endDay(b,t,state.view&&!state.view.result)}</div>
    <div class="bank-lists">${ranks('assets',t('总资产榜','Assets'))}${ranks('poker',t('扑克净盈亏榜','Net winnings'))}
      ${ranks('adjusted',t('综合净收益榜','Adjusted profit'))}
      <details><summary>${t('资金流水 · 含内部转账','Ledger · Includes internal transfers')}</summary>
        ${b.entries.slice().reverse().map(e=>`<div class="rank"><small>D${e.day} ${e.number?'#'+e.number:''}</small>
          ${lines[e.type]}<b>${format(['leave','buy','topUp'].includes(e.type)?-e.amount:e.amount)}</b></div>`).join('')}</details>
    </div>`
}

import { icon, mark, name, avatar } from './art.js'
import { adaptive, order, actionText } from './flow.js'
import { format, winners } from './table.js'

export const btn = (action, label, cls='', value='', extra='') =>
  `<button type="button" data-do="${action}" data-value="${value}" class="${cls}" ${extra}>${label}</button>`
export const tool = (action, symbol, title) =>
  btn(action,icon(symbol),'tool','',`title="${title}" aria-label="${title}"`)
export const disabled = yes => yes ? 'disabled' : ''
export const cue = v => v.result ? 'end' + v.handId : v.legal?.kind === 'betting' && v.legal.promptId

export function nav({t},state,slot,developer) {
  const seated=state.view&&!state.closed
  const link=(id,label,extra='',off=false)=>btn(id,icon(id)+'<span>'+label+'</span>'+extra,'','',`aria-label="${label}" title="${label}" ${disabled(off)}`)
  return `<div class="brand">${mark}<b>Texa</b></div>
    <div class="nav-section">${t('游戏','Game')}</div>
    ${link('lobby',t('概览','Dashboard'))}
    ${link('table',t('牌桌','Table'),seated?'<small>#'+state.number+'</small>':'',!seated)}
    <div class="nav-section">${t('资料','Library')}</div>
    ${link('history',t('牌谱','History'),'',state.recall)}${link('group',t('对手','Players'),'',state.recall)}${link('save',t('存档','Saves'))}
    ${state.book?link('bank',t('资产','Assets')):''}
    <div class="spacer"></div>
    ${developer?btn('inspect','DEV','dev'):''}
    ${link('help',t('帮助','Help'))}${link('settings',t('设置','Settings'))}
    <button type="button" data-do="profile" class="account" aria-label="${t('个人资料','My profile')}" title="${t('个人资料','My profile')}">
      ${avatar('p0')}<span><b>${name('p0')}</b><small>${t('存档 ','Slot ')}${slot}</small></span>${icon('chevron')}</button>`
}

export const speedLabel=(prefs,t)=>prefs.manual?t('逐步','Step by step'):
  prefs.pace===adaptive?t('分档','Adaptive'):prefs.pace===0?t('即时','Instant'):prefs.pace/1000+t(' 秒',' s')

export function header({view:v,number,round,book}, {t}, prefs) {
  const full=document.fullscreenElement
  const hero=v.seats[0]
  const live=v.seats.filter(p=>!p.folded&&!p.mucked).length
  const pace=!v.result && (hero.folded||hero.allIn)?prefs.watch:prefs.pace
  return `<h1>${book?t('生涯桌','Career'):t('自由桌','Free play')}</h1>
    <span class="stakes">${icon('chips')}${v.smallBlind} / ${v.bigBlind}</span>
    ${v.result?'':`<span class="in-play">${icon('group')}${t(live+' 人在局',live+' in hand')}</span>`}
    <div class="hand-no">${book?t('第 '+book.day+' 天 · ','Day '+book.day+' · '):''}${t('第 '+round+' 场','Session '+round)} <b>#${String(number).padStart(4,'0')}</b></div>
    <div class="spacer"></div>
    ${btn('tempo',icon('tempo')+speedLabel({...prefs,pace},t),'minor','',`title="${t('对战节奏','Game pace')}"`)}
    <span class="unit">${btn('chips',t('筹码','Chips'),!prefs.bb?'on':'')}${btn('bb','BB',prefs.bb?'on':'')}</span>
    ${tool('fullscreen',full?'exit':'full',full?t('退出全屏','Exit full screen'):t('全屏','Full screen'))}`
}

export function flow(view,lang,prefs,ui,autoDeal=false) {
  const {t,streets}=lang
  const {seat,last,queue}=order(view)
  const who=i=>i===0?t('你','You'):name(view.seats[i].playerId)
  if (ui.dealing) {
    const roles=[t('庄家','Dealer'),t('小盲','Small blind'),t('大盲','Big blind')]
    return `<div class="deal-roles">${roles.map((role,i)=>
      `<span>${role} <b>${who((view.button+i)%view.seats.length)}</b></span>`).join('')}</div>`
  }
  const after=queue.slice(1)
  const nextDeal=!autoDeal?t('查看结算','Review payout'):ui.paused?t('已暂停','Paused'):
    `<span id="dealTimer" role="timer" aria-live="off"></span>`
  const next=view.result?nextDeal:after.length?after.slice(0,3).map(who).join('  ›  ')+(after.length>3?' …':''):
    view.phase==='betting'?t('当前为本轮末位','Last to act'):''
  const phases={rit:t('发牌次数','Runouts'),showdown:t('摊牌','Showdown'),straddle:t('活盲','Straddle'),
    insurance:t('保险','Insurance'),uncontested:t('亮牌','Reveal'),completed:t('结算','Settlement')}
  const stage=phases[view.phase]??streets[view.street]
  const section=(label,body,cls='')=>`<div class="sequence ${cls}"><small>${label}</small><b>${body}</b></div>`
  const detail=last?who(last.seat)+' '+actionText(last,lang):'—'
  const hasBot=seat>0 && !view.result
  const active=view.result?t('本手结束','Hand over'):seat===0?t('轮到你','Your turn'):hasBot?who(seat):'—'
  const step=btn('one',icon('step')+t('下一步','Step'),'minor','',disabled(!hasBot))
  const toggle=btn('pause',ui.paused?icon('play')+t('继续','Resume'):icon('pause')+t('暂停','Pause'),'minor','',disabled(!hasBot&&!ui.paused&&!autoDeal))
  return `<div class="sequence-group" aria-live="polite" aria-atomic="true">
     ${section(t('刚刚','Last action'),detail,'previous')}
     ${icon('chevron')}
     ${section(stage+' · '+t('当前','Now'),active,'acting')}
     ${icon('chevron')}
     ${section(t('接下来','Up next'),next||'—','following')}
    </div>
    ${!view.result||autoDeal?`<div class="pace-actions">${prefs.manual?'':toggle}${view.result?'':step}</div>`:''}`
}

// The remaining order is conditional. A raise can reopen action.
function turnQueue(view,t) {
  const {queue}=order(view)
  if (queue.length<2) return `<span class="dim">${t('点击上方「下一步」继续','Select Step above to continue')}</span>`
  const players=queue.map((seat,i)=>{
    const id=view.seats[seat].playerId
    const label=seat===0?t('你','You'):name(id)
    return `<li class="${!i?'now':seat===0?'self':''}">${avatar(id)}<span>${label}</span></li>`
  })
  return `<div class="order-strip"><span>${t('本轮顺序','Action order')}<small>${t('加注后更新','Updates on a raise')}</small></span><ol>${players.join('')}</ol></div>`
}

export function presetValue(v, percent) {
  const q = v.legal
  return Math.max(q.minTo, Math.round(q.target + (v.pot + q.owed) * percent / 100))
}

// A short big blind still establishes the full opening price.
export function callPrice(v) {
  const target=Math.max(v.street==='preflop'?v.bigBlind:0,...v.seats.map(p=>p.streetPaid))
  return target-v.seats[0].streetPaid
}

// Only whole chips are legal. Convert decimal BB as integers, with no rounding.
export function chipInput(text,bb) {
  if (!/^\d+(\.\d{0,6})?$/.test(text) || (bb===1 && text.includes('.'))) return ''
  const [units,part='']=text.split('.')
  const numerator=Number(units+part)*bb
  const n=numerator/10**part.length
  return Number.isSafeInteger(numerator)&&Number.isInteger(n)?String(n):''
}

export function controls(state, lang, prefs, ui) {
  const { t, money, moves, net } = lang
  const { view:v, expressions } = state
  const q = v.legal, hero = v.seats[0]
  const used = expressions.some(e => e.promptId === cue(v))
  const compose = !cue(v) ? '' : btn('say',icon('smile')+(ui.combo?t('随行动发送','Queued'):t(used?'已发言':'表情',used?'Sent':'Chat')),'say','',disabled(used))
  const title = (msg, desc='') => `<div class="decision"><b>${msg}</b><span>${desc}</span></div>`
  const summary = (left, right) => `<div class="summary">${left}${compose}<div class="spacer"></div>${right}</div>`
  if (v.result) {
    const result = v.result.seats[0].net
    const head = `${t('本手净额','Hand net')} <strong class="${result<0?'loss':'win'}">${net(result)}</strong>`
    const rotating=state.settings.rotation && state.trialRounds===1 && state.trialHands===50
    const next = rotating?t('进入第二场','Next session'):hero.stack ? (prefs.auto&&!prefs.manual&&!ui.paused?t('立即继续','Deal now'):t('下一手','Next hand')) : t('重新买入','Rebuy')
    const insurance=v.result.insurance
    const detail=(state.refilled?`<span>${t('已补码 ','Top-up ')}+${money(state.refilled)}</span>`:'')+
      (insurance?`<span>${t('保险净额 ','Insurance ')}${net(insurance.payout-insurance.premium)}</span>`:'')+
      btn('stats',t('结算详情','Payout'),'minor')+btn('review',t('复盘','Replay'),'minor',state.number)
    const exit=btn('leave',t('离桌','Leave'),'secondary')
    const canAdd=state.topUp && state.topUp.min<=state.topUp.max
    const enough=rotating || hero.stack || canAdd
    const topUp=!rotating && hero.stack ? btn('topup',t('补码','Top up'),'secondary','',canAdd?'':
      `disabled title="${state.available?t('已达本手补码上限','Already at the limit'):t('桌外余额不足','No funds available')}"`) : ''
    const change=!rotating && state.settings.trial && state.trialRounds===1 && state.trialHands===50
      ? btn('rematch',t('另开一桌','New table'),'secondary') : ''
    return `<div class="result-head"><b>${winners(v,lang)}</b>${detail}</div>` +
      summary(title(head,t('本场累计 ','Session ')+net(state.net)),
        change + exit + (state.closed ? btn('bank',t('查看资产','Assets'),'primary') :
        topUp +
        (enough ? btn('next',next+icon('right'),'primary') : btn('leave',t('余额不足 · 回概览','Short · Dashboard'),'primary'))))
  }
  if (q?.kind==='straddle') return summary(title(t('枪口位活盲','UTG straddle'),
    t('发牌前投入 ','Post before the deal ')+money(q.amount)+' · 2 BB'),
    btn('straddle',t('跳过','Pass'),'secondary','0')+btn('straddle',t('支付活盲','Straddle'),'primary','1'))
  if (q?.kind==='rit') return summary(title(t('是否发两次？','Run it twice?'),
    t('仅双方同意时分两板结算。','Both players must agree.')),
    btn('rit',t('发一次','Once'),'secondary','0')+btn('rit',t('发两次','Twice'),'primary','1'))
  if (q?.kind==='insurance') return summary(title(t('全下保险','All-in insurance'),
    t('净投入 ','Invested ')+format(q.invested)+t(' · 桌外 ',' · Reserve ')+format(q.balance)),
    btn('decline',t('不投保','Decline'),'secondary')+btn('policy',t('查看保额与保费','Insurance options'),'primary'))
  if (q?.kind === 'showdown') {
    return summary(title(t('轮到你摊牌','Showdown'),t('盖牌会放弃仍在争夺的底池','Mucking surrenders contested pots')),
      btn('muck',t('盖牌','Muck'),'secondary')+btn('show',t('亮出两张','Show both'),'primary'))
  }
  if (q?.kind === 'uncontested') {
    return summary(title(t('其他人都弃牌了','Everyone folded'),t('你赢得 ','You won ')+money(v.pot)),
      q.masks.map((mask,i) => btn('reveal',t(['不亮','亮左牌','亮右牌','亮两张'],['Hide','Left','Right','Both'])[i],
        i?'secondary':'primary',mask)).join(''))
  }
  if (!q) {
    const actor = name(v.seats[v.actor]?.playerId||'p0')
    const watching = hero.folded || hero.allIn
    const price=callPrice(v)
    const pre=(key,label,amount='')=>btn('pre',
      '<span>'+(key===ui.pre?icon('check'):'')+label+'</span>'+(amount?'<strong>'+amount+'</strong>':''),
      key===ui.pre?'chosen':'secondary',key,`aria-pressed="${key===ui.pre}"`)
    const stepping=prefs.manual || ui.paused
    const who=t('等待 ','Waiting for ')+actor
    const titleText=stepping?(prefs.manual?t('逐步','Step mode'):t('已暂停','Paused'))+' · '+actor:who
    if (watching||stepping||v.phase!=='betting') {
      return summary(title(titleText,hero.folded?t('你已弃牌','You folded'):
        hero.allIn?t('你已全下','You’re all-in'):t('本轮已投 ','This street ')+money(hero.streetPaid)),
        watching?btn('skip',t('跳过本手','Skip hand')+icon('next'),'primary'):stepping?turnQueue(v,t):'')
    }
    const allIn=price>=hero.stack
    const follow=allIn?`<span class="confirm-later">${t('全下跟注','Call all-in')} ${money(hero.stack)}<small>${t('轮到你时确认','Confirm on turn')}</small></span>`:
      price?pre('call:'+price,moves.call,money(price)):pre('check',moves.check)
    const hint=ui.priceChanged?t('金额已变，预选已取消','Price changed · selection cleared'):
      ui.pre?t('再点一次取消','Select again to cancel'):t('仅在本轮生效','This street only')
    return `<div class="turn"><b>${t('预选','Preselect')}</b><span class="${ui.priceChanged?'warning':''}">${hint}</span></div>
      <div class="play-row"><div class="actions preactions">${pre('fold',t('有注则弃','Fold to bet'))}${follow}</div>
        <div class="decision"><b>${who}</b><span>${t('本轮已投 ','This street ')+money(hero.streetPaid)}</span></div></div>`
  }

  const main = q.owed ? q.callAmount===hero.stack?t('全下跟注','Call all-in'):moves.call : moves.check
  const what = q.target ? t('加注至','Raise to') : moves.bet
  const sizing = q.minTo !== null
  const presets = prefs.presets.map(pct => btn('size',pct+'%', '', pct,disabled(!sizing || presetValue(v,pct)>q.maxTo))).join('')
  const adjust = (action,symbol,label) => btn(action,icon(symbol),'','',`aria-label="${label}"`)
  const unit=prefs.bb?'BB':t('筹码','chips')
  const step=money(v.smallBlind)
  const slider = sizing ? `<div class="sizing"><div class="quick">
    ${btn('min',t('最小','Min'))}${presets}${btn('size',t('最大','Max'),'',-1,`title="${t('设为全下金额','Set all-in amount')}"`)}</div>
    <div class="slider">${adjust('less','minus',t('减少 ','Decrease by ')+step)}
      <input type="range" id="amount-range" aria-label="${what}" min="${q.minTo}" max="${q.maxTo}" step="1">
      ${adjust('more','plus',t('增加 ','Increase by ')+step)}
      <label class="amount"><input id="amount" inputmode="${prefs.bb?'decimal':'numeric'}" maxlength="12" autocomplete="off" aria-label="${what+' · '+unit}" aria-describedby="added"><span>${unit}</span></label>
    </div></div>` : ''
  const value = n => `<strong>${money(n)}</strong>`
  const action = (key,label,detail,style) => btn(key,`<span>${label}</span>${detail}`,style)
  const raise = sizing ? action('raise',what,'<strong id="raise-total"></strong>','primary') :
    q.shortAllIn ? action('allin',moves.allIn,value(q.maxTo),'primary') : ''
  return `<div class="turn"><span class="your-turn">${t('轮到你','Your turn')}</span>
    <span>${t('本轮已投','This street')} ${value(hero.streetPaid)}</span><span>${t('待跟注','To call')} ${value(q.callAmount)}</span>
    <span id="added">${!sizing&&!q.shortAllIn?t('无法再次加注','Raising is closed'):''}</span>${ui.priceChanged?`<span class="warning">${t('跟注额已变化','Price changed')}</span>`:''}<span class="spacer"></span>${compose}</div>
    <div class="play-row">
      <div class="actions">
        ${action('fold',moves.fold,'','fold-button')}
        ${action('call',main,q.callAmount ? value(q.callAmount) : '','call-button')}
      </div>
      ${raise ? `<div class="raise-controls" role="group" aria-label="${sizing?what:moves.allIn}">${slider}${raise}</div>` : ''}
    </div>`
}

export function showAmount(v, raw, { t, money, moves },bb=false,editing=false) {
  const q = v.legal
  const n = Number(raw)
  const valid = /^\d+$/.test(raw) && n >= q.minTo && n <= q.maxTo
  const range = document.getElementById('amount-range')
  const field = document.getElementById('amount')
  const hint = document.getElementById('added')
  if (!editing) field.value=raw===''?'':bb?String(n/v.bigBlind):raw
  if (valid) range.value=n
  range.setAttribute('aria-valuetext',money(Number(range.value)))
  range.style.setProperty('--fill', (range.value - q.minTo) / (q.maxTo - q.minTo || 1) * 100 + '%')
  field.setAttribute('aria-invalid',!valid)
  hint.className = valid ? '' : 'loss'
  hint.textContent = valid ? t('再投入 ','Add ')+money(n-v.seats[0].streetPaid)+(bb?' · '+t('共 ','Total ')+format(n)+t(' 筹码',' chips'):'') :
    (bb?t('须为整筹码 · ','Whole chips · '):t('整数筹码 ','Whole chips '))+money(q.minTo)+' – '+money(q.maxTo)
  const submit=document.querySelector('#dock [data-do="raise"]')
  submit.querySelector('span').textContent=valid && n===q.maxTo ? moves.allIn : q.target?t('加注至','Raise to'):moves.bet
  document.getElementById('raise-total').textContent = valid ? money(n) : '—'
  submit.disabled = !valid
}

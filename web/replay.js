import { name, icon, avatar, pip, card } from './art.js'
import { styleName } from './npc-betting.js'
import { eventLog, escape, format, moodNames, phrases, publicText as text, renderTable } from './table.js'
import { actionDelay, adaptive } from './flow.js'

const number = n => Number.isFinite(n) ? format(n) : '—'
const signed = n => (n>0 ? '+' : '')+number(n)
const change = n => `<b class="${n<0?'loss':'win'}">${signed(n)}</b>`
const player = id => escape(name(id) ?? id)
const pct = n => Number.isFinite(n) ? format(Math.round(1000*n)/10)+'%' : '—'
const dayLabel = (h,t) => h.day != null ? t('第 '+h.day+' 日','Day '+h.day) : escape(h.date ?? '—')
const button = (key,label,extra='') => `<button type="button" data-rp="${key}" ${extra}>${label}</button>`
const closeButton = t => button('close',icon('close'),`aria-label="${t('关闭','Close')}"`)
const face = cards => cards?.length ? cards.map(c=>c?pip(c):'<i>·</i>').join('') : '—'
const raw = data => `<pre>${escape(JSON.stringify(data,null,2))}</pre>`
const star = '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linejoin="round"><path d="M12 2.5l3 6.1 6.8 1-4.9 4.8 1.2 6.7-6.1-3.2-6.1 3.2 1.2-6.7-4.9-4.8 6.8-1z"/></svg>'

const favouriteLabel=(n,marked,t)=>(marked?t('取消收藏','Remove from favourites'):t('收藏','Favourite'))+' #'+n
function favourite(n,{favourites,toggleFavourite,lang:{t}}) {
  if (!toggleFavourite) return ''
  const marked=favourites.has(n)
  const label=favouriteLabel(n,marked,t)
  return button('favourite',star,`data-n="${n}" title="${label}" aria-label="${label}" aria-pressed="${marked}"`)
}

async function toggle(el,{favourites,toggleFavourite,lang:{t}},warn) {
  const n=Number(el.dataset.n)
  if (el.ariaBusy==='true') return
  el.ariaBusy='true'
  try {
    await toggleFavourite(n)
    if (!el.isConnected) return
    const marked=favourites.has(n)
    el.ariaPressed=String(marked)
    el.title=el.ariaLabel=favouriteLabel(n,marked,t)
    return true
  } catch {
    warn(t('未能更新收藏，请重试。','Could not update favourites. Please try again.'))
  } finally { el.ariaBusy='false' }
}

// Listeners live on this single child, never on the re-used dialog or document.
function mount(dialog, body, click) {
  const root=document.createElement('section')
  root.className='rp'
  root.innerHTML=body
  root.onclick=e=>{
    const el=e.target.closest('button[data-rp]')
    if (el && !el.disabled) click(el.dataset.rp,el)
  }
  dialog.replaceChildren(root)
  return selector=>root.querySelector(selector)
}

// A relief payment follows the hand that triggered it. Keep that hand's closing
// balance intact, even when a later day starts with a grant and no hands yet.
function assetHistory(hands,grants) {
  if (!grants.length) return hands
  const events=hands.slice().reverse().concat(grants.map(g=>({...g,assets:g.balance,funding:true})))
  events.sort((a,b)=>a.number-b.number || a.day-b.day)
  const history=[]
  for (const e of events) {
    if (e.funding && history.at(-1)?.assets!==e.balance-e.amount)
      history.push({number:e.number,funding:true,assets:e.balance-e.amount})
    history.push(e)
  }
  return history.reverse()
}

// Both profit curves share one scale. Assets have a separate scale on the right.
function chart(items, keys, t, locked) {
  if (!keys.length) return ''
  const list=items.slice().reverse()
  const x=i=>82+(list.length===1?360:720*i/Math.max(1,list.length-1))
  let grid='',lines=''
  for (let i=0;i<=4;i++) grid+=`<path d="M82 ${14+i*29}h720" stroke="#ffffff12"/>`
  for (const assets of [false,true]) {
    const series=keys.filter(k=>(k==='assets')===assets)
    let lo=Infinity,hi=-Infinity
    for (const h of list) for (const k of series) if (Number.isFinite(h[k])) {
      lo=Math.min(lo,h[k]); hi=Math.max(hi,h[k])
    }
    if (!Number.isFinite(lo)) continue
    if (hi===lo) { hi++; lo-- }
    const y=n=>14+116*(hi-n)/(hi-lo)
    for (let i=0;i<=2;i++) grid+=`<text x="${assets?812:72}" y="${18+i*58}" text-anchor="${assets?'start':'end'}"
      class="${assets?'rp-assets':''}">${number(Math.round(hi-(hi-lo)*i/2))}</text>`
    if (!assets && lo<0 && hi>0) grid+=`<path d="M82 ${y(0)}h720" stroke="#ffffff46"/>`
    for (const key of series) {
      let d='',marks='',prev=false
      for (const [i,h] of list.entries()) {
        if (!assets && h.funding) continue
        if (!Number.isFinite(h[key])) { prev=false; continue }
        const px=x(i).toFixed(2),py=y(h[key]).toFixed(2)
        d+=(prev?'L':'M')+px+' '+py
        if (h.funding && h.amount)
          marks+=`<circle cx="${px}" cy="${py}" r="4" fill="currentColor" stroke="var(--panel)"><title>${dayLabel(h,t)} · ${t('救济','Relief')} ${signed(h.amount)} · ${number(h.balance)}</title></circle>`
        else if (i===list.length-1 || !prev && !Number.isFinite(list[i+1]?.[key]))
          marks+=`<circle cx="${px}" cy="${py}" r="3.5" fill="currentColor"/>`
        prev=true
      }
      lines+=`<g class="rp-${key}"><path stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" fill="none"
        ${key==='ev'?'stroke-dasharray="6 4"':assets?'stroke-dasharray="2 4"':''} d="${d}"/>${marks}</g>`
    }
  }
  const ticks=Array.from({length:Math.min(list.length,5)},(_,i)=>Math.round(i*(list.length-1)/Math.min(4,Math.max(1,list.length-1))))
  const axis=ticks.map(i=>`<text x="${x(i)}" y="151" text-anchor="middle">${list[i].funding?(list[i].amount?t('救济后','After relief'):t('救济前','Before relief')):'#'+list[i].number}</text>`).join('')
  const hidden=keys.includes('ev') && list.some(h=>!h.funding&&h.full!==false&&locked(h))
  const gaps=keys.includes('ev') && list.some(h=>!h.funding&&(!locked(h)||h.full===false)&&!Number.isFinite(h.ev))
  return `<svg class="rp-chart" viewBox="0 0 884 158" aria-label="${t('累计数据，单位为筹码','Cumulative values in chips')}">${grid}${lines}${axis}</svg>` +
    (hidden ? `<small>${t('当日全下 EV 次日解锁。','Today’s all-in EV unlocks tomorrow.')} </small>` : '') +
    (gaps ? `<small>${t('全下 EV 缺失处未计算，曲线留空。','Missing all-in EV estimates appear as gaps.')}</small>` : '')
}

export function archiveList(dialog,helpers) {
  const {funding=[],lang:{t},open,close,mode,day,developer=false,recheck,listState:state={},favourites}=helpers
  const career=mode==='career'
  const locked=h=>h.full===false || (career&&!developer&&day!=null&&h.day>=day)
  const items=helpers.items.map(h=>locked(h)&&h.ev!=null?{...h,ev:null}:h)
  const series=[['net',t('扑克净盈亏','Net Winnings')],['ev',t('全下 EV','All-in EV')]]
  if (career) series.push(['assets',t('总资产','Total Assets')])
  const keys=new Set(state.keys??series.map(([k])=>k))
  const size=40
  let page=state.page??0,filtered=items,history=items,exporting=false,marked=state.marked??false
  const days=career ? [...new Set([...items,...funding].map(h=>h.day))].sort((a,b)=>b-a) : []
  const lookup=career ?
    `<select id="rp-day"><option value="">${t('全部游戏日','All days')}</option>${days.map(day=>`<option value="${day}">${dayLabel({day},t)}</option>`).join('')}</select>` :
    '<input id="rp-day" type="date">'
  const $=mount(dialog,`<div class="rp-top">${icon('history')}<h2>${t('牌谱与统计','History & stats')}</h2>
    ${developer?`<b class="loss">${t('开发者模式','Developer mode')}</b>`:''}<div class="spacer"></div>
    ${recheck?`<div class="rp-batch"><select aria-label="${t('导出范围','Export scope')}">
      <option value="filtered">${t('筛选结果','Filtered hands')}</option><option value="all">${t('全部牌谱','All hands')}</option></select>
      ${button('batch-csv','CSV')}${button('batch-json','JSON')}${button('cancel',t('取消','Cancel'),'hidden')}</div>`:''}
    ${closeButton(t)}</div>
    <div class="rp-list">
    <div class="rp-filter"><label>${t('日期','Date')}${lookup}</label>
    <label>${t('牌局编号','Hand')}<input type="number" min="1" id="rp-id" placeholder="#"></label>
    <select id="rp-outcome" aria-label="${t('本手净额','Hand result')}">
      <option value="">${t('全部结果','All results')}</option><option value="win">${t('盈利','Won')}</option>
      <option value="loss">${t('亏损','Lost')}</option><option value="even">${t('持平','Broke even')}</option>
    </select>
    ${helpers.toggleFavourite?button('marked',star+t('仅收藏','Favourites'),`aria-pressed="${marked}"`):''}
    ${button('reset',t('清除','Clear'))}<div class="spacer"></div><small>${t('单位为筹码','Values in chips')}</small></div>
    <div class="rp-trends"></div><div class="rp-plot"></div><div class="rp-hands"></div>
    </div><div class="rp-meta"><div class="rp-export" role="status"></div><div class="rp-pager"></div></div>`,async(action,el)=>{
      if (action==='close') return close()
      if (action==='cancel') { exporting=false; return }
      if (action.startsWith('batch-')) return batch(action.slice(6))
      if (action==='hand') {
        Object.assign(state,{page,marked,keys:[...keys],scope:scope?.value,scroll:$('.rp-list').scrollTop,
          day:$('#rp-day').value,id:$('#rp-id').value,outcome:$('#rp-outcome').value,hand:el.dataset.n})
        return open(Number(el.dataset.n))
      }
      if (action==='favourite') {
        if (await toggle(el,helpers,msg=>$('.rp-export').textContent=msg) && marked) filter(true)
        return
      }
      if (action==='reset' || action==='marked') {
        if (action==='reset') $('#rp-day').value=$('#rp-id').value=$('#rp-outcome').value=''
        marked=action==='marked'&&!marked
        $('[data-rp=marked]')?.setAttribute('aria-pressed',marked)
        return filter()
      }
      if (action==='curve') {
        const key=el.dataset.key
        if (keys.has(key)) keys.delete(key)
        else keys.add(key)
        return plot()
      }
      page+=action==='older'?1:-1
      rows()
      $('.rp-list').scrollTop=0
    })
  const scope=$('.rp-batch select')
  function status() {
    if (!scope || exporting) return
    const list=scope.value==='all'?items:filtered
    const available=list.some(h=>!locked(h))
    for (const el of $('.rp-batch').querySelectorAll('[data-rp^=batch]')) el.disabled=!available
    $('.rp-export').textContent=list.length&&list.every(h=>h.full===false)?
      t('旧牌谱仅保存了公开记录，不支持导出。','Legacy public records cannot be exported.') : list.length&&!available ?
      t('当日仅可公开回放，推进游戏日后解锁导出。','Today’s hands unlock for export on the next game day.') :
      t('仅导出已解锁牌谱，含所选范围内的全部页。','Exports include unlocked hands across all pages in the selected scope.')
  }
  async function batch(format) {
    if (exporting) return
    const list=scope.value==='all'?items:filtered
    const report=$('.rp-export')
    const active=()=>exporting&&dialog.open&&report.isConnected
    const controls=dialog.querySelectorAll('.rp-batch select,.rp-filter input,.rp-filter select,.rp-filter button,[data-rp=favourite],[data-rp^=batch]')
    exporting=true
    controls.forEach(el=>el.disabled=true)
    $('[data-rp=cancel]').hidden=false
    let count=0,saveId,last
    const json=format==='json'
    // Store encoded chunks only. Each projected hand can be collected before
    // fetching the next, including a developer snapshot and opponent memories.
    const parts=json?['[']:[]
    try {
      for (let i=0;i<list.length;i++) {
        const h=list[list.length-1-i]
        if (locked(h)) continue
        if (i%16===0) {
          report.textContent=t('正在核验并导出 ','Checking hands ')+(i+1)+' / '+list.length
          await new Promise(resolve=>setTimeout(resolve,0))
        }
        if (!active()) return
        const fresh=await recheck(h.number)
        if (!active()) return
        if (!fresh || fresh.number!==h.number || fresh.developer!==developer || fresh.view.mode!==mode ||
            !fresh.view.saveId || saveId && fresh.view.saveId!==saveId) throw Error('Review changed')
        saveId=fresh.view.saveId
        if (!fresh.unlocked || locked(fresh)) continue
        parts.push(new Blob(json?[count?',\n':'',JSON.stringify(fresh)]:[csv(fresh,!count)]))
        count++
        last=h.number
      }
      if (!count) {
        report.textContent=t('此范围没有已解锁的牌谱。','There are no unlocked hands in this selection.')
        return
      }
      if (!active()) return
      const check=await recheck(last)
      if (!active()) return
      if (!check?.unlocked || check.number!==last || locked(check) || check.view.saveId!==saveId ||
          check.view.mode!==mode || check.developer!==developer) throw Error('Review expired')
      if (json) parts.push(']')
      saveFile(parts,format,`Texa-${mode}-${scope.value}${developer?'-dev':''}`)
      report.textContent=t(`已导出 ${count} 手，跳过 ${list.length-count} 手未解锁牌谱。`,
        `Exported ${count} hands. Skipped ${list.length-count} locked hands.`)
    } catch {
      report.textContent=t('导出中止，请重新打开牌谱核对存档及权限。','Export stopped. Reopen history to verify access.')
    } finally {
      parts.length=0
      if (!exporting) report.textContent=t('已取消导出。','Export cancelled.')
      exporting=false
      controls.forEach(el=>el.disabled=false)
      $('[data-rp=cancel]').hidden=true
    }
  }
  if (scope) scope.onchange=status
  function plot() {
    const points=keys.has('assets')?history:filtered
    const grant=points.find(h=>h.funding&&h.amount)
    const info=grant?`<small class="rp-funding">${dayLabel(grant,t)} · ${t('最近救济','Latest relief')} ${signed(grant.amount)} · ${number(grant.balance-grant.amount)} → ${number(grant.balance)}</small>`:''
    $('.rp-trends').innerHTML=series.map(([k,label])=>button('curve',
      `<span>${label}</span><strong>${k==='ev'&&filtered.length&&!Number.isFinite(filtered[0].ev)?
        locked(filtered[0])&&filtered[0].full!==false?t('次日解锁','Locked'):t('未计算','Not calculated'):number((k==='assets'?history:filtered)[0]?.[k])}</strong>`,
      `data-key="${k}" class="rp-${k}" aria-pressed="${keys.has(k)}"`)).join('')
    $('.rp-plot').innerHTML=points.length ? chart(points,[...keys],t,locked)+info : ''
  }
  function rows() {
    $('.rp-hands').innerHTML=filtered.length ?
      `<div>${[t('手号','Hand'),t('日期','Date'),t('本人底牌','Your cards'),t('公共牌','Board'),t('本手净额','Net')].map(h=>`<small>${h}</small>`).join('')}</div>` +
      filtered.slice(page*size,(page+1)*size).map(h=>'<div class="rp-row">'+button('hand',
        `<b>#${h.number}</b><span>${dayLabel(h,t)}${locked(h)?`<small> · ${h.full===false?t('旧档','Legacy'):t('公开','Public')}</small>`:''}</span><span>${face(h.hole)}</span>
        <span>${h.board2?.length?`A ${face(h.board)}<br>B ${face(h.board2)}`:face(h.board)}</span>${change(h.delta)}${icon('chevron')}`,
        `data-n="${h.number}"`)+favourite(h.number,helpers)+'</div>').join('') :
      `<p class="rp-muted">${!items.length?t('完成一手后会在这里生成牌谱。','Your first completed hand will appear here.'):
        marked&&!favourites.size?t('取消“仅收藏”筛选，点击牌局旁的星标收藏。','Clear Favourites, then select a star beside a hand.'):t('没有符合条件的牌局','No matching hands')}</p>`
    $('.rp-pager').innerHTML=`<small>${t('共 '+filtered.length+' 手',filtered.length+' hands')}</small>`+
      (filtered.length>size ? button('newer',t('上一页','Newer'),page?'':'disabled')+
        button('older',t('下一页','Older'),(page+1)*size>=filtered.length?'disabled':'') : '')
  }
  function filter(restore=false) {
    const day=$('#rp-day').value, id=$('#rp-id').value, outcome=$('#rp-outcome').value
    const matches=h=>(!id || h.number===Number(id)) && (!day || String(career?h.day:h.date)===day) &&
      (!marked || favourites.has(h.number)) && (!outcome || (outcome==='win'?h.delta>0:outcome==='loss'?h.delta<0:h.delta===0))
    filtered=items.filter(matches)
    history=career?assetHistory(filtered,funding.filter(matches)):filtered
    page=restore?Math.min(page,Math.max(0,Math.ceil(filtered.length/size)-1)):0
    status()
    plot()
    rows()
  }
  $('#rp-day').value=state.day??''
  $('#rp-id').value=state.id??''
  $('#rp-outcome').value=state.outcome??''
  if (scope && state.scope) scope.value=state.scope
  $('.rp-filter').oninput=()=>filter()
  filter(true)
  $('.rp-list').scrollTop=state.scroll??0
  if (state.hand) $(`[data-rp=hand][data-n="${state.hand}"]`)?.focus({preventScroll:true})
}

function describe(a, {t,moves}) {
  if (a.type==='straddle') return a.accept?t('接受活盲','Post straddle'):t('拒绝活盲','Decline straddle')
  const names={...moves,raise:t('加注至','Raise to'),show:t('亮牌','Show'),muck:t('盖牌','Muck'),
    rit:t('发两次','Run twice'),insurance:t('保险','Insurance'),
    reveal:({left:t('亮左牌','Show left'),right:t('亮右牌','Show right'),both:t('亮两张','Show both'),none:t('不亮','Hide')})[a.mask]}
  const amount=a.raiseTo ?? a.betTo ?? a.cover
  return escape(names[a.type]??a.type)+(amount!=null?' '+number(amount):'')+(a.accept===false?t(' · 拒绝',' · Declined'):'')
}

function traits(p,t) {
  const styles={pressure:t('松凶','Loose aggressive'),caller:t('松被动','Loose passive'),
    raider:t('紧凶','Tight aggressive'),rock:t('紧被动','Tight passive')}
  const relations={rival:t('竞争','Rival'),avoid:t('回避','Avoidance'),neutral:t('中性','Neutral')}
  const signals=t(['下注尺度','尾数','话术','发言频率','表情','连续施压','标点'],
    ['Sizing','Last digits','Wording','Frequency','Mood','Follow-through','Punctuation'])
  const tells=mask=>signals.filter((_,i)=>mask & (1<<i)).join(' · ')||t('无','None')
  const keys=['skill','loose','aggression','bluff','size','show','risk','control','emotion','shock']
  const names=t(['能力','松紧','进攻','诈唬','尺度','表现欲','风险','自控','情绪','冲击'],
    ['Skill','Looseness','Aggression','Bluff','Sizing','Expressiveness','Risk','Control','Mood','Shock'])
  const metrics=keys.map((k,i)=>`<div><small>${names[i]}</small> ${number(p[k])}</div>`).join('')
  const label=keys.every(k=>Number.isFinite(p[k])) ? text(styleName(p),t) : ''
  const style=label && label!==styles[p.archetype] ? ' · '+label : ''
  const target=p.target ? `<p>${player(p.target)} · ${relations[p.relationship]} ${signed(p.affinity)}</p>` : ''
  const strategy=p.reverse?t('反向线索','Reverse tells'):p.corrected?t('已修正','Corrected'):t('正常','Normal')
  return `<p>${t('技术等级','Level')} ${p.level} · ${styles[p.archetype]}${style}${p.special?t(' · 特殊身份',' · Special'):''}</p>
    <div class="rp-metrics">${metrics}</div>${target}<p>${t('行为线索','Tells')} · ${tells(p.tells)}</p>
    ${'active' in p?`<p>${t('本次触发','Active')} · ${tells(p.active)} · ${strategy}</p>`:''}
    <details><summary>${t('原始参数','Raw parameters')}</summary>${raw(p)}</details>`
}

function strategyLine({intent,previous,reason},t) {
  const now=text(intent,t), before=text(previous,t)
  const label=!before ? t('本次意图','Intent') : before===now ? t('延续','Continuing') : before+' →'
  return `<div class="rp-plan"><small>${label}</small> <b>${now}</b>
    ${reason?`<p>${text(reason,t)}</p>`:''}</div>`
}

function pressureStats(pressure,lang) {
  const {t}=lang
  const size=pressure?.action
  return size && Number.isFinite(pressure.foldRate) ?
    `<small>${pressure.taken?t('实际行动','Played'):t('备选行动（未采纳）','Alternative not taken')} · ${describe(size,lang)}</small>
      <div class="rp-metrics">
        <div><small>${t('预计对手全弃率','Est. chance all fold')}</small> <b>${pct(pressure.foldRate)}</b></div>
        ${Number.isFinite(pressure.breakEven)?`<div><small>${t('纯诈唬保本弃牌率','Break-even for a pure bluff')}</small> <b>${pct(pressure.breakEven)}</b></div>`:''}
      </div>` : ''
}

function decision(trace,view,lang,inspect) {
  const { t }=lang
  const {range,candidates=[],sources=[],action,impact,model}=trace
  const seat=i=>player(view.seats[i].playerId)
  const jump=(n,revision)=>button('source','#'+Number(n),`data-n="${Number(n)}" data-revision="${Number(revision)}"`)
  const models={
    'call-or-fold-checkdown-v1':t('一轮跟注或弃牌，随后过牌至摊牌','One fold or call response, then check down'),
    'call-or-fold-checkdown-v2':t('参考对手弃牌记录，模拟一轮跟注或弃牌，随后过牌至摊牌','One fold or call response based on opponents’ fold history, then check down'),
    'show-or-muck-v1':t('亮牌或盖牌结算','Show or muck settlement'),
    uncontested:t('无人争夺','Uncontested'),
  }
  const pressure=pressureStats(trace.strategy?.pressure,lang)
  return `<h3>${seat(trace.seat)} · ${describe(action,lang)}</h3>
    ${trace.strategy?.intent?strategyLine(trace.strategy,t):''}
    <p>${text(impact,t)}</p>
    ${range || candidates.length || pressure?`<details class="rp-model"><summary>${t('决策数据与估算','Decision estimates')}</summary>
    ${pressure}
    ${range?`<p>${t('估计权益','Est. equity')} <b>${pct(range.equity)}</b> · ${range.samples} ${t('次取样','samples')}</p>
    ${range.players?.length?`<small>${t('范围收紧权重','Range weights')}</small>
      <p>${range.players.map(p=>seat(p.seat)+' '+number(p.strength)).join(' · ')}</p>`:''}`:''}
    ${candidates.length?`<table><thead><tr><th>${t('候选行动','Candidate')}</th><th>${t('概率','Chance')}</th><th>EV</th><th>SE</th></tr></thead>
      <tbody>${candidates.map(c=>`<tr><td>${describe(c.action,lang)}</td><td>${pct(c.probability)}</td><td>${Number.isFinite(c.ev)?signed(c.ev):t('未计算','Not calculated')}</td><td>${number(c.error)}</td></tr>`).join('')}</tbody></table>
      <small>${action.type==='straddle'?t('发牌前按规则选择活盲。','Straddle choice before cards are dealt.'):escape(models[model]??model??'')}<br>${t('EV 为该决策起的预计筹码增量，SE 为标准误。','EV is expected chip gain from this decision. SE is standard error.')}</small>`:''}</details>`:''}
    ${inspect && trace.private?`<details><summary>${t('关系与行为参数','Relationships & tells')}</summary>${traits(trace.private,t)}</details>`:''}
    ${sources.length?`<h3>${t('记忆依据','Memory sources')}</h3>`:''}
    ${sources.map(s=>`<div class="rp-source"><b>${player(s.playerId)}</b> ${jump(s.handId,s.revision)}
      <p>${t('当时观察','Observed')} · ${text(s.fact,t)}</p><p>${t('推断','Inference')} · ${text(s.inference,t)}</p>
      ${s.laterHandId?t('后续证据 ','Later evidence ')+jump(s.laterHandId,s.laterRevision)+' '+text(s.laterFact,t):''}</div>`).join('')}`
}

function insights(record, lang) {
  const {t}=lang
  return `<small>${t('以下是手后新增信息，不属于当时的观察。','Review-only data. These cards were not necessarily visible at the table.')}</small>` +
    record.view.seats.map((s,i)=>{
      const profile=record.profiles?.[s.playerId]
      const line=`${avatar(s.playerId)}<b>${player(s.playerId)}</b><span>${face(record.holes?.[i])}</span>`
      if (!profile) return `<div class="rp-identity">${line}</div>`
      return `<details class="rp-profile"><summary><span class="rp-identity">${line}</span></summary>${traits(profile,t)}</details>`
    }).join('')
}

// A CSV row for every event, frame, expression and decision. Nested values
// remain lossless JSON rather than a second, separately filtered DTO.
function csv(record,header=true) {
  const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"'
  const {number,round,day,date,view,frames,expressions,traces,profiles,holes,private:internal}=record
  const {events,seats,...hand}=view
  const lines=header?['\uFEFFhand,section,index,revision,seat,json']:[]
  function row(section,item,i=0) {
    lines.push([number,section,i,item.revision,item.seat,JSON.stringify(item)].map(quote).join(','))
  }
  row('hand',{...hand,round,day,date,net:record.net,ev:record.ev,handEV:record.handEV,assets:record.assets})
  for (const [key,list] of Object.entries({seats,changes:record.changes,events,frames,expressions,traces,holes}))
    list?.forEach((item,i)=>row(key,item,i))
  if (profiles) row('profiles',profiles)
  if (internal) row('developer',internal)
  return lines.join('\r\n')+'\r\n'
}

function saveFile(parts,format,filename) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(parts,{type:format==='json'?'application/json':'text/csv;charset=utf-8'}))
  a.download=filename+'.'+format
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}


function ledger(frame,events,chats,{t,moves,streets},result,phases) {
  const run2=frame.board2?.length
  const board=row=>Array.from({length:5},(_,i)=>row[i]?card(row[i]):'<i class="card empty"></i>').join('')
  const status=phases[frame.phase]??streets[frame.street]
  const last=events.findLastIndex(e=>e.type==='Board')
  const rows=frame.seats.map((s,i)=>{
    const mood=chats.findLast(e=>e.seat===i)?.mood
    const e=events.slice(last+1).findLast(e=>e.seat===i && e.type==='Action')
    const state=s.folded?moves.fold:s.mucked?t('盖牌','Muck'):
      frame.actor===i?t('行动中','To act'):s.allIn?moves.allIn:moves[e?.move]??'—'
    return `<tr class="${s.folded?'rp-fold':frame.actor===i?'rp-turn':''}">
      <td>${avatar(s.playerId,mood)} ${player(s.playerId)}</td><td>${escape(s.position)}</td>
      <td>${face(i?s.shown:frame.hole)}</td>
      <td>${result ? change(result.seats[i].net) : state}</td>
      <td>${number(result?s.grossPaid:s.streetPaid)}</td><td>${number(s.stack)}</td></tr>`
  }).join('')
  return `<div class="rp-summary"><div><small>${status} · ${t('底池','Pot')}</small><strong>${number(frame.pot)}</strong></div>
    <div class="rp-board ${run2?'rp-twice':''}"><div>${run2?'<b>A</b>':''}${board(frame.board)}</div>
    ${run2?`<div><b>B</b>${board(frame.board2)}</div>`:''}</div></div>
    <table><thead><tr><th>${t('牌手','Player')}</th><th>${t('位置','Pos.')}</th><th>${t('可见底牌','Visible')}</th>
    <th>${result?t('净额','Net'):t('行动','Action')}</th><th>${result?t('总投入','Paid'):t('本轮','Street')}</th><th>${t('筹码','Stack')}</th>
    </tr></thead><tbody>${rows}</tbody></table>`
}

function chatHistory(seats,chats,t) {
  const rows=chats.map(e=>{
    const id=seats[e.seat].playerId
    const to=e.target==null?'':'@'+player(seats[e.target].playerId)+' '
    const saying=phrases[e.phrase] ? t(...phrases[e.phrase]) : e.zh ? text(e,t) : ''
    return `<div class="message">${avatar(id,e.mood)}<div><b>${player(id)}${moodNames[e.mood]?' · '+t(...moodNames[e.mood]):''}</b>
      ${to||saying?`<p>${to}${saying}</p>`:''}</div></div>`
  }).join('')
  return rows || `<p>${t('当前步骤没有公开发言。','No public messages yet.')}</p>`
}

export function replay(dialog,helpers) {
  const {record,lang,open,back,close,recheck,backLabel}=helpers
  const {view,round,frames=[],expressions=[],traces=[],unlocked,developer}=record
  const {t,streets}=lang
  const chips={...lang,money:number,net:signed}
  const inspect=unlocked && (view.mode==='free'||developer)
  const timeline=frames.length?frames:[{...view,eventCount:view.events.length,chatCount:expressions.length}]
  const end=timeline.length-1
  let index=end, tab='log',details=false,timer
  const pages={log:t('公开行动','Actions'),chat:t('聊天','Chat')}
  if (unlocked) {
    pages.trace=t('决策','Decisions')
    pages.more=inspect?t('底牌与参数','Cards & traits'):t('完整底牌','All cards')
    if (developer) pages.debug=t('内部','Internal')
  }
  const phases={straddle:t('活盲','Straddle'),rit:t('发两次','Run twice'),insurance:t('保险','Insurance'),
    runout:t('发牌','Runout'),showdown:t('摊牌','Showdown'),uncontested:t('亮牌','Reveal'),completed:t('结算','Result')}
  const actions=[],steps=new Map()
  for (const [i,f] of timeline.entries()) {
    // One decision can generate several public frames. Seek to the first one.
    if (!steps.has(f.revision)) steps.set(f.revision,i)
    const lastEvent=view.events[f.eventCount-1]
    const label=f.phase==='runout' && lastEvent?.type==='Board' ?
      (lastEvent.runIndex?'B · ':f.board2?'A · ':'')+streets[f.street] : phases[f.phase]??streets[f.street]
    if (label!==actions.at(-1)?.[1]) actions.push([i,label])
  }
  const decisions=unlocked?traces.filter(d=>steps.has(d.revision)).map(trace=>({trace,step:steps.get(trace.revision)})):[]
  const auth=developer&&unlocked?t('开发者模式','Developer mode'):unlocked?t('完整复盘','Full review'):t('公开回放','Public replay')
  const $=mount(dialog,`<div class="rp-top">
    ${button('back',icon('chevron')+escape(backLabel||t('牌谱','History')))}<h2>#${record.number}</h2>
    ${favourite(record.number,helpers)}
    <small>${dayLabel(record,t)} · ${t('第 '+round+' 场','Session '+round)} · ${view.smallBlind} / ${view.bigBlind}</small>
    <div class="spacer"></div>
    <div class="rp-view">${button('table',icon('table')+t('牌桌','Table'))}${button('ledger',icon('log')+t('明细','Details'))}</div>
    <span class="${developer?'loss':'win'}">${auth}</span>
    ${unlocked?button('csv','CSV')+button('json','JSON'):''}${closeButton(t)}</div>
    <div class="rp-warning" role="status"></div>
    <div class="rp-panes">
      <div class="rp-seats"></div>
      <div class="rp-inspector">
        <div class="rp-tabs">${Object.entries(pages).map(([key,label])=>button('tab',label,`data-tab="${key}"`)).join('')}</div>
        <div class="rp-info"></div>
      </div>
    </div>
    ${end?`<div class="rp-controls"><div class="rp-streets">
      ${actions.map(([step,label])=>button('jump',label,`data-step="${step}"`)).join('')}</div>
      <div>${button('play',icon('play'))}${button('prev',icon('chevron'),`aria-label="${t('上一步','Previous')}"`)}
      <input type="range" data-hand="${record.number}" aria-label="${t('回放进度','Replay progress')}" min="0" max="${end}" value="${end}">
      <output></output>${button('next',icon('chevron'),`aria-label="${t('下一步','Next')}"`)}</div></div>`:''}`,click)

  function warn(msg) { $('.rp-warning').textContent=msg }
  if (!frames.length) warn(t('旧牌谱仅保留当时可见的结算记录。','Older hands contain only the saved public result.'))
  else if (!unlocked) warn(t('推进至次日后解锁决策、底牌与导出。','Advance to the next game day to unlock analysis, hole cards and exports.'))

  const play=$('[data-rp=play]')
  function playback(playing) {
    if (!play) return
    clearTimeout(timer)
    timer=undefined
    play.innerHTML=icon(playing?'pause':'play')
    play.title=playing?t('暂停','Pause'):index===end?t('从头播放','Play from start'):t('播放','Play')
    play.setAttribute('aria-label',play.title)
    play.setAttribute('aria-pressed',playing)
    if (!playing) return
    function advance() {
      if (!play.isConnected || !dialog.open) return
      paint(index===end?0:index+1)
      if (index===end) return playback(false)
      const f=timeline[index]
      const ms=actionDelay({...f,events:view.events},adaptive,f.street!==timeline[index-1]?.street)
      timer=setTimeout(advance,Math.max(ms,850))
    }
    if (index===end) advance()
    else timer=setTimeout(advance,850)
  }
  function seek(step) {
    paint(step)
    playback(false)
  }

  // Each frame contains the authenticated projection from that step. Never use
  // the end-of-hand seat data to reconstruct past visible cards or stacks.
  function paintSeats(f,events,chats,result,previous) {
    const seats=$('.rp-seats')
    $('[data-rp=table]').setAttribute('aria-pressed',!details)
    $('[data-rp=ledger]').setAttribute('aria-pressed',details)
    if (details) {
      seats.innerHTML=ledger(f,events,chats,lang,result,phases)
      if (previous?.actor!=null) seats.querySelector('tbody').rows[previous.actor]?.classList.add('rp-acted')
    } else {
      const {button,smallBlind,bigBlind}=view
      const state={view:{...f,events,result,button,smallBlind,bigBlind,shared:f.board2?view.shared:undefined},
        notes:{},expressions:chats.filter(e=>!e.seat),messages:chats.filter(e=>e.seat)}
      seats.innerHTML=`<div class="rp-felt" inert>${renderTable(state,chips).table}</div>`
      // Keep the live table's delegated handlers and element IDs out of replays.
      for (const el of seats.querySelectorAll('[data-do],[data-message],[id]')) {
        el.removeAttribute('data-do')
        el.removeAttribute('data-message')
        el.removeAttribute('id')
      }
    }
  }
  function paint(step=index,onlySeats=false) {
    index=Math.min(end,Math.max(0,step))
    const f=timeline[index], finished=f.phase==='completed'
    const events=view.events.slice(0,f.eventCount??0)
    const chats=expressions.slice(0,f.chatCount??0)
    const result=finished?view.result:null
    const previous=timeline[index-1]
    paintSeats(f,events,chats,result,previous)
    if (onlySeats) return
    if (end) {
      $('.rp-controls input').value=index
      $('.rp-controls input').style.setProperty('--progress',100*index/end+'%')
      $('.rp-controls output').textContent=index+' / '+end
      $('[data-rp="prev"]').disabled=!index
      $('[data-rp="next"]').disabled=index===end
      const active=actions.findLastIndex(([step])=>step<=index)
      const stages=$('.rp-streets')
      Array.from(stages.children).forEach((el,i)=>el.setAttribute('aria-pressed',i===active))
      const chosen=stages.children[active]
      $('.rp-controls input').setAttribute('aria-valuetext',chosen.textContent+' · '+index+' / '+end)
      if (stages.scrollWidth>stages.clientWidth)
        stages.scrollLeft=chosen.offsetLeft+(chosen.offsetWidth-stages.clientWidth)/2
    }
    const last=index===end
    if (!last && ['more','debug'].includes(tab)) tab='log'
    for (const el of $('.rp-tabs').children) {
      el.setAttribute('aria-pressed',el.dataset.tab===tab)
      el.disabled=!last && ['more','debug'].includes(el.dataset.tab)
    }
    const panel=$('.rp-info')
    if (tab==='log') {
      const policy=result?.insurance
      const info=policy?`<p>${t('保险','Insurance')} · ${player(f.seats[policy.seat].playerId)} · ${t('保费','Premium')} ${policy.premium} · ${t('赔付','Payout')} ${policy.payout}</p>`:''
      const ownEV=finished && unlocked && Number.isFinite(record.handEV)?
        `<details><summary>${t('本手全下 EV','Hand all-in EV')}</summary>${signed(record.handEV)}</details>`:''
      panel.innerHTML=eventLog({...f,events},chips,record.changes)+info+ownEV
      const added=events.slice(previous?.eventCount??0)
      const visible=added.filter(e=>['Action','Refund','Reveal','Muck','Blind','Straddle','Award'].includes(e.type))
      if (visible.length) Array.from(panel.querySelectorAll('.line')).slice(-visible.length)
        .forEach(el=>el.classList.add('rp-recent'))
      else if (added.some(e=>e.type==='Board')) panel.querySelector('.street-label:last-child')?.classList.add('rp-recent')
      if (!added.length && previous) {
        const updates={straddle:t('未下活盲','No straddle posted'),rit:t('确认发牌方式','Runout preference recorded'),
          runout:t('等待发牌','Runout pending'),insurance:t('保险选择已记录','Insurance choice recorded')}
        if (updates[previous.phase]) panel.insertAdjacentHTML('beforeend',`<p class="rp-recent">${updates[previous.phase]}</p>`)
      }
    } else if (tab==='chat') panel.innerHTML=chatHistory(f.seats,chats,t)
    else if (tab==='trace' && unlocked) {
      const current=decisions.findLast(d=>d.step<=index)
      const options=decisions.map(({trace,step})=>`<option value="${step}" ${step===current?.step?'selected':''}>
        ${t('第 '+step+' 步','Step '+step)} · ${player(f.seats[trace.seat].playerId)}${step<=index?' · '+describe(trace.action,lang):''}</option>`)
      const locate=current && index!==current.step?button('jump',t('定位到此步','Go to step'),`data-step="${current.step}"`):''
      panel.innerHTML=(options.length?`<div class="rp-decision"><small>${t('选择决策，牌桌会同步到对应步骤。','Choose a decision to jump to its step.')}</small>
        <select aria-label="${t('对手决策','Opponent decision')}">
          ${current?'':`<option selected disabled>${t('选择决策','Select a decision')}</option>`}${options.join('')}</select>${locate}</div>`:'')+
        (current?decision(current.trace,f,lang,inspect):`<p>${t('此时还没有对手决策。','No opponent decision yet.')}</p>`)
      if (options.length) panel.querySelector('select').onchange=e=>{
        seek(+e.target.value)
        panel.querySelector('select').focus({preventScroll:true})
      }
    } else if (tab==='more' && unlocked && last) panel.innerHTML=insights(record,lang)
    else if (tab==='debug' && developer && last) panel.innerHTML=raw(record.private)
    panel.scrollTop=tab==='log'||tab==='chat'?panel.scrollHeight:0
  }
  async function click(key,el) {
    if (key==='play') return playback(!timer)
    if (key==='jump'||key==='prev'||key==='next')
      return seek(key==='jump'?+el.dataset.step:index+(key==='prev'?-1:1))
    playback(false)
    if (key==='close') return close()
    if (key==='back') return back()
    if (key==='favourite') return toggle(el,helpers,warn)
    if (key==='table'||key==='ledger') { details=key==='ledger'; return paint(index,true) }
    if (key==='tab') { tab=el.dataset.tab; return paint() }
    if (!unlocked) return
    try {
      const n=key==='source'?+el.dataset.n:record.number
      const fresh=await recheck(n)
      if (!el.isConnected || !dialog.open) return
      if (fresh?.unlocked && fresh.number===n && fresh.view.saveId===view.saveId &&
          fresh.view.mode===view.mode && fresh.developer===developer) {
        if (key==='source') {
          const revision=Number(el.dataset.revision)
          const step=fresh.frames?.findIndex(f=>f.revision===revision)??-1
          await open(n)
          // The host fetches its own projection. Seek only on that exact hand.
          const range=dialog.querySelector(`.rp-controls input[data-hand="${n}"]`)
          if (range && step>=0 && dialog.open) {
            range.value=step
            range.dispatchEvent(new Event('input'))
          }
          return
        }
        if (key==='csv'||key==='json') return saveFile([key==='json'?JSON.stringify(fresh,null,2):csv(fresh)],key,
          `Texa-${view.mode}-${n}${developer?'-dev':''}`)
      }
    } catch {
      // Missing, changed or locked records cannot fall back to an old projection.
    }
    warn(t('牌谱权限已变化或记录不可用，请重新打开。','Review access changed or the hand is unavailable. Reopen history.'))
  }
  if (end) {
    $('.rp-controls input').oninput=e=>seek(+e.target.value)
    for (const event of ['pointerdown','focusin'])
      $('.rp-info').addEventListener(event,()=>{ if (timer) playback(false) })
    $('.rp-top').parentElement.onkeydown=e=>{
      if (e.target.closest('input,select,textarea') || e.ctrlKey || e.altKey || e.metaKey) return
      const step={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:end}[e.key]
      if (!Number.isInteger(step)) return
      e.preventDefault()
      seek(step)
    }
    $('[data-rp=prev]').title=t('上一步 · 左方向键','Previous · Left arrow')
    $('[data-rp=next]').title=t('下一步 · 右方向键','Next · Right arrow')
  }
  seek(end)
  $('[data-rp=play]')?.focus({preventScroll:true})
}

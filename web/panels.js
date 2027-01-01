import { adaptive, paceGuide } from './flow.js'
import { intervals, delays } from './preferences.js'
import { encounters } from './encounters.js'
import { bank, speedPicker } from './lobby.js'
import { cash, floor, tuning, practicePool, tableSizes } from './economy.js'
import { icon, name, avatar, pip } from './art.js'
import { btn, tool } from './controls.js'
import { phrases, moodNames, eventLog, potBreakdown, format, escape, winners } from './table.js'

const opt = (v,text,selected) => `<option value="${v}" ${v===selected?'selected':''}>${text}</option>`
const options = (items,active) => Object.entries(items).map(([v,text])=>opt(v,text,String(active))).join('')
const list = (ids, fn) => `<div class="list">${ids.map(fn).join('')}</div>`
const setting = (label, field) => `<label class="setting"><span>${label}</span>${field}</label>`
const num = (id,value,min,max,label='') => `<input type="number" required name="${id}" value="${value}" min="${min}" max="${max}"${label?' aria-label="'+label+'"':''}>`
const picker = (id,items,active) => `<select name="${id}">${options(items,active)}</select>`
const badge = (n,net) => `<b class="${n<0?'loss':'win'}">${net(n)}</b>`

function profile(stats,t,modeName,slot) {
  const columns=['all',...tableSizes]
  const metric=(label,key,base='hands')=>{
    const values=columns.map(size=>{
      const n=stats[size][key],total=stats[size][base]
      return total ? `<td><b>${(100*n/total).toFixed(1)}%</b><small>${format(n)} / ${format(total)}</small></td>` : '<td>—</td>'
    })
    return `<tr><th scope="row">${label}</th>${values.join('')}</tr>`
  }
  return `<div class="person">${avatar('p0')}<div><b>${name('p0')}</b>
    <div>${modeName} · ${t('存档 ','Slot ')}${slot}</div></div></div>
    <h3>${t('翻前统计','Preflop stats')} · ${format(stats.all.hands)} ${t('手','hands')}</h3>
    <table class="rates"><thead><tr><th scope="col">${t('指标','Stat')}</th><th scope="col">${t('全部','All')}</th>
      ${tableSizes.map(n=>`<th scope="col">${t(n+' 人桌',n+' seats')}</th>`).join('')}</tr></thead>
      <tbody>${metric('VPIP<small>'+t('主动入池率','Voluntarily put money in pot')+'</small>','vpip')}
      ${metric('PFR<small>'+t('翻前加注率','Preflop raise')+'</small>','pfr')}
      ${metric(t('面对加注时弃牌率','Fold to raise'),'folds','faced')}</tbody></table>
    <p>${t('仅统计当前存档中有行动记录的已结算手牌。横线表示暂无样本。','Only completed hands with action records in this save count. A dash means no samples yet.')}</p>
    <p>${t('VPIP 统计翻前主动跟注或加注的手数，PFR 只统计加注。每手各计一次，盲注和活盲不计。','VPIP counts hands with a call or raise. PFR counts hands with a raise. Each counts at most once per hand, excluding blinds and straddles.')}</p>
    <p>${t('面对加注时弃牌率按决策次数计算。同一手先跟加注，再面对更高的加注弃牌，记为 1 次弃牌 / 2 次决策。','Fold to raise counts decisions. Calling a raise and then folding to a re-raise counts as one fold in two decisions.')}</p>`
}

export function panel(key,value,ctx) {
  const { state,lang,prefs,slot,mode,saves } = ctx
  const { t, money, net, potName } = lang
  const career=mode==='career'
  const modeName=career?t('生涯','Career'):t('自由','Free play')
  const v = state?.view
  const ok = (text=t('保存','Save')) => `<button type="submit" class="primary">${text}</button>`
  const wrap = (title,body,button='') => `<form id="panel" data-kind="${key}" data-value="${escape(value)}">
    <div class="bar"><h2>${title}</h2>${tool('close','close',t('关闭','Close'))}</div>
    <div class="content">${body}</div>${button ? `<footer>${btn('close',t('取消','Cancel'),'secondary')}${button}</footer>` : ''}
    </form>`
  const confirm = (title,desc,action) => wrap(title,`<p>${desc}</p>`,ok(action))
  switch(key) {
    case 'profile': return wrap(t('个人资料','My profile'),profile(ctx.items,t,modeName,slot))
    case 'error': return wrap(t('牌局已暂停','Game paused'),`<p>${escape(value)}</p>${btn('reload',t('重新读取','Reload'),'primary')} ${btn('save',t('切换存档','Switch save'),'secondary')}`)
    case 'dump': return confirm(t('导出私人快照？','Export private snapshot?'),
      t('文件包含本存档的私人备注、练习回答、未公开底牌和对手记忆。请留在本机，勿上传至公开仓库。','This file contains private notes, practice answers, hidden cards and opponent memories. Keep it local and out of public repositories.'),
      t('导出私人文件','Export private file'))
    case 'fold': return confirm(t('可以免费看牌','You can check'),t('当前可以过牌。弃牌将退出本手争夺。','Checking costs nothing. Folding gives up this hand.'),t('仍要弃牌','Fold anyway'))
    case 'pots': return wrap(t('底池明细','Pot details'),
      setting(t('底池总额','Total pot'),format(v.pot))+
      (v.phase==='betting'?'<p>'+t('按当前已投入筹码列示。未跟注部分与分池资格随行动更新。','Current contributions only. Eligibility and unmatched bets update as play continues.')+'</p>':'')+
      potBreakdown(v,lang))
    case 'muck': return wrap(t('确认盖牌？','Muck your cards?'),'<p>'+t('你将放弃以下仍在争夺的底池，保留已独得的底池。','You forfeit the listed contested pots and keep any secured pots.')+'</p>'+potBreakdown(v,lang,true),ok(t('确认盖牌','Muck')))
    case 'allin': return confirm(t('确认全下？','Go all-in?'),
      t('投入剩余全部筹码 ','Commit all remaining chips ')+format(v.seats[0].stack)+(prefs.bb?' · '+money(v.seats[0].stack):''),t('确认全下','All-in'))
    case 'bank': return wrap(t('生涯资产','Career assets'),bank(state,lang))
    case 'aid': return confirm(t('破产救济','Relief'),
      t('保留余额，领取 '+format(cash)+' 筹码。每游戏日限一次。','Keep your balance and receive '+format(cash)+' chips. Once per game day.')+
      t('领取后总资产为 '+format(state.book.account.balance+cash)+'。',' Your balance will be '+format(state.book.account.balance+cash)+'.'),t('确认领取','Claim'))
    case 'day': return confirm(t('结束今天？','End the day?'),
      t('退回桌筹 ','Cash out ')+format(state.closed?0:v?.seats[0].stack??0)+t('，进入第 ',' and start day ')+(state.book.day+1)+t(' 天。两张收益榜会同步更新，今日复盘解锁。',' Tally both profit boards and unlock today’s reviews.'),t('确认推进','Advance'))
    case 'rematch': return confirm(t('另开一桌？','Start a new session?'),t('本场结束，按当前桌型、盲注和买入重新匹配。保留牌谱、对手记忆与备注。','Reseat at the same table size and stakes. Keep history, memories and notes.'),t('重新匹配','Reseat'))
    case 'leave': return wrap(t('结束本场？','End this session?'),
      setting(t('本场手数','Hands played'),state.handsHere)+
      setting(t('本场扑克净额','Poker net'),badge(state.net,net))+
      setting(t('退回桌筹','Stack returned'),format(v.seats[0].stack))+
      '<p>'+t('保留牌谱、交锋记忆与私人备注。离桌不推进日期。','Keep your history, memories and private notes. Leaving does not advance the day.')+'</p>',ok(t('退桌','Leave')))
    case 'policy': {
      const q=v.legal
      return wrap(t('全下保险','All-in insurance'),
        setting(t('共同净投入','Invested'),format(q.invested))+setting(t('桌外余额','Available'),format(q.balance))+
        '<p>'+t('公开可能牌面 · 胜 / 平 / 负 · ','Win / tie / loss · ')+[q.wins,q.ties,q.losses].map(n=>format(n)).join(' / ')+'</p>'+
        '<p>'+t('一次投保到河牌。保费从桌外余额预留，结算时只扣一次。输牌全赔，平局半赔向下取整，赢牌不赔。','One policy covers all remaining cards through the river. The premium is reserved now and charged once at settlement. A loss pays full cover, a tie half rounded down, and a win nothing.')+'</p>'+
        list(q.options,o=>btn('cover',t('保额 ','Cover ')+format(o.cover)+'<small>'+t('平赔 ','Tie ')+format(o.tie)+'</small><b>'+t('保费 ','Premium ')+format(o.premium)+'</b>','row',o.cover,o.available?'':'disabled'))+
        btn('decline',t('不投保','Decline'),'secondary'))
    }
    case 'topup': {
      const {min,max,stack,limit}=state.topUp
      const base=state.settings.cap
      const initial=stack<base?Math.min(base,max):max
      const label=t('补至筹码数','New stack (chips)')
      const shortcut=btn('maxTopUp',max===limit&&limit>base?t('补到最深','Match stack'):t('最大','Max'),'minor')
      return wrap(stack?t('补充桌筹','Top up stack'):t('重新买入','Rebuy'),
        setting(t('当前后手','Current stack'),money(stack))+
        setting(t('桌外余额','Off-table balance'),money(state.available))+
        setting(limit>base?t('本手最深对手','Deepest opponent'):t('买入上限','Buy-in limit'),money(limit))+
        setting(t('可补至（筹码）','Target range (chips)'),format(min)+' – '+format(max))+
        `<div class="setting"><span>${label}</span><span class="topup-input">${num('amount',initial,min,max,label)}${shortcut}</span></div>`+
        setting(t('本次补入','Chips to add'),'<output id="topupDelta" class="win"></output>'),
        ok(t('确认补码','Confirm top-up')))
    }
    case 'save': return wrap(t('本地存档','Local saves')+' · '+modeName,
      btn('mode',career?t('切换到自由','Switch to Free play'):t('切换到生涯','Switch to Career'),'secondary',career?'free':'career')+
      list(saves,(s,i)=>{
        const n=i+1, title=t('存档 ','Slot ')+n
        const label=!s?t('空存档','Empty'):s.error?t('无法读取','Unreadable'):
          s.lobby?t('概览','Dashboard')+(s.number?' · #'+s.number:''):
          `${t('第 '+s.round+' 场','Session '+s.round)} · #${s.number} · ${s.completed?t('已结算','Finished'):t('进行中','In progress')}`
        const open=btn('slot',`<span>${title}${slot===n && state?' ✓':''}</span><small>${label}</small>${icon('chevron')}`,'row',n,s?.error?'disabled':'')
        const remove=s?btn('deleteSlot',t('删除','Delete'),'minor danger',n,`aria-label="${t('删除','Delete ')+title}"`):''
        return `<div class="save-row">${open}${remove}</div>`
      })+`<p role="status">${escape(value)}</p><p>${t('每次行动自动保存。自由和生涯模式的存档互相独立。请用同一浏览器打开原位置的文件。','Each move saves locally. Free play and Career saves are separate. Use the same browser and file location.')}</p>`)
    case 'deleteSlot': return wrap(t('删除'+modeName+'模式存档 '+value+'？','Delete '+modeName+' slot '+value+'?'),
      (Number(value)===slot&&state?`<p>${t('这是当前存档。删除后将返回概览。','This is the current save. You’ll return to the dashboard.')}</p>`:'')+
      `<p>${t('此存档的进度、全部牌谱、对手记忆和私人备注将永久删除，无法撤销。其他存档和设置会保留。','All progress, hand histories, opponent memories and notes in this slot will be permanently deleted. Other saves and settings will be kept.')}</p>`,
      `<button type="submit" class="primary danger">${t('永久删除','Delete permanently')}</button>`)
    case 'group': return wrap(t('对手档案','Opponents'),list(v&&!state.closed?v.seats.slice(1):(state.book?state.book.players.slice(1).map(x=>({playerId:x.id})):practicePool.map(playerId=>({playerId}))), p =>
      btn('note',avatar(p.playerId)+`<b>${name(p.playerId)}</b><small>${escape(state.notes[p.playerId]||t('添加私人备注','Add private note'))}</small>${icon('pen')}`,'row',p.playerId)))
    case 'note': { const profile=state.book?.players.find(p=>p.id===value)
      const eligible=(!v||state.closed) && !profile?.resting && (!profile || profile.assets>=tuning.min*tuning.levels[0])
      return wrap(name(value),(profile?setting(t('资产','Assets'),format(profile.assets)):'')+`<div class="person">${avatar(value)}${t('私人备注 · 保存在此浏览器中','Private note · Stored in this browser')}</div>
      <textarea autocomplete="off" spellcheck="false" aria-label="${t('私人备注','Private note')}" name="note" maxlength="1000" rows="5" placeholder="${t('记录对手的打法或一手有意思的牌…','What did you notice?')}">${escape(state.notes[value]||'')}</textarea>`+
        encounters(ctx.items,value,lang), (eligible?btn('invite',t('指定同桌','Choose player'),'secondary',value):'')+ok())}
    case 'say': return wrap(t('牌桌发言','Table talk'),
      setting(t('发送给','Address'),`<select name="target">${opt('',t('全桌','Everyone'))}${v.seats.slice(1).map(p=>opt(p.seat,'@'+name(p.playerId))).join('')}</select>`) +
      `<p>${t('全桌可见。每次下注机会和手牌结算后，各可发送一次。','Visible to the table. Send once per turn and once after settlement.')}</p>
       <div class="moods">${Object.entries(moodNames).map(([m,l])=>btn('mood',avatar('p0',m)+t(...l),'pick',m)).join('')}</div>
       <div class="phrases">${phrases.map((pair,i)=>btn('phrase',t(...pair),'pick',i)).join('')}</div>`,(v.result?'':btn('queue',t('随行动发送','Send with action'),'secondary'))+ok(t('立即发送','Send now')))
    case 'stats': {
      const {view:r,number,round} = state
      const payment = r.result ? r.result.pots.map(p=>setting((r.board2?.length?(p.runIndex?'B · ':'A · '):'')+potName(p.potId)+' · '+money(p.amount),
        '<b>'+p.awards.map((x,i)=>x?name(r.seats[i].playerId)+' +'+money(x):'').filter(Boolean).join(' / ')+'</b>')).join('') : ''
      const ledger = !r.result ? '' : `<details class="ledger"><summary>${t('查看全桌筹码明细','All seat balances')}</summary>
        <table><thead><tr>${t(['座位','投入','退回','获配','净额','结余'],['Seat','Paid','Back','Won','Net','End']).map(text=>'<th>'+text+'</th>').join('')}</tr></thead>
        <tbody>${r.result.seats.map((s,i)=>`<tr><td>${name(r.seats[i].playerId)}</td>
          <td>${format(s.grossPaid)}</td><td>${format(s.returned)}</td><td>${format(s.won)}</td>
          <td>${badge(s.net,format)}</td><td>${format(s.end)}</td></tr>`).join('')}</tbody></table></details>`
      const body = `<div class="hand-info">${r.hole.map(pip).join('')} <span>${r.board.map(pip).join('')}</span></div>${r.board2?.length?`<div class="hand-info">B<span>${r.board2.map(pip).join('')}</span></div>`:''}
        ${r.result ? `<h3>${winners(r,lang)}</h3>${payment}` : ''}
        ${setting(t('本手净额','Hand net'),r.result?badge(r.result.seats[0].net,net):t('进行中','In play'))}
        ${key==='stats'?setting(t('本场累计','Session net'),badge(state.net,net)):''}
        ${setting(t('桌外可用','Available'),format(state.available))}
        ${state.freeLedger?setting(t('本场补码','Session top-ups'),format(state.freeLedger.topUps))+setting(t('本场保险净额','Session insurance'),net(state.freeLedger.payouts-state.freeLedger.premiums)):''}
        ${r.result?.insurance ? setting(t('本手保费 / 赔付','Premium / payout'),format(r.result.insurance.premium)+' / '+format(r.result.insurance.payout)):''}
        ${btn('profile',icon('chart')+t('Me · 翻前统计','Me · Preflop stats')+icon('chevron'),'row')}
        ${ledger}${eventLog(r,lang,state.changes)}`
      return wrap(t('第 '+round+' 场','Session '+round)+' · #'+number,body)
    }
    case 'tempo': return wrap(t('对战节奏','Game pace'),
      speedPicker(prefs,t)+'<p>'+t('按上一步动作停留，换街时再多留 0.45 秒。','Adaptive pacing holds each public action on screen. A new street adds 0.45 s.')+'</p>'+
      paceGuide(t)+'<p>'+t('快捷选择同时调整对战和旁观。逐步模式由你逐个推进对手行动。','Presets apply to play and spectating. Step advances one opponent at a time.')+'</p>'+
      btn('settings',t('分别设置间隔','Customize intervals')+icon('chevron'),'secondary'))
    case 'settings': {
      const time = (id,values) => `<select name="${id}">${values.map(x=>
        opt(x,x===adaptive?t('按动作分档','Adaptive'):x?x/1000+t(' 秒',' s'):t('立即','Instant'),prefs[id])).join('')}</select>`
      const toggle = id => `<input type="checkbox" name="${id}" ${prefs[id]?'checked':''}>`
      return wrap(t('牌桌设置','Table settings'),[
        setting(t('界面语言','Language'),picker('lang',{zh:'简体中文',en:'English'},prefs.en?'en':'zh')),
        setting(t('减少动态效果','Reduce motion'),toggle('reduced')),
        setting(t('牌桌音效','Table sounds'),`<span class="volume"><input type="range" name="volume" min="0" max="100" step="5" style="--fill:${prefs.volume??0}%" value="${prefs.volume??0}"><output>${prefs.volume??0}%</output></span>`),
        setting(t('降低透明度','Reduce transparency'),toggle('opaque')),
        setting(t('逐步模式','Step mode'),toggle('manual')),
        '<small>'+t('开启后手动推进对手行动和下一手，暂停自动跳过。','Advance opponents and new hands manually. Auto-skip is suspended.')+'</small>',
        setting(t('对手行动间隔','Opponent interval'),time('pace',intervals)),
        setting(t('弃牌后','After fold'),picker('fold',{watch:t('继续旁观','Watch'),skip:t('跳过本手','Skip'),ask:t('每次选择','Ask me')},prefs.fold)),
        setting(t('旁观间隔','Spectator interval'),time('watch',intervals)),
        setting(t('键盘快捷键','Keyboard shortcuts'),toggle('keys')),
        '<small>'+t('F 弃牌 · C 过牌或跟注 · R 下注或加注 · T 发言 · S 跳过 · N 下一手','F Fold · C Check/call · R Bet/raise · T Chat · S Skip · N Deal')+'</small>',
        setting(t('自动下一手','Auto-deal'),toggle('auto')),
        setting(t('结算停留','Result duration'),time('delay',delays)),
        `<div class="setting" role="group" aria-labelledby="preset-label"><span id="preset-label">${t('快捷下注 · 底池 %','Presets · Pot %')}</span>
          <span class="numbers">${prefs.presets.map((n,i)=>num('p'+i,n,1,500,t('底池百分比 ','Pot percentage ')+(i+1))).join('')}</span></div>`,
        setting(t('自动补码','Auto top-up'),toggle('refill')),
        setting(t('低于 / 补至（BB）','Below / Target (BB)'),`<span class="numbers">${num('below',prefs.below,1,1000,t('补码触发值（BB）','Top-up threshold in BB'))}${num('target',prefs.target,1,1000,t('补码目标（BB）','Top-up target in BB'))}</span>`),
        setting(t('开发者模式 · 仅本次打开','Developer · this session'),toggle('developer')),
        '<p>'+t('自动补码在结算后生效，扣除桌外余额，受本桌上限限制。开发者模式将显示包含未公开底牌的内部数据。','Top-ups respect your balance and table limit. Developer mode reveals private data, including hole cards.')+'</p>',
      ].join(''),ok())
    }
    case 'help': return wrap(t('怎么玩','How to play'),`
      <h3>${t('9 人或 12 人无限注德州','9- or 12-seat no-limit Hold’em')}</h3>
      <p>${t('你坐在牌桌正下方。带 D 的圆形标记是庄位，SB / BB 是小盲与大盲。每手换庄，按顺时针行动。轮到你时牌桌会一直等待。','Your seat is at the bottom. D is the button, SB and BB are blinds. Action moves clockwise. There is no timer.')}</p>
      <h3>${t('行动顺序和节奏','Turn order and pace')}</h3>
      <p>${t('牌桌顶部依次显示刚才的动作、当前玩家和后续顺序。加注后，未跟足的玩家要再次表态。点「暂停」可以停下来读牌，「下一步」只推进一位对手。点时钟可切换节奏。分档按已公开的动作停留，弃牌最快，全下最久。回到概览或打开侧栏面板都会暂停对战。','The top bar shows the last action, the current player and who follows. A raise brings players who owe chips back into the order. Pause to read, step through one opponent or select the clock to change pace. Adaptive pacing shows folds briefly and holds all-ins longest. The dashboard and sidebar panels pause play.')}</p>
      <p>${t('牌桌上方的「自动下一手」默认开启，两种模式共用。结算倒计时期间可以关闭，或在设置里调整停留时间。切换窗口或最小化后，牌局继续到下一次需要你决定为止。浏览器休眠时计时可能延后。','Auto-deal is on by default for both modes. Switch it off at the table, even during the countdown, or adjust the delay in Settings. Play continues in the background until your next decision. A sleeping tab may delay play.')}</p>
      <h3>${t('下注与亮牌','Betting and showing')}</h3>
      <p>${t('等待时可预选有注则弃、过牌或按当前金额跟注，再点一次取消。金额变化会取消预选跟注或过牌。全下始终需要确认。','While waiting, preselect fold to bet, check or call at the current price. Click again to clear. Check and call clear if the price changes. All-ins always require confirmation.')}</p>
      <p>${t('按跟注补足差额，或在无人下注时过牌。加注金额是本轮总投入。切换到 BB 后可输入小数，折算后须为整数筹码。加减按钮每次调整半个大盲。比例按钮以跟注后的底池为基数。','Call to match or check for free. Enter the street total in chips or decimal BB, equivalent to whole chips. Use −/+ for half a big blind. Raise presets add a fraction of the pot after calling.')}</p>
      <p>${t('其他人全弃时可选择只亮一张。到摊牌时，盖牌会放弃仍在争夺的底池。全下后自动亮牌并发完公共牌。','When everyone folds you may show one or both cards. Mucking forfeits contested pots. All-in showdowns run out automatically.')}</p>
      <h3>${t('局间补码','Topping up between hands')}</h3>
      <p>${t('每手结算后可以补码。若有对手超过买入上限，你可以补到本手最深对手的筹码量，差额从桌外余额扣除。自动补码只按设置的目标执行。','After settlement, you can top up to the higher of the buy-in limit or the deepest opponent’s final stack, using your off-table balance. Auto top-up follows your chosen target.')}</p>
      <h3>${t('两种模式','Two modes')}</h3>
      <p>${t('自由模式的普通桌为单板。自选桌可选买入深度、指定对手、开启特殊规则。生涯模式保留 50 名对手的资产和记忆，牌局结束后在资产页确认推进一天。','Free play includes standard and custom games. Custom tables support variable stacks, a chosen opponent and optional rules. Career tracks 50 rivals. Advance the day from Assets after a hand.')}</p>
      <p>${t('生涯模式每桌最低买入为 '+tuning.min+' BB。资金不够时可降低盲注。总资产低于 '+format(floor)+' 时，可在概览或资产页领取 '+format(cash)+' 救济金，每游戏日一次。','Career tables require at least '+tuning.min+' BB. Lower the blinds if needed. With less than '+format(floor)+' in total assets, claim '+format(cash)+' from the dashboard or Assets once per game day.')}</p>
      <h3>${t('活盲、双板和保险','Straddle, two boards and insurance')}</h3>
      <p>${t('仅枪口位能在发牌前下 2 BB 活盲。两人争池、全下锁定且还有公共牌未发时，双方独立选择是否发两次。双方同意则分两板，否则符合条件的领先者可以选择保险。保费及赔付均从桌外结算。','UTG may post a 2 BB live straddle before the deal. Heads-up all-ins with cards remaining require both players to agree to two boards. Otherwise the eligible leader may insure their investment. Premiums and payouts use off-table funds.')}</p>
      <h3>${t('牌谱与资产','Review and assets')}</h3>
      <p>${t('点底池看分池，点牌谱按原桌型回放、切换明细或收藏手牌。自由模式手后即可分析。生涯当日可看当时公开内容，次日解锁完整底牌、决策和导出。注资及保险与扑克盈亏分开记录。','Select the pot for a breakdown. Open History to replay the table, inspect details or save a favourite. Free play unlocks analysis after each hand. Career shows the original view until the next game day unlocks cards, decisions and exports. Insurance and funding are tracked separately.')}</p>
      <h3>${t('继续对战','Keep playing')}</h3>
      <p>${t('点左下角 Me 查看翻前统计，点桌上自己的头像看本场净额，点对手头像写私人备注。结算后可继续或离桌更换桌型。进度存在当前浏览器，关闭后从原文件继续。','Select Me in the sidebar for preflop stats, your seat for session results or a rival for notes. After settlement you can leave to change table size. Resume in the same browser and file.')}</p>`)
  }
}

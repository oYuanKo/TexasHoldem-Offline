import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preferences } from '../web/preferences.js'
import { adaptive } from '../web/flow.js'
import { panel } from '../web/panels.js'
import { labels } from '../web/table.js'
import { key, openSession, slotInfo } from '../web/session.js'

test('corrupt preferences cannot create controls or persist developer access',()=>{
  const defaults=preferences(null)
  for(const raw of ['{','null','[]','1']) assert.deepEqual(preferences(raw),defaults)
  const saved={developer:true,keys:'true',refill:1,auto:'false',delay:-1,pace:-2,
    below:'10',target:1500,volume:101,fold:'unknown',presets:[1,2,'invalid']}
  assert.deepEqual(preferences(JSON.stringify(saved)),defaults)
  assert.deepEqual(preferences(JSON.stringify({below:100,target:30})),defaults)
})

test('migration preserves deliberate choices and fills the fourth preset once',()=>{
  const old={pace:500,watch:250,delay:3000,auto:false,en:true,presets:[33,50,100]}
  const migrated=preferences(JSON.stringify(old))
  assert.equal(migrated.pace,adaptive)
  assert.equal(migrated.watch,adaptive)
  assert.equal(migrated.delay,5000)
  assert.equal(migrated.auto,true)
  assert.equal(migrated.en,true)
  assert.deepEqual(migrated.presets,[33,50,75,100])
  const current={...migrated,auto:false,pace:2000,watch:0,delay:0,below:5,target:10,volume:45}
  assert.deepEqual(preferences(JSON.stringify(current)),current)
})

test('private snapshot has a warning in both languages and note contents stay text',()=>{
  const note='</textarea><b>demo</b> & "'
  for (const en of [true,false]) {
    const ctx={lang:labels({en}),prefs:preferences(null),state:{notes:{p1:note}},items:[]}
    assert.match(panel('dump','',ctx),en?/private notes/:/私人备注/)
    const html=panel('note','p1',ctx)
    assert.match(html,/&lt;\/textarea&gt;&lt;b&gt;demo/)
    assert(!html.includes(note))
  }
})

for (const mode of ['free','career']) test(mode+' rejects damaged funds without overwriting the original slot',()=>{
  const storage={getItem(){return this.value??null},setItem(_,v){this.value=v}}
  const game=openSession(storage,1,mode,{lobby:true})
  game.enter({bb:10,buy:1000,special:true})
  const good=storage.value
  const corruptions=mode==='career' ? [
    d=>d.book.sitting.p0--,d=>d.total++,d=>d.book.day++,d=>d.number++,
  ]:[d=>d.wallet.p0=-1,d=>d.wallet.p1=0.5,d=>d.refilled=-1]
  for (const corrupt of corruptions) {
    const d=JSON.parse(good)
    corrupt(d)
    const changed=storage.value=JSON.stringify(d)
    assert.deepEqual(slotInfo(changed,key(1,mode),mode),{error:true})
    assert.throws(()=>openSession(storage,1,mode),/Invalid or incompatible save/)
    assert.equal(storage.value,changed)
  }
  storage.value=good
  assert.deepEqual(openSession(storage,1,mode).read(),game.read())
})

import { key as saveKey, slotInfo } from './session.js'
import { preflop } from './preflop.js'

// Each browser transaction compares the saved generation before publishing the
// current hand, newly finished hand and its index together. No network requests.
const database = () => new Promise((resolve,reject)=>{
  const request = indexedDB.open('texa-local',1)
  request.onupgradeneeded = ()=>{
    for (const name of ['tables','records','index']) request.result.createObjectStore(name)
  }
  request.onsuccess = ()=>resolve(request.result)
  request.onerror = ()=>reject(request.error)
})
function get(db,table,id) {
  return new Promise((resolve,reject)=>{
    const request=db.transaction(table).objectStore(table).get(id)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
// Long-lived archives have many repeated keys, seat layouts and observations.
// Compress finished records once. The hot state and date index stay readable
// without decoding history. Original uncompressed records remain compatible.
async function pack(record) {
  if (!globalThis.CompressionStream || !globalThis.DecompressionStream) return record
  const data=new Blob([JSON.stringify(record)]).stream().pipeThrough(new CompressionStream('gzip'))
  return {gzip:await new Response(data).arrayBuffer()}
}
async function unpack(value) {
  if (!value?.gzip) return value
  const data=new Blob([value.gzip]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(data).json()
}

const handRange=key=>IDBKeyRange.bound([key,0],[key,Number.MAX_SAFE_INTEGER])
const readRaw=(base,key)=>base ? base.raw : localStorage.getItem(key)

const changed = () => Error('另一窗口已更新存档，请重新载入。 / Save changed in another window.')

// A slot can be deleted and reused with the same hand numbers in a second tab.
// Read the archive and its generation together, before applying unlock rules.
function history(db,key,generation,table,number) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['tables',table])
    const version=tx.objectStore('tables').get(key)
    const store=tx.objectStore(table)
    const request=table==='records' ? store.get([key,number]) : store.getAll(handRange(key))
    tx.oncomplete=()=>{
      if ((version.result?.generation??0)!==generation) reject(changed())
      else resolve(request.result)
    }
    tx.onabort=()=>reject(tx.error??Error('无法读取牌谱 / History unavailable'))
  })
}

// Keep the generation on deletion so a stale tab cannot write the old hand
// back, even after someone has already started another game in this slot.
function write(db,key,generation,raw,updateHistory) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['tables','index','records'],'readwrite',{durability:'strict'})
    const tables=tx.objectStore('tables')
    const check=tables.get(key)
    let stale=false
    check.onsuccess=()=>{
      if ((check.result?.generation??0)!==generation) {
        stale=true
        tx.abort()
        return
      }
      tables.put({raw,generation:generation+1},key)
      updateHistory(tx.objectStore('records'),tx.objectStore('index'))
    }
    tx.oncomplete=resolve
    tx.onabort=()=>reject(stale ? changed() : Error('存档操作失败，请检查存储空间。 / Save operation failed. Check storage.'))
  })
}

export async function deleteSlot(slot,mode,generation) {
  const key=saveKey(slot,mode)
  const db=await database()
  try {
    await write(db,key,generation,null,(records,index)=>{
      const range=handRange(key)
      records.delete(range)
      index.delete(range)
    })
    localStorage.removeItem(key)
  } finally {db.close()}
}

export async function browserStore(key) {
  const db=await database()
  let base,raw
  try {
    base=await get(db,'tables',key)
    raw=readRaw(base,key)
  } catch (err) {
    db.close()
    throw err
  }
  let generation=base?.generation??0
  const pending=new Map()
  let dirty=false
  return {
    durableSteps:true,
    getItem:id=>id===key?raw:null,
    setItem(id,value) {
      if (id!==key) throw Error('存档不匹配 / Wrong save')
      raw=value
      dirty=true
    },
    stage(record) {pending.set(record.number,record)},
    record:async number=>unpack(await history(db,key,generation,'records',number)),
    index:async()=>(await history(db,key,generation,'index')).reverse(),
    close:()=>db.close(),
    async flush() {
      if (!dirty) return
      const current=raw
      const records=new Map()
      for (const [n,r] of pending) records.set(n,await pack(r))
      await write(db,key,generation,current,(archive,index)=>{
        for (const [number,r] of pending) {
          archive.put(records.get(number),[key,number])
          const {day,date,round,view,assets,ev,net}=r
          const publicSeats=view.seats.map((s,i)=>({id:s.playerId,shown:s.shown,net:view.result.seats[i].net,folded:s.folded}))
          index.put({day,date,number,round,full:!!r.private,hole:view.hole,board:view.board,board2:view.board2,publicSeats,net,ev,assets,
            delta:view.result.seats[0].net,ids:view.seats.map(s=>s.playerId),preflop:preflop(view)},[key,number])
        }
      })
      generation++
      pending.clear()
      dirty=false
    },
  }
}
export async function loadSlots(mode) {
  const db=await database()
  try {
    return await Promise.all([1,2,3].map(async n=>{
      const key=saveKey(n,mode)
      const base=await get(db,'tables',key)
      const info=slotInfo(readRaw(base,key),key,mode)
      return info && {...info,generation:base?.generation??0}
    }))
  } finally {db.close()}
}

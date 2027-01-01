import { adaptive } from './flow.js'

export const intervals=[adaptive,0,250,500,850,1000,1200,1500,1800,2000,2500,3000,4000,5000]
export const delays=[0,1500,3000,5000,8000,10000]

const defaults={
  en:false,bb:false,pace:adaptive,watch:adaptive,manual:false,paceVersion:3,fold:'watch',auto:true,autoVersion:1,delay:5000,keys:false,
  reduced:false,opaque:false,volume:0,presets:[33,50,75,100],refill:false,below:30,target:100,
}
const inRange=(n,max,min=1)=>Number.isSafeInteger(n) && n>=min && n<=max

// Keep settings separate from save data. Only known keys with valid values
// can affect controls or the clock. Developer access is never persistent.
export function preferences(raw) {
  const prefs={...defaults,presets:[...defaults.presets]}
  let saved
  try {saved=JSON.parse(raw)} catch {return prefs}
  if (!saved || typeof saved!=='object' || Array.isArray(saved)) return prefs
  for (const field of ['en','bb','manual','keys','reduced','opaque','refill'])
    if (typeof saved[field]==='boolean') prefs[field]=saved[field]
  if (saved.autoVersion===defaults.autoVersion && typeof saved.auto==='boolean') prefs.auto=saved.auto
  if (['watch','skip','ask'].includes(saved.fold)) prefs.fold=saved.fold
  if (inRange(saved.volume,100,0)) prefs.volume=saved.volume
  if (inRange(saved.below,1000) && inRange(saved.target,1000,saved.below)) {
    prefs.below=saved.below
    prefs.target=saved.target
  }
  // Previous releases saved the old defaults even after unrelated edits.
  for (const [field,old] of Object.entries({pace:500,watch:250,delay:3000})) {
    const value=saved[field]
    if (!saved.paceVersion && value===old) continue
    if (field!=='delay' && saved.paceVersion!==defaults.paceVersion && value===2000) continue
    if ((field==='delay'?delays:intervals).includes(value)) prefs[field]=value
  }
  const sizes=saved.presets
  if (Array.isArray(sizes) && [3,4].includes(sizes.length) && sizes.every(n=>inRange(n,500))) {
    if (sizes.length===3) {
      const extra=[75,100,50,33].find(n=>!sizes.includes(n))
      const i=sizes.findIndex(n=>n>extra)
      sizes.splice(i<0?sizes.length:i,0,extra)
    }
    prefs.presets=sizes
  }
  return prefs
}

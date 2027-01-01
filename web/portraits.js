import { studio } from './portrait-render.js'

// Species, backdrop, fur, secondary colour, collar and head tilt.
// All appearance data is keyed by public identity, independent of strategy.
const cast = [
  ['bear',    0x52cccd, 0xffffff, 0xa3c7dc, 0x079998, -5],
  ['fox',     0xb09bfa, 0xff973e, 0xc13a1c, 0x272b46,  6],
  ['bunny',   0xfb91ad, 0xfff9f6, 0xdab1be, 0xe14781, -7],
  ['raccoon', 0xfbb958, 0xb2bace, 0x4f586f, 0x096797, -4],
  ['chick',   0x6bbdf9, 0xffe760, 0xee881a, 0xef5545,  8],
  ['cat',     0xffad84, 0xc4a4ff, 0x7059ab, 0x7741ad,  6],
  ['frog',    0x6faff8, 0xa8e95f, 0x329955, 0x1b7667, -6],
  ['panda',   0x76d3ae, 0xfffefe, 0xc1bfd0, 0xee5a36,  3],
  ['shiba',   0x84c1f1, 0xffbd6b, 0xd46029, 0xdb3544, -4],
  ['penguin', 0xec99bf, 0x536c9d, 0x162341, 0xe84250, -7],
  ['puppy',   0x81dfd5, 0xffd9a1, 0xbd7053, 0xd74a5f,  5],
  ['pig',     0xc196ed, 0xffb6bb, 0xd85e86, 0x733e9c, -3],
  ['tiger',   0x56ceb5, 0xffb53c, 0xde621f, 0x28415f,  4],
  ['koala',   0xff937a, 0xa8c0db, 0x637ca6, 0xc14847, -5],
  ['deer',    0xf8c678, 0xd88f64, 0x8a4932, 0x32715e,  5],
  ['owl',     0x8293d8, 0x805984, 0x3c2a55, 0xe3952c, -3],
]
const milk = 0xfff5dd, ink = 0x292137, pink = 0xff8396, gold = 0xffac2a

function model(index, outfit, mood) {
  const [animal, bg, fur, accent, collar, tilt] = cast[index]
  const is = (...types) => types.includes(animal)
  const bird = is('owl','penguin','chick'), cat = is('cat','tiger')
  const backdrop = outfit ? cast[(index+outfit*5)%16][1] : bg
  const fabric = outfit ? cast[(index+outfit*7)%16][4] : collar
  const { solid, finish } = studio(backdrop, tilt, Math.sign(tilt)*(outfit%2 ? -.2 : .16))
  const surface = (x,y) => {
    const t = (y-54)/32
    return 28*Math.sqrt(Math.max(0,(1-t*t)*(1+.13*t)**2 - (x/37)**2))
  }

  solid(0,101,-7,32,28,24,fabric)
  solid(0,86,-3,28,7,21,collar)
  solid(0,89,17,4,4,2,gold)
  function paint(X, y) {
    const x = Math.abs(X)
    if (cat) {
      const stripe = is('tiger') ? 0x63342b : accent
      if (x < 4.5 && y < 41-x*x*.42 || Math.abs(x-13) < (38-y)*.31 ||
        x > 26+Math.abs(y-56)*2.2 || x > 26+Math.abs(y-67)*2.2) return stripe
    }
    if (animal === 'panda' && ((x-16-(y-53)*.3)/11)**2+((y-53)/14)**2 < 1) return ink
    if (animal === 'raccoon' && ((x-17+(y-53)*.35)/17)**2+((y-53)/10)**2 < 1) return 0x3c3443
    if (animal === 'fox' && y > 64-.019*x*x) return milk
    if (animal === 'shiba' && (y > 64-.006*x*x || ((x-16)/5)**2+((y-39)/3)**2 < 1)) return milk
    if (animal === 'puppy' && x < 5+.004*(y-37)**2) return milk
    if (animal === 'penguin' && ((x-10)/18)**2+((y-62)/23)**2 < 1) return milk
    if (animal === 'deer' && ((x-14)**2+(y-36)**2<10 || (x-6)**2+(y-30)**2<6)) return milk
    if (((x-22)/6)**2+((y-63)/3.5)**2 < 1) return pink
    return fur
  }
  solid(0,54,0,37,32,28,paint,0,.13)
  const eyeY = is('frog') ? 39 : is('koala','fox') ? 49 : 52
  const eyeX = is('frog') ? 18 : 15
  const eyeZ = is('frog') ? 27 : surface(eyeX,eyeY)
  for (const d of [-1,1]) {
    if (is('bunny')) {
      solid(d*16,24,-3,10,24,9,fur,-4*d)
      solid(d*16,23,3,5,18,4,pink,-3*d)
    } else if (is('cat','fox','shiba','raccoon','owl','pig')) {
      solid(d*24,30,-1,14,20,10,is('raccoon','fox') ? ink : fur,-6*d,.77)
      solid(d*25,28,6,8,13,5,is('fox','raccoon') ? milk : pink,-4*d,.67)
    } else if (is('deer')) {
      solid(d*19,23,-1,4,14,4,0x65362b,-3*d)
      solid(d*25,20,-2,3.5,7,3.5,0x65362b,-6*d)
      solid(d*30,35,0,12,9,8,fur,-5*d)
      solid(d*31,35,5,8,5,4,milk,-4*d)
    } else if (is('penguin')) solid(d*35,53,2,7,14,10,pink)
    else if (is('puppy')) solid(d*31,47,9,10,24,12,0x83503d,d*5,.2)
    else if (is('chick')) solid(d*5,22,0,6,12,6,fur,-6*d)
    else if (is('frog')) solid(d*18,38,12,16,17,13,fur)
    else {
      const r = is('koala') ? 17 : 12
      solid(d*27,32,-3,r,r,10,is('panda')?ink:fur)
      solid(d*27,32,3,r-5,r-5,6,is('panda') ? 0x51364a : pink)
    }

    const x = eyeX*d
    if (mood === 'cool') {
      solid(x,eyeY,eyeZ+5,13,11,4,0x1d1d37,0,-.25,.24)
      solid(x-2,eyeY-4,eyeZ+8.5,5,1.5,.7,0xa6cdf2,-1)
      solid(x-6,eyeY-1,eyeZ+8.4,1,1.3,.8,milk)
    } else {
      const socket = is('owl','frog','raccoon','panda')
      if (socket) {
        if (is('owl')) solid(x,eyeY,eyeZ-2,16,17,7,gold)
        const r = is('owl') ? 14 : is('frog') ? 11 : 8.5
        solid(x,eyeY,eyeZ,r,r+1,is('owl')?6:5,milk)
      }
      const pupil = eyeZ + (socket ? 3.7 : 1)
      if (mood === 'smile') {
        for (let i=-3;i<=3;i++) solid(x+2*i,eyeY-2+i*i*.52,pupil+2,2,2,2,ink)
      } else {
        const r = mood === 'wow' || is('owl') ? 7 : 5.7
        solid(x,eyeY,pupil,r,r+1,4.8,0x201829,0,0,.72)
        solid(x-1.8,eyeY-2.5,pupil+4.3,1.6,1.6,1.2,0xffffff)
        solid(x+2.3,eyeY+2.4,pupil+4,.85,.85,.85,0xa5beff)
      }
      if (mood === 'wow') solid(x,eyeY-12,pupil+2,4,1.5,1.5,ink)
      if (mood === 'frown') solid(x,eyeY-10,pupil+3,4,3,2,is('panda')?milk:ink,-d*5)
    }
  }
  if (mood === 'cool') solid(0,eyeY-4,eyeZ+4,19,2,2,ink)

  const pig = is('pig'), koala = is('koala')
  if (bird) solid(0,63,29,9,7,7,gold,0,-.28)
  else if (pig) {
    solid(0,63,28,13,9,7,pink)
    for (const d of [-1,1]) solid(4.7*d,63,34,2.4,3.7,1.3,0x982f55)
  } else if (!is('frog')) {
    solid(0,66,24,14,11,8,milk)
    solid(0,61,31,koala?7:5.6,koala?9:4,4,is('cat','bunny')?pink:ink,0,-.24,.29)
  }
  const y = bird ? 64 : pig ? 75 : koala ? 73 : is('frog') ? 61 : 70
  const z = bird ? 36 : pig ? 25 : koala ? 30 : is('frog') ? 28 : 31
  if (mood === 'wow') solid(0,y,z,4,koala||pig?3.5:5,2,ink)
  else {
    const smile = mood === 'smile', frown = mood === 'frown'
    const span = (smile || is('frog')) && !pig ? 10 : 6
    for (let i=-span;i<=span;i++) {
      const t = i / span
      const curve = frown ? 4*t*t : smile || is('frog') ? 3-5*t*t : 1.8*Math.sin(Math.abs(t)*Math.PI)
      solid(i,y+curve,z-2*t*t,1.4,1.4,1.4,ink)
    }
  }

  const lift = is('frog') ? 6 : 0
  if (outfit === 1) {
    solid(0,24-lift,8,23,10,18,fabric)
    solid(0,14-lift,8,5,4,5,milk)
    solid(0,29-lift,18,21,3,11,fabric)
  } else if (outfit === 2) {
    for (const d of [-1,1]) solid(-19+8*d,28-lift,18,8,9,6,fabric,0,-.12)
    solid(-19,28-lift,22,5,5,4,gold)
  } else if (outfit === 3 || !outfit && is('pig')) {
    const colour = outfit ? fabric : gold
    for (const d of [-1,0,1]) solid(d*10,20,11,6,d?10:14,6,colour,-4*d,.43)
    solid(0,25,12,16,5,10,colour)
    solid(0,23,21,3.5,4,3,outfit?gold:pink)
  } else if (outfit === 4) {
    solid(0,21,3,21,12,15,0x253355)
    solid(0,27,8,27,4,19,fabric)
    solid(0,22,18,5,5,4,gold)
  }
  return finish()
}

const cache = new Map()
const moods = new Set(['calm','smile','wow','cool','frown'])
export function portrait(playerId, mood='calm') {
  const id = Number(playerId.slice(1))
  const career = playerId.startsWith('c') && id>=1 && id<=50 && Number.isInteger(id)
  const index = career ? (id-1)%15+1 : cast[id] ? id : 0
  const outfit = career ? Math.ceil(id/15) : 0
  if (!moods.has(mood)) mood = 'calm'
  const key = `${outfit}/${index}/${mood}`
  if (!cache.has(key)) cache.set(key,model(index,outfit,mood))
  return `<img src="${cache.get(key)}" alt="" decoding="sync" style="display:block;width:100%;height:100%">`
}

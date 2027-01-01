// Short filtered noise bursts, generated locally. No samples or music.
let context,noise

export function unlockSound(volume) {
  if (!volume || !window.AudioContext) return
  try {
    context??=new AudioContext()
    if (context.state==='suspended') context.resume().catch(()=>{})
    if (!noise) {
      noise=context.createBuffer(1,Math.ceil(context.sampleRate*.16),context.sampleRate)
      const samples=noise.getChannelData(0)
      // Keep sound generation independent of the game's random streams.
      let seed=777
      for (let i=0;i<samples.length;i++) {
        seed=seed*16807%2147483647
        samples[i]=seed/1073741824-1
      }
    }
  } catch { /* Audio is optional on hosts with playback disabled. */ }
}

const effects={
  deal:[[0,3600,.11,.32],[.06,4800,.08,.18]],
  check:[[0,420,.06,.85],[.08,510,.05,.65]],
  chips:[[0,2650,.045,.47],[.028,4200,.04,.25]],
  turn:[[0,980,.155,.8]],
  payout:[[0,3100,.06,.32],[.05,1900,.08,.36],[.085,3800,.06,.32],[.15,2600,.08,.4]]
}

export function sound(effect,volume) {
  if (!volume || !noise || context.state!=='running' || document.hidden) return
  const start=context.currentTime
  for (const [delay,hz,length,peak] of effects[effect]) {
    const at=start+delay,src=context.createBufferSource(),band=context.createBiquadFilter(),gain=context.createGain()
    src.buffer=noise
    band.type='bandpass'
    band.frequency.value=hz
    band.Q.value=effect==='turn'?10:effect==='deal'?.75:3
    gain.gain.setValueAtTime(0,at)
    gain.gain.linearRampToValueAtTime(volume*.01*peak,at+.006)
    gain.gain.exponentialRampToValueAtTime(.0001,at+length)
    src.connect(band).connect(gain).connect(context.destination)
    src.start(at,0,length)
  }
}

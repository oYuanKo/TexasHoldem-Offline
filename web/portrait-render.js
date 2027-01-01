// Orthographic clay renderer. Screen y increases downwards; +z faces the camera.
// Analytic intersections and a shared depth buffer work without WebGL or a network.
const side = 144
const pixel = 100 / side
const byte = x => x < 0 ? 0 : x > 255 ? 255 : x

export function studio(backdrop, tilt, yaw) {
  const roll = tilt * Math.PI / 180
  const cs = Math.cos(roll), sn = Math.sin(roll)
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const count = side * side
  const depth = new Float32Array(count).fill(-100)
  const colours = new Uint32Array(count)
  const light = new Float32Array(count)
  const gloss = new Float32Array(count)

  // A solid of elliptical cross section. Offset the upper and lower poles
  // and taper the cross sections for swept ears, tufts, beaks and brows.
  function solid(x, y, z, rx, ry, rz, material, skew = 0, taper = 0, shine = .05) {
    const mid = c*x + s*z, front = c*z - s*x
    const w2 = (c*rx)**2 + (s*rz)**2
    const slope = c*s*(rz*rz-rx*rx) / w2
    const height = rx*rz / Math.sqrt(w2)
    const cx = 50 + cs*mid - sn*(y-50), cy = 50 + cs*(y-50) + sn*mid
    const w = Math.sqrt(w2) * (1 + Math.abs(taper)) + Math.abs(skew)
    const dx = w + Math.abs(sn)*ry, dy = ry + Math.abs(sn)*w
    const left = Math.max(0, Math.floor((cx-dx)/pixel)), right = Math.min(side, Math.ceil((cx+dx)/pixel))
    const top = Math.max(0, Math.floor((cy-dy)/pixel)), bottom = Math.min(side, Math.ceil((cy+dy)/pixel))
    for (let j=top; j<bottom; j++) {
      const v = (j+.5)*pixel - cy
      for (let i=left; i<right; i++) {
        const u = (i+.5)*pixel - cx
        const t = (cs*v - sn*u)/ry
        if (Math.abs(t) >= 1) continue
        const a = cs*u + sn*v - c*skew*t
        const scale = 1 + t*taper
        const r2 = (1-t*t)*scale*scale - a*a/w2
        if (r2 <= 0) continue
        const root = Math.sqrt(r2)
        const d = front - s*skew*t + slope*a + height*root
        const k = j*side+i
        if (d <= depth[k]) continue
        depth[k] = d
        // Derivatives of the front surface along the two image axes.
        const nx = height*a/(w2*root)-slope
        const ny = ((s-c*nx)*skew + height*scale*(t*scale-taper*(1-t*t))/root)/ry
        const nz = 1 / Math.sqrt(1+nx*nx+ny*ny)
        const X = (cs*nx-sn*ny)*nz, Y = (sn*nx+cs*ny)*nz
        const key = -.46*X-.68*Y+.57*nz
        const rim = Math.max(0, .77*X-.64*Y-.18*nz)
        light[k] = .68 + .41*key + .15*Y + .21*rim
        const dot = Math.min(1, Math.max(0,-.26*X-.38*Y+.888*nz))
        gloss[k] = (shine*dot**(shine > .3 ? 36 : 16) + .15*rim**4 + .11*(1-nz)**3)*255
        colours[k] = typeof material === 'number' ? material :
          material(c*(a+c*skew*t) - s*(d-front), y+t*ry)
      }
    }
  }

  // A top-down 24-bit BMP keeps the same path in a browser and offline Node tests.
  // The stride is aligned because side is divisible by four.
  function finish() {
    const bytes = new Uint8Array(54 + count*3)
    const info = new DataView(bytes.buffer)
    const int = (at,n) => info.setInt32(at,n,true)
    bytes[0] = 66; bytes[1] = 77
    int(2,bytes.length); int(10,54); int(14,40); int(18,side); int(22,-side)
    int(26,1 | 24<<16)
    // Nearer surfaces wrap a soft contact shadow around the eye sockets,
    // muzzle and ear attachments. Occluders toward the key light weigh more.
    const samples = [-2*side-2,-3*side,-3,2,2*side,-6*side-5,-7*side,-7,6,6*side]
    for (let k=0; k<count; k++) {
      let base = colours[k], l = light[k], g = gloss[k]
      if (depth[k] < -99) {
        const x = k%side / side, y = Math.floor(k/side) / side
        base = backdrop
        l = 1.04 - .26*y - .05*x
        g = 42*Math.max(0,1-((x-.3)**2+(y-.25)**2)*2)
      } else {
        let shade = 0
        for (const offset of samples) {
          const gap = depth[k+offset]-depth[k]
          if (gap > 1.9 && gap < 24) shade += Math.min(1,(gap-1.9)*.36) * (offset<0 ? .044 : .022)
        }
        l *= 1-shade
      }
      const p = 54+3*k
      bytes[p] = byte((base&255)*l+g+14*(1-l))
      bytes[p+1] = byte(((base>>8)&255)*l+g)
      bytes[p+2] = byte((base>>16)*l+g+8*(1-l))
    }
    return URL.createObjectURL(new Blob([bytes],{type:'image/bmp'}))
  }
  return { solid, finish }
}

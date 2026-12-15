export function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function paintForest(c, small) {
  const w = small ? 1050 : 820,
    h = small ? 204 : 930,
    rand = random(3856)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  c.width = w
  c.height = h
  function wash(top, bottom, a, b) {
    const g = ctx.createLinearGradient(0, a, 0, b)
    g.addColorStop(0, top)
    g.addColorStop(1, bottom)
    return g
  }
  const colors = getComputedStyle(c)
  const color = (name) => colors.getPropertyValue(name).trim()
  ctx.fillStyle = wash(color('--sky'), color('--horizon'), 0, h * 0.74)
  ctx.fillRect(0, 0, w, h)
  const glow = ctx.createRadialGradient(w * 0.72, h * 0.69, 2, w * 0.72, h * 0.69, w * 0.7)
  glow.addColorStop(0, '#efcd8882')
  glow.addColorStop(0.8, '#a6c39c08')
  glow.addColorStop(1, '#a6c39c00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
  const ridge = (f, n = 11) => {
    let v = Array.from({ length: n + 1 }, () => rand() - 0.5)
    return (x) => {
      let p = (x / w) * n,
        i = Math.floor(p),
        d = p - i
      return ((v[i] || 0) * (1 - d) + (v[i + 1] || 0) * d) * f
    }
  }
  function fir(x, y, size) {
    ctx.beginPath()
    ctx.moveTo(x, y - size)
    let width = size * (0.115 + rand() * 0.07)
    for (let j = 0; j < 2; j++) {
      let sign = j === 0 ? 1 : -1
      if (j === 1) ctx.moveTo(x, y - size)
      for (let k = 1; k <= 14; k++) {
        let t = k / 14,
          tx = x + sign * width * t * (0.6 + rand() * 0.5),
          ty = y - size + t * size
        ctx.lineTo(tx, ty)
        ctx.lineTo(x + sign * width * t * 0.34, ty - size * 0.04)
      }
      ctx.lineTo(x, y + 2)
      ctx.closePath()
    }
    ctx.fill()
  }
  const palette = color('--ridges').split(/\s+/)
  for (let i = 0; i < palette.length; i++) {
    let high = ridge(h * 0.108, 5),
      mid = ridge(h * 0.029, 24),
      lo = ridge(h * 0.012, 90),
      fine = ridge(h * 0.005, 176)
    const land = (x) =>
      (small ? 0.6 : 0.726) * h +
      h * 0.05 * i +
      h * 0.043 * Math.sin((4 * x) / w + 2.1 * i) -
      h * (0.19 + 0.025 * i) * (x / w - 0.5) ** 2 * 2.25 +
      high(x) +
      mid(x) +
      lo(x) +
      fine(x)
    ctx.fillStyle = wash(palette[i], i < 5 ? palette[1] : palette[i], h * 0.75, h * 0.99)
    ctx.beginPath()
    ctx.moveTo(-5, h + 2)
    for (let x = 0; x <= w; x += 1) ctx.lineTo(x, land(x))
    ctx.lineTo(w + 1, h + 2)
    ctx.fill()
    if (i >= 2)
      for (let x = 0; x < w; x += rand() * i + 1) {
        let h0 = (0.2 + rand() * 0.8) * Math.pow(i, 2) * 1.38
        if (small) h0 *= 0.5
        fir(x, land(x) + 3, h0)
      }
  }
  ctx.fillStyle = color('--trees')
  if (!small)
    for (let k = 0; k < 58; k++) {
      let x = k < 30 ? rand() * w * 0.39 : w - rand() * w * 0.34
      let size = (0.04 + Math.abs(x / w - 0.5) * 0.38) * h * (rand() * 0.65 + 0.26)
      fir(x, h + 5, size)
    }
  const img = ctx.getImageData(0, 0, w, h),
    ar = img.data
  for (let i = 0; i < ar.length; i += 4) {
    let n = (rand() - 0.5) * 11
    ar[i] += n
    ar[i + 1] += n
    ar[i + 2] += n
  }
  ctx.putImageData(img, 0, 0)
}

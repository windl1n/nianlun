import { num } from '../domain/journal'
import { scaleTop } from '../domain/period'
export function arcD(r, a, z) {
  return `M${polar(0, 0, r, a).join(' ')} A${r} ${r} 0 0 1 ${polar(0, 0, r, z).join(' ')}`
}
export function polar(cx, cy, r, d) {
  let v = (d * Math.PI) / 180
  return [num(cx + r * Math.sin(v)), num(cy - r * Math.cos(v))]
}
export function band(x, y, inR, outR, a, b) {
  const pt = (r, v) => polar(x, y, r, v).join(' ')
  return `M${pt(outR, a)}A${outR} ${outR} 0 0 1 ${pt(outR, b)}L${pt(inR, b)}A${inR} ${inR} 0 0 0 ${pt(inR, a)}Z`
}
export function shade(v) {
  return v === 0 ? 0 : v < 30 ? 1 : v < 60 ? 2 : v < 90 ? 3 : v < 120 ? 4 : 5
}
/** @param {number|null} [raw] */
export function progressArc(r, total, full, mini = false, raw = null) {
  const frac = Math.min(1, total / full),
    fg = mini ? '#ffe4a0' : 'var(--gold)',
    track = mini ? '#dce9d040' : 'var(--clock-track)',
    sw = mini ? 3.5 : 5.8
  const arc = (v, w, color, cls, att = '') =>
    `<circle class="${cls}" r="${cls === 'nl-fraction-raw' ? r + 7.5 : r}" transform="rotate(-90)" fill="none" pathLength="1" stroke="${color}" stroke-width="${w}" stroke-dasharray="${Math.min(1, v / full)} 1" data-total="${v}" data-capacity="${full}" ${att}/>`
  return `<circle r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/>${raw == null ? '' : arc(raw, 2.6, 'var(--ref-mark)', 'nl-fraction-raw')}${arc(total, sw, fg, 'nl-fraction', 'data-share="' + frac + '"')}`
}
export function seriesValue(values, t) {
  const n = values.length,
    i = Math.floor(t),
    u = t - i,
    at = (j) => values[(j + 2 * n) % n],
    a = at(i),
    b = at(i + 1)
  const m = (l, r) => (l * r <= 0 ? 0 : (2 * l * r) / (l + r))
  return (
    (2 * u + 1) * (u - 1) ** 2 * a +
    u * (u - 1) ** 2 * m(a - at(i - 1), b - a) +
    (3 - 2 * u) * u * u * b +
    (u - 1) * u * u * m(b - a, at(i + 2) - b)
  )
}
export function contours(bins, top, low, extent, mini = false) {
  const n = bins.length,
    points = n * 16,
    live = bins.map((b) => b.value / top)
  const cols = mini
    ? ['var(--mist)', 'var(--sunlight)', '#ffd88e']
    : ['var(--leaf-low)', 'var(--leaf-mid)', 'var(--leaf-high)']
  const path = (series) =>
    Array.from({ length: points }, (_, i) => {
      const h = extent * seriesValue(series, i / 16)
      return (i ? 'L' : 'M') + polar(0, 0, low + h, (i * 360) / points).join(' ')
    }).join('') + 'Z'
  const inner = `M0 ${-low}a${low} ${low} 0 1 0 0 ${2 * low}a${low} ${low} 0 1 0 0 ${-2 * low}Z`
  const edge = path(live)
  const gradient = `<defs><radialGradient id="nl-ink" cx="0" cy="0" r="${low + extent}" gradientUnits="userSpaceOnUse"><stop offset="${low / (low + extent)}" stop-color="${cols[0]}"/><stop offset="${(low + extent * 0.48) / (low + extent)}" stop-color="${cols[1]}"/><stop offset="1" stop-color="${cols[2]}"/></radialGradient></defs>`
  if (!live.some(Boolean)) return ''
  return (
    gradient +
    `<path class="nl-wave-surface" d="${edge}${inner}" fill-rule="evenodd" fill="url(#nl-ink)" opacity="${mini ? 0.94 : 0.69}"/><path class="nl-live-outline" d="${edge}" fill="none" stroke="${mini ? '#fbfbc7' : 'var(--wave-edge)'}" stroke-width="${mini ? 1.2 : 2.2}" stroke-linejoin="round"/>`
  )
}
export function miniRing(bins, total) {
  const n = bins.length,
    top = scaleTop(bins, true)
  return `<svg class="nl-month-art" viewBox="-126 -126 252 252" aria-hidden="true"><circle r="113" fill="none" stroke="#e7ffdc42" stroke-width=".9"/>${contours(bins, top, 75, 34, true)}${progressArc(68, total, n * 1440, true)}</svg>`
}

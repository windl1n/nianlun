import { num, fmt, rich } from '../domain/journal'
import {
  yearN,
  monthN,
  dayN,
  cnMonth,
  daysIn,
  stamp,
  md,
  weekd,
  plus,
  parseDay as dt,
} from '../domain/calendar'
import { polar, band, contours, shade, arcD } from './geometry'
import { ratioText } from '../domain/period'
import { ico } from '../ui/icons'
import { esc, aBtn, arrow, switcher, statTabs } from './markup'

export function radialRenderer({ view, today, minutes, dayMap, paired }) {
  function weekDetail(b, eff, bins) {
    const last = b.end > today ? today : b.end,
      days = new Set(b.entries.map((r) => r.date)).size
    const detail = `<section class="nl-block nl-ring-log nl-month-panel"><div class="nl-block-title"><h2>${md(b.key)}${b.key !== b.end ? ' – ' + md(b.end) : ''}</h2>
 <div class="nl-arrows">${arrow('pick-week:-1', 'chevron-left', '前一周', b.i === 0)}${arrow('pick-week:1', 'chevron-right', '后一周', b === bins.at(-1) || b.current)}</div></div>
 <div class="nl-detail-month-value"><strong>${rich(b.value)}</strong>${eff ? '<span>记录 ' + fmt(b.raw) + '</span>' : ''}</div>
 <div class="nl-monthline">${yearN(b.key)} 年 · ${days} 天有记录 · ${b.entries.length} 笔</div>
 <div class="nl-week-links">`
    let links = ''
    for (let day = b.key; day <= last; day = plus(day, 1)) {
      const rs = b.entries.filter((r) => r.date === day)
      links += aBtn(
        'pick-day:' + day,
        `<span>${weekd(day)}</span><b>${rs.length ? minutes(rs, eff) : '–'}</b>`,
        day === view.rd ? 'on' : '',
        md(day) + ' ' + paired(minutes(rs, eff), minutes(rs), eff),
      )
    }
    return (
      detail +
      links +
      `</div><div class="nl-week-unit">每日投入 · 分钟</div>${aBtn('mode:month', '展开 ' + monthN(view.rd) + ' 月详情' + ico('arrow-right'), 'nl-more')}</section>`
    )
  }
  function roundedSector(ri, ro, start, end, corner) {
    const c = Math.min(corner, (ro - ri) * 0.49, ((end - start) * ri * Math.PI) / 400)
    const a = (c * 180) / (Math.PI * ri),
      b = (c * 180) / (Math.PI * ro),
      p = (r, d) => polar(0, 0, r, d).join(' ')
    return `M${p(ri, start + a)} Q${p(ri, start)} ${p(ri + c, start)} L${p(ro - c, start)} Q${p(ro, start)} ${p(ro, start + b)} A${ro} ${ro} 0 0 1 ${p(ro, end - b)} Q${p(ro, end)} ${p(ro - c, end)} L${p(ri + c, end)} Q${p(ri, end)} ${p(ri, end - a)} A${ri} ${ri} 0 0 0 ${p(ri, start + a)}Z`
  }
  function annualLabel(b) {
    return md(b.key) + (b.end !== b.key ? ' – ' + md(b.end) : '')
  }
  function paintRadial(data, label, target) {
    const { bins, top, style: kind, eff, month, weekly, bucket, unit } = data,
      n = bins.length
    const lo = 108,
      hi = 213,
      extent = hi - lo,
      span = 360 / n,
      petals = kind === 'petals',
      bars = kind === 'wave' || weekly,
      steps = kind === 'steps',
      clock = kind === 'clock',
      growth = kind === 'growth'
    const p = (r, deg) => polar(0, 0, r, deg).join(' ')
    const dot = (r, d, w, fill) =>
      `<circle cx="${polar(0, 0, r, d)[0]}" cy="${polar(0, 0, r, d)[1]}" r="${w}" fill="${fill}"/>`
    const stepCount = steps ? top / unit : 0,
      blockGap = steps ? Math.min((extent / stepCount) * 0.225, 3.2) : 0,
      pitch = steps ? (extent + blockGap) / stepCount : 0
    const stepHeight = (t) => {
      if (t <= 0) return 0
      const n = Math.ceil(t / unit) - 1
      return n * pitch + (t / unit - n) * (pitch - blockGap)
    }
    let ground = '',
      ink = '',
      refs = '',
      marks = ''
    const defs = `<defs><radialGradient id="nl-paint" cx="0" cy="0" r="${hi}" gradientUnits="userSpaceOnUse"><stop offset=".505" stop-color="var(--leaf-low)"/><stop offset=".75" stop-color="var(--leaf-mid)"/><stop offset="1" stop-color="var(--leaf-high)"/></radialGradient>
 <radialGradient id="nl-selected-ink" cx="0" cy="0" r="${hi}" gradientUnits="userSpaceOnUse"><stop offset=".505" stop-color="var(--amber-start)"/><stop offset="1" stop-color="var(--amber-end)"/></radialGradient></defs>`
    if (!petals)
      ground += `<circle fill="none" stroke="var(--terrain)" stroke-opacity="${clock ? 0.96 : steps ? 0.34 : 0.5}" stroke-width="${extent}" r="${(lo + hi) / 2}"/>`
    if (clock)
      for (let i = 1; i <= 4; i++)
        ground += `<circle r="${lo + (extent * i) / 4}" fill="none" stroke="var(--grid-line)" stroke-width="1" ${i < 4 ? 'stroke-dasharray="2 6"' : ''}/>`
    if (growth) ink += contours(bins, top, lo, extent)
    for (const b of bins) {
      const i = b.i,
        d = i * span,
        selected = b === bucket,
        from = d - span / 2,
        to = d + span / 2,
        v = b.value
      const height = (t) => (steps ? stepHeight(t) : extent * Math.min(1, t / (clock ? b.full : top))),
        h = height(v),
        rawH = height(b.raw),
        r = lo + h
      const color = selected ? 'url(#nl-selected-ink)' : 'url(#nl-paint)',
        sample = `data-sample="${b.key}" data-pulse="${i}" data-height="${num(h)}"`
      const offset = eff ? (weekly ? 2.35 : 3.2) : 0
      const ref = (x, w = 2.5) =>
        `<path class="nl-ghost nl-reference" transform="rotate(${d})" d="M${x} ${-lo}V${-lo - rawH}" stroke="var(--ref-mark)" stroke-width="${w}" fill="none" data-sample="${b.key}" data-height="${num(rawH)}"/>`
      if (!petals && b.future)
        ground += `<path d="${band(0, 0, lo, hi, from, to)}" fill="var(--paper)" opacity=".6"/>`
      if (bars) {
        const width = Math.min(h, weekly ? (eff ? 6.45 : 8.3) : eff ? 10.1 : 12)
        if (v)
          ink += `<path class="nl-pulse" transform="rotate(${d})" d="M${offset} ${-lo - width / 2}V${-r + width / 2}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${sample}/>`
        if (eff && b.raw) refs += ref(weekly ? -4 : -6.2, weekly ? 2 : 2.6)
      } else if (steps) {
        const width = eff ? 11 : 14
        let pieces = ''
        for (let j = 0; j < Math.ceil(v / unit); j++) {
          const part = Math.min(1, v / unit - j),
            length = (pitch - blockGap) * part
          if (length <= 0) continue
          pieces += `<rect x="${offset - width / 2}" y="${-lo - j * pitch - length}" width="${width}" height="${length}" rx="${Math.min(length / 2, 2.25)}" data-amount="${num(part * unit)}"/>`
        }
        if (v)
          ink += `<g class="nl-block-pile" transform="rotate(${d})" ${sample} fill="${color}">${pieces}</g>`
        if (eff && b.raw) refs += ref(-6.5, 2.6)
      } else if (petals) {
        const start = from + 1.7,
          stop = to - 1.7,
          origin = from + 3.15,
          front = eff ? from + 5.4 : start
        ground += `<path class="nl-petal-bed" d="${roundedSector(lo, hi, start, stop, 7)}" fill="var(--terrain)" opacity="${b.future ? 0.36 : 0.79}"/>`
        if (v)
          ink += `<path class="nl-petal" d="${roundedSector(lo, r, front, stop, 7)}" fill="${color}" ${sample}/>`
        if (eff && b.raw)
          refs += `<path class="nl-ghost nl-reference" d="M${p(lo, origin)}L${p(lo + rawH, origin)}" fill="none" stroke="var(--ref-mark)" stroke-width="2.75" data-sample="${b.key}" data-height="${num(rawH)}"/>`
      } else if (clock) {
        ground += `<path d="M${p(lo, from)}L${p(hi, from)}" stroke="var(--grid-line)" stroke-width="1"/>`
        const pad = eff ? (month ? 2.8 : 3) : 0.48
        if (eff && b.raw)
          refs += `<path class="nl-ghost nl-reference" d="M${p(lo, from + 1.45)}L${p(lo + rawH, from + 1.45)}" stroke="var(--ref-mark)" stroke-width="2.6" fill="none"/>`
        let k = lo
        for (const part of b.parts) {
          const end = Math.min(hi, k + (extent * part.value) / b.full)
          if (end > k)
            ink += `<path class="tone-${part.color}" fill="var(--tone)" data-cat="${esc(part.cat)}" data-time="${part.value}" data-range="${b.full}" d="${band(0, 0, k, end, from + pad, to - 0.48)}"/>`
          k = end
        }
      } else if (growth) {
        if (v) marks += dot(r, d, selected ? 4.6 : 2.7, selected ? 'var(--gold)' : 'var(--wave-edge)')
        if (eff && b.raw && b.raw !== v) {
          const a = lo + rawH
          refs += `<path class="nl-ghost nl-reference" fill="none" stroke="var(--ref-mark)" stroke-width="2.8" stroke-linecap="round" d="${arcD(a, d - 2, d + 2)}"/>`
        }
      }
      if (selected) marks += dot(220, d, 3.9, 'var(--gold)')
      else if (!weekly && !petals) ground += dot(220, d, 1.45, 'var(--grid-line)')
      if (!weekly) label(d, month ? i + 1 : i + 1 + '月', month ? 242 : 241, selected, b.future)
      const tip =
        (weekly ? annualLabel(b) : month ? i + 1 + ' 日' : i + 1 + ' 月') +
        ' · ' +
        (b.future
          ? '尚未到来'
          : b.entries.length
            ? paired(v, b.raw, eff) + (weekly ? '' : ' · ' + ratioText(v, b.full))
            : '无记录')
      target(b.key, v, lo - 3, 257, d, span - 0.03, tip, 'transparent', b.future, b.raw)
    }
    if (weekly) {
      for (let i = 1; i <= 12; i++) {
        const date = stamp(data.year, i),
          k = bins.findIndex((b) => b.key <= date && b.end >= date)
        label(k * span, i + '月', 241, i === data.m, date > today)
      }
    }
    return defs + ground + ink + refs + marks
  }

  function sameDateList({ year, list, eff }) {
    const map = dayMap(list, eff),
      k = dayN(view.rd)
    let rows = ''
    for (let i = 1; i <= 12; i++) {
      const date = stamp(year, i, k),
        valid = k <= daysIn(year, i),
        bin = valid ? map.get(date) : null
      const disabled = !valid || date > today,
        choose = date === view.rd
      const note =
        i +
        ' 月 ' +
        k +
        ' 日，' +
        (!valid
          ? '本月没有该日'
          : date > today
            ? '尚未到来'
            : bin
              ? paired(bin.value, bin.raw, eff)
              : '无记录')
      const line = `<span>${i}月</span><b>${!valid ? '·' : bin ? bin.value : '–'}</b>${eff ? '<small>' + (bin ? bin.raw : '–') + '</small>' : ''}`
      rows += aBtn(
        'pick-day:' + date,
        line,
        'nl-same-cell' + (choose ? ' on' : ''),
        note,
        (disabled ? 'disabled ' : '') + 'aria-pressed="' + choose + '"',
      )
    }
    return `<div class="nl-same"><div class="nl-same-head"><b>每月 ${k} 日</b><span>${eff ? '上排有效，下排记录 · 分钟' : '投入分钟数'}</span></div><div class="nl-same-grid">${rows}</div></div>`
  }
  function monthHeat({ list, year, eff }, label, target) {
    const dates = dayMap(list, eff),
      span = 360 / 31,
      day = dayN(view.rd)
    let layers = ''
    for (let mm = 1; mm <= 12; mm++) {
      const layer = view.stackReverse ? 12 - mm : mm - 1,
        n = daysIn(year, mm),
        r0 = 103 + layer * 9.35 + Math.floor(layer / 3) * 2.6,
        r1 = r0 + 7.95
      for (let j = 0; j < n; j++) {
        const d = stamp(year, mm, j + 1),
          { value: v, raw } = dates.get(d) || { value: 0, raw: 0 },
          a = j * span,
          chosen = d === view.rd
        const t = d > today ? '尚未到来' : raw ? paired(v, raw, eff) : '无记录'
        layers += `<path class="nl-heat-day" d="${band(0, 0, r0, r1, a - span / 2 + 0.4, a + span / 2 - 0.4)}" fill="var(--level${shade(v)})" opacity="${d > today ? 0.46 : 1}"/>`
        if (eff && raw && !v)
          layers += `<path class="nl-ghost" fill="none" d="${arcD((r0 + r1) / 2, a - 2.45, a + 2.45)}" stroke="var(--ref-mark)" stroke-width="2"/>`
        if (chosen) {
          for (const side of [-1, 1]) {
            const [x, y] = polar(0, 0, (r0 + r1) / 2, a + side * span * 0.49)
            layers += `<circle cx="${x}" cy="${y}" r="3.85" fill="var(--gold)" stroke="var(--paper)" stroke-width="1.15"/>`
          }
        }
        target(d, v, r0 - 0.53, r1 + 0.53, a, span - 0.05, d + ' · ' + t, 'transparent', d > today, raw)
      }
    }
    const pos = (day - 1) * span
    for (const r of [98.5, 225]) {
      const [x, y] = polar(0, 0, r, pos)
      layers += `<circle cx="${x}" cy="${y}" r="3.7" fill="var(--gold)"/>`
    }
    const marks = [1, 5, 10, 15, 20, 25, 30].filter(
      (i) => i === day || Math.min(Math.abs(i - day), 31 - Math.abs(i - day)) >= 2,
    )
    if (!marks.includes(day)) marks.push(day)
    for (const k of marks) label((k - 1) * span, k + '日', 244, k === day)
    return layers
  }

  return { paintRadial, monthHeat, sameDateList, annualLabel, weekDetail }
}

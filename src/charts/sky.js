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
import { polar, arcD } from './geometry'
import { ico } from '../ui/icons'
import { esc, aBtn, arrow, switcher, statTabs } from './markup'

import { random } from '../domain/random'
export function skyRenderer({
  view,
  today,
  logs,
  actual,
  binsFor,
  minutes,
  paired,
  compareMeter,
  pairedTime,
  $,
}) {
  function firstYear() {
    return logs.length
      ? Math.max(1901, Math.min(yearN(today), yearN(logs[logs.length - 1].date)))
      : yearN(today)
  }
  function dayMap(list, eff) {
    const dates = new Map()
    for (const r of list)
      if (!r.monthly) {
        const old = dates.get(r.date) || { raw: 0, value: 0 }
        old.raw += r.min
        old.value = num(old.value + actual(r, eff))
        dates.set(r.date, old)
      }
    return dates
  }
  function orbitRows(list, eff, start, end) {
    /** @type {import('./types').Orbit[]} */
    const rows = Array.from({ length: end - start + 1 }, (_, i) => ({
      year: start + i,
      entries: [],
      months: [],
      raw: 0,
      value: 0,
    }))
    for (const r of list) {
      const y = yearN(r.date)
      if (y >= start && y <= end) rows[y - start].entries.push(r)
    }
    for (const row of rows) {
      row.months = binsFor(row.entries, row.year, 0, eff)
      row.raw = minutes(row.entries)
      row.value = minutes(row.entries, eff)
      row.peak = row.months.reduce((a, b) => (a.value >= b.value ? a : b))
    }
    return rows
  }
  const skyLimits = { months: [0, 5, 10, 20, 25, 30, 40], days: [0, 15, 30, 45, 60, 90, 120] }
  function skyLevel(t, monthly) {
    if (t <= 0) return 0
    const v = monthly ? t / 60 : t
    return skyLimits[monthly ? 'months' : 'days'].filter((k) => v >= k).length
  }
  function prepareSky(data) {
    const { orbits, skyMonths, zoom, eff, list, m, trail } = data
    const dates = skyMonths ? null : dayMap(list, true)
    const rowMax = Math.max(...orbits.map((row) => daysIn(row.year, m)))
    let peak = 0
    for (const row of orbits) {
      row.segments = []
      for (const b of row.months) {
        if (zoom && b.i !== m - 1) continue
        const n = skyMonths ? 1 : daysIn(row.year, b.i + 1),
          span = zoom ? 360 / rowMax : 30 / n
        for (let j = 0; j < n; j++) {
          const key = skyMonths ? b.key : stamp(row.year, b.i + 1, j + 1)
          const entry = skyMonths ? b : dates?.get(key),
            raw = entry?.raw || 0,
            adjusted = skyMonths ? b.adjusted : entry?.value || 0,
            value = eff ? adjusted : raw
          const start = zoom ? j * span : b.i * 30 + j * span
          const segment = {
            key,
            raw,
            adjusted,
            value,
            start,
            span,
            full: skyMonths ? b.full : 1440,
            future: key > today.slice(0, key.length),
            chosen: skyMonths ? view.rd.startsWith(key) : key === view.rd,
          }
          row.segments.push(segment)
          peak = Math.max(peak, raw, adjusted)
        }
      }
      row.brightest = row.segments.reduce((a, b) => (a.value >= b.value ? a : b))
    }
    const unit = skyMonths
      ? peak <= 300
        ? 30
        : peak <= 1200
          ? 120
          : peak <= 4800
            ? 300
            : 600
      : peak <= 60
        ? 10
        : peak <= 180
          ? 15
          : peak <= 360
            ? 30
            : 60
    data.spanLimit = Math.max(unit, Math.ceil((peak * 1.075) / unit) * unit)
    data.skyDays = rowMax
    data.realTime = trail && view.trueSpan
  }
  function skyControls(data) {
    return `<div class="nl-sky-modes">${switcher(data.skyMonths ? 'months' : 'days', statTabs('skyUnit', 'skyunit'), '星轨时间单位')}${switcher(data.trail ? 'trail' : 'heat', statTabs('skyStyle', 'skystyle'), '星轨样式')}</div>`
  }
  function skySubnav({ m, skyMonths, zoom, trail, bucket }) {
    if (!trail || skyMonths) return ''
    return `<div class="nl-zoom-row">${zoom ? `<div class="nl-arrows">${arrow('select-month:-1', 'chevron-left', '前一个月', view.rd < '1901-02')}<span>各年 ${m} 月</span>${arrow('select-month:1', 'chevron-right', '后一个月', bucket.current)}</div>` : '<span>全年逐日</span>'}
 ${aBtn('skyzoom', zoom ? '查看全年' : '放大 ' + m + ' 月', 'nl-sky-link')}</div>`
  }
  function orbitLegend({ inner, outer, skyMonths, bucket, eff, spanLimit, trail, realTime }, todayRows) {
    const scale = skyLimits[skyMonths ? 'months' : 'days'],
      d = view.rd,
      value = skyMonths ? bucket.value : minutes(todayRows, eff),
      raw = skyMonths ? bucket.raw : minutes(todayRows)
    const key = skyMonths ? yearN(d) + ' 年 ' + monthN(d) + ' 月' : yearN(d) + ' 年 ' + md(d)
    const meter = realTime ? (skyMonths ? '按自然月' : '按 24 小时') : '满格 ' + fmt(spanLimit)
    const controls = trail
      ? `<div class="nl-trail-key"><span><i></i>${skyMonths ? '月初' : '日初'}起算 · 亮点为终点</span>${aBtn('skyspan', meter + ico('arrow-up-down'), 'nl-sky-link', meter + '，' + (realTime ? '切换为相对刻度' : '切换为实际时间占比'), 'aria-pressed="' + realTime + '"')}</div>`
      : ''
    return `<div class="nl-orbit-focus" aria-live="polite"><span>${key}</span><b>${raw ? paired(value, raw, eff) : '暂无记录'}</b></div>
 ${controls}<div class="nl-heat-labels"><span>${inner === outer ? '一年一圈' : '内圈 ' + inner + ' → 外圈 ' + outer}</span>${skyMonths ? '<span class="nl-max-key">' + ico('sparkles') + '各年峰值</span>' : ''}<span>${skyMonths ? '月投入 · 小时' : '日投入 · 分钟'}</span></div>
 <div class="nl-heat-key" aria-label="投入时长色阶">${['无记录', ...scale.map((t, i) => (!i ? '<' + scale[1] : t + '+'))].map((s, i) => `<span><i style="--star-color:var(--sky-${i})"></i>${esc(s)}</span>`).join('')}</div>`
  }
  function yearLedger({ year, orbits, eff }) {
    const max = Math.max(1, ...orbits.map((o) => Math.max(o.raw, minutes(o.entries, true))))
    return `<section class="nl-block nl-year-ledger"><div class="nl-block-title"><h2>各年投入</h2><span class="nl-quiet">${orbits.length > 1 ? '由外到内' : '全年累计'}</span></div>
 <div class="nl-ledger-list">${[...orbits]
   .reverse()
   .map(({ year: y, raw, value }) =>
     aBtn(
       'orbit:' + y,
       `<span class="nl-ledger-y">${y}</span>${compareMeter(value, raw, max, eff)}${pairedTime(value, raw, eff)}`,
       'nl-yline tone-pine' + (y === year ? ' on' : ''),
       y + ' 年，' + paired(value, raw, eff),
       'aria-pressed="' + (y === year) + '"',
     ),
   )
   .join('')}</div>
 ${aBtn('mode:year', '展开 ' + year + ' 年' + ico('arrow-right'), 'nl-more')}</section>`
  }
  function paintNight() {
    const canvas = $('.nl-night')
    if (!canvas) return
    const scale = Math.min(devicePixelRatio || 1, 2),
      w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const g = canvas.getContext('2d'),
      rand = random(3001)
    g.scale(scale, scale)
    g.fillStyle = getComputedStyle(canvas).color
    const count = Math.round((w * h) / 1020)
    for (let i = 0; i < count; i++) {
      const x = rand() * w,
        y = rand() * h,
        power = rand() ** 3
      const rad = 0.26 + 0.8 * power
      if (y < 54 || y > h - 116) continue
      g.globalAlpha =
        (0.23 + 0.47 * power) * (Math.hypot((x - w / 2) / w, (y - h / 2) / h) < 0.12 ? 0.15 : 1)
      g.beginPath()
      g.arc(x, y, rad, 0, Math.PI * 2)
      g.fill()
      if (power > 0.954) {
        g.globalAlpha = 0.06
        g.beginPath()
        g.arc(x, y, rad * 3.5, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
  function nightSky(
    { orbits, m, eff, skyMonths, skyDays, zoom, trail, realTime, spanLimit },
    label,
    target,
    starHit,
  ) {
    const start = [0, 182, 141, 126, 117, 111, 108][orbits.length],
      step = orbits.length > 1 ? (215 - start) / (orbits.length - 1) : 0
    let stars = '',
      glow = '',
      tracks = '',
      live = '',
      rawPaths = '',
      defs = '',
      cursor = ''
    const tiny = !skyMonths && !zoom,
      col = (level) => 'var(--sky-' + level + ')'
    const arc = (d, color, w, opacity = 1, cls = '', attrs = '') =>
      `<path class="${cls}" d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-opacity="${opacity}" ${attrs}/>`
    const pointLight = (r, deg, selected, peak, color, lit = true) => {
      const [x, y] = polar(0, 0, r, deg)
      if (selected)
        return `<g transform="translate(${x} ${y})"><circle r="8.7" stroke="var(--star-focus)" stroke-width="1.9" fill="none"/>${lit ? '<circle r="4.15" fill="var(--star-focus)"/>' : ''}</g>`
      if (peak && !tiny)
        return `<g transform="translate(${x} ${y})"><circle r="16" fill="url(#nl-starlight)"/><path d="M0 -9 Q1 -1 7.5 0 Q1 1 0 9 Q-1 1 -7.5 0 Q-1 -1 0 -9Z" fill="var(--stardust)"/><circle r="2.8" fill="var(--stardust)"/></g>`
      return ''
    }
    const tail = (id, color, r, a, end) => {
      const [x0, y0] = polar(0, 0, r, a),
        [x1, y1] = polar(0, 0, r, end)
      const stops = trail
        ? `<stop stop-color="${color}" stop-opacity=".12"/><stop offset=".46" stop-color="${color}" stop-opacity=".55"/><stop offset=".88" stop-color="${color}" stop-opacity=".97"/><stop offset="1" stop-color="color-mix(in srgb,${color} 56%,var(--stardust))"/>`
        : `<stop stop-color="${color}"/><stop offset=".62" stop-color="${color}" stop-opacity=".87"/><stop offset="1" stop-color="${color}" stop-opacity=".6"/>`
      defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}">${stops}</linearGradient>`
      return 'url(#' + id + ')'
    }
    for (let i = 0; i < orbits.length; i++) {
      const row = orbits[i],
        r = num(start + i * step),
        pad = step ? Math.min(step * 0.5, 26) : 30
      tracks += `<circle data-orbit="${row.year}" r="${r}" stroke="${col(0)}" stroke-width="${trail ? 0.85 : 1.5}" stroke-opacity="${trail ? 0.46 : 0.88}" fill="none"/>`
      for (const item of row.segments) {
        const { key, raw, value, span, start: a, chosen, full, future } = item
        const level = skyLevel(value, skyMonths),
          color = col(level),
          peak = row.brightest === item
        const domain = realTime ? full : spanLimit
        const portion = (t) => Math.min(1, t / domain),
          angle = (t) => a + span * (trail ? portion(t) : 1)
        const end = angle(value),
          rawEnd = angle(raw),
          pos = trail ? end : a
        const attrs = `data-trail="${key}" data-start="${a}" data-end="${end}" data-span="${span}" data-scale="${domain}" data-value="${value}"`
        if (eff && raw) {
          const c = trail ? 'var(--ref-mark)' : col(skyLevel(raw, skyMonths))
          rawPaths += arc(
            arcD(r - 6.3, a, rawEnd),
            c,
            tiny ? 1.85 : 1.75,
            trail ? 0.84 : 0.7,
            'nl-ghost nl-reference',
            `data-origin="${key}" data-start="${a}" data-end="${rawEnd}"`,
          )
        }
        if (value) {
          const w = tiny
            ? trail
              ? 5
              : 6.5
            : trail
              ? (zoom ? 2.7 : 3.1) + level * 0.29
              : 2.45 + level * 0.61
          const d = arcD(r, a, end),
            len = ((end - a) * Math.PI * r) / 180,
            ink = tiny || len < 1 ? color : tail('nl-tail-' + key, color, r, a, end)
          if (!tiny) glow += arc(d, ink, w + (trail ? 3.2 : 2.35), trail ? 0.64 : 0.39)
          live += arc(d, ink, w, 1, skyMonths ? 'nl-comet' : 'nl-star-day', attrs)
          if (trail && !tiny) {
            const [x, y] = polar(0, 0, r, end),
              size = realTime ? Math.min(w * 0.54, 2.5) : w * 0.66
            stars += `<circle class="nl-bright-tip" cx="${x}" cy="${y}" r="${size}" fill="color-mix(in srgb,${color} 62%,var(--stardust))" data-end-for="${key}"/>`
            if (len > 9) glow += `<circle cx="${x}" cy="${y}" r="5.2" fill="${color}" opacity=".76"/>`
          } else if (trail && tiny && len > 0.22) {
            stars += arc(arcD(r, a + (end - a) * 0.72, end), 'var(--stardust)', w, 0.58)
          }
          if (!tiny) starHit(r, pos, Math.min(skyMonths ? 8 : 4.5, (span * r * Math.PI) / 500), key)
          if (peak && !chosen && skyMonths) stars += pointLight(r, pos, false, true, color)
        }
        if (chosen) cursor = pointLight(r, value ? pos : a, true, false, color, !!value)
        const when = skyMonths ? row.year + ' 年 ' + monthN(key) + ' 月' : key
        const tip = when + ' · ' + (future ? '尚未到来' : raw ? paired(value, raw, eff) : '无记录')
        target(key, value, r - pad, r + pad, a + span / 2, span, tip, 'transparent', future, raw)
      }
    }
    if (zoom) {
      const active = dayN(view.rd),
        ticks = [1, 5, 10, 15, 20, 25, 30].filter(
          (d) =>
            d <= skyDays &&
            (d === active || Math.min(Math.abs(d - active), skyDays - Math.abs(d - active)) >= 2),
        )
      if (!ticks.includes(active)) ticks.push(active)
      for (const k of ticks) label(((k - 1) * 360) / skyDays, k + '日', 241, k === active)
    } else for (let i = 0; i < 12; i++) label(i * 30, i + 1 + '月', 241, i === m - 1)
    return `<defs>${defs}<radialGradient id="nl-starlight"><stop stop-color="var(--stardust)" stop-opacity=".94"/><stop offset=".3" stop-color="var(--stardust)" stop-opacity=".32"/><stop offset="1" stop-color="var(--stardust)" stop-opacity="0"/></radialGradient><filter id="nl-bloom" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${trail ? 4.2 : 5.6}"/></filter></defs>${tracks}${rawPaths}${glow ? '<g filter="url(#nl-bloom)">' + glow + '</g>' : ''}${live}${stars}${cursor}`
  }

  return {
    dayMap,
    firstYear,
    orbitRows,
    prepareSky,
    skyControls,
    skySubnav,
    orbitLegend,
    yearLedger,
    paintNight,
    nightSky,
  }
}

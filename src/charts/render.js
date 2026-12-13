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
import { polar, band, progressArc, contours, shade } from './geometry'
import { ico } from '../ui/icons'
import { esc, aBtn, arrow, switcher, statTabs } from './markup'
import { chip } from './markup'
import { radialRenderer } from './radial'
import { skyRenderer } from './sky'
import {
  ratioText,
  partsFor as parts,
  binsFor as binsOf,
  weeksInYear as weeks,
  stepForBlocks as stepFor,
  scaleTop,
} from '../domain/period'

// This renderer only owns its container. It has no persistent state or data writes.
export function createRing(db, view, today, scope, container) {
  const $ = (selector) => container.querySelector(selector)
  const { entries: logs, actual, activity, minutes } = db
  const stepForBlocks = (bins) => stepFor(bins, db.prefs.step)
  const binsFor = (rows, y, m, eff) => binsOf(db, rows, y, m, eff, today)
  const partsFor = (rows, eff) => parts(db, rows, eff)
  const weeksInYear = (rows, y, eff) => weeks(db, rows, y, eff, today)
  const selected = () => db.selected(scope)
  const comboOf = () => scope
  const filterNames = (c) =>
    [...c.cats.map((id) => db.category(id)?.name), ...c.ids.map((id) => activity(id)?.name)].filter(
      Boolean,
    )
  const shortScope = (c) => {
    const labels = filterNames(c),
      str = labels.join(' · ')
    return str.length <= 14
      ? str
      : labels[0].slice(0, 10) +
          (labels[0].length > 10 ? '…' : '') +
          (labels.length > 1 ? '等 ' + labels.length + ' 项' : '')
  }
  function logRow(r, weight = false) {
    let a = activity(r.a),
      hint = r.note || (a.unit && r.pos != null ? '第 ' + r.pos + ' ' + a.unit : db.category(a.cat).name)
    return aBtn(
      'edit:' + r.id,
      `${chip(a)}<span class="nl-entry-info"><b>${esc(a.name)}</b> <span class="nl-remark">${esc(hint)}</span></span><span class="nl-end">${weight && r.min !== actual(r, true) ? '<span class="nl-base-time">原 ' + fmt(r.min) + '</span>' : a.eff && r.eff !== 1 ? '<span class="nl-weight">× ' + num(r.eff) + '</span>' : ''}<b>${rich(actual(r, weight))}</b>${ico('chevron-right')}</span>`,
      'nl-entry',
      '编辑 ' + a.name + ' ' + fmt(r.min),
    )
  }

  function rangeField(val, cls = '') {
    return `<label class="nl-date-pick ${cls}">${ico('calendar-days')}<span>${val === today ? '今天' : yearN(val) === yearN(today) ? md(val) : val}</span>${ico('chevron-down')}<input type="date" aria-label="选择日期" name="date" value="${val}" min="1901-01-01" max="${today}"></label>`
  }

  /** @type {import('./types').RingData} */
  let ringData
  const {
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
  } = skyRenderer({ view, today, logs, actual, binsFor, minutes, paired, compareMeter, pairedTime, $ })
  const { paintRadial, monthHeat, sameDateList, annualLabel, weekDetail } = radialRenderer({
    view,
    today,
    minutes,
    dayMap,
    paired,
  })
  function filterPills() {
    const cb = comboOf(),
      active = !!cb,
      temp = view.query === 'temp' && active
    const choices = db.combos
      .map((c) => {
        const on = view.query === c.id
        return `<div class="nl-combo ${on ? 'on' : ''}">${aBtn('query:' + c.id, esc(c.name), 'nl-query-btn', '', 'aria-pressed="' + on + '"')}${aBtn('combo-menu:' + c.id, ico('ellipsis'), 'nl-query-more', '管理组合 ' + c.name)}</div>`
      })
      .join('')
    return `<div class="nl-filters" role="group" aria-label="统计范围">
 ${aBtn('query:all', '全部活动', active ? 'nl-pill' : 'nl-pill on', '', 'aria-pressed="' + !active + '"')}
 ${choices}${temp ? aBtn('temp-filter', esc(shortScope(cb) || '当前筛选') + ico('sliders-horizontal'), 'nl-pill on nl-temporary', '调整当前筛选 ' + filterNames(cb).join('、')) : ''}
 </div>
 <div class="nl-query-actions" role="group" aria-label="筛选工具">
 ${aBtn('new-combo', ico('plus') + '新增', 'nl-query-tool', '新增筛选组合')}
 ${aBtn('filter', ico('funnel') + '筛选', 'nl-query-tool' + (active ? ' has-query' : ''), '筛选', 'aria-haspopup="dialog"')}
 ${aBtn('reset-filter', ico('rotate-ccw') + '重置', 'nl-query-tool nl-reset' + (active ? ' is-ready' : ''), '重置筛选', active ? '' : 'disabled')}
 </div>`
  }
  function paired(v, raw, eff) {
    return eff ? '记录 ' + fmt(raw) + ' · 有效 ' + fmt(v) : fmt(v)
  }
  function compareLine(raw, v, eff) {
    if (!eff) return ''
    const delta = num(v - raw)
    return `<div class="nl-compare" aria-live="polite"><span><i></i>记录 ${fmt(raw)}</span><span><i></i>有效 ${fmt(v)}</span>${raw ? `<b>${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmt(Math.abs(delta))}</b>` : ''}</div>`
  }
  function dailyLog(rs, eff) {
    const d = view.rd
    return `<section class="nl-block nl-ring-log"><div class="nl-block-title"><h2>${rangeField(d, 'ring-date')} <span class="nl-dow">${weekd(d)}</span></h2>
 <div class="nl-arrows">${arrow('day:-1', 'chevron-left', '前一天', d <= '1901-01-01')}${arrow('day:1', 'chevron-right', '后一天', d === today)}</div></div>
 <div class="nl-brief" aria-live="polite">${yearN(d)} 年 ${md(d)} · ${rs.length} 笔 · ${paired(minutes(rs, eff), minutes(rs), eff)}</div>
 ${rs.length ? rs.map((r) => logRow(r, eff)).join('') : '<div class="nl-nothing">这一天还没有匹配的记录</div>'}
 ${aBtn('day-quick', ico('plus') + '追加记录', 'nl-more')}</section>`
  }
  function compareMeter(value, raw, max, eff) {
    const pct = (v) => (max > 0 ? num((v / max) * 100) : 0)
    return `<span class="nl-meter${eff ? ' paired' : ''}" aria-hidden="true">${eff ? `<i class="nl-shadow-bar" style="width:${pct(raw)}%"></i>` : ''}<span style="width:${pct(value)}%"></span></span>`
  }
  function pairedTime(value, raw, eff) {
    return `<span class="nl-part-time"><span>${fmt(value)}</span>${eff ? `<small>原 ${fmt(raw)}</small>` : ''}</span>`
  }
  function breakdown(parts, title, eff) {
    const sorted = [...parts].sort((a, b) => b.raw - a.raw),
      max = Math.max(1, ...parts.map((p) => Math.max(p.raw, p.adjusted)))
    return `<section class="nl-block nl-breakdown"><div class="nl-block-title"><h2>${title}分布</h2><span class="nl-quiet">${eff ? '有效时长' : '记录时长'}</span></div>
 ${sorted.length ? sorted.map(({ color, cat, value, raw }) => `<div class="nl-part tone-${color}"><span class="nl-part-name">${esc(cat)}</span>${compareMeter(value, raw, max, eff)}${pairedTime(value, raw, eff)}</div>`).join('') : '<div class="nl-nothing">本期没有匹配的记录</div>'}</section>`
  }
  function monthlyDetail(bin, eff, years = false) {
    const m = bin.i + 1,
      ys = yearN(view.rd)
    const days = new Set(bin.entries.filter((r) => !r.monthly).map((r) => r.date)).size
    return `<section class="nl-block nl-ring-log nl-month-panel"><div class="nl-block-title"><h2>${years ? ys + ' 年 ' : ''}${m} 月</h2><div class="nl-arrows">${arrow('select-month:-1', 'chevron-left', '前一个月', view.rd < '1901-02')}${arrow('select-month:1', 'chevron-right', '后一个月', bin.current)}</div></div>
 <div class="nl-detail-month-value"><strong>${rich(bin.value)}</strong><span>占整月 ${esc(ratioText(bin.value, bin.full))}</span></div>
 <div class="nl-monthline">${eff ? '原记录 ' + fmt(bin.raw) : years ? '共 ' + daysIn(ys, m) + ' 天' : ys + ' 年 ' + m + ' 月'} · ${days} 天有记录 · ${bin.entries.length} 笔</div>
 <div class="nl-month-parts">${bin.value ? bin.parts.map((p) => `<i class="tone-${p.color}" style="width:${(p.value / bin.value) * 100}%" aria-label="${esc(p.cat)} ${fmt(p.value)}"></i>`).join('') : ''}</div>
 ${aBtn('mode:month', '展开 ' + m + ' 月详情' + ico('arrow-right'), 'nl-more')}</section>`
  }
  function ringPage() {
    const year = yearN(view.rd),
      m = monthN(view.rd),
      month = view.mode === 'month',
      annual = view.mode === 'year',
      texture = month || annual
    const style = month ? view.scale : annual ? view.yearScale : '',
      growth = texture && style !== 'clock',
      weekly = annual && style === 'weeks'
    const years = view.mode === 'years',
      skyMonths = years && view.skyUnit !== 'days',
      trail = years && view.skyStyle === 'trail',
      zoom = trail && !skyMonths && view.skyZoom
    const ids = selected(),
      matches = new Set(ids.map((a) => a.id)),
      allow = ids.some((a) => a.eff),
      eff = allow && view.weighted
    const list = logs.filter((r) => matches.has(r.a)),
      prefix = month ? view.rd.slice(0, 7) : String(year)
    const activePrefix = zoom ? view.rd.slice(0, 7) : prefix
    const relevant = list.filter((r) => r.date.startsWith(activePrefix)),
      periodSum = minutes(relevant, eff),
      rawSum = minutes(relevant),
      nDays = new Set(relevant.filter((r) => !r.monthly).map((r) => r.date)).size,
      history = minutes(relevant.filter((r) => r.monthly))
    const full = 1440 * (month || zoom ? daysIn(year, m) : 365 + (daysIn(year, 2) === 29 ? 1 : 0))
    const byCat = partsFor(relevant, eff),
      byDay = relevant.filter((r) => r.date === view.rd),
      bins = weekly ? weeksInYear(relevant, year, eff) : binsFor(relevant, year, month ? m : 0, eff)
    const unit = style === 'steps' ? stepForBlocks(bins) : 0
    const top = unit
      ? unit * Math.max(1, Math.ceil(Math.max(...bins.map((b) => Math.max(b.raw, b.adjusted))) / unit))
      : scaleTop(bins, month || weekly)
    const bucket = weekly
        ? (bins.find(
            (b) => 'end' in b && typeof b.end === 'string' && view.rd >= b.key && view.rd <= b.end,
          ) ?? bins[0])
        : bins[month ? dayN(view.rd) - 1 : m - 1],
      peak = bins.reduce((a, b) => (a.value >= b.value ? a : b))
    const outer = years ? Math.max(year, Math.min(view.frameYear || yearN(today), year + 5)) : year
    const inner = years ? Math.max(outer - 5, Math.min(year, firstYear())) : year
    const orbits = years ? orbitRows(list, eff, inner, outer) : [],
      periodLabel = inner === outer ? year + ' 年' : inner + ' – ' + outer
    ringData = {
      list,
      year,
      m,
      month,
      prefix,
      eff,
      periodSum,
      rawSum,
      nDays,
      outer,
      inner,
      full,
      byCat,
      bins,
      top,
      bucket,
      peak,
      growth,
      texture,
      style,
      weekly,
      unit,
      years,
      skyMonths,
      orbits,
      trail,
      zoom,
      spanLimit: 0,
      realTime: false,
      skyDays: 0,
    }
    if (years) prepareSky(ringData)
    const atEnd = today.startsWith(prefix),
      ratio = ratioText(periodSum, full),
      unitTitle = month ? m + ' 月' : year + ' 年'
    const scale = month
      ? switcher(style, statTabs('scale', 'scale'), '月轮样式')
      : annual
        ? switcher(style, statTabs('yearScale', 'scale'), '年轮样式')
        : years
          ? skyControls(ringData)
          : aBtn('period:0', ico('calendar-days') + '今天', 'nl-link')
    const label = weekly ? annualLabel(bucket) : month ? md(bucket.key) : m + ' 月'
    const hint = unit
      ? '每格 ' + fmt(unit) + ' · 余量按比例'
      : growth
        ? (weekly ? '每周一条' : month ? '每日投入' : '每月投入') + ' · 满刻度 ' + fmt(top)
        : month
          ? '每格 24 小时，按分类向外累计'
          : '每格为当月总时长，按分类向外累计'
    const key = month ? dayN(view.rd) + ' 日' : m + ' 月'
    const highest = weekly ? md(peak.key) + '这一周' : month ? peak.i + 1 + ' 日' : peak.i + 1 + ' 月'
    const focus = texture
      ? `<div class="nl-focus-line" aria-live="polite"><div><span class="nl-focus-dot"></span>${label}<b>${fmt(bucket.value)}</b></div>
 ${peak.value ? aBtn('peak', ico('mountain') + (peak === bucket ? (month ? '本月最高' : '全年最高') : '最高 ' + highest + ' · ' + fmt(peak.value)), 'nl-peak') : `<span class="nl-quiet">${eff && rawSum && !history ? '暂无有效时长' : history ? '暂无逐日记录' : '暂无投入'}</span>`}</div>
 <div class="nl-rules"><div>${hint}</div><div>内环按${month ? '整月' : '全年'} ${(full / 60).toLocaleString('zh-CN')} 小时计算</div></div>
 ${
   !growth && bucket.value
     ? `<div class="nl-cat-detail" aria-label="${key}分类时长">
 <div class="nl-month-parts">${bucket.parts.map((p) => `<i class="tone-${p.color}" style="width:${(100 * p.value) / bucket.value}%"></i>`).join('')}</div>
 <div class="nl-cat-legend">${bucket.parts.map((p) => `<span class="tone-${p.color}"><i></i>${esc(p.cat)}<b>${fmt(p.value)}</b></span>`).join('')}</div></div>`
     : ''
 }`
      : years
        ? orbitLegend(ringData, byDay)
        : `<div class="nl-caption">${aBtn('stack-order', '由内到外 · ' + (view.stackReverse ? '12 月至 1 月' : '1 月至 12 月') + ico('arrow-up-down'), 'nl-link nl-stack-order', '切换十二月轮内外顺序', 'aria-pressed="' + view.stackReverse + '"')}</div>
 <div class="nl-legend">${['未记录', '<30', '30', '60', '90', '120+'].map((txt, i) => `<span><i style="background:var(--level${i})"></i>${esc(txt)}</span>`).join('')}<span>分钟</span></div>${sameDateList(ringData)}`
    const controls = years
      ? `<div class="nl-period">${arrow('orbit-period:-1', 'chevron-left', '向前一年', inner <= firstYear())}${aBtn('orbit-period:0', periodLabel, 'nl-date-return', '回到最近几年')}${arrow('orbit-period:1', 'chevron-right', '向后一年', outer >= yearN(today))}</div>`
      : `<div class="nl-period">${arrow('period:-1', 'chevron-left', '上一周期', month ? prefix <= '1901-01' : year <= 1901)}
 ${aBtn('period:0', month ? cnMonth(view.rd) : unitTitle, 'nl-date-return', month ? '回到本月' : '回到今年')}${arrow('period:1', 'chevron-right', '下一周期', atEnd)}</div>`
    const core = years
      ? `<small>${zoom ? year + ' 年 ' + m + ' 月' : year + ' 年'}</small><strong>${rich(periodSum)}</strong><b class="nl-share">${eff ? '有效' : zoom ? '整月' : '全年'} ${esc(ratio)}</b>`
      : texture && growth
        ? `<small>${month ? '月' : '年'}度${eff ? '有效时长' : '累计'}</small><strong>${rich(periodSum)}</strong><span>占${month ? '整月' : '全年'} <b class="nl-share">${esc(ratio)}</b></span>`
        : `<small>${month ? '整月' : '全年'}${eff ? '有效' : '投入'}占比</small><b class="nl-share">${esc(ratio)}</b><strong>${rich(periodSum)}</strong>`
    const info =
      (years
        ? periodLabel +
          '，从内到外一年一圈，按' +
          (skyMonths ? '月' : '日') +
          (trail ? '累计时长，选中' : '投入着色，选中')
        : '') +
      activePrefix +
      '，' +
      paired(periodSum, rawSum, eff) +
      '，占' +
      ratio +
      '，共' +
      nDays +
      '天'
    return `<div class="nl-title nl-ring-title"><h1>年轮</h1>
 ${switcher(view.mode, statTabs('mode', 'mode'), '时间视图')}</div>
 <div class="nl-ring-tools">${filterPills()}${
   allow
     ? switcher(
         eff ? 'e' : 't',
         [
           ['t', '记录时长', 'weight:t'],
           ['e', '有效时长', 'weight:e'],
         ],
         '统计方式',
       )
     : ''
 }</div>
 <div class="nl-ring-grid">
 <section data-style="${esc(style)}" class="nl-block nl-ring-box ${month ? 'nl-month-box ' : ''}${texture ? 'nl-texture' : years ? 'nl-sky' : 'nl-stack'}${eff ? ' nl-weighed' : ''}">${years ? '<canvas class="nl-night" aria-hidden="true"></canvas>' : ''}
 <div class="nl-block-title">${controls}${scale}</div>${years ? skySubnav(ringData) : ''}
 <div class="nl-wheel-figure"><svg role="img" aria-label="${esc(info)}" id="nl-stats-graph" viewBox="-267 -267 534 534"></svg>
 <div class="nl-core${texture && growth ? ' nl-time-core' : ''}">${core}</div>
 <div class="nl-ring-tip" hidden></div></div>
 ${compareLine(rawSum, periodSum, eff)}${focus}
 ${history ? '<div class="nl-caption">总量含 ' + fmt(history) + ' 月度补录' + (month || weekly || (!annual && !skyMonths) ? '，未分摊到具体日期' : '') + '。</div>' : ''}
 ${!growth && texture && bins.some((b) => b.value > b.full || b.raw > b.full) ? '<div class="nl-caption">超出整' + (month ? '天' : '月') + '的部分保留数值，外圈最多填满一格。</div>' : ''}
 </section>
 <div class="nl-ring-right">${years ? yearLedger(ringData) : ''}${weekly ? weekDetail(bucket, eff, bins) : annual || skyMonths ? monthlyDetail(bucket, eff, years) : dailyLog(byDay, eff)}${years ? '' : breakdown(byCat, unitTitle, eff)}</div></div>`
  }
  function drawRing(prev) {
    const { eff, full, periodSum, rawSum, top, growth, texture, years } = ringData
    const svg = $('#nl-stats-graph'),
      size = svg.parentElement.clientWidth,
      fs = Math.max(14, Math.ceil((534 * 11) / Math.max(size, 235)))
    let labels = '',
      layers = '',
      hits = '',
      tips = ''
    function label(angle, str, r = 241, chosen = false, faded = false) {
      const [x, y] = polar(0, 0, r, angle)
      if (years) {
        const numLabel = parseInt(str, 10),
          jump = ringData.zoom
            ? stamp(ringData.year, ringData.m, numLabel)
            : stamp(ringData.year, numLabel).slice(0, 7)
        if (jump <= today && (!ringData.zoom || numLabel <= daysIn(ringData.year, ringData.m))) {
          tips += `<circle cx="${x}" cy="${y}" r="18" fill="transparent" data-jump="${jump}"/>`
        }
      }
      labels += `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" fill="${chosen ? 'var(--selected-date)' : 'var(--sub)'}" opacity="${faded ? 0.66 : 1}" font-weight="${chosen ? 700 : 450}" font-size="${fs + (chosen ? 1 : 0)}">${str}</text>`
    }
    function target(d, v, r0, r1, deg, span, tip, fill = 'transparent', future = false, raw = v) {
      const attr = ''
      hits += `<path d="${band(0, 0, r0, r1, deg - span / 2, deg + span / 2)}" fill="${fill}" data-date="${d}" data-min="${v}" data-raw="${raw}" data-choice="${esc(tip)}" ${attr} aria-label="${esc(tip)}" ${future ? 'data-future="true" opacity=".48"' : ''}/>`
    }
    function starHit(r, deg, rad, key) {
      const [x, y] = polar(0, 0, r, deg)
      tips += `<circle cx="${x}" cy="${y}" r="${rad}" data-jump="${key}" fill="transparent"/>`
    }
    if (texture) layers = paintRadial(ringData, label, target)
    else if (years) {
      layers = nightSky(ringData, label, target, starHit)
      paintNight()
    } else layers = monthHeat(ringData, label, target)
    svg.dataset.limit = texture && growth ? top : ''
    svg.innerHTML = `<g pointer-events="none">${layers}${progressArc(years ? 88 : 92, periodSum, full, false, eff ? rawSum : null)}${labels}</g>${hits}${tips}`
    const middle = $('.nl-core strong'),
      maxLabel = size * (years ? 0.283 : 0.306)
    if (middle) {
      middle.style.transform = 'none'
      if (middle.offsetWidth > maxLabel)
        middle.style.transform = 'scale(' + maxLabel / middle.offsetWidth + ')'
    }
    svg.dataset.layout =
      view.mode + '-' + (texture ? ringData.style : view.skyUnit + view.skyStyle + ringData.zoom)
    if (prev && prev.dataset.layout === svg.dataset.layout) moveMarks(prev, svg)
    const tip = $('.nl-ring-tip')
    svg.onpointermove = (e) => {
      const dest = e.target.dataset.jump
      const p = dest
        ? svg.querySelector('path[data-date="' + dest + '"]')
        : e.target.closest('path[data-date]')
      if (!p || e.pointerType === 'touch') {
        tip.hidden = true
        return
      }
      tip.hidden = false
      tip.textContent = p.dataset.choice
      const b = svg.getBoundingClientRect()
      const half = tip.offsetWidth / 2 + 4
      tip.style.left = Math.min(b.width - half, Math.max(half, e.clientX - b.left)) + 'px'
      tip.style.top = e.clientY - b.top - tip.offsetHeight - 12 + 'px'
    }
    svg.onpointerleave = () => (tip.hidden = true)
  }
  function moveMarks(prev, svg) {
    if (!svg.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timing = { duration: 320, easing: 'cubic-bezier(.22,.65,.28,1)' }
    const first = prev.querySelector('.nl-fraction'),
      last = svg.querySelector('.nl-fraction')
    if (first && last && first.dataset.share !== last.dataset.share) {
      last.animate(
        {
          strokeDasharray: [
            first.getAttribute('stroke-dasharray'),
            last.getAttribute('stroke-dasharray'),
          ],
        },
        timing,
      )
    }
    if (!ringData.growth) return
    const keyed = (node) =>
      node.classList[0] +
      '-' +
      (node.dataset.pulse || node.dataset.trail || node.getAttribute('fill') || '')
    const cls = '.nl-pulse,.nl-live-outline,.nl-wave-surface,.nl-petal,.nl-comet'
    const old = new Map([...prev.querySelectorAll(cls)].map((el) => [keyed(el), el.getAttribute('d')]))
    if (!old.size) return
    for (const el of svg.querySelectorAll(cls)) {
      const from = old.get(keyed(el)),
        to = el.getAttribute('d')
      if (from && from !== to && from.split('L').length === to.split('L').length)
        el.animate({ d: ['path("' + from + '")', 'path("' + to + '")'] }, timing)
    }
  }

  return {
    html: ringPage(),
    draw: drawRing,
    get data() {
      return ringData
    },
    firstYear: firstYear(),
  }
}

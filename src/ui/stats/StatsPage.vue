<script setup lang="ts">
import { showDatePicker } from '../datePicker'
import { onMounted, onBeforeUnmount, ref, watchEffect } from 'vue'
import { normalizeDay, yearN, monthN, dayN, plus, validDate } from '../../domain/calendar'
import { type Key, type Stats } from '../../domain/model'
import { createRing } from '../../charts/render'
import { view, journal, selectedScope, today, open, quick } from '../store'

const frame = ref<HTMLElement>()
let chart: ReturnType<typeof createRing>
let resize: ResizeObserver
watchEffect(() => {
  const el = frame.value
  if (!el) return
  const old = el.querySelector('#nl-stats-graph')
  const active = document.activeElement as HTMLElement
  const focus = el.contains(active) ? active?.dataset.act : undefined
  const graphActive = active === old
  chart = createRing(journal.value, view, today.value, selectedScope.value, el)
  el.innerHTML = chart.html
  chart.draw(old)
  const graph = el.querySelector<SVGElement>('#nl-stats-graph')!
  graph.setAttribute('tabindex', '0')
  graph.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown')
  if (graphActive) graph.focus({ preventScroll: true })
  else if (focus)
    el.querySelector<HTMLButtonElement>('[data-act="' + CSS.escape(focus) + '"]')?.focus({
      preventScroll: true,
    })
})
onMounted(() => {
  let width = 0
  resize = new ResizeObserver(([box]) => {
    if (width !== box.contentRect.width && chart) chart.draw(null)
    width = box.contentRect.width
  })
  resize.observe(frame.value!)
})
onBeforeUnmount(() => resize.disconnect())
function setDate(y: number, m: number, d: number) {
  view.rd = normalizeDay(y, m, d, today.value)
}
function select(value: string) {
  if (value > today.value) return
  view.frameYear = chart.data.outer
  if (value.length === 7) setDate(yearN(value), monthN(value), dayN(view.rd))
  else if (validDate(value)) view.rd = value
}
function shift(n: number, period: 'year' | 'month' | 'day') {
  const d = view.rd
  if (period === 'day') {
    select(plus(d, n))
    return
  }
  setDate(yearN(d) + (period === 'year' ? n : 0), monthN(d) + (period === 'month' ? n : 0), dayN(d))
}
function keydown(e: KeyboardEvent) {
  if (
    (e.target as Element).id !== 'nl-stats-graph' ||
    !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)
  )
    return
  e.preventDefault()
  const n = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1
  const radial = e.key === 'ArrowUp' || e.key === 'ArrowDown'
  if (view.mode === 'years' && radial) {
    shift(n, 'year')
    return
  }
  if (view.mode === 'year' && view.yearScale === 'weeks') {
    pickWeek(n)
    return
  }
  shift(
    n,
    view.mode === 'year' ||
      (view.mode === 'years' && view.skyUnit === 'months') ||
      (view.mode === 'stack' && radial)
      ? 'month'
      : 'day',
  )
}
function pickWeek(direction: number) {
  const data = chart.data,
    b = data.bins[data.bucket.i + direction]
  if (b && !b.future) select(b.key)
}
function change(e: Event) {
  const t = e.target as HTMLInputElement
  if (t.type === 'date' && t.value && t.validity.valid) select(t.value)
}
function click(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (t.matches('.ring-date input')) {
    showDatePicker(e)
    return
  }
  const jump =
    t.closest<HTMLElement>('[data-jump]')?.dataset.jump ||
    t.closest<HTMLElement>('path[data-date]')?.dataset.date
  if (jump) {
    select(jump)
    return
  }
  const btn = t.closest<HTMLButtonElement>('button[data-act]')
  if (!btn || btn.disabled) return
  const [op, key] = btn.dataset.act!.split(':')
  const data = chart.data
  switch (op) {
    case 'mode':
      view.mode = key as Stats['mode']
      view.frameYear = key === 'years' ? Math.min(yearN(today.value), yearN(view.rd) + 5) : null
      if (btn.closest('.nl-ring-right')) document.querySelector('.nl-app')?.scrollTo(0, 0)
      break
    case 'stack-order':
      view.stackReverse = !view.stackReverse
      break
    case 'skyunit':
      view.skyUnit = key as Stats['skyUnit']
      break
    case 'skystyle':
      view.skyStyle = key as Stats['skyStyle']
      break
    case 'skyspan':
      view.trueSpan = !view.trueSpan
      break
    case 'skyzoom':
      view.skyZoom = !view.skyZoom
      break
    case 'pick-day':
      select(key)
      break
    case 'pick-week':
      pickWeek(Number(key))
      break
    case 'orbit':
      view.frameYear = data.outer
      setDate(+key, monthN(view.rd), dayN(view.rd))
      break
    case 'orbit-period': {
      const y =
        key === '0'
          ? yearN(today.value)
          : Math.min(yearN(today.value), Math.max(chart.firstYear, data.outer + Number(key)))
      view.frameYear = y
      if (key === '0') view.rd = today.value
      else setDate(y, monthN(view.rd), dayN(view.rd))
      break
    }
    case 'reset-filter':
    case 'query':
      view.query = op === 'reset-filter' ? 'all' : key
      view.custom = undefined
      break
    case 'new-combo':
      open({ type: 'filter', mode: 'create' })
      break
    case 'filter':
    case 'temp-filter':
      open({ type: 'filter', mode: 'apply' })
      break
    case 'combo-menu':
      open({ type: 'combo', id: key })
      break
    case 'scale':
      if (view.mode === 'year') view.yearScale = key as Stats['yearScale']
      else view.scale = key as Stats['scale']
      break
    case 'select-month':
      shift(+key, 'month')
      break
    case 'peak':
      select(data.peak.key)
      break
    case 'weight':
      view.weighted = key === 'e'
      break
    case 'period':
      view.frameYear = null
      if (key === '0') view.rd = today.value
      else shift(+key, view.mode === 'month' ? 'month' : 'year')
      break
    case 'day':
      shift(+key, 'day')
      break
    case 'day-quick':
      quick(view.rd)
      break
    case 'edit': {
      const row = journal.value.rows.get(('entry/' + key) as Key)?.value
      if (row?.kind === 'entry') open({ type: 'entry', a: row.a, old: row })
      break
    }
  }
}
</script>
<template>
  <div class="nl-charts" ref="frame" @click="click" @change="change" @keydown="keydown" />
</template>

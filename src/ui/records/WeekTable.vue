<script setup lang="ts">
import { computed } from 'vue'
import {
  md,
  dayN,
  weekDays,
  monday,
  monthN,
  yearN,
  plus,
  cnMonth,
  dayInWeek,
  validDate,
} from '../../domain/calendar'
import { fmt } from '../../domain/journal'
import { today, view, open, quick, journal, updatePrefs, busy } from '../store'
import { showDatePicker } from '../datePicker'
import { Icon } from '../icons'
import type { Activity } from '../../domain/model'
import Chip from '../components/Chip.vue'
const week = computed(() => weekDays(view.week))
const current = computed(() => view.week === monday(today.value))
const title = computed(() => {
  const ws = view.week,
    we = week.value[6]
  if (yearN(ws) !== yearN(we)) return yearN(ws) + '年12月–' + yearN(we) + '年1月'
  return monthN(ws) === monthN(we)
    ? cnMonth(ws)
    : yearN(ws) + '年 ' + monthN(ws) + '–' + monthN(we) + '月'
})
const matrix = computed(() => {
  const db = journal.value
  const times = new Map<string, number[]>()
  const totals = week.value.map((d, i) => {
    const rows = db.byDate.get(d) ?? []
    for (const r of rows) {
      const cells = times.get(r.a) ?? Array(7).fill(0)
      cells[i] += r.min
      times.set(r.a, cells)
    }
    return db.minutes(rows)
  })
  const prefs = db.prefs
  const rows: {
    id: string
    a: Activity
    type: string
    name: string
    position?: number
    cells: number[]
    total: number
    single: boolean
    collapsed: boolean
  }[] = []
  const shown = (a: Activity) => times.has(a.id) || (a.pin && a.status === 'active')
  function row(a: Activity, type = '', children = [a]) {
    const isGroup = type === 'category'
    const cells = week.value.map((_, i) =>
      children.reduce((v, item) => v + (times.get(item.id)?.[i] ?? 0), 0),
    )
    const name = isGroup ? db.category(a.cat).name : a.name
    rows.push({
      id: isGroup ? 'group/' + a.cat : a.id,
      a,
      type,
      name,
      position:
        !isGroup && a.unit ? db.progressAt(a, view.focus || week.value[6], today.value) : undefined,
      cells,
      total: cells.reduce((a, b) => a + b),
      single: children.length === 1,
      collapsed: prefs.closed.includes(a.cat),
    })
  }
  if (prefs.groups) {
    for (const cat of db.categories) {
      const group = (db.byCategory.get(cat.id) ?? []).filter(shown)
      if (!group.length) continue
      row(group[0], 'category', group)
      if (!prefs.closed.includes(cat.id)) for (const a of group) row(a, 'sub')
    }
  } else for (const a of db.activities.filter(shown)) row(a)
  return { rows, totals, total: totals.reduce((a, b) => a + b) }
})
const selectedDay = computed(() => view.focus || dayInWeek(view.week, today.value))
function jump(event: Event) {
  const input = event.target as HTMLInputElement
  if (!validDate(input.value) || input.value > today.value) {
    input.value = selectedDay.value
    return
  }
  view.week = monday(input.value)
  view.focus = input.value
}
function shift(n: number) {
  view.week = n ? plus(view.week, n * 7) : monday(today.value)
  view.focus = ''
}
function focus(d: string) {
  view.focus = view.focus === d ? '' : d
}
function chosen(d: string) {
  return d === (view.focus || (current.value ? today.value : ''))
}
function toggle(a: Activity, group: boolean) {
  if (!group) {
    open({ type: 'detail', a: a.id })
    return
  }
  const { closed } = journal.value.prefs
  void updatePrefs({
    closed: closed.includes(a.cat) ? closed.filter((id) => id !== a.cat) : [...closed, a.cat],
  })
}
</script>
<template>
  <section class="nl-block nl-week">
    <div class="nl-matrix-head">
      <h1>
        <label class="nl-date-pick nl-week-jump" title="跳转到日期">
          <span>{{ title }}</span><Icon name="calendar-days" />
          <input
            type="date"
            id="week-date"
            min="1901-01-01"
            :max="today"
            :value="selectedDay"
            aria-label="跳转到日期"
            @change="jump"
            @click="showDatePicker"
            @keydown.enter="showDatePicker"
          />
        </label>
      </h1>
      <div class="nl-arrows">
        <button
          class="nl-mini"
          data-act="week:-1"
          aria-label="上一周"
          :disabled="view.week <= '1901-01-01'"
          @click="shift(-1)"
        >
          <Icon name="chevron-left" />
        </button>
        <button class="nl-week-now" data-act="week:0" aria-label="回到本周" @click="shift(0)">
          本周
        </button>
        <button
          class="nl-mini"
          data-act="week:1"
          aria-label="下一周"
          :disabled="current"
          @click="shift(1)"
        >
          <Icon name="chevron-right" />
        </button>
      </div>
    </div>
    <div class="nl-grid">
      <div class="nl-table-row head">
        <button
          class="nl-by"
          aria-label="切换分类或活动视图"
          data-act="grouping"
          :disabled="busy"
          @click="updatePrefs({ groups: !journal.prefs.groups })"
        >
          {{ journal.prefs.groups ? '分类' : '活动' }}<Icon name="chevrons-up-down" />
        </button>
        <button
          v-for="(d, i) in week"
          :key="d"
          class="nl-date"
          :class="{ chosen: chosen(d) }"
          :aria-label="md(d) + '的记录'"
          :data-act="'focus:' + d"
          :aria-pressed="view.focus === d"
          :disabled="d > today || d < '1901-01-01'"
          @click="focus(d)"
        >
          <small>{{ '一二三四五六日'[i] }}</small><b>{{ dayN(d) }}</b>
        </button>
        <span class="nl-sum">合计</span>
      </div>
      <div
        v-for="row in matrix.rows"
        :key="row.id"
        class="nl-table-row"
        :class="['tone-' + row.a.color, row.type]"
      >
        <button
          class="nl-activity-name"
          :data-act="row.type === 'category' ? 'group:' + row.a.cat : 'detail:' + row.a.id"
          :aria-label="(row.type === 'category' ? '展开或收起' : '查看') + row.name"
          :aria-description="
            row.position == null
              ? undefined
              : '进度 ' + row.position + (row.a.total ? ' / ' + row.a.total : '') + ' ' + row.a.unit
          "
          :aria-expanded="row.type === 'category' ? !row.collapsed : undefined"
          @click="toggle(row.a, row.type === 'category')"
        >
          <Icon
            v-if="row.type === 'category'"
            :name="row.collapsed ? 'chevron-right' : 'chevron-down'"
          /><Chip v-else :item="row.a" small />
          <span v-if="row.position != null" class="nl-week-activity">
            <span>{{ row.name }}</span>
            <small>{{ row.position }}{{ row.a.total ? '/' + row.a.total : '' }} {{ row.a.unit }}</small>
            <span v-if="row.a.total" class="nl-meter" aria-hidden="true">
              <span :style="{ width: Math.min(100, (row.position / row.a.total) * 100) + '%' }" />
            </span>
          </span>
          <span v-else>{{ row.name }}</span>
        </button>
        <button
          v-for="(d, i) in week"
          :key="d"
          class="nl-cell"
          :class="[row.cells[i] ? 'filled' : 'void', { chosen: chosen(d) }]"
          :data-act="'add:' + row.a.id + ':' + d"
          :style="{ '--tint': Math.min(35, Math.round(8 + row.cells[i] * 0.28)) + '%' }"
          :aria-label="
            row.name + ' ' + md(d) + ' ' + (row.cells[i] ? fmt(row.cells[i]) : '无记录') + '，追加记录'
          "
          :disabled="d > today || d < '1901-01-01'"
          @click="row.single ? open({ type: 'entry', a: row.a.id, date: d }) : quick(d, row.a.cat)"
        >
          <span>{{ row.cells[i] || '–' }}</span>
        </button>
        <span class="nl-sum">{{ row.total || '–' }}</span>
      </div>
      <button v-if="!matrix.rows.length" class="nl-more" @click="quick()">
        <Icon name="plus" />{{
          journal.activities.length
            ? current
              ? '添加本周第一笔记录'
              : '补记 ' + md(selectedDay)
            : '新建活动，记下第一笔'
        }}
      </button>
      <div class="nl-table-row foot">
        <div>合计 <span>分钟</span></div>
        <button
          class="nl-tot"
          v-for="(d, i) in week"
          :key="d"
          :class="{ chosen: chosen(d) }"
          :aria-label="md(d) + '时长合计'"
          :disabled="d > today || d < '1901-01-01'"
          @click="focus(d)"
        >
          {{ matrix.totals[i] || '–' }}
        </button>
        <span class="nl-sum">{{ matrix.total }}</span>
      </div>
    </div>
  </section>
</template>

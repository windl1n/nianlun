<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import { journal, view, open, today, quick, navigate, switchDemo } from '../ui/store'
import { weekd, plus, monday, yearN, monthN, md, daysIn } from '../domain/calendar'
import { fmt, rich } from '../domain/journal'
import { binsFor, ratioText } from '../domain/period'
import { paintForest } from '../charts/forest'
import { miniRing } from '../charts/geometry'
import { Icon } from '../ui/icons'
import Week from './Week.vue'
import EntryRow from './EntryRow.vue'
import Chip from './Chip.vue'

const weekNow = computed(() => view.week === monday(today.value))
const end = computed(() => plus(view.week, 6))
const period = computed(() => (weekNow.value ? today.value : end.value))
const stats = computed(() => {
  const d = period.value,
    y = yearN(d),
    m = monthN(d)
  const db = journal.value
  const entries = db.entries.filter((r) => r.date.startsWith(d.slice(0, 7)))
  const total = db.minutes(entries)
  return {
    m,
    total,
    ratio: ratioText(total, daysIn(y, m) * 1440),
    svg: miniRing(binsFor(db, entries, y, m, false, today.value), total),
  }
})
const progress = computed(() =>
  journal.value.activities.filter((a) => a.status === 'active' && a.unit).slice(0, 4),
)
const total = computed(() =>
  journal.value.minutes(
    journal.value.entries.filter((r) => !r.monthly && r.date >= view.week && r.date <= end.value),
  ),
)
const days = computed(() =>
  Array.from(journal.value.byDate).filter(([d]) => d <= (view.focus || end.value)),
)
const limit = ref(10)
const sentinel = ref<HTMLElement>(),
  canvas = ref<HTMLCanvasElement>()
let feed: IntersectionObserver | undefined, resize: ResizeObserver | undefined
function oldWeek(i: number, date: string) {
  return date < view.week && (i === 0 || monday(date) !== monday(days.value[i - 1][0]))
}
function peek() {
  view.rd = period.value
  view.query = 'all'
  view.custom = undefined
  navigate('ring', true, 'month')
}
function track() {
  feed?.disconnect()
  if (sentinel.value && limit.value < days.value.length) feed?.observe(sentinel.value)
}
watch(
  () => [view.week, view.focus],
  () => {
    limit.value = 10
  },
)
watch([days, limit, sentinel], () => nextTick(track))
onMounted(() => {
  let small: boolean | undefined
  resize = new ResizeObserver(([box]) => {
    const next = box.contentRect.width < 825
    if (next !== small && canvas.value) {
      small = next
      paintForest(canvas.value, next)
    }
  })
  resize.observe(document.getElementById('treediary')!)
  feed = new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting && e.target === sentinel.value && limit.value < days.value.length)
        limit.value += 10
    },
    { rootMargin: '0px 0px 400px 0px' },
  )
  track()
})
onBeforeUnmount(() => {
  feed?.disconnect()
  resize?.disconnect()
})
</script>
<template>
  <div class="nl-home">
    <Week />
    <button
      class="nl-forest"
      type="button"
      :data-act="'peek:' + period"
      :aria-label="'查看' + stats.m + '月的月轮'"
      @click="peek"
    >
      <canvas ref="canvas" aria-hidden="true" />
      <span class="nl-forest-title"
        ><span>{{ stats.m }} 月投入</span
        ><span class="nl-forest-link">查看月轮 <Icon name="arrow-up-right" /></span
      ></span>
      <span class="nl-forest-graph"
        ><span class="nl-art-shell" v-html="stats.svg" /><span class="nl-forest-n"
          ><strong v-html="rich(stats.total)" /><span>占全月 {{ stats.ratio }}</span></span
        ></span
      >
      <span class="nl-mobile-sum">{{ stats.m }} 月投入 <b v-html="rich(stats.total)" /></span>
    </button>
    <section class="nl-block nl-stream">
      <div class="nl-block-title">
        <h2>记录流水</h2>
        <button class="nl-link" v-if="view.focus" @click="view.focus = ''">
          查看整周<Icon name="arrow-right" />
        </button>
        <span class="nl-day-sum" v-else
          >{{ weekNow ? '本周' : '所选周' }} <b v-html="rich(total)"
        /></span>
      </div>
      <div v-if="!days.length" class="nl-empty" :class="{ 'nl-first': !journal.activities.length }">
        <Icon name="notebook-pen" />
        <span v-if="!journal.activities.length" class="nl-empty-short">还没有记录</span>
        <span class="nl-hint">{{
          view.focus
            ? '这一天还没有记录'
            : journal.activities.length
              ? '还没有记录'
              : '练完琴、读完书，随手记下用过的时间。'
        }}</span>
        <button class="nl-secondary" @click="quick(view.focus || undefined)">
          <Icon name="plus" />记一笔
        </button>
        <button v-if="!journal.activities.length" class="nl-link" @click="switchDemo(true)">
          先看看示例手记 <Icon name="chevron-right" />
        </button>
      </div>
      <div v-else class="nl-stream-body">
        <div v-if="view.focus && days[0][0] !== view.focus" class="nl-nothing">
          {{ md(view.focus) }} 没有记录
        </div>
        <div v-else-if="days[0][0] < view.week" class="nl-nothing">所选周没有记录</div>
        <template v-for="([date, entries], i) in days.slice(0, limit)" :key="date">
          <div v-if="oldWeek(i, date)" class="nl-old-week">
            {{ yearN(monday(date)) !== yearN(today) ? yearN(monday(date)) + ' 年 ' : ''
            }}{{ md(monday(date)) }} – {{ md(plus(monday(date), 6)) }}
          </div>
          <div class="nl-day-group" :data-stream-date="date">
            <div class="nl-day-head">
              <div>
                <span>{{ yearN(date) !== yearN(today) ? yearN(date) + '年' : '' }}{{ md(date) }}</span
                ><span class="nl-quiet">{{
                  date === today ? '今天' : date === plus(today, -1) ? '昨天' : weekd(date)
                }}</span>
              </div>
              <span>{{ entries.length }} 笔 · {{ fmt(journal.minutes(entries)) }}</span>
            </div>
            <EntryRow v-for="r in entries" :key="r.id" :row="r" />
          </div>
        </template>
        <div class="nl-stream-end" ref="sentinel">
          <button v-if="limit < days.length" class="nl-link" @click="limit += 10">查看更早的记录</button
          ><template v-else>已到最早的记录</template>
        </div>
      </div>
    </section>
    <section class="nl-block nl-progress">
      <div class="nl-block-title">
        <h2>活动进度</h2>
        <button class="nl-link" @click="navigate('activities')">
          全部<Icon name="chevron-right" />
        </button>
      </div>
      <button
        v-for="a in progress"
        :key="a.id"
        class="nl-progress-row"
        :class="'tone-' + a.color"
        @click="open({ type: 'detail', a: a.id })"
      >
        <span class="nl-progress-name"
          ><Chip :item="a" small /><b>{{ a.name }}</b
          ><span>{{ journal.position(a) }}</span></span
        >
        <span v-if="a.total" class="nl-meter"
          ><span :style="{ width: Math.min(100, (journal.progress(a) / a.total) * 100) + '%' }"
        /></span>
      </button>
      <button v-if="!progress.length" class="nl-more" @click="navigate('activities')">
        选择要追踪进度的活动<Icon name="arrow-right" />
      </button>
    </section>
  </div>
</template>

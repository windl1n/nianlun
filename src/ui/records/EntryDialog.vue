<script setup lang="ts">
import { computed, ref } from 'vue'
import { currentRound, keyOf, uid, type Entry } from '../../domain/model'
import { fmt } from '../../domain/journal'
import { labelDate, monday, nextOrder, validDate } from '../../domain/calendar'
import { put, remove } from '../../storage/repository'
import { journal, today, view, checkDay, ask, save, close, busy, failure } from '../store'
import { showDatePicker } from '../datePicker'
import { Icon } from '../icons'
import Chip from '../components/Chip.vue'
import Sheet from '../components/Sheet.vue'
import DurationDial from './DurationDial.vue'
import PositionInput from '../components/PositionInput.vue'
const props = defineProps<{ a: string; old?: Entry; date?: string }>()
const db = journal.value
const a = db.activity(props.a)
const old = props.old
const stableId = old?.id ?? uid()
const note = ref(old?.note ?? '')
const explicit = ref(old?.date || props.date)
const day = computed(() => explicit.value || today.value)
const min = ref(old?.min ?? db.defaultMinutes(a))
const eff = ref(old?.eff ?? 1)
const round = old?.round ?? currentRound(a)
const start = computed(() => db.progress(a, round, day.value))
const draft = ref<number | ''>()
const pos = computed({
  get: () => draft.value ?? (old ? (old.pos ?? '') : start.value),
  set(value: number | '') {
    draft.value = value
    if (!failure.value?.conflict) failure.value = null
  },
})
const canFinish = a.status !== 'done' && round === currentRound(a)
const manualFinish = ref<boolean>()
const finish = computed(
  () =>
    manualFinish.value ?? (draft.value !== undefined && db.reachesTotal(a, draft.value, day.value, old)),
)
function toggleFinish() {
  manualFinish.value = !finish.value
  failure.value = null
}
const step = a.step || db.prefs.step
const durations = Array.from({ length: Math.floor(1440 / step) }, (_, i) => (i + 1) * step)
if (!durations.includes(min.value)) {
  durations.push(min.value)
  durations.sort((a, b) => a - b)
}
const weights = Array.from({ length: 31 }, (_, i) => i / 10)
if (!weights.includes(eff.value)) {
  weights.push(eff.value)
  weights.sort((a, b) => a - b)
}
function pick(e: Event) {
  const el = e.target as HTMLInputElement
  if (el.validity.valid) explicit.value = el.value
}
function erase() {
  if (!old) return
  ask('删除这笔记录？', old.date + ' · ' + a.name + ' · ' + fmt(old.min), '确认删除', () => {
    void save([remove(old)], { message: '已删除这笔记录', undo: true, done: close })
  })
}
function submit(copy = false) {
  checkDay()
  if (!validDate(day.value) || day.value > today.value) return
  const row: Entry = {
    kind: 'entry',
    id: copy ? uid() : stableId,
    a: a.id,
    date: day.value,
    round,
    monthly: false,
    min: min.value,
    eff: eff.value,
    pos: a.unit ? (pos.value === '' ? null : pos.value) : (old?.pos ?? null),
    note: note.value.trim(),
    ord: !copy && old ? old.ord : nextOrder(db.lastOrder),
  }
  const edits = [put(row)]
  if (canFinish && finish.value) edits.push(put({ ...a, status: 'done' }))
  void save(edits, {
    message:
      (finish.value ? '已完成 ' : old && !copy ? '已修改 ' : '已记录 ') + a.name + ' · ' + fmt(row.min),
    undo: true,
    guards: [keyOf(a)],
    saveCopy: old && !copy ? () => submit(true) : undefined,
    done: () => {
      if (view.page === 'home' && (!old || old.date !== row.date || copy)) {
        view.week = monday(row.date)
        if (view.focus) view.focus = row.date
      }
      if (view.page === 'ring') view.rd = row.date
      close()
    },
  })
}
</script>
<template>
  <Sheet class="nl-record" :title="a.name" @submit="submit()">
    <template #icon><Chip :item="a" /></template>
    <div class="nl-meta-row">
      <span
        >{{ old ? '编辑记录' : day === today ? '新增记录' : '补记' }} ·
        {{ db.category(a.cat).name }}</span
      >
      <label class="nl-date-pick"
        ><Icon name="calendar-days" /><span>{{ labelDate(day, today) }}</span
        ><Icon name="chevron-down" />
        <input
          type="date"
          aria-label="选择日期"
          name="date"
          required
          :value="day"
          min="1901-01-01"
          :max="today"
          @input="pick"
          @change="pick"
          @click="showDatePicker"
        />
      </label>
    </div>
    <div class="nl-dials">
      <DurationDial label="时长 · 分钟" :values="durations" v-model="min" />
      <DurationDial v-if="a.eff" small label="有效度" :values="weights" v-model="eff" />
    </div>
    <PositionInput v-if="a.unit" :a="a" :start="old ? undefined : start" v-model="pos" />
    <div class="nl-note-field">
      <Icon name="pen-line" /><input
        type="text"
        name="note"
        aria-label="备注"
        maxlength="200"
        placeholder="添加备注（可选）"
        v-model="note"
      />
      <button
        v-if="canFinish"
        type="button"
        class="nl-entry-finish"
        data-act="entry:done"
        :aria-pressed="finish"
        aria-label="标记完成，保存记录时完成活动"
        :disabled="busy || !!failure?.conflict"
        @click="toggleFinish"
      >
        <Icon :name="finish ? 'circle-check' : 'circle'" />标记完成
      </button>
    </div>
    <div class="nl-submit-row">
      <button
        v-if="old"
        type="button"
        class="nl-mini"
        aria-label="删除这笔记录"
        :disabled="busy"
        @click="erase"
      >
        <Icon name="trash-2" />
      </button>
      <button
        type="submit"
        class="nl-pri nl-full"
        id="nl-save-entry"
        :disabled="busy || !!failure?.conflict"
      >
        {{
          busy ? '保存中…' : (old ? '保存修改' : '记录 ' + min + ' 分钟') + (finish ? '并完成活动' : '')
        }}
      </button>
    </div>
  </Sheet>
</template>

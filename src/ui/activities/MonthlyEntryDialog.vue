<script setup lang="ts">
import { ref } from 'vue'
import { currentRound, keyOf, uid, type Entry } from '../../domain/model'
import { fmt } from '../../domain/journal'
import { nextOrder, validDate } from '../../domain/calendar'
import { journal, save, close, ask, today, open, busy } from '../store'
import { put, remove } from '../../storage/repository'
import Sheet from '../components/Sheet.vue'
import { Icon } from '../icons'
const props = defineProps<{ id: string; old?: Entry }>()
const db = journal.value,
  a = db.activity(props.id)
const old = props.old
const month = ref(old?.date || today.value.slice(0, 7))
const minutes = ref<number | ''>(old?.min || '')
const rows = db.rowsFor(a).filter((r) => r.monthly)
const id = old?.id || uid()
const error = ref('')
function back() {
  open({ type: old ? 'history' : 'detail', a: a.id })
}
function erase() {
  if (!old) return
  ask('删除这笔补录？', old.date + ' · ' + a.name + ' · ' + fmt(old.min), '确认删除', () => {
    void save([remove(old)], { message: '已删除补录', undo: true, done: close })
  })
}
function submit() {
  if (!validDate(month.value + '-01') || month.value > today.value.slice(0, 7)) {
    error.value = '请选择过去或当前月份'
    return
  }
  if (!minutes.value) return
  const item: Entry = {
    kind: 'entry',
    id,
    a: a.id,
    monthly: true,
    date: month.value,
    min: minutes.value,
    ord: old?.ord ?? nextOrder(db.lastOrder),
    round: old?.round ?? currentRound(a),
    pos: null,
    eff: old?.eff ?? 1,
    note: old?.note ?? '月度补录',
  }
  void save([put(item)], {
    guards: [keyOf(a)],
    message: '已补录 ' + item.date + ' · ' + fmt(item.min),
    undo: true,
    done: close,
  })
}
</script>
<template>
  <Sheet
    class="nl-month-editor"
    :title="old ? '修改月度补录' : '按月补录'"
    :back="back"
    @submit="submit"
  >
    <p class="nl-confirm-copy">{{ a.name }} · 仅计入月、年和活动累计。已有日期的记录无需再填。</p>
    <div class="nl-formbody">
      <label class="nl-field"
        ><span>月份</span
        ><input
          type="month"
          required
          name="month"
          min="1901-01"
          :max="today.slice(0, 7)"
          v-model="month"
      /></label>
      <label class="nl-field"
        ><span>补充时长（分钟）</span
        ><input
          type="number"
          required
          name="minutes"
          inputmode="numeric"
          min="1"
          max="44640"
          step="1"
          placeholder="例如 90"
          v-model.number="minutes"
      /></label>
    </div>
    <div class="nl-form-error" role="alert">{{ error }}</div>
    <div class="nl-submit-row">
      <button type="button" v-if="old" class="nl-mini" aria-label="删除补录" @click="erase">
        <Icon name="trash-2" />
      </button>
      <button type="submit" class="nl-pri nl-full" :disabled="busy">
        {{ old ? '保存修改' : '计入累计' }}
      </button>
    </div>
    <div v-if="!old && rows.length" class="nl-history-list">
      <button
        v-for="r in rows"
        type="button"
        class="nl-past-line"
        :key="r.id"
        @click="open({ type: 'history', a: a.id, old: r })"
      >
        <span>{{ r.date.replace('-', ' 年 ') }} 月</span><b>{{ fmt(r.min) }}</b
        ><Icon name="chevron-right" />
      </button>
    </div>
  </Sheet>
</template>

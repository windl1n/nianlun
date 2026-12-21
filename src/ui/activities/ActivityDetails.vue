<script setup lang="ts">
import { computed, ref } from 'vue'
import { currentRound, uid, keyOf, type Activity } from '../../domain/model'
import { fmt, rich, statusText } from '../../domain/journal'
import { nextOrder } from '../../domain/calendar'
import { put } from '../../storage/repository'
import {
  journal,
  view,
  today,
  ask,
  open,
  close,
  save,
  navigate,
  busy,
  checkDay,
  activityTab,
} from '../store'
import { Icon } from '../icons'
import Sheet from '../components/Sheet.vue'
import Chip from '../components/Chip.vue'
import PositionInput from '../components/PositionInput.vue'
import Badge from '../components/Badge.vue'
import EntryRow from '../components/EntryRow.vue'
const props = defineProps<{ id: string; fix?: boolean }>()
const db = journal.value
const a = db.activity(props.id)
const rows = db.rowsFor(a)
const sections = a.rounds
  .map((rid, i) => {
    const records = rows.filter((row) => row.round === rid)
    return { rid, n: i + 1, total: db.minutes(records), records, position: db.position(a, rid) }
  })
  .reverse()
const supplements = rows.filter((r) => r.monthly)
const done = a.status === 'done',
  paused = a.status === 'pause'
const pos = ref<number | ''>(db.progress(a))
const finish = computed(() => pos.value !== db.progress(a) && db.reachesTotal(a, pos.value, today.value))
const shown = ref(15)
function detail() {
  open({ type: 'detail', a: a.id })
}
function set(status: Activity['status']) {
  void save([put({ ...a, status })], {
    message: a.name + ' · ' + statusText[status],
    undo: true,
    done: close,
  })
}
function fixPosition() {
  checkDay()
  if (pos.value === '') return
  const edits = [
    put({
      kind: 'correction',
      id: uid(),
      a: a.id,
      round: currentRound(a),
      date: today.value,
      ord: nextOrder(db.lastOrder),
      pos: pos.value,
    }),
  ]
  if (finish.value) edits.push(put({ ...a, status: 'done' }))
  void save(edits, { guards: [keyOf(a)], done: detail })
}
function repeat() {
  ask(
    '再来一遍？',
    '保留前 ' + a.rounds.length + ' 遍的记录、时长和进度，从头开始。',
    '开始第 ' + (a.rounds.length + 1) + ' 遍',
    () => {
      void save([put({ ...a, status: 'active', rounds: [...a.rounds, uid()] })], {
        done: () => {
          view.tab = activityTab.value
          detail()
        },
      })
    },
  )
}
function onRing() {
  const d = rows[0]?.date ?? today.value
  view.rd = d.length === 7 ? d + '-01' : d
  view.query = 'temp'
  view.custom = { cats: [], ids: [a.id] }
  navigate('ring', true, 'year')
}
</script>
<template>
  <Sheet v-if="fix" class="nl-fix" title="修正进度" :back="detail" @submit="fixPosition">
    <p class="nl-confirm-copy">{{ a.name }} · 修正进度不计入时长。</p>
    <PositionInput :a="a" required v-model="pos" />
    <button class="nl-pri nl-full" type="submit" :disabled="busy">
      {{ finish ? '更新进度并完成活动' : '更新进度' }}
    </button>
  </Sheet>
  <Sheet v-else class="detail" :title="a.name">
    <template #icon><Chip :item="a" /></template>
    <div class="nl-meta-row">
      <span class="nl-detail-state"
        ><Badge :status="a.status" /><span
          >{{ db.category(a.cat).name
          }}{{ a.rounds.length > 1 ? ' · 第 ' + a.rounds.length + ' 遍' : '' }}</span
        ></span
      >
      <button
        type="button"
        class="nl-link"
        :data-act="'modify:' + a.id"
        @click="open({ type: 'activity', a })"
      >
        <Icon name="pencil" />编辑活动
      </button>
    </div>
    <div class="nl-detail-total">
      <div><span>累计投入</span><strong v-html="rich(db.minutes(rows))" /></div>
      <div v-if="a.eff"><span>有效投入</span><strong v-html="rich(db.minutes(rows, true))" /></div>
      <div v-else>
        <span>累计记录</span><strong>{{ rows.length }}<small>笔</small></strong>
      </div>
    </div>
    <div v-if="a.unit" class="nl-detail-prog" :class="'tone-' + a.color">
      <div>
        <b>{{ db.position(a) }}</b><button
          type="button"
          class="nl-link"
          :data-act="'fixpos:' + a.id"
          @click="open({ type: 'fix', a: a.id })"
        >
          修正进度
        </button>
      </div>
      <span v-if="a.total" class="nl-meter"
        ><span :style="{ width: Math.min(100, (db.progress(a) / a.total) * 100) + '%' }"
      /></span>
    </div>
    <div class="nl-past" v-if="a.rounds.length > 1">
      <div>
        <span>已完成 {{ a.rounds.length - (done ? 0 : 1) }} 遍</span
        ><span>本遍 {{ fmt(sections[0].total) }}</span>
      </div>
    </div>
    <button
      type="button"
      class="nl-link"
      :data-act="'history:' + a.id"
      @click="open({ type: 'history', a: a.id })"
    >
      <Icon name="history" />按月补录旧备忘录{{
        supplements.length ? ' · ' + fmt(db.minutes(supplements)) : ''
      }}
    </button>
    <div class="nl-op">
      <button type="button" class="nl-secondary" :data-act="'onring:' + a.id" @click="onRing">
        <Icon name="target" />查看年轮
      </button>
      <button type="button" class="nl-secondary" v-if="done" @click="set('active')">恢复本遍</button>
      <template v-else-if="!paused">
        <button
          type="button"
          class="nl-secondary"
          :data-act="'state:' + a.id + ':pause'"
          @click="set('pause')"
        >
          暂停
        </button>
        <button
          type="button"
          class="nl-secondary"
          :data-act="'state:' + a.id + ':done'"
          @click="set('done')"
        >
          完成
        </button>
      </template>
    </div>
    <button type="button" class="nl-pri nl-full" v-if="done" @click="repeat">
      <Icon name="repeat-2" />再来一遍
    </button>
    <button type="button" class="nl-pri nl-full" v-else-if="paused" @click="set('active')">
      继续活动
    </button>
    <button type="button" class="nl-pri nl-full" v-else @click="open({ type: 'entry', a: a.id })">
      <Icon name="plus" />记一笔
    </button>
    <div class="nl-history-list" v-if="rows.length || a.rounds.length > 1">
      <details v-for="group in sections" :key="group.rid" class="nl-records">
        <summary>
          {{
            a.rounds.length > 1
              ? '第 ' +
                group.n +
                ' 遍 · ' +
                (group.n < a.rounds.length ? '已完成' : statusText[a.status]) +
                ' · '
              : '历次投入 · '
          }}{{ group.records.length }} 笔 · {{ fmt(group.total)
          }}{{ group.position ? ' · ' + group.position : '' }}
        </summary>
        <EntryRow v-for="row in group.records.slice(0, shown)" :key="row.id" :row="row" dated />
        <button type="button" v-if="group.records.length > shown" class="nl-link" @click="shown += 30">
          查看更早的记录
        </button>
      </details>
    </div>
  </Sheet>
</template>

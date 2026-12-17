<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Body, Key, Version } from '../../domain/model'
import type { Plan } from '../../sync/merge'
import { busy } from '../store'
import { inFlight, resolveConflicts } from './controller'
import { describePlan, formatSyncTime } from './conflicts'

const props = defineProps<{ plan: Plan }>()
const labels = {
  category: '分类',
  activity: '活动',
  entry: '时间记录',
  correction: '进度修正',
  preferences: '偏好设置',
  combo: '统计组合',
}
const picked = ref<Record<string, number>>({})
watch(
  () => props.plan,
  () => (picked.value = {}),
)
const allSelected = computed(() => props.plan.conflicts.every((c) => picked.value[c.key] !== undefined))
const describe = computed(() => describePlan(props.plan))
const activityConflict = computed(() => props.plan.conflicts.some((c) => c.key.startsWith('activity/')))
function kind(row: Version) {
  return labels[row.key.split('/')[0] as Body['kind']]
}
function decide() {
  if (!allSelected.value) return
  void resolveConflicts(new Map(Object.entries(picked.value) as [Key, number][]))
}
</script>
<template>
  <form class="nl-cloud-review" @submit.prevent="decide">
    <fieldset v-for="(c, i) in plan.conflicts" :key="c.key">
      <legend>{{ i + 1 }} · {{ kind(c.options[0].row) }}</legend>
      <label
        v-for="(option, index) in c.options"
        :key="index"
        :class="{ chosen: picked[c.key] === index }"
      >
        <input
          v-model="picked[c.key]"
          type="radio"
          :name="'choice-' + i"
          :value="index"
          :disabled="inFlight"
        />
        <span
          ><b>{{ option.local ? '本机' : '云端' }} · {{ formatSyncTime(option.row.changedAt) }}</b
          ><span>{{ describe(option.row.value) }}</span></span
        >
      </label>
    </fieldset>
    <p v-if="activityConflict">
      本遍时长和进度仅统计无冲突的记录。若两端各自重开，所选版本作为当前一遍，其他遍仍保留。
    </p>
    <p>每项采用你选中的版本。未确认前可以继续在本机记录。</p>
    <button
      class="nl-pri nl-full"
      data-act="sync:resolve"
      type="submit"
      :disabled="busy || inFlight || !allSelected"
    >
      保留所选版本并同步
    </button>
  </form>
</template>

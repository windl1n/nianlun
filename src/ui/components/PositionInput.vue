<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Activity } from '../../domain/model'
import { Icon } from '../icons'
import { view } from '../store'
const props = defineProps<{ a: Activity; required?: boolean; start?: number }>()
const position = defineModel<number | ''>({ required: true })
const limit = props.a.total || Number.MAX_SAFE_INTEGER - 1
const current = computed(() => Math.max(0, Math.min(limit, Number(position.value))))
// Without a total, keep the scale steady while dragging back from a typed position.
const sliderMax = computed<number>(
  (previous) =>
    props.a.total || Math.min(limit, Math.max(previous ?? 0, (props.start ?? 0) + 20, current.value)),
)
const pageSize = 14
const offset = ref(0)
watch(
  current,
  (n) => {
    offset.value = Math.max(0, Math.ceil(n / pageSize) - 1) * pageSize
  },
  { immediate: true },
)
const last = computed(() => Math.min(offset.value + pageSize, limit))
const blocks = computed(() =>
  Array.from({ length: last.value - offset.value }, (_, i) => offset.value + i + 1),
)
const delta = computed(() => {
  if (props.start === undefined || position.value === '' || position.value === props.start) return ''
  const n = position.value - props.start
  return (n > 0 ? '+' : '') + n + ' ' + props.a.unit
})
function select(n: number) {
  position.value = Math.min(limit, Math.max(0, n))
}
</script>
<template>
  <div class="nl-pos" :class="{ wide: current >= 100000 || a.unit.length > 3 }">
    <label for="nl-pos"
      >当前位置<small v-if="delta" aria-hidden="true">{{ delta }}</small></label
    >
    <button type="button" class="nl-mini" aria-label="上一个位置" @click="select(current - 1)">
      <Icon name="minus" />
    </button>
    <input
      id="nl-pos"
      name="pos"
      type="number"
      inputmode="numeric"
      min="0"
      :max="limit"
      :required="required"
      v-model.number="position"
    />
    <span>{{ a.unit }}</span>
    <button type="button" class="nl-mini" aria-label="下一个位置" @click="select(current + 1)">
      <Icon name="plus" />
    </button>
    <div class="nl-pos-quick" v-if="start !== undefined">
      <div class="nl-seg" role="group" aria-label="进度选择方式">
        <button
          v-for="(label, mode) in { slider: '滑块', blocks: '方块' }"
          :key="mode"
          type="button"
          :class="{ on: view.positionMode === mode }"
          :aria-pressed="view.positionMode === mode"
          @click="view.positionMode = mode"
        >
          {{ label }}
        </button>
      </div>
      <template v-if="view.positionMode === 'slider'">
        <span>0</span>
        <input
          type="range"
          min="0"
          :max="sliderMax"
          aria-label="选择进度"
          :aria-valuetext="current + ' ' + a.unit + ' ' + delta"
          :value="current"
          @input="select(($event.target as HTMLInputElement).valueAsNumber)"
        />
        <span>{{ sliderMax }}</span>
      </template>
      <div v-else-if="limit > pageSize" class="nl-arrows">
        <button
          type="button"
          class="nl-mini"
          aria-label="上一组进度"
          :disabled="!offset"
          @click="offset -= pageSize"
        >
          <Icon name="chevron-left" />
        </button>
        <span>{{ offset + 1 }}–{{ last }}</span>
        <button
          type="button"
          class="nl-mini"
          aria-label="下一组进度"
          :disabled="last === limit"
          @click="offset += pageSize"
        >
          <Icon name="chevron-right" />
        </button>
      </div>
      <span v-else>共 {{ a.total }} {{ a.unit }}</span>
    </div>
    <div
      v-if="start !== undefined && view.positionMode === 'blocks'"
      class="nl-pos-blocks"
      role="group"
      aria-label="点选进度"
      :style="{ '--digits': String(last).length + 'ch' }"
    >
      <button
        v-for="n in blocks"
        :key="n"
        type="button"
        :class="{ filled: n <= current, added: n > start && n <= current }"
        :aria-pressed="n === position"
        :aria-label="'第 ' + n + ' ' + a.unit"
        @click="select(n)"
      >
        {{ n }}
      </button>
    </div>
  </div>
</template>

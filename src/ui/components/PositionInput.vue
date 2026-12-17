<script setup lang="ts">
import type { Activity } from '../../domain/model'
import { Icon } from '../icons'
const props = defineProps<{ a: Activity; required?: boolean }>()
const position = defineModel<number | ''>({ required: true })
const emit = defineEmits<{ touch: [] }>()
function step(n: number) {
  emit('touch')
  position.value = Math.min(
    props.a.total || Number.MAX_SAFE_INTEGER,
    Math.max(0, (Number(position.value) || 0) + n),
  )
}
</script>
<template>
  <div class="nl-pos">
    <label for="nl-pos">当前位置</label>
    <button type="button" class="nl-mini" aria-label="上一个位置" @click="step(-1)">
      <Icon name="minus" />
    </button>
    <input
      id="nl-pos"
      name="pos"
      type="number"
      inputmode="numeric"
      min="0"
      :max="a.total || undefined"
      :required="required"
      v-model.number="position"
      @input="emit('touch')"
    />
    <span>{{ a.unit }}</span>
    <button type="button" class="nl-mini" aria-label="下一个位置" @click="step(1)">
      <Icon name="plus" />
    </button>
  </div>
</template>

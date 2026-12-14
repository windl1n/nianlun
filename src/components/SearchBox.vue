<script setup lang="ts">
import { ref } from 'vue'
import { Icon } from '../ui/icons'
withDefaults(defineProps<{ id: string; placeholder?: string }>(), {
  placeholder: '搜索活动或分类',
})
const value = defineModel<string>({ required: true })
const input = ref<HTMLInputElement>()
defineExpose({ focus: () => input.value?.focus() })
function reset() {
  value.value = ''
  input.value?.focus({ preventScroll: true })
}
function key(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return
  if (e.key === 'Escape' && value.value) {
    e.preventDefault()
    e.stopPropagation()
    reset()
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    input.value?.blur()
  }
}
</script>
<template>
  <div class="nl-activity-search">
    <Icon name="search" />
    <input
      type="search"
      :id="id"
      ref="input"
      :placeholder="placeholder"
      :aria-label="placeholder"
      :aria-controls="id + '-results'"
      autocomplete="off"
      enterkeyhint="search"
      maxlength="80"
      v-model="value"
      @keydown="key"
    />
    <button type="button" aria-label="清空搜索" :hidden="!value" @click="reset">
      <Icon name="x" />
    </button>
  </div>
</template>

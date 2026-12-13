<script setup lang="ts">
import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { failure } from '../ui/store'
const props = defineProps<{ values: number[]; small?: boolean; label: string }>()
const value = defineModel<number>({ required: true })
const scroll = ref<HTMLElement>()
let height = 52
let last = 0
let drag: { y: number; index: number } | undefined
let dragged = false
let resize: ResizeObserver
function select(i: number, move = true, focus = false) {
  const index = Math.max(0, Math.min(props.values.length - 1, i))
  if (value.value !== props.values[index]) {
    value.value = props.values[index]
    if (!failure.value?.conflict) failure.value = null
  }
  if (scroll.value && move) {
    scroll.value.scrollTop = index * height
    if (focus) (scroll.value.children[index] as HTMLElement)?.focus({ preventScroll: true })
  }
}
function snap() {
  if (scroll.value) select(Math.round(scroll.value.scrollTop / height), false)
}
function step(n: number, focus = false) {
  select(props.values.indexOf(value.value) + n, true, focus)
}
function wheel(e: WheelEvent) {
  const now = performance.now()
  if (e.deltaY && (Math.abs(e.deltaY) > 25 || now - last > 100 || !last)) {
    step(Math.sign(e.deltaY))
    last = now
  }
}
function start(e: PointerEvent) {
  dragged = false
  if (e.pointerType === 'mouse' && e.button === 0)
    drag = { y: e.clientY, index: props.values.indexOf(value.value) }
}
function move(e: PointerEvent) {
  if (!drag || !e.buttons || Math.abs(e.clientY - drag.y) <= 5) return
  dragged = true
  scroll.value!.setPointerCapture(e.pointerId)
  select(drag.index + Math.round((drag.y - e.clientY) / height))
}
function align() {
  const el = scroll.value!
  height = parseFloat(getComputedStyle(el).getPropertyValue('--row')) || 52
  select(props.values.indexOf(value.value))
}
onMounted(async () => {
  await nextTick()
  if (!scroll.value) return
  align()
  resize = new ResizeObserver(align)
  resize.observe(scroll.value)
})
onBeforeUnmount(() => resize?.disconnect())
</script>
<template>
  <section class="nl-dial-wrap" :class="{ small }">
    <span>{{ label }}</span>
    <div class="nl-dial" :data-wheel="small ? 'eff' : 'min'">
      <div
        class="nl-scroll"
        ref="scroll"
        role="group"
        :aria-label="label"
        @scroll.passive="snap"
        @wheel.prevent="wheel"
        @pointerdown="start"
        @pointermove="move"
        @pointerup="drag = undefined"
        @pointercancel="drag = undefined"
        @keydown.up.prevent="step(-1, true)"
        @keydown.down.prevent="step(1, true)"
        @keydown.home.prevent="select(0, true, true)"
        @keydown.end.prevent="select(values.length - 1, true, true)"
      >
        <button
          v-for="(n, i) in values"
          :key="n"
          type="button"
          :aria-label="n + (small ? ' 倍有效度' : '分钟')"
          :data-index="i"
          :class="{ sel: n === value }"
          :tabindex="value === n ? 0 : -1"
          :aria-pressed="value === n"
          @click="!dragged && select(i)"
        >
          {{ small ? n.toFixed(1) : n }}
        </button>
      </div>
      <div class="nl-band" aria-hidden="true" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { failure } from '../ui/store'
const props = defineProps<{ values: number[]; small?: boolean; label: string }>()
const value = defineModel<number>({ required: true })
const scroll = ref<HTMLElement>()
let height = 52
let target: number | undefined
let settle: ReturnType<typeof setTimeout>
let drag: { y: number; top: number } | undefined
let dragged = false
let resize: ResizeObserver
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
function stop() {
  clearTimeout(settle)
  target = undefined
  scroll.value?.style.removeProperty('scroll-snap-type')
}
function select(i: number, move = true, focus = false) {
  const index = Math.max(0, Math.min(props.values.length - 1, i))
  if (value.value !== props.values[index]) {
    value.value = props.values[index]
    if (!failure.value?.conflict) failure.value = null
  }
  if (scroll.value && move) {
    stop()
    scroll.value.scrollTop = index * height
    if (focus) (scroll.value.children[index] as HTMLElement)?.focus({ preventScroll: true })
  }
}
function readPosition() {
  if (scroll.value) select(Math.round(scroll.value.scrollTop / height), false)
}
function step(n: number, focus = false) {
  select(props.values.indexOf(value.value) + n, true, focus)
}
function wheel(e: WheelEvent) {
  if (!e.deltaY || e.ctrlKey) return
  e.preventDefault()
  const el = scroll.value!
  // Common detented wheels report 100 or 120 pixels per notch.
  const tick = e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || [100, 120].includes(Math.abs(e.deltaY))
  const delta = tick ? Math.sign(e.deltaY) * height : (e.deltaY * height) / 110
  // Keep fractional trackpad motion between events. Snap only when the gesture ends.
  el.style.scrollSnapType = 'none'
  target = Math.max(0, Math.min((props.values.length - 1) * height, (target ?? el.scrollTop) + delta))
  el.scrollTo({ top: target, behavior: tick && !reduce.matches ? 'smooth' : 'auto' })
  clearTimeout(settle)
  settle = setTimeout(() => finish(target!), 120)
}
function finish(top: number) {
  const el = scroll.value!
  stop()
  el.scrollTo({ top: Math.round(top / height) * height, behavior: reduce.matches ? 'auto' : 'smooth' })
  if (reduce.matches) readPosition()
}
function start(e: PointerEvent) {
  stop()
  dragged = false
  if (e.pointerType === 'mouse' && e.button === 0) drag = { y: e.clientY, top: scroll.value!.scrollTop }
}
function move(e: PointerEvent) {
  if (!drag || !e.buttons || (!dragged && Math.abs(e.clientY - drag.y) <= 4)) return
  const el = scroll.value!
  if (!dragged) {
    dragged = true
    el.setPointerCapture(e.pointerId)
    el.style.scrollSnapType = 'none'
  }
  el.scrollTop = drag.top + drag.y - e.clientY
}
function end() {
  if (drag && dragged) finish(scroll.value!.scrollTop)
  drag = undefined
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
  resize = new ResizeObserver(() => {
    if (scroll.value && scroll.value.clientHeight !== height * 3) align()
  })
  resize.observe(scroll.value)
})
onBeforeUnmount(() => {
  clearTimeout(settle)
  resize?.disconnect()
})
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
        @scroll.passive="readPosition"
        @wheel="wheel"
        @pointerdown="start"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="end"
        @keydown.up.prevent="step(-1, true)"
        @keydown.down.prevent="step(1, true)"
        @keydown.home.prevent="select(0, true, true)"
        @keydown.end.prevent="select(values.length - 1, true, true)"
      >
        <button
          v-for="(n, i) in values"
          :key="n"
          v-memo="[n === value]"
          type="button"
          :aria-label="n + (small ? ' 倍有效度' : '分钟')"
          :data-index="i"
          :class="{ sel: n === value }"
          :tabindex="value === n ? 0 : -1"
          :aria-pressed="value === n"
          @click="!dragged && select(i)"
        >
          <span>{{ small ? n.toFixed(1) : n }}</span>
        </button>
      </div>
      <div class="nl-band" aria-hidden="true" />
    </div>
  </section>
</template>

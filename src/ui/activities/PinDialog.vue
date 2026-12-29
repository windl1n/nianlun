<script setup lang="ts">
import { shallowRef, ref } from 'vue'
import { pinnedFirst, statusText } from '../../domain/journal'
import { put } from '../../storage/repository'
import { journal, busy, close, save } from '../store'
import { Icon } from '../icons'
import Sheet from '../components/Sheet.vue'
import Chip from '../components/Chip.vue'

const db = journal.value
const original = db.activities.filter((a) => a.pin).sort(pinnedFirst)
const pins = shallowRef(original)
const dragging = ref(-1)
const target = ref(-1)
function move(from: number, to: number) {
  if (from < 0 || to < 0 || from === to || busy.value) return
  const list = pins.value.slice()
  list.splice(to, 0, ...list.splice(from, 1))
  pins.value = list
}
function start(e: PointerEvent, i: number) {
  if (!e.isPrimary || e.button !== 0 || busy.value) return
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  dragging.value = target.value = i
}
function drag(e: PointerEvent) {
  if (dragging.value < 0 || !e.isPrimary) return
  const dialog = (e.currentTarget as HTMLElement).closest('dialog')!
  const { top, bottom } = dialog.getBoundingClientRect()
  if (e.clientY < top + 36) dialog.scrollTop -= 12
  if (e.clientY > bottom - 36) dialog.scrollTop += 12
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pin-index]')
  if (row) target.value = Number(row.dataset.pinIndex)
}
function drop(e: PointerEvent) {
  if (!e.isPrimary) return
  move(dragging.value, target.value)
  dragging.value = target.value = -1
}
function submit() {
  if (pins.value.every((a, i) => a === original[i])) return close()
  const edits = pins.value.flatMap((a, i) =>
    a.pinOrder === i + 1 ? [] : [put({ ...a, pinOrder: i + 1 })],
  )
  void save(edits, { message: '已更新置顶顺序', done: close })
}
</script>
<template>
  <Sheet title="管理置顶" @submit="submit">
    <p class="nl-quiet">
      {{
        pins.length
          ? '拖动左侧手柄或点击箭头调整顺序。按分类展示时，仅调整分类内的顺序。'
          : '在编辑活动时勾选「置顶到周矩阵」即可添加。'
      }}
    </p>
    <div
      v-for="(a, i) in pins"
      :key="a.id"
      :data-pin-index="i"
      class="pin-row"
      :class="{ target: target === i }"
    >
      <span
        class="handle"
        aria-hidden="true"
        @pointerdown="start($event, i)"
        @pointermove="drag"
        @pointerup="drop"
        @lostpointercapture="dragging = target = -1"
        ><Icon name="grip-vertical"
      /></span>
      <Chip :item="a" small />
      <div class="pin-name">
        {{ a.name }}<small>{{ db.category(a.cat).name }} · {{ statusText[a.status] }}</small>
      </div>
      <button
        type="button"
        class="nl-mini"
        :aria-label="'上移' + a.name"
        :disabled="busy || !i"
        @click="move(i, i - 1)"
      >
        <Icon name="chevron-up" />
      </button>
      <button
        type="button"
        class="nl-mini"
        :aria-label="'下移' + a.name"
        :disabled="busy || i === pins.length - 1"
        @click="move(i, i + 1)"
      >
        <Icon name="chevron-down" />
      </button>
    </div>
    <div class="nl-submit-row">
      <button class="nl-pri nl-full" type="submit" :disabled="busy">完成</button>
    </div>
  </Sheet>
</template>
<style scoped>
.pin-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  border-bottom: 1px solid var(--line);
}
.handle {
  touch-action: none;
  cursor: grab;
  display: grid;
  place-items: center;
  width: 36px;
  height: 44px;
  color: var(--quiet);
  user-select: none;
}
.target {
  background: var(--bg);
  box-shadow: inset 3px 0 var(--forest);
}
.pin-name {
  flex: 1;
  overflow-wrap: anywhere;
  min-width: 0;
}
.pin-name small {
  display: block;
  color: var(--sub);
}
</style>

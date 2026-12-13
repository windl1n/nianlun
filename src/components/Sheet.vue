<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, useId, nextTick, watch } from 'vue'
import { Icon } from '../ui/icons'
import { busy, close, confirmBox, failure } from '../ui/store'
import Failure from './Failure.vue'
const props = defineProps<{
  title: string
  back?: () => void
  cancel?: () => void
  confirmation?: boolean
}>()
const emit = defineEmits<{ submit: [] }>()
const dialog = ref<HTMLDialogElement>()
const id = useId()
function cancel() {
  if (!busy.value) (props.cancel || close)()
}
function outside(e: MouseEvent) {
  if (e.target !== dialog.value) return
  const b = dialog.value.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) cancel()
}
onMounted(() => {
  dialog.value!.showModal()
  dialog.value!.scrollTop = 0
})
onBeforeUnmount(() => dialog.value?.close())
watch(failure, async (error) => {
  if (!error) return
  await nextTick()
  dialog.value?.querySelector('.nl-error-card')?.scrollIntoView({ block: 'nearest' })
})
</script>
<template>
  <dialog ref="dialog" class="nl-dialog" :aria-labelledby="id" @cancel.prevent="cancel" @click="outside">
    <form
      @submit.prevent="!busy && emit('submit')"
      :aria-busy="busy"
      @input="!failure?.conflict && (failure = null)"
    >
      <div class="nl-modal-title">
        <button
          v-if="back"
          type="button"
          class="nl-mini"
          aria-label="返回"
          :disabled="busy"
          @click="back"
        >
          <Icon name="arrow-left" />
        </button>
        <h2 :id="id"><slot name="icon" />{{ title }}</h2>
        <button
          type="button"
          class="nl-mini"
          aria-label="关闭"
          :disabled="busy"
          data-act="close"
          @click="cancel"
        >
          <Icon name="x" />
        </button>
      </div>
      <slot />
      <Failure v-if="confirmation || !confirmBox" />
    </form>
  </dialog>
</template>

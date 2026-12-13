<script setup lang="ts">
import { computed } from 'vue'
import { fmt, rich } from '../domain/journal'
import type { Entry } from '../domain/model'
import { journal, open } from '../ui/store'
import { Icon } from '../ui/icons'
import Chip from './Chip.vue'
const props = defineProps<{ row: Entry; dated?: boolean }>()
const a = computed(() => journal.value.activity(props.row.a))
const hint = computed(
  () =>
    props.row.note ||
    (a.value.unit && props.row.pos != null
      ? '第 ' + props.row.pos + ' ' + a.value.unit
      : journal.value.category(a.value.cat).name),
)
</script>
<template>
  <button
    type="button"
    class="nl-entry"
    :data-act="'edit:' + row.id"
    :aria-label="'编辑 ' + a.name + ' ' + fmt(row.min)"
    @click="open({ type: row.monthly ? 'history' : 'entry', a: a.id, old: row })"
  >
    <Chip :item="a" />
    <span class="nl-entry-info"
      ><b>{{ dated ? row.date : a.name }}</b
      ><span class="nl-remark">{{ hint }}</span></span
    >
    <span class="nl-end"
      ><span class="nl-weight" v-if="a.eff && row.eff !== 1">× {{ row.eff }}</span
      ><b v-html="rich(row.min)" /><Icon name="chevron-right"
    /></span>
  </button>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { md, weekd, yearN } from '../../domain/calendar'
import { fmt, matches } from '../../domain/journal'
import { journal, open, today } from '../store'
import Sheet from '../components/Sheet.vue'
import Chip from '../components/Chip.vue'
import { Icon } from '../icons'
const props = defineProps<{ date?: string; cat?: string }>()
const day = computed(() => props.date || today.value)
const search = ref('')
const choices = computed(() =>
  journal.value.activities.filter((a) => a.status === 'active' && (!props.cat || a.cat === props.cat)),
)
const visible = computed(() =>
  choices.value.filter((a) => matches(search.value, a.name, journal.value.category(a.cat).name)),
)
</script>
<template>
  <Sheet class="picker" :title="cat ? '记一笔 · ' + journal.category(cat).name : '记一笔'">
    <div class="nl-picker-caption">
      {{ day === today ? '今天 · ' : yearN(day) !== yearN(today) ? yearN(day) + '年' : '' }}{{ md(day) }}
      {{ weekd(day) }}
    </div>
    <div v-if="choices.length > 8" class="nl-activity-search">
      <Icon name="search" /><input
        type="search"
        v-model="search"
        aria-label="搜索活动或分类"
        placeholder="搜索活动或分类"
      />
    </div>
    <div class="nl-picker">
      <button
        type="button"
        class="nl-pick"
        v-for="a in visible"
        :key="a.id"
        @click="open({ type: 'entry', a: a.id, date })"
        :data-act="'add:' + a.id + ':' + day"
      >
        <Chip :item="a" /><b>{{ a.name }}</b
        ><span>{{ fmt(journal.defaultMinutes(a)) }}</span
        ><Icon name="chevron-right" />
      </button>
      <p class="nl-quiet" v-if="!visible.length">没有匹配的进行中活动</p>
    </div>
    <button
      class="nl-secondary nl-full"
      type="button"
      data-act="new-add"
      @click="open({ type: 'activity', cat, then: true, date })"
    >
      <Icon name="plus" />新建活动
    </button>
  </Sheet>
</template>

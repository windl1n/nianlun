<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { demo, journal, open, view } from '../store'
import { pinnedFirst, fmt, rich, matches, statusText, phaseIcon } from '../../domain/journal'
import { Icon } from '../icons'
import Chip from '../components/Chip.vue'
import SearchBox from '../components/SearchBox.vue'
import Badge from '../components/Badge.vue'
const tabs = ['all', 'active', 'pause', 'done'] as const
const searching = computed(() => !!view.search.trim())
const categoryLimit = ref(10)
const extra = ref(new Map<string, number>())
const key = 'nianlun:' + import.meta.env.BASE_URL + ':activity-folds'
const folds = ref(new Map<string, boolean>())
if (!demo.value) {
  try {
    folds.value = new Map(JSON.parse(localStorage.getItem(key) ?? '[]'))
  } catch {
    /* Use defaults when device storage is unavailable. */
  }
}
function fold(ids: string[], closed: boolean) {
  for (const id of ids) folds.value.set(view.tab + '/' + id, closed)
  if (!demo.value) {
    try {
      localStorage.setItem(key, JSON.stringify([...folds.value]))
    } catch {
      /* Keep the selection for this visit. */
    }
  }
}
watch(
  () => view.tab,
  () => {
    categoryLimit.value = 10
    extra.value.clear()
  },
)
const results = computed(() => {
  const db = journal.value
  const count = { all: 0, active: 0, pause: 0, done: 0 }
  const groups = db.categories
    .map((cat) => {
      const children = db.byCategory.get(cat.id) ?? []
      const items = children
        .filter((a) => {
          if (!matches(view.search, cat.name, a.name)) return false
          count.all++
          count[a.status]++
          return view.tab === 'all' || a.status === view.tab
        })
        .sort(pinnedFirst)
        .map((a) => {
          const rows = db.rowsFor(a)
          return {
            a,
            minutes: db.minutes(rows),
            caption:
              (a.rounds.length > 1 ? '第 ' + a.rounds.length + ' 遍 · ' : '') +
              (a.unit ? db.position(a) : rows.length + ' 笔投入'),
          }
        })
      const empty = !children.length && view.tab === 'all' && matches(view.search, cat.name)
      return { cat, items, empty, minutes: items.reduce((n, i) => n + i.minutes, 0) }
    })
    .filter((group) => group.empty || group.items.length)
  return { count, groups }
})
const visible = computed(() => {
  const groups = results.value.groups
  return groups.slice(0, searching.value ? groups.length : categoryLimit.value).map((group) => {
    const { cat, items } = group
    const closed =
      !searching.value &&
      (folds.value.get(view.tab + '/' + cat.id) ?? !items.some((i) => i.a.status === 'active'))
    const initial = Math.max(5, items.filter((i) => i.a.pin).length)
    const limit = searching.value ? items.length : initial + (extra.value.get(cat.id) ?? 0)
    return { ...group, closed, initial, limit }
  })
})
function foldAll(closed: boolean) {
  fold(
    results.value.groups.map((g) => g.cat.id),
    closed,
  )
}
watch(
  () => view.reveal,
  async (target) => {
    if (!target) return
    view.reveal = undefined
    const { cat: id, activity } = target
    const index = results.value.groups.findIndex((g) => g.cat.id === id)
    categoryLimit.value = Math.max(categoryLimit.value, Math.ceil((index + 1) / 10) * 10)
    const group = visible.value[index]
    if (!group) return
    if (group.closed) fold([id], false)
    const position = group.items.findIndex((i) => i.a.id === activity)
    if (position >= group.limit) extra.value.set(id, Math.ceil((position + 1 - group.initial) / 5) * 5)
    await nextTick()
    document
      .getElementById(activity ? 'activity-row-' + activity : 'activity-group-' + id)
      ?.scrollIntoView({ block: 'nearest' })
  },
)
</script>
<template>
  <div class="nl-solo nl-activities">
    <div class="nl-title">
      <h1>活动</h1>
      <div class="nl-act-controls">
        <button class="nl-link" data-act="cat-new" @click="open({ type: 'category' })">
          <Icon name="plus" />新建分类
        </button>
        <button class="nl-secondary" data-act="new" @click="open({ type: 'activity' })">
          <Icon name="plus" />新建活动
        </button>
      </div>
    </div>
    <div class="nl-bar-sub nl-activity-toolbar">
      <div class="nl-activity-states">
        <div class="nl-seg" role="group" aria-label="活动状态">
          <button
            v-for="tab in tabs"
            :key="tab"
            :class="{ on: view.tab === tab }"
            :aria-pressed="view.tab === tab"
            :data-act="'tab:' + tab"
            @click="view.tab = tab"
          >
            <span :data-phase="tab"
              ><Icon v-if="tab !== 'all'" :name="phaseIcon[tab]" />{{
                tab === 'all' ? '全部' : statusText[tab]
              }}</span
            >
            <span class="nl-phase-count">{{ results.count[tab] }}</span>
          </button>
        </div>
      </div>
      <SearchBox id="nl-act-search" v-model="view.search" />
    </div>
    <div class="activity-tools">
      <button class="nl-link" @click="open({ type: 'pins' })"><Icon name="pin" />管理置顶</button>
      <template v-if="!searching && results.groups.length">
        <button class="nl-link" @click="foldAll(false)">全部展开</button>
        <button class="nl-link" @click="foldAll(true)">全部收起</button>
      </template>
    </div>
    <div id="nl-act-search-results" aria-live="polite">
      <section
        v-for="{ cat, items, minutes, closed, initial, limit } in visible"
        :id="'activity-group-' + cat.id"
        :key="cat.id"
        class="nl-block nl-act-box"
      >
        <div class="nl-day-head">
          <button
            class="nl-cat-title"
            :aria-expanded="!closed"
            :disabled="searching"
            @click="fold([cat.id], !closed)"
          >
            <Icon v-if="!searching" :name="closed ? 'chevron-right' : 'chevron-down'" />
            <Chip :item="cat" small /><b
              >{{ cat.name }}<small>{{ items.length }} 项 · 累计 {{ fmt(minutes) }}</small></b
            >
          </button>
          <div class="nl-cat-meta">
            <button
              class="nl-mini"
              :aria-label="'编辑分类 ' + cat.name"
              :data-act="'cat-edit:' + cat.id"
              @click="open({ type: 'category', cat })"
            >
              <Icon name="pencil" />
            </button>
            <button
              class="nl-mini"
              :aria-label="'在' + cat.name + '中新建活动'"
              @click="open({ type: 'activity', cat: cat.id })"
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
        <template v-if="!closed">
          <div
            class="nl-act-row"
            :id="'activity-row-' + a.id"
            v-for="{ a, minutes: amount, caption } in items.slice(0, limit)"
            :key="a.id"
            :data-status="a.status"
          >
            <button
              class="nl-act-body"
              :data-act="'detail:' + a.id"
              @click="open({ type: 'detail', a: a.id })"
            >
              <Chip :item="a" /><span class="nl-act-title"
                ><b>{{ a.name }}<Icon v-if="a.pin" name="pin" /></b><small>{{ caption }}</small></span
              >
              <Badge :status="a.status" /><span class="nl-act-amt" v-html="rich(amount)" />
            </button>
            <button
              v-if="a.status === 'active'"
              class="nl-icon-add"
              :aria-label="'记录' + a.name"
              :data-act="'add:' + a.id"
              @click="open({ type: 'entry', a: a.id })"
            >
              <Icon name="plus" />
            </button>
            <button
              v-else
              class="nl-mini"
              :aria-label="'查看' + a.name + '的详情'"
              @click="open({ type: 'detail', a: a.id })"
            >
              <Icon name="chevron-right" />
            </button>
          </div>
          <button v-if="!items.length" class="nl-more" @click="open({ type: 'activity', cat: cat.id })">
            <Icon name="plus" />添加第一项活动
          </button>
          <button
            v-if="limit < items.length"
            class="nl-more"
            @click="extra.set(cat.id, limit - initial + 5)"
          >
            再显示 {{ Math.min(5, items.length - limit) }} 项（剩余 {{ items.length - limit }} 项）<Icon
              name="chevron-down"
            />
          </button>
          <button
            v-if="!searching && limit > initial && items.length > initial"
            class="nl-more"
            @click="extra.delete(cat.id)"
          >
            收起至 {{ initial }} 项<Icon name="chevron-up" />
          </button>
        </template>
      </section>
      <button v-if="visible.length < results.groups.length" class="nl-more" @click="categoryLimit += 10">
        加载更多分类（已展示 {{ visible.length }} / {{ results.groups.length }}）
      </button>
      <div v-if="!results.groups.length" class="nl-block nl-empty">
        <template v-if="view.search.trim()">
          <Icon name="search" />{{
            results.count.all && view.tab !== 'all'
              ? '「' + statusText[view.tab] + '」中没有匹配的活动'
              : '没有匹配的活动或分类'
          }}
          <button v-if="results.count.all" class="nl-link" @click="view.tab = 'all'">
            查看全部 {{ results.count.all }} 项匹配活动
          </button>
          <button v-else class="nl-link" @click="view.search = ''">清空搜索</button>
        </template>
        <template v-else>
          <Icon name="layers" />暂无{{ view.tab === 'all' ? '' : statusText[view.tab] + '的' }}活动
          <button
            v-if="view.tab === 'all' || !journal.activities.length"
            class="nl-link"
            @click="open({ type: 'activity' })"
          >
            新建活动
          </button>
          <button v-else class="nl-link" @click="view.tab = 'all'">查看全部</button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-act-row,
.nl-act-box {
  scroll-margin-block: 80px;
}
.activity-tools {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 0 0 12px;
}
#treediary .activity-tools button:first-child {
  margin-right: auto;
}
#treediary .nl-cat-title {
  flex: 1;
  justify-content: flex-start;
}
#treediary .nl-cat-title:disabled {
  opacity: 1;
  cursor: default;
}
.nl-cat-title small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--sub);
  margin-top: 3px;
}
#treediary .nl-act-box .nl-day-head:only-child {
  border-bottom: none;
}
</style>

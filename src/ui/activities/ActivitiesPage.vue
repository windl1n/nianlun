<script setup lang="ts">
import { computed } from 'vue'
import { journal, open, view } from '../store'
import { fmt, rich, matches, statusText, phaseIcon } from '../../domain/journal'
import { Icon } from '../icons'
import Chip from '../components/Chip.vue'
import SearchBox from '../components/SearchBox.vue'
import Badge from '../components/Badge.vue'
const tabs = ['all', 'active', 'pause', 'done'] as const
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
      const empty =
        !children.length && ['all', 'active'].includes(view.tab) && matches(view.search, cat.name)
      return { cat, items, empty, minutes: items.reduce((n, i) => n + i.minutes, 0) }
    })
    .filter((group) => group.empty || group.items.length)
  return { count, groups }
})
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
    <div id="nl-act-search-results" aria-live="polite">
      <section
        v-for="{ cat, items, minutes } in results.groups"
        :key="cat.id"
        class="nl-block nl-act-box"
      >
        <div class="nl-day-head">
          <button
            class="nl-cat-title"
            :aria-label="'编辑分类 ' + cat.name"
            :data-act="'cat-edit:' + cat.id"
            @click="open({ type: 'category', cat })"
          >
            <Chip :item="cat" small /><b>{{ cat.name }}</b
            ><Icon name="pencil" />
          </button>
          <div class="nl-cat-meta">
            累计 {{ fmt(minutes)
            }}<button
              class="nl-mini"
              :aria-label="'在' + cat.name + '中新建活动'"
              @click="open({ type: 'activity', cat: cat.id })"
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
        <div
          class="nl-act-row"
          v-for="{ a, minutes: amount, caption } in items"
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
      </section>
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

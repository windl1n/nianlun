<script setup lang="ts">
import { computed, nextTick, ref, reactive, watch } from 'vue'
import { uid, type Combo, type Scope, type Activity } from '../../domain/model'
import { normalized, matches } from '../../domain/journal'
import { put, remove } from '../../storage/repository'
import { Icon } from '../icons'
import { ask, close, open, save, busy, view, journal, selectedScope } from '../store'
import Sheet from '../components/Sheet.vue'
import Badge from '../components/Badge.vue'
import SearchBox from '../components/SearchBox.vue'
import Chip from '../components/Chip.vue'
const props = defineProps<{ mode: 'apply' | 'create' | 'edit' | 'menu'; id?: string }>()
const db = journal.value
const original = db.combos.find((c) => c.id === props.id)
const choose = props.mode === 'apply'
const initial = choose ? selectedScope.value : original
const cats = reactive(new Set(initial?.cats ?? []))
const ids = reactive(new Set(initial?.ids ?? []))
const naming = ref(false)
const name = ref(original?.name ?? '')
const error = ref('')
const search = ref('')
const list = ref<HTMLElement>(),
  nameField = ref<HTMLInputElement>()
const title = computed(() =>
  naming.value ? '保存为新组合' : choose ? '筛选活动' : original ? '编辑组合' : '新增筛选组合',
)
const chosen = (a: Activity) => cats.has(a.cat) || ids.has(a.id)
const groups = computed(() =>
  db.categories
    .map((cat) => {
      const children = db.byCategory.get(cat.id) ?? []
      const visible = children.filter((a) => matches(search.value, cat.name, a.name))
      return { cat, children, visible }
    })
    .filter((g) => g.visible.length || matches(search.value, g.cat.name)),
)
const scope = computed<Scope>(() => ({
  cats: Array.from(cats),
  ids: Array.from(ids).filter((id) => !cats.has(db.activity(id).cat)),
}))
const any = computed(() => !!(scope.value.cats.length + scope.value.ids.length))
const summary = computed(() => {
  if (!any.value) return choose ? '未选择条件，查看全部活动' : '选择分类或单项活动'
  const total = db.selected(scope.value).length
  const hidden = total - groups.value.reduce((n, g) => n + g.visible.filter(chosen).length, 0)
  if (hidden) return '已选 ' + total + ' 项活动，其中 ' + hidden + ' 项未显示'
  const parts = [
    cats.size ? cats.size + ' 个分类' : '',
    scope.value.ids.length ? scope.value.ids.length + ' 项单独活动' : '',
  ].filter(Boolean)
  return cats.size
    ? '已选 ' + parts.join('、') + ' · 共 ' + total + ' 项活动'
    : '已选 ' + total + ' 项活动'
})
const labels = computed(() => [
  ...scope.value.cats.map((id) => db.category(id).name),
  ...scope.value.ids.map((id) => db.activity(id).name),
])
function toggleCategory(id: string, enabled: boolean) {
  if (enabled) cats.add(id)
  else cats.delete(id)
  for (const a of db.byCategory.get(id) ?? []) ids.delete(a.id)
}
function toggleActivity(a: Activity, enabled: boolean) {
  if (enabled) {
    ids.add(a.id)
    return
  }
  if (cats.delete(a.cat)) {
    for (const item of db.byCategory.get(a.cat) ?? []) ids.add(item.id)
  }
  ids.delete(a.id)
}
function apply() {
  const old = selectedScope.value
  const same =
    old &&
    (['cats', 'ids'] as const).every(
      (k) =>
        old[k].length === scope.value[k].length && scope.value[k].every((id) => old[k].includes(id)),
    )
  if (!any.value) {
    view.query = 'all'
    view.custom = undefined
  } else if (!same) {
    view.custom = scope.value
    view.query = 'temp'
  }
  close()
}
function submit() {
  if (choose && !naming.value) {
    apply()
    return
  }
  if (!any.value) {
    error.value = '请至少选择一个分类或活动'
    return
  }
  const title = name.value.trim()
  if (!title) {
    error.value = '请输入组合名称'
    nameField.value?.focus()
    return
  }
  if (db.combos.some((c) => normalized(c.name) === normalized(title) && c.id !== original?.id)) {
    error.value = '已有同名组合，请换一个名字'
    nameField.value?.focus()
    return
  }
  const combo: Combo = {
    kind: 'combo',
    id: original?.id ?? uid(),
    name: title,
    ...scope.value,
    order: original?.order ?? Date.now(),
  }
  void save([put(combo)], {
    message: (original ? '已更新组合 ' : '已保存组合 ') + title,
    done: () => {
      view.query = combo.id
      view.custom = undefined
      close()
    },
  })
}
function erase() {
  if (!original) return
  ask(
    '删除「' + original.name + '」？',
    '只移除这个统计组合，分类、活动和时间记录都会保留。',
    '删除组合',
    () => {
      void save([remove(original)], { message: '已删除组合 ' + original.name, undo: true, done: close })
    },
  )
}
let scroll = 0
async function startNaming() {
  scroll = list.value?.scrollTop || 0
  naming.value = true
  error.value = ''
  await nextTick()
  nameField.value?.focus()
}
async function back() {
  naming.value = false
  error.value = ''
  await nextTick()
  if (list.value) list.value.scrollTop = scroll
}
watch(search, () => {
  if (list.value) list.value.scrollTop = 0
})
watch([name, scope], () => (error.value = ''))
</script>
<template>
  <Sheet v-if="mode === 'menu' && original" :title="original.name" class="nl-combo-menu">
    <p class="nl-menu-context">{{ labels.join(' · ') }}</p>
    <button
      class="nl-menu-item"
      type="button"
      :data-act="'editset:' + original.id"
      @click="open({ type: 'filter', mode: 'edit', id: original.id })"
    >
      <Icon name="pencil" />编辑组合<Icon name="chevron-right" />
    </button>
    <button
      class="nl-menu-item nl-danger"
      type="button"
      :data-act="'delset:' + original.id"
      @click="erase"
    >
      <Icon name="trash-2" />删除组合
    </button>
  </Sheet>
  <Sheet
    v-else
    :title="title"
    class="nl-filter-dialog"
    :class="naming ? 'nl-name-scope' : 'nl-scope-editor'"
    @submit="submit"
  >
    <div v-if="naming" class="nl-scope-review">
      <span v-for="(label, i) in labels" :key="i">{{ label }}</span>
    </div>
    <label class="nl-field" v-if="!choose || naming">
      <span>组合名称</span
      ><input
        name="name"
        ref="nameField"
        maxlength="18"
        autocomplete="off"
        placeholder="例如 读写"
        v-model="name"
      />
    </label>
    <SearchBox v-show="!naming" id="nl-filter-search" v-model="search" />
    <div v-show="!naming" class="nl-scope-count" aria-live="polite">{{ summary }}</div>
    <div v-show="!naming" class="nl-filter-list" id="nl-filter-search-results" ref="list">
      <div v-for="{ cat, children, visible } in groups" class="nl-filter-cat" :key="cat.id">
        <label class="nl-tick">
          <input
            type="checkbox"
            name="cat"
            :value="cat.id"
            :checked="cats.has(cat.id)"
            :indeterminate="!cats.has(cat.id) && children.some(chosen)"
            @change="toggleCategory(cat.id, ($event.target as HTMLInputElement).checked)"
          />
          <Chip :item="cat" small /><b>{{ cat.name }}</b
          ><span>整个分类{{ children.length > 1 ? ' · ' + children.length + ' 项' : '' }}</span>
        </label>
        <div v-if="visible.length" class="nl-choices">
          <label v-for="a in visible" :key="a.id" class="nl-tick">
            <input
              type="checkbox"
              name="act"
              :value="a.id"
              :checked="chosen(a)"
              @change="toggleActivity(a, ($event.target as HTMLInputElement).checked)"
            />
            <span class="nl-choice-name">{{ a.name }}</span><Badge
              v-if="a.status !== 'active'"
              :status="a.status"
            />
          </label>
        </div>
      </div>
      <div v-if="!groups.length" role="status" class="nl-nothing">
        {{ db.categories.length ? '没有匹配的活动或分类' : '请先创建活动或分类' }}
      </div>
    </div>
    <div class="nl-form-error" role="alert">{{ error }}</div>
    <div class="nl-submit-row">
      <button v-if="naming" class="nl-secondary" data-act="back-filter" type="button" @click="back">
        返回筛选
      </button>
      <button v-else-if="original" class="nl-secondary nl-danger" type="button" @click="erase">
        <Icon name="trash-2" />删除组合
      </button>
      <button
        v-else-if="choose"
        class="nl-secondary"
        type="button"
        data-act="save-scope"
        :disabled="!any"
        @click="startNaming"
      >
        <Icon name="bookmark" />保存组合
      </button>
      <button v-else class="nl-secondary" type="button" @click="close">取消</button>
      <button
        class="nl-pri nl-full"
        type="submit"
        id="nl-sel-save"
        :disabled="busy || (!choose && !any)"
      >
        {{ naming ? '保存并应用' : original ? '保存修改' : choose ? '应用筛选' : '创建并应用' }}
      </button>
    </div>
  </Sheet>
</template>

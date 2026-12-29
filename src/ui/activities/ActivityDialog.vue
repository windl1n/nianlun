<script setup lang="ts">
import { computed, ref } from 'vue'
import { steps, uid, keyOf, type Activity, type Category } from '../../domain/model'
import { uncategorized } from '../../domain/journal'
import { put } from '../../storage/repository'
import { journal, busy, close, save, view, open, activityTab } from '../store'
import { Icon } from '../icons'
import Sheet from '../components/Sheet.vue'
import Chip from '../components/Chip.vue'
import CategoryDialog from './CategoryDialog.vue'
import IconPicker from './IconPicker.vue'
const props = defineProps<{ a?: Activity; cat?: string; then?: boolean; date?: string }>()
const old = props.a
const id = old?.id ?? uid(),
  round = uid()
const catId = ref(old?.cat ?? props.cat ?? '')
const cat = computed(() => journal.value.cats.get(catId.value))
const icon = ref<Activity['icon']>(old?.icon || cat.value?.icon || 'sprout')
let kept = !!old
function keepIcon() {
  kept = true
}
const name = ref(old?.name ?? '')
const unit = ref(old?.unit ?? '')
const step = ref(old?.step ?? 0)
const total = ref<number | ''>(old?.total || '')
const eff = ref(old?.eff ?? false),
  pin = ref(old?.pin ?? false)
const show = ref(false),
  nested = ref(false),
  error = ref('')
function choose(c: Category) {
  catId.value = c.id
  if (!kept) icon.value = c.icon
  show.value = false
  nested.value = false
}
function submit() {
  if (!name.value.trim()) {
    error.value = '请填写活动名称'
    return
  }
  const db = journal.value
  const parent = cat.value ?? uncategorized(db.rows)
  const existing = db.cats.has(parent.id)
  if (old && old.unit && total.value && db.progress(old) > total.value) {
    error.value = '总量不能小于当前进度'
    return
  }
  const item: Activity = {
    kind: 'activity',
    id,
    cat: parent.id,
    name: name.value.trim(),
    unit: unit.value.trim(),
    step: step.value,
    color: parent.color,
    icon: icon.value,
    eff: eff.value,
    pin: pin.value,
    pinOrder: !pin.value
      ? undefined
      : old?.pin
        ? old.pinOrder
        : db.activities.reduce((max, a) => (a.pin ? Math.max(max, a.pinOrder ?? 0) : max), 0) + 1,
    total: total.value || null,
    status: old?.status ?? 'active',
    last: old?.last ?? (step.value || db.prefs.step),
    rounds: old?.rounds ?? [round],
    order: old ? old.order : Date.now(),
  }
  void save(existing ? [put(item)] : [put(parent), put(item)], {
    guards: existing ? [keyOf(parent)] : [],
    message: old || props.then ? undefined : '已添加 ' + item.name,
    done: () => {
      if (old) {
        open({ type: 'detail', a: id })
        return
      }
      view.tab = activityTab.value
      view.search = ''
      if (view.page === 'activities') view.reveal = { cat: parent.id, activity: id }
      if (props.then) open({ type: 'entry', a: id, date: props.date })
      else close()
    },
  })
}
function back() {
  if (old) open({ type: 'detail', a: id })
}
</script>
<template>
  <CategoryDialog v-if="nested" nested @back="nested = false" @created="choose" />
  <Sheet
    v-else
    class="nl-modify"
    :title="old ? '编辑活动' : '新建活动'"
    :back="old ? back : undefined"
    @submit="submit"
  >
    <div class="nl-formbody">
      <label class="nl-field"
        ><span>活动名称</span
        ><input
          name="name"
          :autofocus="!old"
          required
          maxlength="20"
          placeholder="例如 练琴"
          v-model="name"
          @input="error = ''"
      /></label>
      <div class="nl-act-cat">
        <div class="nl-field"><span>分类</span></div>
        <div class="nl-chosen-box">
          <button
            type="button"
            data-act="pick-category"
            class="nl-chosen-category"
            :aria-expanded="show"
            :aria-label="'选择分类' + (cat ? '，已选' + cat.name : '')"
            @click="show = !show"
          >
            <Chip v-if="cat" :item="cat" small /><Icon v-else name="folder" /><span>{{
              cat?.name || '选择分类'
            }}</span
            ><Icon name="chevron-down" />
          </button>
          <button
            type="button"
            class="nl-secondary"
            data-act="category-from-activity"
            @click="nested = true"
          >
            <Icon name="plus" />新建分类
          </button>
        </div>
        <div class="nl-cat-options" :hidden="!show">
          <button
            v-for="(c, i) in journal.categories"
            :key="c.id"
            type="button"
            :data-act="'set-cat:' + i"
            class="nl-select-cat"
            :class="{ on: c.id === catId }"
            @click="choose(c)"
          >
            <Chip :item="c" small /><span>{{ c.name }}</span
            ><Icon name="check" v-if="c.id === catId" />
          </button>
          <div v-if="!journal.categories.length" class="nl-quiet">可先留空，活动将放入「未分类」。</div>
        </div>
      </div>
      <div class="nl-field">
        <span>活动图标</span><IconPicker name="shape" v-model="icon" @update:model-value="keepIcon" />
      </div>
      <label class="nl-field"
        ><span>时间单位</span
        ><select name="step" v-model="step">
          <option :value="0">跟随全局 · {{ journal.prefs.step }} 分钟</option>
          <option v-for="s in steps" :key="s" :value="s">{{ s }} 分钟</option>
        </select></label
      >
      <div class="nl-formrow">
        <label class="nl-field"
          ><span>进度单位</span><input name="unit" maxlength="4" placeholder="可选或自填" v-model="unit"
        /></label>
        <label class="nl-field"
          ><span>总量</span
          ><input
            type="number"
            inputmode="numeric"
            name="total"
            min="1"
            max="999999999"
            placeholder="可选"
            v-model.number="total"
        /></label>
      </div>
      <div class="nl-seg" role="group" aria-label="常用进度单位">
        <button
          v-for="item in ['集', '页', '章', '课', '次', '首']"
          :key="item"
          type="button"
          :class="{ on: unit === item }"
          :aria-pressed="unit === item"
          @click="unit = unit === item ? '' : item"
        >
          {{ item }}
        </button>
      </div>
      <div class="nl-formrow">
        <label class="nl-tick"><input type="checkbox" name="eff" v-model="eff" />启用有效度</label>
        <label class="nl-tick"><input type="checkbox" name="pin" v-model="pin" />置顶到周矩阵</label>
      </div>
    </div>
    <div class="nl-form-error" role="alert">{{ error }}</div>
    <button class="nl-pri nl-full" type="submit" :disabled="busy">
      {{ old ? '保存修改' : then ? '创建并记录' : '创建活动' }}
    </button>
  </Sheet>
</template>

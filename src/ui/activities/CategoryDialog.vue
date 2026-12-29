<script setup lang="ts">
import { computed, ref } from 'vue'
import { keyOf, tones, uid, type Category } from '../../domain/model'
import { detachCategories, put, remove } from '../../storage/repository'
import { normalized } from '../../domain/journal'
import { busy, close, failure, journal, save, view } from '../store'
import { Icon } from '../icons'
import { toneLabels } from '../appearance'
import Sheet from '../components/Sheet.vue'
import IconPicker from './IconPicker.vue'
const props = defineProps<{ cat?: Category; nested?: boolean }>()
const emit = defineEmits<{ back: []; created: [cat: Category] }>()
const name = ref(props.cat?.name ?? '')
const color = ref(props.cat?.color ?? tones[journal.value.categories.length % tones.length])
const icon = ref<Category['icon']>(props.cat?.icon ?? 'sprout')
const id = props.cat?.id ?? uid()
const error = ref('')
const deleting = ref(false)
const destination = ref('')
const db = journal.value
const ids = (db.byCategory.get(id) ?? []).map((a) => a.id)
const transfer = ids.length > 0 && normalized(props.cat?.name ?? '') === '未分类'
const deletion = computed(() =>
  detachCategories(db.rows, new Map([[id, ids]]), db.cats.get(destination.value)),
)
const emptyCombos = computed(() => deletion.value.edits.filter((edit) => !edit.value).length)
function back() {
  if (props.nested) emit('back')
  else close()
}
function setDeleting(value: boolean) {
  failure.value = null
  if (value && transfer && db.categories.length === 1) {
    error.value = '这是唯一的分类，还有活动需要保留。可直接改名，或先新建一个分类来接收活动。'
    return
  }
  deleting.value = value
}
function erase() {
  const { edits, target } = deletion.value
  if (!props.cat || target?.id === id) return
  void save([remove(props.cat), ...edits], {
    guards: target ? [keyOf(target)] : [],
    message: '已删除分类 ' + props.cat.name,
    undo: true,
    done: close,
  })
}
function submit() {
  if (!name.value.trim()) {
    error.value = '请填写分类名称'
    return
  }
  if (db.categories.some((c) => c.id !== id && normalized(c.name) === normalized(name.value))) {
    error.value = '已有同名分类，请换一个名字'
    return
  }
  const item: Category = {
    kind: 'category',
    name: name.value.trim(),
    icon: icon.value,
    color: color.value,
    id,
    order: props.cat?.order ?? Date.now(),
  }
  const edits = [put(item)]
  if (props.cat)
    for (const a of db.byCategory.get(id) ?? []) {
      if ((a.icon === props.cat.icon && a.icon !== item.icon) || a.color !== item.color)
        edits.push(
          put({ ...a, icon: a.icon === props.cat.icon ? item.icon : a.icon, color: item.color }),
        )
    }
  void save(edits, {
    message: props.nested ? undefined : (props.cat ? '已更新分类 ' : '已创建分类 ') + item.name,
    done: () => {
      if (props.nested) emit('created', item)
      else {
        if (!props.cat) {
          view.tab = 'all'
          view.reveal = { cat: item.id }
          view.search = ''
        }
        close()
      }
    },
  })
}
</script>
<template>
  <Sheet
    v-if="deleting && cat"
    class="ask"
    :title="'删除分类「' + cat.name + '」？'"
    :cancel="() => setDeleting(false)"
    @submit="erase"
  >
    <p v-if="!ids.length" class="nl-confirm-copy">
      这个分类下没有活动。<template v-if="emptyCombos"
        >仅包含它的 {{ emptyCombos }} 个空统计组合也会删除。</template
      >
    </p>
    <label v-else-if="transfer" class="nl-field">
      <span>{{ ids.length }} 项活动移至</span>
      <select required v-model="destination">
        <option disabled value="">请选择其他分类</option>
        <option v-for="c in db.categories.filter((c) => c.id !== id)" :key="c.id" :value="c.id">
          {{ c.name }}
        </option>
      </select>
      <span>所有记录和进度都会保留。</span>
    </label>
    <p v-else class="nl-confirm-copy">
      {{ ids.length }} 项活动将移至「未分类」，所有记录和进度都会保留。
    </p>
    <div class="nl-submit-row">
      <button class="nl-secondary" type="button" :disabled="busy" @click="setDeleting(false)">
        取消
      </button>
      <button class="nl-pri nl-full" type="submit" :disabled="busy || (transfer && !destination)">
        确认删除
      </button>
    </div>
  </Sheet>
  <Sheet
    v-else
    class="nl-category-editor"
    :title="cat ? '编辑分类' : '新建分类'"
    :cancel="back"
    :back="nested ? back : undefined"
    @submit="submit"
  >
    <div class="nl-formbody">
      <label class="nl-field"
        ><span>分类名称</span
        ><input
          name="catTitle"
          required
          autofocus
          maxlength="20"
          v-model="name"
          @input="error = ''"
          placeholder="例如 运动、外语或绘画"
      /></label>
      <div class="nl-field"><span>分类图标</span><IconPicker name="catShape" v-model="icon" /></div>
      <div class="nl-field">
        <span>分类颜色</span>
        <div class="nl-color-row">
          <label v-for="(t, i) in tones" :key="t" :class="'tone-' + t"
            ><input
              type="radio"
              name="tone"
              :value="t"
              :aria-label="toneLabels[i]"
              v-model="color" /><span><Icon name="check" /></span
          ></label>
        </div>
      </div>
    </div>
    <div class="nl-form-error" role="alert">{{ error }}</div>
    <div class="nl-submit-row">
      <button
        v-if="cat"
        type="button"
        class="nl-secondary nl-danger"
        :disabled="busy"
        @click="setDeleting(true)"
      >
        <Icon name="trash-2" />删除分类
      </button>
      <button class="nl-pri nl-full" type="submit" :disabled="busy">
        {{ cat ? '保存分类' : nested ? '创建并选用' : '创建分类' }}
      </button>
    </div>
  </Sheet>
</template>

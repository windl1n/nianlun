<script setup lang="ts">
import { ref } from 'vue'
import { tones, uid, type Category } from '../../domain/model'
import { put } from '../../storage/repository'
import { normalized } from '../../domain/journal'
import { busy, close, journal, save, view, activityTab } from '../store'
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
function back() {
  if (props.nested) emit('back')
  else close()
}
function submit() {
  const db = journal.value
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
          view.tab = activityTab.value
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
    <button class="nl-pri nl-full" type="submit" :disabled="busy">
      {{ cat ? '保存分类' : nested ? '创建并选用' : '创建分类' }}
    </button>
  </Sheet>
</template>

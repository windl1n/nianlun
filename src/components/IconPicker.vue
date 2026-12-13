<script setup lang="ts">
import { shapes, type Activity } from '../domain/model'
import { Icon } from '../ui/icons'
defineProps<{ name: string }>()
const value = defineModel<Activity['icon']>({ required: true })
const labels = [
  '钢琴',
  '书本',
  '动画',
  '写作',
  '游戏',
  '吉他',
  '运动',
  '休闲',
  '语言',
  '植物',
  '健身',
  '绘画',
  '耳机',
  '摄影',
  '电脑',
  '音乐',
]
</script>
<template>
  <div class="nl-icon-pick" aria-label="选择图标">
    <label v-for="(shape, i) in shapes" :key="shape" :aria-label="labels[i]">
      <input type="radio" :name="name" :aria-label="labels[i]" :value="shape" v-model="value" /><Icon
        :name="shape"
      />
    </label>
  </div>
</template>
